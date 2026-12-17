import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { extractHeaderOptions, resolveCanonicalFieldKey, resolveExactCanonicalFieldKey } from './institutional-returns.registry';
import * as ExcelJS from 'exceljs';
import * as path from 'path';

export interface ExportOptions {
  schoolName?: string;
  address?: string;
  province?: string;
  district?: string;
  constituency?: string;
  ward?: string;
  zone?: string;
  schoolType?: string;
  emisNumber?: string;
  registrationNumber?: string;
  phone?: string;
  email?: string;
  website?: string;
  motto?: string;
  period?: string;
  academicYear?: string;
  term?: string;
  generatedBy?: string;
  schoolLogo?: string;
}

@Injectable()
export class StaffExcelService {
  private readonly logger = new Logger(StaffExcelService.name);
  private readonly schoolHeaderRows = 4;

  constructor(private prisma: PrismaService) {}

  private async loadWorkbookAsset(workbook: ExcelJS.Workbook, config: any) {
    if (config?.workbookAssetUrl) {
      const response = await fetch(config.workbookAssetUrl);
      if (!response.ok) throw new Error(`Could not download stored workbook (${response.status})`);
      await workbook.xlsx.load(Buffer.from(await response.arrayBuffer()));
      return;
    }
    const assetDirectory = process.env.HR_PROFILE_DOCS_DIR || path.join(process.cwd(), 'hr_profile_docs');
    await workbook.xlsx.readFile(path.join(assetDirectory, config.workbookAsset));
  }

  private getTemplateSheets(config: any, fallbackName: string) {
    if (Array.isArray(config?.sheets) && config.sheets.length) {
      const usedNames = new Set<string>();
      return config.sheets.map((sheet: any, index: number) => {
        const isMain = index === 0;
        const fallbackLabel = isMain ? (config?.sheetLabel || config?.sheetName || 'Main Return') : `Additional Return ${index}`;
        let label = String(sheet?.label || sheet?.name || fallbackLabel).trim() || fallbackLabel;
        if (!isMain && /^main return$/i.test(label)) label = `Additional Return ${index}`;
        let name = this.sanitizeWorksheetName(String(sheet?.name || label).trim() || label);
        if (!isMain && /^main return$/i.test(name)) name = label;
        let uniqueName = name;
        let suffix = 2;
        while (usedNames.has(uniqueName.toLowerCase())) uniqueName = this.sanitizeWorksheetName(`${name} ${suffix++}`);
        usedNames.add(uniqueName.toLowerCase());
        const headerRow = Number(sheet?.headerRow || (isMain ? config?.headerRow || 4 : 1));
        return { ...sheet, key: String(sheet?.key || (isMain ? 'main' : `sheet_${index}`)), name: uniqueName, label, headerRow, dataStartRow: Number(sheet?.dataStartRow || headerRow + 1), workbookAsset: sheet?.workbookAsset || config?.workbookAsset, inheritInstitutionHeader: sheet?.inheritInstitutionHeader !== false };
      });
    }
    const headerRow = Number(config?.headerRow || 4);
    return [{ key: 'main', name: this.sanitizeWorksheetName(config?.sheetName || fallbackName), label: config?.sheetLabel || config?.sheetName || 'Main Return', headerRow, dataStartRow: Number(config?.dataStartRow || headerRow + 1), workbookAsset: config?.workbookAsset, inheritInstitutionHeader: true }];
  }

