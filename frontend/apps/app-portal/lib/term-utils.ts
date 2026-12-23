export interface TermLike {
  id?: string;
  name?: string | null;
  academicYearId?: string | null;
  academicYear?: {
    id?: string | null;
    name?: string | null;
    isCurrent?: boolean | null;
    startDate?: string | null;
  } | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean | null;
}

export function termAcademicYearId(term: TermLike | null | undefined): string {
  return String(term?.academicYearId || term?.academicYear?.id || '');
}

export function termAcademicYearName(term: TermLike | null | undefined): string {
  return String(term?.academicYear?.name || '').trim();
}

export function sortTerms<T extends TermLike>(terms: T[]): T[] {
  return [...terms].sort((left, right) => {
    const leftYearCurrent = left.academicYear?.isCurrent ? 1 : 0;
    const rightYearCurrent = right.academicYear?.isCurrent ? 1 : 0;
    if (leftYearCurrent !== rightYearCurrent) return rightYearCurrent - leftYearCurrent;

    const leftYearStart = Date.parse(left.academicYear?.startDate || '');
    const rightYearStart = Date.parse(right.academicYear?.startDate || '');
    if (Number.isFinite(leftYearStart) && Number.isFinite(rightYearStart) && leftYearStart !== rightYearStart) {
      return rightYearStart - leftYearStart;
    }

    const leftStart = Date.parse(left.startDate || '');
    const rightStart = Date.parse(right.startDate || '');
    if (Number.isFinite(leftStart) && Number.isFinite(rightStart) && leftStart !== rightStart) {
      return leftStart - rightStart;
    }

    return String(left.name || '').localeCompare(String(right.name || ''));
  });
}

export function filterTermsByAcademicYear<T extends TermLike>(
  terms: T[],
  academicYearId?: string | null,
): T[] {
  const sorted = sortTerms(terms);
  if (!academicYearId) return sorted;
  return sorted.filter(term => termAcademicYearId(term) === academicYearId);
}

export function formatTermLabel(term: TermLike | null | undefined): string {
  const name = String(term?.name || 'Term').trim();
  const yearName = termAcademicYearName(term);
  const label = yearName ? `${name} — ${yearName}` : name;
  return term?.isCurrent ? `${label} (Current)` : label;
}
