'use client';

import { useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import { api, getApiErrorMessage, idCardApi, schoolApi } from '@/lib/api';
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
  className?: string | null;
  photoUrl?: string | null;
};

function unwrapList<T>(response: { data?: unknown }, nestedKey: 'data' | 'items' = 'data'): T[] {
  const payload = (response.data as { data?: unknown })?.data ?? response.data;
  if (Array.isArray(payload)) return payload as T[];
  if (payload && typeof payload === 'object') {
    const record = payload as Record<string, unknown>;
    if (Array.isArray(record[nestedKey])) return record[nestedKey] as T[];
    if (Array.isArray(record.data)) return record.data as T[];
    if (Array.isArray(record.items)) return record.items as T[];
  }
  return [];
}

export default function GenerateCardsPage() {
  const router = useRouter();
  const [templates, setTemplates] = useState<IdCardTemplate[]>([]);
  const [students, setStudents] = useState<Student[]>([]);
  const [templateId, setTemplateId] = useState('');
  const [studentId, setStudentId] = useState('');
  const [brandingData, setBrandingData] = useState<StudentCardData | undefined>(undefined);
  const [previewData, setPreviewData] = useState<StudentCardData | undefined>(undefined);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [generating, setGenerating] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      idCardApi.listTemplates(),
      fetchStudents(),
      schoolApi.getBranding().catch(() => null),
    ])
      .then(([templatesResponse, nextStudents, brandingResponse]) => {
        if (!active) return;
        const nextTemplates = unwrapList<IdCardTemplate>(templatesResponse, 'data');
        setTemplates(nextTemplates);
        setStudents(nextStudents);
        setTemplateId(nextTemplates[0]?.id || '');
        setStudentId(nextStudents[0]?.id || '');
        if (brandingResponse) {
          const branding = brandingResponse.data?.data ?? brandingResponse.data;
          setBrandingData(buildBrandedCardData(branding));
        }
      })
      .catch(() => active && setError('Unable to load templates or students.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!templateId || !studentId) {
      setPreviewData(undefined);
      return;
    }
    let active = true;
    idCardApi
      .preview({ templateId, studentId })
      .then((response) => {
        if (!active) return;
        const payload = response.data?.data ?? response.data;
        const card = payload?.student;
        if (card) {
          setPreviewData({
            school: card.school,
            ministry: card.ministry,
            student: card.student,
            guardian: card.guardian,
          });
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [templateId, studentId]);

  const selectedTemplate = templates.find((template) => template.id === templateId);
  const selectedStudent = students.find((student) => student.id === studentId);

  const fallbackData = useMemo(() => {
    if (!selectedStudent) return brandingData;
    const base = brandingData ?? buildBrandedCardData({ name: '' });
    return {
      ...base,
      student: {
        fullName: `${selectedStudent.firstName} ${selectedStudent.lastName}`,
        idNumber: selectedStudent.admissionNumber,
        examNumber: selectedStudent.examNumber || '',
        className: selectedStudent.className || '',
        course: selectedStudent.className || '',
        photo: selectedStudent.photoUrl || null,
      },
      guardian: undefined,
    };
  }, [brandingData, selectedStudent]);

  const generate = async () => {
    if (!templateId || !studentId || generating) return;
    setGenerating(true);
    setError('');
    setMessage('');
    try {
      const response = await idCardApi.generate({ templateId, studentIds: [studentId], layout: 'front-back' });
      const result = response.data?.data ?? response.data;
      if (result?.pdfBase64) {
        const link = document.createElement('a');
        link.href = `data:application/pdf;base64,${result.pdfBase64}`;
        link.download = result.fileName || 'student-id-cards.pdf';
        link.click();
      }
      setMessage('PDF generated and downloaded.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not generate the ID card PDF.'));
    } finally {
      setGenerating(false);
    }
  };

  return (
    <main style={{ maxWidth: 1040, margin: '0 auto', padding: '36px 24px' }}>
      <button onClick={() => router.push('/admin/id-cards')} style={{ border: 0, background: 'transparent', color: '#356080', cursor: 'pointer' }}>
        Back to hub
      </button>
      <p className="eyebrow" style={{ marginTop: 30 }}>
        Issue student identities
      </p>
      <h1>Generate ID cards</h1>
      <p style={{ color: '#718096' }}>Select a design and student to preview the print-ready data set before issuing.</p>

      {loading ? (
        <p style={{ marginTop: 24 }}>Loading templates and students...</p>
      ) : (
        <section style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr) minmax(0, 1.1fr)', gap: 24, marginTop: 24, alignItems: 'start' }}>
          <div style={{ background: '#fff', padding: 20, border: '1px solid #e2e8f0', borderRadius: 16, display: 'grid', gap: 16 }}>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>ID card design</span>
              <select value={templateId} onChange={(event) => setTemplateId(event.target.value)} style={{ padding: 10, border: '1px solid #cbd5e1', borderRadius: 8 }}>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name}
                  </option>
                ))}
              </select>
            </label>
            <label style={{ display: 'grid', gap: 6 }}>
              <span style={{ fontWeight: 600 }}>Student</span>
              <select value={studentId} onChange={(event) => setStudentId(event.target.value)} style={{ padding: 10, border: '1px solid #cbd5e1', borderRadius: 8 }}>
                {students.map((student) => (
                  <option key={student.id} value={student.id}>
                    {student.firstName} {student.lastName} — {student.admissionNumber}
                    {student.examNumber ? ` (Exam ${student.examNumber})` : ''}
                  </option>
                ))}
              </select>
            </label>
            {error && <p role="alert" style={{ color: '#b91c1c', margin: 0 }}>{error}</p>}
            {message && <p role="status" style={{ color: '#047857', margin: 0 }}>{message}</p>}
            <button
              type="button"
              onClick={() => void generate()}
              disabled={!templateId || !studentId || generating}
              style={{ padding: '11px 16px', borderRadius: 8, border: 0, background: '#124a78', color: '#fff', fontWeight: 700, cursor: generating ? 'wait' : 'pointer', opacity: generating ? 0.7 : 1 }}
            >
              {generating ? 'Generating PDF...' : 'Generate and download PDF'}
            </button>
            {templates.length === 0 && <p style={{ color: '#64748b', margin: 0 }}>No templates available. Add a starter gallery from the hub first.</p>}
            {students.length === 0 && <p style={{ color: '#64748b', margin: 0 }}>No students available. Register a student first.</p>}
          </div>

          <div style={{ background: '#f8fafc', padding: 20, border: '1px solid #e2e8f0', borderRadius: 16 }}>
            <p className="eyebrow">Live preview</p>
            {selectedTemplate ? (
              <TemplateThumbnail design={selectedTemplate.designJson} data={previewData ?? fallbackData} />
            ) : (
              <p style={{ color: '#64748b' }}>Select a template to preview.</p>
            )}
            {selectedStudent && (
              <p style={{ color: '#64748b', fontSize: 13, marginTop: 14, marginBottom: 0 }}>
                Validity and examination number are calculated from the student&apos;s class and academic year.
              </p>
            )}
          </div>
        </section>
      )}
    </main>
  );

  async function fetchStudents(): Promise<Student[]> {
    const response = await api.get('/student', { params: { limit: 100 } });
    return unwrapList<Student>(response, 'data');
  }
}
