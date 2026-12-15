'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Building2, ChevronLeft, ChevronRight, Search, ShieldCheck } from 'lucide-react';
import { districtPlatformApi, unwrapDistrictData } from '@/lib/district-platform';

export default function AdministrationSchoolsPage() {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const query = useQuery({ queryKey: ['district-school-registry', page], queryFn: () => districtPlatformApi.schools({ page, pageSize: 25 }).then((response) => unwrapDistrictData<any>(response)) });
  const rawRegistry = query.data as any;
  const registry = {
    data: Array.isArray(rawRegistry) ? rawRegistry : Array.isArray(rawRegistry?.data) ? rawRegistry.data : [],
    pagination: {
      page: Number(rawRegistry?.pagination?.page) || page,
      pageSize: Number(rawRegistry?.pagination?.pageSize) || 25,
      total: Number(rawRegistry?.pagination?.total) || 0,
      totalPages: Math.max(Number(rawRegistry?.pagination?.totalPages) || 1, 1),
    },
  };
  const rows = (registry.data || []).filter((school: any) => `${school.name} ${school.emisNumber || ''} ${school.registrationNumber || ''}`.toLowerCase().includes(search.toLowerCase()));

  return <div>
    <div className="admin-page-heading"><div><span className="admin-kicker">Source-of-truth registry</span><h2>School registry</h2><p>View active schools and their current verified administrative assignments. This registry is read-only for scoped officers; it does not overwrite legacy school geography.</p></div></div>
    {query.isError && <section className="admin-card admin-registry-message error" role="alert">The school registry could not be loaded. Refresh the page or contact your platform administrator.</section>}
    <section className="admin-card admin-registry-toolbar"><div className="admin-search"><Search size={16} /><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search school, EMIS or registration number" aria-label="Search school registry" /></div><span className="admin-result-count">{registry.pagination.total} active schools</span></section>
    <section className="admin-card admin-table-card"><div className="admin-table-wrap"><table className="admin-table"><thead><tr><th>School</th><th>EMIS / registration</th><th>Province</th><th>District assignment</th><th>Status</th></tr></thead><tbody>{rows.map((school: any) => { const assignment = school.administrativeAssignments?.[0]; return <tr key={school.id}><td><div className="admin-school-cell"><span className="admin-school-mark"><Building2 size={15} /></span><span><strong>{school.name}</strong><small>{assignment?.zone?.name || school.zone || 'Zone not recorded'}</small></span></div></td><td><span>{school.emisNumber || '—'}</span><small className="admin-cell-muted">{school.registrationNumber || 'No registration number'}</small></td><td>{school.province || assignment?.district?.province?.name || 'Not reconciled'}</td><td>{assignment?.district?.name || school.district || 'Unassigned'}</td><td><span className="admin-verified"><ShieldCheck size={13} /> Active</span></td></tr>; })}</tbody></table></div>{!query.isLoading && rows.length === 0 && <div className="admin-table-empty">No schools match this search or are available in your scope.</div>}<div className="admin-pagination"><span>Page {registry.pagination.page} of {Math.max(registry.pagination.totalPages, 1)}</span><div><button disabled={page <= 1} onClick={() => setPage((value) => value - 1)} aria-label="Previous page"><ChevronLeft size={16} /></button><button disabled={page >= registry.pagination.totalPages} onClick={() => setPage((value) => value + 1)} aria-label="Next page"><ChevronRight size={16} /></button></div></div></section>
  </div>;
}
