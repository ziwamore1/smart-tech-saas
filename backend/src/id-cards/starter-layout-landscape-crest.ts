import { type IdElement, type Palette, barcode, design, image, line, qr, shape, text } from './starter-kit';

export function landscapeCrest(p: Palette) {
  const W = 85.6;
  const H = 53.98;
  const front: IdElement[] = [
    shape('bg', 'rect', 0, 0, W, H, p.deep, 1),
    shape('decor-circle-a', 'circle', 57, 20, 48, 48, p.primary, 1),
    shape('decor-circle-b', 'circle', 68, -10, 30, 30, p.soft, 1),
    shape('decor-left-strip', 'rect', 0, 0, 2, H, p.accent, 2),
    shape('footer-band', 'rect', 0, 46, W, 8, p.band, 2),
    shape('footer-accent', 'rect', 0, 53.56, W, 0.42, p.accent, 5),
    image('school-logo', 4.8, 4.2, 8.6, 8.6, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.4 }),
    text('school-name', 15.2, 3.9, 47, 4.7, '{{school.name}}', { binding: 'school.name', fontSize: 3.05, fontWeight: 700, color: p.onDark }),
    text('school-motto', 15.2, 8.8, 47, 3.1, '{{school.motto}}', { binding: 'school.motto', fontSize: 1.45, fontWeight: 500, color: p.onDarkMuted }),
    text('student-word', 62.4, 3.7, 19, 4.4, 'STUDENT', { fontSize: 3.35, fontWeight: 800, color: p.onDark, align: 'right' }),
    text('identity-word', 60, 8.2, 21.4, 3, 'IDENTITY CARD', { fontSize: 1.45, fontWeight: 700, color: p.accent, align: 'right' }),
    image('student-photo', 5.4, 14.6, 21, 27, 'student.photo', { shape: 'rounded', borderColor: p.onDark, borderWidth: 0.7 }),
    text('label-name', 30, 13.5, 36, 2.4, 'NAME', { fontSize: 1.35, fontWeight: 700, color: p.onDarkMuted }),
    text('student-name', 30, 16, 48, 6.2, '{{student.fullName}}', { binding: 'student.fullName', fontSize: 4.75, fontWeight: 800, color: p.onDark }),
    shape('name-rule', 'rounded', 30, 23.1, 46.6, 0.3, p.accent, 3, { cornerRadius: 0.15 }),
    text('label-id', 30, 24.2, 21, 2.2, 'STUDENT ID', { fontSize: 1.3, fontWeight: 700, color: p.onDarkMuted }),
    text('student-id', 30, 26.3, 21, 3.7, '{{student.idNumber}}', { binding: 'student.idNumber', fontSize: 2.55, fontWeight: 700, color: p.onDark }),
    text('label-class', 53, 24.2, 26, 2.2, 'CLASS / PROGRAMME', { fontSize: 1.3, fontWeight: 700, color: p.onDarkMuted }),
    text('student-class', 53, 26.3, 26, 3.7, '{{student.className}}', { binding: 'student.className', fontSize: 2.3, fontWeight: 700, color: p.onDark }),
    text('label-year', 30, 32, 20, 2.2, 'ACADEMIC YEAR', { fontSize: 1.3, fontWeight: 700, color: p.onDarkMuted }),
    text('student-year', 30, 34.1, 20, 3.8, '{{student.academicYear}}', { binding: 'student.academicYear', fontSize: 2.05, fontWeight: 700, color: p.onDark }),
    text('label-dob', 52, 32, 16.5, 2.2, 'DATE OF BIRTH', { fontSize: 1.3, fontWeight: 700, color: p.onDarkMuted }),
    text('student-dob', 52, 34.1, 16.5, 3.8, '{{student.dateOfBirth}}', { binding: 'student.dateOfBirth', fontSize: 1.9, fontWeight: 700, color: p.onDark }),
    shape('qr-backing', 'rounded', 69.6, 31, 12.6, 12.6, '#ffffff', 4, { cornerRadius: 1.2 }),
    qr('student-qr', 70.4, 31.8, 11, p.deep, '#ffffff', 5),
    text('qr-caption', 68.2, 43.55, 15.4, 2, 'SCAN TO VERIFY', { fontSize: 1.1, fontWeight: 700, color: p.onDarkMuted, align: 'center' }),
    line('signature-line', 5.4, 48.2, 19, p.onDarkMuted, 0.22),
    text('signature-caption', 5.4, 49.2, 23, 2.2, 'STUDENT SIGNATURE', { fontSize: 1.15, fontWeight: 600, color: p.onDarkMuted }),
    text('footer-return', 36, 48.4, 44.2, 2.6, 'IF FOUND, PLEASE RETURN TO THE SCHOOL OFFICE', { fontSize: 1.25, fontWeight: 600, color: p.onDarkMuted, align: 'right' }),
  ];

  const back: IdElement[] = [
    shape('back-paper', 'rect', 0, 0, W, H, p.surface, 1),
    shape('back-header', 'rect', 0, 0, W, 7.6, p.deep, 1),
    shape('back-header-accent', 'rect', 0, 7.6, W, 0.45, p.accent, 2),
    image('back-logo', 4.2, 1.4, 4.8, 4.8, 'school.logo', { shape: 'circle', borderColor: p.accent, borderWidth: 0.3 }),
    text('back-school-name', 10.4, 2.15, 46, 3.6, '{{school.name}}', { binding: 'school.name', fontSize: 2.3, fontWeight: 700, color: p.onDark }),
    text('back-side', 54, 2.9, 27.6, 2.4, 'IDENTITY CARD REVERSE', { fontSize: 1.2, fontWeight: 600, color: p.onDarkMuted, align: 'right' }),
    text('return-label', 5, 11, 39, 2.4, 'IF FOUND, PLEASE RETURN TO', { fontSize: 1.35, fontWeight: 800, color: p.primary }),
    text('return-school', 5, 13.4, 39, 3.8, '{{school.name}}', { binding: 'school.name', fontSize: 2.45, fontWeight: 700, color: p.ink }),
    text('return-address', 5, 17.3, 39, 4.8, '{{school.address}}', { binding: 'school.address', fontSize: 1.65, fontWeight: 500, color: p.muted }),
    text('return-contact', 5, 22.4, 39, 2.5, 'Tel: {{school.phone}} / {{school.email}}', { fontSize: 1.4, fontWeight: 500, color: p.muted }),
    text('return-web', 5, 24.9, 39, 2.3, 'Web: {{school.website}}', { fontSize: 1.4, fontWeight: 500, color: p.muted }),
    shape('emergency-card', 'rounded', 5, 28.4, 38.6, 12.4, p.tint, 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.6 }),
    shape('emergency-accent', 'rounded', 5, 28.4, 1.4, 12.4, p.accent, 3, { cornerRadius: 0.7 }),
    text('emergency-label', 8.4, 30, 33, 2.2, 'IN CASE OF EMERGENCY', { fontSize: 1.3, fontWeight: 800, color: p.primary }),
    text('guardian-name', 8.4, 32.4, 33, 3.2, '{{guardian.name}}', { binding: 'guardian.name', fontSize: 2.1, fontWeight: 700, color: p.ink }),
    text('guardian-phone', 8.4, 35.8, 33, 3, '{{guardian.phone}}', { binding: 'guardian.phone', fontSize: 1.95, fontWeight: 600, color: p.primary }),
    text('back-terms', 5, 42.4, 38.6, 8.6, 'This card is the property of {{school.name}} and must be surrendered on request. It is non-transferable and must be presented for campus access, library services and student verification.', { fontSize: 1.35, fontWeight: 500, color: p.muted }),
    line('back-signature-line', 5, 51.6, 19, p.line, 0.25),
    text('back-signature-caption', 5, 52.2, 22, 1.9, 'AUTHORISED SIGNATURE', { fontSize: 1.1, fontWeight: 600, color: p.muted }),
    shape('mag-stripe', 'rect', 47.5, 10.8, 33.2, 5.2, '#10253d', 2),
    barcode('back-barcode', 47.5, 17.4, 33.2, 9.2),
    shape('back-qr-backing', 'rounded', 55.4, 28.2, 16.8, 16.8, '#ffffff', 2, { stroke: p.line, strokeWidth: 0.25, cornerRadius: 1.4 }),
    qr('back-qr', 56.6, 29.4, 14.4, p.deep, '#ffffff', 3),
    text('back-qr-caption', 48, 45.6, 32, 2.2, 'SCAN TO VERIFY STUDENT', { fontSize: 1.2, fontWeight: 700, color: p.muted, align: 'center' }),
    shape('back-footer-accent', 'rect', 0, 53.5, W, 0.48, p.accent, 2),
  ];

  return design('landscape', p.deep, front, back);
}
