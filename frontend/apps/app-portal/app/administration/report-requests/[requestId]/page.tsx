'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, ClipboardCheck, Info } from 'lucide-react';
import { districtPlatformApi, unwrapDistrictData } from '@/lib/district-platform';

export default function ReportRequestDetailPage() {
  const params = useParams<{ requestId: string }>();
  const query = useQuery({ queryKey: ['district-report-request', params.requestId], queryFn: () => districtPlatformApi.reportRequest(params.requestId).then((response) => unwrapDistrictData<any>(response)), enabled: Boolean(params.requestId) });
  const request = query.data;
  if (query.isLoading) return <div className="admin-card admin-empty-state"><div className="admin-spinner" /><p>Loading request details…</p></div>;
  if (!request) return <div className="admin-card admin-empty-state"><Info size={25} /><h3>Request not available</h3><p>This request is outside your current scope or has been removed.</p><Link className="admin-secondary-button" href="/administration/report-requests"><ArrowLeft size={15} /> Back to submission desk</Link></div>;
  return <div><div className="admin-back-link"><Link href="/administration/report-requests"><ArrowLeft size={14} /> Submission desk</Link></div><div className="admin-page-heading"><div><span className="admin-kicker">Request detail</span><h2>{request.title}</h2><p>{request.reference} · {request.periodLabel}</p></div><span className={`admin-status-pill ${request.status === 'OPEN' ? 'published' : 'draft'}`}>{request.status}</span></div><section className="admin-card admin-request-detail-card"><div className="admin-request-summary"><div><span>District</span><strong>{request.district?.name || 'Scoped district'}</strong></div><div><span>Period</span><strong>{request.periodLabel}</strong></div><div><span>Due</span><strong>{request.dueAt ? new Date(request.dueAt).toLocaleDateString('en-GB') : 'Not set'}</strong></div></div><div className="admin-request-instructions"><ClipboardCheck size={17} /><div><strong>Instructions</strong><p>{request.instructions || 'No additional instructions were provided.'}</p></div></div><h3>School targets</h3><div className="admin-target-list">{(request.targets || []).map((target: any) => <div key={target.id}><span>{target.school?.name || target.schoolId}</span><span className="admin-status-pill draft">{target.status}</span></div>)}</div></section></div>;
}
