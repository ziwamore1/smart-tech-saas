'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  academicYearApi,
  classApi,
  getApiErrorMessage,
  studentSubjectApi,
} from '@/lib/api';
import { useAuth } from '@/lib/auth-context';

const unwrapData = (response: any) => {
  let current = response?.data ?? response;
  for (let i = 0; i < 4; i += 1) {
    if (
      current &&
      typeof current === 'object' &&
      !Array.isArray(current) &&
      Object.prototype.hasOwnProperty.call(current, 'data') &&
      current.data !== undefined
    ) {
      current = current.data;
    } else {
      break;
    }
  }
  return current;
};

const extractList = (response: any, keys: string[] = []) => {
  const value = unwrapData(response);
  if (Array.isArray(value)) return value;
  if (value && typeof value === 'object') {
    for (const key of [...keys, 'data', 'students', 'classes', 'years', 'items']) {
      if (Array.isArray((value as any)[key])) return (value as any)[key];
    }
  }
  return [];
};

const sameIds = (left: string[], right: string[]) => {
  if (left.length !== right.length) return false;
  const sortedLeft = [...left].sort();
  const sortedRight = [...right].sort();
  return sortedLeft.every((id, index) => id === sortedRight[index]);
};

const studentDisplayName = (student: any) =>
  `${student?.firstName || ''} ${student?.lastName || ''}`.trim() || student?.admissionNumber || 'Student';

const statusStyles: Record<string, string> = {
  COMPLETE: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  INCOMPLETE: 'border-amber-200 bg-amber-50 text-amber-800',
  DUPLICATES: 'border-rose-200 bg-rose-50 text-rose-700',
  ANOMALY: 'border-orange-200 bg-orange-50 text-orange-700',
};

const statusLabels: Record<string, string> = {
  COMPLETE: 'Correct',
  INCOMPLETE: 'Incomplete',
  DUPLICATES: 'Duplicate',
  ANOMALY: 'Not offered',
};

const operationLabels: Record<string, string> = {
  ADD_OPTIONAL: 'Add optional subject',
  REMOVE_OPTIONAL: 'Remove optional subject',
  SET_OPTIONAL: 'Set optional subjects',
  CLEAR_OPTIONAL: 'Clear all optional subjects',
  COPY_FROM_STUDENT: 'Copy optional subjects from student',
  RECONCILE_COMPULSORY: 'Ensure compulsory subjects',
};

const SUBJECT_REQUIRED_OPERATIONS = ['ADD_OPTIONAL', 'REMOVE_OPTIONAL', 'SET_OPTIONAL'];

const getQueryParam = (key: string) =>
  typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get(key) || '';

