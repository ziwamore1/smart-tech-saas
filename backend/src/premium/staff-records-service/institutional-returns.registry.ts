export interface CanonicalField {
  key: string;
  label: string;
  scope: 'staff' | 'school';
  type: 'text' | 'date' | 'number' | 'lookup';
  aliases: string[];
}

const staffFields: CanonicalField[] = [
  { key: 'return.serialNumber', label: 'Serial Number', scope: 'staff', type: 'number', aliases: ['sn', 's n', 'serial', 'serial no', 'serial number'] },
  { key: 'staff.fullName', label: 'Full Name', scope: 'staff', type: 'text', aliases: ['staff name', 'teacher name'] },
  { key: 'staff.surname', label: 'Surname', scope: 'staff', type: 'text', aliases: ['last name', 'employee surname', 'employee last name', 'employees surname', 'employees last name'] },
  { key: 'staff.firstName', label: 'First Name', scope: 'staff', type: 'text', aliases: ['given name', 'employee first name', 'employees first name'] },
  { key: 'staff.middleName', label: 'Middle Name', scope: 'staff', type: 'text', aliases: ['other name', 'other names', 'employee middle name', 'employees middle name'] },
  { key: 'staff.nrcNumber', label: 'NRC Number', scope: 'staff', type: 'text', aliases: ['nrc', 'nrc no.'] },
  { key: 'staff.manTsNumber', label: 'MAN/TS Number', scope: 'staff', type: 'text', aliases: ['man/ts no', 'ts number', 'man ts number'] },
  { key: 'staff.employeeNumber', label: 'Employee Number', scope: 'staff', type: 'text', aliases: ['employee no.', 'employee no'] },
  { key: 'staff.dateOfBirth', label: 'Date of Birth', scope: 'staff', type: 'date', aliases: ['dob'] },
  { key: 'staff.gender', label: 'Sex', scope: 'staff', type: 'lookup', aliases: ['gender'] },
  { key: 'staff.firstAppointmentDate', label: 'Date of First Appointment to the Teaching Service', scope: 'staff', type: 'date', aliases: ['first appointment', 'date of first appointment'] },
  { key: 'staff.currentPostAppointmentDate', label: 'Date of Appointment to the Current Post', scope: 'staff', type: 'date', aliases: ['current post appointment', 'date of present appointment'] },
  { key: 'staff.currentStation', label: 'Current Station', scope: 'staff', type: 'text', aliases: ['current station'] },
  { key: 'staff.lengthOfService', label: 'Length of Service', scope: 'staff', type: 'text', aliases: ['length of service', 'years of service', 'service length'] },
  { key: 'staff.lengthOfStayAtCurrentStation', label: 'Length of Stay at Current Station', scope: 'staff', type: 'text', aliases: ['length of stay', 'length of stay at current station', 'stay at current station'] },
  { key: 'staff.department', label: 'Department', scope: 'staff', type: 'text', aliases: ['dept', 'department'] },
  { key: 'staff.maritalStatus', label: 'Marital Status', scope: 'staff', type: 'lookup', aliases: ['marital status'] },
  { key: 'staff.differentlyAbled', label: 'Differently Abled', scope: 'staff', type: 'lookup', aliases: ['disability'] },
  { key: 'staff.nationality', label: 'Nationality', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.substantivePosition', label: 'Substantive Position', scope: 'staff', type: 'lookup', aliases: ['substantive post'] },
  { key: 'staff.substantiveScale', label: 'Substantive Scale', scope: 'staff', type: 'text', aliases: ['substantive scale', 'scale'] },
  { key: 'staff.district', label: 'District Payroll Station', scope: 'staff', type: 'lookup', aliases: ['district payroll station', 'payroll district', 'staff district'] },
  { key: 'staff.payrollPoint', label: 'Payroll Point (Station)', scope: 'staff', type: 'text', aliases: ['district payroll point', 'payroll point', 'payroll point station', 'payroll station', 'payrollpoint', 'paypoint station', 'pay point station'] },
  { key: 'staff.currentPosition', label: 'Current Position', scope: 'staff', type: 'lookup', aliases: ['position'] },
  { key: 'staff.highestLevelOfEducation', label: 'Highest Level of Education', scope: 'staff', type: 'lookup', aliases: ['highest academic'] },
  { key: 'staff.highestTeacherQualification', label: 'Highest Teacher Qualification', scope: 'staff', type: 'lookup', aliases: ['professional qualification'] },
  { key: 'staff.additionalResponsibilities', label: 'Additional Responsibilities', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.inServiceTraining', label: 'Type of In-Service Training Attended (Include CPDs)', scope: 'staff', type: 'lookup', aliases: ['type of in-service training', 'type of in-service training attended'] },
  { key: 'staff.employmentStatus', label: 'Employment Status', scope: 'staff', type: 'lookup', aliases: ['status'] },
  { key: 'staff.mainGradeTaught', label: 'Main Grade Taught', scope: 'staff', type: 'lookup', aliases: ['grade level'] },
  { key: 'staff.staffPresence', label: 'Staff Presence', scope: 'staff', type: 'lookup', aliases: ['staff presence (abscondement)', 'employee availability', "employee's availability", 'availability'] },
  { key: 'staff.reasonForNonAvailability', label: 'Reason for Non-Availability', scope: 'staff', type: 'text', aliases: ['reason for non availability', 'reason for non-availability', 'non availability reason'] },
  { key: 'staff.employer', label: 'Employer', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.subjectBeingTaughtA', label: 'Subject Being Taught (A)', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.subjectBeingTaughtB', label: 'Subject Being Taught (B)', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.subjectQualifiedToTeachA', label: 'Subject Qualified to Teach (A)', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.subjectQualifiedToTeachB', label: 'Subject Qualified to Teach (B)', scope: 'staff', type: 'lookup', aliases: [] },
  { key: 'staff.numberOfDaysAbsent', label: 'Number of Days Absent', scope: 'staff', type: 'number', aliases: ['days absent'] },
  { key: 'staff.phoneNumber', label: 'Contact Phone Number', scope: 'staff', type: 'text', aliases: ['phone', 'mobile', 'contact number'] },
  { key: 'staff.emailAddress', label: 'Email Address', scope: 'staff', type: 'text', aliases: ['email', 'email address'] },
  { key: 'staff.highestAcademicQualification', label: 'Highest Academic Qualification', scope: 'staff', type: 'lookup', aliases: ['academic qualification'] },
];

const schoolFields: CanonicalField[] = [
  { key: 'school.name', label: 'School Name', scope: 'school', type: 'text', aliases: ['name of school'] },
  { key: 'school.province', label: 'Province', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.district', label: 'District', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.constituency', label: 'Constituency', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.ward', label: 'Ward', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.zone', label: 'Zone', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.location', label: 'Location (Rural/Urban)', scope: 'school', type: 'lookup', aliases: ['location'] },
  { key: 'school.runningAgency', label: 'Running Agency', scope: 'school', type: 'lookup', aliases: [] },
  { key: 'school.type', label: 'Type of School (Secondary, Primary, ECE Centre)', scope: 'school', type: 'lookup', aliases: ['school type', 'type of school'] },
  { key: 'school.emisNumber', label: 'EMIS No.', scope: 'school', type: 'text', aliases: ['emis number', 'emis no', 'emis no.'] },
  { key: 'school.distanceFromDebOffice', label: 'DISTANCE FROM DEB OFFICE', scope: 'school', type: 'number', aliases: ['distance from deb office'] },
];

export const CANONICAL_HR_FIELDS = [...schoolFields, ...staffFields];

const normalize = (label: string) => label.toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
const normalizeAlias = (label: string) => normalize(String(label || '').replace(/\([^)]*\)/g, ' '));

export function extractHeaderOptions(label: string): string[] {
  const groups = [...String(label || '').matchAll(/\(([^()]*)\)/g)].map((match) => match[1].trim()).filter(Boolean);
  for (const group of groups) {
    const hasOrSeparator = /\s+or\s+/i.test(group);
    const hasListPrefix = /^(?:e\.?g\.?|example|options?|select|choose)\b/i.test(group);
    if (!hasOrSeparator && !hasListPrefix) continue;
    const cleaned = group.replace(/^(?:e\.?g\.?|example|options?|select|choose)\s*[:.-]?\s*/i, '').replace(/\betc\.?$/i, '').trim();
    const options = cleaned.split(/\s+or\s+|\s*[,;|]\s*/i).map((option) => option.trim()).filter(Boolean);
    const unique = [...new Set(options)];
    if (unique.length > 1) return unique;
  }
  return [];
}

const tokens = (label: string) => new Set(normalize(label).split(/\s+/).filter(Boolean));

const EXACT_ALIASES: Record<string, string> = {
  'sn': 'return.serialNumber',
  's n': 'return.serialNumber',
  'serial': 'return.serialNumber',
  'serial no': 'return.serialNumber',
  'serial number': 'return.serialNumber',
  'serialnumber': 'return.serialNumber',
  'surname': 'staff.surname',
  'last name': 'staff.surname',
  'employee surname': 'staff.surname',
  'employee last name': 'staff.surname',
  'employee s surname': 'staff.surname',
  'employee s last name': 'staff.surname',
  'first name': 'staff.firstName',
  'employee first name': 'staff.firstName',
  'employee s first name': 'staff.firstName',
  'middle name': 'staff.middleName',
  'employee middle name': 'staff.middleName',
  'employee s middle name': 'staff.middleName',
  'other names': 'staff.middleName',
  'employee number': 'staff.employeeNumber',
  'employee no': 'staff.employeeNumber',
  'employee s number': 'staff.employeeNumber',
  'current station': 'staff.currentStation',
  'length of service': 'staff.lengthOfService',
  'length of stay at current station': 'staff.lengthOfStayAtCurrentStation',
  'dept': 'staff.department',
  'department': 'staff.department',
  'availability': 'staff.staffPresence',
  'employee availability': 'staff.staffPresence',
  "employee's availability": 'staff.staffPresence',
  'employee s availability': 'staff.staffPresence',
  'reason for non availability': 'staff.reasonForNonAvailability',
  'reason for non availability e g': 'staff.reasonForNonAvailability',
  'non availability reason': 'staff.reasonForNonAvailability',
  'paypoint station': 'staff.payrollPoint',
  'pay point station': 'staff.payrollPoint',
  'school name': 'school.name',
  'name of school': 'school.name',
  'district': 'school.district',
};

export function resolveExactCanonicalFieldKey(label: string): string | null {
  const candidate = normalizeAlias(label);
  return EXACT_ALIASES[candidate] || null;
}

export function detectCanonicalField(label: string): { field: CanonicalField; confidence: number } | null {
  const rawLabel = String(label || '');
  const candidate = normalize(rawLabel);
  if (!candidate) return null;
  const exactKey = resolveExactCanonicalFieldKey(rawLabel);
  if (exactKey) {
    const exactField = CANONICAL_HR_FIELDS.find((field) => field.key === exactKey);
    if (exactField) return { field: exactField, confidence: 1 };
  }
  let best: { field: CanonicalField; confidence: number } | null = null;
  for (const field of CANONICAL_HR_FIELDS) {
    const aliases = [field.label, field.key.split('.').pop() || '', ...field.aliases].map(normalize).filter(Boolean);
    const candidateTokens = tokens(candidate);
    let confidence = aliases.includes(candidate) ? 1 : 0;
    if (!confidence) {
      for (const alias of aliases) {
        const aliasTokens = tokens(alias);
        const overlap = [...aliasTokens].filter((token) => candidateTokens.has(token)).length;
        const coverage = overlap / Math.max(aliasTokens.size, 1);
        const hasStrongPhrase = candidate.includes(alias) || alias.includes(candidate);
        confidence = Math.max(confidence, hasStrongPhrase ? 0.86 : coverage >= 0.8 ? 0.78 : coverage >= 0.5 ? 0.58 : 0);
      }
    }
    // Prefer the more specific field when labels such as "District" match both scopes.
    if (confidence > 0 && best?.confidence === confidence && field.key.split('.').length > best.field.key.split('.').length) confidence += 0.001;
    if (confidence > (best?.confidence || 0)) best = { field, confidence };
  }
  return best?.confidence ? best : null;
}

export function resolveCanonicalFieldKey(column: { columnName?: string; columnLabel?: string; validationRules?: any }): string {
  const label = String(column.columnLabel || column.columnName || '');
  const configuredSource = column.validationRules?.source;
  const exact = resolveExactCanonicalFieldKey(label);
  if (exact) return exact;
  const detectedMatch = detectCanonicalField(label);
  const detected = detectedMatch?.field.key;
  if (typeof configuredSource === 'string' && configuredSource && !configuredSource.startsWith('unmapped.') && !/^field_\d+$/i.test(configuredSource) && configuredSource !== 'staff.station') return configuredSource;
  if (detectedMatch?.confidence >= 0.99) return detected;
  return detected || (typeof configuredSource === 'string' && configuredSource) || String(column.columnName || '');
}

export function normalizeReturnStaffType(value: any): 'TEACHING' | 'NON_TEACHING' | null {
  const normalized = String(value || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (['NONTEACHING', 'NONTEACHINGSTAFF', 'SUPPORT', 'SUPPORTSTAFF', 'AUXILIARY', 'ADMIN', 'ADMINISTRATIVE'].includes(normalized)) return 'NON_TEACHING';
  if (['TEACHING', 'TEACHER', 'TEACHINGSTAFF'].includes(normalized)) return 'TEACHING';
  return null;
}

export function deriveReturnStaffType(teacher: any, profile?: any): 'TEACHING' | 'NON_TEACHING' {
  return normalizeReturnStaffType(teacher?.staffType) || normalizeReturnStaffType(profile?.dynamicFields?.staffType) || normalizeReturnStaffType(profile?.employmentType) || 'TEACHING';
}

export function splitStaffName(value: any) {
  const parts = String(value || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) return { firstName: parts[0] || '', middleName: '', surname: '' };
  return { firstName: parts[0], middleName: parts.slice(1, -1).join(' '), surname: parts[parts.length - 1] };
}

export function calculateLengthOfStay(value: any): string {
  if (!value) return '';
  const start = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(start.getTime())) return '';
  const end = new Date();
  let months = (end.getFullYear() - start.getFullYear()) * 12 + end.getMonth() - start.getMonth();
  if (end.getDate() < start.getDate()) months -= 1;
  if (months < 0) return '';
  const years = Math.floor(months / 12);
  const remainingMonths = months % 12;
  const parts: string[] = [];
  if (years) parts.push(`${years} year${years === 1 ? '' : 's'}`);
  if (remainingMonths) parts.push(`${remainingMonths} month${remainingMonths === 1 ? '' : 's'}`);
  return parts.join(' ') || 'Less than 1 month';
}

export const MOE_TEACHING_FIELDS = [
  ['sn', 'SN', false], ...[
    'School Name','Province','District','Constituency','Ward','Zone','Location (Rural/Urban)','Running Agency','Type of School (Secondary, Primary, ECE Centre)','EMIS No.','DISTANCE FROM DEB OFFICE',
    'Surname','First Name','NRC Number','MAN/TS Number','Employee Number','Date of Birth (DD/MM/YYYY)','Sex','Date of First Appointment to the Teaching Service (DD/MM/YYYY)','Date of Appointment to the Current Post (DD/MM/YYYY)','Marital Status','Differently Abled','Nationality','Substantive Position','Current Position','Highest Level of Education','Highest Teacher Qualification','Additional Responsibilities','Type of In-ServiceTraining Attended (Include CPDs)','Employment Status ','Main Grade Taught ','Staff Presence','Employer','Subject Being Taught (A)','Subject Being Taught (B)','Subject Qualified to Teach (A)','Subject Qualified to Teach (B)','Number of Days Absent',
  ].map((label) => [normalize(label), label, label !== 'SN'] as [string, string, boolean]),
];

export const MOE_NON_TEACHING_HEADERS = [
  'SN','School Name','Province','District','Constituency','Ward','Zone','Location (Rural/Urban)','Running Agency','Type of School (Secondary, Primary, ECE Centre)','EMIS No.','DISTANCE FROM DEB OFFICE','Surname','First Name','NRC Number','MAN/TS Number','Employee Number','Date of Birth (DD/MM/YYYY)','Sex','Date of First Appointment to the Teaching Service (DD/MM/YYYY)','Date of Appointment to the Current Post (DD/MM/YYYY)','Marital Status','Differently Abled','Nationality','Substantive Position','Current Position','Highest Level of Education','Employment Status ','Staff Presence ','Employer','Number of Days Absent',
];

export const INSTITUTIONAL_LOOKUP_SEEDS: { category: string; code: string; label: string; parentCode?: string; sortOrder?: number }[] = [
  ...['Head Teacher', 'Deputy Head', 'Senior Teacher', 'Subject Teacher', 'Class Teacher', 'Assistant Teacher', 'Bursar', 'Librarian', 'Lab Assistant', 'Driver', 'Clerical officer', 'CDEs', 'Untrained Teacher', 'Mentor', 'Guidance/counselling teacher', 'Care Giver'].map((label, sortOrder) => ({ category: 'POSITION', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Certificate', 'Diploma', 'Advanced Diploma', 'First Degree', "Master's Degree", 'PhD'].map((label, sortOrder) => ({ category: 'QUALIFICATION', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Grade 9', 'Grade 10', 'Grade 11', 'Grade 12', 'GCE "A" Level'].map((label, sortOrder) => ({ category: 'HIGHEST_ACADEMIC', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Below Standard Six', 'Standard Six', 'Form 2/ Grade 9', 'Form 3/ Grade 10', 'Form 5/ Grade 12', 'GCE "A" Level', 'Diploma', 'First Degree', 'Higher Degree'].map((label, sortOrder) => ({ category: 'EDUCATION_LEVEL', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['ECE Teacher Certificate', 'Primary Teacher Certificate', 'Certificate in Special Education', 'ECE Diploma', 'Primary Diploma', 'Secondary Diploma', 'Special Education Diploma', "Education Bachelor's Degree", 'Primary Degree', 'Secondary Degree', "Master's Degree", 'PHD', 'None'].map((label, sortOrder) => ({ category: 'TEACHER_QUALIFICATION', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Double Class', 'Sports Teacher', 'Production Unit', 'Seconded to teach Form 1 - Grade 9', 'Mentor (for student-teachers in the field)', 'INSET Coordinator', 'Head of Department', 'SHN FPP', 'Gender & Equity FPP', 'HIV/AIDS FPP'].map((label, sortOrder) => ({ category: 'ADDITIONAL_RESPONSIBILITY', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['English Language', 'Local / Zambian Language(s)', 'Mathematics', 'Science / Integrated Science', 'Social Studies / Social & Development Studies', 'Creative & Technology Studies', 'Religious / Moral Education', 'Physical Education', 'Health Education', 'Biology', 'Chemistry', 'Physics', 'History', 'Geography'].map((label, sortOrder) => ({ category: 'SUBJECT', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Rural', 'Urban', 'Remote'].map((label, sortOrder) => ({ category: 'LOCATION', code: label.toUpperCase(), label, sortOrder })),
  ...['GRZ', 'Grant Aided', 'Community', 'Private'].map((label, sortOrder) => ({ category: 'RUNNING_AGENCY', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Female', 'Male'].map((label, sortOrder) => ({ category: 'GENDER', code: label.toUpperCase(), label, sortOrder })),
  ...['Single', 'Married', 'Separated', 'Divorced', 'Widowed'].map((label, sortOrder) => ({ category: 'MARITAL_STATUS', code: label.toUpperCase(), label, sortOrder })),
  ...['Active', 'On Leave', 'Seconded', 'Retired', 'Resigned', 'Contract', 'Temporary', 'Volunteer', 'Probation'].map((label, sortOrder) => ({ category: 'EMPLOYMENT_STATUS', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Yes', 'No'].map((label, sortOrder) => ({ category: 'DIFFERENTLY_ABLED', code: label.toUpperCase(), label, sortOrder })),
  ...['GRZ', 'Grant Aided', 'Community', 'Private', 'Volunteer', 'PTC/PCC'].map((label, sortOrder) => ({ category: 'EMPLOYER', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['On Station', 'Currently Teaching', 'Study Leave', 'Suspension', 'Extended Sick Leave', 'Maternity Leave', 'Vacation Leave', 'Compassionate Leave'].map((label, sortOrder) => ({ category: 'STAFF_PRESENCE', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['ECE', 'Grade 1', 'Grade 2', 'Grade 3', 'Grade 4', 'Grade 5', 'Grade 6', 'Grade 7', 'Grade 8', 'Form 1', 'Form 2', 'Form 3', 'Form 4', 'Form 5', 'Form 6', 'Grade 10', 'Grade 11', 'Grade 12'].map((label, sortOrder) => ({ category: 'MAIN_GRADE_TAUGHT', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
  ...['Zambia', 'Algeria', 'Angola', 'Benin', 'Botswana', 'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cameroon', 'Central African Republic', 'Chad', 'Comoros', 'Congo', "Cote d'Ivoire", 'Democratic Republic of the Congo', 'Djibouti', 'Egypt', 'Equatorial Guinea', 'Eritrea', 'Eswatini', 'Ethiopia', 'Gabon', 'Gambia', 'Ghana', 'Guinea', 'Guinea-Bissau', 'Kenya', 'Lesotho', 'Liberia', 'Libya', 'Madagascar', 'Malawi', 'Mali', 'Mauritania', 'Mauritius', 'Morocco', 'Mozambique', 'Namibia', 'Niger', 'Nigeria', 'Rwanda', 'Sao Tome and Principe', 'Senegal', 'Seychelles', 'Sierra Leone', 'Somalia', 'South Africa', 'South Sudan', 'Sudan', 'Tanzania', 'Togo', 'Tunisia', 'Uganda', 'Zimbabwe'].map((label, sortOrder) => ({ category: 'NATIONALITY', code: label.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label, sortOrder })),
];

const ZAMBIA_GEOGRAPHY: Record<string, string[]> = {
  Central: ['Chibombo', 'Chisamba', 'Chitambo', 'Kabwe', 'Kapiri Mposhi', 'Luano', 'Mkushi', 'Mumbwa', 'Ngabwe', 'Serenje', 'Shibuyunji'],
  Copperbelt: ['Chililabombwe', 'Chingola', 'Kalulushi', 'Kitwe', 'Luanshya', 'Lufwanyama', 'Masaiti', 'Mpongwe', 'Mufulira', 'Ndola'],
  Eastern: ['Chadiza', 'Chama', 'Chasefu', 'Chipangali', 'Chipata', 'Kasenengwa', 'Katete', 'Lumezi', 'Lundazi', 'Lusangazi', 'Mambwe', 'Nyimba', 'Petauke', 'Sinda', 'Vubwi'],
  Luapula: ['Chembe', 'Chiengi', 'Chifunabuli', 'Chipili', 'Kawambwa', 'Lunga', 'Mansa', 'Milenge', 'Mwansabombwe', 'Mwense', 'Nchelenge', 'Samfya'],
  Lusaka: ['Chilanga', 'Chirundu', 'Chongwe', 'Kafue', 'Luangwa', 'Lusaka', 'Rufunsa'],
  Muchinga: ['Chinsali', 'Isoka', 'Kanchibiya', 'Lavushimanda', 'Mafinga', 'Mpika', 'Nakonde', "Shiwang'andu"],
  Northern: ['Chilubi', 'Kaputa', 'Kasama', 'Luwingu', 'Lunte', 'Lupososhi', 'Mbala', 'Mporokoso', 'Mpulungu', 'Mungwi', 'Nsama', 'Senga Hill'],
  'North-Western': ['Chavuma', 'Ikelenge', 'Kabompo', 'Kalumbila', 'Kasempa', 'Manyinga', 'Mufumbwe', 'Mushindamo', 'Mwinilunga', 'Solwezi', 'Zambezi'],
  Southern: ['Chikankata', 'Choma', 'Gwembe', 'Itezhi-Tezhi', 'Kalomo', 'Kazungula', 'Livingstone', 'Mazabuka', 'Monze', 'Namwala', 'Pemba', 'Siavonga', 'Sinazongwe', 'Zimba'],
  Western: ['Kalabo', 'Kaoma', 'Limulunga', 'Lukulu', 'Luampa', 'Mitete', 'Mongu', 'Mulobezi', 'Mwandi', 'Nalolo', 'Nkeyema', 'Senanga', 'Sesheke', "Shang'ombo", 'Sikongo', 'Sioma'],
};

export const ZAMBIA_GEOGRAPHY_SEEDS = Object.entries(ZAMBIA_GEOGRAPHY).flatMap(([province, districts], provinceIndex) => [
  { category: 'PROVINCE', code: province.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label: province, sortOrder: provinceIndex },
  ...districts.map((district, districtIndex) => ({ category: 'DISTRICT', code: district.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), label: district, parentCode: province.toUpperCase().replace(/[^A-Z0-9]+/g, '_'), sortOrder: districtIndex })),
]);
