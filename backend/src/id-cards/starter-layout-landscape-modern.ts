import { type IdElement, type Palette, barcode, design, image, line, qr, shape, text } from './starter-kit';

export function landscapeModern(p: Palette) {
  const W = 85.6;
  const H = 53.98;
  const front: IdElement[] = [
    shape('bg', 'rect', 0, 0, W, H, p.tint, 1),
    shape('sidebar', 'rect', 0, 0, 27, H, p.primary, 1),
    shape('sidebar-circle', 'circle', -11, 33, 32, 32, p.soft, 1),
    shape('sidebar-edge', 'rect', 26.4, 0, 0.6, H, p.accent, 2),
    image('school-logo', 8.8, 4, 9.2, 9.2, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.4 }),
    text('school-name', 3.4, 14.2, 22.2, 7.6, '{{school.name}}', { binding: 'school.name', fontSize: 2.2, fontWeight: 700, color: p.onDark, align: 'center' }),
    text('school-motto', 4, 22.1, 21, 3.2, '{{school.motto}}', { binding: 'school.motto', fontSize: 1.1, fontWeight: 500, color: p.onDarkMuted, align: 'center' }),
    image('student-photo', 5.4, 26, 18.4, 23.4, 'student.photo', { shape: 'rounded', borderColor: p.onDark, borderWidth: 0.65 }),
    text('student-word', 31, 4.2, 30, 2.6, 'STUDENT ID', { fontSize: 1.6, fontWeight: 800, color: p.primary }),
    shape('header-accent', 'rounded', 31, 7.5, 10, 0.5, p.accent, 3, { cornerRadius: 0.25 }),
    text('identity-word', 54, 4.3, 27.4, 2.4, 'IDENTITY CARD', { fontSize: 1.2, fontWeight: 600, color: p.muted, align: 'right' }),
    text('student-name', 31, 10.1, 50, 7.2, '{{student.fullName}}', { binding: 'student.fullName', fontSize: 4.3, fontWeight: 800, color: p.ink }),
    shape('name-rule', 'rect', 31, 18.2, 49.8, 0.3, p.line, 3),
    text('label-id', 31, 20.2, 23, 2.2, 'STUDENT ID', { fontSize: 1.25, fontWeight: 700, color: p.muted }),
    text('student-id', 31, 22.4, 23, 3.8, '{{student.idNumber}}', { binding: 'student.idNumber', fontSize: 2.4, fontWeight: 700, color: p.primary }),
    text('label-class', 57, 20.2, 24.6, 2.2, 'CLASS / PROGRAMME', { fontSize: 1.25, fontWeight: 700, color: p.muted }),
    text('student-class', 57, 22.4, 24.6, 3.8, '{{student.className}}', { binding: 'student.className', fontSize: 2.25, fontWeight: 700, color: p.ink }),
    text('label-year', 31, 28, 23, 2.2, 'ACADEMIC YEAR', { fontSize: 1.25, fontWeight: 700, color: p.muted }),
    text('student-year', 31, 30.2, 23, 3.6, '{{student.academicYear}}', { binding: 'student.academicYear', fontSize: 1.95, fontWeight: 700, color: p.ink }),
    text('label-dob', 57, 28, 24.6, 2.2, 'DATE OF BIRTH', { fontSize: 1.25, fontWeight: 700, color: p.muted }),
    text('student-dob', 57, 30.2, 24.6, 3.6, '{{student.dateOfBirth}}', { binding: 'student.dateOfBirth', fontSize: 1.9, fontWeight: 700, color: p.ink }),
    line('signature-line', 31, 43.2, 20, p.line, 0.25),
    text('signature-caption', 31, 44, 25, 2.2, 'STUDENT SIGNATURE', { fontSize: 1.1, fontWeight: 600, color: p.muted }),
    shape('qr-backing', 'rounded', 68.4, 33.4, 12.4, 12.4, '#ffffff', 3, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.2 }),
    qr('student-qr', 69.2, 34.2, 10.8, p.primary, '#ffffff', 4),
    text('qr-caption', 65.4, 46, 18.4, 2, 'SCAN TO VERIFY', { fontSize: 1.05, fontWeight: 700, color: p.muted, align: 'center' }),
    shape('footer-band', 'rect', 27, 49.75, 58.6, 4.23, p.primary, 2),
    shape('footer-accent', 'rect', 27, 49.4, 58.6, 0.35, p.accent, 3),
    text('footer-text', 30, 51.2, 53, 2, 'OFFICIAL STUDENT IDENTITY CARD', { fontSize: 1.15, fontWeight: 700, color: p.onDark, align: 'center' }),
  ];

  const back: IdElement[] = [
    shape('back-paper', 'rect', 0, 0, W, H, p.surface, 1),
    shape('back-header', 'rect', 0, 0, W, 10, p.primary, 1),
    shape('back-header-accent', 'rect', 0, 10, W, 0.4, p.accent, 2),
    image('back-logo', 4.2, 2, 6, 6, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.35 }),
    text('back-school-name', 12, 3.2, 45, 3.8, '{{school.name}}', { binding: 'school.name', fontSize: 2.4, fontWeight: 700, color: p.onDark }),
    text('back-side', 58, 3.9, 23.6, 2.4, 'REVERSE SIDE', { fontSize: 1.2, fontWeight: 600, color: p.onDarkMuted, align: 'right' }),
    text('return-label', 6, 14, 40, 2.2, 'IF FOUND, PLEASE RETURN TO', { fontSize: 1.3, fontWeight: 800, color: p.primary }),
    text('return-school', 6, 16.6, 40, 3.6, '{{school.name}}', { binding: 'school.name', fontSize: 2.35, fontWeight: 700, color: p.ink }),
    text('return-address', 6, 20.4, 40, 4.6, '{{school.address}}', { binding: 'school.address', fontSize: 1.6, fontWeight: 500, color: p.muted }),
    text('return-contact', 6, 25.2, 40, 2.6, '{{school.phone}} / {{school.email}}', { fontSize: 1.38, fontWeight: 500, color: p.muted }),
    text('return-web', 6, 27.8, 40, 2.4, '{{school.website}}', { fontSize: 1.38, fontWeight: 500, color: p.muted }),
    shape('emergency-card', 'rounded', 6, 31.4, 40, 12.4, p.tint, 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.5 }),
    shape('emergency-accent', 'rounded', 6, 31.4, 1.4, 12.4, p.accent, 3, { cornerRadius: 0.7 }),
    text('emergency-label', 9.4, 33, 34, 2.2, 'IN CASE OF EMERGENCY', { fontSize: 1.25, fontWeight: 800, color: p.primary }),
    text('guardian-name', 9.4, 35.5, 34, 3.2, '{{guardian.name}}', { binding: 'guardian.name', fontSize: 2.05, fontWeight: 700, color: p.ink }),
    text('guardian-phone', 9.4, 38.9, 34, 2.8, '{{guardian.phone}}', { binding: 'guardian.phone', fontSize: 1.9, fontWeight: 600, color: p.primary }),
    text('back-terms', 6, 45.6, 40, 6.4, 'This card remains the property of {{school.name}}. If found, return it to the school office. Non-transferable; present it for campus access and student services.', { fontSize: 1.22, fontWeight: 500, color: p.muted }),
    shape('mag-stripe', 'rect', 48.4, 14.4, 31.4, 5.2, '#14243a', 2),
    barcode('back-barcode', 48.4, 21.2, 31.4, 9),
    shape('back-qr-backing', 'rounded', 57.4, 32.2, 16.4, 16.4, '#ffffff', 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.4 }),
    qr('back-qr', 58.6, 33.4, 14, p.primary, '#ffffff', 3),
    text('back-qr-caption', 48.4, 49.4, 31.4, 2, 'SCAN TO VERIFY STUDENT', { fontSize: 1.15, fontWeight: 700, color: p.muted, align: 'center' }),
    shape('back-footer-accent', 'rect', 0, 53.4, W, 0.58, p.accent, 2),
  ];

  return design('landscape', p.tint, front, back);
}
