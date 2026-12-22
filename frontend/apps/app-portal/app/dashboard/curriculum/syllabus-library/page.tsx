'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Archive,
  BookOpen,
  CheckCircle2,
  Download,
  Eye,
  FileText,
  Loader2,
  RefreshCw,
  ShieldCheck,
  UploadCloud,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { curriculumIntelligenceApi, getApiErrorMessage, subjectApi } from '@/lib/api';

interface SubjectOption {
  id: string;
  name: string;
  code?: string | null;
}

interface ExtractionSummary {
  rowCount: number;
  forms: Record<string, number>;
  topics: string[];
  subtopicCount: number;
  completeRows: number;
  missingActivities: number;
  missingStandards: number;
  warnings: string[];
}

interface PreviewRow {
  formNumber?: number;
  conceptCode?: string;
  topic: string;
  subtopicCode?: string;
  subtopic: string;
  competencyCode: string;
  competency: string;
  learningActivityCount: number;
  expectedStandard?: string;
  sourcePage: number;
}

interface SyllabusPreview extends ExtractionSummary {
  rows: PreviewRow[];
}

interface SyllabusDocumentItem {
  id: string;
  title: string;
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED';
  subjectId?: string | null;
  subjectName: string;
  subjectCode?: string | null;
  version?: string | null;
  fileName?: string | null;
  fileSize?: number | null;
  extraction?: ExtractionSummary | null;
  uploadedAt?: string | null;
  publishedAt?: string | null;
  archivedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

const unpack = (response: any) => response?.data?.data ?? response?.data ?? null;

const MANAGE_ROLE_KEYS = new Set([
  'superadmin',
  'director',
  'deputydirector',
  'headteacher',
  'deputyhead',
  'deputy',
  'hod',
  'headofdepartment',
]);

const normalizeRole = (role: string) => role.toLowerCase().replace(/[^a-z0-9]/g, '');

const formatBytes = (bytes?: number | null) => {
  if (!bytes) return '—';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
};

const formatDate = (value?: string | null) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString();
};

const statusClasses = (status: string) => {
  if (status === 'PUBLISHED') return 'bg-emerald-50 text-emerald-700 border-emerald-200';
  if (status === 'ARCHIVED') return 'bg-slate-100 text-slate-600 border-slate-200';
  return 'bg-amber-50 text-amber-700 border-amber-200';
};

