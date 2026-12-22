import { accessSync, constants, existsSync, mkdirSync } from 'fs';
import { tmpdir } from 'os';
import * as path from 'path';

export const CBC_SYLLABUS_DOCUMENT_TYPE = 'SYLLABUS';
export const CBC_SYLLABUS_CURRICULUM = 'CBC';

export type CbcSyllabusUploadStatus = 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';

export interface CbcSyllabusExtractionSummary {
  rowCount: number;
  forms: Record<string, number>;
  topics: string[];
  subtopicCount: number;
  completeRows: number;
  missingActivities: number;
  missingStandards: number;
  warnings: string[];
}

export interface CbcSyllabusUploadMetadata {
  source?: string;
  status?: CbcSyllabusUploadStatus | string;
  subjectId?: string;
  subjectCode?: string | null;
  subjectName?: string;
  schoolId?: string | null;
  uploadedBy?: string;
  uploadedAt?: string;
  originalFilename?: string;
  version?: string | null;
  publishedAt?: string;
  archivedAt?: string;
  extraction?: CbcSyllabusExtractionSummary;
  [key: string]: unknown;
}

export function parseCbcSyllabusMetadata(value: unknown): CbcSyllabusUploadMetadata {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? { ...(value as Record<string, unknown>) }
    : {};
}

export function cbcSyllabusUploadStatus(metadata: CbcSyllabusUploadMetadata): CbcSyllabusUploadStatus {
  const status = String(metadata.status || '').toUpperCase();
  if (status === 'PUBLISHED' || status === 'ARCHIVED') return status;
  return 'DRAFT';
}

export function isPublishedCbcSyllabusMetadata(value: unknown) {
  const metadata = parseCbcSyllabusMetadata(value);
  return metadata.source === 'CBC_SYLLABI_UPLOAD' && cbcSyllabusUploadStatus(metadata) === 'PUBLISHED';
}

export function uploadedCbcSyllabusDirectory(schoolId?: string | null) {
  const configured = process.env.CBC_SYLLABI_UPLOAD_DIR?.trim();
  const base = configured
    ? (path.isAbsolute(configured) ? configured : path.resolve(process.cwd(), configured))
    : path.join(process.cwd(), 'uploads', 'cbc-syllabi');
  return schoolId ? path.join(base, schoolId) : base;
}

export function ensureWritableCbcSyllabusDirectory(schoolId?: string | null) {
  const candidates = [
    uploadedCbcSyllabusDirectory(schoolId),
    path.join(process.cwd(), 'uploads', 'cbc-syllabi', schoolId || ''),
    path.join(tmpdir(), 'smart-tech', 'cbc-syllabi', schoolId || ''),
  ];
  let lastError: unknown;
  for (const directory of candidates) {
    try {
      mkdirSync(directory, { recursive: true });
      accessSync(directory, constants.W_OK);
      return directory;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('No writable directory available for CBC syllabus uploads');
}

export function resolveCbcSyllabusUploadPath(filePath: string | null | undefined) {
  if (!filePath) return null;
  const candidates = path.isAbsolute(filePath)
    ? [filePath]
    : [
        path.resolve(process.cwd(), filePath),
        path.resolve(__dirname, '../..', filePath),
        path.resolve(__dirname, '../../..', filePath),
      ];
  return candidates.find(candidate => existsSync(candidate)) || null;
}
