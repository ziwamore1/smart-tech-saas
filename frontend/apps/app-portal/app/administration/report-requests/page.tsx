'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowRight, ClipboardCheck, Info, RefreshCw } from 'lucide-react';
import { districtPlatformApi, unwrapDistrictData } from '@/lib/district-platform';

function dateLabel(value?: string) { return value ? new Intl.DateTimeFormat('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }).format(new Date(value)) : 'Not set'; }

export default function AdministrationReportRequestsPage() {
  const query = useQuery({ queryKey: ['district-report-requests'], queryFn: () => districtPlatformApi.reportRequests().then((response) => unwrapDistrictData<any>(response)) });
  const requests = Array.isArray(query.data) ? query.data : [];

  return <div>
    <div className="admin-page-heading"><div><span className="admin-kicker">Collection control</span><h2>Submission desk</h2><p>Monitor district-issued requests and school response status. No request can be issued from this screen until a published, authority-approved report version is available.</p></div><button className="admin-secondary-button" onClick={() => query.refetch()}><RefreshCw size={15} /> Refresh queue</button></div>
    <section className="admin-card admin-queue-note"><Info size={17} /><div><strong>Safe by default</strong><span>The production catalogue currently has no seeded official definitions or requests. This empty state is intentional and protects the Ministry from invented reporting obligations.</span></div></section>
    {query.isLoading ? <div className="admin-card admin-empty-state"><div className="admin-spinner" /><p>Loading your scoped submission queue…</p></div> : requests.length === 0 ? <div className="admin-card admin-empty-state"><div className="admin-empty-icon"><ClipboardCheck size={25} /></div><h3>No report requests in your scope</h3><p>When an authorized office publishes a reporting version and issues a request, target schools and deadlines will appear here. You can prepare formats in the report library now.</p><div className="admin-empty-actions"><a className="admin-primary-button" href="/administration/reports">Explore report library <ArrowRight size={15} /></a><a className="admin-secondary-button" href="/administration/help">Read the workflow guide</a></div></div> : <div className="admin-request-list">{requests.map((request: any) => <article className="admin-card admin-request-row" key={request.id}><div className="admin-request-status"><span className={`admin-status-pill ${request.status === 'OPEN' ? 'published' : 'draft'}`}>{request.status}</span><small>{request.reference}</small></div><div className="admin-request-main"><h3>{request.title}</h3><p>{request.periodLabel} · due {dateLabel(request.dueAt)}</p></div><div className="admin-request-count"><strong>{request.targets?.length ?? '—'}</strong><span>targets</span></div><a href={`/administration/report-requests/${request.id}`} className="admin-icon-link" aria-label={`Open ${request.title}`}><ArrowRight size={17} /></a></article>)}</div>}
  </div>;
}