export default function StudentSubjectsPage() {
  const queryClient = useQueryClient();
  const { allRoles, isSuperAdmin } = useAuth();
  const normalizedRoles = (allRoles || []).map((role: string) => String(role).toUpperCase().replace(/[^A-Z0-9]/g, ''));
  const canOverrideCompulsory =
    isSuperAdmin === true ||
    normalizedRoles.some((role: string) => ['DIRECTOR', 'DEPUTYDIRECTOR', 'HEADTEACHER'].includes(role));
  const canManageSpecialSubjects =
    canOverrideCompulsory || normalizedRoles.some((role: string) => ['HOD'].includes(role));

  const [academicYearId, setAcademicYearId] = useState('');
  const [classId, setClassId] = useState('');
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const [draftOptional, setDraftOptional] = useState<Record<string, string[]>>({});
  const [dirtyStudentIds, setDirtyStudentIds] = useState<string[]>([]);

  const [detailStudentId, setDetailStudentId] = useState<string | null>(null);
  const [detailOptional, setDetailOptional] = useState<string[]>([]);
  const [detailSpecialOptional, setDetailSpecialOptional] = useState<string[]>([]);
  const [detailInitialSpecialOptional, setDetailInitialSpecialOptional] = useState<string[]>([]);
  const [detailSpecialToAdd, setDetailSpecialToAdd] = useState('');
  const [detailReason, setDetailReason] = useState('');
  const [overrideCompulsoryId, setOverrideCompulsoryId] = useState('');

  const [bulkOperation, setBulkOperation] = useState('ADD_OPTIONAL');
  const [bulkSubjectIds, setBulkSubjectIds] = useState<string[]>([]);
  const [bulkSourceStudentId, setBulkSourceStudentId] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkResult, setBulkResult] = useState<any>(null);

  const [showDiagnostics, setShowDiagnostics] = useState(false);
  const [reconcileOptions, setReconcileOptions] = useState({
    addMissingCompulsory: true,
    resolveDuplicates: true,
    removeNotOffered: false,
  });
  const [reconcilePreview, setReconcilePreview] = useState<any>(null);

  const yearsQuery = useQuery({
    queryKey: ['student-subjects-academic-years'],
    queryFn: async () => extractList(await academicYearApi.getAll(), ['academicYears', 'years']),
  });
  const years = yearsQuery.data || [];

  const classesQuery = useQuery({
    queryKey: ['student-subjects-classes'],
    queryFn: async () => extractList(await classApi.getAll(), ['classes']),
  });
  const classes = classesQuery.data || [];

  useEffect(() => {
    const requestedClassId = getQueryParam('classId');
    const requestedYearId = getQueryParam('academicYearId');
    if (requestedClassId) setClassId(requestedClassId);
    if (requestedYearId) setAcademicYearId(requestedYearId);
  }, []);

  useEffect(() => {
    if (!academicYearId && years.length > 0) {
      const requestedYearId = getQueryParam('academicYearId');
      if (requestedYearId) {
        setAcademicYearId(requestedYearId);
        return;
      }
      const current = years.find((year: any) => year.isCurrent) || years[0];
      setAcademicYearId(current.id);
    }
  }, [academicYearId, years]);

  useEffect(() => {
    if (!classId && classes.length > 0) {
      const requestedClassId = getQueryParam('classId');
      if (requestedClassId) {
        setClassId(requestedClassId);
        return;
      }
      setClassId(classes[0].id);
    }
  }, [classId, classes]);

  useEffect(() => {
    setSelectedStudentIds([]);
    setDraftOptional({});
    setDirtyStudentIds([]);
    setBulkResult(null);
    setReconcilePreview(null);
    setDetailStudentId(null);
  }, [classId, academicYearId]);

  const overviewQuery = useQuery({
    queryKey: ['student-subject-overview', classId, academicYearId, search, statusFilter],
    enabled: Boolean(classId),
    queryFn: async () =>
      unwrapData(
        await studentSubjectApi.getOverview(classId, {
          ...(academicYearId ? { academicYearId } : {}),
          ...(search.trim() ? { search: search.trim() } : {}),
          ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
        }),
      ),
  });
  const overview: any = overviewQuery.data || null;
  const overviewYearId = overview?.academicYearId || academicYearId || undefined;
  const students: any[] = Array.isArray(overview?.students) ? overview.students : [];
  const stats = overview?.stats || {};

  const subjectColumns = useMemo(() => {
    const seen = new Set<string>();
    const columns: Array<{ id: string; name: string; code?: string | null; isCompulsory: boolean }> = [];
    const addColumn = (subject: any, isCompulsory: boolean) => {
      const id = subject?.id || subject?.subjectId;
      if (!id || seen.has(id)) return;
      seen.add(id);
      columns.push({
        id,
        name: subject?.name || subject?.subject?.name || 'Subject',
        code: subject?.code || subject?.subject?.code || null,
        isCompulsory,
      });
    };
    for (const subject of overview?.subjects?.compulsorySubjects || []) addColumn(subject, true);
    for (const subject of overview?.subjects?.optionalSubjects || []) addColumn(subject, false);
    return columns;
  }, [overview]);

  const optionalColumns = subjectColumns.filter((column) => !column.isCompulsory);

  useEffect(() => {
    if (!overview) return;
    if (Number(overview?.subjects?.optional ?? 0) === 0) {
      setBulkOperation((previous) =>
        SUBJECT_REQUIRED_OPERATIONS.includes(previous) ? 'RECONCILE_COMPULSORY' : previous,
      );
      setBulkSubjectIds([]);
      setBulkResult(null);
    }
  }, [classId, overviewYearId, overview]);

  const serverOptionalIds = (row: any): string[] => {
    const subjects = Array.isArray(row?.subjects) ? row.subjects : [];
    return Array.from(
      new Set(
        subjects
          .filter((subject: any) => subject.offered && !subject.isCompulsory)
          .map((subject: any) => subject.subjectId),
      ),
    );
  };

  const rowOptionalIds = (row: any): string[] => {
    const studentId = row?.student?.id;
    return draftOptional[studentId] ?? serverOptionalIds(row);
  };

  const clearRowDraft = (studentId: string) => {
    setDraftOptional((previous) => {
      const next = { ...previous };
      delete next[studentId];
      return next;
    });
    setDirtyStudentIds((previous) => previous.filter((id) => id !== studentId));
  };

  const toggleOptional = (row: any, subjectId: string, checked: boolean) => {
    const studentId = row?.student?.id;
    if (!studentId) return;
    const current = rowOptionalIds(row);
    const next = checked
      ? Array.from(new Set([...current, subjectId]))
      : current.filter((id) => id !== subjectId);
    if (sameIds(next, serverOptionalIds(row))) {
      clearRowDraft(studentId);
      return;
    }
    setDraftOptional((previous) => ({ ...previous, [studentId]: next }));
    setDirtyStudentIds((previous) => (previous.includes(studentId) ? previous : [...previous, studentId]));
  };

  const invalidateSubjectData = async () => {
    await queryClient.invalidateQueries({ queryKey: ['student-subject-overview'] });
    await queryClient.invalidateQueries({ queryKey: ['subject-detail'] });
    await queryClient.invalidateQueries({ queryKey: ['subject-diagnostics'] });
    await queryClient.invalidateQueries({ queryKey: ['subject-history'] });
  };

  const saveRowMutation = useMutation({
    mutationFn: async (studentId: string) => {
      const row = students.find((student) => student.student?.id === studentId);
      const optionalSubjectIds = row ? rowOptionalIds(row) : draftOptional[studentId] || [];
      return studentSubjectApi.editDetail(studentId, {
        classId,
        optionalSubjectIds,
        ...(overviewYearId ? { academicYearId: overviewYearId } : {}),
        reason: 'Updated from subject assignment matrix',
      });
    },
    onSuccess: async (_response, studentId) => {
      clearRowDraft(studentId);
      setBulkResult(null);
      await invalidateSubjectData();
      toast.success('Student subject assignment saved');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not save subject assignment')),
  });

  const saveAllMutation = useMutation({
    mutationFn: async () => {
      const ids = dirtyStudentIds.filter((id) => draftOptional[id] !== undefined);
      for (const studentId of ids) {
        const optionalSubjectIds = draftOptional[studentId] || [];
        await studentSubjectApi.editDetail(studentId, {
          classId,
          optionalSubjectIds,
          ...(overviewYearId ? { academicYearId: overviewYearId } : {}),
          reason: 'Bulk saved from subject assignment matrix',
        });
      }
      return ids.length;
    },
    onSuccess: async (count) => {
      setDraftOptional({});
      setDirtyStudentIds([]);
      setBulkResult(null);
      await invalidateSubjectData();
      toast.success(`${count} student assignment${count === 1 ? '' : 's'} saved`);
    },
    onError: async (error: any) => {
      await invalidateSubjectData();
      toast.error(getApiErrorMessage(error, 'Could not save all subject changes'));
    },
  });

  const detailQuery = useQuery({
    queryKey: ['subject-detail', detailStudentId, classId, overviewYearId],
    enabled: Boolean(detailStudentId && classId),
    queryFn: async () =>
      unwrapData(
        await studentSubjectApi.getDetail(detailStudentId as string, classId, overviewYearId),
      ),
  });
  const detail: any = detailQuery.data || null;

  useEffect(() => {
    if (!detail) return;
    const specialIds = Array.isArray(detail.specialOptionalSubjects)
      ? detail.specialOptionalSubjects.map((subject: any) => subject.id).filter(Boolean)
      : [];
    setDetailSpecialOptional(specialIds);
    setDetailInitialSpecialOptional(specialIds);
    setDetailSpecialToAdd('');
  }, [detailStudentId, detail?.student?.id, detail?.academicYearId]);

  const detailSpecialChanged =
    canManageSpecialSubjects && !sameIds(detailSpecialOptional, detailInitialSpecialOptional);
  const detailRequiresReason = Boolean(overrideCompulsoryId) || detailSpecialChanged;

  const detailMutation = useMutation({
    mutationFn: async () => {
      if (!detailStudentId) throw new Error('No student selected');
      const specialChanged =
        canManageSpecialSubjects && !sameIds(detailSpecialOptional, detailInitialSpecialOptional);
      if ((overrideCompulsoryId || specialChanged) && !detailReason.trim()) {
        throw new Error(
          overrideCompulsoryId
            ? 'A reason is required to remove a compulsory subject'
            : 'A reason is required when adding or removing a special optional subject',
        );
      }
      return studentSubjectApi.editDetail(detailStudentId, {
        classId,
        optionalSubjectIds: detailOptional,
        ...(canManageSpecialSubjects ? { specialOptionalSubjectIds: detailSpecialOptional } : {}),
        ...(overviewYearId ? { academicYearId: overviewYearId } : {}),
        ...(detailReason.trim() ? { reason: detailReason.trim() } : {}),
        ...(overrideCompulsoryId
          ? {
              overrideCompulsoryRemoval: true,
              removeCompulsorySubjectId: overrideCompulsoryId,
            }
          : {}),
      });
    },
    onSuccess: async () => {
      if (detailStudentId) clearRowDraft(detailStudentId);
      setDetailStudentId(null);
      setDetailSpecialOptional([]);
      setDetailInitialSpecialOptional([]);
      setDetailSpecialToAdd('');
      setOverrideCompulsoryId('');
      setDetailReason('');
      setBulkResult(null);
      await invalidateSubjectData();
      toast.success('Student assignment updated');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not update assignment')),
  });

  const bulkMutation = useMutation({
    mutationFn: async (dryRun: boolean) => {
      const operation = bulkOperation;
      if (selectedStudentIds.length === 0) throw new Error('Select at least one student first');
      if (SUBJECT_REQUIRED_OPERATIONS.includes(operation) && bulkSubjectIds.length === 0) {
        throw new Error('Choose at least one optional subject for this bulk operation');
      }
      if (operation === 'COPY_FROM_STUDENT' && !bulkSourceStudentId) {
        throw new Error('Choose the source student whose optional subjects should be copied');
      }
      return unwrapData(
        await studentSubjectApi.bulkOperation(classId, {
          operation: operation as any,
          studentIds: selectedStudentIds,
          ...(SUBJECT_REQUIRED_OPERATIONS.includes(operation) ? { subjectIds: bulkSubjectIds } : {}),
          ...(operation === 'COPY_FROM_STUDENT' ? { sourceStudentId: bulkSourceStudentId } : {}),
          ...(overviewYearId ? { academicYearId: overviewYearId } : {}),
          reason: bulkReason.trim() || 'Bulk subject assignment update',
          dryRun,
        }),
      );
    },
    onSuccess: async (result: any, dryRun: boolean) => {
      setBulkResult(result);
      if (dryRun) {
        toast.success(
          `Preview ready: ${result?.affectedStudents ?? 0} student(s) would be updated. Click Confirm apply to save.`,
        );
        return;
      }
      await invalidateSubjectData();
      setSelectedStudentIds([]);
      toast.success(`Updated ${result?.affectedStudents ?? 0} student assignment(s)`);
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Bulk subject operation failed')),
  });

  const diagnosticsQuery = useQuery({
    queryKey: ['subject-diagnostics', classId, overviewYearId],
    enabled: Boolean(showDiagnostics && classId),
    queryFn: async () =>
      unwrapData(
        await studentSubjectApi.diagnose(classId, overviewYearId),
      ),
  });
  const diagnostics: any = diagnosticsQuery.data || null;

  const reconcileMutation = useMutation({
    mutationFn: async (dryRun: boolean) =>
      unwrapData(
        await studentSubjectApi.reconcile(classId, {
          ...(overviewYearId ? { academicYearId: overviewYearId } : {}),
          ...reconcileOptions,
          dryRun,
          reason: 'Administrator subject reconciliation',
        }),
      ),
    onSuccess: async (result: any, dryRun: boolean) => {
      if (dryRun) {
        setReconcilePreview(result);
        toast.success(
          `Reconciliation preview: ${result?.changedStudents ?? 0} student(s) need changes`,
        );
        return;
      }
      setReconcilePreview(null);
      setBulkResult(null);
      await invalidateSubjectData();
      toast.success(`Reconciliation complete for ${result?.changedStudents ?? 0} student(s)`);
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Reconciliation failed')),
  });

  const visibleStudentIds = students.map((row: any) => row.student?.id).filter(Boolean);
  const allVisibleSelected =
    visibleStudentIds.length > 0 && visibleStudentIds.every((id: string) => selectedStudentIds.includes(id));

  const toggleAllVisible = () => {
    setBulkResult(null);
    setSelectedStudentIds((previous) => {
      if (allVisibleSelected) return previous.filter((id) => !visibleStudentIds.includes(id));
      return Array.from(new Set([...previous, ...visibleStudentIds]));
    });
  };

  const toggleStudentSelected = (studentId: string, checked: boolean) => {
    setBulkResult(null);
    setSelectedStudentIds((previous) =>
      checked
        ? Array.from(new Set([...previous, studentId]))
        : previous.filter((id) => id !== studentId),
    );
  };

  const toggleBulkSubject = (subjectId: string, checked: boolean) => {
    setBulkResult(null);
    setBulkSubjectIds((previous) =>
      checked
        ? Array.from(new Set([...previous, subjectId]))
        : previous.filter((id) => id !== subjectId),
    );
  };

  const updateReconcileOption = (
    key: 'addMissingCompulsory' | 'resolveDuplicates' | 'removeNotOffered',
    checked: boolean,
  ) => {
    setReconcilePreview(null);
    setReconcileOptions((previous) => ({ ...previous, [key]: checked }));
  };

  const openDetail = (row: any) => {
    const studentId = row?.student?.id;
    if (!studentId) return;
    const initialSpecial = Array.isArray(row?.specialOptionalSubjectIds)
      ? row.specialOptionalSubjectIds
      : (Array.isArray(row?.subjects) ? row.subjects : [])
          .filter((subject: any) => subject?.isSpecialOptional)
          .map((subject: any) => subject.subjectId);
    setDetailStudentId(studentId);
    setDetailOptional(rowOptionalIds(row));
    setDetailSpecialOptional(initialSpecial);
    setDetailInitialSpecialOptional(initialSpecial);
    setDetailSpecialToAdd('');
    setDetailReason('');
    setOverrideCompulsoryId('');
  };

  const refreshAll = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['student-subjects-academic-years'] }),
      queryClient.invalidateQueries({ queryKey: ['student-subjects-classes'] }),
      invalidateSubjectData(),
    ]);
  };

  const applyBulkOperation = () => {
    if (bulkResult?.dryRun === true) {
      bulkMutation.mutate(false);
      return;
    }
    bulkMutation.mutate(true);
  };

  const incompleteStudentIds = students
    .filter((row: any) => row.missingCompulsorySubjectIds?.length > 0)
    .map((row: any) => row.student?.id)
    .filter(Boolean);

  const selectIncompleteForCompulsory = () => {
    setSelectedStudentIds(incompleteStudentIds);
    setBulkOperation('RECONCILE_COMPULSORY');
    setBulkSubjectIds([]);
    setBulkResult(null);
  };

  const loading = overviewQuery.isLoading || yearsQuery.isLoading || classesQuery.isLoading;
  const selectedCount = selectedStudentIds.length;
  const requiresSubject = SUBJECT_REQUIRED_OPERATIONS.includes(bulkOperation);
  const requiresSourceStudent = bulkOperation === 'COPY_FROM_STUDENT';
  const canRunBulk =
    selectedCount > 0 &&
    (!requiresSubject || bulkSubjectIds.length > 0) &&
    (!requiresSourceStudent || Boolean(bulkSourceStudentId));
  const dirtyCount = dirtyStudentIds.length;

  return (
    <div className="mx-auto max-w-[1600px] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Student Subject Assignment</h1>
          <p className="mt-1 text-sm text-slate-500">
            Review compulsory and optional subjects, edit assignments safely, and reconcile class data before publishing results.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={refreshAll}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowDiagnostics(true)}
            disabled={!classId}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            Diagnostics &amp; reconciliation
          </button>
        </div>
      </div>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="grid gap-3 md:grid-cols-12">
          <label className="md:col-span-3">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Class</span>
            <select
              value={classId}
              onChange={(event) => setClassId(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">Select class</option>
              {classes.map((cls: any) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </label>
          <label className="md:col-span-3">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Academic year</span>
            <select
              value={academicYearId}
              onChange={(event) => setAcademicYearId(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="">Current / latest year</option>
              {years.map((year: any) => (
                <option key={year.id} value={year.id}>
                  {year.name}{year.isCurrent ? ' (current)' : ''}
                </option>
              ))}
            </select>
          </label>
          <label className="md:col-span-3">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Search students</span>
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Name or admission number"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            />
          </label>
          <label className="md:col-span-3">
            <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Assignment status</span>
            <select
              value={statusFilter}
              onChange={(event) => setStatusFilter(event.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">All statuses</option>
              <option value="COMPLETE">Correct assignments</option>
              <option value="INCOMPLETE">Incomplete (missing compulsory)</option>
              <option value="DUPLICATES">Duplicate assignments</option>
              <option value="NOT_OFFERED">Not offered subjects</option>
            </select>
          </label>
        </div>
        {overview?.class && (
          <p className="mt-3 text-xs text-slate-500">
            Showing <span className="font-semibold text-slate-700">{overview.class.name}</span>
            {overviewYearId ? ` · ${years.find((year: any) => year.id === overviewYearId)?.name || 'Selected academic year'}` : ''}
            {overviewQuery.isFetching ? ' · Updating...' : ''}
          </p>
        )}
      </section>

      {overviewQuery.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {getApiErrorMessage(overviewQuery.error, 'Could not load subject assignments')}
          <button type="button" onClick={() => overviewQuery.refetch()} className="ml-2 font-semibold underline">
            Retry
          </button>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
        <StatCard label="Compulsory subjects" value={overview?.subjects?.compulsory ?? '—'} tone="indigo" />
        <StatCard label="Optional offered" value={overview?.subjects?.optional ?? '—'} tone="sky" />
        <StatCard label="Students" value={stats.totalStudents ?? '—'} tone="slate" />
        <StatCard label="Correct assignments" value={stats.completeAssignments ?? '—'} tone="emerald" />
        <StatCard label="Incomplete" value={stats.incompleteAssignments ?? '—'} tone="amber" />
        <StatCard label="Duplicate assignments" value={stats.duplicateAssignments ?? '—'} tone="rose" />
        <StatCard label="Not offered" value={stats.notOfferedAssignments ?? '—'} tone="orange" />
      </section>

      {!classId ? (
        <EmptyState title="Select a class" description="Choose a class and academic year to open the subject assignment matrix." />
      ) : loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Loading subject assignment matrix...
        </div>
      ) : subjectColumns.length === 0 ? (
        <EmptyState
          title="No subjects offered for this class"
          description="Add compulsory or optional subjects to the class in Subjects / Classes management before assigning them to students."
        />
      ) : (
        <>
          {incompleteStudentIds.length > 0 && (
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 shadow-sm">
              <div>
                <h2 className="text-sm font-semibold text-amber-900">
                  {incompleteStudentIds.length} student{incompleteStudentIds.length === 1 ? '' : 's'} still missing compulsory subjects
                </h2>
                <p className="mt-0.5 text-xs text-amber-800">
                  {optionalColumns.length === 0
                    ? 'No optional subjects are offered for this class, so completion can be done in one compulsory-only step.'
                    : 'Select the incomplete students and use “Ensure compulsory subjects” to complete them without changing optional choices.'}
                </p>
              </div>
              <button
                type="button"
                onClick={selectIncompleteForCompulsory}
                className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white hover:bg-amber-700"
              >
                Select incomplete &amp; complete compulsory
              </button>
            </section>
          )}

          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Bulk edit selected students</h2>
                <p className="text-xs text-slate-500">
                  {selectedCount > 0
                    ? `${selectedCount} student${selectedCount === 1 ? '' : 's'} selected`
                    : 'Select students in the matrix, then choose an operation.'}
                  {' '}Apply always previews first, then asks you to confirm.
                  {dirtyCount > 0 ? ` · ${dirtyCount} unsaved row${dirtyCount === 1 ? '' : 's'}` : ''}
                </p>
              </div>
              {dirtyCount > 0 && (
                <button
                  type="button"
                  disabled={saveAllMutation.isPending}
                  onClick={() => saveAllMutation.mutate()}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                >
                  {saveAllMutation.isPending ? 'Saving changes...' : `Save ${dirtyCount} changed row${dirtyCount === 1 ? '' : 's'}`}
                </button>
              )}
            </div>
            <div className="mt-4 grid gap-3 lg:grid-cols-12">
              <label className="lg:col-span-3">
                <span className="mb-1 block text-xs font-semibold text-slate-500">Operation</span>
                <select
                  value={bulkOperation}
                  onChange={(event) => {
                    setBulkOperation(event.target.value);
                    setBulkSubjectIds([]);
                    setBulkResult(null);
                  }}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                >
                  {Object.entries(operationLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              {requiresSubject && (
                <div className="lg:col-span-3">
                  <span className="mb-1 block text-xs font-semibold text-slate-500">
                    Optional subjects {bulkSubjectIds.length > 0 ? `(${bulkSubjectIds.length} selected)` : ''}
                  </span>
                  {optionalColumns.length === 0 ? (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500">
                      No optional subjects are offered for this class.
                    </div>
                  ) : (
                    <div className="max-h-24 space-y-1 overflow-y-auto rounded-lg border border-slate-300 bg-white p-2">
                      {optionalColumns.map((subject) => (
                        <label key={subject.id} className="flex items-center gap-2 text-xs text-slate-700">
                          <input
                            type="checkbox"
                            checked={bulkSubjectIds.includes(subject.id)}
                            onChange={(event) => toggleBulkSubject(subject.id, event.target.checked)}
                            className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                          />
                          <span className="truncate">
                            {subject.code ? `${subject.code} — ` : ''}{subject.name}
                          </span>
                        </label>
                      ))}
                    </div>
                  )}
                  <span className="mt-1 block text-[11px] text-slate-500">
                    {bulkOperation === 'SET_OPTIONAL'
                      ? "Selected subjects replace each student's optional subjects."
                      : 'Apply the operation to the checked optional subjects.'}
                  </span>
                </div>
              )}
              {requiresSourceStudent && (
                <label className="lg:col-span-3">
                  <span className="mb-1 block text-xs font-semibold text-slate-500">Copy optional subjects from</span>
                  <select
                    value={bulkSourceStudentId}
                    onChange={(event) => {
                      setBulkSourceStudentId(event.target.value);
                      setBulkResult(null);
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select source student</option>
                    {students.map((row: any) => (
                      <option key={row.student.id} value={row.student.id}>
                        {studentDisplayName(row.student)} ({row.student.admissionNumber})
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <label className={requiresSubject || requiresSourceStudent ? 'lg:col-span-3' : 'lg:col-span-6'}>
                <span className="mb-1 block text-xs font-semibold text-slate-500">Reason (optional audit note)</span>
                <input
                  value={bulkReason}
                  onChange={(event) => {
                    setBulkReason(event.target.value);
                    setBulkResult(null);
                  }}
                  placeholder="e.g. Subject change request"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>
              <div className="flex flex-wrap items-end gap-2 lg:col-span-3">
                <button
                  type="button"
                  disabled={!canRunBulk || bulkMutation.isPending}
                  onClick={() => bulkMutation.mutate(true)}
                  className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                >
                  Preview changes
                </button>
                <button
                  type="button"
                  disabled={!canRunBulk || bulkMutation.isPending}
                  onClick={applyBulkOperation}
                  className="rounded-lg bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {bulkMutation.isPending
                    ? 'Working...'
                    : bulkResult?.dryRun === true
                      ? 'Confirm apply'
                      : 'Apply operation'}
                </button>
              </div>
            </div>
            {bulkResult && (
              <div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm text-indigo-900">
                <span className="font-semibold">{bulkResult.dryRun ? 'Preview:' : 'Result:'}</span>{' '}
                {bulkResult.dryRun
                  ? `${bulkResult.affectedStudents ?? 0} of ${bulkResult.selectedStudents ?? 0} selected student(s) would change.`
                  : `${bulkResult.affectedStudents ?? 0} of ${bulkResult.selectedStudents ?? 0} selected student(s) updated.`}
                {bulkResult.skippedStudents > 0 ? ` ${bulkResult.skippedStudents} skipped.` : ''}
                {bulkResult.dryRun && (
                  <button
                    type="button"
                    onClick={() => setBulkResult(null)}
                    className="ml-3 text-xs font-semibold underline"
                  >
                    Clear preview
                  </button>
                )}
              </div>
            )}
          </section>

          <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-4 py-3">
              <div>
                <h2 className="text-base font-semibold text-slate-900">Assignment matrix</h2>
                <p className="text-xs text-slate-500">
                  C = compulsory · tick optional subjects · edits are staged until saved.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={toggleAllVisible}
                  disabled={students.length === 0}
                  className="rounded-lg border border-slate-300 px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {allVisibleSelected ? 'Clear visible selection' : 'Select all visible'}
                </button>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-1 text-slate-600">
                  {students.length} student{students.length === 1 ? '' : 's'}
                </span>
              </div>
            </div>

            {students.length === 0 ? (
              <div className="p-10 text-center">
                <p className="text-sm font-semibold text-slate-800">No students match these filters</p>
                <p className="mt-1 text-xs text-slate-500">
                  Try clearing the search or status filter, or confirm active enrollments exist for this class and academic year.
                </p>
              </div>
            ) : (
              <div className="max-h-[65vh] overflow-auto">
                <table className="min-w-full border-separate border-spacing-0 text-sm">
                  <thead className="sticky top-0 z-20 bg-slate-50">
                    <tr>
                      <th className="sticky left-0 z-30 min-w-[230px] border-b border-slate-200 bg-slate-50 px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Student
                      </th>
                      {subjectColumns.map((subject) => (
                        <th
                          key={subject.id}
                          className="min-w-[110px] border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-center text-xs font-semibold text-slate-700"
                        >
                          <div>{subject.name}</div>
                          <div className="mt-1 flex items-center justify-center gap-1">
                            {subject.code && <span className="font-normal text-slate-400">{subject.code}</span>}
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold ${
                                subject.isCompulsory
                                  ? 'bg-indigo-100 text-indigo-700'
                                  : 'bg-sky-100 text-sky-700'
                              }`}
                            >
                              {subject.isCompulsory ? 'C' : 'Optional'}
                            </span>
                          </div>
                        </th>
                      ))}
                      <th className="min-w-[90px] border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-center text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Total
                      </th>
                      <th className="min-w-[180px] border-b border-l border-slate-200 bg-slate-50 px-3 py-3 text-left text-xs font-semibold uppercase tracking-wide text-slate-600">
                        Status
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {students.map((row: any) => {
                      const student = row.student;
                      const optionalIds = rowOptionalIds(row);
                      const assignedSubjectIds = new Set(
                        (Array.isArray(row.subjects) ? row.subjects : []).map((subject: any) => subject.subjectId),
                      );
                      const dirty = dirtyStudentIds.includes(student.id);
                      const totalCount =
                        Number(row.totalUniqueSubjects) ||
                        Number(row.compulsoryAssigned || 0) +
                          optionalIds.filter((id) => optionalColumns.some((subject) => subject.id === id)).length +
                          Number(row.specialOptionalSelected || 0);
                      return (
                        <tr
                          key={student.id}
                          className={`${dirty ? 'bg-amber-50/60' : 'bg-white'} hover:bg-slate-50/80`}
                        >
                          <td className={`sticky left-0 z-10 border-b border-slate-100 px-3 py-2.5 ${dirty ? 'bg-amber-50' : 'bg-white'}`}>
                            <div className="flex items-start gap-2">
                              <input
                                type="checkbox"
                                checked={selectedStudentIds.includes(student.id)}
                                onChange={(event) => toggleStudentSelected(student.id, event.target.checked)}
                                className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                                aria-label={`Select ${studentDisplayName(student)}`}
                              />
                              <div className="min-w-0">
                                <button
                                  type="button"
                                  onClick={() => openDetail(row)}
                                  className="truncate text-left font-semibold text-slate-800 hover:text-indigo-700 hover:underline"
                                >
                                  {studentDisplayName(student)}
                                </button>
                                <div className="text-xs text-slate-500">{student.admissionNumber}</div>
                                {row.missingCompulsorySubjectIds?.length > 0 && (
                                  <div className="mt-1 text-[11px] font-medium text-amber-700">
                                    Missing {row.missingCompulsorySubjectIds.length} compulsory
                                  </div>
                                )}
                              </div>
                            </div>
                          </td>
                          {subjectColumns.map((subject) => {
                            const isCompulsory = subject.isCompulsory;
                            const isSelected = optionalIds.includes(subject.id);
                            return (
                              <td
                                key={subject.id}
                                className="border-b border-l border-slate-100 px-2 py-2.5 text-center"
                              >
                                {isCompulsory ? (
                                  <span
                                    title={
                                      assignedSubjectIds.has(subject.id)
                                        ? 'Compulsory subject assigned'
                                        : 'Compulsory subject missing'
                                    }
                                    className={`inline-flex min-w-7 items-center justify-center rounded-md px-2 py-1 text-xs font-bold ${
                                      assignedSubjectIds.has(subject.id)
                                        ? 'bg-indigo-50 text-indigo-700'
                                        : 'bg-amber-100 text-amber-800'
                                    }`}
                                  >
                                    C
                                  </span>
                                ) : (
                                  <input
                                    type="checkbox"
                                    checked={isSelected}
                                    onChange={(event) => toggleOptional(row, subject.id, event.target.checked)}
                                    aria-label={`${subject.name} for ${studentDisplayName(student)}`}
                                    className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                                  />
                                )}
                              </td>
                            );
                          })}
                          <td className="border-b border-l border-slate-100 px-2 py-2.5 text-center">
                            <span
                              className={`inline-flex min-w-8 items-center justify-center rounded-full px-2 py-1 text-xs font-semibold ${
                                row.missingCompulsorySubjectIds?.length > 0
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {totalCount}
                            </span>
                          </td>
                          <td className="border-b border-l border-slate-100 px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                                  statusStyles[row.status] || 'border-slate-200 bg-slate-50 text-slate-600'
                                }`}
                              >
                                {statusLabels[row.status] || row.status}
                              </span>
                              {row.duplicateCount > 0 && (
                                <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                                  {row.duplicateCount} duplicate
                                </span>
                              )}
                              {row.notOfferedSubjectIds?.length > 0 && (
                                <span className="rounded-full border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700">
                                  {row.notOfferedSubjectIds.length} not offered
                                </span>
                              )}
                              {row.specialOptionalSelected > 0 && (
                                <span className="rounded-full border border-sky-200 bg-sky-50 px-2 py-0.5 text-[11px] font-semibold text-sky-700">
                                  {row.specialOptionalSelected} special
                                </span>
                              )}
                              {dirty && (
                                <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                                  Unsaved
                                </span>
                              )}
                            </div>
                            <div className="mt-2 flex flex-wrap gap-1.5">
                              <button
                                type="button"
                                onClick={() => openDetail(row)}
                                className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-slate-600 hover:bg-slate-50"
                              >
                                Edit
                              </button>
                              {dirty && (
                                <button
                                  type="button"
                                  disabled={saveRowMutation.isPending}
                                  onClick={() => saveRowMutation.mutate(student.id)}
                                  className="rounded-md bg-indigo-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                                >
                                  Save row
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </>
      )}

      {detailStudentId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">
                  {detail?.student ? studentDisplayName(detail.student) : 'Student subjects'}
                </h2>
                <p className="text-xs text-slate-500">
                  {detail?.student?.admissionNumber || ''} {overview?.class?.name ? `· ${overview.class.name}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setDetailStudentId(null);
                  setDetailSpecialOptional([]);
                  setDetailInitialSpecialOptional([]);
                  setDetailSpecialToAdd('');
                  setOverrideCompulsoryId('');
                  setDetailReason('');
                }}
                className="rounded-lg px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {detailQuery.isLoading ? (
                <div className="py-10 text-center text-sm text-slate-500">Loading student assignment...</div>
              ) : detailQuery.isError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {getApiErrorMessage(detailQuery.error, 'Could not load student assignment')}
                </div>
              ) : detail ? (
                <div className="space-y-5">
                  <div className="grid gap-2 sm:grid-cols-5">
                    <MiniStat label="Subjects" value={detail.stats?.totalUniqueSubjects ?? 0} />
                    <MiniStat label="Compulsory" value={detail.stats?.compulsoryAssigned ?? 0} />
                    <MiniStat label="Optional" value={detail.stats?.optionalSelected ?? 0} />
                    <MiniStat label="Special" value={detail.stats?.specialOptionalSelected ?? 0} />
                    <MiniStat label="Duplicates" value={detail.stats?.duplicateCount ?? 0} />
                  </div>

                  {overrideCompulsoryId && (
                    <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                      You are about to remove a compulsory subject. Provide a clear reason below; this action will be recorded in the assignment history.
                    </div>
                  )}

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-800">Compulsory subjects</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(detail.compulsorySubjects || []).map((subject: any) => (
                        <div
                          key={subject.id}
                          className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-sm ${
                            overrideCompulsoryId === subject.id
                              ? 'border-rose-300 bg-rose-50'
                              : 'border-slate-200 bg-slate-50'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="truncate font-medium text-slate-800">{subject.name}</div>
                            {subject.code && <div className="text-xs text-slate-500">{subject.code}</div>}
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <span className="rounded-full bg-indigo-100 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">C</span>
                            {subject.selected && canOverrideCompulsory && (
                              <button
                                type="button"
                                onClick={() =>
                                  setOverrideCompulsoryId((previous) => (previous === subject.id ? '' : subject.id))
                                }
                                className="text-[11px] font-semibold text-rose-600 hover:underline"
                              >
                                {overrideCompulsoryId === subject.id ? 'Cancel removal' : 'Override removal'}
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-800">Optional subjects</h3>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {(detail.optionalSubjects || []).map((subject: any) => (
                        <label
                          key={subject.id}
                          className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm hover:bg-slate-50"
                        >
                          <input
                            type="checkbox"
                            checked={detailOptional.includes(subject.id)}
                            onChange={(event) =>
                              setDetailOptional((previous) =>
                                event.target.checked
                                  ? Array.from(new Set([...previous, subject.id]))
                                  : previous.filter((id) => id !== subject.id),
                              )
                            }
                            className="h-4 w-4 rounded border-slate-300 text-sky-600"
                          />
                          <span className="min-w-0 flex-1 truncate text-slate-800">{subject.name}</span>
                          {subject.code && <span className="text-xs text-slate-400">{subject.code}</span>}
                        </label>
                      ))}
                      {(detail.optionalSubjects || []).length === 0 && (
                        <p className="text-xs text-slate-500">No optional subjects are offered for this class.</p>
                      )}
                    </div>
                  </div>

                  {(canManageSpecialSubjects || (detail.specialOptionalSubjects || []).length > 0) && (
                    <div>
                      <h3 className="mb-1 text-sm font-semibold text-slate-800">
                        Special / cross-class optional subjects
                      </h3>
                      <p className="mb-2 text-xs text-slate-500">
                        Assign a subject from the school curriculum that this class does not offer. It will appear on this
                        student&apos;s result entry sheet, report card, and analytics only. Adding or removing one requires a reason.
                      </p>
                      {canManageSpecialSubjects && (
                        <div className="mb-2 flex flex-wrap gap-2">
                          <select
                            value={detailSpecialToAdd}
                            onChange={(event) => setDetailSpecialToAdd(event.target.value)}
                            className="min-w-[220px] flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
                          >
                            <option value="">Select a school subject not offered to this class</option>
                            {(detail.availableSpecialSubjects || [])
                              .filter((subject: any) => !detailSpecialOptional.includes(subject.id))
                              .map((subject: any) => (
                                <option key={subject.id} value={subject.id}>
                                  {subject.code ? `${subject.code} — ` : ''}{subject.name}
                                </option>
                              ))}
                          </select>
                          <button
                            type="button"
                            disabled={!detailSpecialToAdd}
                            onClick={() => {
                              if (!detailSpecialToAdd) return;
                              setDetailSpecialOptional((previous) =>
                                Array.from(new Set([...previous, detailSpecialToAdd])),
                              );
                              setDetailSpecialToAdd('');
                            }}
                            className="rounded-lg border border-sky-300 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                          >
                            Add special subject
                          </button>
                        </div>
                      )}
                      <div className="flex flex-wrap gap-2">
                        {detailSpecialOptional.length === 0 ? (
                          <p className="text-xs text-slate-500">No special optional subjects assigned.</p>
                        ) : (
                          detailSpecialOptional.map((subjectId) => {
                            const subject =
                              (detail.specialOptionalSubjects || []).find((item: any) => item.id === subjectId) ||
                              (detail.availableSpecialSubjects || []).find((item: any) => item.id === subjectId);
                            return (
                              <span
                                key={subjectId}
                                className="inline-flex items-center gap-2 rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-semibold text-sky-800"
                              >
                                {subject?.name || 'Subject'}
                                {subject?.code && <span className="font-normal text-sky-600">{subject.code}</span>}
                                {canManageSpecialSubjects && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDetailSpecialOptional((previous) =>
                                        previous.filter((id) => id !== subjectId),
                                      )
                                    }
                                    className="text-sky-700 hover:text-rose-700"
                                    aria-label={`Remove ${subject?.name || 'special subject'}`}
                                  >
                                    ×
                                  </button>
                                )}
                              </span>
                            );
                          })
                        )}
                      </div>
                      {detailSpecialChanged && (
                        <p className="mt-2 text-xs font-medium text-amber-700">
                          Special subject changes are pending. Enter a reason below before saving.
                        </p>
                      )}
                    </div>
                  )}

                  <div>
                    <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                      {detailRequiresReason ? 'Reason for override / special subject change *' : 'Reason for change (optional)'}
                    </label>
                    <textarea
                      value={detailReason}
                      onChange={(event) => setDetailReason(event.target.value)}
                      rows={2}
                      placeholder="Record why this assignment is changing..."
                      className={`w-full rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-1 ${
                        detailRequiresReason
                          ? 'border-amber-300 focus:border-amber-500 focus:ring-amber-500'
                          : 'border-slate-300 focus:border-indigo-500 focus:ring-indigo-500'
                      }`}
                    />
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold text-slate-800">Recent assignment history</h3>
                    {Array.isArray(detail.history) && detail.history.length > 0 ? (
                      <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 bg-slate-50 p-2 text-xs">
                        {detail.history.slice(0, 20).map((item: any) => (
                          <div key={item.id} className="flex items-start justify-between gap-3 rounded-md bg-white px-2 py-1.5">
                            <div>
                              <span className="font-semibold text-slate-700">{item.subject?.name || 'Subject'}</span>
                              <span className="text-slate-500"> · {item.changeType} · {item.previousState || 'NONE'} → {item.newState}</span>
                              {item.reason && <div className="text-slate-500">{item.reason}</div>}
                            </div>
                            <span className="shrink-0 text-slate-400">
                              {item.createdAt ? new Date(item.createdAt).toLocaleDateString() : ''}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-xs text-slate-500">No assignment history recorded yet.</p>
                    )}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => {
                  setDetailStudentId(null);
                  setDetailSpecialOptional([]);
                  setDetailInitialSpecialOptional([]);
                  setDetailSpecialToAdd('');
                  setOverrideCompulsoryId('');
                  setDetailReason('');
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={detailMutation.isPending || detailQuery.isLoading}
                onClick={() => detailMutation.mutate()}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {detailMutation.isPending
                  ? 'Saving...'
                  : overrideCompulsoryId
                    ? 'Save with override'
                    : detailSpecialChanged
                      ? 'Save special subject change'
                      : 'Save assignment'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showDiagnostics && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Subject assignment diagnostics</h2>
                <p className="text-xs text-slate-500">
                  Audit duplicates, missing compulsory subjects, and subjects no longer offered for this class.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowDiagnostics(false)}
                className="rounded-lg px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              {diagnosticsQuery.isLoading ? (
                <div className="py-8 text-center text-sm text-slate-500">Running diagnostics...</div>
              ) : diagnosticsQuery.isError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {getApiErrorMessage(diagnosticsQuery.error, 'Diagnostics failed')}
                </div>
              ) : diagnostics ? (
                <>
                  <div className="grid gap-2 sm:grid-cols-5">
                    <MiniStat label="Students" value={diagnostics.summary?.totalStudents ?? 0} />
                    <MiniStat label="Duplicates" value={diagnostics.summary?.studentsWithDuplicates ?? 0} />
                    <MiniStat label="Missing compulsory" value={diagnostics.summary?.studentsWithMissingCompulsory ?? 0} />
                    <MiniStat label="Not offered" value={diagnostics.summary?.studentsWithNotOfferedSubjects ?? 0} />
                    <MiniStat label="Need review" value={diagnostics.summary?.studentsRequiringReview ?? 0} />
                  </div>
                  {(diagnostics.items || []).filter(
                    (item: any) =>
                      item.duplicateSubjectIds?.length > 0 ||
                      item.missingCompulsorySubjectIds?.length > 0 ||
                      item.notOfferedSubjectIds?.length > 0,
                  ).length === 0 ? (
                    <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">
                      No duplicate, missing compulsory, or not-offered assignments were found for this class.
                    </div>
                  ) : (
                    <div className="overflow-hidden rounded-lg border border-slate-200">
                      <div className="max-h-56 overflow-y-auto">
                        <table className="w-full text-left text-xs">
                          <thead className="sticky top-0 bg-slate-50 text-slate-600">
                            <tr>
                              <th className="px-3 py-2 font-semibold">Student</th>
                              <th className="px-3 py-2 font-semibold">Duplicates</th>
                              <th className="px-3 py-2 font-semibold">Missing compulsory</th>
                              <th className="px-3 py-2 font-semibold">Not offered</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(diagnostics.items || [])
                              .filter(
                                (item: any) =>
                                  item.duplicateSubjectIds?.length > 0 ||
                                  item.missingCompulsorySubjectIds?.length > 0 ||
                                  item.notOfferedSubjectIds?.length > 0,
                              )
                              .map((item: any) => (
                                <tr key={item.studentId} className="border-t border-slate-100">
                                  <td className="px-3 py-2">
                                    <div className="font-semibold text-slate-800">{item.studentName}</div>
                                    <div className="text-slate-500">{item.admissionNumber}</div>
                                  </td>
                                  <td className="px-3 py-2 text-rose-700">{item.duplicateSubjectIds?.length || 0}</td>
                                  <td className="px-3 py-2 text-amber-700">{item.missingCompulsorySubjectIds?.length || 0}</td>
                                  <td className="px-3 py-2 text-orange-700">{item.notOfferedSubjectIds?.length || 0}</td>
                                </tr>
                              ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}

                  <div className="rounded-xl border border-indigo-100 bg-indigo-50/60 p-4">
                    <h3 className="text-sm font-semibold text-indigo-900">Safe reconciliation</h3>
                    <p className="mt-1 text-xs text-indigo-800">
                      Preview before applying. Repeating this operation is safe; historical records remain intact and changes are logged.
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-3">
                      <label className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={reconcileOptions.addMissingCompulsory}
                          onChange={(event) =>
                            updateReconcileOption('addMissingCompulsory', event.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        Add missing compulsory
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={reconcileOptions.resolveDuplicates}
                          onChange={(event) =>
                            updateReconcileOption('resolveDuplicates', event.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        Deactivate duplicate rows
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-indigo-100 bg-white px-3 py-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          checked={reconcileOptions.removeNotOffered}
                          onChange={(event) =>
                            updateReconcileOption('removeNotOffered', event.target.checked)
                          }
                          className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        Remove subjects not offered
                      </label>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={reconcileMutation.isPending}
                        onClick={() => reconcileMutation.mutate(true)}
                        className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                      >
                        Preview reconciliation
                      </button>
                      <button
                        type="button"
                        disabled={reconcileMutation.isPending || !reconcilePreview}
                        onClick={() => reconcileMutation.mutate(false)}
                        className="rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
                      >
                        Apply reconciliation
                      </button>
                      {reconcilePreview && (
                        <span className="text-xs text-indigo-900">
                          Preview: {reconcilePreview.changedStudents ?? 0} student(s) would change
                          {reconcilePreview.reviewStudents > 0
                            ? ` · ${reconcilePreview.reviewStudents} still require review`
                            : ''}
                        </span>
                      )}
                    </div>
                  </div>
                </>
              ) : null}
            </div>
            <div className="flex justify-end border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setShowDiagnostics(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  tone,
}: {
  label: string;
  value: number | string;
  tone: 'indigo' | 'sky' | 'slate' | 'emerald' | 'amber' | 'rose' | 'orange';
}) {
  const tones: Record<string, string> = {
    indigo: 'border-indigo-100 bg-indigo-50 text-indigo-800',
    sky: 'border-sky-100 bg-sky-50 text-sky-800',
    slate: 'border-slate-200 bg-slate-50 text-slate-800',
    emerald: 'border-emerald-100 bg-emerald-50 text-emerald-800',
    amber: 'border-amber-100 bg-amber-50 text-amber-800',
    rose: 'border-rose-100 bg-rose-50 text-rose-800',
    orange: 'border-orange-100 bg-orange-50 text-orange-800',
  };
  return (
    <div className={`rounded-xl border p-3 shadow-sm ${tones[tone] || tones.slate}`}>
      <div className="text-[11px] font-semibold uppercase tracking-wide opacity-70">{label}</div>
      <div className="mt-1 text-2xl font-bold">{value}</div>
    </div>
  );
}

function MiniStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-slate-800">{value}</div>
    </div>
  );
}

function EmptyState({ title, description }: { title: string; description: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
      <h2 className="text-base font-semibold text-slate-800">{title}</h2>
      <p className="mx-auto mt-1 max-w-xl text-sm text-slate-500">{description}</p>
    </div>
  );
}
