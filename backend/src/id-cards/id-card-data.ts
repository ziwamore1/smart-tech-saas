import type { IdCardDesign, IdCardSettings } from './id-card.types';

export const MINISTRY_HEADER_NAME = 'MINISTRY OF EDUCATION';
export const MINISTRY_HEADER_SUBTITLE = 'REPUBLIC OF ZAMBIA';
export const MINISTRY_LOGO_PATH = '/ministry/coat-of-arms-zambia.png';

export type CardFeatureFlags = {
  schoolHeader?: boolean;
  studentPhoto?: boolean;
  examNumber?: boolean;
  validity?: boolean;
  qrCode?: boolean;
  barcode?: boolean;
  guardianDetails?: boolean;
};

export type CardStudentData = {
  school: {
    name: string;
    logo?: string;
    address?: string;
    phone?: string;
    email?: string;
    website?: string;
    motto?: string;
    showMinistryHeader?: boolean;
  };
  ministry: {
    enabled: boolean;
    name: string;
    subtitle: string;
    logo?: string;
  };
  student: {
    fullName: string;
    idNumber: string;
    examNumber?: string;
    photo?: string;
    course?: string;
    className?: string;
    academicYear?: string;
    dateOfBirth?: string;
    bloodGroup?: string;
    emergencyContact?: string;
    verificationUrl?: string;
    validFrom?: string;
    validUntil?: string;
    validityPeriod?: string;
  };
  guardian: {
    name?: string;
    phone?: string;
  };
  features?: CardFeatureFlags;
};

export type IdCardElement = IdCardDesign['front']['elements'][number];

export function applyCardSettings(settings: IdCardSettings | undefined, data: CardStudentData): CardStudentData {
  const ministryEnabled = settings?.ministryHeader === 'show' ? true : settings?.ministryHeader === 'hide' ? false : Boolean(data.ministry?.enabled ?? data.school?.showMinistryHeader);
  return {
    ...data,
    ministry: { ...data.ministry, enabled: ministryEnabled },
    features: {
      schoolHeader: settings?.showSchoolHeader ?? data.features?.schoolHeader ?? true,
      studentPhoto: settings?.showStudentPhoto ?? data.features?.studentPhoto ?? true,
      examNumber: settings?.showExamNumber ?? data.features?.examNumber ?? true,
      validity: settings?.showValidity ?? data.features?.validity ?? true,
      qrCode: settings?.showQrCode ?? data.features?.qrCode ?? true,
      barcode: settings?.showBarcode ?? data.features?.barcode ?? true,
      guardianDetails: settings?.showGuardianDetails ?? data.features?.guardianDetails ?? true,
    },
  };
}

export function isBindingActive(binding: string | undefined, data: CardStudentData): boolean {
  if (!binding) return true;
  if (binding.startsWith('ministry.')) return Boolean(data.ministry?.enabled);
  if (binding.startsWith('school.')) return data.features?.schoolHeader !== false;
  if (binding === 'student.photo') return data.features?.studentPhoto !== false;
  if (binding === 'student.examNumber') return data.features?.examNumber !== false;
  if (binding.startsWith('student.valid')) return data.features?.validity !== false;
  if (binding.startsWith('guardian.')) return data.features?.guardianDetails !== false;
  return true;
}

export function isElementActive(element: IdCardElement, data: CardStudentData): boolean {
  if (!element.visible) return false;
  if (element.type === 'qr' && data.features?.qrCode === false) return false;
  if (element.type === 'barcode' && data.features?.barcode === false) return false;
  const binding = 'binding' in element ? element.binding : undefined;
  return isBindingActive(binding, data);
}

export function resolveBinding(binding: string | undefined, data: CardStudentData): string {
  if (!binding || !isBindingActive(binding, data)) return '';
  const [scope, field] = binding.split('.');
  const record = (data as unknown as Record<string, Record<string, unknown> | undefined>)[scope];
  if (!record || typeof record !== 'object') return '';
  const value = record[field];
  return value === null || value === undefined ? '' : String(value);
}

export function resolveElementText(element: Extract<IdCardElement, { type: 'text' }>, data: CardStudentData): string {
  if (element.binding) return resolveBinding(element.binding, data);
  return element.text.replace(/\{\{([^}]+)\}\}/g, (_, binding: string) => resolveBinding(binding.trim(), data));
}

function extractYear(value?: string | null): number | undefined {
  const match = String(value || '').match(/(19|20)\d{2}/);
  return match ? Number(match[0]) : undefined;
}

export function computeCardValidity(input: {
  className?: string | null;
  grade?: string | null;
  levelName?: string | null;
  academicYearName?: string | null;
  startDate?: Date | null;
}): { validFrom: string; validUntil: string; validityPeriod: string } {
  const label = `${input.className || ''} ${input.levelName || ''} ${input.grade || ''}`;
  const startYear =
    extractYear(input.academicYearName) ||
    (input.startDate ? input.startDate.getUTCFullYear() : undefined) ||
    new Date().getUTCFullYear();

  let fromYear = startYear;
  let untilYear = startYear + 3;

  const formMatch = label.match(/\bform\s*([1-6])\b/i);
  const gradeMatch = label.match(/\bgrade\s*([1-9]|1[0-2])\b/i);
  const level = (input.levelName || '').toLowerCase();

  if (formMatch) {
    const form = Number(formMatch[1]);
    if (form >= 1 && form <= 4) {
      fromYear = startYear - (form - 1);
      untilYear = fromYear + 3;
    } else {
      fromYear = startYear;
      untilYear = startYear + 1;
    }
  } else if (gradeMatch) {
    const grade = Number(gradeMatch[1]);
    if (grade >= 8 && grade <= 12) {
      fromYear = startYear - (grade - 8);
      untilYear = fromYear + 4;
    } else if (grade >= 1 && grade <= 7) {
      fromYear = startYear - (grade - 1);
      untilYear = fromYear + 6;
    }
  } else if (/upper\s*6/.test(level)) {
    fromYear = startYear - 1;
    untilYear = startYear;
  } else if (/lower\s*6/.test(level)) {
    fromYear = startYear;
    untilYear = startYear + 1;
  }

  if (untilYear < startYear) untilYear = startYear;
  return {
    validFrom: String(fromYear),
    validUntil: String(untilYear),
    validityPeriod: `${fromYear} \u2013 ${untilYear}`,
  };
}