export default function SyllabusLibraryPage() {
  const { isAuthenticated, isLoading, allRoles } = useAuth();
  const router = useRouter();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);

  const canManage = allRoles.some(role => MANAGE_ROLE_KEYS.has(normalizeRole(role)));

  const [subjects, setSubjects] = useState<SubjectOption[]>([]);
  const [documents, setDocuments] = useState<SyllabusDocumentItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [previewLoadingId, setPreviewLoadingId] = useState<string | null>(null);
  const [publishingId, setPublishingId] = useState<string | null>(null);
  const [archivingId, setArchivingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const [form, setForm] = useState({
    subjectId: '',
    title: '',
    version: '',
  });
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<SyllabusPreview | null>(null);
  const [previewDocument, setPreviewDocument] = useState<SyllabusDocumentItem | null>(null);
  const [acknowledgeWarnings, setAcknowledgeWarnings] = useState(false);

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.push('/login');
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (isAuthenticated) load();
  }, [isAuthenticated]);

  const loadDocuments = async () => {
    const response = await curriculumIntelligenceApi.getCbcSyllabi();
    const items = unpack(response);
    setDocuments(Array.isArray(items) ? items : []);
  };

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const [documentsResponse, subjectsResponse] = await Promise.all([
        curriculumIntelligenceApi.getCbcSyllabi(),
        subjectApi.getAll(),
      ]);
      const documentItems = unpack(documentsResponse);
      const subjectItems = unpack(subjectsResponse);
      setDocuments(Array.isArray(documentItems) ? documentItems : []);
      const sortedSubjects = (Array.isArray(subjectItems) ? subjectItems : [])
        .filter((subject: any) => subject?.id && subject?.name)
        .sort((left: any, right: any) => String(left.name).localeCompare(String(right.name)));
      setSubjects(sortedSubjects);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load the syllabus PDF library.'));
    } finally {
      setLoading(false);
    }
  };

  const showPreview = (nextPreview: SyllabusPreview, document: SyllabusDocumentItem | null) => {
    setPreview(nextPreview);
    setPreviewDocument(document);
    setAcknowledgeWarnings(false);
    window.setTimeout(() => previewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  };

  const handleUpload = async (event: FormEvent) => {
    event.preventDefault();
    if (!canManage) {
      setError('Only school administrators and HODs can upload syllabus PDFs.');
      return;
    }
    if (!form.subjectId) {
      setError('Select the subject for this syllabus.');
      return;
    }
    if (!file) {
      setError('Choose a PDF syllabus to upload.');
      return;
    }
    setUploading(true);
    setError('');
    setMessage('');
    try {
      const formData = new FormData();
      formData.append('file', file);
      formData.append('subjectId', form.subjectId);
      if (form.title.trim()) formData.append('title', form.title.trim());
      if (form.version.trim()) formData.append('version', form.version.trim());
      const response = await curriculumIntelligenceApi.uploadCbcSyllabus(formData);
      const payload = unpack(response);
      await loadDocuments();
      showPreview(payload.preview, payload.document);
      setMessage('PDF uploaded as a draft. Review the extraction and publish it when ready.');
      setFile(null);
      if (fileInputRef.current) fileInputRef.current.value = '';
    } catch (err) {
      setError(getApiErrorMessage(err, 'The syllabus PDF could not be uploaded.'));
    } finally {
      setUploading(false);
    }
  };

  const handleReview = async (document: SyllabusDocumentItem) => {
    setPreviewLoadingId(document.id);
    setError('');
    try {
      const response = await curriculumIntelligenceApi.getCbcSyllabusPreview(document.id);
      showPreview(unpack(response) as SyllabusPreview, document);
    } catch (err) {
      setError(getApiErrorMessage(err, 'The extraction preview could not be loaded.'));
    } finally {
      setPreviewLoadingId(null);
    }
  };

  const handlePublish = async () => {
    if (!previewDocument) return;
    if (preview?.rowCount === 0) {
      setError('This PDF has no usable syllabus rows and cannot be published.');
      return;
    }
    if (preview?.warnings?.length && !acknowledgeWarnings) {
      setError('Review and acknowledge the extraction warnings before publishing.');
      return;
    }
    setPublishingId(previewDocument.id);
    setError('');
    setMessage('');
    try {
      await curriculumIntelligenceApi.publishCbcSyllabus(previewDocument.id, {
        acknowledgeWarnings: acknowledgeWarnings || !preview?.warnings?.length,
      });
      setMessage(`Published ${previewDocument.subjectName || previewDocument.title}. AI-EXAMINOR will use this PDF for the subject.`);
      setPreview(null);
      setPreviewDocument(null);
      setAcknowledgeWarnings(false);
      await loadDocuments();
    } catch (err) {
      setError(getApiErrorMessage(err, 'The syllabus PDF could not be published.'));
    } finally {
      setPublishingId(null);
    }
  };

  const handleArchive = async (document: SyllabusDocumentItem) => {
    if (!confirm(`Archive "${document.title}"? AI-EXAMINOR will stop using this uploaded PDF.`)) return;
    setArchivingId(document.id);
    setError('');
    setMessage('');
    try {
      await curriculumIntelligenceApi.archiveCbcSyllabus(document.id);
      if (previewDocument?.id === document.id) {
        setPreview(null);
        setPreviewDocument(null);
      }
      setMessage('Syllabus PDF archived. The bundled syllabus file will be used if one exists.');
      await loadDocuments();
    } catch (err) {
      setError(getApiErrorMessage(err, 'The syllabus PDF could not be archived.'));
    } finally {
      setArchivingId(null);
    }
  };

  const handleDownload = async (document: SyllabusDocumentItem) => {
    setDownloadingId(document.id);
    setError('');
    try {
      const response = await curriculumIntelligenceApi.downloadCbcSyllabus(document.id);
      const blob = new Blob([response.data], { type: 'application/pdf' });
      const url = window.URL.createObjectURL(blob);
      const link = window.document.createElement('a');
      link.href = url;
      link.download = document.fileName || `${document.subjectName || 'syllabus'}.pdf`;
      window.document.body.appendChild(link);
      link.click();
      link.remove();
      window.URL.revokeObjectURL(url);
    } catch (err) {
      setError(getApiErrorMessage(err, 'The syllabus PDF could not be downloaded.'));
    } finally {
      setDownloadingId(null);
    }
  };

  const selectedSubject = subjects.find(subject => subject.id === form.subjectId);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-cyan-50 text-cyan-700">
              <BookOpen size={22} />
            </div>
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Syllabus PDF Library</h1>
              <p className="mt-1 max-w-3xl text-sm text-gray-500">
                Upload official CBC subject syllabus PDFs, review the extracted topics, and publish the authoritative version used by AI-EXAMINOR and lesson planning.
              </p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={load}
          disabled={loading}
          className="inline-flex items-center justify-center gap-2 rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
        >
          <RefreshCw size={16} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="rounded-xl border border-cyan-100 bg-cyan-50/70 px-4 py-3 text-sm text-cyan-900">
        <div className="flex items-start gap-2">
          <ShieldCheck size={18} className="mt-0.5 shrink-0" />
          <p>
            A published upload overrides the bundled syllabus PDF for this school. Draft and archived uploads are ignored. If no upload is published, the bundled CBC syllabus or existing database rows are used.
          </p>
        </div>
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          <AlertTriangle size={18} className="mt-0.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {message && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          <CheckCircle2 size={18} className="mt-0.5 shrink-0" />
          <span>{message}</span>
        </div>
      )}

      {canManage ? (
        <form onSubmit={handleUpload} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="mb-4 flex items-center gap-2">
            <UploadCloud size={20} className="text-cyan-700" />
            <h2 className="text-lg font-semibold text-gray-900">Upload Syllabus PDF</h2>
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Subject *</label>
              <select
                value={form.subjectId}
                onChange={event => setForm(current => ({ ...current, subjectId: event.target.value }))}
                className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                disabled={uploading}
              >
                <option value="">Select subject</option>
                {subjects.map(subject => (
                  <option key={subject.id} value={subject.id}>
                    {subject.name}{subject.code ? ` (${subject.code})` : ''}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Document title</label>
              <input
                type="text"
                value={form.title}
                onChange={event => setForm(current => ({ ...current, title: event.target.value }))}
                placeholder={selectedSubject ? `${selectedSubject.name} CBC Syllabus` : 'e.g., Biology CBC Syllabus Form 1–4'}
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                disabled={uploading}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">Version / year</label>
              <input
                type="text"
                value={form.version}
                onChange={event => setForm(current => ({ ...current, version: event.target.value }))}
                placeholder="e.g., 2024"
                className="w-full rounded-lg border border-gray-300 px-3 py-2.5 text-sm text-gray-900 outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-100"
                disabled={uploading}
              />
            </div>
            <div>
              <label className="mb-1.5 block text-sm font-semibold text-gray-700">PDF file *</label>
              <input
                ref={fileInputRef}
                type="file"
                accept=".pdf,application/pdf"
                onChange={event => setFile(event.target.files?.[0] || null)}
                className="block w-full cursor-pointer rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm text-gray-700 file:mr-3 file:rounded-md file:border-0 file:bg-cyan-50 file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-cyan-700 hover:file:bg-cyan-100"
                disabled={uploading}
              />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-gray-500">PDF only, maximum 50 MB. Extraction starts immediately after upload.</p>
            <button
              type="submit"
              disabled={uploading || !form.subjectId || !file}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-cyan-700 px-5 py-2.5 text-sm font-semibold text-white hover:bg-cyan-800 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {uploading ? <Loader2 size={16} className="animate-spin" /> : <UploadCloud size={16} />}
              {uploading ? 'Uploading & extracting...' : 'Upload & Preview'}
            </button>
          </div>
        </form>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          You can review and download syllabus PDFs. Uploading, publishing, and archiving are restricted to school administrators and HODs.
        </div>
      )}

      {preview && (
        <div ref={previewRef} className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <div className="flex items-center gap-2">
                <FileText size={20} className="text-cyan-700" />
                <h2 className="text-lg font-semibold text-gray-900">Extraction Preview</h2>
              </div>
              <p className="mt-1 text-sm text-gray-500">
                {previewDocument?.subjectName || 'Selected subject'} {previewDocument?.version ? `· Version ${previewDocument.version}` : ''} {previewDocument ? `· ${previewDocument.status}` : ''}
              </p>
            </div>
            {previewDocument && previewDocument.status !== 'PUBLISHED' && canManage && (
              <button
                type="button"
                onClick={handlePublish}
                disabled={publishingId === previewDocument.id || preview.rowCount === 0 || (preview.warnings.length > 0 && !acknowledgeWarnings)}
                className="inline-flex items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-emerald-700 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {publishingId === previewDocument.id ? <Loader2 size={16} className="animate-spin" /> : <ShieldCheck size={16} />}
                Publish Syllabus
              </button>
            )}
          </div>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ['Rows extracted', preview.rowCount],
              ['Forms detected', Object.keys(preview.forms).length ? Object.entries(preview.forms).map(([form, count]) => `F${form}: ${count}`).join(', ') : 'None'],
              ['Topics', preview.topics.length],
              ['Subtopics', preview.subtopicCount],
              ['Complete rows', preview.completeRows],
              ['Missing activities / standards', `${preview.missingActivities} / ${preview.missingStandards}`],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-xl border border-gray-100 bg-gray-50 p-3">
                <div className="text-xs font-medium text-gray-500">{label}</div>
                <div className="mt-1 text-sm font-bold text-gray-900">{value}</div>
              </div>
            ))}
          </div>

          {preview.warnings.length > 0 && (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-4">
              <div className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle size={17} />
                Extraction warnings
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-amber-800">
                {preview.warnings.map(warning => <li key={warning}>{warning}</li>)}
              </ul>
              {previewDocument && previewDocument.status !== 'PUBLISHED' && canManage && preview.rowCount > 0 && (
                <label className="mt-3 flex cursor-pointer items-start gap-2 text-sm font-medium text-amber-900">
                  <input
                    type="checkbox"
                    checked={acknowledgeWarnings}
                    onChange={event => setAcknowledgeWarnings(event.target.checked)}
                    className="mt-0.5 h-4 w-4 rounded border-amber-400"
                  />
                  I reviewed these warnings and still want to publish this PDF.
                </label>
              )}
            </div>
          )}

          {preview.topics.length > 0 && (
            <div className="mt-4">
              <h3 className="text-sm font-semibold text-gray-700">Detected topics</h3>
              <div className="mt-2 flex flex-wrap gap-2">
                {preview.topics.slice(0, 30).map(topic => (
                  <span key={topic} className="rounded-full border border-cyan-100 bg-cyan-50 px-3 py-1 text-xs font-medium text-cyan-800">
                    {topic}
                  </span>
                ))}
                {preview.topics.length > 30 && (
                  <span className="rounded-full border border-gray-200 bg-gray-50 px-3 py-1 text-xs font-medium text-gray-600">
                    +{preview.topics.length - 30} more
                  </span>
                )}
              </div>
            </div>
          )}

          {preview.rows.length > 0 && (
            <div className="mt-4 overflow-hidden rounded-xl border border-gray-200">
              <div className="max-h-[420px] overflow-auto">
                <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
                  <thead className="sticky top-0 bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">Form</th>
                      <th className="px-3 py-2.5 font-semibold">Topic</th>
                      <th className="px-3 py-2.5 font-semibold">Subtopic</th>
                      <th className="px-3 py-2.5 font-semibold">Competency</th>
                      <th className="px-3 py-2.5 font-semibold">Activities</th>
                      <th className="px-3 py-2.5 font-semibold">Standard</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-100 bg-white">
                    {preview.rows.map((row, index) => (
                      <tr key={`${row.competencyCode || index}-${index}`} className="align-top hover:bg-gray-50/70">
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{row.formNumber ?? '—'}</td>
                        <td className="min-w-[150px] px-3 py-2 font-medium text-gray-900">{row.topic}</td>
                        <td className="min-w-[150px] px-3 py-2 text-gray-700">{row.subtopic}</td>
                        <td className="min-w-[220px] px-3 py-2 text-gray-700">
                          <div className="text-xs font-semibold text-gray-500">{row.competencyCode}</div>
                          <div>{row.competency}</div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-gray-600">{row.learningActivityCount}</td>
                        <td className="min-w-[180px] px-3 py-2 text-gray-600">{row.expectedStandard || '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.rowCount > preview.rows.length && (
                <div className="border-t border-gray-100 bg-gray-50 px-3 py-2 text-xs text-gray-500">
                  Showing {preview.rows.length} of {preview.rowCount} extracted rows.
                </div>
              )}
            </div>
          )}

          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={() => { setPreview(null); setPreviewDocument(null); setAcknowledgeWarnings(false); }}
              className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-50"
            >
              Close Preview
            </button>
          </div>
        </div>
      )}

      <div className="rounded-2xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-gray-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Uploaded Syllabus PDFs</h2>
            <p className="text-sm text-gray-500">Draft, published, and archived uploads for your school.</p>
          </div>
          <span className="text-sm font-medium text-gray-500">{documents.length} document{documents.length === 1 ? '' : 's'}</span>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 px-5 py-12 text-sm text-gray-500">
            <Loader2 size={18} className="animate-spin" />
            Loading syllabus uploads...
          </div>
        ) : documents.length === 0 ? (
          <div className="px-5 py-12 text-center">
            <div className="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100 text-gray-400">
              <FileText size={24} />
            </div>
            <h3 className="text-base font-semibold text-gray-900">No uploaded syllabus PDFs yet</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-gray-500">
              {canManage ? 'Upload a CBC syllabus PDF above to extract its topics and publish the authoritative version.' : 'No syllabus PDFs have been uploaded for this school.'}
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-gray-200 text-left text-sm">
              <thead className="bg-gray-50 text-xs uppercase tracking-wide text-gray-500">
                <tr>
                  <th className="px-4 py-3 font-semibold">Subject / Document</th>
                  <th className="px-4 py-3 font-semibold">Status</th>
                  <th className="px-4 py-3 font-semibold">Extraction</th>
                  <th className="px-4 py-3 font-semibold">Uploaded</th>
                  <th className="px-4 py-3 text-right font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100 bg-white">
                {documents.map(document => {
                  const extraction = document.extraction;
                  return (
                    <tr key={document.id} className="align-top hover:bg-gray-50/60">
                      <td className="px-4 py-4">
                        <div className="font-semibold text-gray-900">{document.subjectName || document.title}</div>
                        <div className="mt-0.5 text-xs text-gray-500">
                          {document.subjectCode ? `${document.subjectCode} · ` : ''}{document.title}{document.version ? ` · ${document.version}` : ''}
                        </div>
                        <div className="mt-1 text-xs text-gray-400">{document.fileName} {document.fileSize ? `· ${formatBytes(document.fileSize)}` : ''}</div>
                      </td>
                      <td className="px-4 py-4">
                        <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${statusClasses(document.status)}`}>
                          {document.status}
                        </span>
                        {document.status === 'PUBLISHED' && (
                          <div className="mt-1.5 text-xs text-emerald-700">Active for AI-EXAMINOR</div>
                        )}
                      </td>
                      <td className="px-4 py-4 text-gray-600">
                        {extraction ? (
                          <>
                            <div className="font-medium text-gray-800">{extraction.rowCount} rows · {extraction.topics.length} topics</div>
                            <div className="mt-0.5 text-xs text-gray-500">
                              Forms: {Object.keys(extraction.forms).length ? Object.keys(extraction.forms).sort().map(form => `F${form}`).join(', ') : 'none'}{extraction.warnings?.length ? ` · ${extraction.warnings.length} warning${extraction.warnings.length === 1 ? '' : 's'}` : ''}
                            </div>
                          </>
                        ) : (
                          <span className="text-gray-400">Not extracted</span>
                        )}
                      </td>
                      <td className="px-4 py-4 text-xs text-gray-600">
                        <div>{formatDate(document.uploadedAt || document.createdAt)}</div>
                        {document.publishedAt && <div className="mt-1 text-emerald-700">Published {formatDate(document.publishedAt)}</div>}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap justify-end gap-2">
                          <button
                            type="button"
                            onClick={() => handleReview(document)}
                            disabled={previewLoadingId === document.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                          >
                            {previewLoadingId === document.id ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                            Review
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDownload(document)}
                            disabled={downloadingId === document.id}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-semibold text-gray-700 hover:bg-gray-50 disabled:opacity-60"
                          >
                            {downloadingId === document.id ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                            PDF
                          </button>
                          {canManage && document.status !== 'ARCHIVED' && (
                            <button
                              type="button"
                              onClick={() => handleArchive(document)}
                              disabled={archivingId === document.id}
                              className="inline-flex items-center gap-1.5 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-100 disabled:opacity-60"
                            >
                              {archivingId === document.id ? <Loader2 size={14} className="animate-spin" /> : <Archive size={14} />}
                              Archive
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
      </div>
    </div>
  );
}
