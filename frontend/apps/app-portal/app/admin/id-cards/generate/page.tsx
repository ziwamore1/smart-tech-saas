'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, classApi, getApiErrorMessage, idCardApi, schoolApi, studentPhotoApi } from '@/lib/api';
import type { IdCardTemplate } from '@/lib/id-cards/types';
import type { StudentCardData } from '@/lib/id-cards/bindings';
import { buildBrandedCardData } from '@/lib/id-cards/bindings';
import { TemplateThumbnail } from '@/components/id-cards/TemplateThumbnail';

type Student = {
  id: string;
  firstName: string;
  lastName: string;
  admissionNumber: string;
  examNumber?: string | null;
  classId?: string | null;
  className?: string | null;
  photoUrl?: string | null;
};

type SchoolClass = { id: string; name: string; totalStudents?: number };
type PreviewStudent = StudentCardData & { id: string; fullName: string; idNumber: string; className?: string; photoUrl?: string | null };

function unwrap<T>(response: { data?: unknown }): T | null {
  let value: any = response.data;
  for (let index = 0; index < 3 && value?.data !== undefined; index += 1) value = value.data;
  return value as T;
}

function unwrapList<T>(response: { data?: unknown }): T[] {
  const value: any = unwrap(response);
  if (Array.isArray(value)) return value;
  if (value && Array.isArray(value.data)) return value.data;
  if (value && Array.isArray(value.items)) return value.items;
  return [];
}

