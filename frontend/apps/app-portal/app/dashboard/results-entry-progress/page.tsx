'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { accessApi, termApi } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSchoolSocket } from '@/lib/use-school-socket';
import { TermOptions } from '@/components/term-options';

const EXAM_ORDER = ['MID_TERM', 'END_TERM'] as const;
const EXAM_LABELS: Record<string, string> = {
  MID_TERM: 'Mid-Term',
  END_TERM: 'End-of-Term',
};

type ProgressTeacher = {
  id: string;
  name: string;
  pendingSubjects: number;
  enteredCount: number;
  totalExpected: number;
  completionRate: number;
  subjects: Array<{
    subjectId: string;
    subjectName: string;
    enteredCount: number;
    totalStudents: number;
    completionRate: number;
  }>;
};

type ExamProgress = {
  examType: string;
  totalStudents: number;
  totalSubjects: number;
  completeSubjects: number;
  completionRate: number;
  complete: boolean;
  subjects: Array<{
    subjectId: string;
    subjectName: string;
    subjectCode: string | null;
    enteredCount: number;
    totalStudents: number;
    completionRate: number;
    complete: boolean;
    teachers: Array<{ id: string; name: string }>;
  }>;
  outstandingTeachers: ProgressTeacher[];
};

type ClassProgress = {
  classId: string;
  className: string;
  classTeacherName: string | null;
  totalStudents: number;
  exams: Record<string, ExamProgress>;
};

type ProgressResponse = {
  termId: string | null;
  termName: string | null;
  generatedAt?: string;
  classes: ClassProgress[];
  summary?: Record<string, {
    totalClasses: number;
    completeClasses: number;
    totalSubjects: number;
    completeSubjects: number;
    completionRate: number;
    complete: boolean;
  }>;
};

