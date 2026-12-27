import type { IdCardSettings, IdElement, ImageBinding } from './types';

export const MINISTRY_HEADER_NAME = 'MINISTRY OF EDUCATION';
export const MINISTRY_HEADER_SUBTITLE = 'REPUBLIC OF ZAMBIA';
export const MINISTRY_LOGO_URL = '/ministry/coat-of-arms-zambia.png';

export type CardFeatureFlags = {
  schoolHeader?: boolean;
  studentPhoto?: boolean;
  examNumber?: boolean;
  validity?: boolean;
  qrCode?: boolean;
  barcode?: boolean;
  guardianDetails?: boolean;
};

export type StudentCardData = {
  school?: {
    name?: string;
    logo?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    motto?: string | null;
    showMinistryHeader?: boolean;
  };
  ministry?: {
    enabled?: boolean;
    name?: string;
    subtitle?: string;
    logo?: string | null;
  };
  headTeacher?: { signature?: string | null };
  student?: {
    fullName?: string;
    idNumber?: string;
    examNumber?: string;
    photo?: string | null;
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
  guardian?: { name?: string; phone?: string };
  features?: CardFeatureFlags;
};

export const SAMPLE_CARD_DATA: StudentCardData = {
  school: {
    name: 'Adastra Secondary School',
    logo: null,
    address: 'P.O. Box 31120, Lusaka, Zambia',
    phone: '+260 211 123 456',
    email: 'info@adastrasecondary.ac.zm',
    website: 'www.adastrasecondary.ac.zm',
    motto: 'Knowledge • Integrity • Service',
  },
  student: {
    fullName: 'Chanda Mwale',
    idNumber: 'ADM-2026-0148',
    examNumber: 'ECZ-2026-0148',
    photo: null,
    course: 'Grade 12 — Natural Sciences',
    className: 'Grade 12A',
    academicYear: '2026 / 2027',
    dateOfBirth: '12 Mar 2008',
    bloodGroup: 'O+',
    emergencyContact: '+260 977 123 456',
    verificationUrl: 'https://app.smarttechsaas.com/verify/student/sample',
    validFrom: '2026',
    validUntil: '2029',
    validityPeriod: '2026 – 2029',
  },
  ministry: {
    enabled: false,
    name: MINISTRY_HEADER_NAME,
    subtitle: MINISTRY_HEADER_SUBTITLE,
    logo: MINISTRY_LOGO_URL,
  },
  guardian: { name: 'Grace Mwale', phone: '+260 977 123 456' },
};

type BrandingLike = {
  name?: string | null;
  motto?: string | null;
  logoUrl?: string | null;
  logo?: string | null;
  address?: string | null;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  showMinistryHeader?: boolean | null;
};

export function buildBrandedCardData(branding?: BrandingLike | null, student?: StudentCardData['student']): StudentCardData | undefined {
  if (!branding) return undefined;
  return {
    ...SAMPLE_CARD_DATA,
    school: {
      name: branding.name || '',
      logo: branding.logoUrl || branding.logo || null,
      address: branding.address || '',
      phone: branding.phone || '',
      email: branding.email || '',
      website: branding.website || '',
      motto: branding.motto || '',
      showMinistryHeader: Boolean(branding.showMinistryHeader),
    },
    ministry: {
      enabled: Boolean(branding.showMinistryHeader),
      name: MINISTRY_HEADER_NAME,
      subtitle: MINISTRY_HEADER_SUBTITLE,
      logo: MINISTRY_LOGO_URL,
    },
    student: student || SAMPLE_CARD_DATA.student,
    guardian: student ? undefined : SAMPLE_CARD_DATA.guardian,
  };
}

export const TEXT_BINDINGS: { value: string; label: string }[] = [
  { value: '', label: 'Static text (no binding)' },
  { value: 'student.fullName', label: 'Student full name' },
  { value: 'student.idNumber', label: 'Student ID / admission number' },
  { value: 'student.examNumber', label: 'Examination / candidate number' },
  { value: 'student.course', label: 'Course / programme' },
  { value: 'student.className', label: 'Class' },
  { value: 'student.academicYear', label: 'Academic year' },
  { value: 'student.dateOfBirth', label: 'Date of birth' },
  { value: 'student.bloodGroup', label: 'Blood group' },
  { value: 'student.emergencyContact', label: 'Emergency contact' },
  { value: 'student.verificationUrl', label: 'Verification URL (text)' },
  { value: 'student.validFrom', label: 'Card valid from (year)' },
  { value: 'student.validUntil', label: 'Card valid until (year)' },
  { value: 'student.validityPeriod', label: 'Validity period (e.g. 2026 – 2029)' },
  { value: 'guardian.name', label: 'Guardian name' },
  { value: 'guardian.phone', label: 'Guardian phone' },
  { value: 'school.name', label: 'School name' },
  { value: 'school.motto', label: 'School motto' },
  { value: 'school.address', label: 'School address' },
  { value: 'school.phone', label: 'School phone' },
  { value: 'school.email', label: 'School email' },
  { value: 'school.website', label: 'School website' },
  { value: 'ministry.name', label: 'Ministry header name (shown when enabled)' },
  { value: 'ministry.subtitle', label: 'Ministry header subtitle (shown when enabled)' },
];

export const IMAGE_BINDINGS: { value: ImageBinding; label: string }[] = [
  { value: 'student.photo', label: 'Student photo' },
  { value: 'school.logo', label: 'School logo' },
  { value: 'ministry.logo', label: 'Ministry Coat of Arms (shown when enabled)' },
  { value: 'headTeacher.signature', label: 'Head Teacher digital signature' },
];

export function applyCardSettings(settings: IdCardSettings | undefined, data: StudentCardData): StudentCardData {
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

export function isBindingActive(binding: string | undefined, data: StudentCardData): boolean {
  if (!binding) return true;
  if (binding.startsWith('ministry.')) return Boolean(data.ministry?.enabled);
  if (binding.startsWith('school.')) return data.features?.schoolHeader !== false;
  if (binding === 'student.photo') return data.features?.studentPhoto !== false;
  if (binding === 'student.examNumber') return data.features?.examNumber !== false;
  if (binding.startsWith('student.valid')) return data.features?.validity !== false;
  if (binding.startsWith('guardian.')) return data.features?.guardianDetails !== false;
  return true;
}

export function isElementActive(element: IdElement, data: StudentCardData): boolean {
  if (!element.visible) return false;
  if (element.type === 'qr' && data.features?.qrCode === false) return false;
  if (element.type === 'barcode' && data.features?.barcode === false) return false;
  const binding = 'binding' in element ? element.binding : undefined;
  return isBindingActive(binding, data);
}

export function resolveBinding(binding: string | undefined, data: StudentCardData): string {
  if (!binding || !isBindingActive(binding, data)) return '';
  const [scope, field] = binding.split('.');
  const record = data[scope as keyof StudentCardData];
  if (!record || typeof record !== 'object') return '';
  return String((record as Record<string, string | null | undefined>)[field] || '');
}

export function resolveElementText(element: Extract<IdElement, { type: 'text' }>, data: StudentCardData): string {
  if (element.binding) return resolveBinding(element.binding, data);
  return element.text.replace(/\{\{([^}]+)\}\}/g, (_, binding: string) => resolveBinding(binding.trim(), data));
}

export function resolveImageSource(element: Extract<IdElement, { type: 'image' }>, data: StudentCardData): string {
  if (!isBindingActive(element.binding, data)) return '';
  if (element.binding === 'student.photo') return element.src || data.student?.photo || '';
  if (element.binding === 'school.logo') return element.src || data.school?.logo || '';
  if (element.binding === 'ministry.logo') return element.src || data.ministry?.logo || '';
  if (element.binding === 'headTeacher.signature') return element.src || data.headTeacher?.signature || '';
  return element.src;
}