  private sanitizeWorksheetName(value: string) {
    return String(value || 'Staff Return').replace(/[\\/*?:\[\]]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Staff Return';
  }

  private columnsForSheet(columns: any[], sheetKey: string) {
    return columns.filter((column) => String((column.validationRules as any)?.sheetKey || 'main') === sheetKey && column.isVisible !== false).sort((a, b) => (a.columnOrder || 0) - (b.columnOrder || 0));
  }

  private returnHeaderOptions(options: ExportOptions, submission?: any): ExportOptions {
    return {
      ...options,
      academicYear: options.academicYear || submission?.academicYear || submission?.period || String(new Date().getFullYear()),
      term: options.term || submission?.term,
    };
  }

  private isDateColumn(column: any) {
    return String(column?.dataType || '').toLowerCase() === 'date' || /date|dob|appointment/i.test(String(column?.columnLabel || column?.columnName || ''));
  }

  private setColumnWidths(worksheet: ExcelJS.Worksheet, columns: any[], columnOffset: number, rows: any[] = []) {
    columns.forEach((column: any, index: number) => {
      const values = rows.map((rowData: any) => String((rowData?.values || rowData)?.[column.columnName] ?? ''));
      const longest = Math.max(String(column.columnLabel || column.columnName || '').length, ...values.map((value) => value.length));
      const sourceKey = resolveCanonicalFieldKey(column);
      const minimum = sourceKey === 'return.serialNumber' ? 8 : this.isDateColumn(column) ? 13 : 11;
      const width = Math.min(24, Math.max(minimum, Math.ceil(Math.min(longest, 21) * 0.85) + 2));
      worksheet.getColumn(index + columnOffset).width = width;
    });
  }

  private wrappedLineCount(value: any, width: number) {
    const text = String(value ?? '');
    if (!text) return 1;
    return Math.max(1, text.split(/\r?\n/).reduce((total, line) => total + Math.ceil(line.length / Math.max(8, Math.floor(width * 1.1))), 0));
  }

  async generateInstitutionalReturnExcel(submissionId: string, schoolId: string, options: ExportOptions = {}): Promise<ExcelJS.Buffer> {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id: submissionId },
      include: { template: { include: { columns: { orderBy: { columnOrder: 'asc' } } } } },
    });
    if (!submission || submission.schoolId !== schoolId) throw new Error('Submission not found');
    const headerOptions = this.returnHeaderOptions(options, submission);
    const config = (submission.template.config || {}) as any;
    const asset = config.workbookAsset;
    if (!asset && !config.sheets?.length) return this.generateStaffReturnExcel(submissionId, schoolId, options);
    const workbook = new ExcelJS.Workbook();
    if (asset) await this.loadWorkbookAsset(workbook, config);
    const rows = (submission.data as any[]) || [];
    const profileValues = await this.getStaffProfileValues(schoolId, rows);
    const columns = submission.template.columns;
    for (const sheetConfig of this.getTemplateSheets(config, submission.template.name)) {
      const sheetColumns = this.columnsForSheet(columns, sheetConfig.key || 'main');
      if (!sheetColumns.length) continue;
      const worksheet = workbook.getWorksheet(sheetConfig.name) || workbook.addWorksheet(sheetConfig.name);
      const headerRow = Number(sheetConfig.headerRow || 4);
      let dataStartRow = Number(sheetConfig.dataStartRow || headerRow + 1);
      worksheet.spliceRows(1, 0, ...Array.from({ length: this.schoolHeaderRows }, () => []));
      this.shiftWorksheetValidations(workbook, worksheet, this.schoolHeaderRows);
      dataStartRow += this.schoolHeaderRows;
       this.writeSchoolHeader(worksheet, headerOptions, sheetConfig.label || submission.template.name, submission.period, sheetColumns.length);
      const columnOffset = this.resolveHeaderColumnOffset(worksheet, headerRow + this.schoolHeaderRows, sheetColumns);
      this.setColumnWidths(worksheet, sheetColumns, columnOffset, rows);
      this.writeColumnHeaders(worksheet, headerRow + this.schoolHeaderRows, sheetColumns, columnOffset);
      this.configurePrintableWorksheet(worksheet, headerRow + this.schoolHeaderRows, dataStartRow + rows.length - 1, columnOffset, columnOffset + sheetColumns.length - 1);
      rows.forEach((rowData: any, rowIndex: number) => {
        const row = rowData?.values || rowData;
        const target = worksheet.getRow(dataStartRow + rowIndex);
        let maxLines = 1;
        sheetColumns.forEach((column: any, columnIndex: number) => {
          const value = this.exportValue(column, row, rowIndex, options, profileValues, rowData?.staffId);
          const cell = target.getCell(columnIndex + columnOffset);
           cell.value = this.coerceExcelValue(value, this.isDateColumn(column) ? 'date' : column.dataType);
           this.applyDateFormat(cell, this.isDateColumn(column) ? 'date' : column.dataType);
           if (resolveCanonicalFieldKey(column) === 'return.serialNumber') cell.numFmt = '0';
          cell.alignment = { ...(cell.alignment || {}), vertical: 'middle', wrapText: true, shrinkToFit: false };
          maxLines = Math.max(maxLines, this.wrappedLineCount(value, Number(worksheet.getColumn(columnIndex + columnOffset).width || 14)));
        });
        target.height = Math.min(180, Math.max(22, maxLines * 16));
      });
    }
    workbook.creator = options.generatedBy || 'SmartTech SaaS';
    workbook.modified = new Date();
    const buffer = await workbook.xlsx.writeBuffer();
    await this.prisma.staffReturnSubmission.update({
      where: { id: submissionId },
      data: { status: submission.status === 'APPROVED' ? 'APPROVED' : 'EXPORTED', generatedBy: options.generatedBy, generatedAt: new Date() },
    });
    return buffer;
  }

  private coerceExcelValue(value: any, dataType?: string) {
    if (value === null || value === undefined || value === '') return '';
    if (dataType === 'number' && typeof value === 'string' && !Number.isNaN(Number(value))) return Number(value);
    if (dataType === 'date') return this.coerceExcelDate(value);
    return value;
  }

  private coerceExcelDate(value: any): Date | '' {
    if (value instanceof Date) {
      if (Number.isNaN(value.getTime())) return '';
      return new Date(Date.UTC(value.getFullYear(), value.getMonth(), value.getDate()));
    }

    if (typeof value === 'number' && Number.isFinite(value)) {
      const excelEpoch = Date.UTC(1899, 11, 30);
      const parsed = new Date(excelEpoch + value * 86400000);
      return Number.isNaN(parsed.getTime()) ? '' : parsed;
    }

    const text = String(value ?? '').trim();
    if (!text) return '';

    const yearMonthDay = text.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/);
    const dayMonthYear = text.match(/^(\d{1,2})[\/-](\d{1,2})[\/-](\d{4})$/);
    const parts = yearMonthDay
      ? [Number(yearMonthDay[1]), Number(yearMonthDay[2]), Number(yearMonthDay[3])]
      : dayMonthYear
        ? [Number(dayMonthYear[3]), Number(dayMonthYear[2]), Number(dayMonthYear[1])]
        : null;

    if (parts) {
      const [year, month, day] = parts;
      const parsed = new Date(Date.UTC(year, month - 1, day));
      if (parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day) return parsed;
      return '';
    }

    const parsed = new Date(text);
    return Number.isNaN(parsed.getTime())
      ? ''
      : new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
  }

  private applyDateFormat(cell: ExcelJS.Cell, dataType?: string) {
    if (dataType === 'date') cell.numFmt = 'dd/mm/yyyy';
  }

  async generateStaffReturnExcel(
    submissionId: string,
    schoolId: string,
    options: ExportOptions = {},
  ): Promise<ExcelJS.Buffer> {
    const submission = await this.prisma.staffReturnSubmission.findUnique({
      where: { id: submissionId },
      include: {
        template: {
          include: {
            columns: { where: { isVisible: true }, orderBy: { columnOrder: 'asc' } },
          },
        },
      },
    });

    if (!submission || submission.schoolId !== schoolId) {
      throw new Error('Submission not found');
    }
    const headerOptions = this.returnHeaderOptions(options, submission);

    const configuredSheets = this.getTemplateSheets(submission.template.config || {}, submission.template.name);
    if (configuredSheets.length > 1) {
      const workbook = new ExcelJS.Workbook();
      const rows = (submission.data as any[]) || [];
      const profileValues = await this.getStaffProfileValues(schoolId, rows);
      for (const sheetConfig of configuredSheets) {
        const sheetColumns = this.columnsForSheet(submission.template.columns, sheetConfig.key || 'main');
        if (!sheetColumns.length) continue;
        const worksheet = workbook.addWorksheet(sheetConfig.name || sheetConfig.key, { pageSetup: { orientation: 'landscape', fitToPage: true } });
         this.writeSchoolHeader(worksheet, headerOptions, sheetConfig.label || submission.template.name, submission.period, sheetColumns.length);
        const headerRow = this.schoolHeaderRows + 1;
        this.setColumnWidths(worksheet, sheetColumns, 1, rows);
        this.writeColumnHeaders(worksheet, headerRow, sheetColumns, 1, { fontColor: 'FFFFFF', fillColor: '1A1A2E', defaultAlignment: 'left' });
        rows.forEach((rowData: any, rowIndex: number) => {
          const sourceRow = rowData?.values || rowData;
          const row = worksheet.getRow(headerRow + rowIndex + 1);
          let maxLines = 1;
          sheetColumns.forEach((column: any, index: number) => {
            const cell = row.getCell(index + 1);
            const value = this.exportValue(column, sourceRow, rowIndex, options, profileValues, rowData?.staffId);
             cell.value = this.coerceExcelValue(value, this.isDateColumn(column) ? 'date' : column.dataType);
             this.applyDateFormat(cell, this.isDateColumn(column) ? 'date' : column.dataType);
             if (resolveCanonicalFieldKey(column) === 'return.serialNumber') cell.numFmt = '0';
            cell.alignment = { vertical: 'middle', wrapText: true, shrinkToFit: false };
            cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
            maxLines = Math.max(maxLines, this.wrappedLineCount(value, Number(worksheet.getColumn(index + 1).width || 14)));
          });
          row.height = Math.min(180, Math.max(22, maxLines * 16));
        });
        this.setColumnWidths(worksheet, sheetColumns, 1, rows);
        worksheet.autoFilter = { from: { row: headerRow, column: 1 }, to: { row: headerRow + rows.length, column: sheetColumns.length } };
        this.configurePrintableWorksheet(worksheet, headerRow, headerRow + rows.length, 1, sheetColumns.length);
      }
      const buffer = await workbook.xlsx.writeBuffer();
      await this.prisma.staffReturnSubmission.update({ where: { id: submissionId }, data: { status: submission.status === 'APPROVED' ? 'APPROVED' : 'EXPORTED', generatedBy: options.generatedBy, generatedAt: new Date() } });
      return buffer;
    }

    const columns = submission.template.columns;
    const rows = (submission.data as any[]) || [];
    const profileValues = await this.getStaffProfileValues(schoolId, rows);
    const workbook = new ExcelJS.Workbook();
    workbook.creator = options.generatedBy || 'SmartTech SaaS';
    workbook.created = new Date();

    const worksheet = workbook.addWorksheet(
      `${submission.template.name} - ${submission.period}`,
      { pageSetup: { orientation: 'landscape', fitToPage: true, margins: {
        left: 0.5, right: 0.5, top: 0.75, bottom: 0.75, header: 0.3, footer: 0.3,
      }}}
    );

     this.writeSchoolHeader(worksheet, headerOptions, submission.template.name, submission.period, columns.length);
    this.setColumnWidths(worksheet, columns, 1, rows);

    // ── Column Headers ──
    const headerBgColor = '1A1A2E';
    const whiteText = 'FFFFFF';
    const darkText = '1A1A2E';

    const columnHeaderRowIndex = this.schoolHeaderRows + 1;
    const headerRow = worksheet.getRow(columnHeaderRowIndex);
    headerRow.height = 32;
    this.setColumnWidths(worksheet, columns, 1, rows);
    this.writeColumnHeaders(worksheet, columnHeaderRowIndex, columns, 1, {
      fontColor: whiteText,
      fillColor: headerBgColor,
      defaultAlignment: 'left',
    });

    // ── Data Rows ──
    let rowIndex = columnHeaderRowIndex + 1;
    for (const rowData of rows) {
      const row = worksheet.getRow(rowIndex);
      const sourceRow = rowData?.values || rowData;
      let maxLines = 1;

      columns.forEach((col, index) => {
        const cell = row.getCell(index + 1);
        const value = this.exportValue(col, sourceRow, rowIndex - columnHeaderRowIndex - 1, options, profileValues, rowData?.staffId);
        cell.value = this.coerceExcelValue(value, this.isDateColumn(col) ? 'date' : col.dataType);
        this.applyDateFormat(cell, this.isDateColumn(col) ? 'date' : col.dataType);
        if (resolveCanonicalFieldKey(col) === 'return.serialNumber') cell.numFmt = '0';

        cell.font = { name: 'Calibri', size: 10, color: { argb: darkText } };
        cell.alignment = {
          horizontal: (col.alignment as any) || 'left',
          vertical: 'middle',
          wrapText: true,
          shrinkToFit: false,
        };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' },
        };

        const strVal = String(value || '');
        const lines = this.wrappedLineCount(strVal, Number(worksheet.getColumn(index + 1).width || 14));
        if (lines > maxLines) maxLines = lines;
      });

      const altBg = rowIndex % 2 === 0 ? { argb: 'FAFAFA' } : { argb: 'FFFFFF' };
      columns.forEach((_, index) => {
        row.getCell(index + 1).fill = {
          type: 'pattern',
          pattern: 'solid',
          fgColor: altBg,
        };
      });

      row.height = Math.max(22, maxLines * 16);
      rowIndex++;
    }

    // ── Set column widths ──
    columns.forEach((col, index) => {
      const width = col.width ? Math.max(col.width / 7, 10) : 18;
      worksheet.getColumn(index + 1).width = Math.max(Number(worksheet.getColumn(index + 1).width || 0), width);
    });

    // ── Auto-filter ──
    if (rows.length > 0 && columns.length > 0) {
      const lastCol = columns.length;
      const lastRow = columnHeaderRowIndex + rows.length;
      worksheet.autoFilter = {
        from: { row: columnHeaderRowIndex, column: 1 },
        to: { row: lastRow, column: lastCol },
      };
    }

    // ── Print settings ──
    this.configurePrintableWorksheet(worksheet, columnHeaderRowIndex, columnHeaderRowIndex + rows.length, 1, columns.length);

    return await workbook.xlsx.writeBuffer();
  }

  async generateStaffProfileExport(
    schoolId: string,
    options: ExportOptions = {},
  ): Promise<ExcelJS.Buffer> {
    const profiles = await this.prisma.staffHrProfile.findMany({
      where: { schoolId },
    });

    const workbook = new ExcelJS.Workbook();
    const worksheet = workbook.addWorksheet('Staff Profiles', {
      pageSetup: { orientation: 'landscape', fitToPage: true },
    });

    this.writeSchoolHeader(worksheet, options, `Staff Profiles (${profiles.length})`, undefined, 8);

    const headers = [
      'Employee #', 'Name', 'Gender', 'Position', 'Grade', 'Status', 'Phone', 'Email',
    ];

    const columnHeaderRowIndex = this.schoolHeaderRows + 1;
    const headerRow = worksheet.getRow(columnHeaderRowIndex);
    headerRow.height = 30;
    headers.forEach((h, i) => {
      const cell = headerRow.getCell(i + 1);
      cell.value = h;
      cell.font = { name: 'Calibri', size: 11, bold: true, color: { argb: 'FFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: '1A1A2E' } };
      cell.alignment = { horizontal: 'center', vertical: 'middle' };
      cell.border = {
        top: { style: 'thin' }, left: { style: 'thin' },
        bottom: { style: 'thin' }, right: { style: 'thin' },
      };
    });

    let rowIdx = columnHeaderRowIndex + 1;
    for (const p of profiles) {
      const row = worksheet.getRow(rowIdx);
      const name = `${p.teacherName || ''}`;
      row.getCell(1).value = p.employeeNumber || '';
      row.getCell(2).value = name;
      row.getCell(3).value = p.gender || '';
      row.getCell(4).value = p.currentPosition || p.substantivePosition || '';
      row.getCell(5).value = p.gradeLevel || '';
      row.getCell(6).value = p.employmentStatus || '';
      row.getCell(7).value = p.phoneNumber || '';
      row.getCell(8).value = p.emailAddress || '';

      for (let i = 1; i <= headers.length; i++) {
        const cell = row.getCell(i);
        cell.font = { name: 'Calibri', size: 10 };
        cell.alignment = { vertical: 'middle', wrapText: true };
        cell.border = {
          top: { style: 'thin' }, left: { style: 'thin' },
          bottom: { style: 'thin' }, right: { style: 'thin' },
        };
        if (rowIdx % 2 === 0) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FAFAFA' } };
        }
      }
      row.height = 22;
      rowIdx++;
    }

    for (let i = 1; i <= headers.length; i++) {
      worksheet.getColumn(i).width = [18, 28, 10, 24, 12, 12, 16, 28][i - 1] || 18;
    }

    this.configurePrintableWorksheet(worksheet, columnHeaderRowIndex, columnHeaderRowIndex + profiles.length, 1, headers.length);

    return await workbook.xlsx.writeBuffer();
  }

  async generateTemplateExcel(
    templateId: string,
    schoolId: string,
    options: ExportOptions = {},
  ): Promise<ExcelJS.Buffer> {
    const template = await this.prisma.staffReturnTemplate.findFirst({
      where: { id: templateId, schoolId },
      include: {
        columns: { where: { isVisible: true }, orderBy: { columnOrder: 'asc' } },
      },
    });

    if (!template) {
      throw new Error('Template not found');
    }

    const columns = template.columns;
    const workbook = new ExcelJS.Workbook();
    const headerOptions = this.returnHeaderOptions(options);
    for (const sheetConfig of this.getTemplateSheets(template.config || {}, template.name)) {
      const sheetColumns = this.columnsForSheet(columns, sheetConfig.key || 'main');
      if (!sheetColumns.length) continue;
      const worksheet = workbook.addWorksheet(sheetConfig.name || template.name, { pageSetup: { orientation: 'landscape', fitToPage: true } });
       this.writeSchoolHeader(worksheet, headerOptions, sheetConfig.label || template.name, headerOptions.period, sheetColumns.length);
      const columnHeaderRowIndex = this.schoolHeaderRows + 1;
      const headerRow = worksheet.getRow(columnHeaderRowIndex);
      headerRow.height = 30;
      this.setColumnWidths(worksheet, sheetColumns, 1);
      this.writeColumnHeaders(worksheet, columnHeaderRowIndex, sheetColumns, 1, { fontColor: 'FFFFFF', fillColor: 'EA6645', defaultAlignment: 'center' });
      for (let i = 0; i < 50; i++) {
        const row = worksheet.getRow(columnHeaderRowIndex + 1 + i);
        for (let j = 0; j < sheetColumns.length; j++) {
          const cell = row.getCell(j + 1);
          cell.border = { top: { style: 'thin' }, left: { style: 'thin' }, bottom: { style: 'thin' }, right: { style: 'thin' } };
          cell.font = { name: 'Calibri', size: 10 };
          cell.alignment = { wrapText: true, vertical: 'middle' };
        }
        row.height = 20;
      }
      sheetColumns.forEach((col, index) => {
         const width = Math.min(24, col.width ? Math.max(col.width / 7, 11) : 18);
         worksheet.getColumn(index + 1).width = width;
      });
      this.configurePrintableWorksheet(worksheet, columnHeaderRowIndex, columnHeaderRowIndex + 50, 1, sheetColumns.length);
    }
    return await workbook.xlsx.writeBuffer();
  }

  private mergeCellsIfNeeded(worksheet: ExcelJS.Worksheet, top: number, left: number, bottom: number, right: number) {
    if (top === bottom && left === right) return;
    const master = worksheet.getCell(top, left) as any;
    if (master.isMerged && master.master?.address === master.address) return;
    try {
      worksheet.mergeCells(top, left, bottom, right);
    } catch (error: any) {
      if (!String(error?.message || '').includes('Cannot merge already merged cells')) throw error;
      worksheet.unMergeCells(top, left, bottom, right);
      worksheet.mergeCells(top, left, bottom, right);
    }
  }

  private writeSchoolHeader(
    worksheet: ExcelJS.Worksheet,
    options: ExportOptions,
    returnName: string,
    period: string | undefined,
    requestedColumns: number,
  ) {
    const columnCount = Math.max(1, worksheet.columnCount, requestedColumns);
    const detailParts = [
      options.address,
      options.ward && `Ward: ${options.ward}`,
      options.constituency && `Constituency: ${options.constituency}`,
      options.district && `District: ${options.district}`,
      options.province && `Province: ${options.province}`,
      options.zone && `Zone: ${options.zone}`,
      options.schoolType && `School Type: ${options.schoolType}`,
    ].filter(Boolean);
    const contactParts = [
      options.emisNumber && `EMIS: ${options.emisNumber}`,
      options.registrationNumber && `Registration No.: ${options.registrationNumber}`,
      options.phone && `Tel: ${options.phone}`,
      options.email && `Email: ${options.email}`,
      options.website,
    ].filter(Boolean);
    const title = String(options.schoolName || 'School').trim();
    const brandColor = '17324D';
    const accentColor = 'D8A54A';

    for (let rowIndex = 1; rowIndex <= this.schoolHeaderRows; rowIndex++) {
      this.mergeCellsIfNeeded(worksheet, rowIndex, 1, rowIndex, columnCount);
      const row = worksheet.getRow(rowIndex);
      row.hidden = false;
      row.outlineLevel = 0;
      row.getCell(1).alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
      row.getCell(1).border = { bottom: { style: rowIndex === this.schoolHeaderRows ? 'medium' : 'thin', color: { argb: accentColor } } };
    }

    const schoolTitleCell = worksheet.getCell(1, 1);
    schoolTitleCell.value = title.toLocaleUpperCase();
    schoolTitleCell.font = { name: 'Arial', size: 18, bold: true, color: { argb: brandColor } };
    schoolTitleCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8E8' } };
    worksheet.getRow(1).height = 34;

    const detailsText = detailParts.join('   |   ') || 'School details';
    const detailsCell = worksheet.getCell(2, 1);
    detailsCell.value = detailsText;
    detailsCell.font = { name: 'Arial', size: 10, color: { argb: '263746' } };
    detailsCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEF3F7' } };
    worksheet.getRow(2).height = Math.min(48, Math.max(24, Math.ceil(detailsText.length / 90) * 16));

    const contactCell = worksheet.getCell(3, 1);
    const contactText = [options.motto && `“${options.motto}”`, ...contactParts].filter(Boolean).join('   |   ') || 'School contact and registration details';
    contactCell.value = contactText;
    contactCell.font = { name: 'Arial', size: 9, color: { argb: '455A64' }, italic: Boolean(options.motto) };
    contactCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'F7F9FB' } };
    worksheet.getRow(3).height = Math.min(42, Math.max(22, Math.ceil(contactText.length / 100) * 14));

    const reportCell = worksheet.getCell(4, 1);
    const reportParts = [returnName, `Period: ${period || 'Not specified'}`, `Term: ${options.term || 'Not specified'}`, `Academic Year: ${options.academicYear || String(new Date().getFullYear())}`, `Timestamp: ${new Date().toISOString()}`];
    reportCell.value = reportParts.join('   |   ');
    reportCell.font = { name: 'Arial', size: 10, bold: true, color: { argb: brandColor } };
    reportCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8E8' } };
    worksheet.getRow(4).height = 26;
  }

  private resolveHeaderColumnOffset(worksheet: ExcelJS.Worksheet, headerRowIndex: number, columns: any[]) {
    const firstLabel = this.normalizeHeaderLabel(columns[0]?.columnLabel || columns[0]?.columnName);
    if (!firstLabel) return 1;

    for (let columnIndex = 1; columnIndex <= worksheet.columnCount; columnIndex++) {
      const value = this.normalizeHeaderLabel(worksheet.getRow(headerRowIndex).getCell(columnIndex).value);
      if (value === firstLabel) return columnIndex;
    }
    return 1;
  }

  private writeColumnHeaders(
    worksheet: ExcelJS.Worksheet,
    rowIndex: number,
    columns: any[],
    columnOffset: number,
    options: { fontColor?: string; fillColor?: string; defaultAlignment?: 'left' | 'center' } = {},
  ) {
    const row = worksheet.getRow(rowIndex);
    let requiredHeight = row.height || 30;

    columns.forEach((column: any, index: number) => {
      const label = String(column.columnLabel || column.columnName || '').trim();
      const cell = row.getCell(index + columnOffset);
      const width = worksheet.getColumn(index + columnOffset).width || 12;
      const charactersPerLine = Math.max(8, Math.floor(width * 1.1));
      const lineCount = Math.max(1, Math.ceil(label.length / charactersPerLine));
      requiredHeight = Math.max(requiredHeight, Math.min(150, lineCount * 15 + 12));

      cell.value = label;
      cell.font = {
        ...(cell.font || {}),
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: options.fontColor || '1A1A2E' },
      };
      if (options.fillColor) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: options.fillColor } };
      } else if (!cell.fill || cell.fill.type === 'none') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'EEF3F7' } };
      }
      cell.alignment = {
        ...(cell.alignment || {}),
        horizontal: (column.alignment as any) || options.defaultAlignment || 'center',
        vertical: 'middle',
        wrapText: true,
        shrinkToFit: false,
      };
      cell.border = {
        top: { style: 'thin' },
        left: { style: 'thin' },
        bottom: { style: 'thin' },
        right: { style: 'thin' },
      };
    });

    row.height = requiredHeight;
  }

  private normalizeHeaderLabel(value: any) {
    return String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  private async getStaffProfileValues(schoolId: string, rows: any[]) {
    const staffIds = [...new Set(rows.map((row) => row?.staffId).filter(Boolean))];
    if (!staffIds.length || !this.prisma.staffHrProfile?.findMany) return new Map<string, any>();
    const profiles = await this.prisma.staffHrProfile.findMany({
      where: { schoolId, staffId: { in: staffIds } },
      select: { staffId: true, employeeNumber: true, district: true, payrollPoint: true, dynamicFields: true },
    });
    const teachers = this.prisma.teacher?.findMany
      ? await this.prisma.teacher.findMany({ where: { schoolId, id: { in: staffIds } }, select: { id: true, employeeNo: true } })
      : [];
    const employeeNumbers = new Map(teachers.map((teacher: any) => [teacher.id, teacher.employeeNo]));
    return new Map(profiles.map((profile: any) => [profile.staffId, { ...profile, employeeNumber: employeeNumbers.get(profile.staffId) || profile.employeeNumber }]));
  }

  private exportValue(column: any, row: Record<string, any>, rowIndex: number, options: ExportOptions, profileValues: Map<string, any>, staffId?: string) {
    const sourceKey = resolveCanonicalFieldKey(column);
    const profile = staffId ? profileValues.get(staffId) : undefined;
    if (sourceKey === 'return.serialNumber') return rowIndex + 1;
    if (sourceKey === 'school.district' && options.district) return options.district;
    if (sourceKey === 'staff.district' && profile?.district) return profile.district;
    if (sourceKey === 'staff.payrollPoint' && profile?.payrollPoint) return profile.payrollPoint;
    const dynamicFields = (profile?.dynamicFields || {}) as Record<string, any>;
    const dynamicKey = sourceKey.replace(/^staff\./, '');
    const exactSource = resolveExactCanonicalFieldKey(column.columnLabel);
    const staleMapping = Boolean(exactSource && exactSource !== (column.validationRules as any)?.source);
    const declaredOptions = Array.isArray(column.options) && column.options.length ? column.options : extractHeaderOptions(column.columnLabel);
    if (sourceKey === 'staff.employeeNumber' && profile?.employeeNumber) return profile.employeeNumber;
    if (Object.prototype.hasOwnProperty.call(dynamicFields, dynamicKey)) {
      const canonicalValue = dynamicFields[dynamicKey];
      if (!declaredOptions.length || declaredOptions.some((option: any) => String(option).toLowerCase() === String(canonicalValue ?? '').toLowerCase())) return canonicalValue ?? '';
      return '';
    }
    if (staleMapping && (sourceKey === 'staff.staffPresence' || sourceKey === 'staff.reasonForNonAvailability')) return '';
    return row[column.columnName] ?? '';
  }

  private configurePrintableWorksheet(worksheet: ExcelJS.Worksheet, headerRow: number, lastRow: number, firstColumn: number, lastColumn: number) {
    worksheet.pageSetup = {
      ...(worksheet.pageSetup || {}),
      paperSize: 9,
      orientation: 'landscape',
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
      margins: { left: 0.25, right: 0.25, top: 0.5, bottom: 0.5, header: 0.2, footer: 0.2 },
    };
    worksheet.pageSetup.printTitlesRow = `1:${Math.max(1, headerRow)}`;
    worksheet.views = [{ state: 'normal', showGridLines: false }];
    if (firstColumn > 0 && lastColumn >= firstColumn) worksheet.pageSetup.printArea = `${this.excelColumnName(firstColumn)}1:${this.excelColumnName(lastColumn)}${Math.max(headerRow, lastRow)}`;
  }

  private excelColumnName(column: number) {
    let value = Math.max(1, Math.floor(column));
    let name = '';
    while (value > 0) {
      const remainder = (value - 1) % 26;
      name = String.fromCharCode(65 + remainder) + name;
      value = Math.floor((value - 1) / 26);
    }
    return name;
  }

  private shiftWorksheetValidations(workbook: ExcelJS.Workbook, worksheet: ExcelJS.Worksheet, rowsInserted: number) {
    workbook.definedNames.spliceRows(worksheet.name, 1, 0, rowsInserted);
    Object.values(worksheet.tables).forEach((table: any) => {
      const tableRef = table.model?.tableRef;
      if (!tableRef) return;
      const shiftRef = (reference: string) => reference.replace(/^(\$?[A-Z]{1,3}\$?)?(\d+):(\$?[A-Z]{1,3}\$?)(\d+)$/, (_match: string, startColumn = '', startRow: string, endColumn: string, endRow: string) =>
        `${startColumn}${Number(startRow) + rowsInserted}:${endColumn}${Number(endRow) + rowsInserted}`);
      table.model.tableRef = shiftRef(tableRef);
      if (table.model.autoFilter?.ref) table.model.autoFilter.ref = shiftRef(table.model.autoFilter.ref);
    });
    const existing = worksheet.dataValidations.model as Record<string, any>;
    const shifted: Record<string, any> = {};
    const shiftReferences = (references: string) => references.replace(/(\$?[A-Z]{1,3}\$?)(\d+)/g, (_match, column: string, row: string) => `${column}${Number(row) + rowsInserted}`);

    for (const [range, rule] of Object.entries(existing)) {
      shifted[shiftReferences(range)] = {
        ...rule,
        formulae: Array.isArray(rule.formulae) ? rule.formulae.map((formula: any) => typeof formula === 'string' ? shiftReferences(formula) : formula) : rule.formulae,
      };
    }
    worksheet.dataValidations.model = shifted;
  }
}