function statusColors(complete: boolean, rate: number) {
  if (complete) return { bar: 'bg-emerald-500', text: 'text-emerald-700', chip: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (rate >= 50) return { bar: 'bg-amber-500', text: 'text-amber-700', chip: 'bg-amber-50 text-amber-700 border-amber-200' };
  return { bar: 'bg-rose-500', text: 'text-rose-700', chip: 'bg-rose-50 text-rose-700 border-rose-200' };
}

export default function ResultsEntryProgressPage() {
  const { user, isLoading: authLoading, isAuthenticated } = useAuth();
  const router = useRouter();
  const queryClient = useQueryClient();
  const [selectedTermId, setSelectedTermId] = useState('');

  const { data: termsData } = useQuery({
    queryKey: ['terms'],
    queryFn: async () => {
      const res = await termApi.getAll();
      const data = res.data?.data || res.data;
      return Array.isArray(data) ? data : [];
    },
  });
  const terms = useMemo(() => (Array.isArray(termsData) ? termsData : []), [termsData]);
  const currentTerm = useMemo(() => terms.find((term: any) => term.isCurrent) || terms[0], [terms]);

  useEffect(() => {
    if (!selectedTermId && currentTerm?.id) setSelectedTermId(currentTerm.id);
  }, [currentTerm, selectedTermId]);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) router.push('/login?redirect=/dashboard/results-entry-progress');
  }, [authLoading, isAuthenticated, router]);

  const termId = selectedTermId || currentTerm?.id || '';
  const { data, isLoading, isFetching, isError, refetch } = useQuery<ProgressResponse>({
    queryKey: ['results-entry-progress', user?.schoolId, termId],
    queryFn: async () => {
      const res = await accessApi.getResultsEntryProgress(termId || undefined);
      return res.data?.data || res.data;
    },
    enabled: isAuthenticated && !!user?.schoolId && !!termId,
    refetchInterval: 20000,
    refetchOnWindowFocus: true,
  });

  useSchoolSocket({
    'results:live': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress'] }),
    'results:saved': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress'] }),
    'results:published': () => queryClient.invalidateQueries({ queryKey: ['results-entry-progress'] }),
  });

  const classes = Array.isArray(data?.classes) ? data.classes : [];

  const summaryFor = (examType: string) => {
    const backendSummary = data?.summary?.[examType];
    if (backendSummary) return backendSummary;
    const classExams = classes.map((item) => item.exams?.[examType]).filter(Boolean);
    const subjects = classExams.flatMap((item) => item.subjects || []);
    const completeClasses = classExams.filter((item) => item.complete).length;
    return {
      totalClasses: classes.length,
      completeClasses,
      totalSubjects: subjects.length,
      completeSubjects: subjects.filter((item) => item.complete).length,
      completionRate: subjects.length > 0
        ? Math.round(subjects.reduce((sum, item) => sum + item.completionRate, 0) / subjects.length)
        : 0,
      complete: classes.length > 0 && completeClasses === classes.length,
    };
  };

  const outstandingCount = (examType: string) => {
    const ids = new Set<string>();
    for (const classItem of classes) {
      for (const teacher of classItem.exams?.[examType]?.outstandingTeachers || []) {
        if (teacher.id !== 'unassigned') ids.add(teacher.id);
      }
    }
    return ids.size;
  };

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-10 w-10 animate-spin rounded-full border-b-2 border-indigo-600" />
      </div>
    );
  }

  if (!isAuthenticated) return null;

  return (
    <div className="mx-auto max-w-7xl p-4 sm:p-6">
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="text-2xl font-bold text-slate-900">Results Entry Progress</h1>
            <span className="inline-flex items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-bold text-emerald-700">
              <span className="h-2 w-2 rounded-full bg-emerald-500" />
              LIVE MONITORING
            </span>
          </div>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">
            Track Mid-Term and End-of-Term entry completion for every class and see exactly which teachers still have outstanding subjects.
          </p>
          {data?.termName && (
            <p className="mt-2 text-xs font-medium text-slate-500">
              Showing {data.termName}
              {data.generatedAt ? ` · Updated ${new Date(data.generatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}` : ''}
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={selectedTermId}
            onChange={(event) => setSelectedTermId(event.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          >
            {!terms.length && <option value="">Select term</option>}
            <TermOptions terms={terms} />
          </select>
          <button
            type="button"
            onClick={() => refetch()}
            disabled={isFetching || !termId}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isFetching ? 'Refreshing...' : 'Refresh'}
          </button>
        </div>
      </div>

      {isError && (
        <div className="mb-6 flex items-center justify-between rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <span>Results entry progress could not be loaded.</span>
          <button type="button" onClick={() => refetch()} className="font-semibold underline">Retry</button>
        </div>
      )}

      {!termId && !isLoading && (
        <div className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-slate-500">
          No active term was found. Select a term to view results entry progress.
        </div>
      )}

      {termId && (
        <>
          <div className="mb-6 grid gap-4 lg:grid-cols-2">
            {EXAM_ORDER.map((examType) => {
              const summary = summaryFor(examType);
              const colors = statusColors(Boolean(summary.complete), Number(summary.completionRate) || 0);
              return (
                <div key={examType} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-500">{EXAM_LABELS[examType]}</p>
                      <p className="mt-1 text-3xl font-extrabold text-slate-900">{summary.completionRate ?? 0}%</p>
                      <p className="mt-1 text-sm text-slate-500">
                        {summary.completeClasses ?? 0} of {summary.totalClasses ?? 0} classes fully entered
                      </p>
                    </div>
                    <span className={`inline-flex rounded-full border px-3 py-1 text-xs font-bold ${colors.chip}`}>
                      {summary.complete ? 'All complete' : `In progress · ${outstandingCount(examType)} teacher${outstandingCount(examType) === 1 ? '' : 's'} pending`}
                    </span>
                  </div>
                  <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-100">
                    <div className={`h-full rounded-full transition-all duration-500 ${colors.bar}`} style={{ width: `${Math.min(Number(summary.completionRate) || 0, 100)}%` }} />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
                    <span><strong className="text-slate-700">{summary.completeSubjects ?? 0}/{summary.totalSubjects ?? 0}</strong> subjects complete</span>
                    <span><strong className="text-slate-700">{outstandingCount(examType)}</strong> outstanding teachers</span>
                  </div>
                </div>
              );
            })}
          </div>

          {isLoading && classes.length === 0 ? (
            <div className="grid gap-4">
              {[1, 2, 3].map((item) => (
                <div key={item} className="animate-pulse rounded-2xl border border-slate-200 bg-white p-5">
                  <div className="h-5 w-48 rounded bg-slate-200" />
                  <div className="mt-4 grid gap-4 lg:grid-cols-2">
                    <div className="h-36 rounded-xl bg-slate-100" />
                    <div className="h-36 rounded-xl bg-slate-100" />
                  </div>
                </div>
              ))}
            </div>
          ) : classes.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center">
              <p className="text-lg font-semibold text-slate-900">No classes found</p>
              <p className="mt-2 text-sm text-slate-500">Create classes and assign subjects to start tracking results entry.</p>
            </div>
          ) : (
            <div className="grid gap-4">
              {classes.map((classItem) => (
                <section key={classItem.classId} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-slate-900">{classItem.className}</h2>
                      <p className="mt-1 text-xs text-slate-500">
                        {classItem.totalStudents} student{classItem.totalStudents === 1 ? '' : 's'}
                        {classItem.classTeacherName ? ` · Class teacher: ${classItem.classTeacherName}` : ''}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {EXAM_ORDER.map((examType) => {
                        const exam = classItem.exams?.[examType];
                        if (!exam) return null;
                        const colors = statusColors(exam.complete, exam.completionRate);
                        return (
                          <span key={examType} className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${colors.chip}`}>
                            {EXAM_LABELS[examType]} {exam.completionRate}%
                          </span>
                        );
                      })}
                    </div>
                  </div>

                  <div className="mt-5 grid gap-4 lg:grid-cols-2">
                    {EXAM_ORDER.map((examType) => {
                      const exam = classItem.exams?.[examType];
                      if (!exam) return null;
                      const colors = statusColors(exam.complete, exam.completionRate);
                      const outstanding = exam.outstandingTeachers || [];
                      return (
                        <div key={examType} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <h3 className="text-sm font-bold text-slate-900">{EXAM_LABELS[examType]}</h3>
                              <p className="mt-0.5 text-xs text-slate-500">
                                {exam.completeSubjects}/{exam.totalSubjects} subjects complete
                              </p>
                            </div>
                            <span className={`text-sm font-extrabold ${colors.text}`}>{exam.completionRate}%</span>
                          </div>
                          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200">
                            <div className={`h-full rounded-full transition-all duration-500 ${colors.bar}`} style={{ width: `${Math.min(exam.completionRate, 100)}%` }} />
                          </div>

                          {exam.totalSubjects === 0 ? (
                            <p className="mt-4 text-xs text-slate-500">No subjects are configured for this class.</p>
                          ) : exam.complete ? (
                            <div className="mt-4 flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700">
                              <span>All subjects are fully entered for every student.</span>
                            </div>
                          ) : (
                            <div className="mt-4">
                              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">Teachers still outstanding</p>
                              {outstanding.length === 0 ? (
                                <p className="mt-2 text-xs text-slate-500">No outstanding teachers identified.</p>
                              ) : (
                                <div className="mt-2 grid gap-2">
                                  {outstanding.map((teacher) => (
                                    <div key={`${examType}-${teacher.id}`} className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="text-xs font-bold text-amber-900">{teacher.name}</span>
                                        <span className="text-[11px] font-semibold text-amber-700">
                                          {teacher.pendingSubjects} subject{teacher.pendingSubjects === 1 ? '' : 's'} pending · {teacher.enteredCount}/{teacher.totalExpected} entries
                                        </span>
                                      </div>
                                      <div className="mt-2 flex flex-wrap gap-1.5">
                                        {teacher.subjects.map((subject) => (
                                          <span key={`${teacher.id}-${subject.subjectId}`} className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-white px-2 py-0.5 text-[11px] text-amber-800">
                                            <span className="font-semibold">{subject.subjectName}</span>
                                            <span>{subject.enteredCount}/{subject.totalStudents}</span>
                                          </span>
                                        ))}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          )}

                          {exam.subjects.length > 0 && (
                            <details className="mt-4 rounded-lg border border-slate-200 bg-white px-3 py-2">
                              <summary className="cursor-pointer text-xs font-semibold text-slate-600">Subject breakdown</summary>
                              <div className="mt-2 grid gap-1.5">
                                {exam.subjects.map((subject) => {
                                  const subjectColors = statusColors(subject.complete, subject.completionRate);
                                  return (
                                    <div key={subject.subjectId} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs">
                                      <div className="min-w-0">
                                        <span className="font-semibold text-slate-800">{subject.subjectName}</span>
                                        <span className="ml-2 text-slate-500">
                                          {subject.teachers.length > 0 ? subject.teachers.map((teacher) => teacher.name).join(', ') : 'No teacher assigned'}
                                        </span>
                                      </div>
                                      <span className={`font-bold ${subjectColors.text}`}>
                                        {subject.enteredCount}/{subject.totalStudents} · {subject.completionRate}%
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </details>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