export default function GenerateCardsPage() {
  const router = useRouter();
  const photoInputRef = useRef<HTMLInputElement>(null);
  const [templates, setTemplates] = useState<IdCardTemplate[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [classId, setClassId] = useState('');
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [focusedStudentId, setFocusedStudentId] = useState('');
  const [brandingData, setBrandingData] = useState<StudentCardData | undefined>();
  const [previewStudents, setPreviewStudents] = useState<PreviewStudent[]>([]);
  const [photoStudentId, setPhotoStudentId] = useState('');
  const [search, setSearch] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [photoUploading, setPhotoUploading] = useState(false);
  const [photoRevision, setPhotoRevision] = useState(0);

  useEffect(() => {
    let active = true;
    Promise.all([idCardApi.listTemplates(), classApi.getAll(), fetchStudents(), schoolApi.getBranding().catch(() => null)])
      .then(([templatesResponse, classesResponse, nextStudents, brandingResponse]) => {
        if (!active) return;
        const nextTemplates = unwrapList<IdCardTemplate>(templatesResponse);
        const nextClasses = unwrapList<SchoolClass>(classesResponse);
        setTemplates(nextTemplates);
        setClasses(nextClasses);
        setStudents(nextStudents);
        setTemplateId(nextTemplates[0]?.id || '');
        setSelectedIds(nextStudents[0] ? [nextStudents[0].id] : []);
        setFocusedStudentId(nextStudents[0]?.id || '');
        const branding = brandingResponse ? unwrap<any>(brandingResponse) : null;
        if (branding) setBrandingData(buildBrandedCardData(branding));
      })
      .catch((err) => active && setError(getApiErrorMessage(err, 'Unable to load templates, classes or students.')))
      .finally(() => active && setLoading(false));
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!classId) return;
    let active = true;
    fetchStudents(classId).then((nextStudents) => {
      if (!active) return;
      setStudents(nextStudents);
      setSelectedIds(nextStudents[0] ? [nextStudents[0].id] : []);
      setFocusedStudentId(nextStudents[0]?.id || '');
    }).catch(() => active && setError('Unable to load students for this class.'));
    return () => { active = false; };
  }, [classId]);

  useEffect(() => {
    if (!templateId || selectedIds.length === 0) {
      setPreviewStudents([]);
      return;
    }
    let active = true;
    setPreviewLoading(true);
    idCardApi.previewBulk({ templateId, studentIds: selectedIds })
      .then((response) => {
        if (!active) return;
        const payload = unwrap<{ students?: PreviewStudent[] }>(response);
        setPreviewStudents(payload?.students || []);
      })
      .catch(() => active && setPreviewStudents([]))
      .finally(() => active && setPreviewLoading(false));
    return () => { active = false; };
  }, [templateId, selectedIds, photoRevision]);

  const selectedTemplate = templates.find((template) => template.id === templateId);
  const selectedStudents = useMemo(() => students.filter((student) => selectedIds.includes(student.id)), [students, selectedIds]);
  const visibleStudents = useMemo(() => {
    const query = search.trim().toLowerCase();
    if (!query) return students;
    return students.filter((student) => `${student.firstName} ${student.lastName} ${student.admissionNumber} ${student.className || ''}`.toLowerCase().includes(query));
  }, [students, search]);
  const focusedStudent = selectedStudents.find((student) => student.id === focusedStudentId) || selectedStudents[0];
  const focusedCard = previewStudents.find((student) => student.id === focusedStudent?.id);
  const printReady = selectedIds.length > 0 && previewStudents.length === selectedIds.length && previewStudents.every((student) => Boolean(student.student?.photo && student.student?.verificationUrl));

  const fallbackCard = (student?: Student): StudentCardData | undefined => {
    if (!student) return brandingData;
    const base = brandingData ?? buildBrandedCardData({ name: '' });
    return base ? {
      ...base,
      student: {
        ...base.student,
        fullName: `${student.firstName} ${student.lastName}`,
        idNumber: student.admissionNumber,
        examNumber: student.examNumber || '',
        className: student.className || '',
        course: student.className || '',
        photo: student.photoUrl || null,
      },
      guardian: undefined,
    } : undefined;
  };

  const toggleStudent = (studentId: string) => {
    setSelectedIds((current) => {
      if (current.includes(studentId)) {
        const next = current.filter((id) => id !== studentId);
        if (focusedStudentId === studentId) setFocusedStudentId(next[0] || '');
        return next;
      }
      setFocusedStudentId((currentFocused) => currentFocused || studentId);
      return [...current, studentId];
    });
  };

  const selectVisible = () => {
    const visibleIds = visibleStudents.map((student) => student.id);
    setSelectedIds((current) => [...new Set([...current, ...visibleIds])]);
    setFocusedStudentId((current) => current || visibleIds[0] || '');
  };

  const clearSelection = () => {
    setSelectedIds([]);
    setFocusedStudentId('');
  };

  const replacePhoto = (studentId: string) => {
    setPhotoStudentId(studentId);
    photoInputRef.current?.click();
  };

  const uploadPhoto = async (file?: File) => {
    if (!file || !photoStudentId) return;
    setPhotoUploading(true);
    setError('');
    try {
      await studentPhotoApi.upload(photoStudentId, file);
      setStudents((current) => current.map((student) => student.id === photoStudentId ? { ...student, photoUrl: URL.createObjectURL(file) } : student));
      setMessage('Student photo updated. The same photo is now used by class lists, attendance, reports and ID cards.');
      setPhotoRevision((value) => value + 1);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not update the student photo.'));
    } finally {
      setPhotoUploading(false);
      if (photoInputRef.current) photoInputRef.current.value = '';
    }
  };

  const generate = async () => {
    if (!templateId || selectedIds.length === 0 || !printReady || generating) return;
    setGenerating(true);
    setError('');
    setMessage('');
    try {
      const response = await idCardApi.generate({ templateId, studentIds: selectedIds, layout: 'front-back' });
      const result = unwrap<{ pdfBase64?: string; fileName?: string }>(response);
      if (result?.pdfBase64) {
        const link = document.createElement('a');
        link.href = `data:application/pdf;base64,${result.pdfBase64}`;
        link.download = result.fileName || 'student-id-cards.pdf';
        link.click();
      }
      setMessage(`${selectedIds.length} ID card${selectedIds.length === 1 ? '' : 's'} generated and downloaded.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not generate the ID card PDF.'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <main className="id-card-generate-page" style={{ maxWidth: 1280, margin: '0 auto', padding: 'clamp(20px, 4vw, 36px) clamp(14px, 4vw, 24px)' }}>
      <style>{`.id-card-generate-layout{display:grid;grid-template-columns:minmax(280px,360px) minmax(0,1fr);gap:24px;margin-top:24px;align-items:start}.id-card-generate-layout>div,.id-card-batch-grid>div{min-width:0}.id-card-batch-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(250px,1fr));gap:18px}.id-card-generate-button{width:100%}@media(max-width:760px){.id-card-generate-layout{grid-template-columns:minmax(0,1fr);gap:16px}.id-card-batch-grid{grid-template-columns:minmax(0,1fr);gap:16px}.id-card-generate-page h1{font-size:clamp(28px,8vw,36px);line-height:1.05}.id-card-generate-page select,.id-card-generate-page input{max-width:100%;font-size:16px}.id-card-generate-page section{padding:16px!important}.id-card-generate-page .id-card-preview-header{align-items:flex-start;flex-wrap:wrap}.id-card-generate-page .id-card-preview-header button{width:100%}}`}</style>
      <button onClick={() => router.push('/admin/id-cards')} style={{ border: 0, background: 'transparent', color: '#356080', cursor: 'pointer' }}>Back to hub</button>
      <p className="eyebrow" style={{ marginTop: 30 }}>Issue student identities</p>
      <h1>Generate ID cards</h1>
       <p style={{ color: '#718096' }}>Choose a class, select students, replace photos safely from the preview, click any non-photo area to inspect the reverse, and review the verified batch before downloading.</p>
      <input ref={photoInputRef} type="file" accept="image/*" hidden onChange={(event) => void uploadPhoto(event.target.files?.[0])} />

      {loading ? <p style={{ marginTop: 24 }}>Loading templates, classes and students...</p> : (
        <>
          <section className="id-card-generate-layout">
            <div style={{ background: '#fff', padding: 20, border: '1px solid #e2e8f0', borderRadius: 16, display: 'grid', gap: 14 }}>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontWeight: 600 }}>ID card design</span>
                <select value={templateId} onChange={(event) => setTemplateId(event.target.value)} style={{ padding: 10, border: '1px solid #cbd5e1', borderRadius: 8 }}>
                  {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                </select>
              </label>
              <label style={{ display: 'grid', gap: 6 }}>
                <span style={{ fontWeight: 600 }}>Class</span>
                <select value={classId} onChange={(event) => setClassId(event.target.value)} style={{ padding: 10, border: '1px solid #cbd5e1', borderRadius: 8 }}>
                  <option value="">All classes</option>
                  {classes.map((schoolClass) => <option key={schoolClass.id} value={schoolClass.id}>{schoolClass.name}{schoolClass.totalStudents != null ? ` (${schoolClass.totalStudents})` : ''}</option>)}
                </select>
              </label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Find a student" style={{ minWidth: 0, flex: 1, padding: 10, border: '1px solid #cbd5e1', borderRadius: 8 }} />
                <button type="button" onClick={selectVisible} style={{ padding: '8px 10px', borderRadius: 8, border: '1px solid #cbd5e1', background: '#f8fafc', fontWeight: 700, fontSize: 12 }}>Select shown</button>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: '#64748b', fontSize: 12 }}>
                <span>{selectedIds.length} selected</span>
                <button type="button" onClick={clearSelection} style={{ border: 0, background: 'transparent', color: '#b42318', cursor: 'pointer' }}>Clear</button>
              </div>
              <div style={{ maxHeight: 420, overflowY: 'auto', display: 'grid', gap: 6 }}>
                {visibleStudents.map((student) => {
                  const selected = selectedIds.includes(student.id);
                  return (
                    <label key={student.id} style={{ display: 'flex', alignItems: 'center', gap: 10, padding: 9, borderRadius: 10, border: `1px solid ${selected ? '#7aa7c7' : '#e2e8f0'}`, background: selected ? '#eef7fc' : '#fff', cursor: 'pointer' }}>
                      <input type="checkbox" checked={selected} onChange={() => toggleStudent(student.id)} />
                      {student.photoUrl ? <img src={student.photoUrl} alt="" style={{ width: 34, height: 34, borderRadius: '50%', objectFit: 'cover' }} /> : <span style={{ width: 34, height: 34, borderRadius: '50%', background: '#dbe7f2', display: 'grid', placeItems: 'center', fontSize: 11, fontWeight: 800 }}>{student.firstName[0]}{student.lastName[0]}</span>}
                      <span style={{ minWidth: 0, display: 'grid' }}>
                        <span style={{ fontWeight: 700, fontSize: 13 }}>{student.firstName} {student.lastName}</span>
                        <span style={{ color: '#64748b', fontSize: 11 }}>{student.admissionNumber} · {student.className || 'Class not assigned'}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
              {error && <p role="alert" style={{ color: '#b91c1c', margin: 0 }}>{error}</p>}
              {message && <p role="status" style={{ color: '#047857', margin: 0 }}>{message}</p>}
              <button className="id-card-generate-button" type="button" onClick={() => void generate()} disabled={!templateId || selectedIds.length === 0 || !printReady || generating} style={{ padding: '11px 16px', borderRadius: 8, border: 0, background: '#124a78', color: '#fff', fontWeight: 700, cursor: generating ? 'wait' : 'pointer', opacity: generating || !printReady ? 0.7 : 1 }}>
                {generating ? 'Generating duplex PDF...' : `Generate ${selectedIds.length || ''} verified card${selectedIds.length === 1 ? '' : 's'} and download`}
              </button>
              <p style={{ color: '#64748b', fontSize: 11, lineHeight: 1.5, margin: 0 }}>Print at 100% scale on A4, duplex, flip on the long edge. Front and reverse sheets use matching positions for accurate trimming and card alignment.</p>
            </div>

            <div style={{ background: '#f8fafc', padding: 20, border: '1px solid #e2e8f0', borderRadius: 16 }}>
              <div className="id-card-preview-header" style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 14 }}>
                <div><p className="eyebrow" style={{ margin: 0 }}>Live preview</p><p style={{ margin: '4px 0 0', color: '#64748b', fontSize: 12 }}>{focusedStudent ? `${focusedStudent.firstName} ${focusedStudent.lastName} · ${focusedStudent.className || 'Class not assigned'}` : 'Select a student'}</p></div>
                {focusedStudent && <button type="button" onClick={() => replacePhoto(focusedStudent.id)} disabled={photoUploading} style={{ border: '1px solid #7aa7c7', color: '#124a78', background: '#fff', borderRadius: 8, padding: '8px 10px', fontSize: 12, fontWeight: 700 }}>{photoUploading ? 'Uploading...' : 'Replace photo'}</button>}
              </div>
              {selectedTemplate && focusedStudent ? <TemplateThumbnail design={selectedTemplate.designJson} data={focusedCard || fallbackCard(focusedStudent)} onStudentPhotoClick={() => replacePhoto(focusedStudent.id)} /> : <p style={{ color: '#64748b' }}>Select at least one student to preview.</p>}
              {previewLoading && <p style={{ color: '#64748b', fontSize: 12, marginBottom: 0 }}>Calculating class, validity and card data...</p>}
               {focusedStudent && <p style={{ color: '#64748b', fontSize: 12, marginBottom: 0 }}>Click the card to switch between front and reverse. Click only the student photo placeholder to attach or replace the passport photo.</p>}
            </div>
          </section>

          {selectedTemplate && previewStudents.length > 0 && (
            <section style={{ marginTop: 24, background: '#fff', padding: 20, border: '1px solid #e2e8f0', borderRadius: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', marginBottom: 16 }}>
                <div><p className="eyebrow" style={{ margin: 0 }}>Bulk live preview</p><h2 style={{ margin: '5px 0 0', fontSize: 20 }}>Publisher-style batch view</h2></div>
                <span style={{ color: '#64748b', fontSize: 12 }}>{previewStudents.length} card{previewStudents.length === 1 ? '' : 's'} selected</span>
              </div>
              <div className="id-card-batch-grid">
                 {previewStudents.map((student) => <div key={student.id} style={{ display: 'grid', gap: 8 }}><TemplateThumbnail design={selectedTemplate.designJson} data={student} showToggle={false} onStudentPhotoClick={() => replacePhoto(student.id)} /><div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, fontSize: 12 }}><strong>{student.fullName}</strong><button type="button" onClick={() => { setFocusedStudentId(student.id); replacePhoto(student.id); }} style={{ border: 0, background: 'transparent', color: '#124a78', fontWeight: 700, cursor: 'pointer' }}>Photo</button></div><span style={{ color: '#64748b', fontSize: 11 }}>{student.className || 'Class not assigned'} · {student.idNumber}</span></div>)}
               </div>
               {!printReady && <p role="status" style={{ color: '#9a6700', fontSize: 12, marginBottom: 0 }}>Printing is locked until every selected student has a verified active record, a passport photo, and a verification QR.</p>}
             </section>
          )}
        </>
      )}
    </main>
  );

  async function fetchStudents(selectedClassId?: string): Promise<Student[]> {
    const response = await api.get('/student', { params: { limit: 1000, ...(selectedClassId ? { classId: selectedClassId } : {}) } });
    return unwrapList<Student>(response);
  }
}
