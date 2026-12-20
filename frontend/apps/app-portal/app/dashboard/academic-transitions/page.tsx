'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  academicTransitionApi,
  academicYearApi,
  classApi,
  getApiErrorMessage,
  studentApi,
} from '@/lib/api';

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

const studentName = (student: any) =>
  `${student?.firstName || ''} ${student?.lastName || ''}`.trim() || student?.admissionNumber || 'Student';

const STATUS_STYLES: Record<string, string> = {
  NOT_STARTED: 'border-slate-200 bg-slate-50 text-slate-700',
  PREVIEW_READY: 'border-sky-200 bg-sky-50 text-sky-700',
  PROCESSING: 'border-indigo-200 bg-indigo-50 text-indigo-700',
  COMPLETED: 'border-emerald-200 bg-emerald-50 text-emerald-700',
  COMPLETED_WITH_EXCEPTIONS: 'border-amber-200 bg-amber-50 text-amber-800',
  FAILED: 'border-rose-200 bg-rose-50 text-rose-700',
  CANCELLED: 'border-slate-200 bg-slate-100 text-slate-600',
};

const STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Not started',
  PREVIEW_READY: 'Preview ready',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  COMPLETED_WITH_EXCEPTIONS: 'Completed with exceptions',
  FAILED: 'Failed',
  CANCELLED: 'Cancelled',
};

const OUTCOME_LABELS: Record<string, string> = {
  PROMOTED: 'Promoted',
  REPEATED: 'Repeated',
  GRADUATED: 'Graduated',
  EXCLUDED: 'Excluded',
  REVIEW: 'Requires review',
};

type ProgressionRow = {
  classId: string;
  className: string;
  nextClassId: string | null;
  isFinalClass: boolean;
  progressionGroup: string;
  currentDestination?: string;
  currentNextClassName?: string | null;
  currentReason?: string;
};

const defaultTransitionOptions = {
  graduationEnabled: true,
  requireResultsForGraduation: false,
  includeInactive: false,
  includeWithdrawn: false,
  includeSuspended: false,
  includeTransferred: false,
};

