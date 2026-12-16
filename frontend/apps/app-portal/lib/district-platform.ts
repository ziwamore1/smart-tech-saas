import { api } from '@/lib/api';

export type AdministrativeScope = {
  assignments: Array<{
    id: string;
    title?: string | null;
    assignmentType?: string;
    office?: {
      id: string;
      name: string;
      officeType?: string;
      organisation?: {
        id: string;
        name: string;
        code: string;
        kind: string;
        province?: { id: string; name: string; code: string } | null;
        district?: { id: string; name: string; code: string } | null;
        branding?: { themeId?: string; primary?: string; accent?: string; background?: string; surface?: string; dashboardWidgets?: string[] } | null;
      };
    };
    desk?: { name: string; code: string } | null;
    permissions?: Array<{ permission: string }>;
  }>;
  delegations: Array<unknown>;
};

export type SchoolRegistryPage = {
  data: Array<{
    id: string;
    name: string;
    registrationNumber?: string | null;
    emisNumber?: string | null;
    province?: { name: string; code: string } | null;
    district?: { name: string; code: string } | null;
    zone?: { name: string; code: string } | null;
    administrativeAssignments?: Array<{
      district?: { name: string; code: string; province?: { name: string; code: string } };
      zone?: { name: string; code: string } | null;
    }>;
  }>;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
};

export type InstitutionalReportDefinition = {
  id: string;
  code: string;
  name: string;
  description?: string | null;
  ownerScopeType: string;
  sensitivity: string;
  isActive: boolean;
  versions?: Array<{
    id: string;
    version: number;
    status: 'DRAFT' | 'PUBLISHED' | 'RETIRED';
    schema: Record<string, unknown>;
    fieldMappings?: Record<string, unknown>;
    validationRules?: unknown[];
  }>;
};

export type InstitutionalReportRequest = {
  id: string;
  reference: string;
  title: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  dueAt: string;
  status: 'OPEN' | 'CLOSED' | 'CANCELLED';
  instructions?: string | null;
  district?: { id: string; name: string; code: string };
  targets?: Array<{ id: string; schoolId: string; status: string }>;
};

export const districtPlatformApi = {
  scope: () => api.get<AdministrativeScope>('/administration/scope/me'),
  organisations: () => api.get('/administration/organisations'),
  updateOrganisationBranding: (organisationId: string, data: Record<string, unknown>) => api.patch(`/administration/organisations/${organisationId}/branding`, data),
  offices: (organisationId?: string) => api.get('/administration/offices', { params: organisationId ? { organisationId } : undefined }),
  officerAssignments: () => api.get('/administration/officer-assignments'),
  createOfficerAccount: (data: Record<string, unknown>) => api.post('/administration/officer-accounts', data),
  createDesk: (data: Record<string, unknown>) => api.post('/administration/desks', data),
  provinces: (countryId?: string) => api.get('/administration/geography/provinces', { params: countryId ? { countryId } : undefined }),
  districts: (provinceId?: string) => api.get('/administration/geography/districts', { params: provinceId ? { provinceId } : undefined }),
  schools: (params?: { provinceId?: string; districtId?: string; page?: number; pageSize?: number }) =>
    api.get<SchoolRegistryPage>('/administration/registry/schools', { params }),
  reportDefinitions: () => api.get<InstitutionalReportDefinition[]>('/administration/templates/reports'),
  reportRequests: () => api.get<InstitutionalReportRequest[]>('/administration/report-requests'),
  reportRequest: (id: string) => api.get<InstitutionalReportRequest>(`/administration/report-requests/${id}`),
};

export const MINISTRY_ALIGNED_REPORT_FORMATS = [
  {
    code: 'SCHOOL_PROFILE',
    name: 'School profile and institution census',
    cadence: 'Annual / update-on-change',
    evidence: 'Common EMIS-style profile fields',
    description: 'Institution identity, registration, location, ownership, facilities and administrative assignment.',
    fields: ['School identity and EMIS reference', 'Location and administrative hierarchy', 'Institution type and ownership', 'Facilities and WASH indicators'],
  },
  {
    code: 'ENROLMENT_LEARNER',
    name: 'Learner enrolment and characteristics',
    cadence: 'Annual / termly update',
    evidence: 'Education statistics reporting pattern',
    description: 'Learner counts disaggregated by grade, sex, age band and relevant inclusion indicators.',
    fields: ['Grade or level enrolment', 'Sex and age-band counts', 'New admissions and transfers', 'Learner support and inclusion indicators'],
  },
  {
    code: 'TEACHER_STAFF_RETURN',
    name: 'Teacher and staff return',
    cadence: 'Annual / staffing change',
    evidence: 'Institutional workforce return pattern',
    description: 'Teaching and non-teaching staff positions, deployment, qualifications and vacancy signals.',
    fields: ['Staff identity and position', 'Deployment and subject responsibility', 'Qualification and training', 'Active, acting and vacancy status'],
  },
  {
    code: 'ATTENDANCE_PRESENCE',
    name: 'Learner attendance and presence',
    cadence: 'Monthly / termly',
    evidence: 'Operational monitoring format',
    description: 'Attendance, absence, late arrival and chronic absence summaries with transparent denominators.',
    fields: ['Instruction days and attendance denominator', 'Present, absent, late and excused counts', 'Grade and sex disaggregation', 'Chronic absence flags'],
  },
  {
    code: 'ASSESSMENT_RESULTS',
    name: 'Assessment and learning outcomes summary',
    cadence: 'Termly / annual',
    evidence: 'Results and assessment reporting pattern',
    description: 'Aggregated achievement, completion and subject performance summaries; learner-level exports remain permissioned.',
    fields: ['Assessment period and instrument', 'Participation and completion', 'Subject or learning-area summaries', 'Disaggregation and quality notes'],
  },
  {
    code: 'INFRASTRUCTURE_WASH',
    name: 'Infrastructure, WASH and learning environment',
    cadence: 'Annual / inspection cycle',
    evidence: 'School facilities monitoring pattern',
    description: 'Learning spaces, water, sanitation, accessibility, safety and priority needs.',
    fields: ['Classrooms and learning spaces', 'Water and sanitation availability', 'Accessibility and safety', 'Maintenance and priority needs'],
  },
] as const;

export type ReportOutputFormat = 'PDF' | 'XLSX' | 'CSV' | 'JSON';

export function unwrapDistrictData<T>(response: { data?: unknown }): T {
  // The Axios response interceptor already removes the transport envelope.
  // Keep payload objects that legitimately contain a `data` property, such as
  // paginated registry responses.
  return response?.data as T;
}

export function csvFromRows(rows: Array<Record<string, unknown>>): string {
  if (!rows.length) return '';
  const columns = Array.from(new Set(rows.flatMap((row) => Object.keys(row))));
  const escape = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return [columns.map(escape).join(','), ...rows.map((row) => columns.map((column) => escape(row[column])).join(','))].join('\n');
}

export function downloadText(filename: string, contents: string, mime = 'text/plain;charset=utf-8') {
  if (typeof window === 'undefined') return;
  const blob = new Blob([contents], { type: mime });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  URL.revokeObjectURL(url);
}
