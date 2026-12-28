'use client';

import { Suspense, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api, classApi, termApi, gradingSystemApi, teacherApi, assessmentEngineApi, bulkSaveResults, bulkSaveAssessmentScores, accessApi, teacherAnalyticsApi } from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { examTypeLabel } from '@/lib/exam-types';
import { useExamTypes } from '@/lib/use-exam-types';
import { socket } from '@/lib/socket';
import { openTeacherMarkSchedulesReport } from '@/lib/report-utils';
import { TermOptions } from '@/components/term-options';

const PASS_THRESHOLD = 50;

function normalizeExamType(value?: string | null) {
  return String(value || '').trim().toUpperCase().replace(/[ -]+/g, '_');
}

function getGradeColor(score: number | null) {
  if (score == null) return { bg: '#fef3c7', text: '#d97706' };
  if (score === -1) return { bg: '#fef3c7', text: '#92400e' };
  if (score >= 75) return { bg: '#d1fae5', text: '#059669' };
  if (score >= 50) return { bg: '#dbeafe', text: '#2563eb' };
  return { bg: '#fee2e2', text: '#dc2626' };
}

function computeGradeFromScales(score: number, scales: any[]): string | null {
  if (!scales || scales.length === 0) return null;
  const match = scales.find((s: any) => score >= s.minScore && score < s.maxScore + 1);
  return match?.grade || null;
}

function getGrade(result: any, score: number | null, gradeScales?: any[]) {
  if (result?.grade) return result.grade;
  if (score == null) return '-';
  if (gradeScales && gradeScales.length > 0) {
    const computed = computeGradeFromScales(score, gradeScales);
    if (computed) return computed;
  }
  return '-';
}

function isSubjectAvailableForStudent(student: any, cs: any) {
  const isCompulsory =
    cs?.subject?.isCompulsory === true ||
    cs?.isCompulsory === true;
  const isRestricted = !isCompulsory && (
    cs?.subject?.isSpecial === true ||
    cs?.isSpecial === true ||
    cs?.subject?.isCompulsory === false ||
    cs?.isCompulsory === false
  );
  if (!isRestricted) return true;
  const subjectId = cs?.subject?.id || cs?.subjectId;
  const assigned = Array.isArray(student?.assignedSubjectIds)
    ? student.assignedSubjectIds
    : (Array.isArray(student?.specialSubjectIds) ? student.specialSubjectIds : null);
  if (student?.hasClassExplicitSubjectAssignments === false) return true;
  if (student?.hasClassExplicitSubjectAssignments === true) {
    return Array.isArray(assigned) && assigned.includes(subjectId);
  }
  if (student?.hasExplicitSubjectAssignment === false) return true;
  if (assigned && assigned.length > 0) return assigned.includes(subjectId);
  if (student?.hasExplicitSubjectAssignment === true) return false;
  return true;
}

function computeComponentTotal(cell: any, configs: any[]): number | null {
  if (!cell || !configs?.length) return null;
  let totalWeighted = 0;
  let totalWeight = 0;
  for (const c of configs) {
    const entry = cell[c.assessmentDefId];
    if (entry?.rawScore != null) {
      const pct = (entry.rawScore / (c.maxScore || 100)) * 100;
      totalWeighted += pct * (c.weightPercentage / 100);
      totalWeight += c.weightPercentage;
    }
  }
  if (totalWeight === 0) return null;
  return (totalWeighted / totalWeight) * 100;
}

function componentCellStatus(cell: any, configs: any[]): 'complete' | 'partial' | 'pending' {
  if (!configs?.length) return 'pending';
  const filled = configs.filter((c: any) => {
    const entry = cell?.[c.assessmentDefId];
    return entry && (entry.rawScore != null || entry.isAbsent);
  }).length;
  if (filled === 0) return 'pending';
  if (filled === configs.length) return 'complete';
  return 'partial';
}

const WORKFLOW_STEPS = [
  {
    step: 1,
    icon: 'fa-edit',
    title: 'Enter Results',
    who: 'Teacher / Class Teacher',
    where: 'This page',
    href: '',
    what: 'Select a Class, Term and Exam Type (Mid-Term, End of Term, Mock...) — the result sheet is created for you automatically. Then type each learner\u2019s score. Use X or A to mark a learner absent. Click Save.',
  },
  {
    step: 2,
    icon: 'fa-paper-plane',
    title: 'Auto-Submit for Review',
    who: 'Automatic on Save',
    where: 'Happens automatically',
    href: '/dashboard/results-management',
    what: 'When you click Save All, results are automatically submitted for review. The sheet moves from DRAFT to SUBMITTED instantly — no extra step needed.',
  },
  {
    step: 3,
    icon: 'fa-check-circle',
    title: 'Verify',
    who: 'HOD / Director',
    where: 'Moderation',
    href: '/dashboard/results-management/moderation',
    what: 'Your HOD or Director opens Moderation, reviews the submitted sheet and clicks Verify. The sheet moves to VERIFIED.',
  },
  {
    step: 4,
    icon: 'fa-globe',
    title: 'Publish',
    who: 'Director / Head Teacher',
    where: 'Publish Results',
    href: '/dashboard/results-management/publish',
    what: 'The Director opens Publish Results and clicks Publish to All (or Publish to Parents). Results become visible to students and parents. Sheet moves to PUBLISHED.',
  },
  {
    step: 5,
    icon: 'fa-lock',
    title: 'Lock (optional)',
    who: 'Director / Head Teacher',
    where: 'Result Sheets',
    href: '/dashboard/results-management',
    what: 'Once results are final, the Director can Lock the sheet to stop further edits. Sheet moves to LOCKED.',
  },
];

