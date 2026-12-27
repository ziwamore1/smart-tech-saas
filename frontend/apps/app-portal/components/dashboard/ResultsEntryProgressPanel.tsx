'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { accessApi, termApi } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSchoolSocket } from '@/lib/use-school-socket';

const EXAMS = [
  { key: 'MID_TERM', label: 'Mid-Term' },
  { key: 'END_TERM', label: 'End-of-Term' },
] as const;

export default function ResultsEntryProgressPanel() {
  const { user, isAuthenticated } = useAuth();
  const queryClient = useQueryClient();

  const { data: term } = useQuery({
    queryKey: ['results-entry-progress-current-term'],
    queryFn: async () => {
      const response = await termApi.getCurrent();
      return response.data?.data || response.data;
    },
    enabled: isAuthenticated,
  });

  const termId = term?.id;
  const { data, isLoading, isError } = useQuery({
    queryKey: ['results-entry-progress-dashboard', user?.schoolId, termId],
    queryFn: async () => {
      const response = await accessApi.getResultsEntryProgress(termId);
      return response.data?.data || response.data;
    },
    enabled: isAuthenticated && !!user?.schoolId && !!termId,
    refetchInterval: 20000,
  });

  useSchoolSocket({
    'results:live': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] }),
    'results:saved': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] }),
    'results:published': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] }),
  });

  const classes = Array.isArray(data?.classes) ? data.classes : [];
  const summary = useMemo(() => EXAMS.map(({ key, label }) => {
    const backend = data?.summary?.[key];
    const exams = classes.map((item: any) => item.exams?.[key]).filter(Boolean);
    const subjects = exams.flatMap((item: any) => item.subjects || []);
    const completionRate = backend?.completionRate ?? (subjects.length
      ? Math.round(subjects.reduce((total: number, item: any) => total + item.completionRate, 0) / subjects.length)
      : 0);
    return {
      key,
      label,
      completionRate,
      completeClasses: backend?.completeClasses ?? exams.filter((item: any) => item.complete).length,
      totalClasses: backend?.totalClasses ?? classes.length,
      outstandingTeachers: new Set(exams.flatMap((item: any) => (item.outstandingTeachers || []).map((teacher: any) => teacher.id).filter((id: string) => id !== 'unassigned'))).size,
    };
  }), [classes, data?.summary]);

  return (
    <section className="mb-6 rounded-2xl border border-slate-200 bg-white p-5 text-slate-900 shadow-lg">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="h-2.5 w-2.5 rounded-full bg-emerald-500 shadow-[0_0_0_5px_rgba(16,185,129,0.15)]" />
            <h2 className="text-xl font-bold">Results Entry Progress</h2>
            <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-emerald-700">Live</span>
          </div>
          <p className="mt-2 text-sm text-slate-600">
            {term?.name ? `${term.name} · ` : ''}Track completion and see which teachers still have entries outstanding.
          </p>
        </div>
        <Link href="/dashboard/results-entry-progress" className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-bold text-indigo-700 hover:bg-indigo-100">
          Open full progress
        </Link>
      </div>

      {isLoading ? (
        <div className="mt-5 h-24 animate-pulse rounded-xl bg-slate-100" />
      ) : isError ? (
        <p className="mt-5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">Progress is temporarily unavailable.</p>
      ) : !termId ? (
        <p className="mt-5 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600">No current term is configured.</p>
      ) : (
        <>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {summary.map((item) => (
              <div key={item.key} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-xs font-bold uppercase tracking-wide text-slate-500">{item.label}</span>
                  <span className="text-lg font-extrabold text-slate-900">{item.completionRate}%</span>
                </div>
                <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${Math.min(item.completionRate, 100)}%` }} />
                </div>
                <p className="mt-2 text-xs text-slate-600">
                  {item.completeClasses}/{item.totalClasses} classes complete · {item.outstandingTeachers} teacher{item.outstandingTeachers === 1 ? '' : 's'} outstanding
                </p>
              </div>
            ))}
          </div>
          {classes.length > 0 && (
            <div className="mt-5 overflow-x-auto">
              <table className="w-full min-w-[620px] text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-500">
                    <th className="px-2 py-2">Class</th>
                    <th className="px-2 py-2">Students</th>
                    {EXAMS.map((exam) => <th key={exam.key} className="px-2 py-2">{exam.label}</th>)}
                    <th className="px-2 py-2">Outstanding</th>
                  </tr>
                </thead>
                <tbody>
                  {classes.map((item: any) => {
                    const pending = new Map<string, string>();
                    for (const exam of EXAMS) {
                      for (const teacher of item.exams?.[exam.key]?.outstandingTeachers || []) {
                        if (teacher.id !== 'unassigned') pending.set(teacher.id, teacher.name);
                      }
                    }
                    return (
                      <tr key={item.classId} className="border-b border-slate-100 last:border-0">
                        <td className="px-2 py-3 font-semibold text-slate-900">{item.className}</td>
                        <td className="px-2 py-3 text-slate-600">{item.totalStudents}</td>
                        {EXAMS.map((exam) => {
                          const progress = item.exams?.[exam.key];
                          return <td key={exam.key} className={`px-2 py-3 font-bold ${progress?.complete ? 'text-emerald-700' : 'text-amber-700'}`}>{progress?.completionRate ?? 0}%</td>;
                        })}
                        <td className="px-2 py-3 text-slate-600">{pending.size ? [...pending.values()].join(', ') : 'None'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
