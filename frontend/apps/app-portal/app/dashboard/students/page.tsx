'use client';

import { useState, useEffect, useRef } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { studentApi, classApi, termApi, enrollmentApi, academicYearApi, parentApi, api } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { useSchoolSocket } from '@/lib/use-school-socket';
import { ReadOnlyBanner } from '@/components/permissions/ReadOnlyBanner';
import { TermOptions } from '@/components/term-options';

const gradBlue = 'linear-gradient(135deg, #3b82f6, #2563eb)';
const gradGreen = 'linear-gradient(135deg, #10b981, #059669)';
const gradOrange = 'linear-gradient(135deg, #ea6645, #f59e0b)';
const gradPurple = 'linear-gradient(135deg, #8b5cf6, #7c3aed)';
const gradRed = 'linear-gradient(135deg, #ef4444, #dc2626)';
const gradBlueLight = 'linear-gradient(135deg, #dbeafe, #bfdbfe)';
const gradGreenLight = 'linear-gradient(135deg, #d1fae5, #a7f3d0)';
const gradPurpleLight = 'linear-gradient(135deg, #f3e8ff, #e9d5ff)';
const gradOrangeLight = 'linear-gradient(135deg, #ffedd5, #fed7aa)';

export default function StudentsPage() {
  const { user, isClassTeacher } = useAuth();
  const queryClient = useQueryClient();

  useSchoolSocket({
    'student:status-changed': () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['class-students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
    },
  });

  const [showAddModal, setShowAddModal] = useState(false);
  const [showEnrollmentModal, setShowEnrollmentModal] = useState(false);
  const [showEditModal, setShowEditModal] = useState(false);
  const [showViewModal, setShowViewModal] = useState(false);
  const [showLinkParentModal, setShowLinkParentModal] = useState(false);
  const [selectedStudent, setSelectedStudent] = useState<any>(null);
  const [searchTerm, setSearchTerm] = useState('');
  const [filterClass, setFilterClass] = useState('');
  const [filterStatus, setFilterStatus] = useState('ACTIVE');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [linkParentSearch, setLinkParentSearch] = useState('');
  const [selectedParentId, setSelectedParentId] = useState('');
  const [statusModalStudent, setStatusModalStudent] = useState<any>(null);
  const [newStatus, setNewStatus] = useState('ACTIVE');
  const [statusModalMessage, setStatusModalMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [duplicateHandoff, setDuplicateHandoff] = useState<any>(null);
  const [enrollmentFormMessage, setEnrollmentFormMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [returnToRegistration, setReturnToRegistration] = useState(false);
  const [classTeacherDefaultApplied, setClassTeacherDefaultApplied] = useState(false);
  const [showRecycleBin, setShowRecycleBin] = useState(false);

  const { data: recycleBinData } = useQuery({
    queryKey: ['student-recycle-bin'],
    queryFn: async () => {
      const [studentsRes, enrollmentsRes] = await Promise.all([studentApi.getRecycleBin(), enrollmentApi.getRecycleBin()]);
      return { students: studentsRes.data || [], enrollments: enrollmentsRes.data || [] };
    },
    enabled: showRecycleBin,
  });

  const restoreStudentMutation = useMutation({
    mutationFn: (id: string) => studentApi.restore(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['student-recycle-bin'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      setMessage({ type: 'success', text: 'Student restored successfully.' });
    },
    onError: (error: any) => setMessage({ type: 'error', text: error?.response?.data?.message || 'Failed to restore student.' }),
  });

  const restoreEnrollmentMutation = useMutation({
    mutationFn: (id: string) => enrollmentApi.restore(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['student-recycle-bin'] });
      queryClient.invalidateQueries({ queryKey: ['students'] });
      setMessage({ type: 'success', text: 'Enrollment restored successfully.' });
    },
    onError: (error: any) => setMessage({ type: 'error', text: error?.response?.data?.message || 'Failed to restore enrollment.' }),
  });

  const { data: parentsData } = useQuery({
    queryKey: ['parents-search', linkParentSearch],
    queryFn: async () => {
      const res = await parentApi.getAll({ search: linkParentSearch || undefined });
      const data = res.data?.data || res.data || [];
      return Array.isArray(data) ? data : [];
    },
    enabled: showLinkParentModal,
  });

  const linkParentMutation = useMutation({
    mutationFn: ({ parentId, studentId }: { parentId: string; studentId: string }) =>
      parentApi.linkChild(parentId, studentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      setShowLinkParentModal(false);
      setSelectedParentId('');
      setLinkParentSearch('');
      setMessage({ type: 'success', text: 'Parent linked successfully!' });
      setTimeout(() => setMessage(null), 3000);
    },
    onError: (err: any) => {
      setMessage({ type: 'error', text: err?.response?.data?.message || 'Failed to link parent.' });
      setTimeout(() => setMessage(null), 5000);
    },
  });

  const unlinkParentMutation = useMutation({
    mutationFn: ({ parentId, studentId }: { parentId: string; studentId: string }) =>
      parentApi.unlinkChild(parentId, studentId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      setMessage({ type: 'success', text: 'Parent unlinked successfully!' });
      setTimeout(() => setMessage(null), 3000);
    },
    onError: (err: any) => {
      setMessage({ type: 'error', text: err?.response?.data?.message || 'Failed to unlink parent.' });
      setTimeout(() => setMessage(null), 5000);
    },
  });

  const { data: studentsData, isLoading: studentsLoading, error: studentsError } = useQuery({
    queryKey: ['students', filterClass, filterStatus, includeInactive, isClassTeacher],
    retry: 2,
    refetchOnWindowFocus: true,
    refetchOnMount: true,
    staleTime: 10000,
    placeholderData: (previousData: any) => previousData,
    queryFn: async () => {
      const params: any = {};
      if (includeInactive) params.includeInactive = 'true';
      if (filterStatus) params.status = filterStatus;
      // Class teachers need the ungrouped students alongside their class so a
      // duplicate registration can be resolved without leaving this page.
      if (filterClass && !isClassTeacher) params.classId = filterClass;
      const res = await api.get('/student', { params });
      console.log('Students API response:', res.data);
      console.log('Response status:', res.status);
      let data = res.data?.data || res.data?.students || res.data;
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        if (data.result) data = data.result;
        if (data.items) data = data.items;
        if (data.students) data = data.students;
        if (data.total !== undefined && Array.isArray(data.data)) data = data.data;
      }
      if (!Array.isArray(data)) {
        console.warn('Students data is not an array:', data);
        data = [];
      }
      return data;
    },
  });

  const { data: classesResponse } = useQuery({
    queryKey: ['classes'],
    queryFn: async () => {
      const res = await classApi.getAll();
      let data = res.data;
      if (data?.data) data = data.data;
      if (data?.classes) data = data.classes;
      if (data?.result) data = data.result;
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: termsResponse } = useQuery({
    queryKey: ['terms'],
    queryFn: async () => {
      const res = await termApi.getAll();
      let data = res.data;
      if (data?.data) data = data.data;
      if (data?.terms) data = data.terms;
      if (data?.result) data = data.result;
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: academicYearsResponse } = useQuery({
    queryKey: ['academic-years'],
    queryFn: async () => {
      const res = await academicYearApi.getAll();
      let data = res.data;
      if (data?.data) data = data.data;
      if (data?.academicYears) data = data.academicYears;
      return Array.isArray(data) ? data : [];
    },
  });

  const { data: viewStudentData } = useQuery({
    queryKey: ['student-detail', selectedStudent?.id],
    queryFn: async () => {
      if (!selectedStudent?.id) return null;
      const res = await studentApi.getById(selectedStudent.id);
      return res.data?.data || res.data;
    },
    enabled: !!selectedStudent?.id && showViewModal,
  });

  const classes = Array.isArray(classesResponse) ? classesResponse : [];
  const terms = Array.isArray(termsResponse) ? termsResponse : [];
  const academicYears = Array.isArray(academicYearsResponse) ? academicYearsResponse : [];
  const currentAcademicYear = academicYears.find((y: any) => y.isCurrent);

  const [studentForm, setStudentForm] = useState({
    firstName: '',
    lastName: '',
    admissionNumber: '',
    examNumber: '',
    dateOfBirth: '',
    gender: '',
    email: '',
    phone: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
    academicYearId: currentAcademicYear?.id || '',
    classId: '',
    manualOverride: false,
  });

  const [admissionPreview, setAdmissionPreview] = useState('');
  const [previewNonce, setPreviewNonce] = useState(0);

  useEffect(() => {
    if (currentAcademicYear?.id && !studentForm.academicYearId) {
      setStudentForm(prev => ({ ...prev, academicYearId: currentAcademicYear.id }));
    }
  }, [currentAcademicYear?.id]);

  useEffect(() => {
    if (showAddModal && currentAcademicYear) {
      const fetchPreview = async () => {
        try {
          const params: any = { academicYearId: currentAcademicYear.id };
          if (studentForm.classId) params.classId = studentForm.classId;
          const res = await api.get('/student/preview-admission', { params });
          setAdmissionPreview(res.data?.admissionNumber || '');
        } catch {
          setAdmissionPreview('');
        }
      };
      fetchPreview();
    }
  }, [showAddModal, currentAcademicYear, studentForm.classId, previewNonce]);

  const [enrollmentForm, setEnrollmentForm] = useState({
    classId: '',
    termId: '',
    academicYearId: currentAcademicYear?.id || '',
  });

  useEffect(() => {
    const assignedId = user?.classTeacherOf
      || classes.find((c: any) => c.classTeacher?.id === user?.id)?.id;
    if (assignedId && classes.some((c: any) => c.id === assignedId)) {
      if (showAddModal && !studentForm.classId) {
        setStudentForm(prev => ({ ...prev, classId: assignedId }));
      }
      if (showEnrollmentModal && !enrollmentForm.classId) {
        setEnrollmentForm(prev => ({ ...prev, classId: assignedId }));
      }
    }
  }, [showAddModal, showEnrollmentModal, user?.classTeacherOf, classes, user?.id]);

  const classTeacherClassId = user?.classTeacherOf
    || classes.find((c: any) => c.classTeacher?.id === user?.id)?.id
    || '';

  useEffect(() => {
    if (isClassTeacher && classTeacherClassId && !classTeacherDefaultApplied) {
      setFilterClass(classTeacherClassId);
      setClassTeacherDefaultApplied(true);
    }
  }, [isClassTeacher, classTeacherClassId, classTeacherDefaultApplied]);

  const [editForm, setEditForm] = useState<any>({
    firstName: '',
    lastName: '',
    admissionNumber: '',
    examNumber: '',
    dateOfBirth: '',
    gender: '',
    email: '',
    phone: '',
    address: '',
    parentName: '',
    parentPhone: '',
    parentEmail: '',
  });

  const [editStatus, setEditStatus] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [formMessage, setFormMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Post-registration confirmation shown next to the Register button. The
  // teacher must acknowledge it ("Confirmed — Register Next Student") to reset
  // the form; it also auto-resets after 3 minutes as a safety net.
  const SUCCESS_DISPLAY_MS = 3 * 60 * 1000;
  const [registrationSuccess, setRegistrationSuccess] = useState<{
    name: string;
    className: string;
    admissionNumber: string;
    username?: string;
    password?: string;
  } | null>(null);
  const [successRemainingSec, setSuccessRemainingSec] = useState(0);
  const bannerRef = useRef<HTMLDivElement | null>(null);
  const firstNameInputRef = useRef<HTMLInputElement | null>(null);

  const resetForNextStudent = () => {
    setRegistrationSuccess(null);
    setSuccessRemainingSec(0);
    setFormMessage(null);
    // Keep the selected class (and academic year) so the next student
    // registers straight into the same class.
    setStudentForm((prev: any) => ({
      ...prev,
      firstName: '',
      lastName: '',
      admissionNumber: '',
      examNumber: '',
      dateOfBirth: '',
      gender: '',
      email: '',
      phone: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      manualOverride: false,
    }));
    setPreviewNonce((n) => n + 1);
    setTimeout(() => firstNameInputRef.current?.focus(), 50);
  };

  const finishRegistrationSession = () => {
    setRegistrationSuccess(null);
    setSuccessRemainingSec(0);
    setFormMessage(null);
    setShowAddModal(false);
    setStudentForm({
      firstName: '',
      lastName: '',
      admissionNumber: '',
      examNumber: '',
      dateOfBirth: '',
      gender: '',
      email: '',
      phone: '',
      address: '',
      parentName: '',
      parentPhone: '',
      parentEmail: '',
      academicYearId: currentAcademicYear?.id || '',
      classId: '',
      manualOverride: false,
    });
  };

  useEffect(() => {
    if (!registrationSuccess) return;
    const expiry = Date.now() + SUCCESS_DISPLAY_MS;
    setSuccessRemainingSec(Math.round(SUCCESS_DISPLAY_MS / 1000));
    const tick = setInterval(() => {
      setSuccessRemainingSec(Math.max(0, Math.round((expiry - Date.now()) / 1000)));
    }, 1000);
    const autoReset = setTimeout(() => resetForNextStudent(), SUCCESS_DISPLAY_MS);
    return () => {
      clearInterval(tick);
      clearTimeout(autoReset);
    };
  }, [registrationSuccess]);

  const createStudentMutation = useMutation({
    mutationFn: (data: any) => studentApi.create(data),
    onSuccess: (res) => {
      const created = res?.data || {};
      const className =
        created.enrolledClass?.name ||
        classes.find((c: any) => c.id === studentForm.classId)?.name ||
        '';
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });

      // Keep the form exactly as submitted and show the confirmation next to
      // the Register button, where the teacher is already looking. The form
      // resets only when the teacher confirms it (or after 3 minutes).
      setRegistrationSuccess({
        name: `${created.firstName || studentForm.firstName} ${created.lastName || studentForm.lastName}`.trim(),
        className,
        admissionNumber: created.admissionNumber || '',
        username: created.credentials?.student?.username,
        password: created.credentials?.student?.password,
      });
      setFormMessage(null);
      setTimeout(() => bannerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }), 80);
    },
    onError: (error: any) => {
      console.error('Failed to create student:', error);
      const duplicate = error?.response?.data;
      const duplicateStudent = duplicate?.student || null;
      if (error?.response?.status === 409 && duplicate?.studentId) {
        setDuplicateHandoff({
          student: duplicateStudent || { id: duplicate.studentId },
          message: duplicate.message || 'This student is already in the system.',
        });
        setShowAddModal(false);
        setFilterClass(classTeacherClassId || '');
        setSearchTerm('');
        setHighlightedStudentId(duplicate.studentId);
        queryClient.invalidateQueries({ queryKey: ['students'] });
        return;
      }
      setFormMessage({
        type: 'error',
        text:
          error?.response?.data?.message || 'Failed to register student. Please try again.',
      });
      setTimeout(() => setFormMessage(null), 12000);
    },
  });

  const updateStudentMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => studentApi.update(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
      setEditStatus({ type: 'success', text: 'Student updated successfully!' });
      setTimeout(() => setShowEditModal(false), 1600);
    },
    onError: (error: any) => {
      setEditStatus({ type: 'error', text: error?.response?.data?.message || 'Failed to update student.' });
    },
  });

  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [pendingRemoveId, setPendingRemoveId] = useState<string | null>(null);
  const [highlightedStudentId, setHighlightedStudentId] = useState<string | null>(null);

  const deleteStudentMutation = useMutation({
    mutationFn: (id: string) => studentApi.delete(id),
    onMutate: (id) => setPendingDeleteId(id),
    onSuccess: () => {
      setPendingDeleteId(null);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
       setMessage({ type: 'success', text: 'Student moved to the recycle bin.' });
      setTimeout(() => setMessage(null), 3000);
    },
    onError: (error: any) => {
      setPendingDeleteId(null);
      setMessage({ type: 'error', text: error?.response?.data?.message || 'Failed to delete student.' });
      setTimeout(() => setMessage(null), 5000);
    },
  });

  const removeFromClassMutation = useMutation({
    mutationFn: (enrollmentId: string) => enrollmentApi.removeFromClass(enrollmentId),
    onMutate: (enrollmentId) => setPendingRemoveId(enrollmentId),
    onSuccess: () => {
      setPendingRemoveId(null);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
      setShowViewModal(false);
      setSelectedStudent(null);
       setMessage({ type: 'success', text: 'Enrollment moved to the recycle bin. Class register re-sequenced automatically.' });
      setTimeout(() => setMessage(null), 5000);
    },
    onError: (error: any) => {
      setPendingRemoveId(null);
      setMessage({ type: 'error', text: error?.response?.data?.message || 'Failed to remove student from class.' });
      setTimeout(() => setMessage(null), 5000);
    },
  });

  const changeStatusMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: string }) => studentApi.changeStatus(id, status),
    onMutate: async ({ id, status }) => {
      const previous = queryClient.getQueriesData({ queryKey: ['students'] });
      queryClient.setQueriesData({ queryKey: ['students'] }, (old: any) => {
        const updateStudent = (student: any) => student?.id === id ? { ...student, status } : student;
        if (Array.isArray(old)) return old.map(updateStudent);
        if (old && Array.isArray(old.data)) return { ...old, data: old.data.map(updateStudent) };
        return old;
      });
      return { previous };
    },
    onSuccess: (_response, variables) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['class-students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
      setStatusModalStudent((current: any) => current?.id === variables.id ? { ...current, status: variables.status } : current);
      setNewStatus(variables.status);
      setStatusModalMessage({ type: 'success', text: 'Status updated successfully. Non-ACTIVE students are excluded from exams, assessments, analytics and results.' });
    },
    onError: (error: any, _variables, context: any) => {
      context?.previous?.forEach(([key, data]: [any, any]) => queryClient.setQueryData(key, data));
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['class-students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
      setStatusModalMessage({ type: 'error', text: error?.response?.data?.message || 'Failed to update student status.' });
    },
  });

  const enrollStudentMutation = useMutation({
    mutationFn: (data: any) => enrollmentApi.create(data),
    onSuccess: (_res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['school-stats'] });
      setEnrollmentFormMessage({ type: 'success', text: `Student successfully enrolled in ${classes.find((c: any) => c.id === variables.classId)?.name || 'the selected class'}.` });
      setMessage({ type: 'success', text: 'Student enrolled successfully.' });
      const enrolledId = variables?.studentId;
      if (enrolledId) {
        setHighlightedStudentId(enrolledId);
        setTimeout(() => setHighlightedStudentId(null), 180000);
      }
    },
    onError: async (error: any, variables) => {
      const transientFailure = !error?.response || error?.code === 'ECONNABORTED' || error?.message?.toLowerCase?.().includes('timeout') || [502, 503, 504].includes(error?.response?.status);
      if (transientFailure && variables?.studentId) {
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try {
            await new Promise(resolve => setTimeout(resolve, attempt === 0 ? 1500 : 2500));
            const response = await studentApi.getById(variables.studentId);
            const student = response.data?.data || response.data;
            const enrolled = student?.enrollments?.some((item: any) => item.classId === variables.classId && item.status === 'ACTIVE');
            if (enrolled) {
              queryClient.invalidateQueries({ queryKey: ['students'] });
              setEnrollmentFormMessage({ type: 'success', text: `Student successfully enrolled in ${classes.find((c: any) => c.id === variables.classId)?.name || 'the selected class'}.` });
              setMessage({ type: 'success', text: 'Student enrolled successfully.' });
              return;
            }
          } catch {
          }
        }
      }
      setEnrollmentFormMessage({ type: 'error', text: error?.response?.data?.message || 'Enrollment failed. The student was not enrolled.' });
    },
  });

  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (message) {
      const timer = setTimeout(() => setMessage(null), message.type === 'success' ? 3000 : 6000);
      return () => clearTimeout(timer);
    }
  }, [message]);

  const students = Array.isArray(studentsData) ? studentsData : [];

  if (studentsError) {
    console.log('Students query error:', studentsError);
  }

  const filteredStudents = students.filter((student: any) => {
    const matchesSearch = searchTerm === '' ||
      student.firstName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      student.lastName?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      student.admissionNumber?.toLowerCase().includes(searchTerm.toLowerCase()) ||
      student.examNumber?.toLowerCase().includes(searchTerm.toLowerCase());
    const hasSelectedClass = student.enrollments?.some((e: any) => e.classId === filterClass && (includeInactive || e.status?.toUpperCase() === 'ACTIVE'));
    const isUngrouped = !student.enrollments?.some((e: any) => includeInactive || e.status?.toUpperCase() === 'ACTIVE');
    const matchesClass = filterClass === '' || hasSelectedClass || (isClassTeacher && filterClass === classTeacherClassId && isUngrouped);
    const matchesStatus = filterStatus === '' || student.status === filterStatus;
    return matchesSearch && matchesClass && matchesStatus;
  });

  const totalStudents = filteredStudents.length;
  const maleStudents = filteredStudents.filter((s: any) => s.gender?.toUpperCase() === 'MALE').length;
  const femaleStudents = filteredStudents.filter((s: any) => s.gender?.toUpperCase() === 'FEMALE').length;

  const missingDetails = (student: any) => {
    const linkedParent = student.parents?.some((item: any) => item.parent?.firstName || item.parent?.phone || item.parent?.email);
    return [
      !student.dateOfBirth ? 'date of birth' : '',
      !student.gender ? 'gender' : '',
      !linkedParent && !student.parentName && !student.parentPhone && !student.parentEmail ? 'parent/guardian' : '',
    ].filter(Boolean);
  };

  const groupedByClass = filteredStudents.reduce((acc: Record<string, any[]>, s: any) => {
    const key = s.className || 'Ungrouped';
    if (!acc[key]) acc[key] = [];
    acc[key].push(s);
    return acc;
  }, {});

  const sortedClassGroups = Object.entries(groupedByClass).sort(([a], [b]) =>
    a === 'Ungrouped' ? -1 : b === 'Ungrouped' ? 1 : a.localeCompare(b)
  );

  sortedClassGroups.forEach(([, group]) => {
    group.sort((a: any, b: any) => {
      const aSequence = a.sequenceNumber ?? a.enrollments?.[0]?.sequenceNumber;
      const bSequence = b.sequenceNumber ?? b.enrollments?.[0]?.sequenceNumber;
      if (aSequence != null && bSequence != null && aSequence !== bSequence) return aSequence - bSequence;
      return (a.admissionNumber || '').localeCompare(b.admissionNumber || '', undefined, { numeric: true });
    });
  });

  const tableRows: any[] = [];
  sortedClassGroups.forEach(([className, classStudents], gi) => {
    tableRows.push(
      <tr key={`header-${gi}`} className="bg-indigo-50">
        <td colSpan={8} className="px-6 py-2 text-sm font-semibold text-indigo-800">
          {className} — {classStudents.length} student{classStudents.length !== 1 ? 's' : ''}
        </td>
      </tr>
    );
    classStudents.forEach((student: any, si: number) => {
      tableRows.push(
        <tr key={student.id || `r-${gi}-${si}`} onClick={() => { if (highlightedStudentId === student.id) setHighlightedStudentId(null); }}
          className={`transition-all duration-300 ${highlightedStudentId === student.id ? 'bg-yellow-100 border-l-4 border-l-yellow-400 animate-pulse-once' : 'hover:bg-gray-50'}`}>
          <td className="py-4 px-6 border border-gray-200">
            <span className="font-mono text-sm bg-gray-100 px-2 py-1 rounded">{student.admissionNumber || 'N/A'}</span>
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-full bg-gradient-to-br from-blue-400 to-blue-600 flex items-center justify-center text-white font-bold text-sm">
                {(student.firstName?.[0] || '?')}{(student.lastName?.[0] || '?')}
              </div>
              <div className="font-medium text-gray-900">{student.firstName} {student.lastName}</div>
              {missingDetails(student).length > 0 && <div className="mt-1 text-xs font-medium text-amber-700">Missing: {missingDetails(student).join(', ')}</div>}
            </div>
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <span className="text-sm text-gray-700">{student.className || '-'}</span>
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <span className={`px-2 py-1 rounded text-xs font-medium ${student.gender === 'Male' ? 'bg-blue-100 text-blue-700' : student.gender === 'Female' ? 'bg-pink-100 text-pink-700' : 'bg-gray-100 text-gray-700'}`}>
              {student.gender || '-'}
            </span>
          </td>
          <td className="py-4 px-6 text-sm text-gray-600 border border-gray-200">
            {student.dateOfBirth ? new Date(student.dateOfBirth).toLocaleDateString() : '-'}
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <div className="text-sm">
              <div className="text-gray-900">{student.email || '-'}</div>
              <div className="text-gray-500">{student.phone || '-'}</div>
            </div>
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <span className={`px-3 py-1 rounded-full text-xs font-medium border ${student.status === 'ACTIVE' ? 'bg-green-100 text-green-700 border-green-200' : student.status === 'INACTIVE' ? 'bg-gray-100 text-gray-600 border-gray-200' : student.status === 'TRANSFERRED' ? 'bg-purple-100 text-purple-700 border-purple-200' : student.status === 'GRADUATED' ? 'bg-blue-100 text-blue-700 border-blue-200' : student.status === 'WITHDRAWN' ? 'bg-orange-100 text-orange-700 border-orange-200' : student.status === 'SUSPENDED' ? 'bg-red-100 text-red-700 border-red-200' : student.status === 'DECEASED' ? 'bg-gray-200 text-gray-800 border-gray-300' : 'bg-red-100 text-red-700 border-red-200'}`}>
              {student.status || 'ACTIVE'}
            </span>
          </td>
          <td className="py-4 px-6 border border-gray-200">
            <div className="flex items-center justify-end gap-2">
              <button onClick={() => { setSelectedStudent(student); setShowViewModal(true); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-blue-50 text-blue-600 hover:bg-blue-100 transition-colors">👁️ View</button>
              <button onClick={() => { setSelectedStudent(student); setEditStatus(null); const parent = student.parents?.[0]?.parent; setEditForm({ firstName: student.firstName || '', lastName: student.lastName || '', admissionNumber: student.admissionNumber || '', examNumber: student.examNumber || '', dateOfBirth: student.dateOfBirth ? student.dateOfBirth.split('T')[0] : '', gender: student.gender || '', email: student.email || '', phone: student.phone || '', address: student.address || '', parentName: parent ? `${parent.firstName || ''} ${parent.lastName || ''}`.trim() : '', parentPhone: parent?.phone || '', parentEmail: parent?.email || '', }); setShowEditModal(true); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-amber-50 text-amber-600 hover:bg-amber-100 transition-colors">✏️ Edit</button>
              <button onClick={() => { setSelectedStudent(student); setShowEnrollmentModal(true); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-green-50 text-green-600 hover:bg-green-100 transition-colors">📚 Enroll</button>
              <button onClick={() => { setSelectedStudent(student); setShowLinkParentModal(true); setSelectedParentId(''); setLinkParentSearch(''); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-pink-50 text-pink-600 hover:bg-pink-100 transition-colors">👪 Parent</button>
              <button onClick={() => { setStatusModalStudent(student); setNewStatus(student.status || 'ACTIVE'); setStatusModalMessage(null); }} className="px-3 py-1.5 rounded-lg text-xs font-medium bg-purple-50 text-purple-600 hover:bg-purple-100 transition-colors">🔁 Status</button>
              <button
                onClick={() => {
                  const enrollmentId = student.enrollments?.[0]?.id;
                  if (!enrollmentId) {
                    setMessage({ type: 'error', text: 'No enrollment to remove for this student.' });
                    setTimeout(() => setMessage(null), 4000);
                    return;
                  }
                  if (confirm(`Remove ${student.firstName} ${student.lastName} from ${student.enrollments?.[0]?.class?.name || 'this class'}? The class register will be re-sequenced automatically.`)) {
                    removeFromClassMutation.mutate(enrollmentId);
                  }
                }}
                disabled={pendingRemoveId === student.enrollments?.[0]?.id}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-orange-50 text-orange-600 hover:bg-orange-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pendingRemoveId === student.enrollments?.[0]?.id ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block w-3 h-3 border-2 border-orange-300 border-t-orange-600 rounded-full animate-spin"></span>
                    Removing...
                  </span>
                ) : '↩️ Remove'}
              </button>
              <button
                 onClick={() => { if (confirm(`Move ${student.firstName} ${student.lastName} to the recycle bin? Their records can be restored.`)) { deleteStudentMutation.mutate(student.id); } }}
                disabled={pendingDeleteId === student.id}
                className="px-3 py-1.5 rounded-lg text-xs font-medium bg-red-50 text-red-600 hover:bg-red-100 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {pendingDeleteId === student.id ? (
                  <span className="inline-flex items-center gap-1">
                    <span className="inline-block w-3 h-3 border-2 border-red-300 border-t-red-600 rounded-full animate-spin"></span>
                    Deleting...
                  </span>
                ) : '🗑️ Delete'}
              </button>
            </div>
          </td>
        </tr>
      );
    });
  });

  const openDuplicateEnrollment = () => {
    const student = duplicateHandoff?.student || students.find((item: any) => item.id === duplicateHandoff?.student?.id);
    if (!student?.id) return;
    setSelectedStudent(student);
    setEnrollmentForm({ classId: classTeacherClassId, termId: '', academicYearId: currentAcademicYear?.id || '' });
    setEnrollmentFormMessage(null);
    setReturnToRegistration(true);
    setShowEnrollmentModal(true);
  };

  const closeEnrollment = () => {
    setShowEnrollmentModal(false);
    setSelectedStudent(null);
    setEnrollmentFormMessage(null);
    setEnrollmentForm({ classId: '', termId: '', academicYearId: currentAcademicYear?.id || '' });
    setReturnToRegistration(false);
    setDuplicateHandoff(null);
  };

  return (
    <div className="space-y-6">
      <ReadOnlyBanner managePermission="students.manage" />
      {message && (
        <div className={`fixed top-4 right-4 z-[100] px-6 py-4 rounded-lg shadow-lg flex items-center gap-3 min-w-[320px] ${
          message.type === 'success' 
            ? 'bg-green-500 text-white' 
            : 'bg-red-500 text-white'
        }`}>
          <span className="text-lg font-bold">{message.type === 'success' ? '✓' : '✕'}</span>
          <span className="flex-1 text-sm">{message.text}</span>
          <button onClick={() => setMessage(null)} className="text-white/80 hover:text-white font-bold text-lg leading-none">✕</button>
        </div>
      )}

      {duplicateHandoff && (
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-5 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <p className="font-bold text-amber-900">Existing student found</p>
              <p className="mt-1 text-sm text-amber-800">{duplicateHandoff.message}</p>
              <p className="mt-1 text-sm font-medium text-amber-900">Find this student in the Ungrouped section and enroll the existing record into your class.</p>
            </div>
            <button onClick={openDuplicateEnrollment} className="shrink-0 rounded-lg bg-amber-600 px-4 py-2 font-semibold text-white hover:bg-amber-700">
              Enroll existing student
            </button>
          </div>
        </div>
      )}

       <div className="flex justify-between items-center">
        <div>
          <h1 className="text-3xl font-bold text-gray-900">Students Register</h1>
          <p className="text-gray-600 mt-1">Manage student records and enrollments</p>
        </div>
         <div className="flex gap-2">
           <button onClick={() => setShowRecycleBin((open) => !open)} className="px-4 py-2 bg-gray-800 text-white rounded-lg hover:bg-gray-900">
             {showRecycleBin ? 'Hide Recycle Bin' : 'Recycle Bin'}
           </button>
           <button onClick={() => setShowAddModal(true)} className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700">
             + Add Student
           </button>
         </div>
       </div>

       {showRecycleBin && (
         <div className="bg-gray-900 text-white rounded-2xl p-5 shadow-lg">
           <div className="flex items-center justify-between mb-4">
             <div><h2 className="text-lg font-semibold">Recycle Bin</h2><p className="text-sm text-gray-300">Deleted students and removed class enrollments can be restored.</p></div>
             <span className="text-sm text-gray-300">{(recycleBinData?.students?.length || 0) + (recycleBinData?.enrollments?.length || 0)} items</span>
           </div>
           <div className="space-y-2">
             {recycleBinData?.students?.map((student: any) => (
               <div key={`student-${student.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-800 px-4 py-3">
                 <div><span className="font-medium">{student.firstName} {student.lastName}</span><span className="ml-3 text-sm text-gray-400">Student · {student.admissionNumber || 'No admission number'}</span></div>
                 <button onClick={() => restoreStudentMutation.mutate(student.id)} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm hover:bg-emerald-700">Restore student</button>
               </div>
             ))}
             {recycleBinData?.enrollments?.map((enrollment: any) => (
               <div key={`enrollment-${enrollment.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-800 px-4 py-3">
                 <div><span className="font-medium">{enrollment.student?.firstName} {enrollment.student?.lastName}</span><span className="ml-3 text-sm text-gray-400">Enrollment · {enrollment.class?.name || 'Unknown class'} · {enrollment.academicYear?.name || 'Unknown year'}</span></div>
                 <button onClick={() => restoreEnrollmentMutation.mutate(enrollment.id)} className="rounded-md bg-emerald-600 px-3 py-1.5 text-sm hover:bg-emerald-700">Restore enrollment</button>
               </div>
             ))}
             {recycleBinData && !recycleBinData.students?.length && !recycleBinData.enrollments?.length && <p className="text-sm text-gray-400">Recycle bin is empty.</p>}
           </div>
         </div>
       )}

      <div className="grid grid-cols-3 gap-4 mb-6">
        <div className="bg-blue-50 rounded-xl p-4 border border-blue-100">
          <div className="text-2xl font-bold text-blue-700">{totalStudents}</div>
          <div className="text-sm text-blue-600">Total Students</div>
        </div>
        <div className="bg-indigo-50 rounded-xl p-4 border border-indigo-100">
          <div className="text-2xl font-bold text-indigo-700">{maleStudents}</div>
          <div className="text-sm text-indigo-600">Male</div>
        </div>
        <div className="bg-pink-50 rounded-xl p-4 border border-pink-100">
          <div className="text-2xl font-bold text-pink-700">{femaleStudents}</div>
          <div className="text-sm text-pink-600">Female</div>
        </div>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Search</label>
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Search by name or admission number..."
              className="w-full px-3 py-2 border rounded-lg"
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Filter by Class</label>
            <select
              value={filterClass}
              onChange={(e) => setFilterClass(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg"
            >
              <option value="">All Classes</option>
              {classes?.map((cls: any) => (
                <option key={cls.id} value={cls.id}>{cls.name}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="w-full px-3 py-2 border rounded-lg"
            >
              <option value="">All Status</option>
              <option value="ACTIVE">Active</option>
              <option value="INACTIVE">Inactive</option>
              <option value="TRANSFERRED">Transferred</option>
              <option value="GRADUATED">Graduated</option>
              <option value="WITHDRAWN">Withdrawn</option>
              <option value="SUSPENDED">Suspended</option>
              <option value="DECEASED">Deceased</option>
            </select>
          </div>

          <div className="flex items-end">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => setIncludeInactive(e.target.checked)}
                className="w-4 h-4 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
              />
              <span className="text-sm text-gray-600">Include Inactive Students</span>
            </label>
          </div>

          <div className="flex items-end">
            <div className="flex items-end gap-4">
              <div className="text-sm text-gray-600">
                Total: <span className="font-bold text-gray-900">{totalStudents}</span>
              </div>
              <div className="text-sm text-blue-600">
                Male: <span className="font-bold">{maleStudents}</span>
              </div>
              <div className="text-sm text-pink-600">
                Female: <span className="font-bold">{femaleStudents}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div className="bg-white rounded-2xl shadow-lg overflow-hidden">
        {studentsLoading ? (
          <div className="p-12 text-center">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600 mx-auto mb-4"></div>
            <p className="text-gray-500">Loading students...</p>
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-12 text-center">
            <div className="text-6xl mb-4">👨‍🎓</div>
            <h3 className="text-xl font-semibold text-gray-900 mb-2">
              {studentsError ? 'Failed to Load Students' : 'No Students Found'}
            </h3>
            <p className="text-gray-500 mb-4">
              {studentsError
                ? 'A network error occurred. Your data is safe — click retry to try again.'
                : searchTerm || filterClass || filterStatus 
                  ? 'Try adjusting your filters.' 
                  : 'Add your first student to get started.'}
            </p>
            {studentsError ? (
              <button
                onClick={() => queryClient.invalidateQueries({ queryKey: ['students'] })}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                Retry
              </button>
            ) : !searchTerm && !filterClass && !filterStatus ? (
              <button
                onClick={() => setShowAddModal(true)}
                className="px-4 py-2 bg-indigo-600 text-white rounded-lg hover:bg-indigo-700"
              >
                + Add Student
              </button>
            ) : null}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse">
              <thead className="bg-gray-50 border-b-2">
                <tr>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Admission #</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Name</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Class</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Gender</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Date of Birth</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Contact</th>
                  <th className="text-left py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Status</th>
                  <th className="text-right py-4 px-6 text-xs font-bold text-gray-500 uppercase tracking-wider border border-gray-200">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-200">
                {tableRows}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showAddModal && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-2xl font-bold mb-6">Add New Student</h2>

            <div className="space-y-6">
              <div className={`grid grid-cols-1 md:grid-cols-2 gap-4 ${registrationSuccess ? 'opacity-60 pointer-events-none select-none' : ''}`}>
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    First Name *
                  </label>
                  <input
                    type="text"
                    value={studentForm.firstName}
                    onChange={(e) => setStudentForm({ ...studentForm, firstName: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    required
                    autoFocus
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Last Name *
                  </label>
                  <input
                    type="text"
                    value={studentForm.lastName}
                    onChange={(e) => setStudentForm({ ...studentForm, lastName: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Admission Number
                  </label>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={studentForm.manualOverride ? studentForm.admissionNumber : admissionPreview}
                      onChange={(e) => setStudentForm({ ...studentForm, admissionNumber: e.target.value })}
                      readOnly={!studentForm.manualOverride}
                      className={`w-full px-3 py-2 border rounded-lg font-mono ${
                        studentForm.manualOverride ? 'bg-white' : 'bg-gray-50'
                      }`}
                      placeholder={admissionPreview || 'Auto-generated'}
                    />
                    {(user?.roles?.includes('Director') || user?.roles?.includes('SuperAdmin')) && (
                      <button
                        type="button"
                        onClick={() => setStudentForm({ ...studentForm, manualOverride: !studentForm.manualOverride, admissionNumber: '' })}
                        className={`px-3 py-2 rounded-lg text-sm whitespace-nowrap border ${
                          studentForm.manualOverride
                            ? 'bg-amber-100 text-amber-700 border-amber-300'
                            : 'bg-gray-100 text-gray-600 border-gray-300 hover:bg-gray-200'
                        }`}
                      >
                        {studentForm.manualOverride ? 'Auto' : 'Override'}
                      </button>
                    )}
                  </div>
                  {!studentForm.manualOverride && admissionPreview && (
                    <p className="text-xs text-green-600 mt-1">
                      ✓ Auto-generated: {admissionPreview}
                    </p>
                  )}
                  {studentForm.manualOverride && (
                    <p className="text-xs text-amber-600 mt-1">
                      ⚠ Manual override: enter a unique admission number
                    </p>
                  )}
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Examination / Candidate Number
                  </label>
                  <input
                    type="text"
                    value={studentForm.examNumber}
                    onChange={(e) => setStudentForm({ ...studentForm, examNumber: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg font-mono"
                    placeholder="e.g. ECZ-2026-0148"
                  />
                  <p className="text-xs text-gray-500 mt-1">Optional. Appears on the ID card when bound to the exam number.</p>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={studentForm.dateOfBirth}
                    onChange={(e) => setStudentForm({ ...studentForm, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Gender
                  </label>
                  <select
                    value={studentForm.gender}
                    onChange={(e) => setStudentForm({ ...studentForm, gender: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Email
                  </label>
                  <input
                    type="email"
                    value={studentForm.email}
                    onChange={(e) => setStudentForm({ ...studentForm, email: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={studentForm.phone}
                    onChange={(e) => setStudentForm({ ...studentForm, phone: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Address
                  </label>
                  <textarea
                    value={studentForm.address}
                    onChange={(e) => setStudentForm({ ...studentForm, address: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
              </div>

              <div className={`border-t pt-6 ${registrationSuccess ? 'opacity-60 pointer-events-none select-none' : ''}`}>
                <h3 className="text-lg font-semibold mb-4">Enrollment Details</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Academic Year
                    </label>
                    <select
                      value={studentForm.academicYearId}
                      onChange={(e) => setStudentForm({ ...studentForm, academicYearId: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    >
                      <option value="">Select Academic Year</option>
                      {academicYears.map((year: any) => (
                        <option key={year.id} value={year.id}>
                          {year.name} {year.isCurrent ? '(Current)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Class
                    </label>
                    <select
                      value={studentForm.classId}
                      onChange={(e) => setStudentForm({ ...studentForm, classId: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    >
                      <option value="">Select Class (Optional)</option>
                      {(classes || []).map((cls: any) => (
                        <option key={cls.id} value={cls.id}>{cls.name}</option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-4">Parent/Guardian Information</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent/Guardian Name
                    </label>
                    <input
                      type="text"
                      value={studentForm.parentName}
                      onChange={(e) => setStudentForm({ ...studentForm, parentName: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent Phone
                    </label>
                    <input
                      type="tel"
                      value={studentForm.parentPhone}
                      onChange={(e) => setStudentForm({ ...studentForm, parentPhone: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent Email
                    </label>
                    <input
                      type="email"
                      value={studentForm.parentEmail}
                      onChange={(e) => setStudentForm({ ...studentForm, parentEmail: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>
                </div>
              </div>

              {formMessage && (
                <div className={`px-4 py-3 rounded-lg text-sm font-medium ${
                  formMessage.type === 'success'
                    ? 'bg-green-50 text-green-800 border border-green-200'
                    : 'bg-red-50 text-red-800 border-2 border-red-300'
                }`}>
                  <span className="font-semibold">{formMessage.text}</span>
                </div>
              )}

              {registrationSuccess && (
                <div
                  ref={bannerRef}
                  className="px-4 py-4 rounded-lg bg-green-50 border-2 border-green-400 shadow-sm"
                >
                  <div className="flex items-start gap-3">
                    <span className="text-green-600 text-2xl font-bold leading-none mt-0.5">✓</span>
                    <div className="flex-1 text-sm text-green-900">
                      <p className="font-bold text-base">
                        {registrationSuccess.name} successfully registered
                        {registrationSuccess.className
                          ? ` and enrolled in ${registrationSuccess.className}`
                          : ''}
                        .
                      </p>
                      {registrationSuccess.admissionNumber && (
                        <p className="mt-1">
                          Admission No:{' '}
                          <span className="font-mono font-semibold">{registrationSuccess.admissionNumber}</span>
                        </p>
                      )}
                      {(registrationSuccess.username || registrationSuccess.password) && (
                        <p className="mt-1">
                          Student login — Username:{' '}
                          <span className="font-mono font-semibold">{registrationSuccess.username}</span>
                          {' · '}Password:{' '}
                          <span className="font-mono font-semibold">{registrationSuccess.password}</span>
                        </p>
                      )}
                      <p className="mt-2 font-medium">
                        Is the student correctly enrolled? Confirm to continue with the next student.
                      </p>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2 pl-9">
                    <button
                      onClick={resetForNextStudent}
                      className="px-4 py-2 bg-green-600 text-white rounded-lg hover:bg-green-700 font-semibold"
                    >
                      ✓ Confirmed — Register Next Student
                    </button>
                    <button
                      onClick={finishRegistrationSession}
                      className="px-4 py-2 border border-green-600 text-green-700 rounded-lg hover:bg-green-100 font-medium"
                    >
                      Done for now
                    </button>
                    <span className="ml-auto text-xs text-green-700">
                      Form resets automatically in{' '}
                      {Math.floor(successRemainingSec / 60)}:
                      {String(successRemainingSec % 60).padStart(2, '0')}
                    </span>
                  </div>
                </div>
              )}

              <div className="flex gap-3 justify-end pt-4">
                <button
                  onClick={() => (registrationSuccess ? finishRegistrationSession() : setShowAddModal(false))}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => createStudentMutation.mutate(studentForm)}
                  disabled={createStudentMutation.isPending || !studentForm.firstName || !studentForm.lastName || (studentForm.manualOverride && !studentForm.admissionNumber)}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400 disabled:cursor-not-allowed"
                >
                  {createStudentMutation.isPending ? 'Registering…' : 'Register & Enroll Student'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showEnrollmentModal && selectedStudent && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <h2 className="text-2xl font-bold mb-6">
              Enroll Student: {selectedStudent.firstName} {selectedStudent.lastName}
            </h2>

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Academic Year *
                </label>
                <select
                  value={enrollmentForm.academicYearId}
                  onChange={(e) => setEnrollmentForm({ ...enrollmentForm, academicYearId: e.target.value, termId: '' })}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="">Select Academic Year</option>
                  {academicYears.map((year: any) => (
                    <option key={year.id} value={year.id}>
                      {year.name} {year.isCurrent ? '(Current)' : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Class *
                </label>
                <select
                  value={enrollmentForm.classId}
                  onChange={(e) => setEnrollmentForm({ ...enrollmentForm, classId: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="">Select Class</option>
                  {(classes || []).map((cls: any) => (
                    <option key={cls.id} value={cls.id}>{cls.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">
                  Select Term
                </label>
                <select
                  value={enrollmentForm.termId}
                  onChange={(e) => setEnrollmentForm({ ...enrollmentForm, termId: e.target.value })}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="">Select Term (Optional)</option>
                  <TermOptions terms={terms} academicYearId={enrollmentForm.academicYearId} />
                </select>
              </div>

              {enrollmentFormMessage && (
                <div className={`rounded-lg border px-4 py-3 text-sm font-medium ${enrollmentFormMessage.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>
                  {enrollmentFormMessage.text}
                </div>
              )}

              <div className="flex gap-3 justify-end pt-4">
                <button
                  onClick={closeEnrollment}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  {enrollmentFormMessage?.type === 'success' ? 'Done for now' : 'Cancel'}
                </button>
                {enrollmentFormMessage?.type === 'success' && returnToRegistration && (
                  <button
                    onClick={() => { closeEnrollment(); setShowAddModal(true); resetForNextStudent(); }}
                    className="px-4 py-2 rounded-lg bg-green-600 text-white hover:bg-green-700"
                  >
                    Continue registration
                  </button>
                )}
                {enrollmentFormMessage?.type !== 'success' && <button
                  onClick={() => {
                    if (!enrollmentForm.classId || !enrollmentForm.academicYearId) {
                      setMessage({ type: 'error', text: 'Please select a class and academic year' });
                      return;
                    }
                    enrollStudentMutation.mutate({
                      studentId: selectedStudent.id,
                      classId: enrollmentForm.classId,
                      academicYearId: enrollmentForm.academicYearId,
                      termId: enrollmentForm.termId || undefined,
                    });
                  }}
                  disabled={!enrollmentForm.classId || !enrollmentForm.academicYearId || enrollStudentMutation.isPending}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400"
                >
                  {enrollStudentMutation.isPending ? 'Enrolling...' : 'Enroll Student'}
                </button>}
              </div>
            </div>
          </div>
        </div>
      )}

      {showViewModal && selectedStudent && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-md max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start mb-6">
              <h2 className="text-2xl font-bold">
                Student Details
              </h2>
              <button
                onClick={() => { setShowViewModal(false); setSelectedStudent(null); }}
                className="text-gray-400 hover:text-gray-600 text-2xl leading-none"
              >
                ✕
              </button>
            </div>

            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-500">First Name</label>
                  <p className="mt-1 font-medium">{selectedStudent.firstName}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Last Name</label>
                  <p className="mt-1 font-medium">{selectedStudent.lastName}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Admission Number</label>
                  <p className="mt-1 font-medium font-mono">{selectedStudent.admissionNumber}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Examination / Candidate Number</label>
                  <p className="mt-1 font-medium font-mono">{selectedStudent.examNumber || '-'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Gender</label>
                  <p className="mt-1 font-medium">{selectedStudent.gender || '-'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Date of Birth</label>
                  <p className="mt-1 font-medium">
                    {selectedStudent.dateOfBirth ? new Date(selectedStudent.dateOfBirth).toLocaleDateString() : '-'}
                  </p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Email</label>
                  <p className="mt-1 font-medium">{selectedStudent.email || '-'}</p>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-500">Phone</label>
                  <p className="mt-1 font-medium">{selectedStudent.phone || '-'}</p>
                </div>
                <div className="col-span-2">
                  <label className="block text-sm font-medium text-gray-500">Address</label>
                  <p className="mt-1 font-medium">{selectedStudent.address || '-'}</p>
                </div>
              </div>

              <div className="border-t pt-4 mt-4">
                <h3 className="text-lg font-semibold mb-3">Parent/Guardian Information</h3>
                {selectedStudent.parents?.length > 0 ? (
                  <div className="space-y-2">
                    {selectedStudent.parents.map((sp: any) => (
                      <div key={sp.parentId} className="bg-pink-50 p-3 rounded-lg">
                        <p className="font-medium">{sp.parent?.firstName} {sp.parent?.lastName}</p>
                        <p className="text-sm text-gray-600">{sp.parent?.email}</p>
                        {sp.parent?.phone && <p className="text-sm text-gray-500">{sp.parent?.phone}</p>}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <label className="block text-sm font-medium text-gray-500">Name</label>
                      <p className="mt-1 font-medium">{selectedStudent.parentName || '-'}</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-500">Phone</label>
                      <p className="mt-1 font-medium">{selectedStudent.parentPhone || '-'}</p>
                    </div>
                    <div>
                      <label className="block text-sm font-medium text-gray-500">Email</label>
                      <p className="mt-1 font-medium">{selectedStudent.parentEmail || '-'}</p>
                    </div>
                  </div>
                )}
              </div>

              {(() => {
                const allEnrollments = viewStudentData?.enrollments || selectedStudent.enrollments || [];
                if (allEnrollments.length === 0) return null;
                return (
                <div className="border-t pt-4 mt-4">
                  <h3 className="text-lg font-semibold mb-3">Enrollments</h3>
                  <div className="space-y-2">
                    {allEnrollments.map((enrollment: any) => (
                      <div key={enrollment.id} className="bg-gray-50 p-3 rounded-lg">
                        <div className="flex justify-between items-center gap-2">
                          <span className="font-medium">{enrollment.class?.name}</span>
                          <div className="flex items-center gap-2">
                            <span className={`px-2 py-1 rounded text-xs ${
                              enrollment.status === 'ACTIVE' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800'
                            }`}>
                              {enrollment.status}
                            </span>
                            <button
                              onClick={() => {
                                if (confirm(`Remove ${selectedStudent.firstName} ${selectedStudent.lastName} from ${enrollment.class?.name}? The class register will be re-sequenced automatically.`)) {
                                  removeFromClassMutation.mutate(enrollment.id);
                                }
                              }}
                              disabled={pendingRemoveId === enrollment.id}
                              className="px-2 py-1 rounded text-xs font-medium bg-orange-50 text-orange-600 hover:bg-orange-100 disabled:opacity-50 disabled:cursor-not-allowed"
                            >
                              {pendingRemoveId === enrollment.id ? (
                                <span className="inline-flex items-center gap-1">
                                  <span className="inline-block w-3 h-3 border-2 border-orange-300 border-t-orange-600 rounded-full animate-spin"></span>
                                  Removing...
                                </span>
                              ) : 'Remove'}
                            </button>
                          </div>
                        </div>
                        <p className="text-sm text-gray-500">{enrollment.academicYear?.name}</p>
                      </div>
                    ))}
                  </div>
                </div>
                );
              })()}

              <div className="flex justify-end pt-4">
                <button
                  onClick={() => {
                    setShowViewModal(false);
                    setSelectedStudent(null);
                  }}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showLinkParentModal && selectedStudent && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-lg max-h-[90vh] overflow-y-auto">
            <div className="flex justify-between items-start mb-6">
              <div>
                <h2 className="text-2xl font-bold">Link Parent</h2>
                <p className="text-gray-600 text-sm mt-1">{selectedStudent.firstName} {selectedStudent.lastName}</p>
              </div>
              <button onClick={() => { setShowLinkParentModal(false); setSelectedParentId(''); }} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>

            <div className="space-y-4">
              {(selectedStudent as any).parents?.length > 0 && (
                <div className="bg-pink-50 border border-pink-200 rounded-lg p-4">
                  <h4 className="font-semibold text-pink-800 mb-2">Currently Linked Parents</h4>
                  <div className="space-y-2">
                    {(selectedStudent as any).parents.map((sp: any) => (
                      <div key={sp.parentId} className="flex items-center justify-between bg-white p-2 rounded">
                        <span className="text-sm">{sp.parent?.firstName} {sp.parent?.lastName} ({sp.parent?.email})</span>
                        <button
                          onClick={() => { if (confirm('Unlink this parent?')) { unlinkParentMutation.mutate({ parentId: sp.parentId, studentId: selectedStudent.id }); } }}
                          disabled={unlinkParentMutation.isPending}
                          className="text-red-500 hover:text-red-700 text-xs disabled:opacity-50 disabled:cursor-not-allowed"
                        >
                          {unlinkParentMutation.isPending ? 'Unlinking...' : 'Unlink'}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Search Parent</label>
                <input
                  type="text"
                  value={linkParentSearch}
                  onChange={(e) => setLinkParentSearch(e.target.value)}
                  placeholder="Type parent name, email, or phone..."
                  className="w-full px-3 py-2 border rounded-lg"
                />
              </div>

              <div className="max-h-60 overflow-y-auto border rounded-lg divide-y">
                {(parentsData?.length ?? 0) > 0 ? (parentsData ?? [])
                  .filter((p: any) => !(selectedStudent as any).parents?.some((sp: any) => sp.parentId === p.id))
                  .map((parent: any) => (
                    <div
                      key={parent.id}
                      onClick={() => setSelectedParentId(parent.id)}
                      className={`p-3 cursor-pointer hover:bg-gray-50 flex items-center gap-3 ${
                        selectedParentId === parent.id ? 'bg-pink-50 border-l-4 border-pink-500' : ''
                      }`}
                    >
                      <div className="w-8 h-8 rounded-full bg-gradient-to-br from-pink-400 to-pink-600 flex items-center justify-center text-white font-bold text-xs">
                        {parent.firstName?.[0]}{parent.lastName?.[0]}
                      </div>
                      <div className="flex-1">
                        <div className="font-medium text-sm">{parent.firstName} {parent.lastName}</div>
                        <div className="text-xs text-gray-500">{parent.email} {parent.phone && `• ${parent.phone}`}</div>
                      </div>
                      {selectedParentId === parent.id && <span className="text-pink-600 text-sm font-medium">Selected</span>}
                    </div>
                  )) : linkParentSearch ? (
                  <div className="p-6 text-center text-gray-500 text-sm">
                    <p>No parents found matching "{linkParentSearch}"</p>
                    <p className="mt-1">Go to <a href="/dashboard/parents" className="text-pink-600 underline">Parents Management</a> to register a new parent.</p>
                  </div>
                ) : (
                  <div className="p-6 text-center text-gray-500 text-sm">
                    <p>Type a name, email, or phone to search for a parent.</p>
                  </div>
                )}
              </div>
            </div>

            <div className="flex gap-3 justify-end pt-6">
              <button onClick={() => { setShowLinkParentModal(false); setSelectedParentId(''); }} className="px-4 py-2 border rounded-lg hover:bg-gray-50">Cancel</button>
              <button
                onClick={() => {
                  if (!selectedParentId) { setMessage({ type: 'error', text: 'Select a parent' }); return; }
                  linkParentMutation.mutate({ parentId: selectedParentId, studentId: selectedStudent.id });
                }}
                disabled={!selectedParentId || linkParentMutation.isPending}
                className="px-4 py-2 bg-pink-600 text-white rounded-lg hover:bg-pink-700 disabled:bg-gray-400"
              >
                {linkParentMutation.isPending ? 'Linking...' : 'Link Parent'}
              </button>
            </div>
          </div>
        </div>
      )}

      {showEditModal && selectedStudent && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-4xl max-h-[90vh] overflow-y-auto">
            <h2 className="text-2xl font-bold mb-6">
              Edit Student: {selectedStudent.firstName} {selectedStudent.lastName}
            </h2>

            {editStatus && (
              <div className={`mb-4 px-4 py-3 rounded-lg text-sm font-medium ${
                editStatus.type === 'success'
                  ? 'bg-green-50 text-green-800 border border-green-200'
                  : 'bg-red-50 text-red-800 border-2 border-red-300'
              }`}>
                <span className="font-semibold">
                  {editStatus.type === 'success' ? '✓ ' : '✕ '}{editStatus.text}
                </span>
              </div>
            )}

            <div className="space-y-6">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    First Name *
                  </label>
                  <input
                    type="text"
                    ref={firstNameInputRef}
                    value={editForm.firstName}
                    onChange={(e) => setEditForm({ ...editForm, firstName: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Last Name *
                  </label>
                  <input
                    type="text"
                    value={editForm.lastName}
                    onChange={(e) => setEditForm({ ...editForm, lastName: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Admission Number *
                  </label>
                  <input
                    type="text"
                    value={editForm.admissionNumber}
                    onChange={(e) => setEditForm({ ...editForm, admissionNumber: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                    required
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Examination / Candidate Number
                  </label>
                  <input
                    type="text"
                    value={editForm.examNumber || ''}
                    onChange={(e) => setEditForm({ ...editForm, examNumber: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg font-mono"
                    placeholder="e.g. ECZ-2026-0148"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Date of Birth
                  </label>
                  <input
                    type="date"
                    value={editForm.dateOfBirth}
                    onChange={(e) => setEditForm({ ...editForm, dateOfBirth: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Gender
                  </label>
                  <select
                    value={editForm.gender}
                    onChange={(e) => setEditForm({ ...editForm, gender: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  >
                    <option value="">Select Gender</option>
                    <option value="Male">Male</option>
                    <option value="Female">Female</option>
                  </select>
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Email
                  </label>
                  <input
                    type="email"
                    value={editForm.email}
                    onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={editForm.phone}
                    onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>

                <div className="md:col-span-2">
                  <label className="block text-sm font-medium text-gray-700 mb-2">
                    Address
                  </label>
                  <textarea
                    value={editForm.address}
                    onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                    rows={2}
                    className="w-full px-3 py-2 border rounded-lg"
                  />
                </div>
              </div>

              <div className="border-t pt-6">
                <h3 className="text-lg font-semibold mb-4">Parent/Guardian Information</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent/Guardian Name
                    </label>
                    <input
                      type="text"
                      value={editForm.parentName}
                      onChange={(e) => setEditForm({ ...editForm, parentName: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent Phone
                    </label>
                    <input
                      type="tel"
                      value={editForm.parentPhone}
                      onChange={(e) => setEditForm({ ...editForm, parentPhone: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-700 mb-2">
                      Parent Email
                    </label>
                    <input
                      type="email"
                      value={editForm.parentEmail}
                      onChange={(e) => setEditForm({ ...editForm, parentEmail: e.target.value })}
                      className="w-full px-3 py-2 border rounded-lg"
                    />
                  </div>
                </div>
              </div>

              <div className="flex gap-3 justify-end pt-4">
<button
                  onClick={() => {
                    setEditStatus(null);
                    setShowEditModal(false);
                    setSelectedStudent(null);
                    setEditForm({
                      firstName: '',
                      lastName: '',
                      admissionNumber: '',
                      examNumber: '',
                      dateOfBirth: '',
                      gender: '',
                      email: '',
                      phone: '',
                      address: '',
                      parentName: '',
                      parentPhone: '',
                      parentEmail: '',
                    });
                  }}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                             setEditStatus(null);
                             const cleanData = {
                              firstName: editForm.firstName,
                              lastName: editForm.lastName,
                              admissionNumber: editForm.admissionNumber,
                              examNumber: editForm.examNumber?.trim() || undefined,
                              dateOfBirth: editForm.dateOfBirth,
                              gender: editForm.gender,
                              parentName: editForm.parentName || undefined,
                              parentPhone: editForm.parentPhone || undefined,
                              parentEmail: editForm.parentEmail || undefined,
                            };
                            updateStudentMutation.mutate({ id: selectedStudent.id, data: cleanData });
                          }}
                  disabled={!editForm.firstName || !editForm.lastName || !editForm.admissionNumber || updateStudentMutation.isPending}
                  className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 disabled:bg-gray-400"
                >
                  {updateStudentMutation.isPending ? 'Saving...' : 'Save Changes'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {statusModalStudent && (
        <div className="fixed inset-0 bg-gray-600 flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-lg p-6 w-full max-w-md">
            <div className="flex justify-between items-start mb-6">
              <div>
                <h2 className="text-2xl font-bold">Change Status</h2>
                <p className="text-gray-600 text-sm mt-1">
                  {statusModalStudent.firstName} {statusModalStudent.lastName}
                  {statusModalStudent.admissionNumber ? ` (${statusModalStudent.admissionNumber})` : ''}
                </p>
              </div>
              <button onClick={() => { setStatusModalStudent(null); setStatusModalMessage(null); }} className="text-gray-400 hover:text-gray-600">✕</button>
            </div>

            {statusModalMessage && (
              <div className={`mb-4 rounded-lg border px-3 py-2 text-sm ${statusModalMessage.type === 'success' ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`} role="alert">
                {statusModalMessage.text}
              </div>
            )}

            <div className="space-y-4">
              <div>
                <label className="block text-sm font-medium text-gray-700 mb-2">Status</label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value)}
                  className="w-full px-3 py-2 border rounded-lg"
                >
                  <option value="ACTIVE">Active</option>
                  <option value="INACTIVE">Inactive</option>
                  <option value="TRANSFERRED">Transferred</option>
                  <option value="GRADUATED">Graduated</option>
                  <option value="WITHDRAWN">Withdrawn</option>
                  <option value="SUSPENDED">Suspended</option>
                  <option value="DECEASED">Deceased</option>
                </select>
              </div>

              {newStatus !== 'ACTIVE' && (
                <div className="bg-amber-50 border border-amber-200 rounded-lg p-3 text-xs text-amber-800">
                  Setting a non-ACTIVE status deactivates the student's enrollment and excludes them from exams,
                  school assessments, analytics, rankings and results.
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  onClick={() => { setStatusModalStudent(null); setStatusModalMessage(null); }}
                  className="px-4 py-2 border rounded-lg hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  onClick={() => {
                    if (statusModalStudent.status !== newStatus && confirm(`Change ${statusModalStudent.firstName} ${statusModalStudent.lastName}'s status to ${newStatus.replace('_', ' ').toLowerCase()}?`)) {
                      changeStatusMutation.mutate({ id: statusModalStudent.id, status: newStatus });
                    }
                  }}
                  disabled={changeStatusMutation.isPending}
                  className="px-4 py-2 bg-purple-600 text-white rounded-lg hover:bg-purple-700 disabled:bg-gray-400"
                >
                  {changeStatusMutation.isPending ? 'Saving...' : 'Save Status'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
