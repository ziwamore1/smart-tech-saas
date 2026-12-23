'use client';

import { useState, useCallback, useMemo, useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { api, classApi, termApi } from '@/lib/api';
import { toast } from 'sonner';
import { useAuth } from '@/lib/auth-context';
import { EXAM_TYPE_OPTIONS, examTypeLabel } from '@/lib/exam-types';
import { getSubjectShortcut } from '@/config/subjectColors';
import { TermOptions } from '@/components/term-options';
import {
  openMarkScheduleReport, openAnalysisReport, openRankingReport,
  ReportStudent, ReportMeta, AnalysisData, RankingStudent,
} from '@/lib/report-utils';

const STATUS_STYLES: Record<string, { bg: string; color: string; label: string }> = {
  DRAFT: { bg: '#f3f4f6', color: '#6b7280', label: 'Draft' },
  SUBMITTED: { bg: '#dbeafe', color: '#2563eb', label: 'Submitted' },
  VERIFIED: { bg: '#d1fae5', color: '#059669', label: 'Verified' },
  PUBLISHED: { bg: '#f3e8ff', color: '#7c3aed', label: 'Published' },
  LOCKED: { bg: '#fee2e2', color: '#dc2626', label: 'Locked' },
};

export default function ViewResultsPage() {
  const { user } = useAuth();
  const [selectedClass, setSelectedClass] = useState('');
  const [selectedTerm, setSelectedTerm] = useState('');
  const [selectedExamType, setSelectedExamType] = useState('');
  const [viewMode, setViewMode] = useState<'table' | 'summary'>('table');
  const [sortField, setSortField] = useState<'name' | 'average' | 'rank'>('name');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');

  const { data: classesData } = useQuery({
    queryKey: ['classes'],
    queryFn: async () => {
      const r = await classApi.getAll();
      const d = r.data?.data || r.data;
      return Array.isArray(d) ? d : [];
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

  const { data: sheetData, isLoading: sheetLoading } = useQuery({
    queryKey: ['view-results-sheet', selectedClass, selectedTerm, selectedExamType],
    queryFn: async () => {
      if (!selectedClass || !selectedTerm) return null;
      const params: any = { classId: selectedClass, termId: selectedTerm };
      if (selectedExamType) params.examType = selectedExamType;
      const r = await api.get('/results-management/sheets', { params });
      const sheets = r.data?.data || r.data;
      const sheetArr = Array.isArray(sheets) ? sheets : [];
      return sheetArr.length > 0 ? sheetArr[0] : null;
    },
    enabled: !!selectedClass && !!selectedTerm,
  });

  const { data: studentsData, isLoading: studentsLoading } = useQuery({
    queryKey: ['view-results-students', sheetData?.id],
    queryFn: async () => {
      if (!sheetData?.id) return [];
      const r = await api.get(`/results-management/sheets/${sheetData.id}/students`);
      let d = r.data?.data || r.data;
      if (d && !Array.isArray(d) && d.students) d = d.students;
      return Array.isArray(d) ? d : [];
    },
    enabled: !!sheetData?.id,
  });

  const { data: sheetSubjectsData } = useQuery({
    queryKey: ['view-results-subjects', sheetData?.id],
    queryFn: async () => {
      if (!sheetData?.id) return [];
      const r = await api.get(`/results-management/sheets/${sheetData.id}/subjects`);
      const d = r.data?.data || r.data;
      return Array.isArray(d) ? d : [];
    },
    enabled: !!sheetData?.id,
  });

  const { data: analysisData, isLoading: analysisLoading, refetch: refetchAnalysis } = useQuery({
    queryKey: ['view-results-analysis', sheetData?.id],
    queryFn: async () => {
      if (!sheetData?.id) return null;
      try {
        const r = await api.get(`/results-management/sheets/${sheetData.id}/analysis`, {
          timeout: 60000,
        });
        const d = r.data?.data || r.data;
        return d && Object.keys(d).length > 0 ? d : null;
      } catch {
        return null;
      }
    },
    enabled: !!sheetData?.id,
    retry: 3,
    retryDelay: 3000,
    refetchInterval: (query) => {
      if (query.state.data && Object.keys(query.state.data).length > 0) return false;
      return query.state.failureCount < 5 ? 5000 : false;
    },
  });

  const { data: rankingData, isLoading: rankingLoading, refetch: refetchRanking } = useQuery({
    queryKey: ['view-results-rankings', sheetData?.id],
    queryFn: async () => {
      if (!sheetData?.id) return null;
      try {
        const r = await api.get(`/results-management/sheets/${sheetData.id}/rankings`, {
          timeout: 60000,
        });
        const d = r.data?.data || r.data;
        return d && Object.keys(d).length > 0 ? d : null;
      } catch {
        return null;
      }
    },
    enabled: !!sheetData?.id,
    retry: 3,
    retryDelay: 3000,
    refetchInterval: (query) => {
      if (query.state.data && Object.keys(query.state.data).length > 0) return false;
      return query.state.failureCount < 5 ? 5000 : false;
    },
  });

  const students = useMemo<any[]>(() => {
    if (!Array.isArray(studentsData)) return [];
    const mapped = studentsData.map((s: any) => {
      const results = (s.results || []).map((r: any) => ({
        subjectId: r.subjectId || r.subject?.id || null,
        subject: r.subject?.name || r.subjectName || 'Subject',
        score: r.score ?? r.finalPercentage ?? r.totalRawScore ?? null,
        grade: r.grade || r.finalGrade || null,
        remark: r.remark || null,
        maxScore: r.maxScore || 100,
        points: r.points ?? null,
        isAbsent: r.isAbsent === true
          || r.status === 'absent'
          || /ABSENT/i.test(String(r.remark || r.finalRemark || '')),
        absentCode: String(r.absentCode || r.metadata?.absentCode || r.remark?.match(/\(([XA])\)/i)?.[1] || 'X').toUpperCase() === 'A' ? 'A' : 'X',
      }));
      const validScores = results.filter((r: any) => r.score != null);
      const avg = validScores.length > 0
        ? validScores.reduce((sum: number, r: any) => sum + r.score, 0) / validScores.length
        : null;
      let grade = s.grade || s.ComputedResult?.finalGrade || null;
      const subjectPoints = results
        .filter((r: any) => r.score != null)
        .map((r: any) => {
          if (r.points != null) return r.points;
          const pct = r.score;
          if (pct >= 75) return 1;
          if (pct >= 65) return 2;
          if (pct >= 50) return 3;
          if (pct >= 40) return 4;
          return 5;
        });
      const sortedPoints = [...subjectPoints].sort((a, b) => a - b);
      const bestSix = sortedPoints.slice(0, 6);
      const totalPoints = bestSix.length > 0 ? Math.max(6, bestSix.reduce((sum, p) => sum + p, 0)) : 0;
      return {
        firstName: s.firstName,
        lastName: s.lastName,
        admissionNumber: s.admissionNumber,
        gender: s.gender,
        results,
        average: avg,
        grade,
        totalPoints: s.ComputedResult?.totalPoints || totalPoints || null,
        assignedSubjectIds: s.assignedSubjectIds || [],
        hasClassExplicitSubjectAssignments: s.hasClassExplicitSubjectAssignments === true,
      };
    });
    // Grades are returned per subject result by the sheet endpoint, not as a
    // top-level student field. Rank from the displayed numeric average instead
    // of incorrectly treating every student as unranked when s.grade is null.
    const withAvg = mapped.filter(s => s.average != null).sort((a, b) => (b.average as number) - (a.average as number));
    const withoutAvg = mapped.filter(s => s.average == null);
    let lastAverage: number | null = null;
    let rank = 0;
    withAvg.forEach((s, i) => {
      if (lastAverage === null || Math.abs((s.average as number) - lastAverage) > 0.001) {
        rank = i + 1;
        lastAverage = s.average as number;
      }
      (s as any).rank = rank;
    });
    withoutAvg.forEach(s => { (s as any).rank = null; });
    return [...withAvg, ...withoutAvg];
  }, [studentsData]);

  const subjects = useMemo(() => {
    if (students.length === 0) return [];
    const canonical = Array.isArray(sheetSubjectsData)
      ? sheetSubjectsData.map((subject: any) => ({
          id: subject.id,
          name: subject.name || subject.code || 'Subject',
          isSpecial: subject.isSpecial === true,
          isCompulsory: subject.isCompulsory === true,
        }))
      : [];
    const byId = new Map(canonical.map((subject: any) => [subject.id, subject]));
    const byName = new Map(canonical.map((subject: any) => [subject.name, subject]));
    const hasExplicitAssignments = students.some((student: any) => student.hasClassExplicitSubjectAssignments);
    const assignedIds = new Set<string>();
    if (hasExplicitAssignments) {
      students.forEach((student: any) => {
        (student.assignedSubjectIds || []).forEach((id: string) => assignedIds.add(id));
      });
    }
    const output = new Map<string, any>();
    if (canonical.length > 0 && !hasExplicitAssignments) {
      canonical.forEach((subject: any) => output.set(subject.id, subject));
    } else {
      assignedIds.forEach((id) => {
        const subject = byId.get(id);
        if (subject) output.set(id, subject);
      });
    }
    students.forEach((student: any) => student.results.forEach((result: any) => {
      const key = result.subjectId || result.subject;
      if (output.has(key)) return;
      const subject = byId.get(key) || byName.get(result.subject) || {
        id: key,
        name: result.subject,
        isSpecial: false,
        isCompulsory: false,
      };
      output.set(subject.id, subject);
    }));
    return Array.from(output.values());
  }, [students, sheetSubjectsData]);

  // Pivot layout: one row per student, subjects rendered as columns.
  const sortedStudents = useMemo(() => {
    const sorted = [...students];
    sorted.sort((a, b) => {
      const rankA = (a as any).rank;
      const rankB = (b as any).rank;
      if (sortField === 'average') return (b.average ?? -1) - (a.average ?? -1);
      if (sortField === 'rank') return (rankA || 999) - (rankB || 999);
      return (a.lastName || '').localeCompare(b.lastName || '', undefined, { sensitivity: 'base' })
        || (a.firstName || '').localeCompare(b.firstName || '', undefined, { sensitivity: 'base' });
    });
    if (sortDir === 'desc') sorted.reverse();
    return sorted;
  }, [students, sortField, sortDir]);

  const stats = useMemo(() => {
    const total = students.length;
    const withResults = students.filter(s => s.average != null);
    const avg = withResults.length > 0 ? withResults.reduce((sum, s) => sum + (s.average || 0), 0) / withResults.length : 0;
    const passCount = withResults.filter(s => (s.average || 0) >= 50).length;
    const passRate = total > 0 ? (passCount / total) * 100 : 0;
    const entered = students.reduce((sum, s) => sum + s.results.filter(r => r.score != null).length, 0);
    const totalPossible = students.reduce((sum, student: any) => {
      const hasExplicit = student.hasClassExplicitSubjectAssignments;
      const assigned = new Set(student.assignedSubjectIds || []);
      return sum + subjects.filter((subject: any) => !hasExplicit || assigned.has(subject.id)).length;
    }, 0);
    return { total, avg, passRate, entered, totalPossible };
  }, [students, subjects]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc');
    else { setSortField(field); setSortDir('asc'); }
  };

  const buildMeta = useCallback((): ReportMeta => {
    const cls = classes.find((c: any) => c.id === selectedClass);
    const term = terms.find((t: any) => t.id === selectedTerm);
    const school = (sheetData as any)?.school;
    return {
      schoolName: school?.name || user?.schoolName || (user as any)?.school?.name || 'Smart Tech School',
      schoolAddress: school?.address || '',
      schoolPhone: school?.phone || '',
      schoolEmail: school?.email || '',
      className: cls?.name || 'Class',
      termName: term?.name || 'Term',
      academicYear: term?.academicYear?.name || '',
      examType: selectedExamType,
      classTeacher: cls?.classTeacher ? `${cls.classTeacher.firstName} ${cls.classTeacher.lastName}` : undefined,
    };
  }, [selectedClass, selectedTerm, selectedExamType, classes, terms, user, sheetData]);

  const examTypes = EXAM_TYPE_OPTIONS;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px' }}>
        <div>
          <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#1f2937', margin: 0 }}>View Results</h1>
          <p style={{ fontSize: '14px', color: '#6b7280', margin: '4px 0 0' }}>
            Review entered results, mark schedules, and generate professional reports
          </p>
        </div>
        {students.length > 0 && (
          <div style={{ display: 'flex', gap: '8px' }}>
            <button
              onClick={() => window.location.href = '/dashboard/results-management/subject-performance'}
              style={{ padding: '8px 16px', fontSize: '13px', fontWeight: 600, background: '#2563eb', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <i className="fa fa-book"></i> Subject Performance
            </button>
            <button
              onClick={() => openMarkScheduleReport(students, buildMeta())}
              style={{ padding: '8px 16px', fontSize: '13px', fontWeight: 600, background: '#5f4b3a', color: 'white', border: 'none', borderRadius: '8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <i className="fa fa-table"></i> Mark Schedule
            </button>
            <button
              onClick={() => {
                if (!analysisData) {
                  toast.info('Loading analysis data...');
                  refetchAnalysis();
                  return;
                }
                openAnalysisReport(analysisData, buildMeta());
              }}
              disabled={analysisLoading}
              style={{ padding: '8px 16px', fontSize: '13px', fontWeight: 600, background: analysisData ? '#ea6645' : analysisLoading ? '#d1d5db' : '#6b7280', color: 'white', border: 'none', borderRadius: '8px', cursor: analysisLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <i className={`fa ${analysisLoading ? 'fa-spinner fa-spin' : 'fa-chart-bar'}`}></i> {analysisLoading ? 'Loading...' : analysisData ? 'Analysis Report' : 'Retry Analysis'}
            </button>
            <button
              onClick={() => {
                if (!rankingData) {
                  toast.info('Loading ranking data...');
                  refetchRanking();
                  return;
                }
                let rankList: any[] = [];
                if (rankingData?.students && Array.isArray(rankingData.students)) {
                  rankList = rankingData.students;
                } else if (rankingData?.rankings && Array.isArray(rankingData.rankings)) {
                  rankList = rankingData.rankings;
                } else if (Array.isArray(rankingData)) {
                  rankList = rankingData;
                }
                openRankingReport(rankList.map((r: any) => ({
                  firstName: r.firstName || (r.studentName ? r.studentName.split(' ')[0] : ''),
                  lastName: r.lastName || (r.studentName ? r.studentName.split(' ').slice(1).join(' ') : ''),
                  admissionNumber: r.admissionNumber || '',
                  gender: r.gender || '',
                  average: r.percentage || r.totalPercentage || r.average || 0,
                  grade: r.grade || null,
                  rank: r.rank || 0,
                  totalPoints: r.totalPoints || undefined,
                })), buildMeta());
              }}
              disabled={rankingLoading}
              style={{ padding: '8px 16px', fontSize: '13px', fontWeight: 600, background: rankingData ? '#059669' : rankingLoading ? '#d1d5db' : '#6b7280', color: 'white', border: 'none', borderRadius: '8px', cursor: rankingLoading ? 'not-allowed' : 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}
            >
              <i className={`fa ${rankingLoading ? 'fa-spinner fa-spin' : 'fa-trophy'}`}></i> {rankingLoading ? 'Loading...' : rankingData ? 'Rankings Report' : 'Retry Rankings'}
            </button>
          </div>
        )}
      </div>

      {/* Filters */}
      <div style={{
        background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px',
        padding: '20px', marginBottom: '24px', display: 'flex', flexWrap: 'wrap', gap: '16px', alignItems: 'flex-end'
      }}>
        <div style={{ flex: '1', minWidth: '160px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#6b7280', marginBottom: '6px' }}>Class *</label>
          <select value={selectedClass} onChange={e => setSelectedClass(e.target.value)}
            style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #e8ddd0', borderRadius: '8px', background: '#fefcf9' }}>
            <option value="">Select Class</option>
            {classes.map((c: any) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ flex: '1', minWidth: '160px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#6b7280', marginBottom: '6px' }}>Term *</label>
          <select value={selectedTerm} onChange={e => setSelectedTerm(e.target.value)}
            style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #e8ddd0', borderRadius: '8px', background: '#fefcf9' }}>
            <option value="">Select Term</option>
            <TermOptions terms={terms} />
          </select>
        </div>
        <div style={{ flex: '1', minWidth: '140px' }}>
          <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#6b7280', marginBottom: '6px' }}>Exam Type</label>
          <select value={selectedExamType} onChange={e => setSelectedExamType(e.target.value)}
            style={{ width: '100%', padding: '10px 14px', fontSize: '14px', border: '1px solid #e8ddd0', borderRadius: '8px', background: '#fefcf9' }}>
            <option value="">All Types</option>
            {examTypes.map(et => <option key={et.value} value={et.value}>{et.label}</option>)}
          </select>
        </div>
        <div style={{ display: 'flex', gap: '8px' }}>
          <button onClick={() => setViewMode('table')} style={{ padding: '10px 16px', fontSize: '13px', fontWeight: 600, background: viewMode === 'table' ? '#5f4b3a' : '#f5efe8', color: viewMode === 'table' ? 'white' : '#374151', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>
            <i className="fa fa-table" style={{ marginRight: '6px' }}></i>Table
          </button>
          <button onClick={() => setViewMode('summary')} style={{ padding: '10px 16px', fontSize: '13px', fontWeight: 600, background: viewMode === 'summary' ? '#5f4b3a' : '#f5efe8', color: viewMode === 'summary' ? 'white' : '#374151', border: 'none', borderRadius: '8px', cursor: 'pointer' }}>
            <i className="fa fa-chart-pie" style={{ marginRight: '6px' }}></i>Summary
          </button>
        </div>
      </div>

      {/* Sheet Status */}
      {sheetData && (
        <div style={{ display: 'flex', gap: '16px', marginBottom: '20px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{
            display: 'inline-block', padding: '6px 16px', borderRadius: '20px', fontSize: '13px', fontWeight: 600,
            background: STATUS_STYLES[sheetData.status]?.bg || '#f3f4f6',
            color: STATUS_STYLES[sheetData.status]?.color || '#6b7280'
          }}>
            {STATUS_STYLES[sheetData.status]?.label || sheetData.status}
          </span>
          <span style={{ fontSize: '13px', color: '#6b7280' }}>
            {sheetData.title || `${sheetData.class?.name || ''} ${examTypeLabel(sheetData.examType) || ''}`}
          </span>
        </div>
      )}

      {/* Stats Cards */}
      {students.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: '16px', marginBottom: '24px' }}>
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#eff6ff', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#3b82f6', fontSize: '18px' }}><i className="fa fa-users"></i></div>
            <div><p style={{ fontSize: '20px', fontWeight: 700, color: '#1f2937', margin: 0 }}>{stats.total}</p><p style={{ fontSize: '11px', color: '#6b7280', margin: 0 }}>Students</p></div>
          </div>
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#d1fae5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#059669', fontSize: '18px' }}><i className="fa fa-check-circle"></i></div>
            <div><p style={{ fontSize: '20px', fontWeight: 700, color: '#059669', margin: 0 }}>{stats.entered}</p><p style={{ fontSize: '11px', color: '#6b7280', margin: 0 }}>Results Entered</p></div>
          </div>
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#fff5f3', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#ea6645', fontSize: '18px' }}><i className="fa fa-chart-line"></i></div>
            <div><p style={{ fontSize: '20px', fontWeight: 700, color: '#ea6645', margin: 0 }}>{stats.avg.toFixed(1)}%</p><p style={{ fontSize: '11px', color: '#6b7280', margin: 0 }}>Class Average</p></div>
          </div>
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#d1fae5', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#059669', fontSize: '18px' }}><i className="fa fa-percentage"></i></div>
            <div><p style={{ fontSize: '20px', fontWeight: 700, color: '#059669', margin: 0 }}>{stats.passRate.toFixed(1)}%</p><p style={{ fontSize: '11px', color: '#6b7280', margin: 0 }}>Pass Rate</p></div>
          </div>
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '12px' }}>
            <div style={{ width: '40px', height: '40px', borderRadius: '10px', background: '#fef3c7', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#d97706', fontSize: '18px' }}><i className="fa fa-edit"></i></div>
            <div><p style={{ fontSize: '20px', fontWeight: 700, color: '#d97706', margin: 0 }}>{stats.totalPossible}</p><p style={{ fontSize: '11px', color: '#6b7280', margin: 0 }}>Total Cells</p></div>
          </div>
        </div>
      )}

      {/* Loading */}
      {(sheetLoading || studentsLoading) && (
        <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-spinner fa-spin" style={{ fontSize: '32px', color: '#ea6645' }}></i>
          <p style={{ color: '#6b7280', marginTop: '12px' }}>Loading results...</p>
        </div>
      )}

      {/* No Selection */}
      {!sheetLoading && !studentsLoading && !selectedClass && (
        <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-hand-pointer" style={{ fontSize: '40px', color: '#e8ddd0', marginBottom: '16px' }}></i>
          <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#374151', margin: '0 0 8px' }}>Select Class and Term</h3>
          <p style={{ fontSize: '14px', color: '#9ca3af', margin: 0 }}>Choose a class, term, and exam type to view results</p>
        </div>
      )}

      {/* No Sheet */}
      {!sheetLoading && !studentsLoading && selectedClass && selectedTerm && !sheetData && (
        <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-file-alt" style={{ fontSize: '40px', color: '#e8ddd0', marginBottom: '16px' }}></i>
          <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#374151', margin: '0 0 8px' }}>No Results Found</h3>
          <p style={{ fontSize: '14px', color: '#9ca3af', margin: '0 0 20px' }}>No result sheet exists for this selection. Enter results first.</p>
          <a href="/dashboard/results-management/result-entry" style={{ display: 'inline-block', padding: '12px 24px', background: '#ea6645', color: 'white', borderRadius: '8px', fontSize: '14px', fontWeight: 600, textDecoration: 'none' }}>
            <i className="fa fa-edit" style={{ marginRight: '8px' }}></i>Go to Result Entry
          </a>
        </div>
      )}

      {/* Students Loaded - Empty */}
      {!sheetLoading && !studentsLoading && students.length === 0 && sheetData && (
        <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '60px', textAlign: 'center' }}>
          <i className="fa fa-user-graduate" style={{ fontSize: '40px', color: '#e8ddd0', marginBottom: '16px' }}></i>
          <h3 style={{ fontSize: '18px', fontWeight: 600, color: '#374151', margin: '0 0 8px' }}>No Students Found</h3>
          <p style={{ fontSize: '14px', color: '#9ca3af', margin: '0 0 20px' }}>No enrolled students found for this class.</p>
          <a href={`/dashboard/results-management/result-entry?sheetId=${sheetData.id}`} style={{ display: 'inline-block', padding: '12px 24px', background: '#ea6645', color: 'white', borderRadius: '8px', fontSize: '14px', fontWeight: 600, textDecoration: 'none' }}>
            <i className="fa fa-edit" style={{ marginRight: '8px' }}></i>Enter Results
          </a>
        </div>
      )}

      {/* Results Table - Subjects as Columns */}
      {!sheetLoading && !studentsLoading && students.length > 0 && viewMode === 'table' && (
        <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px' }}>
          <div style={{ overflowX: 'auto', maxHeight: 'calc(100vh - 420px)' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px', minWidth: 'max-content' }}>
              <thead>
                <tr style={{ background: '#5f4b3a' }}>
                  <th style={{ textAlign: 'center', padding: '10px 8px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', minWidth: '40px', background: '#5f4b3a', position: 'sticky', left: 0, zIndex: 2 }}>#</th>
                  <th onClick={() => handleSort('name')} style={{ textAlign: 'left', padding: '10px 12px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', cursor: 'pointer', minWidth: '160px', background: '#5f4b3a', position: 'sticky', left: '40px', zIndex: 2 }}>
                    Student {sortField === 'name' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th style={{ textAlign: 'left', padding: '10px 12px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', minWidth: '100px', background: '#5f4b3a', position: 'sticky', left: '220px', zIndex: 2 }}>Admission</th>
                  {subjects.map((subj: any) => {
                    const subjectName = subj.name || 'Subject';
                    const isNumericCode = /^\d+$/.test(subjectName.trim());
                    const headerLabel = isNumericCode ? subjectName : (getSubjectShortcut(subjectName) || subjectName);
                    return (
                      <th key={subj.id} title={subjectName} style={{ textAlign: 'center', padding: '10px 8px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', minWidth: '96px', background: subj.isSpecial ? '#155e75' : '#5f4b3a', lineHeight: 1.3 }}>
                        {headerLabel}
                        {subj.isSpecial && <div style={{ fontSize: '9px', color: '#bae6fd', marginTop: '2px' }}>SPECIAL</div>}
                      </th>
                    );
                  })}
                  <th onClick={() => handleSort('average')} style={{ textAlign: 'center', padding: '10px 8px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', cursor: 'pointer', minWidth: '70px', background: '#5f4b3a' }}>
                    Avg {sortField === 'average' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                  </th>
                  <th onClick={() => handleSort('rank')} style={{ textAlign: 'center', padding: '10px 8px', color: 'white', fontWeight: 700, fontSize: '11px', textTransform: 'uppercase', cursor: 'pointer', minWidth: '50px', background: '#5f4b3a' }}>
                    Rank {sortField === 'rank' ? (sortDir === 'asc' ? '▲' : '▼') : ''}
                  </th>
                </tr>
              </thead>
              <tbody>
                {sortedStudents.map((s: any, idx: number) => {
                  const resultBySubject: Record<string, any> = {};
                  (s.results || []).forEach((r: any) => {
                    if (r.subjectId) resultBySubject[r.subjectId] = r;
                    resultBySubject[r.subject] = r;
                  });
                  return (
                    <tr key={s.admissionNumber || `${s.firstName}-${s.lastName}` || idx} style={{ background: idx % 2 === 0 ? '#fefcf9' : '#faf7f4', transition: 'background 0.1s' }}
                      onMouseEnter={e => e.currentTarget.style.background = '#f5efe8'}
                      onMouseLeave={e => e.currentTarget.style.background = idx % 2 === 0 ? '#fefcf9' : '#faf7f4'}>
                      <td style={{ textAlign: 'center', padding: '8px', color: '#6b7280', fontSize: '12px', borderBottom: '1px solid #e8ddd0', background: '#fdfaf7', position: 'sticky', left: 0 }}>{idx + 1}</td>
                      <td style={{ padding: '8px 12px', fontWeight: 600, color: '#1f2937', borderBottom: '1px solid #e8ddd0', background: '#fdfaf7', position: 'sticky', left: '40px' }}>{s.lastName}, {s.firstName}</td>
                      <td style={{ padding: '8px 12px', color: '#6b7280', fontSize: '12px', borderBottom: '1px solid #e8ddd0', background: '#fdfaf7', position: 'sticky', left: '220px' }}>{s.admissionNumber || '-'}</td>
                      {subjects.map((subj: any) => {
                        const r = resultBySubject[subj.id] || resultBySubject[subj.name];
                        const isAbsent = r?.isAbsent === true;
                        const sc = r?.score != null ? getScoreColorLocal(r.score) : undefined;
                        const gc = r?.grade ? getGradeColorLocal(r.grade) : null;
                        return (
                          <td key={subj} style={{ textAlign: 'center', padding: '6px 8px', borderBottom: '1px solid #e8ddd0' }}>
                            {isAbsent ? (
                              <span style={{ display: 'inline-block', padding: '1px 8px', borderRadius: '8px', fontSize: '11px', fontWeight: 600, background: '#fef3c7', color: '#92400e' }}>{r.absentCode}</span>
                            ) : r == null ? (
                              <span style={{ color: '#d1d5db' }}>—</span>
                            ) : (
                              <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '2px' }}>
                                <span style={{ fontWeight: 600, fontSize: '13px', color: sc }}>{r.score != null ? `${r.score.toFixed(1)}%` : '—'}</span>
                                {gc && (
                                  <span style={{ padding: '0 8px', borderRadius: '10px', fontSize: '10px', fontWeight: 700, background: gc.bg, color: gc.text }}>{r.grade}</span>
                                )}
                              </div>
                            )}
                          </td>
                        );
                      })}
                      <td style={{ textAlign: 'center', padding: '8px', fontWeight: 600, borderBottom: '1px solid #e8ddd0', color: s.average != null && s.average < 50 ? '#dc2626' : '#1f2937', background: '#f5efe8' }}>
                        {s.average != null ? `${s.average.toFixed(1)}%` : '-'}
                      </td>
                      <td style={{ textAlign: 'center', padding: '8px', fontWeight: 600, borderBottom: '1px solid #e8ddd0', color: s.rank != null && s.rank <= 3 ? '#d97706' : '#1f2937', background: '#f5efe8' }}>
                        {s.rank != null ? s.rank : '-'}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={{ padding: '10px 20px', fontSize: '12px', color: '#6b7280', borderTop: '1px solid #e8ddd0', background: '#faf7f4', display: 'flex', gap: '20px', flexWrap: 'wrap' }}>
            <span><strong>{students.length}</strong> students</span>
            <span><strong>{subjects.length}</strong> subjects</span>
            <span><strong>{stats.entered}</strong> / {stats.totalPossible} results entered</span>
          </div>
        </div>
      )}

      {/* Summary View */}
      {!sheetLoading && !studentsLoading && students.length > 0 && viewMode === 'summary' && (
        <div>
          {/* Grade Distribution */}
          <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '24px', marginBottom: '24px' }}>
            <h3 style={{ fontSize: '16px', fontWeight: 600, color: '#1f2937', margin: '0 0 20px' }}>
              <i className="fa fa-chart-bar" style={{ color: '#ea6645', marginRight: '8px' }}></i>Grade Distribution
            </h3>
            <div style={{ display: 'flex', gap: '16px', alignItems: 'flex-end', height: '160px' }}>
              {getGradeDistribution(students).map(g => {
                const gc = getGradeColorLocal(g.grade);
                const maxCount = Math.max(...getGradeDistribution(students).map(x => x.count), 1);
                const height = (g.count / maxCount) * 100;
                return (
                  <div key={g.grade} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '8px' }}>
                    <span style={{ fontSize: '14px', fontWeight: 700, color: '#374151' }}>{g.count}</span>
                    <div style={{ width: '100%', maxWidth: '80px', height: `${Math.max(height, 8)}%`, background: gc.text, borderRadius: '8px 8px 0 0' }}></div>
                    <span style={{ fontSize: '16px', fontWeight: 700, color: gc.text }}>{g.grade}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top & Bottom 5 */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '24px' }}>
            <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8ddd0', background: '#d1fae5' }}>
                <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#059669', margin: 0 }}>
                  <i className="fa fa-trophy" style={{ marginRight: '8px' }}></i>Top 5 Performers
                </h3>
              </div>
              {students.filter(s => s.average != null).sort((a, b) => (b.average || 0) - (a.average || 0)).slice(0, 5).map((s, i) => (
                <div key={s.admissionNumber || i} style={{ padding: '12px 20px', borderBottom: '1px solid #e8ddd0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '14px', width: '24px' }}>{i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `#${i + 1}`}</span>
                    <span style={{ fontWeight: 600, color: '#1f2937' }}>{s.lastName}, {s.firstName}</span>
                  </div>
                  <span style={{ padding: '3px 12px', borderRadius: '12px', fontSize: '12px', fontWeight: 700, background: '#d1fae5', color: '#059669' }}>{s.average?.toFixed(1)}%</span>
                </div>
              ))}
            </div>
            <div style={{ background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', overflow: 'hidden' }}>
              <div style={{ padding: '16px 20px', borderBottom: '1px solid #e8ddd0', background: '#fee2e2' }}>
                <h3 style={{ fontSize: '14px', fontWeight: 600, color: '#dc2626', margin: 0 }}>
                  <i className="fa fa-exclamation-triangle" style={{ marginRight: '8px' }}></i>At-Risk Students
                </h3>
              </div>
              {students.filter(s => s.average != null && s.average < 40).sort((a, b) => (a.average || 0) - (b.average || 0)).slice(0, 5).map((s, i) => (
                <div key={s.admissionNumber || i} style={{ padding: '12px 20px', borderBottom: '1px solid #e8ddd0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
                    <span style={{ fontSize: '12px', color: '#9ca3af', width: '24px' }}>{i + 1}.</span>
                    <span style={{ fontWeight: 600, color: '#1f2937' }}>{s.lastName}, {s.firstName}</span>
                  </div>
                  <span style={{ padding: '3px 12px', borderRadius: '12px', fontSize: '12px', fontWeight: 700, background: '#fee2e2', color: '#dc2626' }}>{s.average?.toFixed(1)}%</span>
                </div>
              ))}
              {students.filter(s => s.average != null && s.average < 40).length === 0 && (
                <div style={{ padding: '24px', textAlign: 'center', color: '#059669' }}>
                  <i className="fa fa-check-circle" style={{ fontSize: '24px', marginBottom: '8px', display: 'block' }}></i>
                  No at-risk students
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Quick Links */}
      {students.length > 0 && (
        <div style={{ marginTop: '24px', background: '#fdfaf7', border: '1px solid #e8ddd0', borderRadius: '12px', padding: '16px 20px', display: 'flex', gap: '16px', flexWrap: 'wrap', alignItems: 'center' }}>
          <span style={{ fontSize: '13px', fontWeight: 600, color: '#6b7280' }}>Quick Actions:</span>
          <a href={`/dashboard/results-management/result-entry?sheetId=${sheetData?.id || ''}`} style={{ padding: '6px 14px', fontSize: '12px', color: '#3b82f6', background: '#eff6ff', border: 'none', borderRadius: '6px', textDecoration: 'none', fontWeight: 500 }}>
            <i className="fa fa-edit" style={{ marginRight: '4px' }}></i>Edit Results
          </a>
          <a href={`/dashboard/results-management/mark-schedules`} style={{ padding: '6px 14px', fontSize: '12px', color: '#059669', background: '#d1fae5', border: 'none', borderRadius: '6px', textDecoration: 'none', fontWeight: 500 }}>
            <i className="fa fa-print" style={{ marginRight: '4px' }}></i>Mark Schedules
          </a>
          <a href={`/dashboard/results-management/ranking?sheetId=${sheetData?.id || ''}`} style={{ padding: '6px 14px', fontSize: '12px', color: '#d97706', background: '#fef3c7', border: 'none', borderRadius: '6px', textDecoration: 'none', fontWeight: 500 }}>
            <i className="fa fa-trophy" style={{ marginRight: '4px' }}></i>Rankings
          </a>
          <a href={`/dashboard/results-management/analysis?sheetId=${sheetData?.id || ''}`} style={{ padding: '6px 14px', fontSize: '12px', color: '#7c3aed', background: '#f3e8ff', border: 'none', borderRadius: '6px', textDecoration: 'none', fontWeight: 500 }}>
            <i className="fa fa-chart-bar" style={{ marginRight: '4px' }}></i>Analysis
          </a>
        </div>
      )}
    </div>
  );
}

function getScoreColorLocal(pct: number | null): string {
  if (pct == null) return '#9ca3af';
  if (pct >= 75) return '#059669';
  if (pct >= 50) return '#3b82f6';
  if (pct >= 40) return '#d97706';
  return '#dc2626';
}

function getGradeColorLocal(grade: string): { text: string; bg: string } {
  const map: Record<string, { text: string; bg: string }> = {
    'A+': { text: '#059669', bg: '#d1fae5' }, 'A': { text: '#059669', bg: '#d1fae5' }, 'A-': { text: '#059669', bg: '#d1fae5' },
    'B+': { text: '#2563eb', bg: '#dbeafe' }, 'B': { text: '#2563eb', bg: '#dbeafe' }, 'B-': { text: '#2563eb', bg: '#dbeafe' },
    'C+': { text: '#d97706', bg: '#fef3c7' }, 'C': { text: '#d97706', bg: '#fef3c7' }, 'C-': { text: '#d97706', bg: '#fef3c7' },
    'D+': { text: '#dc2626', bg: '#fee2e2' }, 'D': { text: '#dc2626', bg: '#fee2e2' }, 'D-': { text: '#dc2626', bg: '#fee2e2' },
    'E': { text: '#dc2626', bg: '#fee2e2' }, 'F': { text: '#dc2626', bg: '#fee2e2' },
    '1': { text: '#059669', bg: '#d1fae5' }, '2': { text: '#2563eb', bg: '#dbeafe' },
    '3': { text: '#d97706', bg: '#fef3c7' }, '4': { text: '#dc2626', bg: '#fee2e2' }, '5': { text: '#dc2626', bg: '#fee2e2' },
  };
  return map[grade?.trim()] || { text: '#9ca3af', bg: '#f3f4f6' };
}

function getGradeDistribution(students: ReportStudent[]): { grade: string; count: number }[] {
  const dist: Record<string, number> = {};
  students.forEach(s => {
    const g = s.grade || '-';
    dist[g] = (dist[g] || 0) + 1;
  });
  const allGrades = ['A', 'B', 'C', 'D', 'E', 'F'];
  return allGrades.map(g => ({ grade: g, count: dist[g] || 0 }));
}
