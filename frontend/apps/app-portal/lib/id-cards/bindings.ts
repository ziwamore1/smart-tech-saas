import type { IdElement } from './types';

export type StudentCardData = {
  school?: {
    name?: string;
    logo?: string | null;
    address?: string | null;
    phone?: string | null;
    email?: string | null;
    website?: string | null;
    motto?: string | null;
  };
  student?: {
    fullName?: string;
    idNumber?: string;
    photo?: string | null;
    course?: string;
    className?: string;
    academicYear?: string;
    dateOfBirth?: string;
    bloodGroup?: string;
    emergencyContact?: string;
    verificationUrl?: string;
  };
  guardian?: { name?: string; phone?: string };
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
    photo: null,
    course: 'Grade 12 — Natural Sciences',
    className: 'Grade 12A',
    academicYear: '2026 / 2027',
    dateOfBirth: '12 Mar 2008',
    bloodGroup: 'O+',
    emergencyContact: '+260 977 123 456',
    verificationUrl: 'https://app.smarttechsaas.com/verify/student/sample',
  },
  guardian: { name: 'Grace Mwale', phone: '+260 977 123 456' },
};

export const TEXT_BINDINGS: { value: string; label: string }[] = [
  { value: '', label: 'Static text (no binding)' },
  { value: 'student.fullName', label: 'Student full name' },
  { value: 'student.idNumber', label: 'Student ID / admission number' },
  { value: 'student.course', label: 'Course / programme' },
  { value: 'student.className', label: 'Class' },
  { value: 'student.academicYear', label: 'Academic year' },
  { value: 'student.dateOfBirth', label: 'Date of birth' },
  { value: 'student.bloodGroup', label: 'Blood group' },
  { value: 'student.emergencyContact', label: 'Emergency contact' },
  { value: 'guardian.name', label: 'Guardian name' },
  { value: 'guardian.phone', label: 'Guardian phone' },
  { value: 'student.verificationUrl', label: 'Verification URL (text)' },
  { value: 'school.name', label: 'School name' },
  { value: 'school.motto', label: 'School motto' },
  { value: 'school.address', label: 'School address' },
  { value: 'school.phone', label: 'School phone' },
  { value: 'school.email', label: 'School email' },
  { value: 'school.website', label: 'School website' },
];

export const IMAGE_BINDINGS: { value: 'student.photo' | 'school.logo'; label: string }[] = [
  { value: 'student.photo', label: 'Student photo' },
  { value: 'school.logo', label: 'School logo' },
];

export function resolveBinding(binding: string | undefined, data: StudentCardData): string {
  if (!binding) return '';
  const [scope, field] = binding.split('.');
  const record = data[scope as keyof StudentCardData];
  if (!record || typeof record !== 'object') return '';
  return String((record as Record<string, string | null | undefined>)[field] || '');
}

export function resolveElementText(element: Extract<IdElement, { type: 'text' }>, data: StudentCardData): string {
  if (element.binding) return resolveBinding(element.binding, data);
  return element.text.replace(/\{\{([^}]+)\}\}/g, (_, binding: string) => resolveBinding(binding, data));
}

export function resolveImageSource(element: Extract<IdElement, { type: 'image' }>, data: StudentCardData): string {
  if (element.binding === 'student.photo') return element.src || data.student?.photo || '';
  if (element.binding === 'school.logo') return element.src || data.school?.logo || '';
  return element.src;
}