const csvEscape = (value: any) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const downloadCsvFile = (content: string, filename: string) => {
  const blob = new Blob([`\uFEFF${content}`], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const formatDateTime = (value: any) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

export default function AcademicTransitionsPage() {
  const queryClient = useQueryClient();
  const previousStatusRef = useRef<{ batchId: string | null; status: string | null }>({
    batchId: null,
    status: null,
  });

  const [fromYearId, setFromYearId] = useState('');
  const [toYearId, setToYearId] = useState('');
  const [options, setOptions] = useState({ ...defaultTransitionOptions });
  const [showOptions, setShowOptions] = useState(false);

  const [previewBatch, setPreviewBatch] = useState<any>(null);
  const [activeBatchId, setActiveBatchId] = useState<string | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmChecked, setConfirmChecked] = useState(false);
  const [showPreviewItems, setShowPreviewItems] = useState(false);
  const [downloadingReport, setDownloadingReport] = useState(false);
  const [reportBatchId, setReportBatchId] = useState<string | null>(null);

  const [manualOpen, setManualOpen] = useState(false);
  const [manualClassId, setManualClassId] = useState('');
  const [manualAction, setManualAction] = useState<'PROMOTE' | 'REPEAT' | 'GRADUATE' | 'EXCLUDE'>('PROMOTE');
  const [manualTargetClassId, setManualTargetClassId] = useState('');
  const [manualReason, setManualReason] = useState('');
  const [manualSearch, setManualSearch] = useState('');
  const [manualSelectedIds, setManualSelectedIds] = useState<string[]>([]);
  const [manualPreviewBatch, setManualPreviewBatch] = useState<any>(null);

  const [progressionOpen, setProgressionOpen] = useState(false);
  const [progressionRows, setProgressionRows] = useState<ProgressionRow[]>([]);

  const yearsQuery = useQuery({
    queryKey: ['academic-transition-years'],
    queryFn: async () => extractList(await academicYearApi.getAll(), ['academicYears', 'years']),
  });
  const years = (yearsQuery.data || []) as any[];

  const classesQuery = useQuery({
    queryKey: ['academic-transition-classes'],
    queryFn: async () => extractList(await classApi.getAll(), ['classes']),
  });
  const classes = (classesQuery.data || []) as any[];

  useEffect(() => {
    if (years.length === 0) return;
    let nextFrom = fromYearId;
    if (!nextFrom || !years.some((year: any) => year.id === nextFrom)) {
      const current = years.find((year: any) => year.isCurrent) || years[0];
      nextFrom = current?.id || '';
      if (nextFrom !== fromYearId) setFromYearId(nextFrom);
    }
    if (!toYearId || toYearId === nextFrom || !years.some((year: any) => year.id === toYearId)) {
      const selectedFrom = years.find((year: any) => year.id === nextFrom);
      const sorted = [...years].sort(
        (a: any, b: any) => new Date(a.startDate || 0).getTime() - new Date(b.startDate || 0).getTime(),
      );
      const afterFrom = selectedFrom
        ? sorted.find(
            (year: any) =>
              year.id !== selectedFrom.id &&
              new Date(year.startDate || 0).getTime() > new Date(selectedFrom.startDate || 0).getTime(),
          )
        : null;
      const fallback = sorted.find((year: any) => year.id !== nextFrom);
      const nextTo = (afterFrom || fallback)?.id || '';
      if (nextTo && nextTo !== toYearId) setToYearId(nextTo);
    }
  }, [years, fromYearId, toYearId]);

  useEffect(() => {
    if (manualOpen && !manualClassId && classes.length > 0) {
      setManualClassId(classes[0].id);
    }
  }, [manualOpen, manualClassId, classes]);

  const activeBatchQuery = useQuery({
    queryKey: ['academic-transition-batch', activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: async () => unwrapData(await academicTransitionApi.getBatch(activeBatchId as string)),
    refetchInterval: (query) => {
      const data: any = query.state.data;
      return data?.status === 'PROCESSING' ? 1500 : false;
    },
  });

  const activeBatch: any = activeBatchId ? activeBatchQuery.data ?? previewBatch : previewBatch;

  useEffect(() => {
    const status = activeBatch?.status;
    if (!status) return;
    const batchId = activeBatch?.id ?? activeBatchId ?? null;
    const previous = previousStatusRef.current;
    if (
      previous.batchId === batchId &&
      previous.status === 'PROCESSING' &&
      ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS', 'FAILED'].includes(status)
    ) {
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      if (status === 'FAILED') {
        toast.error(activeBatch?.lastError || 'The academic transition failed');
      } else if (status === 'COMPLETED_WITH_EXCEPTIONS') {
        toast.warning('Transition completed with exceptions. Review the report before proceeding.');
      } else {
        toast.success('Academic transition completed successfully');
      }
    }
    previousStatusRef.current = { batchId, status };
  }, [activeBatch?.id, activeBatch?.status, activeBatch?.lastError, activeBatchId, queryClient]);

  const batchesQuery = useQuery({
    queryKey: ['academic-transition-batches'],
    queryFn: async () => extractList(await academicTransitionApi.getBatches(), ['batches']),
  });
  const batches = (batchesQuery.data || []) as any[];

  const previewMutation = useMutation({
    mutationFn: async () => {
      if (!fromYearId || !toYearId) throw new Error('Select both the current and new academic year');
      if (fromYearId === toYearId) throw new Error('The current and new academic year must be different');
      return unwrapData(
        await academicTransitionApi.preview({
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          options,
        }),
      );
    },
    onSuccess: (batch: any) => {
      setPreviewBatch(batch);
      setActiveBatchId(batch?.id || null);
      if (batch?.id) {
        queryClient.setQueryData(['academic-transition-batch', batch.id], batch);
      }
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      setShowPreviewItems(false);
      toast.success('Promotion preview generated. Review figures before processing.');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not generate transition preview')),
  });

  const executeMutation = useMutation({
    mutationFn: async (batchId: string) => {
      const response = await academicTransitionApi.execute(batchId, { wait: false });
      return { response: unwrapData(response), batchId };
    },
    onSuccess: (result: any) => {
      const batchId = result.batchId;
      queryClient.setQueryData(['academic-transition-batch', batchId], (previous: any) =>
        previous ? { ...previous, status: 'PROCESSING', startedAt: new Date().toISOString() } : previous,
      );
      setPreviewBatch((previous: any) =>
        previous && previous.id === batchId ? { ...previous, status: 'PROCESSING' } : previous,
      );
      setActiveBatchId(batchId);
      setConfirmOpen(false);
      setConfirmChecked(false);
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batch', batchId] });
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      toast.success('Automatic promotion started in the background. Progress will update automatically.');
    },
    onError: (error: any) => {
      setConfirmOpen(false);
      toast.error(getApiErrorMessage(error, 'Could not start the academic transition'));
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (batchId: string) => ({
      batchId,
      response: unwrapData(await academicTransitionApi.retry(batchId, { wait: false })),
    }),
    onSuccess: (result: any) => {
      const batchId = result.batchId;
      setActiveBatchId(batchId);
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batch', batchId] });
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      toast.success('Transition retry started');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not retry transition')),
  });

  const cancelMutation = useMutation({
    mutationFn: async (batchId: string) => unwrapData(await academicTransitionApi.cancel(batchId)),
    onSuccess: (_batch: any, batchId: string) => {
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batch', batchId] });
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      toast.success('Transition preview cancelled');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not cancel transition')),
  });

  const manualStudentsQuery = useQuery({
    queryKey: ['academic-transition-manual-students', manualClassId],
    enabled: Boolean(manualOpen && manualClassId),
    queryFn: async () => extractList(await studentApi.getAll({ classId: manualClassId, limit: 5000 }), ['students']),
  });
  const manualStudents = (manualStudentsQuery.data || []) as any[];
  const filteredManualStudents = useMemo(() => {
    const term = manualSearch.trim().toLowerCase();
    if (!term) return manualStudents;
    return manualStudents.filter((student: any) =>
      `${student.firstName || ''} ${student.lastName || ''} ${student.admissionNumber || ''}`
        .toLowerCase()
        .includes(term),
    );
  }, [manualStudents, manualSearch]);

  const manualPreviewMutation = useMutation({
    mutationFn: async () => {
      if (!fromYearId || !toYearId) throw new Error('Select both academic years before preparing a manual promotion');
      if (fromYearId === toYearId) throw new Error('The current and new academic year must be different');
      if (!manualClassId) throw new Error('Select the source class');
      if (manualSelectedIds.length === 0) throw new Error('Select at least one student');
      if (manualAction === 'PROMOTE' && !manualTargetClassId) {
        throw new Error('Choose the destination class for promotion');
      }
      const items = manualSelectedIds.map((studentId) => ({
        studentId,
        action: manualAction,
        ...(manualAction === 'PROMOTE' ? { toClassId: manualTargetClassId } : {}),
        ...(manualAction === 'REPEAT' && manualTargetClassId ? { toClassId: manualTargetClassId } : {}),
        ...(manualReason.trim() ? { reason: manualReason.trim() } : {}),
      }));
      return unwrapData(
        await academicTransitionApi.manualPreview({
          fromAcademicYearId: fromYearId,
          toAcademicYearId: toYearId,
          items,
          ...(manualReason.trim() ? { reason: manualReason.trim() } : {}),
        }),
      );
    },
    onSuccess: (batch: any) => {
      setManualPreviewBatch(batch);
      toast.success('Manual promotion preview prepared. Review it before executing.');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not prepare manual promotion preview')),
  });

  const manualExecuteMutation = useMutation({
    mutationFn: async () => {
      if (!manualPreviewBatch?.id) throw new Error('Generate a manual preview first');
      return unwrapData(await academicTransitionApi.manualExecute(manualPreviewBatch.id));
    },
    onSuccess: (batch: any) => {
      setManualOpen(false);
      setManualPreviewBatch(null);
      setManualSelectedIds([]);
      setManualReason('');
      if (batch?.id) {
        setActiveBatchId(batch.id);
        setPreviewBatch(batch);
        queryClient.setQueryData(['academic-transition-batch', batch.id], batch);
      }
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] });
      toast.success('Manual promotion processed');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Manual promotion failed')),
  });

  const clearManualPreview = () => {
    if (manualPreviewBatch) setManualPreviewBatch(null);
  };

  const openManualModal = () => {
    if (!fromYearId || !toYearId) {
      toast.error('Select both academic years first');
      return;
    }
    if (fromYearId === toYearId) {
      toast.error('The current and new academic year must be different');
      return;
    }
    setManualPreviewBatch(null);
    setManualSelectedIds([]);
    setManualReason('');
    setManualAction('PROMOTE');
    setManualTargetClassId('');
    setManualOpen(true);
  };

  const reportQuery = useQuery({
    queryKey: ['academic-transition-report', reportBatchId],
    enabled: Boolean(reportBatchId),
    queryFn: async () => unwrapData(await academicTransitionApi.getReport(reportBatchId as string)),
  });
  const reportData: any = reportQuery.data || null;

  const progressionQuery = useQuery({
    queryKey: ['academic-transition-progression'],
    enabled: progressionOpen,
    queryFn: async () => unwrapData(await academicTransitionApi.getClassProgression()),
  });

  useEffect(() => {
    if (!progressionOpen) return;
    const rows = progressionQuery.data?.classes;
    if (!Array.isArray(rows)) return;
    setProgressionRows(
      rows.map((row: any) => ({
        classId: row.classId,
        className: row.className,
        nextClassId: row.nextClassId || null,
        isFinalClass: row.isFinalClass === true,
        progressionGroup: row.progressionGroup || '',
        currentDestination: row.destination,
        currentNextClassName: row.nextClassName,
        currentReason: row.reason,
      })),
    );
  }, [progressionOpen, progressionQuery.data]);

  const saveProgressionMutation = useMutation({
    mutationFn: async () =>
      unwrapData(
        await academicTransitionApi.updateClassProgression(
          progressionRows.map((row) => ({
            classId: row.classId,
            nextClassId: row.isFinalClass ? null : row.nextClassId || null,
            isFinalClass: row.isFinalClass,
            progressionGroup: row.progressionGroup.trim() || null,
          })),
        ),
      ),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['academic-transition-progression'] });
      queryClient.invalidateQueries({ queryKey: ['academic-transition-batch'] });
      toast.success('Class progression configuration saved. Generate a fresh preview before processing.');
    },
    onError: (error: any) => toast.error(getApiErrorMessage(error, 'Could not save class progression')),
  });

  const updateProgressionRow = (classId: string, patch: Partial<ProgressionRow>) => {
    setProgressionRows((previous) =>
      previous.map((row) => (row.classId === classId ? { ...row, ...patch } : row)),
    );
  };

  const previewData = activeBatch?.preview || {};
  const previewItems: any[] = Array.isArray(previewData?.items) ? previewData.items : [];
  const reportSummary = activeBatch?.report?.summary || previewData?.summary || {};
  const status = activeBatch?.status || null;
  const statusStyle = status ? STATUS_STYLES[status] : 'border-slate-200 bg-slate-50 text-slate-600';
  const canStartAutomatic =
    Boolean(activeBatch?.id) &&
    ['PREVIEW_READY', 'NOT_STARTED'].includes(status || '') &&
    activeBatch.mode !== 'MANUAL';
  const canRetry =
    Boolean(activeBatch?.id) &&
    ['FAILED', 'COMPLETED_WITH_EXCEPTIONS'].includes(status || '') &&
    activeBatchQuery.data?.status !== 'PROCESSING';
  const canCancel = Boolean(activeBatch?.id) && ['PREVIEW_READY', 'NOT_STARTED'].includes(status || '');

  const summaryCards = {
    promoted: Number(activeBatch?.report?.summary?.promotedCount ?? previewData?.summary?.promotedCount ?? activeBatch?.promotedCount ?? 0),
    graduated: Number(activeBatch?.report?.summary?.graduatedCount ?? previewData?.summary?.graduatedCount ?? activeBatch?.graduatedCount ?? 0),
    repeated: Number(activeBatch?.report?.summary?.repeatedCount ?? previewData?.summary?.repeatedCount ?? activeBatch?.repeatedCount ?? 0),
    review: Number(activeBatch?.report?.summary?.reviewCount ?? previewData?.summary?.reviewCount ?? activeBatch?.reviewCount ?? 0),
    excluded: Number(activeBatch?.report?.summary?.excludedCount ?? previewData?.summary?.excludedCount ?? activeBatch?.excludedCount ?? 0),
    total: Number(activeBatch?.report?.summary?.totalStudents ?? previewData?.summary?.totalStudents ?? activeBatch?.totalStudents ?? 0),
  };

  const progressionPreviewRows = useMemo(() => {
    const map = new Map<string, { fromClass: string; destination: string; students: number; outcome: string }>();
    for (const item of previewItems) {
      const fromClass = item.fromClassName || 'Unassigned class';
      const destination =
        item.outcome === 'PROMOTED'
          ? item.toClassName
            ? `→ ${item.toClassName}`
            : 'Next class'
          : item.outcome === 'REPEATED'
            ? `Repeat ${item.fromClassName || 'current class'}`
            : item.outcome === 'GRADUATED'
              ? 'Graduated'
              : item.outcome === 'EXCLUDED'
                ? 'Excluded'
                : 'Requires review';
      const key = `${fromClass}|${destination}|${item.outcome}`;
      const existing = map.get(key);
      if (existing) existing.students += 1;
      else map.set(key, { fromClass, destination, students: 1, outcome: item.outcome });
    }
    return Array.from(map.values()).sort(
      (a, b) => a.fromClass.localeCompare(b.fromClass) || a.destination.localeCompare(b.destination),
    );
  }, [previewItems]);

  const progress = activeBatch?.progress || null;
  const processing = status === 'PROCESSING';
  const finished = ['COMPLETED', 'COMPLETED_WITH_EXCEPTIONS', 'FAILED'].includes(status || '');
  const batchErrors: any[] = Array.isArray(activeBatch?.errors)
    ? activeBatch.errors
    : Array.isArray(activeBatch?.report?.errors)
      ? activeBatch.report.errors
      : [];
  const previewErrorItems = previewItems.filter((item: any) => ['REVIEW', 'EXCLUDED'].includes(item.outcome));

  const resetSelectedBatch = () => {
    setPreviewBatch(null);
    setActiveBatchId(null);
    setConfirmOpen(false);
    setConfirmChecked(false);
    previousStatusRef.current = { batchId: null, status: null };
  };

  const handleYearChange = (kind: 'from' | 'to', value: string) => {
    if (kind === 'from') setFromYearId(value);
    else setToYearId(value);
    resetSelectedBatch();
  };

  const updateOption = (key: keyof typeof defaultTransitionOptions, value: boolean) => {
    setOptions((previous) => ({ ...previous, [key]: value }));
    resetSelectedBatch();
  };

  const downloadReport = async (batchId?: string) => {
    const id = batchId || activeBatch?.id;
    if (!id) {
      toast.error('Generate or select a transition batch first');
      return;
    }
    setDownloadingReport(true);
    try {
      const detail = unwrapData(await academicTransitionApi.getReport(id));
      const promotions: any[] = Array.isArray(detail?.promotions) ? detail.promotions : [];
      const previewItemById = new Map<string, any>(
        (Array.isArray(detail?.preview?.items) ? detail.preview.items : []).map((item: any) => [
          item.studentId,
          item,
        ]),
      );
      const rows = promotions.length > 0
        ? promotions.map((promotion: any) => {
            const previewItem = previewItemById.get(promotion.studentId);
            return [
              promotion.studentName || previewItem?.studentName || '',
              previewItem?.admissionNumber || '',
              promotion.fromClassName || previewItem?.fromClassName || '',
              promotion.toClassName || previewItem?.toClassName || '',
              promotion.outcome || '',
              promotion.promotionType || '',
              promotion.reason || '',
              promotion.effectiveDate ? new Date(promotion.effectiveDate).toISOString().slice(0, 10) : '',
              promotion.graduationDate ? new Date(promotion.graduationDate).toISOString().slice(0, 10) : '',
            ];
          })
        : (Array.isArray(detail?.preview?.items) ? detail.preview.items : []).map((item: any) => [
            item.studentName || '',
            item.admissionNumber || '',
            item.fromClassName || '',
            item.toClassName || '',
            item.outcome || '',
            item.promotionType || '',
            item.reason || '',
            '',
            '',
          ]);

      const fromName = detail?.fromAcademicYear?.name || years.find((year: any) => year.id === detail?.fromAcademicYearId)?.name || detail?.fromAcademicYearId || '';
      const toName = detail?.toAcademicYear?.name || years.find((year: any) => year.id === detail?.toAcademicYearId)?.name || detail?.toAcademicYearId || '';
      const lines: string[][] = [
        ['Academic Year Transition Report'],
        ['From academic year', fromName],
        ['To academic year', toName],
        ['Batch ID', detail?.id || id],
        ['Mode', detail?.mode || ''],
        ['Status', detail?.status || ''],
        ['Generated at', new Date().toISOString()],
        ['Total students', detail?.report?.summary?.totalStudents ?? detail?.totalStudents ?? ''],
        ['Promoted', detail?.report?.summary?.promotedCount ?? detail?.promotedCount ?? ''],
        ['Repeated', detail?.report?.summary?.repeatedCount ?? detail?.repeatedCount ?? ''],
        ['Graduated', detail?.report?.summary?.graduatedCount ?? detail?.graduatedCount ?? ''],
        ['Requires review', detail?.report?.summary?.reviewCount ?? detail?.reviewCount ?? ''],
        ['Excluded', detail?.report?.summary?.excludedCount ?? detail?.excludedCount ?? ''],
        [],
        ['Student', 'Admission Number', 'From Class', 'To Class', 'Outcome', 'Promotion Type', 'Reason', 'Effective Date', 'Graduation Date'],
        ...rows,
      ];
      const csv = lines.map((line) => line.map(csvEscape).join(',')).join('\r\n');
      const safeFrom = String(fromName).replace(/[^A-Za-z0-9_-]+/g, '-');
      const safeTo = String(toName).replace(/[^A-Za-z0-9_-]+/g, '-');
      downloadCsvFile(csv, `academic-transition-${safeFrom}-to-${safeTo}-${id.slice(0, 8)}.csv`);
      toast.success('Transition report downloaded');
    } catch (error: any) {
      toast.error(getApiErrorMessage(error, 'Could not download transition report'));
    } finally {
      setDownloadingReport(false);
    }
  };

  const manualRequiresTarget = manualAction === 'PROMOTE' || manualAction === 'REPEAT';
  const manualPreviewSummary = manualPreviewBatch?.preview?.summary || {};
  const manualPreviewItems: any[] = Array.isArray(manualPreviewBatch?.preview?.items)
    ? manualPreviewBatch.preview.items
    : [];

  return (
    <div className="mx-auto max-w-[1500px] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Academic Year Transition</h1>
          <p className="mt-1 text-sm text-slate-500">
            Preview every promotion, graduation, and review case before authorising the move to the new academic year.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setProgressionOpen(true)}
            className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
          >
            Class progression settings
          </button>
          <button
            type="button"
            disabled={!activeBatch?.id || downloadingReport}
            onClick={() => downloadReport()}
            className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
          >
            {downloadingReport ? 'Preparing report...' : 'Download transition report'}
          </button>
        </div>
      </div>

      {yearsQuery.isError && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {getApiErrorMessage(yearsQuery.error, 'Could not load academic years')}
        </div>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        <label className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">Current academic year</span>
          <select
            value={fromYearId}
            onChange={(event) => handleYearChange('from', event.target.value)}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-lg font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="">Select current year</option>
            {years.map((year: any) => (
              <option key={year.id} value={year.id}>
                {year.name}{year.isCurrent ? ' (current)' : ''}
              </option>
            ))}
          </select>
          <span className="mt-2 block text-xs text-slate-500">
            Students are selected from active enrollments in this year, with a safe fallback to their current class.
          </span>
        </label>
        <label className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">New academic year</span>
          <select
            value={toYearId}
            onChange={(event) => handleYearChange('to', event.target.value)}
            className="mt-2 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-lg font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
          >
            <option value="">Select new year</option>
            {years.map((year: any) => (
              <option key={year.id} value={year.id}>
                {year.name}{year.isCurrent ? ' (current)' : ''}
              </option>
            ))}
          </select>
          <span className="mt-2 block text-xs text-slate-500">
            The new academic year must start after the current year. Existing target enrollments are never overwritten blindly.
          </span>
        </label>
      </section>

      <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Preview changes before processing</h2>
            <p className="text-xs text-slate-500">
              Generate a fresh preview from the database. No student records are changed until you confirm.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowOptions((previous) => !previous)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              {showOptions ? 'Hide options' : 'Preview options'}
            </button>
            <button
              type="button"
              disabled={previewMutation.isPending || years.length === 0}
              onClick={() => {
                if (fromYearId && toYearId && fromYearId === toYearId) {
                  toast.error('The current and new academic year must be different');
                  return;
                }
                previewMutation.mutate();
              }}
              className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {previewMutation.isPending ? 'Building preview...' : 'Generate preview'}
            </button>
          </div>
        </div>

        {showOptions && (
          <div className="mt-4 grid gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.graduationEnabled}
                onChange={(event) => updateOption('graduationEnabled', event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Enable graduation</span>
                <span className="text-xs text-slate-500">Final classes graduate instead of requiring manual review.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.requireResultsForGraduation}
                onChange={(event) =>
                  updateOption('requireResultsForGraduation', event.target.checked)
                }
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Require results for graduation</span>
                <span className="text-xs text-slate-500">Flag final-class students without results as requiring review.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.includeInactive}
                onChange={(event) => updateOption('includeInactive', event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Include inactive students</span>
                <span className="text-xs text-slate-500">Also preview students marked inactive.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.includeWithdrawn}
                onChange={(event) => updateOption('includeWithdrawn', event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Include withdrawn students</span>
                <span className="text-xs text-slate-500">Preview withdrawn records for explicit manual decisions.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.includeTransferred}
                onChange={(event) => updateOption('includeTransferred', event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Include transferred students</span>
                <span className="text-xs text-slate-500">Preview transferred records for explicit decisions.</span>
              </span>
            </label>
            <label className="flex items-start gap-2 rounded-lg bg-white p-2.5">
              <input
                type="checkbox"
                checked={options.includeSuspended}
                onChange={(event) => updateOption('includeSuspended', event.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-slate-300 text-indigo-600"
              />
              <span>
                <span className="block font-medium text-slate-800">Include suspended students</span>
                <span className="text-xs text-slate-500">Suspended records are still flagged for review rather than promoted.</span>
              </span>
            </label>
          </div>
        )}
      </section>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <TransitionStat label="Eligible for promotion" value={activeBatch ? summaryCards.promoted : '—'} tone="emerald" hint={`${summaryCards.total} students in preview`} />
        <TransitionStat label="Eligible for graduation" value={activeBatch ? summaryCards.graduated : '—'} tone="indigo" hint="Final-class students" />
        <TransitionStat label="Require review" value={activeBatch ? summaryCards.review : '—'} tone="amber" hint="Never promoted automatically" />
        <TransitionStat label="Repeating students" value={activeBatch ? summaryCards.repeated : '—'} tone="sky" hint={activeBatch ? `${summaryCards.excluded} excluded` : 'Flagged repeats'} />
      </section>

      {activeBatch && (
        <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-slate-900">
                  {activeBatch.mode === 'MANUAL' ? 'Manual promotion batch' : 'Automatic promotion preview'}
                </h2>
                <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusStyle}`}>
                  {STATUS_LABELS[status || ''] || status || 'Unknown'}
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                {activeBatch.fromAcademicYear?.name || years.find((year: any) => year.id === activeBatch.fromAcademicYearId)?.name || 'Previous year'}
                {' → '}
                {activeBatch.toAcademicYear?.name || years.find((year: any) => year.id === activeBatch.toAcademicYearId)?.name || 'New year'}
                {activeBatch.createdAt ? ` · created ${formatDateTime(activeBatch.createdAt)}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {canStartAutomatic && (
                <button
                  type="button"
                  onClick={() => {
                    setConfirmChecked(false);
                    setConfirmOpen(true);
                  }}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700"
                >
                  Automatic promotion
                </button>
              )}
              {canRetry && (
                <button
                  type="button"
                  disabled={retryMutation.isPending}
                  onClick={() => {
                    if (confirm(`Retry transition batch for ${summaryCards.total} students?`)) {
                      retryMutation.mutate(activeBatch.id);
                    }
                  }}
                  className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white hover:bg-amber-700 disabled:opacity-50"
                >
                  {retryMutation.isPending ? 'Retrying...' : 'Retry transition'}
                </button>
              )}
              {canCancel && (
                <button
                  type="button"
                  disabled={cancelMutation.isPending}
                  onClick={() => {
                    if (confirm('Cancel this transition preview? No student records will be changed.')) {
                      cancelMutation.mutate(activeBatch.id);
                    }
                  }}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel preview
                </button>
              )}
              <button
                type="button"
                disabled={downloadingReport}
                onClick={() => downloadReport(activeBatch.id)}
                className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
              >
                {downloadingReport ? 'Preparing report...' : 'Download transition report'}
              </button>
              <button
                type="button"
                onClick={() => setReportBatchId(activeBatch.id)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                View report
              </button>
            </div>
          </div>

          {processing && (
            <div className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-indigo-900">
                <span className="font-semibold">Processing approved students...</span>
                <span>
                  {progress ? `${progress.processed ?? 0} of ${progress.eligible ?? activeBatch.eligibleCount ?? 0} processed` : 'Processing in background'}
                </span>
              </div>
              <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-indigo-100">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all duration-500"
                  style={{ width: `${progress?.percent ?? 0}%` }}
                />
              </div>
              <p className="mt-2 text-xs text-indigo-700">
                This page refreshes automatically. Processing is recorded per student and safe to resume if interrupted.
              </p>
            </div>
          )}

          {finished && (
            <div
              className={`mt-4 rounded-lg border p-3 text-sm ${
                status === 'FAILED'
                  ? 'border-rose-200 bg-rose-50 text-rose-800'
                  : status === 'COMPLETED_WITH_EXCEPTIONS'
                    ? 'border-amber-200 bg-amber-50 text-amber-900'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
              }`}
            >
              <div className="font-semibold">
                {status === 'COMPLETED'
                  ? 'Transition completed'
                  : status === 'COMPLETED_WITH_EXCEPTIONS'
                    ? 'Transition completed with exceptions'
                    : 'Transition failed'}
              </div>
              <p className="mt-1 text-xs">
                Processed {summaryCards.promoted + summaryCards.repeated + summaryCards.graduated} of {summaryCards.total} students
                {summaryCards.review > 0 ? ` · ${summaryCards.review} require review` : ''}
                {summaryCards.excluded > 0 ? ` · ${summaryCards.excluded} excluded` : ''}
                {batchErrors.length > 0 ? ` · ${batchErrors.length} processing error(s)` : ''}.
              </p>
              {activeBatch.lastError && <p className="mt-1 text-xs font-medium">{activeBatch.lastError}</p>}
            </div>
          )}

          {batchErrors.length > 0 && (
            <div className="mt-3 rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
              <div className="font-semibold">Processing errors</div>
              <ul className="mt-1 list-inside list-disc space-y-0.5">
                {batchErrors.slice(0, 10).map((error: any, index: number) => (
                  <li key={`${error.studentId || 'error'}-${index}`}>
                    {error.studentName ? `${error.studentName}: ` : ''}{error.error || error.message || String(error)}
                  </li>
                ))}
              </ul>
              {batchErrors.length > 10 && <div className="mt-1">Showing first 10 of {batchErrors.length} errors.</div>}
            </div>
          )}

          <div className="mt-5">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900">Promotion preview</h3>
              <span className="text-xs text-slate-500">
                {previewItems.length > 0
                  ? `${previewItems.length} student record${previewItems.length === 1 ? '' : 's'} reviewed in preview`
                  : 'No student preview rows available'}
              </span>
            </div>
            {progressionPreviewRows.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-5 text-center text-sm text-slate-500">
                No students were found in the previous academic year for this preview. Check enrollments and current class assignments.
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Current class</th>
                      <th className="px-3 py-2.5 font-semibold">Destination</th>
                      <th className="px-3 py-2.5 text-center font-semibold">Students</th>
                    </tr>
                  </thead>
                  <tbody>
                    {progressionPreviewRows.map((row) => (
                      <tr key={`${row.fromClass}-${row.destination}-${row.outcome}`} className="border-t border-slate-100">
                        <td className="px-3 py-2.5 font-medium text-slate-800">{row.fromClass}</td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-xs font-semibold ${
                              row.outcome === 'GRADUATED'
                                ? 'bg-indigo-50 text-indigo-700'
                                : row.outcome === 'PROMOTED'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : row.outcome === 'REPEATED'
                                    ? 'bg-sky-50 text-sky-700'
                                    : row.outcome === 'EXCLUDED'
                                      ? 'bg-slate-100 text-slate-600'
                                      : 'bg-amber-50 text-amber-800'
                            }`}
                          >
                            {row.destination}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-center font-semibold text-slate-800">{row.students}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {previewItems.length > 0 && (
            <div className="mt-4">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => setShowPreviewItems((previous) => !previous)}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  {showPreviewItems ? 'Hide student preview list' : `Show student preview list (${previewItems.length})`}
                </button>
                <button
                  type="button"
                  onClick={openManualModal}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                >
                  Manual bulk promotion
                </button>
                {previewErrorItems.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setReportBatchId(activeBatch.id)}
                    className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 hover:bg-amber-100"
                  >
                    Review {previewErrorItems.length} flagged case{previewErrorItems.length === 1 ? '' : 's'}
                  </button>
                )}
              </div>
              {showPreviewItems && (
                <div className="mt-3 max-h-80 overflow-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[780px] text-left text-xs">
                    <thead className="sticky top-0 bg-slate-50 text-slate-600">
                      <tr>
                        <th className="px-3 py-2 font-semibold">Student</th>
                        <th className="px-3 py-2 font-semibold">From</th>
                        <th className="px-3 py-2 font-semibold">To</th>
                        <th className="px-3 py-2 font-semibold">Outcome</th>
                        <th className="px-3 py-2 font-semibold">Reason</th>
                      </tr>
                    </thead>
                    <tbody>
                      {previewItems.map((item: any, index: number) => (
                        <tr key={`${item.studentId}-${index}`} className="border-t border-slate-100">
                          <td className="px-3 py-2">
                            <div className="font-semibold text-slate-800">{item.studentName}</div>
                            <div className="text-slate-500">{item.admissionNumber}</div>
                          </td>
                          <td className="px-3 py-2 text-slate-600">{item.fromClassName || '—'}</td>
                          <td className="px-3 py-2 text-slate-600">{item.toClassName || '—'}</td>
                          <td className="px-3 py-2">
                            <span
                              className={`rounded-full px-2 py-0.5 font-semibold ${
                                item.outcome === 'PROMOTED'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : item.outcome === 'GRADUATED'
                                    ? 'bg-indigo-50 text-indigo-700'
                                    : item.outcome === 'REPEATED'
                                      ? 'bg-sky-50 text-sky-700'
                                      : item.outcome === 'EXCLUDED'
                                        ? 'bg-slate-100 text-slate-600'
                                        : 'bg-amber-50 text-amber-800'
                              }`}
                            >
                              {OUTCOME_LABELS[item.outcome] || item.outcome}
                            </span>
                            {item.alreadyProcessed && (
                              <span className="ml-1 rounded-full bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600">
                                Already processed
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{item.reason || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {!activeBatch && (
        <section className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-slate-800">No transition preview selected</h2>
          <p className="mx-auto mt-1 max-w-2xl text-sm text-slate-500">
            Choose the current and new academic years above, then generate a preview. Nothing is promoted until you explicitly confirm processing.
          </p>
          <button
            type="button"
            onClick={openManualModal}
            className="mt-4 rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            Manual bulk promotion
          </button>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
          <div>
            <h2 className="text-base font-semibold text-slate-900">Recent transition runs</h2>
            <p className="text-xs text-slate-500">Completed, failed, and preview batches are retained for audit and retry.</p>
          </div>
          <button
            type="button"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['academic-transition-batches'] })}
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            Refresh history
          </button>
        </div>
        {batchesQuery.isLoading ? (
          <div className="p-6 text-center text-sm text-slate-500">Loading transition history...</div>
        ) : batchesQuery.isError ? (
          <div className="p-4 text-sm text-rose-700">{getApiErrorMessage(batchesQuery.error, 'Could not load transition history')}</div>
        ) : batches.length === 0 ? (
          <div className="p-6 text-center text-sm text-slate-500">No transition batches have been created yet.</div>
        ) : (
          <div className="max-h-80 overflow-auto">
            <table className="w-full min-w-[900px] text-left text-xs">
              <thead className="sticky top-0 bg-slate-50 text-slate-600">
                <tr>
                  <th className="px-3 py-2.5 font-semibold">Created</th>
                  <th className="px-3 py-2.5 font-semibold">Academic years</th>
                  <th className="px-3 py-2.5 font-semibold">Mode</th>
                  <th className="px-3 py-2.5 font-semibold">Status</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Processed</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Review</th>
                  <th className="px-3 py-2.5 text-center font-semibold">Failed</th>
                  <th className="px-3 py-2.5 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((batch: any) => (
                  <tr key={batch.id} className="border-t border-slate-100 hover:bg-slate-50/70">
                    <td className="px-3 py-2.5 text-slate-600">{formatDateTime(batch.createdAt)}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">
                      {batch.fromAcademicYear?.name || batch.fromAcademicYearId}
                      {' → '}
                      {batch.toAcademicYear?.name || batch.toAcademicYearId}
                    </td>
                    <td className="px-3 py-2.5 text-slate-600">{batch.mode === 'MANUAL' ? 'Manual' : 'Automatic'}</td>
                    <td className="px-3 py-2.5">
                      <span className={`rounded-full border px-2 py-0.5 font-semibold ${STATUS_STYLES[batch.status] || STATUS_STYLES.NOT_STARTED}`}>
                        {STATUS_LABELS[batch.status] || batch.status}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-center text-slate-700">
                      {batch.processedCount ?? 0}{batch.eligibleCount != null ? ` / ${batch.eligibleCount}` : ''}
                    </td>
                    <td className="px-3 py-2.5 text-center text-amber-700">{batch.reviewCount ?? 0}</td>
                    <td className="px-3 py-2.5 text-center text-rose-700">{batch.failedCount ?? 0}</td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap justify-end gap-1.5">
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewBatch(batch);
                            setActiveBatchId(batch.id);
                            queryClient.setQueryData(['academic-transition-batch', batch.id], batch);
                            setShowPreviewItems(false);
                          }}
                          className="rounded-md border border-slate-200 px-2 py-1 font-semibold text-slate-600 hover:bg-slate-100"
                        >
                          View
                        </button>
                        <button
                          type="button"
                          onClick={() => setReportBatchId(batch.id)}
                          className="rounded-md border border-indigo-200 px-2 py-1 font-semibold text-indigo-700 hover:bg-indigo-50"
                        >
                          Report
                        </button>
                        {['FAILED', 'COMPLETED_WITH_EXCEPTIONS'].includes(batch.status) && (
                          <button
                            type="button"
                            disabled={retryMutation.isPending}
                            onClick={() => {
                              if (confirm('Retry this transition batch?')) retryMutation.mutate(batch.id);
                            }}
                            className="rounded-md border border-amber-200 px-2 py-1 font-semibold text-amber-800 hover:bg-amber-50 disabled:opacity-50"
                          >
                            Retry
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {confirmOpen && activeBatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white shadow-2xl">
            <div className="border-b border-slate-200 px-5 py-4">
              <h2 className="text-lg font-bold text-slate-900">Confirm automatic promotion</h2>
              <p className="mt-1 text-xs text-slate-500">
                This will update student classes, create enrollments for the new academic year, and record promotion history.
              </p>
            </div>
            <div className="space-y-4 px-5 py-4">
              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm text-slate-700">
                <div className="flex flex-wrap justify-between gap-2">
                  <span>Current year: <strong>{activeBatch.fromAcademicYear?.name || activeBatch.fromAcademicYearId}</strong></span>
                  <span>New year: <strong>{activeBatch.toAcademicYear?.name || activeBatch.toAcademicYearId}</strong></span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <ConfirmStat label="Promoted" value={summaryCards.promoted} />
                  <ConfirmStat label="Repeated" value={summaryCards.repeated} />
                  <ConfirmStat label="Graduated" value={summaryCards.graduated} />
                  <ConfirmStat label="Require review" value={summaryCards.review} />
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  {summaryCards.total} students are in this preview. Students requiring review or already processed will not be promoted automatically.
                </p>
              </div>
              {summaryCards.review > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  {summaryCards.review} student{summaryCards.review === 1 ? '' : 's'} require review. You can process the eligible students now and handle the review cases manually later.
                </div>
              )}
              <label className="flex items-start gap-2 rounded-lg border border-slate-200 p-3 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={confirmChecked}
                  onChange={(event) => setConfirmChecked(event.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600"
                />
                <span>
                  I have reviewed the promotion preview and authorise processing the eligible students shown above.
                </span>
              </label>
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                disabled={executeMutation.isPending}
                onClick={() => {
                  setConfirmOpen(false);
                  setConfirmChecked(false);
                }}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!confirmChecked || executeMutation.isPending}
                onClick={() => {
                  if (!activeBatch?.id) return;
                  executeMutation.mutate(activeBatch.id);
                }}
                className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {executeMutation.isPending ? 'Starting...' : 'Confirm and process transition'}
              </button>
            </div>
          </div>
        </div>
      )}

      {manualOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Manual bulk promotion</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Handle exceptions, late corrections, and individual cases. A preview is always required before execution.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setManualOpen(false)}
                className="rounded-lg px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <label>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Source class</span>
                  <select
                    value={manualClassId}
                    onChange={(event) => {
                      setManualClassId(event.target.value);
                      setManualSelectedIds([]);
                      setManualTargetClassId('');
                      clearManualPreview();
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="">Select source class</option>
                    {classes.map((cls: any) => (
                      <option key={cls.id} value={cls.id}>{cls.name}</option>
                    ))}
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Action</span>
                  <select
                    value={manualAction}
                    onChange={(event) => {
                      const next = event.target.value as 'PROMOTE' | 'REPEAT' | 'GRADUATE' | 'EXCLUDE';
                      setManualAction(next);
                      if (next !== 'PROMOTE' && next !== 'REPEAT') setManualTargetClassId('');
                      clearManualPreview();
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
                  >
                    <option value="PROMOTE">Promote to class</option>
                    <option value="REPEAT">Repeat current class</option>
                    <option value="GRADUATE">Graduate</option>
                    <option value="EXCLUDE">Exclude from transition</option>
                  </select>
                </label>
                <label>
                  <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">
                    {manualAction === 'REPEAT' ? 'Repeat class (defaults to source class)' : 'Destination class'}
                    {manualRequiresTarget && manualAction === 'PROMOTE' ? ' *' : ''}
                  </span>
                  <select
                    value={manualTargetClassId}
                    disabled={!manualRequiresTarget}
                    onChange={(event) => {
                      setManualTargetClassId(event.target.value);
                      clearManualPreview();
                    }}
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm disabled:bg-slate-100"
                  >
                    <option value="">
                      {manualAction === 'REPEAT' ? 'Use source class' : 'Select class'}
                    </option>
                    {classes.map((cls: any) => (
                      <option key={cls.id} value={cls.id}>{cls.name}</option>
                    ))}
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={manualSearch}
                  onChange={(event) => setManualSearch(event.target.value)}
                  placeholder="Search students in source class..."
                  className="min-w-[240px] flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  disabled={filteredManualStudents.length === 0}
                  onClick={() => {
                    const filteredIds = filteredManualStudents.map((student: any) => student.id);
                    const allSelected = filteredIds.length > 0 && filteredIds.every((id: string) => manualSelectedIds.includes(id));
                    setManualSelectedIds((previous) =>
                      allSelected
                        ? previous.filter((id) => !filteredIds.includes(id))
                        : Array.from(new Set([...previous, ...filteredIds])),
                    );
                    clearManualPreview();
                  }}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {filteredManualStudents.length > 0 &&
                  filteredManualStudents.every((student: any) => manualSelectedIds.includes(student.id))
                    ? 'Clear visible'
                    : 'Select visible'}
                </button>
                <span className="text-xs text-slate-500">
                  {manualSelectedIds.length} selected · {manualStudents.length} in class
                </span>
              </div>

              <div className="max-h-52 overflow-auto rounded-lg border border-slate-200">
                {manualStudentsQuery.isLoading ? (
                  <div className="p-4 text-center text-sm text-slate-500">Loading class students...</div>
                ) : filteredManualStudents.length === 0 ? (
                  <div className="p-4 text-center text-sm text-slate-500">No students found for this class.</div>
                ) : (
                  <div className="grid gap-1.5 p-2 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredManualStudents.map((student: any) => (
                      <label
                        key={student.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border px-3 py-2 text-sm ${
                          manualSelectedIds.includes(student.id)
                            ? 'border-indigo-300 bg-indigo-50'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={manualSelectedIds.includes(student.id)}
                          onChange={(event) => {
                            setManualSelectedIds((previous) =>
                              event.target.checked
                                ? Array.from(new Set([...previous, student.id]))
                                : previous.filter((id) => id !== student.id),
                            );
                            clearManualPreview();
                          }}
                          className="mt-1 h-4 w-4 rounded border-slate-300 text-indigo-600"
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-medium text-slate-800">{studentName(student)}</span>
                          <span className="block text-xs text-slate-500">{student.admissionNumber}</span>
                        </span>
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <label>
                <span className="mb-1 block text-xs font-semibold uppercase tracking-wide text-slate-500">Reason / audit note</span>
                <input
                  value={manualReason}
                  onChange={(event) => {
                    setManualReason(event.target.value);
                    clearManualPreview();
                  }}
                  placeholder="e.g. Transfer correction approved by director"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </label>

              {manualPreviewBatch && (
                <div className="rounded-lg border border-indigo-200 bg-indigo-50 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-sm font-semibold text-indigo-900">Manual preview ready — review before executing</h3>
                    <span className="text-xs font-semibold text-indigo-700">
                      {manualPreviewSummary.eligibleCount ?? manualPreviewItems.filter((item: any) => item.eligible).length} eligible
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <ConfirmStat label="Promote" value={manualPreviewSummary.promotedCount ?? 0} />
                    <ConfirmStat label="Repeat" value={manualPreviewSummary.repeatedCount ?? 0} />
                    <ConfirmStat label="Graduate" value={manualPreviewSummary.graduatedCount ?? 0} />
                    <ConfirmStat label="Exclude" value={manualPreviewSummary.excludedCount ?? 0} />
                  </div>
                  {manualPreviewItems.length > 0 && (
                    <div className="mt-3 max-h-48 overflow-auto rounded-lg border border-indigo-100 bg-white">
                      <table className="w-full text-left text-xs">
                        <thead className="sticky top-0 bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Student</th>
                            <th className="px-3 py-2 font-semibold">From</th>
                            <th className="px-3 py-2 font-semibold">To</th>
                            <th className="px-3 py-2 font-semibold">Outcome</th>
                          </tr>
                        </thead>
                        <tbody>
                          {manualPreviewItems.map((item: any, index: number) => (
                            <tr key={`${item.studentId}-${index}`} className="border-t border-slate-100">
                              <td className="px-3 py-2 font-medium text-slate-800">{item.studentName}</td>
                              <td className="px-3 py-2 text-slate-600">{item.fromClassName || '—'}</td>
                              <td className="px-3 py-2 text-slate-600">{item.toClassName || '—'}</td>
                              <td className="px-3 py-2 text-slate-700">{OUTCOME_LABELS[item.outcome] || item.outcome}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                disabled={manualExecuteMutation.isPending}
                onClick={() => setManualOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
              >
                Close
              </button>
              <button
                type="button"
                disabled={manualPreviewMutation.isPending || manualSelectedIds.length === 0}
                onClick={() => manualPreviewMutation.mutate()}
                className="rounded-lg border border-indigo-300 bg-white px-4 py-2 text-sm font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
              >
                {manualPreviewMutation.isPending ? 'Building preview...' : 'Preview manual promotion'}
              </button>
              <button
                type="button"
                disabled={!manualPreviewBatch || manualExecuteMutation.isPending}
                onClick={() => manualExecuteMutation.mutate()}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {manualExecuteMutation.isPending ? 'Processing...' : 'Execute manual promotion'}
              </button>
            </div>
          </div>
        </div>
      )}

      {progressionOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Class progression settings</h2>
                <p className="mt-1 text-xs text-slate-500">
                  Control how each class advances. Without an explicit next class, progression uses order within the same progression group or level type.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProgressionOpen(false)}
                className="rounded-lg px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close"
              >
                ×
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {progressionQuery.isLoading ? (
                <div className="py-8 text-center text-sm text-slate-500">Loading class progression...</div>
              ) : progressionQuery.isError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {getApiErrorMessage(progressionQuery.error, 'Could not load class progression settings')}
                </div>
              ) : progressionRows.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">
                  No classes exist for this school yet.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-slate-200">
                  <table className="w-full min-w-[850px] text-left text-sm">
                    <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Class</th>
                        <th className="px-3 py-2.5 font-semibold">Progression group (optional)</th>
                        <th className="px-3 py-2.5 font-semibold">Next class</th>
                        <th className="px-3 py-2.5 text-center font-semibold">Final class (graduate)</th>
                        <th className="px-3 py-2.5 font-semibold">Current resolved destination</th>
                      </tr>
                    </thead>
                    <tbody>
                      {progressionRows.map((row) => (
                        <tr key={row.classId} className="border-t border-slate-100">
                          <td className="px-3 py-2.5 font-semibold text-slate-800">{row.className}</td>
                          <td className="px-3 py-2.5">
                            <input
                              value={row.progressionGroup}
                              onChange={(event) =>
                                updateProgressionRow(row.classId, { progressionGroup: event.target.value })
                              }
                              placeholder="e.g. Primary or O-Level"
                              className="w-full rounded-lg border border-slate-300 px-2.5 py-1.5 text-sm"
                            />
                          </td>
                          <td className="px-3 py-2.5">
                            <select
                              value={row.nextClassId || ''}
                              disabled={row.isFinalClass}
                              onChange={(event) =>
                                updateProgressionRow(row.classId, {
                                  nextClassId: event.target.value || null,
                                  ...(event.target.value ? { isFinalClass: false } : {}),
                                })
                              }
                              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm disabled:bg-slate-100"
                            >
                              <option value="">Automatic by order</option>
                              {classes
                                .filter((cls: any) => cls.id !== row.classId)
                                .map((cls: any) => (
                                  <option key={cls.id} value={cls.id}>{cls.name}</option>
                                ))}
                            </select>
                          </td>
                          <td className="px-3 py-2.5 text-center">
                            <input
                              type="checkbox"
                              checked={row.isFinalClass}
                              onChange={(event) =>
                                updateProgressionRow(row.classId, {
                                  isFinalClass: event.target.checked,
                                  ...(event.target.checked ? { nextClassId: null } : {}),
                                })
                              }
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-xs text-slate-600">
                            {row.currentDestination === 'GRADUATION'
                              ? 'Graduates'
                              : row.currentDestination === 'CLASS'
                                ? `Promotes to ${row.currentNextClassName || 'next class'}`
                                : row.currentReason || 'Requires review'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
              {Array.isArray(progressionQuery.data?.notes) && progressionQuery.data.notes.length > 0 && (
                <ul className="mt-4 list-inside list-disc space-y-1 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
                  {progressionQuery.data.notes.map((note: string, index: number) => (
                    <li key={index}>{note}</li>
                  ))}
                </ul>
              )}
            </div>
            <div className="flex flex-wrap justify-end gap-2 border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setProgressionOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={progressionRows.length === 0 || saveProgressionMutation.isPending}
                onClick={() => saveProgressionMutation.mutate()}
                className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
              >
                {saveProgressionMutation.isPending ? 'Saving...' : 'Save progression settings'}
              </button>
            </div>
          </div>
        </div>
      )}

      {reportBatchId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-xl bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Transition report</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {reportData?.fromAcademicYear?.name || reportData?.fromAcademicYearId || 'From year'}
                  {' → '}
                  {reportData?.toAcademicYear?.name || reportData?.toAcademicYearId || 'To year'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={downloadingReport}
                  onClick={() => downloadReport(reportBatchId)}
                  className="rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                >
                  {downloadingReport ? 'Preparing...' : 'Download CSV'}
                </button>
                <button
                  type="button"
                  onClick={() => setReportBatchId(null)}
                  className="rounded-lg px-2 py-1 text-2xl leading-none text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                  aria-label="Close"
                >
                  ×
                </button>
              </div>
            </div>
            <div className="flex-1 overflow-y-auto px-5 py-4">
              {reportQuery.isLoading ? (
                <div className="py-8 text-center text-sm text-slate-500">Loading transition report...</div>
              ) : reportQuery.isError ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-700">
                  {getApiErrorMessage(reportQuery.error, 'Could not load transition report')}
                </div>
              ) : reportData ? (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full border px-2.5 py-0.5 text-xs font-semibold ${STATUS_STYLES[reportData.status] || STATUS_STYLES.NOT_STARTED}`}>
                      {STATUS_LABELS[reportData.status] || reportData.status}
                    </span>
                    <span className="text-xs text-slate-500">Mode: {reportData.mode === 'MANUAL' ? 'Manual' : 'Automatic'}</span>
                    <span className="text-xs text-slate-500">Batch: {reportData.id}</span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-4 lg:grid-cols-7">
                    <MiniReportStat label="Total" value={reportData.report?.summary?.totalStudents ?? reportData.totalStudents ?? 0} />
                    <MiniReportStat label="Promoted" value={reportData.report?.summary?.promotedCount ?? reportData.promotedCount ?? 0} />
                    <MiniReportStat label="Repeated" value={reportData.report?.summary?.repeatedCount ?? reportData.repeatedCount ?? 0} />
                    <MiniReportStat label="Graduated" value={reportData.report?.summary?.graduatedCount ?? reportData.graduatedCount ?? 0} />
                    <MiniReportStat label="Review" value={reportData.report?.summary?.reviewCount ?? reportData.reviewCount ?? 0} />
                    <MiniReportStat label="Excluded" value={reportData.report?.summary?.excludedCount ?? reportData.excludedCount ?? 0} />
                    <MiniReportStat label="Errors" value={reportData.report?.summary?.failedCount ?? reportData.failedCount ?? 0} />
                  </div>

                  {Array.isArray(reportData.errors) && reportData.errors.length > 0 && (
                    <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800">
                      <div className="font-semibold">Errors</div>
                      <ul className="mt-1 list-inside list-disc space-y-0.5">
                        {reportData.errors.map((error: any, index: number) => (
                          <li key={index}>
                            {error.studentName ? `${error.studentName}: ` : ''}{error.error || error.message || String(error)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}

                  {Array.isArray(reportData.promotions) && reportData.promotions.length > 0 ? (
                    <div className="overflow-x-auto rounded-lg border border-slate-200">
                      <table className="w-full min-w-[800px] text-left text-xs">
                        <thead className="bg-slate-50 text-slate-600">
                          <tr>
                            <th className="px-3 py-2 font-semibold">Student</th>
                            <th className="px-3 py-2 font-semibold">From class</th>
                            <th className="px-3 py-2 font-semibold">To class</th>
                            <th className="px-3 py-2 font-semibold">Outcome</th>
                            <th className="px-3 py-2 font-semibold">Type</th>
                            <th className="px-3 py-2 font-semibold">Reason</th>
                          </tr>
                        </thead>
                        <tbody>
                          {reportData.promotions.map((promotion: any) => (
                            <tr key={promotion.id} className="border-t border-slate-100">
                              <td className="px-3 py-2 font-semibold text-slate-800">{promotion.studentName || promotion.studentId}</td>
                              <td className="px-3 py-2 text-slate-600">{promotion.fromClassName || '—'}</td>
                              <td className="px-3 py-2 text-slate-600">{promotion.toClassName || '—'}</td>
                              <td className="px-3 py-2">{OUTCOME_LABELS[promotion.outcome] || promotion.outcome}</td>
                              <td className="px-3 py-2 text-slate-600">{promotion.promotionType}</td>
                              <td className="px-3 py-2 text-slate-600">{promotion.reason || '—'}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
                      <div className="text-sm font-semibold text-slate-800">Preview / flagged items</div>
                      <p className="mt-1 text-xs text-slate-500">
                        No processed promotion rows are available yet. The report includes the preview list for review before processing.
                      </p>
                      {Array.isArray(reportData.preview?.items) && reportData.preview.items.length > 0 && (
                        <div className="mt-3 max-h-72 overflow-auto rounded-lg border border-slate-200 bg-white">
                          <table className="w-full min-w-[720px] text-left text-xs">
                            <thead className="sticky top-0 bg-slate-50 text-slate-600">
                              <tr>
                                <th className="px-3 py-2 font-semibold">Student</th>
                                <th className="px-3 py-2 font-semibold">From</th>
                                <th className="px-3 py-2 font-semibold">To</th>
                                <th className="px-3 py-2 font-semibold">Outcome</th>
                                <th className="px-3 py-2 font-semibold">Reason</th>
                              </tr>
                            </thead>
                            <tbody>
                              {reportData.preview.items.map((item: any, index: number) => (
                                <tr key={`${item.studentId}-${index}`} className="border-t border-slate-100">
                                  <td className="px-3 py-2 font-medium text-slate-800">{item.studentName}</td>
                                  <td className="px-3 py-2 text-slate-600">{item.fromClassName || '—'}</td>
                                  <td className="px-3 py-2 text-slate-600">{item.toClassName || '—'}</td>
                                  <td className="px-3 py-2">{OUTCOME_LABELS[item.outcome] || item.outcome}</td>
                                  <td className="px-3 py-2 text-slate-600">{item.reason || '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ) : null}
            </div>
            <div className="flex justify-end border-t border-slate-200 px-5 py-3">
              <button
                type="button"
                onClick={() => setReportBatchId(null)}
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

function TransitionStat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: number | string;
  tone: 'emerald' | 'indigo' | 'amber' | 'sky';
  hint?: string;
}) {
  const tones: Record<string, string> = {
    emerald: 'border-emerald-100 bg-emerald-50 text-emerald-800',
    indigo: 'border-indigo-100 bg-indigo-50 text-indigo-800',
    amber: 'border-amber-100 bg-amber-50 text-amber-800',
    sky: 'border-sky-100 bg-sky-50 text-sky-800',
  };
  return (
    <div className={`rounded-xl border p-4 shadow-sm ${tones[tone]}`}>
      <div className="text-xs font-semibold uppercase tracking-wide opacity-75">{label}</div>
      <div className="mt-1 text-3xl font-bold">{value}</div>
      {hint && <div className="mt-1 text-xs opacity-75">{hint}</div>}
    </div>
  );
}

function ConfirmStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-slate-800">{value}</div>
    </div>
  );
}

function MiniReportStat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-0.5 text-lg font-bold text-slate-800">{value}</div>
    </div>
  );
}
