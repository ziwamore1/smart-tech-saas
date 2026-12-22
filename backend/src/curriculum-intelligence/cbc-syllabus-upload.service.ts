import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { existsSync, mkdirSync, unlinkSync, writeFileSync } from 'fs';
import * as path from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { clearCbcSyllabusCache, extractCbcSyllabusRowsFromFile } from './cbc-syllabus-source';
import { syllabusRowCompleteness, type ExtractedSyllabusRow } from '../scripts/cbc-syllabus-extractor';
import {
  CBC_SYLLABUS_CURRICULUM,
  CBC_SYLLABUS_DOCUMENT_TYPE,
  cbcSyllabusUploadStatus,
  parseCbcSyllabusMetadata,
  resolveCbcSyllabusUploadPath,
  uploadedCbcSyllabusDirectory,
  type CbcSyllabusExtractionSummary,
  type CbcSyllabusUploadMetadata,
} from './cbc-syllabus-storage';

export interface CbcSyllabusPreviewRow {
  formNumber?: number;
  conceptCode?: string;
  topic: string;
  subtopicCode?: string;
  subtopic: string;
  competencyCode: string;
  competency: string;
  learningActivityCount: number;
  expectedStandard?: string;
  sourcePage: number;
}

export interface CbcSyllabusPreview extends CbcSyllabusExtractionSummary {
  rows: CbcSyllabusPreviewRow[];
}

type SyllabusDocumentWithSubject = any;

@Injectable()
export class CbcSyllabusUploadService {
  constructor(private readonly prisma: PrismaService) {}