function ResultEntryContent() {
  const { user, isClassTeacher, isTeacher } = useAuth();
  const queryClient = useQueryClient();
  const { examTypes } = useExamTypes();
  const searchParams = useSearchParams();
  const requestedSheetId = searchParams.get('sheetId');

  const [selectedClass, setSelectedClass] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  // Which exam the marks belong to (Mid-Term, End of Term, Mock...). Selecting
  // this is what pins entry to the right result sheet — the sheet itself is
  // found-or-created automatically on the server, so teachers never have to
  // visit the Results Management page to set one up first.
  const [selectedExamType, setSelectedExamType] = useState('');
  const [customExamType, setCustomExamType] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('all');
  const [entryMode, setEntryMode] = useState<'single' | 'bulk'>('bulk');
  const [searchFilter, setSearchFilter] = useState('');
  const [editingCell, setEditingCell] = useState<{ studentId: string; subjectId: string; value: string } | null>(null);
  const [activeCell, setActiveCell] = useState<{ row: number; col: number } | null>(null);
  const [scores, setScores] = useState<Record<string, Record<string, number | null>>>({});
  const [dirtyCells, setDirtyCells] = useState<Set<string>>(new Set());
  const [absentCells, setAbsentCells] = useState<Set<string>>(new Set());
  const [absentCodes, setAbsentCodes] = useState<Record<string, 'X' | 'A'>>({});
  const [pasteMode, setPasteMode] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [showSavedBanner, setShowSavedBanner] = useState(false);
  const [lastSavedCount, setLastSavedCount] = useState(0);
  const [componentScores, setComponentScores] = useState<Record<string, Record<string, { rawScore: number | null; isAbsent: boolean }>>>({});
  const [componentAbsentCodes, setComponentAbsentCodes] = useState<Record<string, 'X' | 'A'>>({});
  const [dirtyComponentCells, setDirtyComponentCells] = useState<Set<string>>(new Set());
  const [savingComponents, setSavingComponents] = useState(false);
  const [scheduleLoading, setScheduleLoading] = useState(false);
  const [showWorkflow, setShowWorkflow] = useState(true);
  const tableRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const createExamTypeMutation = useMutation({
    mutationFn: (label: string) => api.post('/results-management/exam-types', { label }),
    onSuccess: (response) => {
      const created = response.data?.data ?? response.data;
      queryClient.invalidateQueries({ queryKey: ['exam-type-catalog'] });
      setSelectedExamType(created.value);
      setCustomExamType('');
      toast.success('Exam type added');
    },
    onError: (error: any) => toast.error(error?.response?.data?.message || 'Could not add exam type'),
  });

  useEffect(() => {
    const schoolId = user?.schoolId;
    if (!schoolId) return;
    const eventName = `result:updated:${schoolId}`;
    const handler = () => {
      queryClient.invalidateQueries({ queryKey: ['sheet-students'] });
      queryClient.invalidateQueries({ queryKey: ['results'] });
    };
    socket.on(eventName, handler);
    return () => { socket.off(eventName, handler); };
  }, [user?.schoolId, queryClient]);

  useEffect(() => {
    const schoolId = user?.schoolId;
    if (!schoolId) return;
    const handler = (data: any) => {
      if (selectedClass && data.classId === selectedClass && selectedTerm && data.termId === selectedTerm) {
        queryClient.invalidateQueries({ queryKey: ['sheet-students', selectedClass, selectedTerm] });
        queryClient.invalidateQueries({ queryKey: ['result-sheets'] });
      }
    };
    socket.on('results:saved', handler);
    return () => { socket.off('results:saved', handler); };
  }, [user?.schoolId, selectedClass, selectedTerm, queryClient]);

  const { data: classesData, isLoading: classesLoading, isError: classesError } = useQuery({
    queryKey: ['result-entry-classes'],
    queryFn: async () => {
      try {
        const r = await accessApi.getTeachingClasses();
        const d = r.data?.data || r.data;
        return Array.isArray(d) ? d : [];
      } catch (error) {
        return [];
      }
    },
  });
  const classes = useMemo(() => Array.isArray(classesData) ? classesData : [], [classesData]);

  const { data: termsData } = useQuery({
    queryKey: ['terms'],
    queryFn: async () => {
      const r = await termApi.getAll();
      const d = r.data?.data || r.data;
      return Array.isArray(d) ? d : [];
    },
  });
  const terms = useMemo(() => Array.isArray(termsData) ? termsData : [], [termsData]);
  const selectedTermObj = useMemo(
    () => terms.find((term: any) => term.id === selectedTerm) || null,
    [terms, selectedTerm],
  );
  const selectedAcademicYearId = selectedTermObj?.academicYearId
    || selectedTermObj?.academicYear?.id
    || undefined;

  const { data: classSubjectsData } = useQuery({
    queryKey: ['class-subjects', selectedClass, selectedAcademicYearId || ''],
    queryFn: async () => {
      if (!selectedClass) return [];
       const r = await accessApi.getTeachingSubjects(selectedClass, selectedAcademicYearId);
       const d = r.data?.data || r.data;
       // The access endpoint returns subjects directly, while older endpoints
       // return class-subject rows with a nested `subject` property. Keep one
       // shape here because the table and score keys use `cs.subject.*`.
       return Array.isArray(d)
         ? d.map((item: any) => item?.subject ? item : { subject: item, subjectId: item?.id })
         : [];
    },
    enabled: !!selectedClass,
  });
  const classSubjects = useMemo(() => Array.isArray(classSubjectsData) ? classSubjectsData : [], [classSubjectsData]);

  const selectedClassObj = useMemo(() => classes.find((c: any) => c.id === selectedClass), [classes, selectedClass]);
  const gradingSystemId = selectedClassObj?.gradingSystemId || selectedClassObj?.gradingSystem?.id;

  const { data: gradeScales } = useQuery({
    queryKey: ['grade-scales', gradingSystemId],
    queryFn: async () => {
      if (!gradingSystemId) {
        const r = await gradingSystemApi.getDefault();
        const d = r.data?.data || r.data;
        return d?.gradeScales || [];
      }
      const r = await gradingSystemApi.getById(gradingSystemId);
      const d = r.data?.data || r.data;
      return d?.gradeScales || [];
    },
    enabled: !!selectedClass,
    staleTime: 5 * 60 * 1000,
  });

  const { data: subjectConfigsData } = useQuery({
    queryKey: ['assessment-configs-single', selectedClass, selectedSubject, selectedTerm],
    queryFn: async () => {
      if (!selectedClass || !selectedSubject || !selectedTerm || selectedSubject === 'all') return [];
      const r = await assessmentEngineApi.configurations.get(selectedClass, selectedSubject, selectedTerm);
      const d = r.data?.data || r.data;
      return Array.isArray(d) ? d : [];
    },
    enabled: !!selectedClass && !!selectedSubject && selectedSubject !== 'all' && !!selectedTerm,
    staleTime: 5 * 60 * 1000,
  });
  const aggregateTargetExamType = useMemo(() => {
    if (!Array.isArray(subjectConfigsData) || subjectConfigsData.length < 2) return null;
    const examTypes = subjectConfigsData.map((config: any) => normalizeExamType(config.assessmentDef?.examType)).filter(Boolean);
    const unique = new Set(examTypes);
    const totalWeight = subjectConfigsData.reduce((sum: number, config: any) => sum + Number(config.weightPercentage || 0), 0);
    const allWeighted = subjectConfigsData.every((config: any) => Number(config.weightPercentage) > 0) && Math.abs(totalWeight - 100) < 0.001;
    if (unique.size <= 1 || !allWeighted || examTypes.length !== subjectConfigsData.length) return null;
    const explicit = subjectConfigsData.map((config: any) => config.aggregateExamType ? normalizeExamType(config.aggregateExamType) : null).filter(Boolean) as string[];
    if (explicit.length > 0) return explicit[0];
    if (unique.has('END_TERM')) return 'END_TERM';
    if (unique.has('MID_TERM')) return 'MID_TERM';
    return examTypes[0] || null;
  }, [subjectConfigsData]);
  const explicitlyWeightedAcrossExams = useMemo(() => {
    if (!Array.isArray(subjectConfigsData) || subjectConfigsData.length < 2 || !selectedExamType) return false;
    const selected = normalizeExamType(selectedExamType);
    return !!aggregateTargetExamType && selected === aggregateTargetExamType;
  }, [subjectConfigsData, selectedExamType, aggregateTargetExamType]);
  const subjectConfigs = useMemo(() => {
    if (!Array.isArray(subjectConfigsData) || !selectedExamType) return [];
    const selected = normalizeExamType(selectedExamType);
    const sameExam = subjectConfigsData.filter((config: any) =>
      normalizeExamType(config.assessmentDef?.examType) === selected,
    );
    // Cross-exam components render only on the configured aggregate target exam.
    // Other exams (e.g. End-Term when target is Mid-Term) stay as normal entry.
    return explicitlyWeightedAcrossExams ? subjectConfigsData : sameExam;
  }, [subjectConfigsData, selectedExamType, explicitlyWeightedAcrossExams]);
  const componentMode = entryMode === 'single' && selectedSubject !== 'all' && subjectConfigs.length > 0;

  const { data: existingComponentsData } = useQuery({
    queryKey: ['assessment-results-single', selectedClass, selectedSubject, selectedTerm, selectedExamType, aggregateTargetExamType, explicitlyWeightedAcrossExams],
    queryFn: async () => {
      if (!selectedClass || !selectedSubject || !selectedTerm || selectedSubject === 'all') return [];
       const r = await assessmentEngineApi.results.class(
         selectedClass,
         selectedSubject,
         selectedTerm,
         undefined,
         explicitlyWeightedAcrossExams ? undefined : selectedExamType,
       );
      const d = r.data?.data || r.data;
      return Array.isArray(d) ? d : [];
    },
    enabled: componentMode,
  });

  const enteredComponentKeys = useMemo(() => {
    const keys = new Set<string>();
    if (Array.isArray(existingComponentsData)) {
      existingComponentsData.forEach((r: any) => {
        if (r?.studentId && r?.assessmentDefId && (r.rawScore != null || r.isAbsent)) {
          keys.add(`${r.studentId}::${r.assessmentDefId}`);
        }
      });
    }
    return keys;
  }, [existingComponentsData]);

  useEffect(() => {
    // Changing class / subject / term / exam / mode moves entry to a different
    // result sheet — drop any unsaved cells and the cached sheet reference so
    // they can never leak into the wrong exam's save batch.
    setComponentScores({});
    setComponentAbsentCodes({});
    setDirtyComponentCells(new Set());
    setScores({});
    setDirtyCells(new Set());
    setAbsentCells(new Set());
    setAbsentCodes({});
  }, [selectedClass, selectedSubject, selectedTerm, selectedExamType, entryMode]);

  useEffect(() => {
    const data = existingComponentsData;
    if (!Array.isArray(data) || data.length === 0) return;
    const map: Record<string, Record<string, { rawScore: number | null; isAbsent: boolean }>> = {};
    const codes: Record<string, 'X' | 'A'> = {};
    data.forEach((r: any) => {
      const key = `${r.studentId}::${r.subjectId}`;
      map[key] = map[key] || {};
      map[key][r.assessmentDefId] = { rawScore: r.rawScore ?? null, isAbsent: !!r.isAbsent };
      if (r.isAbsent) {
        const code = String(r.metadata?.absentCode || r.remarks?.match(/\[Absent-([XA])\]/i)?.[1] || 'X').toUpperCase();
        codes[`${key}::${r.assessmentDefId}`] = code === 'A' ? 'A' : 'X';
      }
    });
    setComponentScores(map);
    setComponentAbsentCodes(codes);
  }, [existingComponentsData]);


  // Find-or-create the result sheet for the selected class + term + exam.
  // The backend auto-provisions a DRAFT sheet when none matches yet, so this
  // page never needs a manual "create sheet" step (its standalone superpower).
  const hasExplicitSheetSelection = !!(selectedClass && selectedTerm && selectedExamType);
  const sheetQuery = useQuery({
    queryKey: [
      'result-sheet-entry',
      hasExplicitSheetSelection ? selectedClass : null,
      hasExplicitSheetSelection ? selectedTerm : null,
      hasExplicitSheetSelection ? selectedExamType : null,
      hasExplicitSheetSelection ? null : requestedSheetId,
    ],
    queryFn: async () => {
      // Explicit class/term/exam selections always win — so changing the exam
      // after arriving via ?sheetId= re-targets entry to the right sheet.
      if (hasExplicitSheetSelection) {
        const r = await api.get('/results-management/sheets', { params: { classId: selectedClass, termId: selectedTerm, examType: selectedExamType } });
        const sheets = r.data?.data || r.data;
        return Array.isArray(sheets) && sheets.length > 0 ? sheets[0] : null;
      }
      if (requestedSheetId) {
        const r = await api.get(`/results-management/sheets/${requestedSheetId}`);
        return r.data?.data || r.data || null;
      }
      return null;
    },
    enabled: !!requestedSheetId || hasExplicitSheetSelection,
    staleTime: 0,
    retry: 2,
  });
  const { data: sheetData } = sheetQuery;

  useEffect(() => {
    if (!sheetData) return;
    if (sheetData.classId && !selectedClass) setSelectedClass(sheetData.classId);
    if (sheetData.termId && !selectedTerm) setSelectedTerm(sheetData.termId);
    // Deep-linked from Results Management (?sheetId=...): adopt the sheet's
    // exam type so the header, chip and saves all reference the right exam.
    if (sheetData.examType && !selectedExamType) setSelectedExamType(sheetData.examType);
  }, [sheetData, requestedSheetId, selectedClass, selectedTerm, selectedExamType]);

  const studentsQuery = useQuery({
    queryKey: ['sheet-students', selectedClass, selectedTerm, selectedExamType, sheetData?.id || ''],
    queryFn: async () => {
      if (!sheetData?.id) return [];
      const sr = await api.get(`/results-management/sheets/${sheetData.id}/students`, { timeout: 30000 });
      const sd = sr.data?.data || sr.data;
      const sheetStudents = sd && !Array.isArray(sd) && sd.students
        ? sd.students
        : Array.isArray(sd) ? sd : [];
      return [...sheetStudents].sort((a: any, b: any) => {
        const lastName = (a.lastName || '').localeCompare(b.lastName || '', undefined, { sensitivity: 'base' });
        if (lastName !== 0) return lastName;
        const firstName = (a.firstName || '').localeCompare(b.firstName || '', undefined, { sensitivity: 'base' });
        if (firstName !== 0) return firstName;
        return String(a.id || '').localeCompare(String(b.id || ''));
      });
    },
    enabled: !!sheetData?.id,
    staleTime: 0,
    gcTime: 10 * 60 * 1000,
    retry: 2,
    refetchOnWindowFocus: true,
  });
  const { data: studentsData, isError: studentsError, refetch: refetchStudents } = studentsQuery;
  const studentsLoading = sheetQuery.isLoading
    || (hasExplicitSheetSelection && !sheetData && !sheetQuery.isError)
    || (!!sheetData?.id && (studentsQuery.isLoading || (studentsQuery.isFetching && !studentsData)));
  const sheetLoadError = sheetQuery.isError || studentsError;
  const retrySheetLoad = () => {
    if (sheetQuery.isError) void sheetQuery.refetch();
    if (studentsError) void refetchStudents();
  };
  const students = useMemo(() => Array.isArray(studentsData) ? studentsData : [], [studentsData]);
  const isSheetReadOnly = ['PUBLISHED', 'LOCKED'].includes(String(sheetData?.status || '').toUpperCase());

  // Filter subjects based on entry mode
  const displaySubjects = useMemo(() => {
    if (selectedSubject === 'all') return classSubjects;
    return classSubjects.filter((cs: any) =>
      (cs.subject?.id || cs.subjectId) === selectedSubject
    );
  }, [classSubjects, selectedSubject]);

  const filteredStudents = useMemo(() => {
    if (!searchFilter) return students;
    const q = searchFilter.toLowerCase();
    return students.filter((s: any) =>
      (s.firstName?.toLowerCase() || '').includes(q) ||
      (s.lastName?.toLowerCase() || '').includes(q) ||
      (s.admissionNumber?.toLowerCase() || '').includes(q)
    );
  }, [students, searchFilter]);

  const selectedSubjectEntry = useMemo(
    () => selectedSubject === 'all'
      ? null
      : classSubjects.find((c: any) => (c.subject?.id || c.subjectId) === selectedSubject) || null,
    [classSubjects, selectedSubject],
  );

  const studentsForDisplay = useMemo(() => {
    if (selectedSubject === 'all' || !selectedSubjectEntry) return filteredStudents;
    return filteredStudents.filter((student: any) =>
      isSubjectAvailableForStudent(student, selectedSubjectEntry),
    );
  }, [filteredStudents, selectedSubject, selectedSubjectEntry]);

  const [bulkSaving, setBulkSaving] = useState(false);

  const bulkSaveMutation = useMutation({
    mutationFn: (scoreList: Array<{ studentId: string; subjectId: string; termId: string; score: number; isAbsent?: boolean; absentCode?: 'X' | 'A' }>) =>
      bulkSaveResults(scoreList, {
        classId: selectedClass || undefined,
        chunkSize: 25,
        maxRetries: 3,
        timeout: 120000,
        onProgress: (sent, total) => {
          if (total > 50) toast.info(`Saving... ${sent}/${total} scores`, { id: 'bulk-progress', duration: 2000 });
        },
      }),
    onSuccess: (data: any, variables: any) => {
      queryClient.invalidateQueries({ queryKey: ['sheet-students'] });
      queryClient.invalidateQueries({ queryKey: ['result-sheets'] });
      queryClient.invalidateQueries({ queryKey: ['view-results-sheet'] });
      queryClient.invalidateQueries({ queryKey: ['view-results-students'] });
      queryClient.invalidateQueries({ queryKey: ['result-sheet-entry'] });
      queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] });

      setBulkSaving(false);
      const requested = variables?.length || 0;

      const confirmed = data?.created ?? requested;
      const errorCount = data?.errors ?? 0;

      if (confirmed === 0) {
        setShowSavedBanner(false);
        toast.error(`No scores were saved`, {
          description: errorCount > 0
            ? `${errorCount} score${errorCount !== 1 ? 's' : ''} failed. ${data?.details?.[0]?.error || 'Check that the result sheet is not published or locked and that you have permission to enter results for this class and subject.'}`
            : 'The server did not confirm any saved results. Please try again.',
          duration: 10000,
        });
        return;
      }

      if (errorCount === 0) {
        setDirtyCells(new Set());
        setAbsentCells(new Set());
        setAbsentCodes({});
      }

      setLastSavedCount(confirmed);
      setLastSavedAt(new Date().toLocaleTimeString());
      setShowSavedBanner(true);
      setTimeout(() => setShowSavedBanner(false), 8000);
      if (errorCount > 0) {
        toast.warning(`${confirmed} of ${requested} score${requested !== 1 ? 's' : ''} saved`, {
          description: `${errorCount} score${errorCount !== 1 ? 's' : ''} could not be saved. ${data?.details?.[0]?.error || 'See server details for the failure reason.'}`,
          duration: 10000,
        });
      } else {
        toast.success(`${confirmed} score${confirmed !== 1 ? 's' : ''} saved and auto-submitted for review`, {
          description: `${confirmed} result${confirmed !== 1 ? 's' : ''} have been recorded and submitted. They are now visible in the results sheet.`,
          action: {
            label: 'View Results',
            onClick: () => window.location.href = '/dashboard/results-management/view-results',
          },
          duration: 8000,
        });
      }
    },
    onError: (err: any) => {
      setBulkSaving(false);
      const status = err?.response?.status;
      const serverMessage = err?.response?.data?.message;
      if (!err?.response) {
        toast.error('Network error — the request did not reach the server. Check your connection or the payload may be too large.');
      } else if (status === 413) {
        toast.error('Payload too large. Save fewer scores at a time.');
      } else if (status === 401) {
        toast.error('Session expired. Please refresh and login again.');
      } else {
        toast.error(serverMessage || `Server error (${status || 'unknown'}). Please try again.`);
      }
    },
  });

  const handleCellSave = useCallback((studentId: string, subjectId: string, value: string) => {
    const trimmed = value.trim().toUpperCase();
    if (trimmed === '') return;
    const key = `${studentId}::${subjectId}`;
    if (trimmed === 'X' || trimmed === 'A') {
      setScores(prev => {
        const updated = { ...prev };
        if (updated[studentId]) {
          const { [subjectId]: _, ...rest } = updated[studentId];
          updated[studentId] = rest;
        }
        return updated;
      });
      setAbsentCells(prev => new Set(prev).add(key));
      setAbsentCodes(prev => ({ ...prev, [key]: trimmed as 'X' | 'A' }));
      setDirtyCells(prev => new Set(prev).add(key));
      setEditingCell(null);
      return;
    }
    const score = parseFloat(trimmed);
    if (isNaN(score) || score < 0 || score > 100) {
      toast.error('Score must be between 0 and 100, or X/A for absent');
      return;
    }
    setScores(prev => ({
      ...prev,
      [studentId]: { ...(prev[studentId] || {}), [subjectId]: score },
    }));
    setAbsentCells(prev => { const next = new Set(prev); next.delete(key); return next; });
    setAbsentCodes(prev => { const next = { ...prev }; delete next[key]; return next; });
    setDirtyCells(prev => new Set(prev).add(key));

    setEditingCell(null);
  }, []);

  const handleComponentCell = useCallback((studentId: string, subjectId: string, defId: string, max: number, value: string) => {
    const key = `${studentId}::${subjectId}`;
    const trimmed = value.trim().toUpperCase();
    if (trimmed !== 'X' && trimmed !== 'A' && trimmed !== '' && trimmed !== 'null') {
      const num = parseFloat(trimmed);
      if (isNaN(num) || num < 0 || num > max) {
        toast.error(`Score must be between 0 and ${max}, or X/A for absent`);
        return;
      }
    }
    setComponentScores(prev => {
      const cell = { ...(prev[key] || {}) };
      if (trimmed === 'X' || trimmed === 'A') {
        cell[defId] = { rawScore: null, isAbsent: true };
      } else if (trimmed === '' || trimmed === 'null') {
        delete cell[defId];
      } else {
        const num = parseFloat(trimmed);
        cell[defId] = { rawScore: num, isAbsent: false };
      }
      return { ...prev, [key]: cell };
    });
    setComponentAbsentCodes(prev => {
      const next = { ...prev };
      if (trimmed === 'X' || trimmed === 'A') next[`${key}::${defId}`] = trimmed;
      else delete next[`${key}::${defId}`];
      return next;
    });
    setDirtyComponentCells(prev => new Set(prev).add(`${key}::${defId}`));
  }, []);

  const componentEntryCount = useMemo(() => {
    let count = 0;
    Object.values(componentScores).forEach((cell) => { count += Object.keys(cell).length; });
    return count;
  }, [componentScores]);

  const handleSaveComponents = useCallback(async () => {
    if (!selectedClass || !selectedSubject || !selectedTerm || selectedSubject === 'all') {
      toast.error('Please select class, subject, term and subject');
      return;
    }
    if (!selectedExamType) {
      toast.error('Choose the Exam Type first so results are filed under the right exam');
      return;
    }
    if (savingComponents) return;
    const subjectId = selectedSubject;

    const entriesForDef: Record<string, Array<{ studentId: string; rawScore: number | null; isAbsent: boolean; absentCode?: 'X' | 'A' }>> = {};
    Object.entries(componentScores).forEach(([key, cell]) => {
      const [studentId, subjId] = key.split('::');
      if (subjId !== subjectId) return;
      Object.entries(cell).forEach(([defId, entry]) => {
        if (!dirtyComponentCells.has(`${key}::${defId}`)) return;
        const config = subjectConfigs.find((c: any) => c.assessmentDefId === defId);
        const isSelectedExam = normalizeExamType(config?.assessmentDef?.examType) === normalizeExamType(selectedExamType);
        // Only block non-selected exam cells that already have a saved score for this student.
        if (!isSelectedExam && enteredComponentKeys.has(`${key}::${defId}`)) return;
        entriesForDef[defId] = entriesForDef[defId] || [];
        entriesForDef[defId].push({
          studentId,
          rawScore: entry.rawScore,
          isAbsent: entry.isAbsent,
          absentCode: entry.isAbsent ? (componentAbsentCodes[`${key}::${defId}`] || 'X') : undefined,
        });
      });
    });

    const defIds = Object.keys(entriesForDef);
    if (defIds.length === 0) {
      toast.error('No component scores to save');
      return;
    }

    setSavingComponents(true);
    toast.info(`Saving ${defIds.length} assessment component${defIds.length !== 1 ? 's' : ''}...`);
    try {
      const saveResponses: any[] = [];
      for (const defId of defIds) {
        const config = subjectConfigs.find((c: any) => c.assessmentDefId === defId);
        const defExamType = normalizeExamType(config?.assessmentDef?.examType) || selectedExamType;
        const response = await bulkSaveAssessmentScores({
          classId: selectedClass,
          subjectId,
          termId: selectedTerm,
          assessmentDefId: defId,
          examType: defExamType,
          maxScore: config?.maxScore || 100,
          scores: entriesForDef[defId].map(e => ({
            studentId: e.studentId,
            rawScore: e.rawScore,
            isAbsent: e.isAbsent,
            absentCode: e.absentCode,
          })),
        }, { timeout: 120000, chunkSize: 2000, maxRetries: 3 });
        saveResponses.push(response);
      }

      // The backend's syncComputedResult (called inside bulkEnterScores) already computes
      // the weighted final percentage from all component scores and writes it to ComputedResult.
      // No need for the frontend to also write to the legacy Result table — the backend is
      // the authoritative source for component-based weighted totals.

      queryClient.invalidateQueries({ queryKey: ['sheet-students'] });
      queryClient.invalidateQueries({ queryKey: ['result-sheets'] });
      queryClient.invalidateQueries({ queryKey: ['assessment-results-single'] });
      queryClient.invalidateQueries({ queryKey: ['view-results-sheet'] });
      queryClient.invalidateQueries({ queryKey: ['view-results-students'] });
      queryClient.invalidateQueries({ queryKey: ['results'] });
      queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] });

       const failures = saveResponses.flatMap(response => response?.validationErrors || []);
       const savedCount = saveResponses.reduce((count, response) => count + (response?.results?.length || 0), 0);
       setLastSavedCount(savedCount);
       setLastSavedAt(new Date().toLocaleTimeString());
       setShowSavedBanner(true);
       setTimeout(() => setShowSavedBanner(false), 8000);
       if (failures.length === 0) {
         setDirtyComponentCells(new Set());
         toast.success(`${defIds.length} assessment component${defIds.length !== 1 ? 's' : ''} saved and auto-submitted`, {
           description: 'Weighted final results computed by the system and synced to the results sheet. Sheet has been submitted for review.',
           duration: 8000,
         });
       } else {
         toast.warning(`${savedCount} component entries saved; ${failures.length} failed and remain staged for retry`, {
           description: failures[0]?.error || 'Check the failed entries and save again.',
           duration: 10000,
         });
       }
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to save component scores');
    } finally {
      setSavingComponents(false);
    }
  }, [selectedClass, selectedSubject, selectedTerm, selectedExamType, componentScores, componentAbsentCodes, dirtyComponentCells, enteredComponentKeys, students, subjectConfigs, savingComponents, queryClient]);

  const handleBulkSaveAll = useCallback(() => {
    const pendingEdit = editingCell && editingCell.value.trim() !== ''
      ? { key: `${editingCell.studentId}::${editingCell.subjectId}`, value: editingCell.value }
      : null;
    if (dirtyCells.size === 0 && !pendingEdit) {
      toast.error('No changes to save');
      return;
    }
    if (!selectedExamType) {
      toast.error('Choose the Exam Type first so results are filed under the right exam');
      return;
    }
    if (bulkSaving || bulkSaveMutation.isPending) return;
    const scoreList: Array<{ studentId: string; subjectId: string; termId: string; score: number; isAbsent?: boolean; absentCode?: 'X' | 'A'; examType?: string }> = [];
    const keys = new Set(dirtyCells);
    if (pendingEdit) keys.add(pendingEdit.key);
    keys.forEach(key => {
      const [studentId, subjectId] = key.split('::');
      const pendingValue = pendingEdit?.key === key ? pendingEdit.value.trim().toUpperCase() : null;
      const pendingAbsent = pendingValue === 'X' || pendingValue === 'A';
      const isAbsent = pendingAbsent || absentCells.has(key);
      const score = pendingValue && !pendingAbsent ? parseFloat(pendingValue) : scores[studentId]?.[subjectId];
      if (isAbsent || (score != null && !isNaN(score) && score >= 0)) {
        const scoreToSave = isAbsent ? 0 : score;
        scoreList.push({
          studentId,
          subjectId,
          termId: selectedTerm,
          score: scoreToSave as number,
          examType: selectedExamType,
          ...(isAbsent ? { isAbsent: true, absentCode: absentCodes[key] || 'X' } : {}),
        });

      }
    });
    if (scoreList.length > 0) {
      setBulkSaving(true);
      toast.info(`Saving ${scoreList.length} score${scoreList.length !== 1 ? 's' : ''}...`);
      bulkSaveMutation.mutate(scoreList);
    }
  }, [dirtyCells, scores, selectedTerm, selectedExamType, bulkSaveMutation, bulkSaving, absentCells, absentCodes, editingCell]);

  const handlePasteFromExcel = useCallback(async () => {
    try {
      const text = await navigator.clipboard.readText();
      const lines = text.split('\n').filter(l => l.trim());
      if (lines.length < 2) {
        toast.error('Paste data must have at least 2 rows (header + data)');
        return;
      }
      const headers = lines[0].split('\t').map(h => h.trim());
      const subjectCols = headers.slice(4); // Skip Admission#, FirstName, LastName, Class
      let pasted = 0;
      let errors = 0;

      for (let i = 1; i < lines.length; i++) {
        const cols = lines[i].split('\t');
        const admissionNo = cols[0]?.trim();
        if (!admissionNo) continue;

        const student = studentsForDisplay.find((s: any) =>
          s.admissionNumber?.toLowerCase() === admissionNo.toLowerCase()
        );
        if (!student) { errors++; continue; }

        for (let j = 0; j < subjectCols.length; j++) {
          const scoreVal = cols[j + 4]?.trim();
          if (!scoreVal) continue;

          const subjectName = subjectCols[j].toLowerCase();
          const cs = classSubjects.find((c: any) =>
            (c.subject?.name || '').toLowerCase() === subjectName
          );
          if (!cs) { errors++; continue; }
          if (!isSubjectAvailableForStudent(student, cs)) continue;

          const subjectId = cs.subject?.id || cs.subjectId;
          const key = `${student.id}::${subjectId}`;
          const upper = scoreVal.toUpperCase();

          if (upper === 'X' || upper === 'A') {
            setAbsentCells(prev => new Set(prev).add(key));
            setAbsentCodes(prev => ({ ...prev, [key]: upper }));
          } else {
            const score = parseFloat(scoreVal);
            if (isNaN(score) || score < 0 || score > 100) { errors++; continue; }
            setScores(prev => ({
              ...prev,
              [student.id]: { ...(prev[student.id] || {}), [subjectId]: score },
            }));
            setAbsentCells(prev => { const n = new Set(prev); n.delete(key); return n; });
            setAbsentCodes(prev => { const next = { ...prev }; delete next[key]; return next; });
          }
          setDirtyCells(prev => new Set(prev).add(key));
          pasted++;
        }
      }
      toast.success(`Pasted ${pasted} scores${errors > 0 ? `, ${errors} errors` : ''}`);
      setPasteMode(false);
    } catch {
      toast.error('Failed to read clipboard. Make sure you have copied data from Excel.');
    }
  }, [studentsForDisplay, classSubjects]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent, rowIdx: number, colIdx: number, studentId: string, subjectId: string) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      if (editingCell) {
        handleCellSave(editingCell.studentId, editingCell.subjectId, editingCell.value);
      }
      const nextRow = rowIdx + 1;
      if (nextRow < studentsForDisplay.length) {
        setActiveCell({ row: nextRow, col: colIdx });
        const student = studentsForDisplay[nextRow];
        const currentSubject = displaySubjects.find(
          (cs: any) => (cs.subject?.id || cs.subjectId) === subjectId,
        );
        if (!currentSubject || isSubjectAvailableForStudent(student, currentSubject)) {
          setEditingCell({ studentId: student.id, subjectId, value: '' });
          setTimeout(() => inputRef.current?.focus(), 50);
        } else {
          setEditingCell(null);
        }
      }
    } else if (e.key === 'Tab') {
      e.preventDefault();
      if (editingCell) {
        handleCellSave(editingCell.studentId, editingCell.subjectId, editingCell.value);
      }
      const student = studentsForDisplay[rowIdx];
      const step = e.shiftKey ? -1 : 1;
      let nextCol = colIdx + step;
      const minCol = 2;
      const maxCol = 1 + displaySubjects.length;
      while (nextCol >= minCol && nextCol <= maxCol) {
        const candidate = displaySubjects[nextCol - 2];
        if (!candidate || isSubjectAvailableForStudent(student, candidate)) break;
        nextCol += step;
      }
      if (nextCol >= minCol && nextCol <= maxCol) {
        setActiveCell({ row: rowIdx, col: nextCol });
        const subj = displaySubjects[nextCol - 2];
        if (subj) {
          const subjId = subj.subject?.id || subj.subjectId;
          setEditingCell({ studentId: student.id, subjectId: subjId, value: '' });
        }
      }
    } else if (e.key === 'Escape') {
      setEditingCell(null);
      setActiveCell(null);
    }
  }, [editingCell, handleCellSave, studentsForDisplay, displaySubjects]);

  const stats = useMemo(() => {
    if (!students.length || !displaySubjects.length) return { entered: 0, total: 0, missing: 0 };
    let total = 0;
    let entered = 0;
    students.forEach((s: any) => {
      displaySubjects.forEach((cs: any) => {
        const subjId = cs.subject?.id || cs.subjectId;
        if (!isSubjectAvailableForStudent(s, cs)) return;
        total += 1;
        const cellKey = `${s.id}::${subjId}`;
        const r = s.results?.find((res: any) => res.subjectId === subjId || res.subject?.id === subjId);
        const pending = scores[s.id]?.[subjId];
        const isAbsent = absentCells.has(cellKey)
          || !!r?.isAbsent
          || !!r?.absentCode
          || /ABSENT/i.test(String(r?.remark || r?.finalRemark || ''));
        const hasScore = isAbsent || (pending != null && pending !== '') || r?.score != null
          || r?.finalPercentage != null || r?.totalRawScore != null;
        if (hasScore) entered += 1;
      });
    });
    return { entered, total, missing: Math.max(0, total - entered) };
  }, [students, displaySubjects, scores, absentCells]);

  const isSelectedSubjectAvailable = useCallback(
    (student: any) => !selectedSubjectEntry || isSubjectAvailableForStudent(student, selectedSubjectEntry),
    [selectedSubjectEntry],
  );

  const componentStats = useMemo(() => {
    if (!students.length || !subjectConfigs.length) return { complete: 0, partial: 0, pending: 0 };
    let complete = 0, partial = 0, pending = 0;
    students.forEach((s: any) => {
      if (!isSelectedSubjectAvailable(s)) return;
      const cell = componentScores[`${s.id}::${selectedSubject}`];
      const st = componentCellStatus(cell, subjectConfigs);
      if (st === 'complete') complete++;
      else if (st === 'partial') partial++;
      else pending++;
    });
    return { complete, partial, pending };
  }, [students, subjectConfigs, componentScores, selectedSubject, isSelectedSubjectAvailable]);

  const userRoles = user?.allRoles || user?.roles || [];
  const isDirector = userRoles.some((r: string) => ['Director', 'SuperAdmin'].includes(String(r)));
  const sheetActionMutation = useMutation({
    mutationFn: (action: 'lock' | 'unlock') => {
      if (!sheetData?.id) throw new Error('Result sheet is still loading');
      return api.post(`/results-management/sheets/${sheetData.id}/${action}`, undefined, { timeout: 120000 });
    },
    onSuccess: (_response, action) => {
      queryClient.invalidateQueries({ queryKey: ['result-sheet-entry'] });
      queryClient.invalidateQueries({ queryKey: ['sheet-students'] });
      queryClient.invalidateQueries({ queryKey: ['result-sheets'] });
      queryClient.invalidateQueries({ queryKey: ['results-entry-progress-dashboard'] });
      toast.success(action === 'lock' ? 'Result sheet locked' : 'Result sheet unlocked');
    },
    onError: (error: any) => {
      toast.error(error?.response?.data?.message || error?.message || 'Could not update result sheet lock');
    },
  });

  const selectedSubjectName = useMemo(() => {
    if (selectedSubject === 'all') return 'All Subjects';
    const cs = classSubjects.find((c: any) => (c.subject?.id || c.subjectId) === selectedSubject);
    return cs?.subject?.name || cs?.subjectName || 'Subject';
  }, [classSubjects, selectedSubject]);

  const hasSavedResults = componentMode
    ? Boolean(existingComponentsData?.length)
    : students.some((student: any) => (student.results || []).some((result: any) => result.score != null || result.isAbsent));
  const saveCount = componentMode ? dirtyComponentCells.size : dirtyCells.size;
  const saving = componentMode ? savingComponents : (bulkSaving || bulkSaveMutation.isPending);

  const openMySchedule = async () => {
    if (!selectedTerm) return;
    if (!selectedClass) {
      toast.error('Please select a class');
      return;
    }
    setScheduleLoading(true);
    try {
      const res = await teacherAnalyticsApi.getMarkSchedules({ termId: selectedTerm });
      const schedules = Array.isArray(res?.data?.schedules)
        ? res.data.schedules.filter((s: any) => s.classId === selectedClass)
        : [];
      if (schedules.length === 0) {
        toast.error('No mark schedule found for the selected class. Enter and compute results first.');
        return;
      }
      openTeacherMarkSchedulesReport({ ...res.data, schedules });
    } catch (err: any) {
      toast.error(err?.response?.data?.message || 'Failed to load mark schedule');
    } finally {
      setScheduleLoading(false);
    }
  };

  if (!classesLoading && (classesError || (classesData && classes.length === 0))) {
    return (
      <div style={{ maxWidth: '640px', margin: '64px auto', padding: '32px', textAlign: 'center', border: '1px solid #fecaca', borderRadius: '16px', background: '#fff7f7' }}>
        <h1 style={{ color: '#991b1b', fontSize: '24px', fontWeight: 700, marginBottom: '12px' }}>ACCESS DENIED</h1>
        <p style={{ color: '#7f1d1d' }}>You are not authorized to enter results for any class or subject. Result entry is available only to assigned teachers or staff with explicit delegated access. Contact the Director to request access.</p>
      </div>
    );
  }

  return (
    <div>
      {isSheetReadOnly && (
        <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '10px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '10px', padding: '12px 20px', fontSize: '14px', color: '#991b1b' }}>
          <i className={`fa ${String(sheetData?.status).toUpperCase() === 'LOCKED' ? 'fa-lock' : 'fa-globe'}`}></i>
          <span>
            This result sheet is <strong>{sheetData?.status}</strong> and locked from editing.
            {isDirector && String(sheetData?.status).toUpperCase() === 'LOCKED'
              ? ' Use Unlock Results to reopen it.'
              : ' Unpublishing or adjusting the sheet status is required before scores can be changed.'}
          </span>
        </div>
      )}

      {/* Saved banner */}
      {showSavedBanner && (
        <div style={{ marginBottom: '16px', display: 'flex', alignItems: 'center', gap: '12px', background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '10px', padding: '12px 20px', fontSize: '14px', color: '#166534' }}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" style={{ flexShrink: 0 }}>
            <path d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <span>
            <strong>{lastSavedCount}</strong> score{lastSavedCount !== 1 ? 's' : ''} saved at <strong>{lastSavedAt}</strong>. Results auto-submitted for review — green cells show confirmed saves.
          </span>
          <button onClick={() => setShowSavedBanner(false)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: '#16a34a', cursor: 'pointer' }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M6 18L18 6M6 6l12 12" />
            </svg>
          </button>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#1f2937', margin: 0 }}>Result Entry</h1>
          <p style={{ fontSize: '14px', color: '#6b7280', margin: '4px 0 0' }}>
            {selectedExamType ? <strong style={{ color: '#4f46e5' }}>{examTypeLabel(selectedExamType)}</strong> : 'Pick class, term & exam —'}
            {componentMode
              ? ` enter assessment component scores for ${selectedSubjectName} — total % and grade are computed automatically.`
              : entryMode === 'bulk'
                ? ' enter marks for all subjects at once (Class Teacher Mode).'
                : ' enter marks for one subject at a time.'}
            {' '}The result sheet is set up for you automatically.
          </p>
        </div>
        <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
          <button
            onClick={() => setEntryMode(entryMode === 'bulk' ? 'single' : 'bulk')}
            style={{
              padding: '8px 16px', fontSize: '13px', fontWeight: 600,
              background: entryMode === 'bulk' ? '#4f46e5' : '#eef2ff',
              color: entryMode === 'bulk' ? 'white' : '#4f46e5',
              border: 'none', borderRadius: '8px', cursor: 'pointer', transition: 'all 0.15s'
            }}
          >
            <i className={`fa ${entryMode === 'bulk' ? 'fa-table' : 'fa-edit'}`} style={{ marginRight: '6px' }}></i>
            {entryMode === 'bulk' ? 'Bulk Mode (All Subjects)' : 'Single Subject'}
          </button>
          {isDirector && sheetData && ['PUBLISHED', 'LOCKED'].includes(String(sheetData.status || '').toUpperCase()) && (
            <button
              onClick={() => sheetActionMutation.mutate(String(sheetData.status).toUpperCase() === 'LOCKED' ? 'unlock' : 'lock')}
              disabled={sheetActionMutation.isPending}
              style={{
                padding: '8px 16px', fontSize: '13px', fontWeight: 600,
                background: String(sheetData.status).toUpperCase() === 'LOCKED' ? '#fef3c7' : '#fee2e2',
                color: String(sheetData.status).toUpperCase() === 'LOCKED' ? '#92400e' : '#991b1b',
                border: '1px solid #fca5a5',
                borderRadius: '8px', cursor: sheetActionMutation.isPending ? 'not-allowed' : 'pointer'
              }}
            >
              <i className={`fa ${sheetActionMutation.isPending ? 'fa-spinner fa-spin' : String(sheetData.status).toUpperCase() === 'LOCKED' ? 'fa-unlock' : 'fa-lock'}`} style={{ marginRight: '6px' }}></i>
              {sheetActionMutation.isPending ? 'Updating...' : String(sheetData.status).toUpperCase() === 'LOCKED' ? 'Unlock Results' : 'Lock Results'}
            </button>
          )}
          <button
            onClick={() => setPasteMode(true)}
            disabled={isSheetReadOnly}
            style={{
              padding: '8px 16px', fontSize: '13px', fontWeight: 600,
              background: '#eff6ff', color: '#3b82f6', border: '1px solid #93c5fd',
              borderRadius: '8px', cursor: isSheetReadOnly ? 'not-allowed' : 'pointer', opacity: isSheetReadOnly ? 0.5 : 1
            }}
          >
            <i className="fa fa-paste" style={{ marginRight: '6px' }}></i>
            Paste from Excel
          </button>
        </div>
      </div>

      {/* Step-by-step workflow guide */}
      <div style={{
        background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px',
        marginBottom: '24px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.05)'
      }}>
        <div style={{
          display: 'flex', alignItems: 'center', gap: '12px',
          padding: '14px 20px', background: '#f5efe8', borderBottom: '1px solid #e8ddd0',
          cursor: 'pointer'
        }} onClick={() => setShowWorkflow(!showWorkflow)}>
          <span style={{
            width: '32px', height: '32px', borderRadius: '8px', flexShrink: 0,
            background: '#ea6645', color: 'white', display: 'flex', alignItems: 'center', justifyContent: 'center'
          }}>
            <i className="fa fa-shoe-prints"></i>
          </span>
          <div>
            <h3 style={{ margin: 0, fontSize: '15px', fontWeight: 700, color: '#1f2937' }}>
              How results go from entry to published — 5 steps
            </h3>
            <p style={{ margin: '2px 0 0', fontSize: '12px', color: '#6b7280' }}>
              {showWorkflow ? 'Click to hide. Follow these steps in order; each step happens on its own page.' : 'Click to show the exact steps.'}
            </p>
          </div>
          <i className={`fa fa-chevron-${showWorkflow ? 'up' : 'down'}`} style={{ marginLeft: 'auto', color: '#6b7280' }}></i>
        </div>

        {showWorkflow && (
          <div style={{ padding: '20px' }}>
            {/* Status flow bar */}
            <div style={{ display: 'flex', alignItems: 'center', gap: '4px', marginBottom: '20px', flexWrap: 'wrap' }}>
              {(['DRAFT', 'SUBMITTED', 'VERIFIED', 'PUBLISHED', 'LOCKED'] as const).map((status, idx) => {
                const statusColors: Record<string, { bg: string; color: string }> = {
                  DRAFT: { bg: '#f3f4f6', color: '#6b7280' },
                  SUBMITTED: { bg: '#dbeafe', color: '#2563eb' },
                  VERIFIED: { bg: '#d1fae5', color: '#059669' },
                  PUBLISHED: { bg: '#f3e8ff', color: '#7c3aed' },
                  LOCKED: { bg: '#fee2e2', color: '#dc2626' },
                };
                const c = statusColors[status];
                return (
                  <div key={status} style={{ display: 'flex', alignItems: 'center', flex: 1, minWidth: '110px' }}>
                    <span style={{
                      display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap',
                      padding: '6px 12px', borderRadius: '20px', fontSize: '11px', fontWeight: 600,
                      background: c.bg, color: c.color, border: '1px solid #e8ddd0'
                    }}>
                      {idx + 1}. {status}
                    </span>
                    {idx < 4 && <i className="fa fa-arrow-right" style={{ margin: '0 4px', color: '#d1d5db', fontSize: '11px' }}></i>}
                  </div>
                );
              })}
            </div>

            {/* Step cards */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: '12px' }}>
              {WORKFLOW_STEPS.map((s) => (
                <div key={s.step} style={{
                  background: s.step === 1 ? '#fff7ed' : '#ffffff',
                  border: s.step === 1 ? '1px solid #fdba74' : '1px solid #e8ddd0',
                  borderRadius: '10px', padding: '14px', display: 'flex', flexDirection: 'column', gap: '8px'
                }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                    <span style={{
                      width: '26px', height: '26px', borderRadius: '50%', flexShrink: 0,
                      background: s.step === 1 ? '#ea6645' : '#374151', color: 'white',
                      display: 'flex', alignItems: 'center', justifyContent: 'center',
                      fontSize: '13px', fontWeight: 700
                    }}>{s.step}</span>
                    <h4 style={{ margin: 0, fontSize: '13px', fontWeight: 700, color: '#1f2937' }}>
                      {s.title}
                    </h4>
                  </div>
                  <div style={{ fontSize: '11px', color: '#6b7280', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                    <span style={{ padding: '2px 8px', borderRadius: '10px', background: '#f5efe8', fontWeight: 600 }}>
                      <i className="fa fa-user" style={{ marginRight: '4px' }}></i>{s.who}
                    </span>
                    {s.href ? (
                      <a href={s.href} style={{ padding: '2px 8px', borderRadius: '10px', background: '#eef2ff', color: '#4f46e5', fontWeight: 600, textDecoration: 'none' }}>
                        <i className="fa fa-link" style={{ marginRight: '4px' }}></i>{s.where}
                      </a>
                    ) : (
                      <span style={{ padding: '2px 8px', borderRadius: '10px', background: '#ecfdf5', color: '#059669', fontWeight: 600 }}>
                        <i className="fa fa-location-arrow" style={{ marginRight: '4px' }}></i>{s.where}
                      </span>
                    )}
                  </div>
                  <p style={{ margin: 0, fontSize: '12px', color: '#6b7280', lineHeight: 1.5, flex: 1 }}>
                    {s.what}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Paste Modal */}
      {pasteMode && (
        <div style={{
          position: 'fixed', inset: 0, zIndex: 100,
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'rgba(0,0,0,0.5)'
        }}
          onClick={e => { if (e.target === e.currentTarget) setPasteMode(false); }}
        >
          <div style={{
            background: '#ffffff', borderRadius: '16px', padding: '32px', width: '100%', maxWidth: '480px',
            boxShadow: '0 25px 80px rgba(0,0,0,0.2)'
          }}>
            <h2 style={{ fontSize: '20px', fontWeight: 700, color: '#1f2937', margin: '0 0 8px' }}>Paste from Excel</h2>
            <p style={{ fontSize: '14px', color: '#6b7280', marginBottom: '20px' }}>
              Copy cells from Excel/Sheets and paste them here. Data format: AdmissionNo, FirstName, LastName, Class, Subject1, Subject2, ...
            </p>
            <div style={{
              background: '#f9fafb', border: '2px dashed #d1d5db', borderRadius: '10px',
              padding: '24px', textAlign: 'center', marginBottom: '20px'
            }}>
              <p style={{ fontSize: '14px', color: '#6b7280', margin: '0 0 12px' }}>
                Press <strong>Ctrl+V</strong> or click below to paste
              </p>
              <button
                onClick={handlePasteFromExcel}
                style={{
                  padding: '12px 32px', fontSize: '14px', fontWeight: 600, color: 'white',
                  background: '#4f46e5', border: 'none', borderRadius: '8px', cursor: 'pointer'
                }}
              >
                <i className="fa fa-paste" style={{ marginRight: '8px' }}></i>
                Paste from Clipboard
              </button>
            </div>
            <button
              onClick={() => setPasteMode(false)}
              style={{ padding: '8px 16px', fontSize: '14px', color: '#6b7280', background: 'none', border: 'none', cursor: 'pointer' }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* Filters */}
      <div style={{
        background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px',
        padding: '20px', marginBottom: '24px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-end', boxShadow: '0 1px 3px rgba(0,0,0,0.06)'
      }}>
        <div style={{ flex: '1', minWidth: '160px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Class</label>
          <select value={selectedClass} onChange={e => { setSelectedClass(e.target.value); setSelectedSubject('all'); }}
            style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #d1d5db', borderRadius: '8px', background: '#ffffff' }}>
            <option value="">Select Class</option>
            {classes.map((c: any) => (<option key={c.id} value={c.id}>{c.name}</option>))}
          </select>
        </div>
        <div style={{ flex: '1', minWidth: '220px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Term</label>
          <select value={selectedTerm} onChange={e => { setSelectedTerm(e.target.value); setSelectedSubject('all'); }}
            style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #d1d5db', borderRadius: '8px', background: '#ffffff' }}>
            <option value="">Select Term</option>
            <TermOptions terms={terms} />
          </select>
        </div>
        <div style={{ flex: '1', minWidth: '160px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>
            Exam Type <span style={{ color: '#dc2626' }}>*</span>
          </label>
           <select value={selectedExamType} onChange={e => {
             const value = e.target.value;
             if (value === '__CUSTOM__') {
               setSelectedExamType('');
               setCustomExamType('');
             } else {
               setSelectedExamType(value);
             }
           }}
            style={{
              width: '100%', padding: '10px 14px', fontSize: '14px',
              border: selectedExamType ? '1px solid #d1d5db' : '2px solid #f59e0b',
              borderRadius: '8px', background: '#ffffff', fontWeight: selectedExamType ? 600 : 400
            }}>
             <option value="">Select Exam</option>
             {examTypes.map((et: any) => (
               <option key={et.value} value={et.value}>{et.label}</option>
             ))}
             <option value="__CUSTOM__">+ Add custom exam type</option>
           </select>
           {customExamType !== '' || selectedExamType === '' && (
             <div style={{ display: 'flex', gap: '6px', marginTop: '8px' }}>
               <input
                 value={customExamType}
                 onChange={e => setCustomExamType(e.target.value)}
                 placeholder="e.g. National Mock Examination"
                 style={{ flex: 1, minWidth: 0, padding: '8px 10px', fontSize: '13px', border: '1px solid #d1d5db', borderRadius: '7px' }}
               />
               <button
                 type="button"
                 disabled={!customExamType.trim() || createExamTypeMutation.isPending}
                 onClick={() => createExamTypeMutation.mutate(customExamType.trim())}
                 style={{ padding: '8px 10px', border: 0, borderRadius: '7px', background: '#4f46e5', color: '#fff', fontSize: '12px', fontWeight: 600, cursor: 'pointer' }}
               >
                 {createExamTypeMutation.isPending ? 'Saving...' : 'Add'}
               </button>
             </div>
           )}
         </div>
        {entryMode === 'single' && (
          <div style={{ flex: '1', minWidth: '160px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Subject</label>
            <select value={selectedSubject} onChange={e => setSelectedSubject(e.target.value)}
              style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #d1d5db', borderRadius: '8px', background: '#ffffff' }}>
              <option value="all">All Subjects</option>
              {classSubjects.map((cs: any) => (
                <option key={cs.subject?.id || cs.subjectId} value={cs.subject?.id || cs.subjectId}>
                  {cs.subject?.name || cs.subjectName || 'Unknown'}
                </option>
              ))}
            </select>
          </div>
        )}
        {entryMode === 'single' && selectedSubject !== 'all' && subjectConfigs.length > 0 && (
          <div style={{ flex: '1', minWidth: '200px', background: '#f0fdf4', border: '1px solid #86efac', borderRadius: '8px', padding: '10px 14px' }}>
            <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: '#166534' }}>
              <i className="fa fa-layer-group" style={{ marginRight: '6px' }}></i>
              {subjectConfigs.length} assessment component{subjectConfigs.length !== 1 ? 's' : ''} configured — entering components will auto-compute the final total & grade.
            </p>
          </div>
        )}
        {selectedClass && selectedTerm && selectedExamType && (
          <div style={{ flex: '1', minWidth: '240px', background: '#eef2ff', border: '1px solid #c7d2fe', borderRadius: '8px', padding: '10px 14px' }}>
            {!sheetData && !requestedSheetId ? (
              <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: '#3730a3' }}>
                <i className="fa fa-spinner fa-spin" style={{ marginRight: '6px' }}></i>
                Preparing your {examTypeLabel(selectedExamType)} result sheet...
              </p>
            ) : sheetData ? (
              <p style={{ margin: 0, fontSize: '12px', fontWeight: 600, color: '#3730a3' }}>
                <i className="fa fa-file-signature" style={{ marginRight: '6px' }}></i>
                Filing into: {examTypeLabel(sheetData.examType || selectedExamType)} sheet ·{' '}
                <span style={{
                  padding: '1px 8px', borderRadius: '10px', background:
                    sheetData.status === 'LOCKED' ? '#fee2e2' : sheetData.status === 'DRAFT' ? '#f3f4f6' : '#dbeafe',
                  color: sheetData.status === 'LOCKED' ? '#dc2626' : sheetData.status === 'DRAFT' ? '#4b5563' : '#2563eb'
                }}>{sheetData.status}</span>
                {' '}— {sheetData.status === 'DRAFT'
                  ? 'saving auto-submits it for review'
                  : sheetData.status === 'SUBMITTED'
                    ? 'awaiting HOD verification'
                    : sheetData.status === 'VERIFIED'
                      ? 'verified — awaiting publish by the Director'
                      : sheetData.status === 'PUBLISHED'
                        ? 'already published to parents/students'
                        : 'locked by your Director'}
              </p>
            ) : null}
          </div>
        )}
      </div>

      {/* Stats bar */}
      {selectedClass && selectedTerm && students.length > 0 && (
        <div style={{ display: 'flex', gap: '16px', marginBottom: '20px', flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
            <p style={{ fontSize: '22px', fontWeight: 700, color: '#1f2937', margin: 0 }}>{studentsForDisplay.length}</p>
            <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Students</p>
          </div>
          {componentMode ? (
            <>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <p style={{ fontSize: '22px', fontWeight: 700, color: '#059669', margin: 0 }}>{componentStats.complete}</p>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Complete</p>
              </div>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <p style={{ fontSize: '22px', fontWeight: 700, color: '#d97706', margin: 0 }}>{componentStats.partial}</p>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Partial</p>
              </div>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <p style={{ fontSize: '22px', fontWeight: 700, color: '#9ca3af', margin: 0 }}>{componentStats.pending}</p>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Pending</p>
              </div>
            </>
          ) : (
            <>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <p style={{ fontSize: '22px', fontWeight: 700, color: '#059669', margin: 0 }}>{stats.entered}</p>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Entered</p>
              </div>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <p style={{ fontSize: '22px', fontWeight: 700, color: '#d97706', margin: 0 }}>{stats.missing}</p>
                <p style={{ fontSize: '12px', color: '#6b7280', margin: 0 }}>Missing</p>
              </div>
              <div style={{ flex: 1, minWidth: '120px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '14px 18px' }}>
                <div style={{ fontSize: '12px', color: '#6b7280', marginBottom: '4px', display: 'flex', justifyContent: 'space-between' }}>
                  <span>Progress</span>
                  <span>{stats.total > 0 ? Math.round((stats.entered / stats.total) * 100) : 0}%</span>
                </div>
                <div style={{ height: '8px', background: '#e5e7eb', borderRadius: '4px' }}>
                  <div style={{
                    width: `${stats.total > 0 ? Math.round((stats.entered / stats.total) * 100) : 0}%`,
                    height: '100%', background: '#059669', borderRadius: '4px', transition: 'width 0.3s'
                  }}></div>
                </div>
                {lastSavedAt && !showSavedBanner && (
                  <p style={{ fontSize: '11px', color: '#9ca3af', margin: '6px 0 0', textAlign: 'right' }}>
                    Last saved: {lastSavedAt}
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* Search + Save */}
      {students.length > 0 && (
        <div style={{ display: 'flex', gap: '12px', marginBottom: '16px', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1, maxWidth: '400px' }}>
            <i className="fa fa-search" style={{ position: 'absolute', left: '14px', top: '50%', transform: 'translateY(-50%)', color: '#9ca3af' }}></i>
            <input value={searchFilter} onChange={e => setSearchFilter(e.target.value)}
              placeholder="Search by name or admission number..."
              style={{ width: '100%', padding: '10px 14px 10px 38px', fontSize: '14px', border: '1px solid #d1d5db', borderRadius: '8px', background: '#ffffff' }} />
          </div>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={componentMode ? handleSaveComponents : handleBulkSaveAll}
              disabled={saveCount === 0 || saving || hasSavedResults || isSheetReadOnly}
              style={{
                padding: '10px 20px', fontSize: '13px', fontWeight: 600, color: 'white',
                background: saveCount === 0 || hasSavedResults || isSheetReadOnly ? '#d1d5db' : '#059669',
                border: 'none', borderRadius: '8px', cursor: saveCount === 0 || hasSavedResults || isSheetReadOnly ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: '6px'
              }}
            >
              <i className={`fa ${saving ? 'fa-spinner fa-spin' : 'fa-save'}`}></i>
              {saving ? 'Saving...' : componentMode ? `First Save (${saveCount})` : `First Save (${saveCount})`}
            </button>
            <button
              onClick={componentMode ? handleSaveComponents : handleBulkSaveAll}
              disabled={saveCount === 0 || saving || !hasSavedResults || isSheetReadOnly}
              style={{
                padding: '10px 20px', fontSize: '13px', fontWeight: 600, color: 'white',
                background: saveCount === 0 || !hasSavedResults || isSheetReadOnly ? '#d1d5db' : '#2563eb',
                border: 'none', borderRadius: '8px', cursor: saveCount === 0 || !hasSavedResults || isSheetReadOnly ? 'not-allowed' : 'pointer',
                display: 'flex', alignItems: 'center', gap: '6px'
              }}
            >
              <i className={`fa ${saving ? 'fa-spinner fa-spin' : 'fa-pen'}`}></i>
              {saving ? 'Updating...' : componentMode ? `Update Scores (${saveCount})` : `Update Scores (${saveCount})`}
            </button>
            <button
              onClick={openMySchedule}
              disabled={!selectedTerm || !selectedClass || scheduleLoading}
              style={{
                padding: '10px 16px', fontSize: '13px', fontWeight: 600, color: '#5b21b6',
                background: '#f5f3ff', border: '1px solid #c4b5fd', borderRadius: '8px',
                cursor: !selectedTerm ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '6px'
              }}
            >
              <i className={`fa ${scheduleLoading ? 'fa-spinner fa-spin' : 'fa-table'}`}></i>
              {scheduleLoading ? 'Loading...' : 'My Mark Schedule'}
            </button>
          </div>
        </div>
      )}

      {/* Component grid (single-subject mode with configured assessments) */}
      {componentMode ? (
        studentsLoading ? (
          <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
            <i className="fa fa-spinner fa-spin" style={{ fontSize: '32px', color: '#4f46e5' }}></i>
            <p style={{ color: '#6b7280', marginTop: '12px' }}>Loading students...</p>
          </div>
        ) : sheetLoadError ? (
          <div style={{ background: '#fff7f7', border: '1px solid #fecaca', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
            <i className="fa fa-exclamation-triangle" style={{ fontSize: '32px', color: '#dc2626' }}></i>
            <p style={{ color: '#991b1b', marginTop: '12px' }}>Could not load the result sheet for this class, term and exam.</p>
            <button onClick={retrySheetLoad} style={{ marginTop: '12px', padding: '8px 16px', border: 0, borderRadius: '8px', background: '#4f46e5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Retry</button>
          </div>
        ) : studentsForDisplay.length === 0 ? (
          <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
            <i className="fa fa-user-graduate" style={{ fontSize: '40px', color: '#d1d5db' }}></i>
            <p style={{ color: '#9ca3af', marginTop: '12px' }}>No students found. Enroll students first.</p>
          </div>
        ) : (
          <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #e5e7eb', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 700, color: '#1f2937' }}>
                  <i className="fa fa-layer-group" style={{ marginRight: '8px', color: '#4f46e5' }}></i>
                  Assessment Components — {selectedSubjectName}
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '12px', color: '#6b7280' }}>
                  Enter raw score per component, or type <strong>X</strong>/<strong>A</strong> for absent. Total % and grade compute automatically.
                </p>
              </div>
              <div style={{ display: 'flex', gap: '16px', fontSize: '12px', color: '#6b7280' }}>
                <span><span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#ecfdf5', borderRadius: '2px', marginRight: '4px', border: '1px solid #059669' }}></span>Complete</span>
                <span><span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#fef3c7', borderRadius: '2px', marginRight: '4px', border: '1px solid #d97706' }}></span>Partial</span>
                <span><span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#f9fafb', borderRadius: '2px', marginRight: '4px', border: '1px solid #d1d5db' }}></span>Pending</span>
              </div>
            </div>
            <div style={{ overflow: 'auto', minHeight: '560px', maxHeight: 'calc(100vh - 280px)' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', border: '2px solid #9ca3af' }}>
                <thead>
                  <tr style={{ background: '#1e293b', position: 'sticky', top: 0, zIndex: 10 }}>
                    <th style={{ textAlign: 'center', padding: '12px 10px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '40px', background: '#1e293b', borderRight: '2px solid #334155', borderBottom: '2px solid #0f172a' }}>#</th>
                    <th style={{ textAlign: 'left', padding: '12px 14px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', position: 'sticky', left: 0, background: '#1e293b', zIndex: 11, minWidth: '180px', borderRight: '2px solid #334155', borderBottom: '2px solid #0f172a' }}>Student Name</th>
                    <th style={{ textAlign: 'left', padding: '12px 14px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '110px', background: '#1e293b', borderRight: '2px solid #334155', borderBottom: '2px solid #0f172a' }}>Admission No.</th>
                        {subjectConfigs.map((c: any) => {
                          const defExam = normalizeExamType(c.assessmentDef?.examType);
                          const isSelectedExam = defExam === normalizeExamType(selectedExamType);
                          const canBulkEnter = !isSelectedExam && students.some((s: any) => !enteredComponentKeys.has(`${s.id}::${c.assessmentDefId}`));
                          const isEditable = isSelectedExam || canBulkEnter;
                          return (
                      <th key={c.assessmentDefId} style={{ textAlign: 'center', padding: '12px 10px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '120px', background: isEditable ? '#1e293b' : '#334155', borderRight: '2px solid #475569', borderBottom: '2px solid #0f172a' }}>
                        <div style={{ fontSize: '12px', fontWeight: 700 }}>{c.assessmentDef?.name || 'Component'}</div>
                        <div style={{ fontSize: '11px', fontWeight: 500, marginTop: '2px', color: '#94a3b8' }}>Max {c.maxScore || 100} • {c.weightPercentage}%</div>
                        {!isSelectedExam && <div style={{ fontSize: '10px', marginTop: '2px', color: isEditable ? '#86efac' : '#fbbf24' }}>{examTypeLabel(defExam)}{isEditable ? ' (bulk editable)' : ''}</div>}
                      </th>
                          );
                        })}
                    <th style={{ textAlign: 'center', padding: '12px 10px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '80px', background: '#0f172a', borderRight: '2px solid #334155', borderBottom: '2px solid #0f172a' }}>Total %</th>
                    <th style={{ textAlign: 'center', padding: '12px 10px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '70px', background: '#0f172a', borderRight: '2px solid #334155', borderBottom: '2px solid #0f172a' }}>Grade</th>
                    <th style={{ textAlign: 'center', padding: '12px 10px', color: '#ffffff', fontWeight: 700, fontSize: '12px', textTransform: 'uppercase', letterSpacing: '0.5px', minWidth: '90px', background: '#0f172a', borderBottom: '2px solid #0f172a' }}>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {studentsForDisplay.map((student: any, idx: number) => {
                    const availableForStudent = isSelectedSubjectAvailable(student);
                    const cell = componentScores[`${student.id}::${selectedSubject}`];
                    const total = computeComponentTotal(cell, subjectConfigs);
                    const status = componentCellStatus(cell, subjectConfigs);
                    // Every configured component was entered as X/A — the learner is
                    // absent, not missing scores.
                    const rowAbsent = !!cell && Object.keys(cell).length > 0 && subjectConfigs.length > 0 &&
                      subjectConfigs.every((c: any) => cell[c.assessmentDefId]?.isAbsent && cell[c.assessmentDefId]?.rawScore == null);
                    const rowAbsentCode = subjectConfigs
                      .map((c: any) => componentAbsentCodes[`${student.id}::${selectedSubject}::${c.assessmentDefId}`])
                      .find(Boolean) || 'X';
                    const gradeColors = getGradeColor(rowAbsent ? -1 : total);
                    const rowClass = idx % 2 === 0 ? '#ffffff' : '#f1f5f9';
                    return (
                      <tr key={student.id} style={{ background: rowClass }}>
                        <td style={{ textAlign: 'center', padding: '10px 8px', color: '#475569', borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1', fontWeight: 600, fontSize: '13px' }}>{idx + 1}</td>
                        <td style={{ position: 'sticky', left: 0, background: rowClass, zIndex: 2, padding: '10px 14px', fontWeight: 600, color: '#0f172a', borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1', fontSize: '13px' }}>
                          {student.lastName}, {student.firstName}
                        </td>
                        <td style={{ padding: '10px 14px', color: '#1e293b', fontSize: '13px', fontWeight: 600, borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1' }}>
                          {student.admissionNumber || '-'}
                        </td>
                        {subjectConfigs.map((c: any) => {
                          if (!availableForStudent) {
                            return (
                              <td
                                key={c.assessmentDefId}
                                colSpan={1}
                                style={{
                                  textAlign: 'center', padding: '10px 8px',
                                  borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1',
                                  background: '#f8fafc', color: '#cbd5e1'
                                }}
                              >
                                -
                              </td>
                            );
                          }
                          const entry = cell?.[c.assessmentDefId];
                          const isAbsent = !!entry?.isAbsent;
                          const isSelectedExam = normalizeExamType(c.assessmentDef?.examType) === normalizeExamType(selectedExamType);
                          const hasEntered = enteredComponentKeys.has(`${student.id}::${c.assessmentDefId}`);
                          const isEditable = isSelectedExam || !hasEntered;
                          const absentCode = componentAbsentCodes[`${student.id}::${selectedSubject}::${c.assessmentDefId}`] || 'X';
                          const value = isAbsent ? absentCode : entry?.rawScore != null ? String(entry.rawScore) : '';
                          return (
                            <td key={c.assessmentDefId} style={{ textAlign: 'center', padding: '6px 8px', borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1', background: isAbsent ? '#fef3c7' : value !== '' ? (isEditable ? '#dcfce7' : '#e5e7eb') : (isEditable ? '#fef9c3' : '#f3f4f6') }}>
                              <input
                                type="text" inputMode="text"
                                value={value}
                                  disabled={!isEditable || isSheetReadOnly}
                                placeholder={entry?.isAbsent ? absentCode : `0-${c.maxScore || 100}`}
                                onChange={e => isEditable && handleComponentCell(student.id, selectedSubject, c.assessmentDefId, c.maxScore || 100, e.target.value)}
                                style={{
                                  width: '80px', padding: '8px 6px', textAlign: 'center',
                                  border: isAbsent ? '2px solid #d97706' : '2px solid #94a3b8',
                                  borderRadius: '6px', fontSize: '14px', fontWeight: isAbsent ? 700 : 600,
                                  outline: 'none', background: isEditable ? '#ffffff' : '#f8fafc',
                                  color: isAbsent ? '#92400e' : '#0f172a', fontStyle: isAbsent ? 'italic' : 'normal',
                                  cursor: isEditable ? 'text' : 'not-allowed'
                                }}
                              />
                            </td>
                          );
                        })}
                        <td style={{ textAlign: 'center', padding: '10px 8px', borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1', fontWeight: 700, fontSize: '14px', color: !availableForStudent ? '#cbd5e1' : rowAbsent ? '#92400e' : total != null ? gradeColors.text : '#94a3b8', background: !availableForStudent ? '#f8fafc' : rowAbsent || total != null ? '#fef3c7' : 'transparent' }}>
                          {!availableForStudent ? '-' : rowAbsent ? <span style={{ fontStyle: 'italic', color: '#92400e', fontWeight: 700 }}>{rowAbsentCode}</span> : total != null ? `${total.toFixed(1)}%` : '-'}
                        </td>
                        <td style={{ textAlign: 'center', padding: '10px 8px', borderBottom: '1px solid #cbd5e1', borderRight: '1px solid #cbd5e1' }}>
                          {!availableForStudent ? (
                            <span style={{ color: '#94a3b8', fontSize: '14px' }}>-</span>
                          ) : rowAbsent ? (
                            <span style={{ fontSize: '13px', fontWeight: 700, padding: '4px 12px', borderRadius: '10px', background: gradeColors.bg, color: gradeColors.text }}>{rowAbsentCode}</span>
                          ) : total != null ? (
                            <span style={{ fontSize: '13px', fontWeight: 700, padding: '4px 12px', borderRadius: '10px', background: gradeColors.bg, color: gradeColors.text }}>
                              {getGrade(null, total, gradeScales)}
                            </span>
                          ) : <span style={{ color: '#94a3b8', fontSize: '14px' }}>-</span>}
                        </td>
                        <td style={{ textAlign: 'center', padding: '10px 8px', borderBottom: '1px solid #cbd5e1' }}>
                          {!availableForStudent ? (
                            <span style={{ fontSize: '11px', fontWeight: 600, color: '#94a3b8' }}>Not assigned</span>
                          ) : status === 'complete' ? (
                            <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 12px', borderRadius: '10px', background: '#dcfce7', color: '#15803d' }}>Complete</span>
                          ) : status === 'partial' ? (
                            <span style={{ fontSize: '12px', fontWeight: 700, padding: '4px 12px', borderRadius: '10px', background: '#fef3c7', color: '#b45309' }}>Partial</span>
                          ) : (
                            <span style={{ fontSize: '12px', fontWeight: 600, padding: '4px 12px', borderRadius: '10px', background: '#f1f5f9', color: '#475569' }}>Pending</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div style={{ padding: '12px 20px', borderTop: '1px solid #e5e7eb', background: '#f9fafb', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
              <span style={{ fontSize: '12px', color: '#6b7280' }}>
                <strong>{componentEntryCount}</strong> component score{componentEntryCount !== 1 ? 's' : ''} staged · <strong>{componentStats.complete}</strong> student{componentStats.complete !== 1 ? 's' : ''} complete
              </span>
              <span style={{ fontSize: '12px', color: '#6b7280' }}>
                <i className="fa fa-info-circle" style={{ marginRight: '4px', color: '#3b82f6' }}></i>
                Complete rows are synced as final results. Partial rows remain saved as components until finished.
              </span>
            </div>
          </div>
        )
      ) : !selectedClass || !selectedTerm || !selectedExamType ? (
        <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-hand-pointer" style={{ fontSize: '40px', color: '#d1d5db' }}></i>
          <p style={{ color: '#9ca3af', marginTop: '12px' }}>
            Select a class, term and <strong>Exam Type</strong> to start entering results — your result sheet is created automatically
          </p>
        </div>
      ) : studentsLoading ? (
        <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-spinner fa-spin" style={{ fontSize: '32px', color: '#4f46e5' }}></i>
          <p style={{ color: '#6b7280', marginTop: '12px' }}>Loading students...</p>
        </div>
      ) : sheetLoadError ? (
        <div style={{ background: '#fff7f7', border: '1px solid #fecaca', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-exclamation-triangle" style={{ fontSize: '32px', color: '#dc2626' }}></i>
          <p style={{ color: '#991b1b', marginTop: '12px' }}>Could not load the result sheet for this class, term and exam.</p>
          <button onClick={retrySheetLoad} style={{ marginTop: '12px', padding: '8px 16px', border: 0, borderRadius: '8px', background: '#4f46e5', color: '#fff', fontWeight: 600, cursor: 'pointer' }}>Retry</button>
        </div>
      ) : studentsForDisplay.length === 0 ? (
        <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-user-graduate" style={{ fontSize: '40px', color: '#d1d5db' }}></i>
          <p style={{ color: '#9ca3af', marginTop: '12px' }}>No students found. Enroll students first.</p>
        </div>
      ) : (
        <div style={{ background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '12px', overflow: 'hidden', boxShadow: '0 1px 3px rgba(0,0,0,0.05)' }}>
          <div ref={tableRef} style={{ overflow: 'auto', minHeight: '560px', maxHeight: 'calc(100vh - 280px)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
              <thead>
                <tr style={{ background: '#374151', position: 'sticky', top: 0, zIndex: 10 }}>
                  <th style={{
                    textAlign: 'left', padding: '10px 14px', color: 'white', fontWeight: 600,
                    fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px',
                    position: 'sticky', left: 0, background: '#374151', zIndex: 11, minWidth: '180px', borderBottom: '2px solid #1f2937'
                  }}>
                    Student Name
                  </th>
                  <th style={{
                    textAlign: 'left', padding: '10px 14px', color: 'white', fontWeight: 600,
                    fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.5px',
                    minWidth: '110px', position: 'sticky', left: '180px', background: '#374151', zIndex: 11, borderBottom: '2px solid #1f2937'
                  }}>
                    Admission No.
                  </th>
                  {displaySubjects.map((cs: any, idx: number) => {
                    const subjName = cs.subject?.name || cs.subjectName || 'Subject';
                    const short = subjName.length > 12 ? subjName.slice(0, 10) + '..' : subjName;
                    return (
                      <th key={cs.subject?.id || cs.subjectId} style={{
                        textAlign: 'center', padding: '10px 8px', color: 'white', fontWeight: 600,
                        fontSize: '11px', textTransform: 'uppercase', letterSpacing: '0.3px',
                        minWidth: '80px', maxWidth: '100px',
                        background: '#374151', borderBottom: '2px solid #1f2937',
                        borderLeft: idx > 0 ? '1px solid rgba(255,255,255,0.1)' : 'none'
                      }}>
                        <div>{short}</div>
                        {(cs.subject?.isSpecial === true || cs.isSpecial === true) && (
                          <div style={{ fontSize: '9px', opacity: 0.9, fontWeight: 600, color: '#fde68a' }}>SPECIAL</div>
                        )}
                        <div style={{ fontSize: '9px', opacity: 0.7, fontWeight: 400 }}>{isNaN(stats.entered) ? '' : `${students.filter((student: any) => isSubjectAvailableForStudent(student, cs)).length} stds`}</div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {studentsForDisplay.map((student: any, rowIdx: number) => {
                  const isActive = activeCell?.row === rowIdx;
                  const studentScores = scores[student.id] || {};
                  const rowClass = isActive ? '#fffbeb' : rowIdx % 2 === 0 ? '#ffffff' : '#f9fafb';

                  return (
                    <tr key={student.id} style={{ background: rowClass, transition: 'background 0.1s' }}
                      onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = '#eef2ff'; }}
                      onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = rowClass; }}>
                      <td style={{
                        position: 'sticky', left: 0, background: rowClass, zIndex: 2,
                        padding: '10px 14px', fontWeight: 600, color: '#1f2937',
                        borderBottom: '1px solid #e5e7eb',
                        boxShadow: isActive ? 'inset 3px 0 0 #4f46e5' : 'none'
                      }}>
                        {student.lastName}, {student.firstName}
                      </td>
                      <td style={{
                        position: 'sticky', left: '180px', background: rowClass, zIndex: 2,
                        padding: '10px 14px', color: '#6b7280', fontSize: '12px',
                        borderBottom: '1px solid #e5e7eb'
                      }}>
                        {student.admissionNumber || '-'}
                      </td>
                      {displaySubjects.map((cs: any, colIdx: number) => {
                        const subjId = cs.subject?.id || cs.subjectId;
                        if (!isSubjectAvailableForStudent(student, cs)) {
                          return (
                            <td
                              key={`${student.id}::${subjId}`}
                              title="This special subject is not assigned to this student"
                              style={{
                                textAlign: 'center', padding: '4px 6px',
                                borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb',
                                background: '#f8fafc', color: '#cbd5e1', minWidth: '80px'
                              }}
                            >
                              -
                            </td>
                          );
                        }
                        const result = student.results?.find((r: any) =>
                          r.subjectId === subjId || r.subject?.id === subjId
                        );
                        const cellKey = `${student.id}::${subjId}`;
                        const dbScore = result?.finalPercentage ?? result?.totalRawScore ?? result?.score;
                        const pendingScore = studentScores[subjId];
                        // Absent when typed locally (not yet saved) OR when saved data
                        // marks the result absent (flag/code/remark) across result sources.
                        const isAbsent = absentCells.has(cellKey)
                          || !!result?.isAbsent
                          || !!result?.absentCode
                          || /ABSENT/i.test(String(result?.remark || result?.finalRemark || ''));
                        const savedAbsentCode = String(
                          result?.absentCode
                          || result?.metadata?.absentCode
                          || result?.remark?.match(/\(([XA])\)/i)?.[1]
                          || result?.finalRemark?.match(/\(([XA])\)/i)?.[1]
                          || 'X',
                        ).toUpperCase();
                        const absentLabel = absentCodes[cellKey] || (savedAbsentCode === 'A' ? 'A' : 'X');
                        const effectiveScore = isAbsent ? null : (pendingScore != null ? pendingScore : dbScore);
                        const isEmpty = effectiveScore == null && !isAbsent && (!editingCell || editingCell.studentId !== student.id || editingCell.subjectId !== subjId);
                        const isEditing = editingCell?.studentId === student.id && editingCell?.subjectId === subjId;
                        const isDirty = dirtyCells.has(cellKey);
                        const colors = getGradeColor(isAbsent ? -1 : effectiveScore);

                        let cellBg = 'transparent';
                        if (isEmpty) cellBg = '#fef9c3';
                        if (isEditing) cellBg = '#dbeafe';
                        if (isDirty && isAbsent) cellBg = '#fef3c7';
                        if (isDirty && !isAbsent) cellBg = '#ecfdf5';
                        if (!isAbsent && effectiveScore != null && effectiveScore < PASS_THRESHOLD && !isEditing) {
                          cellBg = '#fef2f2';
                        }

                        return (
                          <td key={cellKey} style={{
                            textAlign: 'center', padding: '4px 6px',
                            borderBottom: '1px solid #e5e7eb', borderRight: '1px solid #e5e7eb',
                            background: cellBg, cursor: 'pointer', minWidth: '80px'
                          }}
                            onClick={() => {
                              if (isSheetReadOnly) {
                                toast.info(`Results are ${String(sheetData?.status || '').toLowerCase()} and cannot be edited.`);
                                return;
                              }
                              setActiveCell({ row: rowIdx, col: colIdx + 2 });
                              setEditingCell({ studentId: student.id, subjectId: subjId, value: effectiveScore != null ? String(effectiveScore) : '' });
                              setTimeout(() => inputRef.current?.focus(), 50);
                            }}
                          >
                            {isEditing ? (
                                    <input
                                      ref={inputRef}
                                      type="text" inputMode="text"
                                  value={editingCell?.value ?? ''}
                                  onChange={e => setEditingCell({ studentId: student.id, subjectId: subjId, value: e.target.value })}
                                  onBlur={() => {
                                    if (editingCell?.studentId === student.id && editingCell?.subjectId === subjId) {
                                      handleCellSave(student.id, subjId, editingCell.value);
                                    }
                                  }}
                                  onKeyDown={e => handleKeyDown(e, rowIdx, colIdx + 2, student.id, subjId)}
                                  style={{
                                    width: '64px', padding: '6px 8px', textAlign: 'center',
                                    border: '2px solid #3b82f6', borderRadius: '6px',
                                    fontSize: '13px', fontWeight: 600, outline: 'none', background: 'white'
                                  }}
                                  autoFocus
                                />
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px', padding: '6px 0' }}>
                                <span style={{
                                  fontWeight: isAbsent || effectiveScore != null ? 600 : 400,
                                  color: isAbsent ? '#92400e' : effectiveScore != null ? colors.text : '#d1d5db',
                                  fontSize: '14px'
                                }}>
                                  {isAbsent ? absentLabel : effectiveScore != null ? effectiveScore : '-'}
                                </span>
                                {effectiveScore != null && !isAbsent && (
                                  <span style={{
                                    fontSize: '10px', fontWeight: 600,
                                    padding: '2px 8px', borderRadius: '10px',
                                    background: colors.bg, color: colors.text
                                  }}>
                                    {getGrade(result, effectiveScore, gradeScales)}
                                  </span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Keyboard shortcuts help */}
      <div style={{ marginTop: '16px', background: '#ffffff', border: '1px solid #d1d5db', borderRadius: '10px', padding: '12px 20px', display: 'flex', gap: '24px', flexWrap: 'wrap', alignItems: 'center' }}>
        {componentMode ? (
          <span style={{ fontSize: '12px', color: '#6b7280' }}>
            <i className="fa fa-user-slash" style={{ marginRight: '4px', color: '#92400e' }}></i>
            Type <strong>X</strong> or <strong>A</strong> in any component to mark a learner absent.
          </span>
        ) : (
          <>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <kbd style={{ padding: '2px 6px', background: '#f3f4f6', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>Enter</kbd> Move down
            </span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <kbd style={{ padding: '2px 6px', background: '#f3f4f6', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>Tab</kbd> Move right
            </span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <kbd style={{ padding: '2px 6px', background: '#f3f4f6', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>Shift+Tab</kbd> Move left
            </span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <kbd style={{ padding: '2px 6px', background: '#f3f4f6', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>Esc</kbd> Cancel edit
            </span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <i className="fa fa-paste" style={{ marginRight: '4px' }}></i>
              <kbd style={{ padding: '2px 6px', background: '#f3f4f6', borderRadius: '4px', fontSize: '11px', fontWeight: 600 }}>Paste</kbd> Import from Excel
            </span>
            <span style={{ fontSize: '12px', color: '#6b7280' }}>
              <span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#fef9c3', borderRadius: '2px', marginRight: '4px', border: '1px solid #f59e0b' }}></span> Yellow = Missing,
              <span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#ecfdf5', borderRadius: '2px', marginLeft: '6px', marginRight: '4px', border: '1px solid #059669' }}></span> Green = Saved,
              <span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#fef2f2', borderRadius: '2px', marginLeft: '6px', marginRight: '4px', border: '1px solid #dc2626' }}></span> Red = Below 50%,
              <span style={{ display: 'inline-block', width: '10px', height: '10px', background: '#fef3c7', borderRadius: '2px', marginLeft: '6px', marginRight: '4px', border: '1px solid #92400e' }}></span> Amber = Absent (X/A)
            </span>
          </>
        )}
        {stats.entered > 0 && (
          <a href="/dashboard/results-management/view-results" style={{ marginLeft: 'auto', padding: '6px 14px', fontSize: '12px', fontWeight: 600, color: '#059669', background: '#d1fae5', borderRadius: '6px', textDecoration: 'none', display: 'flex', alignItems: 'center', gap: '4px' }}>
            <i className="fa fa-eye"></i> View Results
          </a>
        )}
      </div>
    </div>
  );
}

export default function ResultEntryPage() {
  return (
    <Suspense fallback={<div style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', color: '#64748b' }}>Opening result entry...</div>}>
      <ResultEntryContent />
    </Suspense>
  );
}
