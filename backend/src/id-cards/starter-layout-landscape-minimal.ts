import { type IdElement, type Palette, barcode, design, image, line, qr, shape, text } from './starter-kit';

export function landscapeMinimal(p: Palette) {
  const W = 85.6;
  const H = 53.98;
  const front: IdElement[] = [
    shape('bg', 'rect', 0, 0, W, H, p.surface, 1),
    image('school-logo', 6, 5.2, 8.2, 8.2, 'school.logo', { shape: 'circle', borderColor: p.line, borderWidth: 0.35 }),
    text('school-name', 16.2, 5.4, 42, 4.2, '{{school.name}}', { binding: 'school.name', fontSize: 2.65, fontWeight: 700, color: p.ink }),
    text('school-motto', 16.2, 9.9, 42, 2.8, '{{school.motto}}', { binding: 'school.motto', fontSize: 1.25, fontWeight: 500, color: p.muted }),
    text('identity-word', 57.4, 6, 22.2, 2.6, 'STUDENT IDENTITY CARD', { fontSize: 1.15, fontWeight: 700, color: p.muted, align: 'right' }),
    shape('header-rule', 'rect', 6, 15, 73.6, 0.3, p.line, 2),
    image('student-photo', 6, 19, 21, 26, 'student.photo', { shape: 'rounded', borderColor: p.line, borderWidth: 0.5 }),
    text('student-name', 31, 18.8, 36.6, 6.8, '{{student.fullName}}', { binding: 'student.fullName', fontSize: 3.9, fontWeight: 800, color: p.ink }),
    shape('name-accent', 'rounded', 31, 26.2, 12, 0.45, p.accent, 3, { cornerRadius: 0.22 }),
    text('label-id', 31, 28.2, 18, 2.1, 'STUDENT ID', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-id', 31, 30.1, 18, 3.5, '{{student.idNumber}}', { binding: 'student.idNumber', fontSize: 2.15, fontWeight: 700, color: p.ink }),
    text('label-class', 51.6, 28.2, 17.6, 2.1, 'CLASS', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-class', 51.6, 30.1, 17.6, 3.5, '{{student.className}}', { binding: 'student.className', fontSize: 2.05, fontWeight: 700, color: p.ink }),
    text('label-year', 31, 35.2, 19, 2.1, 'ACADEMIC YEAR', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-year', 31, 37.2, 19, 3.4, '{{student.academicYear}}', { binding: 'student.academicYear', fontSize: 1.9, fontWeight: 700, color: p.ink }),
    text('label-dob', 52, 35.2, 19, 2.1, 'DATE OF BIRTH', { fontSize: 1.15, fontWeight: 700, color: p.muted }),
    text('student-dob', 52, 37.2, 19, 3.4, '{{student.dateOfBirth}}', { binding: 'student.dateOfBirth', fontSize: 1.85, fontWeight: 700, color: p.ink }),
    qr('student-qr', 69.6, 19, 11.2, p.ink, '#ffffff', 5),
    text('qr-caption', 66.4, 30.8, 17.6, 1.8, 'SCAN TO VERIFY', { fontSize: 0.95, fontWeight: 700, color: p.muted, align: 'center' }),
    line('signature-line', 31, 44.6, 22, p.line, 0.25),
    text('signature-caption', 31, 45.4, 25, 2.2, 'STUDENT SIGNATURE', { fontSize: 1.1, fontWeight: 600, color: p.muted }),
    text('footer-note', 31, 48.8, 44, 2.2, 'VALID FOR STUDENT IDENTIFICATION ONLY', { fontSize: 1.1, fontWeight: 600, color: p.muted }),
    shape('footer-line', 'rect', 0, 53.3, W, 0.68, p.accent, 3),
  ];

  const back: IdElement[] = [
    shape('back-paper', 'rect', 0, 0, W, H, p.surface, 1),
    image('back-logo', 6, 5.6, 6.4, 6.4, 'school.logo', { shape: 'circle', borderColor: p.line, borderWidth: 0.3 }),
    text('back-school-name', 14.4, 6.4, 44, 3.8, '{{school.name}}', { binding: 'school.name', fontSize: 2.4, fontWeight: 700, color: p.ink }),
    text('back-side', 57.4, 7.2, 22.2, 2.2, 'REVERSE SIDE', { fontSize: 1.1, fontWeight: 600, color: p.muted, align: 'right' }),
    shape('back-header-rule', 'rect', 6, 14.2, 73.6, 0.3, p.line, 2),
    text('return-label', 6, 17.4, 40, 2.2, 'IF FOUND, PLEASE RETURN TO', { fontSize: 1.25, fontWeight: 800, color: p.ink }),
    text('return-school', 6, 19.8, 40, 3.4, '{{school.name}}', { binding: 'school.name', fontSize: 2.2, fontWeight: 700, color: p.ink }),
    text('return-address', 6, 23.6, 40, 4.4, '{{school.address}}', { binding: 'school.address', fontSize: 1.5, fontWeight: 500, color: p.muted }),
    text('return-contact', 6, 28.2, 40, 2.4, '{{school.phone}} / {{school.email}}', { fontSize: 1.32, fontWeight: 500, color: p.muted }),
    text('return-web', 6, 30.6, 40, 2.2, '{{school.website}}', { fontSize: 1.32, fontWeight: 500, color: p.muted }),
    shape('emergency-rule', 'rect', 6, 34, 40, 0.25, p.line, 2),
    text('emergency-label', 6, 36, 40, 2.2, 'IN CASE OF EMERGENCY', { fontSize: 1.2, fontWeight: 800, color: p.muted }),
    text('guardian-name', 6, 38.4, 40, 3.2, '{{guardian.name}}', { binding: 'guardian.name', fontSize: 2, fontWeight: 700, color: p.ink }),
    text('guardian-phone', 6, 41.8, 40, 2.8, '{{guardian.phone}}', { binding: 'guardian.phone', fontSize: 1.85, fontWeight: 600, color: p.ink }),
    text('back-terms', 6, 45.8, 40, 6.2, 'Property of {{school.name}}. Non-transferable. If found, return to the school office. Present for campus access and student services.', { fontSize: 1.18, fontWeight: 500, color: p.muted }),
    qr('back-qr', 53, 17.4, 24, p.ink, '#ffffff', 5),
    text('back-qr-caption', 51, 42.2, 28, 2, 'SCAN TO VERIFY STUDENT', { fontSize: 1.05, fontWeight: 700, color: p.muted, align: 'center' }),
    barcode('back-barcode', 51, 44.8, 28, 6.8),
    shape('back-footer-line', 'rect', 0, 53.3, W, 0.68, p.accent, 3),
  ];

  return design('landscape', p.surface, front, back);
}
