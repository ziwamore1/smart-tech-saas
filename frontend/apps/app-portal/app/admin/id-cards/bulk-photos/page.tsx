'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { classApi, getApiErrorMessage, studentPhotoApi } from '@/lib/api';
import { useQuery } from '@tanstack/react-query';

type PhotoRow = {
  fileName: string;
  studentId: string | null;
  studentName: string | null;
  admissionNumber: string | null;
  status: 'VALID' | 'ERROR';
  error?: string;
};

export default function BulkStudentPhotosPage() {
  const router = useRouter();
  const [classId, setClassId] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [rows, setRows] = useState<PhotoRow[]>([]);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'preview' | 'commit' | 'roster' | ''>('');

  const classesQuery = useQuery({
    queryKey: ['bulk-photo-classes'],
    queryFn: async () => {
      const response = await classApi.getAll();
      const value = response.data?.data || response.data || [];
      return Array.isArray(value) ? value : [];
    },
  });

  const counts = { total: rows.length, valid: rows.filter((row) => row.status === 'VALID').length, errors: rows.filter((row) => row.status === 'ERROR').length };

  const downloadRoster = async () => {
    if (!classId) return;
    setBusy('roster'); setError('');
    try {
      const response = await studentPhotoApi.roster(classId);
      const url = URL.createObjectURL(response.data);
      const link = document.createElement('a'); link.href = url; link.download = 'student-photo-roster.xlsx'; link.click(); URL.revokeObjectURL(url);
      setMessage('Roster downloaded. Name each image using the admission number shown in the workbook, then ZIP the images.');
    } catch (err) { setError(getApiErrorMessage(err, 'Could not download the class roster.')); }
    finally { setBusy(''); }
  };

  const preview = async () => {
    if (!classId || !file) { setError('Select a class and ZIP file first.'); return; }
    setBusy('preview'); setError(''); setMessage(''); setRows([]);
    try {
      const response = await studentPhotoApi.previewBulk(classId, file);
      setRows(response.data.rows || []);
      setMessage(`Preview complete: ${response.data.counts.valid} ready and ${response.data.counts.errors} with errors.`);
    } catch (err) { setError(getApiErrorMessage(err, 'Could not validate the ZIP file.')); }
    finally { setBusy(''); }
  };

  const commit = async () => {
    if (!classId || !file || counts.errors > 0 || counts.valid === 0) return;
    setBusy('commit'); setError(''); setMessage('Uploading photos and updating student records...');
    try {
      const response = await studentPhotoApi.commitBulk(classId, file);
      setMessage(`${response.data.counts.uploaded} student photos uploaded successfully. They are now available in attendance, reports, and ID cards.`);
      setRows([]); setFile(null);
      const input = document.getElementById('bulk-photo-file') as HTMLInputElement | null; if (input) input.value = '';
    } catch (err) { setError(getApiErrorMessage(err, 'Could not commit the photo upload.')); }
    finally { setBusy(''); }
  };

  return (
    <main style={{ maxWidth: 1120, margin: '0 auto', padding: '32px 18px 60px', color: '#17324d' }}>
      <button type="button" onClick={() => router.push('/dashboard')} style={{ border: 0, background: 'transparent', color: '#356080', cursor: 'pointer', padding: 0 }}>Back to dashboard</button>
      <p style={{ margin: '28px 0 8px', color: '#6b8296', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>Student identity workflow</p>
      <h1 style={{ margin: 0, fontSize: 'clamp(30px, 5vw, 46px)' }}>Bulk student photos</h1>
      <p style={{ maxWidth: 720, color: '#63798a', lineHeight: 1.6 }}>Download the class roster, name passport photos with each student&apos;s admission number, ZIP them, preview the matches, and confirm one safe upload.</p>

      <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 18, marginTop: 26 }}>
        <div style={{ padding: 22, border: '1px solid #d9e5ed', borderRadius: 16, background: '#fff' }}>
          <strong>1. Prepare the class roster</strong>
          <label style={{ display: 'grid', gap: 8, marginTop: 16 }}>
            <span style={{ fontSize: 13, fontWeight: 700 }}>Class</span>
            <select value={classId} onChange={(event) => { setClassId(event.target.value); setRows([]); }} style={{ padding: 11, border: '1px solid #c5d3dd', borderRadius: 8, fontSize: 15 }}>
              <option value="">Select a class</option>
              {(classesQuery.data || []).map((item: any) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          <button type="button" disabled={!classId || busy !== ''} onClick={() => void downloadRoster()} style={{ marginTop: 14, width: '100%', padding: 11, border: 0, borderRadius: 8, background: '#e8f2f8', color: '#124a78', fontWeight: 800, cursor: 'pointer' }}>{busy === 'roster' ? 'Preparing workbook...' : 'Download Excel roster'}</button>
        </div>

        <div style={{ padding: 22, border: '1px solid #d9e5ed', borderRadius: 16, background: '#fff' }}>
          <strong>2. Upload a ZIP of photos</strong>
          <p style={{ color: '#63798a', fontSize: 13, lineHeight: 1.5 }}>Use names such as <code>STU-001.jpg</code>. Accepted: JPG, PNG, WEBP. Maximum 5 MB per photo and 50 MB per ZIP.</p>
          <input id="bulk-photo-file" type="file" accept=".zip,application/zip" onChange={(event) => { setFile(event.target.files?.[0] || null); setRows([]); setError(''); }} style={{ width: '100%', padding: 10, border: '1px dashed #9bb3c3', borderRadius: 8 }} />
          <button type="button" disabled={!classId || !file || busy !== ''} onClick={() => void preview()} style={{ marginTop: 14, width: '100%', padding: 11, border: 0, borderRadius: 8, background: '#124a78', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>{busy === 'preview' ? 'Validating ZIP...' : 'Preview photo matches'}</button>
        </div>
      </section>

      {(message || error) && <p role={error ? 'alert' : 'status'} style={{ marginTop: 20, padding: 14, borderRadius: 10, background: error ? '#fff1f0' : '#effaf4', color: error ? '#b42318' : '#067647' }}>{error || message}</p>}

      {rows.length > 0 && <section style={{ marginTop: 24, padding: 22, border: '1px solid #d9e5ed', borderRadius: 16, background: '#fff' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div><strong>Validation results</strong><p style={{ margin: '5px 0 0', color: '#63798a', fontSize: 13 }}>{counts.valid} ready · {counts.errors} errors</p></div>
          <button type="button" disabled={counts.errors > 0 || counts.valid === 0 || busy !== ''} onClick={() => void commit()} style={{ padding: '11px 16px', border: 0, borderRadius: 8, background: counts.errors ? '#cbd5dc' : '#087443', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>{busy === 'commit' ? 'Uploading...' : 'Confirm and upload photos'}</button>
        </div>
        <div style={{ overflowX: 'auto', marginTop: 16 }}><table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}><thead><tr>{['File', 'Student', 'Admission number', 'Status'].map((heading) => <th key={heading} style={{ textAlign: 'left', padding: 10, borderBottom: '2px solid #e6eef3' }}>{heading}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.fileName}><td style={{ padding: 10, borderBottom: '1px solid #edf2f5' }}>{row.fileName}</td><td style={{ padding: 10, borderBottom: '1px solid #edf2f5' }}>{row.studentName || '-'}</td><td style={{ padding: 10, borderBottom: '1px solid #edf2f5' }}>{row.admissionNumber || '-'}</td><td style={{ padding: 10, borderBottom: '1px solid #edf2f5', color: row.status === 'VALID' ? '#087443' : '#b42318' }}>{row.status === 'VALID' ? 'Ready' : row.error}</td></tr>)}</tbody></table></div>
      </section>}
    </main>
  );
}
