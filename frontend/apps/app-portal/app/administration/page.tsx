'use client';

import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, CheckCircle2, ClipboardList, FileCheck2, Info, MapPinned, ShieldCheck, Sparkles } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { districtPlatformApi, MINISTRY_ALIGNED_REPORT_FORMATS, unwrapDistrictData } from '@/lib/district-platform';

function StatCard({ label, value, detail, icon: Icon, tone }: { label: string; value: string | number; detail: string; icon: typeof MapPinned; tone: 'teal' | 'amber' | 'blue' | 'green' }) {
  return <div className={`admin-card admin-stat-card tone-${tone}`}><div className="admin-stat-icon"><Icon size={19} /></div><div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div></div>;
}

export default function AdministrationOverviewPage() {
  const { user } = useAuth();
  const [showGuide, setShowGuide] = useState(false);
  const userKey = `smarttech.admin-guide.${user?.id || 'anonymous'}`;

  useEffect(() => { setShowGuide(localStorage.getItem(userKey) !== 'complete'); }, [userKey]);

  const scopeQuery = useQuery({ queryKey: ['district-scope'], queryFn: () => districtPlatformApi.scope().then((response) => unwrapDistrictData<any>(response)) });
  const schoolsQuery = useQuery({ queryKey: ['district-schools-summary'], queryFn: () => districtPlatformApi.schools({ page: 1, pageSize: 100 }).then((response) => unwrapDistrictData<any>(response)) });
  const requestsQuery = useQuery({ queryKey: ['district-report-requests'], queryFn: () => districtPlatformApi.reportRequests().then((response) => unwrapDistrictData<any>(response)) });
  const definitionsQuery = useQuery({ queryKey: ['district-report-definitions'], queryFn: () => districtPlatformApi.reportDefinitions().then((response) => unwrapDistrictData<any>(response)) });

  const scope = scopeQuery.data || { assignments: [], delegations: [] };
  const assignments = scope.assignments || [];
  const districts = useMemo(() => new Set(assignments.map((item: any) => item.office?.organisation?.district?.id).filter(Boolean)).size, [assignments]);
  const provinces = useMemo(() => new Set(assignments.map((item: any) => item.office?.organisation?.province?.id).filter(Boolean)).size, [assignments]);
  const requests = Array.isArray(requestsQuery.data) ? requestsQuery.data : [];
  const definitions = Array.isArray(definitionsQuery.data) ? definitionsQuery.data : [];
  const openRequests = requests.filter((request: any) => request.status === 'OPEN').length;
  const configuredFormats = definitions.length;
  const schoolRegistry = schoolsQuery.data as any;
  const schoolCount = Math.max(Number(schoolRegistry?.pagination?.total) || 0, Array.isArray(schoolRegistry?.data) ? schoolRegistry.data.length : 0);
  const roleNames = [...(user?.roles || []), ...(user?.platformRoles || [])].map((item: string) => String(item).replace(/[^a-z0-9]/gi, '').toLowerCase());
  const isSuperAdmin = Boolean(user?.isSuperAdmin || roleNames.includes('superadmin'));

  const completeGuide = () => { localStorage.setItem(userKey, 'complete'); setShowGuide(false); };

  return <div>
    <div className="admin-page-heading">
      <div><span className="admin-kicker">Office intelligence</span><h2>Good morning, {user?.firstName || 'officer'}</h2><p>A calm, auditable workspace for coordinating education information across your assigned office scope. Start with the queue, then act on verified records.</p></div>
      <Link href="/administration/report-requests" className="admin-primary-button"><ClipboardList size={16} /> Open submission desk</Link>
    </div>

    {showGuide && <section className="admin-welcome admin-card"><div className="admin-welcome-icon"><Sparkles size={21} /></div><div className="admin-welcome-copy"><span className="admin-kicker">First visit guide</span><h3>Your workspace has three safe starting points</h3><p>Review your office scope, inspect the school registry and only issue a report request after an authority-approved definition is published. Draft formats in the library are clearly marked and never presented as official Ministry forms.</p><div className="admin-guide-steps"><span><b>1</b> Confirm scope</span><span><b>2</b> Review registry</span><span><b>3</b> Work the queue</span></div></div><button className="admin-guide-dismiss" onClick={completeGuide}>I understand</button></section>}

    <div className="admin-stat-grid">
       <StatCard label={isSuperAdmin ? 'National visibility' : 'Assigned districts'} value={isSuperAdmin ? 'All' : districts || '—'} detail={isSuperAdmin ? 'All provinces and districts' : `${provinces || 0} province scope`} icon={MapPinned} tone="teal" />
       <StatCard label="Schools in registry" value={schoolsQuery.isLoading ? '...' : schoolCount} detail="Active source-of-truth records" icon={ShieldCheck} tone="blue" />
      <StatCard label="Open requests" value={openRequests || '—'} detail="Awaiting school action" icon={ClipboardList} tone="amber" />
      <StatCard label="Configured formats" value={configuredFormats || '—'} detail={`${MINISTRY_ALIGNED_REPORT_FORMATS.length} starter families available`} icon={FileCheck2} tone="green" />
    </div>

    <div className="admin-overview-grid">
      <section className="admin-card admin-panel-card"><div className="admin-section-heading"><div><span className="admin-kicker">Operational rhythm</span><h3>What needs attention</h3></div><Link href="/administration/report-requests">View queue <ArrowRight size={14} /></Link></div><div className="admin-task-list"><Link href="/administration/scope" className="admin-task"><span className="admin-task-icon"><MapPinned size={16} /></span><span><strong>Confirm your office scope</strong><small>See the province, district and desk permissions attached to your sign-in.</small></span><ArrowRight size={15} /></Link><Link href="/administration/schools" className="admin-task"><span className="admin-task-icon"><ShieldCheck size={16} /></span><span><strong>Review registry coverage</strong><small>Use verified administrative assignments instead of editing school source data.</small></span><ArrowRight size={15} /></Link><Link href="/administration/reports" className="admin-task"><span className="admin-task-icon"><FileCheck2 size={16} /></span><span><strong>Understand report formats</strong><small>Choose a starter family, then wait for official version approval before issuing.</small></span><ArrowRight size={15} /></Link></div></section>
      <section className="admin-card admin-panel-card"><div className="admin-section-heading"><div><span className="admin-kicker">Integrity signal</span><h3>Data handling promise</h3></div><CheckCircle2 size={20} className="admin-positive" /></div><div className="admin-integrity-list"><div><CheckCircle2 size={16} /><span>Scope is resolved from active office assignments.</span></div><div><CheckCircle2 size={16} /><span>School geography remains canonical and is not overwritten.</span></div><div><CheckCircle2 size={16} /><span>Report definitions are versioned and traceable.</span></div><div><Info size={16} /><span>Official forms are not seeded without authority-provided content.</span></div></div><Link href="/administration/help" className="admin-secondary-button">Read the operating guide <ArrowRight size={15} /></Link></section>
    </div>
    <div className="admin-footnote"><Info size={14} /><span>Current platform status: {scopeQuery.isError ? 'scope unavailable; access is still protected' : 'scope checks are active'}.</span></div>
  </div>;
}
