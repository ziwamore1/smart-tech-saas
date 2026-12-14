'use client';

import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Download, FileSpreadsheet, FileText, Info, LockKeyhole, Search, Sparkles } from 'lucide-react';
import { districtPlatformApi, MINISTRY_ALIGNED_REPORT_FORMATS, type ReportOutputFormat, unwrapDistrictData, downloadText } from '@/lib/district-platform';

const outputFormats: Array<{ id: ReportOutputFormat; label: string; icon: typeof FileText }> = [
  { id: 'PDF', label: 'Print / PDF', icon: FileText },
  { id: 'XLSX', label: 'Excel workbook', icon: FileSpreadsheet },
  { id: 'CSV', label: 'CSV data', icon: FileSpreadsheet },
  { id: 'JSON', label: 'JSON exchange', icon: Download },
];

export default function AdministrationReportsPage() {
  const [search, setSearch] = useState('');
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const [format, setFormat] = useState<ReportOutputFormat>('PDF');
  const definitionsQuery = useQuery({ queryKey: ['district-report-definitions'], queryFn: () => districtPlatformApi.reportDefinitions().then((response) => unwrapDistrictData<any>(response)) });
  const definitions = Array.isArray(definitionsQuery.data) ? definitionsQuery.data : [];
  const visible = useMemo(() => MINISTRY_ALIGNED_REPORT_FORMATS.filter((item) => `${item.name} ${item.description} ${item.code}`.toLowerCase().includes(search.toLowerCase())), [search]);
  const selected = visible.find((item) => item.code === selectedCode) || visible[0];
  const configuredCodes = new Set(definitions.map((definition: any) => definition.code));

  const exportCatalogue = async (selectedFormat: ReportOutputFormat) => {
    const rows = visible.map((item) => ({ code: item.code, report: item.name, cadence: item.cadence, evidence: item.evidence, fields: item.fields.join('; ') }));
    if (selectedFormat === 'PDF') { window.print(); return; }
    if (selectedFormat === 'JSON') { downloadText('ministry-aligned-report-catalogue.json', JSON.stringify(rows, null, 2), 'application/json'); return; }
    if (selectedFormat === 'CSV') { downloadText('ministry-aligned-report-catalogue.csv', [Object.keys(rows[0]).join(','), ...rows.map((row) => Object.values(row).map((value) => `"${String(value).replace(/"/g, '""')}"`).join(','))].join('\n'), 'text/csv;charset=utf-8'); return; }
    const XLSX = await import('xlsx');
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(rows), 'Report catalogue');
    XLSX.writeFile(workbook, 'ministry-aligned-report-catalogue.xlsx');
  };

  return <div>
    <div className="admin-page-heading"><div><span className="admin-kicker">Report governance</span><h2>Report library</h2><p>Use this catalogue to plan data collection around familiar education administration reporting families. These are configurable starter formats, not official Ministry forms until a published authority-approved version is loaded.</p></div><div className="admin-export-actions"><select value={format} onChange={(event) => setFormat(event.target.value as ReportOutputFormat)} aria-label="Output format"><option value="PDF">Print / PDF</option><option value="XLSX">Excel workbook</option><option value="CSV">CSV data</option><option value="JSON">JSON exchange</option></select><button className="admin-primary-button" onClick={() => exportCatalogue(format)}><Download size={15} /> Export catalogue</button></div></div>
    <section className="admin-card admin-authority-banner"><div className="admin-authority-icon"><Info size={18} /></div><div><strong>Authority status is visible by design</strong><p>Every format starts as a Ministry-aligned starter. An official circular, template or signed data dictionary can be attached to a published version by an authorized administrator; the system will then show the version, publisher and checksum.</p></div><span className="admin-status-pill draft">Starter format</span></section>
    <div className="admin-library-toolbar"><div className="admin-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search report families" aria-label="Search report families" /></div><span className="admin-result-count">{visible.length} format families</span></div>
    <div className="admin-report-library-grid">{visible.map((item) => { const configured = configuredCodes.has(item.code); return <button key={item.code} className={`admin-report-format-card ${selected?.code === item.code ? 'selected' : ''}`} onClick={() => setSelectedCode(item.code)}><div className="admin-report-card-top"><span className="admin-report-code">{item.code}</span><span className={`admin-status-pill ${configured ? 'published' : 'draft'}`}>{configured ? 'Configured' : 'Starter'}</span></div><h3>{item.name}</h3><p>{item.description}</p><div className="admin-report-card-meta"><span>{item.cadence}</span><span>{item.evidence}</span></div><div className="admin-report-card-footer"><span>{item.fields.length} field groups</span><span>View details <span aria-hidden="true">→</span></span></div></button>; })}</div>
    {selected && <section className="admin-card admin-report-detail"><div className="admin-report-detail-head"><div><span className="admin-kicker">Format specification</span><h3>{selected.name}</h3><p>{selected.description}</p></div><div className="admin-report-detail-badge"><Sparkles size={16} /><span>Authority-ready design</span></div></div><div className="admin-report-detail-body"><div><h4>Included field groups</h4><ul>{selected.fields.map((field) => <li key={field}><Check size={15} />{field}</li>)}</ul></div><div className="admin-report-output"><h4>Supported outputs</h4><p>Use human-readable and machine-readable outputs without changing the underlying report definition.</p><div className="admin-output-grid">{outputFormats.map(({ id, label, icon: Icon }) => <button key={id} className={format === id ? 'active' : ''} onClick={() => setFormat(id)}><Icon size={15} /><span>{label}</span>{id === 'PDF' && <small>Print-safe</small>}</button>)}</div><button className="admin-secondary-button" onClick={() => exportCatalogue(format)}><Download size={15} /> Export current catalogue</button></div></div><div className="admin-report-disclaimer"><LockKeyhole size={15} /><span>Official fields, definitions and reporting deadlines must be confirmed by the responsible Ministry or authorized office before a format is published for collection.</span></div></section>}
  </div>;
}
