'use client';

import { filterTermsByAcademicYear, formatTermLabel, type TermLike } from '@/lib/term-utils';

interface TermOptionsProps {
  terms: TermLike[] | null | undefined;
  academicYearId?: string | null;
}

export function TermOptions({ terms, academicYearId }: TermOptionsProps) {
  const visibleTerms = filterTermsByAcademicYear(Array.isArray(terms) ? terms : [], academicYearId);

  return (
    <>
      {visibleTerms.map(term => (
        <option key={term.id} value={term.id}>
          {formatTermLabel(term)}
        </option>
      ))}
    </>
  );
}
