import { type IdElement, type Palette, barcode, design, image, line, qr, shape, text } from './starter-kit';

export function portraitCrest(p: Palette) {
  const W = 53.98;
  const H = 85.6;
  const front: IdElement[] = [
    shape('bg', 'rect', 0, 0, W, H, p.deep, 1),
    shape('decor-circle-a', 'circle', 23, 51, 46, 46, p.primary, 1),
    shape('decor-circle-b', 'circle', -10, 60, 28, 28, p.soft, 1),
    shape('top-strip', 'rect', 0, 0, 1.8, H, p.accent, 2),
    image('school-logo', 4.2, 5.4, 10.6, 10.6, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.4 }),
    text('school-name', 16.6, 6.2, 34, 6.8, '{{school.name}}', { binding: 'school.name', fontSize: 2.7, fontWeight: 700, color: p.onDark }),
    text('school-motto', 16.6, 13.4, 34, 3.2, '{{school.motto}}', { binding: 'school.motto', fontSize: 1.3, fontWeight: 500, color: p.onDarkMuted }),
    text('identity-word', 4.2, 22, 45.4, 3.2, 'STUDENT IDENTITY CARD', { fontSize: 1.55, fontWeight: 800, color: p.accent }),
    shape('header-rule', 'rect', 4.2, 25.1, 45.4, 0.28, p.accent, 3),
    image('student-photo', 15.4, 28, 23.2, 29.4, 'student.photo', { shape: 'rounded', borderColor: p.onDark, borderWidth: 0.7 }),
    shape('qr-backing', 'rounded', 40.4, 25.8, 12.2, 12.2, '#ffffff', 4, { cornerRadius: 1.2 }),
    qr('student-qr', 41.2, 26.6, 10.6, p.deep, '#ffffff', 5),
    text('qr-caption', 38.6, 38.4, 16, 1.8, 'SCAN TO VERIFY', { fontSize: 0.9, fontWeight: 700, color: p.onDarkMuted, align: 'center' }),
    text('label-name', 6, 59.2, 42, 2.2, 'NAME', { fontSize: 1.25, fontWeight: 700, color: p.onDarkMuted, align: 'center' }),
    text('student-name', 6, 61.3, 42, 5.6, '{{student.fullName}}', { binding: 'student.fullName', fontSize: 3.85, fontWeight: 800, color: p.onDark, align: 'center' }),
    shape('name-rule', 'rounded', 10, 67.2, 34, 0.3, p.accent, 3, { cornerRadius: 0.15 }),
    text('label-id', 6, 69.4, 20, 2.1, 'STUDENT ID', { fontSize: 1.15, fontWeight: 700, color: p.onDarkMuted }),
    text('student-id', 6, 71.4, 20, 3.5, '{{student.idNumber}}', { binding: 'student.idNumber', fontSize: 2, fontWeight: 700, color: p.onDark }),
    text('label-class', 28, 69.4, 20, 2.1, 'CLASS', { fontSize: 1.15, fontWeight: 700, color: p.onDarkMuted }),
    text('student-class', 28, 71.4, 20, 3.5, '{{student.className}}', { binding: 'student.className', fontSize: 1.85, fontWeight: 700, color: p.onDark }),
    text('label-year', 6, 75.8, 20, 2.1, 'ACADEMIC YEAR', { fontSize: 1.15, fontWeight: 700, color: p.onDarkMuted }),
    text('student-year', 6, 77.8, 20, 3.4, '{{student.academicYear}}', { binding: 'student.academicYear', fontSize: 1.75, fontWeight: 700, color: p.onDark }),
    text('label-dob', 28, 75.8, 20, 2.1, 'DATE OF BIRTH', { fontSize: 1.15, fontWeight: 700, color: p.onDarkMuted }),
    text('student-dob', 28, 77.8, 20, 3.4, '{{student.dateOfBirth}}', { binding: 'student.dateOfBirth', fontSize: 1.7, fontWeight: 700, color: p.onDark }),
    line('signature-line', 6, 82.2, 18, p.onDarkMuted, 0.2),
    text('signature-caption', 6, 82.9, 22, 1.8, 'STUDENT SIGNATURE', { fontSize: 1.02, fontWeight: 600, color: p.onDarkMuted }),
    text('footer-note', 30, 82.9, 18.6, 1.8, 'OFFICIAL ID', { fontSize: 1.02, fontWeight: 600, color: p.onDarkMuted, align: 'right' }),
    shape('footer-accent', 'rect', 0, 85.04, W, 0.56, p.accent, 5),
  ];

  const back: IdElement[] = [
    shape('back-paper', 'rect', 0, 0, W, H, p.surface, 1),
    shape('back-header', 'rect', 0, 0, W, 9, p.deep, 1),
    shape('back-header-accent', 'rect', 0, 9, W, 0.4, p.accent, 2),
    image('back-logo', 4, 2.1, 4.8, 4.8, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.3 }),
    text('back-school-name', 10, 2.9, 32, 3.4, '{{school.name}}', { binding: 'school.name', fontSize: 2.05, fontWeight: 700, color: p.onDark }),
    text('back-side', 37, 3.4, 14, 2, 'REVERSE', { fontSize: 1.05, fontWeight: 600, color: p.onDarkMuted, align: 'right' }),
    text('return-label', 4.4, 12.4, 45, 2.2, 'IF FOUND, PLEASE RETURN TO', { fontSize: 1.25, fontWeight: 800, color: p.primary }),
    text('return-school', 4.4, 14.6, 45, 3.4, '{{school.name}}', { binding: 'school.name', fontSize: 2.15, fontWeight: 700, color: p.ink }),
    text('return-address', 4.4, 18.2, 45, 4.4, '{{school.address}}', { binding: 'school.address', fontSize: 1.5, fontWeight: 500, color: p.muted }),
    text('return-contact', 4.4, 22.7, 45, 2.4, '{{school.phone}} / {{school.email}}', { fontSize: 1.3, fontWeight: 500, color: p.muted }),
    text('return-web', 4.4, 25.1, 45, 2.2, '{{school.website}}', { fontSize: 1.3, fontWeight: 500, color: p.muted }),
    shape('divider', 'rect', 4.4, 28.2, 45.2, 0.25, p.line, 2),
    shape('emergency-card', 'rounded', 4.4, 30.2, 45.2, 11.4, p.tint, 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.4 }),
    shape('emergency-accent', 'rounded', 4.4, 30.2, 1.3, 11.4, p.accent, 3, { cornerRadius: 0.65 }),
    text('emergency-label', 7.4, 31.6, 40, 2, 'IN CASE OF EMERGENCY', { fontSize: 1.2, fontWeight: 800, color: p.primary }),
    text('guardian-name', 7.4, 33.8, 40, 3, '{{guardian.name}}', { binding: 'guardian.name', fontSize: 1.9, fontWeight: 700, color: p.ink }),
    text('guardian-phone', 7.4, 37, 40, 2.6, '{{guardian.phone}}', { binding: 'guardian.phone', fontSize: 1.75, fontWeight: 600, color: p.primary }),
    text('back-terms', 4.4, 43, 45.2, 10.2, 'This card is the property of {{school.name}} and must be surrendered on request. It is non-transferable and must be presented for campus access, library services and student verification.', { fontSize: 1.25, fontWeight: 500, color: p.muted }),
    shape('mag-stripe', 'rect', 4.4, 55, 45.2, 4.2, '#14243a', 2),
    barcode('back-barcode', 4.4, 61, 45.2, 8),
    shape('back-qr-backing', 'rounded', 20.2, 69.4, 13.6, 13.6, '#ffffff', 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.2 }),
    qr('back-qr', 21, 70.2, 12, p.deep, '#ffffff', 3),
    text('back-qr-caption', 12, 83, 30, 1.8, 'SCAN TO VERIFY STUDENT', { fontSize: 1.05, fontWeight: 700, color: p.muted, align: 'center' }),
    shape('back-footer-accent', 'rect', 0, 85.04, W, 0.56, p.accent, 2),
  ];

  return design('portrait', p.deep, front, back);
}
