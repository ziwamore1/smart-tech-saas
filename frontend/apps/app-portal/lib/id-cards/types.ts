export type IdCardOrientation = 'portrait' | 'landscape';
export type IdElementBase = { id: string; x: number; y: number; width: number; height: number; rotation: number; zIndex: number; locked: boolean; visible: boolean };
export type TextBinding = 'school.name' | 'school.motto' | 'school.address' | 'school.phone' | 'school.email' | 'school.website' | 'ministry.name' | 'ministry.subtitle' | 'student.fullName' | 'student.idNumber' | 'student.examNumber' | 'student.course' | 'student.className' | 'student.academicYear' | 'student.dateOfBirth' | 'student.bloodGroup' | 'student.emergencyContact' | 'student.verificationUrl' | 'student.validFrom' | 'student.validUntil' | 'student.validityPeriod' | 'guardian.name' | 'guardian.phone';
export type ImageBinding = 'student.photo' | 'school.logo' | 'ministry.logo' | 'headTeacher.signature';
export type IdElement =
  | (IdElementBase & { type: 'text'; text: string; binding?: TextBinding; fontFamily: string; fontSize: number; fontWeight: number; color: string; align: 'left' | 'center' | 'right' })
  | (IdElementBase & { type: 'image'; src: string; binding?: ImageBinding; shape: 'rect' | 'circle' | 'rounded'; borderWidth: number; borderColor: string })
  | (IdElementBase & { type: 'shape'; shape: 'rect' | 'rounded' | 'circle' | 'line'; fill: string; stroke: string; strokeWidth: number; cornerRadius: number })
  | (IdElementBase & { type: 'qr'; binding: 'student.verificationUrl'; foreground: string; background: string })
  | (IdElementBase & { type: 'barcode'; binding: 'student.idNumber'; format: 'code128'; showText: boolean });
export type IdCardSettings = {
  ministryHeader?: 'auto' | 'show' | 'hide';
  showSchoolHeader?: boolean;
  showStudentPhoto?: boolean;
  showExamNumber?: boolean;
  showValidity?: boolean;
  showQrCode?: boolean;
  showBarcode?: boolean;
  showGuardianDetails?: boolean;
};
export type IdCardDesign = { version: 1; card: { widthMm: number; heightMm: number; orientation: IdCardOrientation; background: string; settings?: IdCardSettings }; front: { elements: IdElement[] }; back: { elements: IdElement[] } };
export type IdCardTemplate = { id: string; name: string; description?: string | null; orientation: 'PORTRAIT' | 'LANDSCAPE'; widthMm: number; heightMm: number; status: string; isDefault: boolean; designJson: IdCardDesign; updatedAt: string; thumbnailUrl?: string | null };

export const DEFAULT_DESIGN: IdCardDesign = { version: 1, card: { widthMm: 85.6, heightMm: 53.98, orientation: 'landscape', background: '#ffffff' }, front: { elements: [] }, back: { elements: [] } };
