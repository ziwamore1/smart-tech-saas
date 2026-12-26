import { type IdElement, type Palette, barcode, design, image, line, qr, shape, text } from './starter-kit';

export function portraitModern(p: Palette) {
  const W = 53.98;
  const H = 85.6;
  const front: IdElement[] = [
    shape('bg', 'rect', 0, 0, W, H, p.tint, 1),
    shape('top-band', 'rect', 0, 0, W, 22, p.primary, 1),
    shape('top-band-accent', 'rect', 0, 22, W, 0.5, p.accent, 2),
    shape('decor-circle-a', 'circle', 34, -8, 26, 26, p.soft, 1),
    shape('decor-circle-b', 'circle', 42, 10, 18, 18, p.soft, 1),
    image('school-logo', 4.2, 4.6, 8.4, 8.4, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.4 }),
    text('school-name', 14.2, 5.4, 35.6, 6.2, '{{school.name}}', { binding: 'school.name', fontSize: 2.45, fontWeight: 700, color: p.onDark }),
    text('school-motto', 14.2, 11.8, 35.6, 2.8, '{{school.motto}}', { binding: 'school.motto', fontSize: 1.2, fontWeight: 500, color: p.onDarkMuted }),
    text('identity-word', 4.2, 16.2, 40, 2.6, 'STUDENT IDENTITY CARD', { fontSize: 1.35, fontWeight: 800, color: p.accent }),
    image('student-photo', 4.4, 26.4, 19.6, 24.4, 'student.photo', { shape: 'rounded', borderColor: p.primary, borderWidth: 0.5 }),
    text('student-name', 26.6, 27, 23.6, 9, '{{student.fullName}}', { binding: 'student.fullName', fontSize: 2.7, fontWeight: 800, color: p.ink }),
    shape('name-accent', 'rounded', 26.6, 36.8, 23.4, 0.35, p.accent, 3, { cornerRadius: 0.17 }),
    text('label-id', 26.6, 38.4, 23.4, 2, 'STUDENT ID', { fontSize: 1.1, fontWeight: 700, color: p.muted }),
    text('student-id', 26.6, 40.4, 23.4, 3.2, '{{student.idNumber}}', { binding: 'student.idNumber', fontSize: 2, fontWeight: 700, color: p.primary }),
    text('label-class', 26.6, 44.4, 23.4, 2, 'CLASS', { fontSize: 1.1, fontWeight: 700, color: p.muted }),
    text('student-class', 26.6, 46.4, 23.4, 2.8, '{{student.className}}', { binding: 'student.className', fontSize: 1.75, fontWeight: 700, color: p.ink }),
    text('label-year', 4.4, 54.2, 22, 2.2, 'ACADEMIC YEAR', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-year', 4.4, 56.2, 22, 3.2, '{{student.academicYear}}', { binding: 'student.academicYear', fontSize: 1.75, fontWeight: 700, color: p.ink }),
    text('label-dob', 28, 54.2, 22, 2.2, 'DATE OF BIRTH', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-dob', 28, 56.2, 22, 3.2, '{{student.dateOfBirth}}', { binding: 'student.dateOfBirth', fontSize: 1.7, fontWeight: 700, color: p.ink }),
    shape('qr-backing', 'rounded', 4.4, 62.6, 14.4, 14.4, '#ffffff', 3, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.2 }),
    qr('student-qr', 5.4, 63.6, 12.4, p.primary, '#ffffff', 4),
    text('qr-caption', 4.4, 77.4, 14.4, 1.8, 'SCAN TO VERIFY', { fontSize: 0.95, fontWeight: 700, color: p.muted, align: 'center' }),
    line('signature-line', 26, 69.6, 23.4, p.line, 0.25),
    text('signature-caption', 26, 70.4, 23.4, 2, 'STUDENT SIGNATURE', { fontSize: 1.05, fontWeight: 600, color: p.muted }),
    shape('footer-band', 'rect', 0, 80.4, W, 5.2, p.primary, 2),
    shape('footer-band-accent', 'rect', 0, 80, W, 0.4, p.accent, 3),
    text('footer-text', 4, 82, 46, 2, 'OFFICIAL STUDENT IDENTITY CARD', { fontSize: 1.15, fontWeight: 700, color: p.onDark, align: 'center' }),
  ];

  const back: IdElement[] = [
    shape('back-paper', 'rect', 0, 0, W, H, p.surface, 1),
    shape('back-header', 'rect', 0, 0, W, 10, p.primary, 1),
    shape('back-header-accent', 'rect', 0, 10, W, 0.4, p.accent, 2),
    image('back-logo', 4.4, 2.4, 5.2, 5.2, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.3 }),
    text('back-school-name', 11.2, 3.2, 39, 3.4, '{{school.name}}', { binding: 'school.name', fontSize: 2.05, fontWeight: 700, color: p.onDark }),
    text('return-label', 4.4, 13.8, 45, 2.2, 'IF FOUND, PLEASE RETURN TO', { fontSize: 1.3, fontWeight: 800, color: p.primary }),
    text('return-school', 4.4, 16.2, 45, 3.4, '{{school.name}}', { binding: 'school.name', fontSize: 2.2, fontWeight: 700, color: p.ink }),
    text('return-address', 4.4, 20, 45, 4.4, '{{school.address}}', { binding: 'school.address', fontSize: 1.5, fontWeight: 500, color: p.muted }),
    text('return-contact', 4.4, 24.6, 45, 2.4, '{{school.phone}} / {{school.email}}', { fontSize: 1.3, fontWeight: 500, color: p.muted }),
    text('return-web', 4.4, 27, 45, 2.2, '{{school.website}}', { fontSize: 1.3, fontWeight: 500, color: p.muted }),
    shape('emergency-card', 'rounded', 4.4, 31.6, 45.2, 11.8, p.tint, 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.4 }),
    shape('emergency-accent', 'rounded', 4.4, 31.6, 1.3, 11.8, p.accent, 3, { cornerRadius: 0.65 }),
    text('emergency-label', 7.4, 33, 40, 2, 'IN CASE OF EMERGENCY', { fontSize: 1.2, fontWeight: 800, color: p.primary }),
    text('guardian-name', 7.4, 35.4, 40, 3, '{{guardian.name}}', { binding: 'guardian.name', fontSize: 1.9, fontWeight: 700, color: p.ink }),
    text('guardian-phone', 7.4, 38.7, 40, 2.6, '{{guardian.phone}}', { binding: 'guardian.phone', fontSize: 1.75, fontWeight: 600, color: p.primary }),
    text('back-terms', 4.4, 45.2, 45.2, 8.8, 'This card remains the property of {{school.name}} and must be surrendered on request. It is non-transferable; present it for campus access and student services.', { fontSize: 1.22, fontWeight: 500, color: p.muted }),
    shape('mag-stripe', 'rect', 4.4, 56.2, 45.2, 4.2, '#14243a', 2),
    barcode('back-barcode', 4.4, 61.4, 45.2, 7.8),
    shape('back-qr-backing', 'rounded', 20.9, 70.2, 12.2, 12.2, '#ffffff', 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.2 }),
    qr('back-qr', 21.7, 71, 10.6, p.primary, '#ffffff', 3),
    text('back-qr-caption', 12, 82.9, 30, 1.7, 'SCAN TO VERIFY STUDENT', { fontSize: 1, fontWeight: 700, color: p.muted, align: 'center' }),
    shape('back-footer-accent', 'rect', 0, 85.1, W, 0.5, p.accent, 2),
  ];

  return design('portrait', p.tint, front, back);
}