  async listDocuments(user: any) {
    const schoolId = user?.schoolId || null;
    const documents = await this.prisma.syllabusDocument.findMany({
      where: {
        documentType: CBC_SYLLABUS_DOCUMENT_TYPE,
        curriculum: CBC_SYLLABUS_CURRICULUM,
        ...(schoolId ? { schoolId } : {}),
      },
      include: {
        subjects: {
          include: { subject: { select: { id: true, name: true, code: true, schoolId: true } } },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });
    return documents
      .filter(document => parseCbcSyllabusMetadata(document.metadata).source === 'CBC_SYLLABI_UPLOAD')
      .map(document => this.toView(document));
  }

  async uploadDocument(user: any, file: Express.Multer.File, body: { subjectId?: string; title?: string; version?: string }) {
    if (!file?.buffer) throw new BadRequestException('Choose a PDF syllabus to upload.');
    const subjectId = String(body?.subjectId || '').trim();
    if (!subjectId) throw new BadRequestException('Select the subject for this syllabus.');

    const userSchoolId = user?.schoolId || null;
    const subject = await this.prisma.subject.findFirst({
      where: { id: subjectId, ...(userSchoolId ? { schoolId: userSchoolId } : {}) },
      select: { id: true, name: true, code: true, schoolId: true },
    });
    if (!subject) throw new BadRequestException('The selected subject was not found in this school.');

    const buffer = Buffer.isBuffer(file.buffer) ? file.buffer : Buffer.from(file.buffer);
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      throw new BadRequestException('The uploaded file is not a valid PDF.');
    }

    const schoolId = subject.schoolId || userSchoolId;
    const directory = uploadedCbcSyllabusDirectory(schoolId);
    if (!existsSync(directory)) mkdirSync(directory, { recursive: true });
    const safeCode = (String(subject.code || subject.id).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'subject').slice(0, 40);
    const fileName = `cbc-${safeCode}-${Date.now()}-${randomUUID().slice(0, 8)}.pdf`;
    const filePath = path.join(directory, fileName);
    writeFileSync(filePath, buffer);

    let preview: CbcSyllabusPreview;
    try {
      preview = await this.buildPreview(filePath, subject.name);
    } catch (error: any) {
      if (existsSync(filePath)) unlinkSync(filePath);
      throw new BadRequestException(`The PDF could not be read or parsed: ${error?.message || 'invalid PDF structure'}`);
    }

    const { rows: _rows, ...extraction } = preview;
    const metadata: CbcSyllabusUploadMetadata = {
      source: 'CBC_SYLLABI_UPLOAD',
      status: 'DRAFT',
      subjectId: subject.id,
      subjectCode: subject.code || null,
      subjectName: subject.name,
      schoolId: schoolId || null,
      uploadedBy: user?.id || null,
      uploadedAt: new Date().toISOString(),
      originalFilename: file.originalname || fileName,
      version: body?.version?.trim() || null,
      extraction,
    };

    try {
      const created = await this.prisma.syllabusDocument.create({
        data: {
          title: body?.title?.trim() || `${subject.name} CBC Syllabus`,
          documentType: CBC_SYLLABUS_DOCUMENT_TYPE,
          curriculum: CBC_SYLLABUS_CURRICULUM,
          filePath,
          fileSize: file.size || buffer.length,
          fileType: 'application/pdf',
          isProcessed: false,
          metadata: metadata as any,
          schoolId: schoolId || null,
          subjects: {
            create: [{ subjectId: subject.id, subjectCode: subject.code || null }],
          },
        },
        include: {
          subjects: { include: { subject: { select: { id: true, name: true, code: true, schoolId: true } } } },
        },
      });
      return { document: this.toView(created), preview };
    } catch (error) {
      if (existsSync(filePath)) unlinkSync(filePath);
      throw error;
    }
  }

  async getPreview(user: any, id: string) {
    const document = await this.findDocument(user, id);
    const metadata = parseCbcSyllabusMetadata(document.metadata);
    const filePath = resolveCbcSyllabusUploadPath(document.filePath);
    if (!filePath) throw new NotFoundException('The uploaded syllabus PDF is missing from storage.');
    try {
      return await this.buildPreview(filePath, metadata.subjectName || document.subjects?.[0]?.subject?.name || 'CBC Subject');
    } catch (error: any) {
      throw new BadRequestException(`The PDF could not be extracted: ${error?.message || 'invalid PDF structure'}`);
    }
  }

  async publishDocument(user: any, id: string, body: { acknowledgeWarnings?: boolean | string }) {
    const document = await this.findDocument(user, id);
    const metadata = parseCbcSyllabusMetadata(document.metadata);
    if (cbcSyllabusUploadStatus(metadata) === 'PUBLISHED') return this.toView(document);

    const filePath = resolveCbcSyllabusUploadPath(document.filePath);
    if (!filePath) throw new NotFoundException('The uploaded syllabus PDF is missing from storage.');
    const preview = await this.buildPreview(filePath, metadata.subjectName || document.subjects?.[0]?.subject?.name || 'CBC Subject');
    if (preview.rowCount === 0) {
      throw new BadRequestException('This PDF produced no usable syllabus rows and cannot be published.');
    }
    const acknowledged = body?.acknowledgeWarnings === true || body?.acknowledgeWarnings === 'true';
    if (preview.warnings.length && !acknowledged) {
      throw new BadRequestException(`Review the extraction warnings before publishing: ${preview.warnings.join(' ')}`);
    }

    const subjectId = metadata.subjectId || document.subjects?.[0]?.subjectId;
    if (!subjectId) throw new BadRequestException('This syllabus is not linked to a subject.');

    const siblings = await this.prisma.syllabusDocument.findMany({
      where: {
        id: { not: document.id },
        documentType: CBC_SYLLABUS_DOCUMENT_TYPE,
        curriculum: CBC_SYLLABUS_CURRICULUM,
        schoolId: document.schoolId || null,
        subjects: { some: { subjectId } },
      },
      select: { id: true, metadata: true },
    });
    const publishedAt = new Date().toISOString();
    for (const sibling of siblings) {
      const siblingMetadata = parseCbcSyllabusMetadata(sibling.metadata);
      if (siblingMetadata.source !== 'CBC_SYLLABI_UPLOAD' || cbcSyllabusUploadStatus(siblingMetadata) !== 'PUBLISHED') continue;
      await this.prisma.syllabusDocument.update({
        where: { id: sibling.id },
        data: {
          isProcessed: false,
          metadata: { ...siblingMetadata, status: 'ARCHIVED', archivedAt: publishedAt } as any,
        },
      });
    }

    const { rows: _rows, ...extraction } = preview;
    const { archivedAt: _archivedAt, ...currentMetadata } = metadata;
    const updated = await this.prisma.syllabusDocument.update({
      where: { id: document.id },
      data: {
        isProcessed: true,
        metadata: {
          ...currentMetadata,
          status: 'PUBLISHED',
          publishedAt,
          extraction,
        } as any,
      },
      include: {
        subjects: { include: { subject: { select: { id: true, name: true, code: true, schoolId: true } } } },
      },
    });
    clearCbcSyllabusCache();
    return this.toView(updated);
  }

  async archiveDocument(user: any, id: string) {
    const document = await this.findDocument(user, id);
    const metadata = parseCbcSyllabusMetadata(document.metadata);
    const updated = await this.prisma.syllabusDocument.update({
      where: { id: document.id },
      data: {
        isProcessed: false,
        metadata: { ...metadata, status: 'ARCHIVED', archivedAt: new Date().toISOString() } as any,
      },
      include: {
        subjects: { include: { subject: { select: { id: true, name: true, code: true, schoolId: true } } } },
      },
    });
    clearCbcSyllabusCache();
    return this.toView(updated);
  }

  async getDocumentDownload(user: any, id: string) {
    const document = await this.findDocument(user, id);
    const metadata = parseCbcSyllabusMetadata(document.metadata);
    const filePath = resolveCbcSyllabusUploadPath(document.filePath);
    if (!filePath) throw new NotFoundException('The uploaded syllabus PDF is missing from storage.');
    const fallbackName = `${(metadata.subjectName || document.title || 'syllabus').replace(/[^a-z0-9]+/gi, '-')}.pdf`;
    const originalName = String(metadata.originalFilename || fallbackName).replace(/["\r\n]/g, '').trim();
    return {
      filePath,
      fileName: originalName.toLowerCase().endsWith('.pdf') ? originalName : `${originalName}.pdf`,
    };
  }

  private async findDocument(user: any, id: string): Promise<SyllabusDocumentWithSubject> {
    const document = await this.prisma.syllabusDocument.findUnique({
      where: { id },
      include: {
        subjects: { include: { subject: { select: { id: true, name: true, code: true, schoolId: true } } } },
      },
    });
    const metadata = parseCbcSyllabusMetadata(document?.metadata);
    if (
      !document ||
      document.documentType !== CBC_SYLLABUS_DOCUMENT_TYPE ||
      document.curriculum !== CBC_SYLLABUS_CURRICULUM ||
      metadata.source !== 'CBC_SYLLABI_UPLOAD' ||
      (user?.schoolId && document.schoolId && document.schoolId !== user.schoolId)
    ) {
      throw new NotFoundException('Syllabus document not found.');
    }
    return document;
  }

  private toView(document: SyllabusDocumentWithSubject) {
    const metadata = parseCbcSyllabusMetadata(document.metadata);
    const subject = document.subjects?.[0]?.subject || null;
    return {
      id: document.id,
      title: document.title,
      status: cbcSyllabusUploadStatus(metadata),
      subjectId: metadata.subjectId || subject?.id || document.subjects?.[0]?.subjectId || null,
      subjectName: subject?.name || metadata.subjectName || '',
      subjectCode: subject?.code || metadata.subjectCode || '',
      version: metadata.version || null,
      fileName: metadata.originalFilename || path.basename(document.filePath || ''),
      fileSize: document.fileSize || null,
      extraction: metadata.extraction || null,
      uploadedAt: metadata.uploadedAt || document.createdAt,
      publishedAt: metadata.publishedAt || null,
      archivedAt: metadata.archivedAt || null,
      createdAt: document.createdAt,
      updatedAt: document.updatedAt,
    };
  }

  private async buildPreview(filePath: string, subjectName: string): Promise<CbcSyllabusPreview> {
    const rows = await extractCbcSyllabusRowsFromFile(filePath, subjectName);
    const forms: Record<string, number> = {};
    for (const row of rows) {
      if (!row.formNumber) continue;
      const key = String(row.formNumber);
      forms[key] = (forms[key] || 0) + 1;
    }
    const topics = [...new Set(rows.map(row => row.concept).filter(Boolean))];
    const subtopicCount = new Set(rows.map(row => `${row.concept}|${row.subtopic}`).filter(Boolean)).size;
    const completeRows = rows.filter(syllabusRowCompleteness).length;
    const missingActivities = rows.filter(row => !row.learningActivities.length).length;
    const missingStandards = rows.filter(row => !row.expectedStandard).length;
    const warnings: string[] = [];

    if (rows.length === 0) {
      warnings.push('No usable syllabus rows were extracted. This PDF cannot be published until extraction succeeds.');
    } else {
      const missingForms = [1, 2, 3, 4].filter(form => !forms[String(form)]);
      if (missingForms.length) {
        warnings.push(`No syllabus rows were extracted for Form ${missingForms.join(', ')}.`);
      }
      if (missingActivities > 0) {
        warnings.push(`${missingActivities} row${missingActivities === 1 ? '' : 's'} have no learning activities.`);
      }
      if (missingStandards > 0) {
        warnings.push(`${missingStandards} row${missingStandards === 1 ? '' : 's'} have no expected standard.`);
      }
      const suspectRows = rows.filter(row => this.looksLikeExtractionArtifact(row));
      if (suspectRows.length) {
        warnings.push(`${suspectRows.length} row${suspectRows.length === 1 ? '' : 's'} contain heading or encoded-text artefacts (for example "${suspectRows[0].concept}"). Review before publishing.`);
      }
    }

    return {
      rowCount: rows.length,
      forms,
      topics,
      subtopicCount,
      completeRows,
      missingActivities,
      missingStandards,
      warnings,
      rows: rows.slice(0, 250).map(row => ({
        formNumber: row.formNumber,
        conceptCode: row.conceptCode,
        topic: row.concept,
        subtopicCode: row.subtopicCode,
        subtopic: row.subtopic,
        competencyCode: row.competencyCode,
        competency: row.competency,
        learningActivityCount: row.learningActivities.length,
        expectedStandard: row.expectedStandard,
        sourcePage: row.sourcePage,
      })),
    };
  }

  private looksLikeExtractionArtifact(row: ExtractedSyllabusRow) {
    const topic = String(row.concept || '').trim();
    const subtopic = String(row.subtopic || '').trim();
    return !topic || /^TOPIC$/i.test(topic) || /[%^<>]|\$[^a-z\s]/i.test(topic) || /[%^<>]|\$[^a-z\s]/i.test(subtopic);
  }
}
