'use client';

import { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth, useIsDirector, useIsSuperAdmin } from '@/lib/auth-context';
import { useFeatureAccess } from '@/lib/useFeatureAccess';
import { premiumStaffRecordsApi } from '@/lib/api';
import { AllCommunityModule, ModuleRegistry, themeQuartz } from 'ag-grid-community';
ModuleRegistry.registerModules([AllCommunityModule]);
import { AgGridReact } from 'ag-grid-react';
import type { ColDef, CellValueChangedEvent, ICellRendererParams, GridReadyEvent, GridApi } from 'ag-grid-community';
import 'ag-grid-community/styles/ag-theme-quartz.css';

type TabType = 'overview' | 'profiles' | 'returns' | 'transfers' | 'qualifications' | 'sync' | 'analytics';

const ALL_PROFILE_FIELDS = [
  'employeeNumber', 'province', 'district', 'station', 'teacherName', 'gender', 'dateOfBirth',
  'maritalStatus', 'nrcNumber', 'tsNumber', 'aesNumber', 'substantivePosition', 'substantiveScale',
  'actingPosition', 'administration', 'actingType', 'dateOfFirstAppointment', 'dateOfPresentAppointment',
  'dateOfActingAppointment', 'confirmed', 'expectedConfirmationDate', 'allowancesEntitled',
  'employmentStatus', 'employmentType', 'contractEffectiveDate', 'contractNormalised', 'contractEnd',
  'retirementDate', 'payrollPoint', 'academicQualification', 'professionalQualification',
  'yearOfQualification', 'specialization', 'nationality', 'emailAddress', 'phoneNumber',
  'currentPosition', 'gradeLevel', 'step', 'taxId', 'pensionNumber', 'bankName', 'bankBranch',
  'bankAccount', 'socialSecurityNumber', 'nextOfKin', 'nextOfKinContact', 'nextOfKinRelationship',
];

const LABEL_MAP: Record<string, string> = {
  employeeNumber: 'Employee No', province: 'Province', district: 'District', station: 'Station',
  teacherName: 'Teacher Name', gender: 'Gender', dateOfBirth: 'Date of Birth',
  maritalStatus: 'Marital Status', nrcNumber: 'NRC Number', tsNumber: 'TS Number',
  aesNumber: 'AES Number', substantivePosition: 'Substantive Position',
  substantiveScale: 'Substantive Scale', actingPosition: 'Acting Position',
  administration: 'Administration', actingType: 'Acting Type',
  dateOfFirstAppointment: 'First Appointment Date', dateOfPresentAppointment: 'Present Appointment Date',
  dateOfActingAppointment: 'Acting Appointment Date', confirmed: 'Confirmed',
  expectedConfirmationDate: 'Expected Confirmation', allowancesEntitled: 'Allowances Entitled',
  employmentStatus: 'Status', employmentType: 'Type', contractEffectiveDate: 'Contract Effective',
  contractNormalised: 'Contract Normalised', contractEnd: 'Contract End',
  retirementDate: 'Retirement Date', payrollPoint: 'Payroll Point',
  academicQualification: 'Academic Qualification', professionalQualification: 'Professional Qualification',
  yearOfQualification: 'Qualification Year', specialization: 'Specialization',
  nationality: 'Nationality', emailAddress: 'Email', phoneNumber: 'Phone',
  currentPosition: 'Current Position', gradeLevel: 'Grade Level', step: 'Step',
  taxId: 'Tax ID', pensionNumber: 'Pension No', bankName: 'Bank Name',
  bankBranch: 'Bank Branch', bankAccount: 'Bank Account',
  socialSecurityNumber: 'SSN', nextOfKin: 'Next of Kin', nextOfKinContact: 'Next of Kin Contact',
  nextOfKinRelationship: 'Next of Kin Relationship',
};

export default function StaffRecordsPage() {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const isDirector = useIsDirector();
  const isSuperAdmin = useIsSuperAdmin();
  const { hasAccess } = useFeatureAccess();
  const router = useRouter();

  const [activeTab, setActiveTab] = useState<TabType>('overview');
  const [profiles, setProfiles] = useState<any[]>([]);
  const [returns, setReturns] = useState<any[]>([]);
  const [transfers, setTransfers] = useState<any[]>([]);
  const [analytics, setAnalytics] = useState<any>(null);
  const [syncStatus, setSyncStatus] = useState<any>(null);
  const [syncHistory, setSyncHistory] = useState<any[]>([]);
  const [templates, setTemplates] = useState<any[]>([]);
  const [columns, setColumns] = useState<any[]>([]);
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [templateLoadError, setTemplateLoadError] = useState<string | null>(null);
  const [loadingActions, setLoadingActions] = useState<Record<string, boolean>>({});

  const withLoading = useCallback(async (key: string, fn: () => Promise<void>) => {
    setLoadingActions(prev => ({ ...prev, [key]: true }));
    try { await fn(); } finally { setLoadingActions(prev => ({ ...prev, [key]: false })); }
  }, []);

  const canAccess = true;

  const fetchData = useCallback(async (silent = false) => {
    if (!canAccess) return;
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [profilesRes, returnsRes, transfersRes, analyticsRes, syncStatusRes, syncHistoryRes] =
        await Promise.allSettled([
          premiumStaffRecordsApi.getProfiles(),
          premiumStaffRecordsApi.getReturns(),
          premiumStaffRecordsApi.getTransfers(),
          premiumStaffRecordsApi.getStaffAnalytics(),
          premiumStaffRecordsApi.getSyncStatus(),
          premiumStaffRecordsApi.getSyncHistory(),
        ]);

      if (profilesRes.status === 'fulfilled') setProfiles(profilesRes.value.data?.data || profilesRes.value.data || []);
      if (returnsRes.status === 'fulfilled') {
        const returnData = returnsRes.value.data?.data || returnsRes.value.data || [];
        setReturns(returnData);
        setSubmissions(returnData);
      }
      if (transfersRes.status === 'fulfilled') setTransfers(transfersRes.value.data?.data || transfersRes.value.data || []);
      if (analyticsRes.status === 'fulfilled') setAnalytics(analyticsRes.value.data || null);
      if (syncStatusRes.status === 'fulfilled') setSyncStatus(syncStatusRes.value.data || null);
      if (syncHistoryRes.status === 'fulfilled') setSyncHistory(syncHistoryRes.value.data?.data || syncHistoryRes.value.data || []);
      setRefreshVersion(version => version + 1);
    } catch (err: any) {
      setError(err?.message || 'Failed to load staff records data');
    } finally {
      setLoading(false);
    }
  }, [canAccess]);

  const fetchTemplates = useCallback(async () => {
    setTemplateLoadError(null);
    try {
      const res = await premiumStaffRecordsApi.getInstitutionalReturns();
      const value = res.data?.data || res.data || {};
      setTemplates(value.templates || []);
      setSubmissions(value.submissions || []);
    } catch (err: any) {
      setTemplateLoadError(err?.response?.data?.message || 'Institutional return templates could not be loaded.');
      try {
        const fallback = await premiumStaffRecordsApi.getTemplates();
        setTemplates(fallback.data?.data || fallback.data || []);
      } catch { setTemplates([]); }
    }
  }, []);

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.push('/login');
      return;
    }
    if (!authLoading && canAccess) {
      fetchData();
    } else if (!authLoading) {
      setLoading(false);
    }
  }, [authLoading, isAuthenticated, canAccess, fetchData, router]);

  useEffect(() => {
    if (!isAuthenticated || !canAccess) return;
    const timer = window.setInterval(() => fetchData(true), 10000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated, canAccess, fetchData]);

  const handleSyncAll = async () => {
    withLoading('syncAll', async () => {
      try {
        await premiumStaffRecordsApi.syncAll();
        fetchData();
      } catch (err: any) {
        setError(err?.message || 'Sync failed');
      }
    });
  };

  if (authLoading) {
    return (
      <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', minHeight: '60vh' }}>
        <div style={{ width: 40, height: 40, border: '3px solid #e8ddd0', borderTopColor: '#ea6645', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
      </div>
    );
  }

  if (!canAccess) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <div style={{ fontSize: 48, marginBottom: 16 }}>⭐</div>
        <h1 style={{ fontSize: 24, fontWeight: 700, color: '#1a1a2e', marginBottom: 8 }}>Staff Returns & HR Intelligence Hub</h1>
        <p style={{ color: '#6b7280', fontSize: 16, marginBottom: 24 }}>
          This is a premium feature. Please upgrade your subscription to access enterprise HR intelligence capabilities.
        </p>
        <div style={{ background: '#fef3c7', border: '1px solid #fbbf24', borderRadius: 8, padding: 16, display: 'inline-block' }}>
          <p style={{ color: '#92400e', fontSize: 14 }}>Requires <strong>PREMIUM</strong> subscription tier</p>
        </div>
      </div>
    );
  }

  const tabs: { key: TabType; label: string; icon: string }[] = [
    { key: 'overview', label: 'Overview', icon: 'fa-th-large' },
    { key: 'profiles', label: 'Staff Records', icon: 'fa-id-badge' },
    { key: 'returns', label: 'Staff Returns', icon: 'fa-file-export' },
    { key: 'transfers', label: 'Transfers', icon: 'fa-exchange-alt' },
    { key: 'qualifications', label: 'Qualifications', icon: 'fa-graduation-cap' },
    { key: 'sync', label: 'Sync Status', icon: 'fa-sync' },
    { key: 'analytics', label: 'Analytics', icon: 'fa-chart-bar' },
  ];

  const authorizedRoles = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Deputy', 'SuperAdmin'];
  const userAllRoles = user?.allRoles || user?.roles || [];
  const normalizeRole = (role: string) => String(role).toLowerCase().replace(/[^a-z0-9]/g, '').replace('deputyheadteacher', 'deputy');
  const isAuthorized = userAllRoles.some((role: string) => {
    const normalized = normalizeRole(role);
    return authorizedRoles.some(expected => normalizeRole(expected) === normalized);
  });

  if (!isAuthorized) {
    return (
      <div style={{ padding: 40, textAlign: 'center' }}>
        <h2 style={{ fontSize: 20, fontWeight: 600, color: '#dc2626' }}>Access Denied</h2>
        <p style={{ color: '#6b7280', marginTop: 8 }}>Only Director, Deputy Head, and authorized HR/Admin roles can access this module.</p>
      </div>
    );
  }

  return (
    <div style={{ padding: '24px 32px' }}>
      <style>{`
        @keyframes spin { to { transform: rotate(360deg); } }
        .staff-records-grid .ag-root-wrapper { border: 1px solid #e5e7eb; border-radius: 8px; }
        .staff-records-grid .ag-header { background: #f9f5f0; border-bottom: 1px solid #e8ddd0; }
        .staff-records-grid .ag-row { border-bottom: 1px solid #f3eee8; }
        .hr-returns-table { width: 100%; border-collapse: collapse; color: #111827; }
        .hr-returns-table th { border: 1px solid #94a3b8; background: #e2e8f0; color: #111827; font-weight: 700; text-align: left; }
        .hr-returns-table td { border: 1px solid #cbd5e1; color: #1f2937; }
        .hr-returns-table tbody tr:nth-child(even) { background: #f8fafc; }
        .staff-detected-table { table-layout: fixed; }
        .staff-detected-table th:nth-child(1), .staff-detected-table td:nth-child(1) { width: 29%; }
        .staff-detected-table th:nth-child(2), .staff-detected-table td:nth-child(2) { width: 17%; }
        .staff-detected-table th:nth-child(3), .staff-detected-table td:nth-child(3) { width: 16%; }
         .staff-detected-table th:nth-child(4), .staff-detected-table td:nth-child(4) { width: 16%; }
         .staff-detected-table th:nth-child(5), .staff-detected-table td:nth-child(5) { width: 22%; }
         .staff-detected-table td { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
         .staff-canonical-table-wrap { width: 100%; max-width: 100%; overflow: hidden; }
         .returns-template-tab { width: 100%; min-width: 0; }
         .template-configurator { display: flex; gap: 16px; width: 100%; min-width: 0; align-items: flex-start; }
         .template-configurator-sidebar { width: 280px; flex: 0 0 280px; }
         .template-configurator-main { flex: 1 1 auto; min-width: 0; max-width: 100%; overflow: hidden; }
         .template-column-editor { width: 100%; table-layout: fixed; }
         .template-column-editor th, .template-column-editor td { overflow: hidden; overflow-wrap: anywhere; }
         .template-preview-scroll { width: 100%; max-width: 100%; overflow-x: auto; overflow-y: hidden; }
         .template-preview-scroll table { width: max-content; min-width: 100%; }
         @media (max-width: 900px) {
           .template-configurator { flex-direction: column; }
           .template-configurator-sidebar { width: 100%; flex-basis: auto; }
         }
       `}</style>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, color: '#1a1a2e' }}>Staff Returns & HR Intelligence Hub</h1>
          <p style={{ color: '#6b7280', fontSize: 14, marginTop: 4 }}>Premium Enterprise HR Intelligence Layer</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button onClick={handleSyncAll} disabled={loadingActions['syncAll']} style={{ padding: '8px 16px', background: loadingActions['syncAll'] ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 6, cursor: loadingActions['syncAll'] ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 500 }}>
            <i className={`fas ${loadingActions['syncAll'] ? 'fa-spinner fa-spin' : 'fa-sync'}`} style={{ marginRight: 6 }}></i>{loadingActions['syncAll'] ? 'Syncing...' : 'Sync All Staff'}
          </button>
        </div>
      </div>

      {error && (
        <div style={{ background: '#fef2f2', border: '1px solid #fca5a5', borderRadius: 8, padding: 12, marginBottom: 16, color: '#dc2626', fontSize: 14 }}>{error}</div>
      )}

      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid #e8ddd0', marginBottom: 24, overflowX: 'auto' }}>
        {tabs.map(tab => (
          <button key={tab.key} type="button" aria-selected={activeTab === tab.key} onClick={() => { setActiveTab(tab.key); if (tab.key === 'returns' || tab.key === 'profiles') fetchTemplates(); }} style={{
            padding: '10px 18px', border: 'none', background: activeTab === tab.key ? '#fff1eb' : 'transparent', borderRadius: 8, cursor: 'pointer', fontSize: 14,
            fontWeight: activeTab === tab.key ? 700 : 500, color: activeTab === tab.key ? '#c2410c' : '#6b7280',
            borderBottom: activeTab === tab.key ? '3px solid #ea6645' : '3px solid transparent', marginBottom: -2,
            transition: 'background-color 120ms ease, color 120ms ease, transform 120ms ease', whiteSpace: 'nowrap'
          }}>
            <i className={`fas ${tab.icon}`} style={{ marginRight: 6 }}></i>{tab.label}
          </button>
        ))}
      </div>

      {loading && (
        <div style={{ textAlign: 'center', padding: 60 }}>
          <div style={{ width: 40, height: 40, border: '3px solid #e8ddd0', borderTopColor: '#ea6645', borderRadius: '50%', animation: 'spin 1s linear infinite', margin: '0 auto 16px' }}></div>
          <p style={{ color: '#6b7280' }}>Loading staff records...</p>
        </div>
      )}

      {!loading && activeTab === 'overview' && (
        <div>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 16, marginBottom: 24 }}>
            <StatCard icon="fa-users" label="Total HR Profiles" value={profiles.length} color="#3b82f6" />
            <StatCard icon="fa-file-export" label="Staff Returns" value={returns.length} color="#10b981" />
            <StatCard icon="fa-exchange-alt" label="Active Transfers" value={transfers.filter((t: any) => t.status === 'PENDING' || t.status === 'APPROVED').length} color="#f59e0b" />
            <StatCard icon="fa-check-circle" label="Synced Profiles" value={syncStatus?.synced || 0} color="#8b5cf6" />
          </div>
          {analytics && (
            <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0', marginBottom: 24 }}>
              <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>Workforce Summary</h3>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12 }}>
                <div><p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Total Staff</p><p style={{ fontSize: 24, fontWeight: 700, color: '#1a1a2e' }}>{analytics.total || 0}</p></div>
                <div><p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Active</p><p style={{ fontSize: 24, fontWeight: 700, color: '#10b981' }}>{analytics.statusBreakdown?.ACTIVE || 0}</p></div>
                <div><p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Avg Years in Service</p><p style={{ fontSize: 24, fontWeight: 700, color: '#1a1a2e' }}>{analytics.avgYearsInService || 0}</p></div>
                <div><p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Permanent</p><p style={{ fontSize: 24, fontWeight: 700, color: '#3b82f6' }}>{analytics.typeBreakdown?.PERMANENT || 0}</p></div>
              </div>
            </div>
          )}
          <div style={{ background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 12, padding: 20 }}>
            <h3 style={{ fontSize: 14, fontWeight: 600, color: '#92400e', marginBottom: 8 }}><i className="fas fa-info-circle" style={{ marginRight: 6 }}></i>About This Module</h3>
            <p style={{ fontSize: 13, color: '#92400e', lineHeight: 1.6 }}>The Staff Returns & HR Intelligence Hub is a synchronized enterprise premium extension layer. It works alongside your existing staff registration system — fetching data from it, not replacing it. Use the tabs above to manage HR profiles, generate staff returns, handle transfers, track qualifications, and access workforce analytics.</p>
          </div>
        </div>
      )}

      {!loading && activeTab === 'profiles' && (
        <ProfilesGrid profiles={profiles} onRefresh={fetchData} />
      )}

      {!loading && activeTab === 'returns' && (
        <ReturnsTabWithTemplates profiles={profiles} templates={templates} submissions={submissions} templateLoadError={templateLoadError} refreshVersion={refreshVersion} onRefresh={() => { fetchData(); fetchTemplates(); }} />
      )}

      {!loading && activeTab === 'transfers' && (
        <TransfersTab transfers={transfers} onRefresh={fetchData} profiles={profiles} />
      )}

      {!loading && activeTab === 'qualifications' && (
        <QualificationsTab profiles={profiles} onRefresh={fetchData} />
      )}

      {!loading && activeTab === 'sync' && (
        <SyncTab syncStatus={syncStatus} syncHistory={syncHistory} onSyncAll={handleSyncAll} />
      )}

      {!loading && activeTab === 'analytics' && analytics && (
        <AnalyticsTab analytics={analytics} />
      )}
    </div>
  );
}

function StatCard({ icon, label, value, color }: { icon: string; label: string; value: number; color: string }) {
  return (
    <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
        <div style={{ width: 44, height: 44, borderRadius: 10, background: `${color}15`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <i className={`fas ${icon}`} style={{ color, fontSize: 18 }}></i>
        </div>
        <div>
          <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 2 }}>{label}</p>
          <p style={{ fontSize: 22, fontWeight: 700, color: '#1a1a2e' }}>{value}</p>
        </div>
      </div>
    </div>
  );
}

function ProfilesGrid({ profiles, onRefresh }: { profiles: any[]; onRefresh: () => void }) {
  console.log('[ProfilesGrid] profiles:', profiles);
  const gridRef = useRef<AgGridReact>(null);
  const [searchText, setSearchText] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingProfile, setEditingProfile] = useState<any>(null);
  const [form, setForm] = useState<any>({});
  const [saving, setSaving] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [gridError, setGridError] = useState<string | null>(null);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3000);
  };

  const colDefs = useMemo<ColDef[]>(() => {
    const baseCols: ColDef[] = [
      { field: 'staffId', headerName: 'Staff ID', width: 100, pinned: 'left', filter: 'agTextColumnFilter' },
      { field: 'employeeNumber', headerName: 'Employee No', width: 110, filter: 'agTextColumnFilter' },
      { field: 'teacherName', headerName: 'Teacher Name', width: 150, filter: 'agTextColumnFilter' },
      { field: 'gender', headerName: 'Gender', width: 80 },
      { field: 'employmentStatus', headerName: 'Status', width: 90, cellRenderer: (p: ICellRendererParams) => <StatusBadge status={p.value} /> },
      { field: 'employmentType', headerName: 'Type', width: 100 },
      { field: 'gradeLevel', headerName: 'Grade', width: 70 },
      { field: 'step', headerName: 'Step', width: 60, type: 'numericColumn' },
      { field: 'province', headerName: 'Province', width: 100 },
      { field: 'district', headerName: 'District', width: 100 },
      { field: 'station', headerName: 'Station', width: 120 },
      { field: 'substantivePosition', headerName: 'Substantive Position', width: 140 },
      { field: 'currentPosition', headerName: 'Current Position', width: 140 },
      { field: 'academicQualification', headerName: 'Academic Qualification', width: 140 },
      { field: 'professionalQualification', headerName: 'Professional Qualification', width: 150 },
      { field: 'emailAddress', headerName: 'Email', width: 160 },
      { field: 'phoneNumber', headerName: 'Phone', width: 120 },
      { field: 'nrcNumber', headerName: 'NRC', width: 120 },
      { field: 'syncStatus', headerName: 'Sync', width: 80, cellRenderer: (p: ICellRendererParams) => <StatusBadge status={p.value} /> },
    ];
    return baseCols;
  }, []);

  const defaultColDef = useMemo<ColDef>(() => ({
    resizable: true,
    sortable: true,
    filter: true,
    floatingFilter: true,
    minWidth: 60,
  }), []);

  const onGridReady = useCallback((params: GridReadyEvent) => {
    params.api.sizeColumnsToFit();
  }, []);

  const handleExportExcel = async () => {
    setExporting(true);
    try {
      const res = await premiumStaffRecordsApi.exportProfilesExcel();
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = 'staff_profiles.xlsx';
      a.click();
      window.URL.revokeObjectURL(url);
    } catch { }
    setExporting(false);
  };

  const openCreate = () => {
    setEditingProfile(null);
    const empty: any = {};
    ALL_PROFILE_FIELDS.forEach(f => { empty[f] = ''; });
    empty.employmentStatus = 'ACTIVE';
    empty.employmentType = 'TEACHING';
    empty.gender = 'Male';
    setForm(empty);
    setShowModal(true);
  };

  const openEdit = (profile: any) => {
    setEditingProfile(profile);
    const f: any = {};
    ALL_PROFILE_FIELDS.forEach(field => {
      f[field] = profile[field] !== null && profile[field] !== undefined ? profile[field] : '';
    });
    setForm(f);
    setShowModal(true);
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const payload: any = {};
      ALL_PROFILE_FIELDS.forEach(f => {
        if (form[f] !== null && form[f] !== undefined) {
          payload[f] = form[f] === '' ? null : form[f];
        }
      });

      if (editingProfile) {
        await premiumStaffRecordsApi.updateProfile(editingProfile.id, payload);
        showToast('success', 'Profile updated successfully');
      } else {
        await premiumStaffRecordsApi.createProfile(payload);
        showToast('success', 'Profile created successfully');
      }
      setShowModal(false);
      onRefresh();
    } catch (err: any) {
      const msg = err?.response?.data?.message || err?.code || err?.message || 'Failed to save profile';
      showToast('error', msg);
      console.error('handleSave error:', { code: err?.code, message: err?.message, response: err?.response });
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string, name: string) => {
    if (!confirm(`Delete HR profile for "${name}"? This cannot be undone.`)) return;
    try {
      await premiumStaffRecordsApi.deleteProfile(id);
      showToast('success', 'Profile deleted');
      onRefresh();
    } catch (err: any) {
      showToast('error', err?.response?.data?.message || 'Failed to delete profile');
    }
  };

  const modalFieldRows: { fields: string[]; cols?: number }[] = [
    { fields: ['teacherName', 'employeeNumber', 'gender'] },
    { fields: ['dateOfBirth', 'maritalStatus', 'nationality'] },
    { fields: ['nrcNumber', 'tsNumber', 'aesNumber'] },
    { fields: ['emailAddress', 'phoneNumber'] },
    { fields: ['substantivePosition', 'substantiveScale', 'currentPosition'] },
    { fields: ['actingPosition', 'administration', 'actingType'] },
    { fields: ['province', 'district', 'station'] },
    { fields: ['employmentStatus', 'employmentType', 'gradeLevel', 'step'] },
    { fields: ['dateOfFirstAppointment', 'dateOfPresentAppointment', 'dateOfActingAppointment'] },
    { fields: ['confirmed', 'expectedConfirmationDate'] },
    { fields: ['allowancesEntitled', 'payrollPoint'] },
    { fields: ['contractEffectiveDate', 'contractNormalised', 'contractEnd'] },
    { fields: ['retirementDate'] },
    { fields: ['academicQualification', 'professionalQualification', 'yearOfQualification', 'specialization'] },
    { fields: ['taxId', 'pensionNumber'] },
    { fields: ['bankName', 'bankBranch', 'bankAccount'] },
    { fields: ['socialSecurityNumber'] },
    { fields: ['nextOfKin', 'nextOfKinContact', 'nextOfKinRelationship'] },
  ];

  const renderField = (field: string, val: any) => {
    const isDate = field.toLowerCase().includes('date');
    const isBool = field === 'confirmed' || field === 'contractNormalised';
    const isSelect = ['gender', 'employmentStatus', 'employmentType', 'maritalStatus'].includes(field);

    if (isBool) {
      return (
        <label key={field} style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12 }}>
          <input type="checkbox" checked={val === true || val === 'true'} onChange={e => setForm((p: any) => ({ ...p, [field]: e.target.checked }))} />
          <span style={{ fontSize: 13, color: '#374151' }}>{LABEL_MAP[field] || field}</span>
        </label>
      );
    }

    if (isSelect) {
      return (
        <div key={field} style={{ marginBottom: 12 }}>
          <label style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 4, display: 'block' }}>{LABEL_MAP[field] || field}</label>
          <select
            value={val || ''}
            onChange={e => setForm((p: any) => ({ ...p, [field]: e.target.value }))}
            style={{ width: '100%', padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13, background: '#fff' }}
          >
            <option value="">Select...</option>
            {field === 'gender' && ['Male', 'Female'].map(o => <option key={o} value={o}>{o}</option>)}
            {field === 'employmentStatus' && ['ACTIVE', 'INACTIVE', 'SUSPENDED', 'RETIRED', 'TRANSFERRED'].map(o => <option key={o} value={o}>{o}</option>)}
            {field === 'employmentType' && ['TEACHING', 'NON_TEACHING', 'PERMANENT', 'CONTRACT', 'TEMPORARY'].map(o => <option key={o} value={o}>{o}</option>)}
            {field === 'maritalStatus' && ['Single', 'Married', 'Divorced', 'Widowed'].map(o => <option key={o} value={o}>{o}</option>)}
          </select>
        </div>
      );
    }

    return (
      <div key={field} style={{ marginBottom: 12 }}>
        <label style={{ fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 4, display: 'block' }}>{LABEL_MAP[field] || field}</label>
        <input
          type={isDate ? 'date' : 'text'}
          value={val || ''}
          onChange={e => setForm((p: any) => ({ ...p, [field]: e.target.value }))}
          placeholder={LABEL_MAP[field] || field}
          style={{ width: '100%', padding: '8px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13 }}
        />
      </div>
    );
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
        <h3 style={{ fontSize: 16, fontWeight: 600 }}>HR Profiles ({profiles.length})</h3>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            type="text"
            placeholder="Search profiles..."
            value={searchText}
            onChange={e => {
              setSearchText(e.target.value);
              gridRef.current?.api.setGridOption('quickFilterText', e.target.value);
            }}
            style={{ padding: '6px 12px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13, width: 200 }}
          />
          <button onClick={openCreate} style={{ padding: '6px 14px', background: '#ea6645', color: '#fff', border: 'none', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>
            <i className="fas fa-plus" style={{ marginRight: 6 }}></i>New Profile
          </button>
          <button onClick={handleExportExcel} disabled={exporting} style={{ padding: '6px 14px', background: exporting ? '#d1d5db' : '#059669', color: '#fff', border: 'none', borderRadius: 6, cursor: exporting ? 'not-allowed' : 'pointer', fontSize: 13 }}>
            <i className={`fas ${exporting ? 'fa-spinner fa-spin' : 'fa-file-excel'}`} style={{ marginRight: 6 }}></i>{exporting ? 'Exporting...' : 'Export Excel'}
          </button>
        </div>
      </div>
      <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', overflow: 'hidden' }}>
        {gridError ? (
         <div style={{ overflowX: 'auto' }}>
            <table className="hr-returns-table" style={{ fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Staff ID</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Employee No</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Teacher Name</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Gender</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Status</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Type</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Grade</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {profiles.map((p: any) => (
                  <tr key={p.id || p.staffId} style={{ borderTop: '1px solid #f3eee8', cursor: 'pointer' }} onDoubleClick={() => openEdit(p)}>
                    <td style={{ padding: '8px 12px' }}>{p.staffId?.slice(0, 8) || '-'}</td>
                    <td style={{ padding: '8px 12px' }}>{p.employeeNumber || '-'}</td>
                    <td style={{ padding: '8px 12px', fontWeight: 500 }}>{p.teacherName || '-'}</td>
                    <td style={{ padding: '8px 12px' }}>{p.gender || '-'}</td>
                    <td style={{ padding: '8px 12px' }}><StatusBadge status={p.employmentStatus} /></td>
                    <td style={{ padding: '8px 12px' }}>{p.employmentType || '-'}</td>
                    <td style={{ padding: '8px 12px' }}>{p.gradeLevel || '-'}</td>
                    <td style={{ padding: '8px 12px' }}>
                      <button onClick={() => openEdit(p)} style={{ padding: '4px 8px', background: '#fef3c7', color: '#92400e', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12, marginRight: 4 }}>Edit</button>
                      <button onClick={() => handleDelete(p.id, p.teacherName)} style={{ padding: '4px 8px', background: '#fecaca', color: '#dc2626', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>Delete</button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {profiles.length === 0 && <div style={{ padding: 40, textAlign: 'center', color: '#6b7280' }}>No profiles found.</div>}
          </div>
        ) : (
          <div className="staff-records-grid" style={{ height: 'calc(100vh - 280px)', width: '100%', minHeight: 300 }}>
            <AgGridReact
              ref={gridRef}
              rowData={profiles}
              columnDefs={colDefs}
              defaultColDef={defaultColDef}
              theme={themeQuartz}
              onGridReady={onGridReady}
              getRowId={(params) => params.data.id || params.data.staffId}
              animateRows={true}
              enableCellTextSelection={true}
              ensureDomOrder={true}
              rowSelection={{ type: 'single' }}
              pagination={true}
              paginationPageSize={50}
              paginationPageSizeSelector={[50, 100, 200, 500]}
              quickFilterText={searchText}
              onRowDoubleClicked={(e) => openEdit(e.data)}
              onGridSizeChanged={() => gridRef.current?.api.sizeColumnsToFit()}
              onFirstDataRendered={(p) => p.api.sizeColumnsToFit()}
            />
          </div>
        )}
      </div>


      {showModal && (
        <div style={{
          position: 'fixed', top: 0, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.5)',
          display: 'flex', justifyContent: 'center', alignItems: 'center', zIndex: 9999
        }}>
          <div style={{
            background: '#fff', borderRadius: 16, width: '90%', maxWidth: 800, maxHeight: '90vh',
            overflow: 'hidden', display: 'flex', flexDirection: 'column'
          }}>
            <div style={{ padding: '16px 24px', borderBottom: '1px solid #e8ddd0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ fontSize: 18, fontWeight: 700, color: '#1a1a2e', margin: 0 }}>
                <i className="fas fa-id-badge" style={{ marginRight: 8, color: '#ea6645' }}></i>
                {editingProfile ? 'Edit HR Profile' : 'Create HR Profile'}
              </h3>
              <button onClick={() => setShowModal(false)} style={{ background: 'none', border: 'none', fontSize: 20, cursor: 'pointer', color: '#6b7280' }}>&times;</button>
            </div>
            <div style={{ padding: '16px 24px', overflowY: 'auto', flex: 1 }}>
              {modalFieldRows.map((row, ri) => (
                <div key={ri} style={{ borderBottom: ri < modalFieldRows.length - 1 ? '1px solid #f3eee8' : 'none', paddingBottom: ri < modalFieldRows.length - 1 ? 4 : 0, marginBottom: ri < modalFieldRows.length - 1 ? 4 : 0 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: `repeat(${row.cols || row.fields.length}, 1fr)`, gap: 12 }}>
                    {row.fields.map(f => renderField(f, form[f]))}
                  </div>
                </div>
              ))}
            </div>
            <div style={{ padding: '12px 24px', borderTop: '1px solid #e8ddd0', display: 'flex', justifyContent: 'flex-end', gap: 8, background: '#f9fafb' }}>
              <button onClick={() => setShowModal(false)} style={{ padding: '8px 20px', background: '#f3f4f6', color: '#374151', border: '1px solid #d1d5db', borderRadius: 6, cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>Cancel</button>
              {editingProfile && (
                <button onClick={() => handleDelete(editingProfile.id, editingProfile.teacherName)} style={{ padding: '8px 20px', background: '#fef2f2', color: '#dc2626', border: '1px solid #fecaca', borderRadius: 6, cursor: 'pointer', fontSize: 14, fontWeight: 500 }}>Delete</button>
              )}
              <button onClick={handleSave} disabled={saving} style={{ padding: '8px 20px', background: saving ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 6, cursor: saving ? 'not-allowed' : 'pointer', fontSize: 14, fontWeight: 600 }}>
                <i className={`fas ${saving ? 'fa-spinner fa-spin' : 'fa-save'}`} style={{ marginRight: 6 }}></i>{saving ? 'Saving...' : editingProfile ? 'Update Profile' : 'Create Profile'}
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{
          position: 'fixed', bottom: 24, right: 24, zIndex: 99999,
          padding: '12px 20px', borderRadius: 8, fontSize: 14, fontWeight: 500,
          background: toast.type === 'success' ? '#059669' : '#dc2626',
          color: '#fff', boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
        }}>
          {toast.type === 'success' ? '✓ ' : '✕ '}{toast.text}
        </div>
      )}
    </div>
  );
}

function ReturnsTabWithTemplates({ profiles, templates, submissions, templateLoadError, refreshVersion, onRefresh }: { profiles: any[]; templates: any[]; submissions: any[]; templateLoadError: string | null; refreshVersion: number; onRefresh: () => void }) {
  const [activeSubTab, setActiveSubTab] = useState<'templates' | 'submissions'>('templates');
  const [editTemplate, setEditTemplate] = useState<any>(null);
  const [templateColumns, setTemplateColumns] = useState<any[]>([]);
  const [templateName, setTemplateName] = useState('');
  const [templatePeriod, setTemplatePeriod] = useState('');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(null);
  const selectedTemplateIdRef = useRef<string | null>(null);
  const [selectedColumnId, setSelectedColumnId] = useState<string | null>(null);
  const [columnInsertDirection, setColumnInsertDirection] = useState<'before' | 'after' | null>(null);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [sampleRows, setSampleRows] = useState<any[]>([]);
  const [selectedSampleRow, setSelectedSampleRow] = useState<number | null>(null);
  const [btnLoading, setBtnLoading] = useState<Record<string, boolean>>({});
  const [compileResult, setCompileResult] = useState<any>(null);
  const [activeSheetKey, setActiveSheetKey] = useState('main');
  const [sheetNameDraft, setSheetNameDraft] = useState('Main Return');
  const [uploadStaffType, setUploadStaffType] = useState<'TEACHING' | 'NON_TEACHING' | 'BOTH'>('TEACHING');

  const withBtnLoading = useCallback(async (key: string, fn: () => Promise<void>) => {
    setBtnLoading(prev => ({ ...prev, [key]: true }));
    try { await fn(); } finally { setBtnLoading(prev => ({ ...prev, [key]: false })); }
  }, []);

  const showToast = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    setTimeout(() => setToast(null), 3000);
  };

  const fetchColumns = useCallback(async (templateId: string) => {
    try {
      const res = await premiumStaffRecordsApi.getTemplateById(templateId);
      const t = res.data?.data || res.data;
      if (t?.columns) setTemplateColumns(t.columns);
      else setTemplateColumns([]);
      setEditTemplate(t);
       setTemplateName(t?.name || '');
       setActiveSheetKey(t?.config?.sheets?.[0]?.key || 'main');
       setSheetNameDraft(t?.config?.sheets?.[0]?.label || t?.config?.sheets?.[0]?.name || 'Main Return');
      setSelectedColumnId(null);
      setColumnInsertDirection(null);
      setSelectedSampleRow(null);
      setSampleRows([]);
      selectedTemplateIdRef.current = templateId;
    } catch {
      setTemplateColumns([]);
    }
  }, []);

  const handleCreateTemplate = async () => {
    withBtnLoading('createTemplate', async () => {
      try {
        await premiumStaffRecordsApi.createTemplate({ name: 'New Return Template', returnType: 'MONTHLY', category: 'DISTRICT' });
        showToast('success', 'Template created');
        onRefresh();
      } catch {
        showToast('error', 'Failed to create template');
      }
    });
  };

  const handleUploadTemplate = async (file?: File) => {
    if (!file) return;
    await withBtnLoading('uploadTemplate', async () => {
      try {
        const response = await premiumStaffRecordsApi.uploadTemplate(file, { staffType: uploadStaffType });
        const uploaded = response.data?.data || response.data;
        showToast('success', `Imported ${uploaded?.columns?.length || 0} fields from ${file.name}`);
        onRefresh();
        if (uploaded?.id) {
          setSelectedTemplateId(uploaded.id);
          fetchColumns(uploaded.id);
        }
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Could not import the Excel template';
        showToast('error', Array.isArray(message) ? message.join(', ') : message);
      }
    });
  };

  const handleSaveTemplate = async () => {
    if (!editTemplate?.id) return;
    withBtnLoading('saveTemplate', async () => {
      try {
        const config = editTemplate.config || {};
        const sheets = (Array.isArray(config.sheets) && config.sheets.length ? config.sheets : [{ key: 'main', name: config.sheetName || 'Main Return', label: 'Main Return' }]).map((sheet: any) => sheet.key === activeSheetKey ? { ...sheet, name: sheetNameDraft.trim() || sheet.name || 'Main Return', label: sheetNameDraft.trim() || sheet.label || 'Main Return' } : sheet);
        await premiumStaffRecordsApi.updateTemplate(editTemplate.id, { name: templateName, config: { ...config, sheets } });
        showToast('success', 'Template saved');
        onRefresh();
      } catch {
        showToast('error', 'Failed to save template');
      }
    });
  };

  const templateSheets = (editTemplate?.config?.sheets?.length ? editTemplate.config.sheets : [{ key: 'main', label: 'Main Return', name: editTemplate?.config?.sheetName || 'Main Return' }]);
  const activeSheet = templateSheets.find((sheet: any) => sheet.key === activeSheetKey) || templateSheets[0];
  const sheetColumns = templateColumns.filter((column: any) => String(column.validationRules?.sheetKey || 'main') === String(activeSheet?.key || 'main'));

  const handleAddSheet = async () => {
    if (!editTemplate?.id) return;
    const key = `sheet_${Date.now()}`;
    const additionalNumber = templateSheets.filter((sheet: any) => String(sheet.key) !== 'main').length + 1;
    const sheetName = `Additional Return ${additionalNumber}`;
    const nextSheets = [...templateSheets, { key, name: sheetName, label: sheetName, headerRow: 1, dataStartRow: 2, inheritInstitutionHeader: true }];
    await withBtnLoading('addSheet', async () => {
      try {
        const response = await premiumStaffRecordsApi.updateTemplate(editTemplate.id, { config: { ...(editTemplate.config || {}), sheets: nextSheets } });
        const updated = response.data?.data || response.data;
        setEditTemplate(updated);
        setActiveSheetKey(key);
        setSheetNameDraft(sheetName);
        showToast('success', 'Worksheet added');
      } catch { showToast('error', 'Failed to add worksheet'); }
    });
  };

  const handleRenameSheet = async (sheet: any, label: string) => {
    if (!editTemplate?.id || !label.trim()) return;
    const nextSheets = templateSheets.map((item: any) => item.key === sheet.key ? { ...item, label: label.trim(), name: label.trim() } : item);
    try {
      const response = await premiumStaffRecordsApi.updateTemplate(editTemplate.id, { config: { ...(editTemplate.config || {}), sheets: nextSheets } });
      setEditTemplate(response.data?.data || response.data);
      setSheetNameDraft(label.trim());
    } catch { showToast('error', 'Failed to rename worksheet'); }
  };

  const handleAddColumn = async () => {
    const tid = selectedTemplateIdRef.current;
    if (!tid) return;
    withBtnLoading('addColumn', async () => {
      try {
        await premiumStaffRecordsApi.addColumn(tid, {
          columnName: `field_${Date.now()}`,
          columnLabel: 'New Field',
           columnOrder: sheetColumns.length + 1,
          dataType: 'string',
          isRequired: false,
          isEditable: true,
           isVisible: true,
           validationRules: { sheetKey: activeSheet?.key || 'main' },
        });
        showToast('success', 'Column added');
        fetchColumns(tid);
      } catch (err: any) {
        showToast('error', err?.response?.data?.message || 'Failed to add column');
      }
    });
  };

  const handleInsertColumn = async (columnId: string, direction: 'before' | 'after') => {
    const tid = selectedTemplateIdRef.current;
    if (!tid) return;
     const sorted = [...sheetColumns].sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0));
    const selectedIndex = sorted.findIndex((column: any) => column.id === columnId);
    if (selectedIndex < 0) return;
    setColumnInsertDirection(direction);
    withBtnLoading('insertColumn', async () => {
      try {
        const columnName = `field_${Date.now()}`;
        const response = await premiumStaffRecordsApi.insertColumn(tid, {
          selectedColumnId: columnId,
          direction,
          columnName,
          columnLabel: 'New Field',
          dataType: 'string',
          isRequired: false,
          isEditable: true,
           isVisible: true,
           validationRules: { sheetKey: activeSheet?.key || 'main' },
        });
        let created = response.data?.data || response.data;
        if (Array.isArray(created)) created = created[created.length - 1];
        if (!created?.id) throw new Error('The server did not return the inserted column.');
        setSelectedColumnId(created.id);
        showToast('success', `Column inserted ${direction === 'before' ? 'before' : 'after'} the selected column`);
        fetchColumns(tid);
      } catch (err: any) {
        const message = err?.response?.data?.message || err?.message || 'Failed to insert column';
        showToast('error', Array.isArray(message) ? message.join(', ') : message);
      } finally {
        setColumnInsertDirection(null);
      }
    });
  };

  const handleDeleteColumn = async (columnId: string) => {
    withBtnLoading(`deleteCol_${columnId}`, async () => {
      try {
        await premiumStaffRecordsApi.deleteColumn(columnId);
        showToast('success', 'Column deleted');
        const tid = selectedTemplateIdRef.current;
        if (tid) fetchColumns(tid);
      } catch {
        showToast('error', 'Failed to delete column');
      }
    });
  };

  const handleColumnToggle = async (column: any) => {
    withBtnLoading(`toggle_${column.id}`, async () => {
      try {
        await premiumStaffRecordsApi.updateColumn(column.id, { isVisible: !column.isVisible });
        const tid = selectedTemplateIdRef.current;
        if (tid) fetchColumns(tid);
      } catch {
        showToast('error', 'Failed to update column');
      }
    });
  };

  const handleColumnRename = async (columnId: string, newName: string) => {
    try {
      await premiumStaffRecordsApi.updateColumn(columnId, { columnLabel: newName });
      const tid = selectedTemplateIdRef.current;
      if (tid) fetchColumns(tid);
    } catch {
      showToast('error', 'Failed to rename column');
    }
  };

  const DATA_TYPES = ['string', 'number', 'date', 'boolean', 'email', 'phone', 'textarea', 'select', 'currency'];

  const handleColumnTypeChange = async (columnId: string, dataType: string) => {
    try {
      await premiumStaffRecordsApi.updateColumn(columnId, { dataType });
      showToast('success', `Type changed to ${dataType}`);
      const tid = selectedTemplateIdRef.current;
      if (tid) fetchColumns(tid);
    } catch {
      showToast('error', 'Failed to update column type');
    }
  };

  const handleToggleRequired = async (column: any) => {
    withBtnLoading(`req_${column.id}`, async () => {
      try {
        await premiumStaffRecordsApi.updateColumn(column.id, { isRequired: !column.isRequired });
        const tid = selectedTemplateIdRef.current;
        if (tid) fetchColumns(tid);
      } catch {
        showToast('error', 'Failed to update column');
      }
    });
  };

  const handleToggleEditable = async (column: any) => {
    withBtnLoading(`edit_${column.id}`, async () => {
      try {
        await premiumStaffRecordsApi.updateColumn(column.id, { isEditable: !(column.isEditable !== false) });
        const tid = selectedTemplateIdRef.current;
        if (tid) fetchColumns(tid);
      } catch {
        showToast('error', 'Failed to update column');
      }
    });
  };

  const handleReorderColumn = async (columnId: string, direction: 'up' | 'down') => {
    const tid = selectedTemplateIdRef.current;
    if (!tid) return;
    const sorted = [...sheetColumns].sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0));
    const idx = sorted.findIndex((c: any) => c.id === columnId);
    if (idx < 0) return;
    if (direction === 'up' && idx === 0) return;
    if (direction === 'down' && idx === sorted.length - 1) return;
    const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
    [sorted[idx].columnOrder, sorted[swapIdx].columnOrder] = [sorted[swapIdx].columnOrder, sorted[idx].columnOrder];
    const reordered = sorted.map((c: any) => ({ id: c.id, order: c.columnOrder }));
    withBtnLoading(`reorder_${columnId}`, async () => {
      try {
        await premiumStaffRecordsApi.reorderColumns(tid, reordered);
        showToast('success', 'Column reordered');
        fetchColumns(tid);
      } catch {
        showToast('error', 'Failed to reorder columns');
      }
    });
  };

  const createBlankSampleRow = () => {
    const row: Record<string, any> = {};
    [...sheetColumns].sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0)).forEach((column: any) => {
      const dataType = String(column.dataType || '').toLowerCase();
      row[column.columnName] = dataType === 'number' || dataType === 'currency' ? 0 : dataType === 'boolean' ? false : dataType === 'date' ? new Date().toISOString().slice(0, 10) : '';
    });
    return row;
  };

  const handleInsertSampleRow = (direction: 'above' | 'below') => {
    const newRow = createBlankSampleRow();
    if (selectedSampleRow === null) {
      setSampleRows(rows => [...rows, newRow]);
      setSelectedSampleRow(sampleRows.length);
      return;
    }
    const insertIndex = direction === 'above' ? selectedSampleRow : selectedSampleRow + 1;
    setSampleRows(rows => {
      const next = [...rows];
      next.splice(insertIndex, 0, newRow);
      return next;
    });
    setSelectedSampleRow(insertIndex);
  };

  const handleExportTemplate = async (templateId: string) => {
    withBtnLoading(`export_${templateId}`, async () => {
      try {
        const res = await premiumStaffRecordsApi.exportTemplateExcel(templateId);
        const url = window.URL.createObjectURL(new Blob([res.data]));
        const a = document.createElement('a');
        a.href = url;
        a.download = `template_${templateId}.xlsx`;
        a.click();
        window.URL.revokeObjectURL(url);
      } catch { }
    });
  };

  const handleQuickCompile = async (templateId: string) => {
    withBtnLoading(`compile_${templateId}`, async () => {
      const period = templatePeriod || new Date().toISOString().slice(0, 7);
      try {
        const response = await premiumStaffRecordsApi.quickCompile({
          templateId,
          period,
        });
        const payload = response.data;
        const result = payload?.data?.id ? payload.data : payload;
        setCompileResult(result);
        showToast('success', 'Staff records loaded into the configured return');
        onRefresh();
      } catch (err: any) {
        const timedOut = err?.code === 'ECONNABORTED' || err?.code === 'ETIMEDOUT';
        if (timedOut) {
          for (let attempt = 0; attempt < 6; attempt += 1) {
            await new Promise((resolve) => setTimeout(resolve, 5000));
            try {
              const submissionsResponse = await premiumStaffRecordsApi.getSubmissions(templateId);
              const submissions = submissionsResponse.data?.data || submissionsResponse.data || [];
              const completedDraft = submissions.find((submission: any) => submission.period === period && submission.status === 'DRAFT' && Array.isArray(submission.data) && submission.data.length > 0);
              if (completedDraft) {
                setCompileResult(completedDraft);
                showToast('success', 'Staff records were loaded successfully. The server completed the operation after the initial response timed out.');
                onRefresh();
                return;
              }
            } catch {
              // Keep polling briefly because the compile may still be finishing on the server.
            }
          }
        }
        const message = err?.response?.data?.message || err?.message || 'Could not compile return';
        showToast('error', Array.isArray(message) ? message.join(', ') : message);
      }
    });
  };

  const handleDuplicateTemplate = async (templateId: string) => {
    withBtnLoading(`dup_${templateId}`, async () => {
      try {
        await premiumStaffRecordsApi.duplicateTemplate(templateId);
        onRefresh();
      } catch { }
    });
  };

  const handleDeleteTemplate = async (templateId: string) => {
    if (!confirm('Delete this template and all its columns?')) return;
    withBtnLoading(`del_${templateId}`, async () => {
      try {
        await premiumStaffRecordsApi.deleteTemplate(templateId);
        if (selectedTemplateId === templateId) { setSelectedTemplateId(null); setTemplateColumns([]); setEditTemplate(null); }
        onRefresh();
      } catch { }
    });
  };

  useEffect(() => {
    if (templates.length > 0 && !selectedTemplateId) {
      setSelectedTemplateId(templates[0].id);
      fetchColumns(templates[0].id);
    }
  }, [templates, selectedTemplateId, fetchColumns]);

  useEffect(() => {
    if (activeSheetKey && templateSheets.some((sheet: any) => sheet.key === activeSheetKey)) return;
    setActiveSheetKey(templateSheets[0]?.key || 'main');
  }, [editTemplate?.id]);

  useEffect(() => {
    setSheetNameDraft(activeSheet?.label || activeSheet?.name || 'Main Return');
  }, [activeSheet?.key]);

  return (
     <div className="returns-template-tab">
       <div style={{ background: '#fff', border: '1px solid #94a3b8', borderRadius: 12, padding: 16, marginBottom: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: 0, color: '#111827', fontSize: 17, fontWeight: 700 }}>Canonical Staff Records Available for Returns</h3>
            <p style={{ margin: '4px 0 0', color: '#374151', fontSize: 13 }}>This compact staff list is independent of the configured template columns. Template fields are applied only when you load or export a return.</p>
          </div>
           <div style={{ textAlign: 'right' }}><strong style={{ color: '#111827', fontSize: 20 }}>{profiles.length}</strong><div style={{ color: '#6b7280', fontSize: 11 }}>{profiles.filter((profile: any) => profile.staffType === 'NON_TEACHING').length} Non-Teaching · {profiles.filter((profile: any) => profile.staffType !== 'NON_TEACHING').length} Teaching</div></div>
        </div>
         <div className="staff-canonical-table-wrap">
           <table className="hr-returns-table staff-detected-table" style={{ fontSize: 13 }}>
            <thead><tr><th style={{ padding: '8px 10px' }}>Staff Name</th><th style={{ padding: '8px 10px' }}>Employee No.</th><th style={{ padding: '8px 10px' }}>Type</th><th style={{ padding: '8px 10px' }}>Status</th><th style={{ padding: '8px 10px' }}>Position</th></tr></thead>
            <tbody>
               {profiles.slice(0, 10).map((profile: any) => <tr key={profile.id}><td style={{ padding: '8px 10px', fontWeight: 600 }}>{profile.teacherName || profile.fullName || 'Unnamed staff'}</td><td style={{ padding: '8px 10px' }}>{profile.employeeNumber || '-'}</td><td style={{ padding: '8px 10px', color: profile.staffType === 'NON_TEACHING' ? '#92400e' : '#1d4ed8', fontWeight: 600 }}>{profile.staffType === 'NON_TEACHING' ? 'Non-Teaching' : 'Teaching'}</td><td style={{ padding: '8px 10px' }}><StatusBadge status={profile.employmentStatus} /></td><td style={{ padding: '8px 10px' }}>{profile.currentPosition || profile.substantivePosition || profile.department || '-'}</td></tr>)}
              {profiles.length === 0 && <tr><td colSpan={5} style={{ padding: 16, textAlign: 'center' }}>No staff records detected. Use Sync All Staff to load existing teacher and staff records.</td></tr>}
            </tbody>
          </table>
        </div>
        {profiles.length > 10 && <p style={{ margin: '10px 0 0', color: '#374151', fontSize: 12 }}>Showing 10 of {profiles.length}. Open Staff Records for the complete list.</p>}
      </div>
      {templateLoadError && (
        <div style={{ background: '#fff7ed', border: '1px solid #c2410c', color: '#7c2d12', borderRadius: 8, padding: 12, marginBottom: 16, fontSize: 13 }}>
          <strong>Return templates need attention:</strong> {templateLoadError}
          <div style={{ marginTop: 4 }}>Existing staff records remain available. An administrator should apply the Institutional Returns database migration and redeploy the backend.</div>
        </div>
      )}
      <div style={{ display: 'flex', gap: 4, borderBottom: '2px solid #e8ddd0', marginBottom: 16 }}>
        <button onClick={() => setActiveSubTab('templates')} style={{ padding: '8px 16px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 14, fontWeight: activeSubTab === 'templates' ? 600 : 400, color: activeSubTab === 'templates' ? '#ea6645' : '#6b7280', borderBottom: activeSubTab === 'templates' ? '2px solid #ea6645' : '2px solid transparent', marginBottom: -2 }}>Template Configurator</button>
        <button onClick={() => setActiveSubTab('submissions')} style={{ padding: '8px 16px', border: 'none', background: 'transparent', cursor: 'pointer', fontSize: 14, fontWeight: activeSubTab === 'submissions' ? 600 : 400, color: activeSubTab === 'submissions' ? '#ea6645' : '#6b7280', borderBottom: activeSubTab === 'submissions' ? '2px solid #ea6645' : '2px solid transparent', marginBottom: -2 }}>Submissions</button>
      </div>

      {activeSubTab === 'templates' && (
         <div className="template-configurator">
            <div className="template-configurator-sidebar">
             <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', overflow: 'hidden' }}>
               <div style={{ padding: 12, borderBottom: '1px solid #e8ddd0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                 <span style={{ fontWeight: 600, fontSize: 14 }}>Templates</span>
                 <button onClick={handleCreateTemplate} disabled={btnLoading['createTemplate']} style={{ padding: '4px 10px', background: btnLoading['createTemplate'] ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 4, cursor: btnLoading['createTemplate'] ? 'not-allowed' : 'pointer', fontSize: 12 }}><i className={`fas ${btnLoading['createTemplate'] ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i></button>
               </div>
               <div style={{ padding: 12, borderBottom: '1px solid #e8ddd0', background: '#fffaf5' }}>
                 <div style={{ fontSize: 12, fontWeight: 700, color: '#374151', marginBottom: 6 }}>Import District / Province Excel</div>
                 <select value={uploadStaffType} onChange={e => setUploadStaffType(e.target.value as any)} style={{ width: '100%', padding: '6px 8px', border: '1px solid #d1d5db', borderRadius: 5, fontSize: 12, marginBottom: 6 }}>
                   <option value="TEACHING">Teaching staff</option>
                   <option value="NON_TEACHING">Non-teaching staff</option>
                   <option value="BOTH">Teaching and non-teaching</option>
                 </select>
                 <label style={{ display: 'block', padding: '7px 8px', border: '1px dashed #ea6645', borderRadius: 5, color: '#c2410c', background: '#fff', cursor: btnLoading['uploadTemplate'] ? 'not-allowed' : 'pointer', textAlign: 'center', fontSize: 12 }}>
                   {btnLoading['uploadTemplate'] ? 'Reading workbook...' : 'Choose .xlsx workbook'}
                   <input type="file" accept=".xlsx,.xlsm" disabled={btnLoading['uploadTemplate']} onChange={e => { const file = e.target.files?.[0]; void handleUploadTemplate(file); e.currentTarget.value = ''; }} style={{ display: 'none' }} />
                 </label>
                 <div style={{ marginTop: 6, fontSize: 11, color: '#6b7280', lineHeight: 1.4 }}>Sheets and original headers are preserved. Fields are mapped automatically and the upload becomes a new version.</div>
               </div>
               {templates.length === 0 ? (
                <div style={{ padding: 20, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No templates yet.</div>
              ) : (
                templates.map((t: any) => (
                  <div key={t.id} onClick={() => { setSelectedTemplateId(t.id); fetchColumns(t.id); }} style={{
                    padding: '10px 12px', cursor: 'pointer', borderBottom: '1px solid #f3eee8',
                    background: selectedTemplateId === t.id ? '#fef3c7' : 'transparent',
                    fontWeight: selectedTemplateId === t.id ? 600 : 400, fontSize: 13
                  }}>
                    <div>{t.name || 'Unnamed Template'}</div>
                    <div style={{ fontSize: 11, color: '#6b7280' }}>{t.authority || 'Institutional'} · v{t.version || '1'}</div>
                  </div>
                ))
              )}
            </div>
          </div>
           <div className="template-configurator-main">
            {editTemplate ? (
              <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', padding: 16 }}>
                <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
                   <input value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="Template name" style={{ flex: 1, padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13 }} />
                   <select value={editTemplate.config?.staffType || 'TEACHING'} onChange={e => setEditTemplate((current: any) => ({ ...current, config: { ...(current?.config || {}), staffType: e.target.value } }))} title="Staff population used by Load Staff Records" style={{ padding: '6px 8px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 12 }}>
                     <option value="TEACHING">Teaching only</option>
                     <option value="NON_TEACHING">Non-teaching only</option>
                     <option value="BOTH">Teaching + non-teaching</option>
                   </select>
                  <button onClick={handleSaveTemplate} disabled={btnLoading['saveTemplate']} style={{ padding: '6px 14px', background: btnLoading['saveTemplate'] ? '#d1d5db' : '#059669', color: '#fff', border: 'none', borderRadius: 6, cursor: btnLoading['saveTemplate'] ? 'not-allowed' : 'pointer', fontSize: 13 }}>{btnLoading['saveTemplate'] ? 'Saving...' : 'Save'}</button>
                  <button onClick={() => handleDuplicateTemplate(editTemplate.id)} disabled={btnLoading[`dup_${editTemplate.id}`]} style={{ padding: '6px 14px', background: btnLoading[`dup_${editTemplate.id}`] ? '#d1d5db' : '#6b7280', color: '#fff', border: 'none', borderRadius: 6, cursor: btnLoading[`dup_${editTemplate.id}`] ? 'not-allowed' : 'pointer', fontSize: 13 }}>{btnLoading[`dup_${editTemplate.id}`] ? 'Duplicating...' : 'Duplicate'}</button>
                  <button onClick={() => handleDeleteTemplate(editTemplate.id)} disabled={btnLoading[`del_${editTemplate.id}`]} style={{ padding: '6px 14px', background: btnLoading[`del_${editTemplate.id}`] ? '#d1d5db' : '#dc2626', color: '#fff', border: 'none', borderRadius: 6, cursor: btnLoading[`del_${editTemplate.id}`] ? 'not-allowed' : 'pointer', fontSize: 13 }}>{btnLoading[`del_${editTemplate.id}`] ? 'Deleting...' : 'Delete'}</button>
                   <button onClick={() => handleQuickCompile(editTemplate.id)} disabled={btnLoading[`compile_${editTemplate.id}`]} title="Populate this configured return from canonical HR records" style={{ padding: '6px 14px', background: btnLoading[`compile_${editTemplate.id}`] ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 6, cursor: btnLoading[`compile_${editTemplate.id}`] ? 'not-allowed' : 'pointer', fontSize: 13 }}><i className={`fas ${btnLoading[`compile_${editTemplate.id}`] ? 'fa-spinner fa-spin' : 'fa-download'}`}></i> {btnLoading[`compile_${editTemplate.id}`] ? 'Loading Staff...' : 'Load Staff Records'}</button>
                   <button onClick={() => handleExportTemplate(editTemplate.id)} disabled={btnLoading[`export_${editTemplate.id}`]} style={{ padding: '6px 14px', background: btnLoading[`export_${editTemplate.id}`] ? '#d1d5db' : '#059669', color: '#fff', border: 'none', borderRadius: 6, cursor: btnLoading[`export_${editTemplate.id}`] ? 'not-allowed' : 'pointer', fontSize: 13 }}><i className={`fas ${btnLoading[`export_${editTemplate.id}`] ? 'fa-spinner fa-spin' : 'fa-file-excel'}`}></i> {btnLoading[`export_${editTemplate.id}`] ? 'Exporting...' : 'Excel'}</button>
                 </div>
                 {compileResult && compileResult.templateId === editTemplate.id && (
                   <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 8, marginBottom: 16 }}>
                     <StatCard icon="fa-users" label="Detected" value={compileResult.summary?.detected || 0} color="#3b82f6" />
                     <StatCard icon="fa-check" label="Complete" value={compileResult.summary?.complete || 0} color="#059669" />
                     <StatCard icon="fa-exclamation-triangle" label="Incomplete" value={compileResult.summary?.incomplete || 0} color="#d97706" />
                     <StatCard icon="fa-times" label="Invalid" value={compileResult.summary?.invalid || 0} color="#dc2626" />
                   </div>
                 )}
                 <div style={{ display: 'flex', gap: 8, alignItems: 'center', marginBottom: 12, flexWrap: 'wrap' }}>
                    {templateSheets.map((sheet: any) => <button key={sheet.key} onClick={() => setActiveSheetKey(sheet.key)} style={{ padding: '6px 10px', border: activeSheet?.key === sheet.key ? '2px solid #c2410c' : '1px solid #d1d5db', borderRadius: 6, background: activeSheet?.key === sheet.key ? '#fff7ed' : '#fff', color: '#374151', cursor: 'pointer', fontSize: 12, fontWeight: activeSheet?.key === sheet.key ? 700 : 500 }}>{sheet.label || sheet.name}</button>)}
                    <button onClick={handleAddSheet} disabled={btnLoading['addSheet']} style={{ padding: '6px 10px', border: '1px dashed #ea6645', borderRadius: 6, background: '#fff', color: '#c2410c', cursor: btnLoading['addSheet'] ? 'not-allowed' : 'pointer', fontSize: 12 }}>+ Add Worksheet</button>
                    {activeSheet && <input key={activeSheet.key} value={sheetNameDraft} onChange={e => setSheetNameDraft(e.target.value)} onBlur={e => handleRenameSheet(activeSheet, e.target.value)} aria-label="Worksheet name" style={{ minWidth: 150, padding: '5px 8px', border: '1px solid #d1d5db', borderRadius: 5, fontSize: 12 }} />}
                 </div>
                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                   <span style={{ fontWeight: 600, fontSize: 14 }}>{activeSheet?.label || 'Worksheet'} Columns ({sheetColumns.length})</span>
                   <button onClick={handleAddColumn} disabled={btnLoading['addColumn']} style={{ padding: '4px 10px', background: btnLoading['addColumn'] ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 4, cursor: btnLoading['addColumn'] ? 'not-allowed' : 'pointer', fontSize: 12 }}><i className={`fas ${btnLoading['addColumn'] ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> {btnLoading['addColumn'] ? 'Adding...' : 'Add Column'}</button>
                 </div>
                 {sheetColumns.length === 0 ? (
                  <div style={{ textAlign: 'center', color: '#6b7280', padding: 20, fontSize: 13 }}>No columns. Add a column to start building your return template.</div>
                ) : (
                  <div>
                     <table className="hr-returns-table template-column-editor" style={{ fontSize: 13 }}>
                      <thead>
                        <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                          <th style={{ padding: '8px 10px', fontWeight: 600, width: 40 }}>#</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Column Name</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Header</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Type</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Required</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Editable</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600 }}>Active</th>
                          <th style={{ padding: '8px 10px', fontWeight: 600, width: 80 }}>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                          {sheetColumns.sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0)).map((col: any, idx: number) => (
                           <tr key={col.id} onClick={() => setSelectedColumnId(col.id)} style={{ borderTop: '1px solid #f3eee8', background: selectedColumnId === col.id ? '#fff7ed' : '#fff', cursor: 'pointer' }}>
                            <td style={{ padding: '6px 10px', color: '#6b7280', fontSize: 11 }}>{idx + 1}</td>
                            <td style={{ padding: '6px 10px', fontFamily: 'monospace', fontSize: 12 }}>{col.columnName}</td>
                            <td style={{ padding: '6px 10px' }}>
                              <input
                                defaultValue={col.columnLabel}
                                onBlur={e => handleColumnRename(col.id, e.target.value)}
                                style={{ width: '100%', border: '1px solid transparent', padding: '2px 4px', borderRadius: 4, fontSize: 13, background: 'transparent' }}
                                onFocus={e => (e.target.style.borderColor = '#d1d5db')}
                              />
                            </td>
                            <td style={{ padding: '6px 10px' }}>
                              <select
                                defaultValue={col.dataType || 'string'}
                                onChange={e => handleColumnTypeChange(col.id, e.target.value)}
                                style={{ padding: '2px 4px', border: '1px solid #d1d5db', borderRadius: 4, fontSize: 12 }}
                              >
                                {DATA_TYPES.map(dt => (
                                  <option key={dt} value={dt}>{dt}</option>
                                ))}
                              </select>
                            </td>
                            <td style={{ padding: '6px 10px' }}>
                              <button
                                onClick={() => handleToggleRequired(col)}
                                disabled={btnLoading[`req_${col.id}`]}
                                style={{ padding: '2px 8px', border: 'none', borderRadius: 4, cursor: btnLoading[`req_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 12, background: btnLoading[`req_${col.id}`] ? '#e5e7eb' : (col.isRequired ? '#dcfce7' : '#f3f4f6'), color: col.isRequired ? '#16a34a' : '#6b7280' }}
                              >{btnLoading[`req_${col.id}`] ? '...' : (col.isRequired ? 'Yes' : 'No')}</button>
                            </td>
                            <td style={{ padding: '6px 10px' }}>
                              <button
                                onClick={() => handleToggleEditable(col)}
                                disabled={btnLoading[`edit_${col.id}`]}
                                style={{ padding: '2px 8px', border: 'none', borderRadius: 4, cursor: btnLoading[`edit_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 12, background: btnLoading[`edit_${col.id}`] ? '#e5e7eb' : (col.isEditable !== false ? '#dcfce7' : '#f3f4f6'), color: col.isEditable !== false ? '#16a34a' : '#6b7280' }}
                              >{btnLoading[`edit_${col.id}`] ? '...' : (col.isEditable !== false ? 'Yes' : 'No')}</button>
                            </td>
                            <td style={{ padding: '6px 10px' }}>
                              <button
                                onClick={() => handleColumnToggle(col)}
                                disabled={btnLoading[`toggle_${col.id}`]}
                                style={{ padding: '2px 8px', border: 'none', borderRadius: 4, cursor: btnLoading[`toggle_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 12, background: btnLoading[`toggle_${col.id}`] ? '#e5e7eb' : (col.isVisible !== false ? '#dcfce7' : '#f3f4f6'), color: col.isVisible !== false ? '#16a34a' : '#6b7280' }}
                              >{btnLoading[`toggle_${col.id}`] ? '...' : (col.isVisible !== false ? 'Active' : 'Off')}</button>
                            </td>
                            <td style={{ padding: '6px 10px' }}>
                              <div style={{ display: 'flex', gap: 2 }}>
                                <button onClick={() => handleReorderColumn(col.id, 'up')} disabled={idx === 0 || !!btnLoading[`reorder_${col.id}`]} style={{ padding: '2px 5px', border: '1px solid #d1d5db', borderRadius: 4, cursor: idx === 0 || btnLoading[`reorder_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 11, background: '#fff', opacity: idx === 0 || btnLoading[`reorder_${col.id}`] ? 0.4 : 1 }}>▲</button>
                               <button onClick={() => handleReorderColumn(col.id, 'down')} disabled={idx === sheetColumns.length - 1 || !!btnLoading[`reorder_${col.id}`]} style={{ padding: '2px 5px', border: '1px solid #d1d5db', borderRadius: 4, cursor: idx === sheetColumns.length - 1 || btnLoading[`reorder_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 11, background: '#fff', opacity: idx === sheetColumns.length - 1 || btnLoading[`reorder_${col.id}`] ? 0.4 : 1 }}>▼</button>
                                <button onClick={() => handleDeleteColumn(col.id)} disabled={btnLoading[`deleteCol_${col.id}`]} style={{ padding: '2px 6px', background: btnLoading[`deleteCol_${col.id}`] ? '#e5e7eb' : '#fecaca', color: '#dc2626', border: 'none', borderRadius: 4, cursor: btnLoading[`deleteCol_${col.id}`] ? 'not-allowed' : 'pointer', fontSize: 11 }}>{btnLoading[`deleteCol_${col.id}`] ? '...' : 'Delete'}</button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                   </div>
                 )}
                 {selectedColumnId && templateColumns.some((column: any) => column.id === selectedColumnId) && (
                   <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, padding: '8px 10px', border: '1px solid #fed7aa', borderRadius: 6, background: '#fff7ed', fontSize: 12 }}>
                     <strong style={{ color: '#9a3412' }}>Selected column:</strong>
                     <span style={{ flex: 1, color: '#7c2d12' }}>{templateColumns.find((column: any) => column.id === selectedColumnId)?.columnLabel || 'New Field'}</span>
                     <button onClick={() => handleInsertColumn(selectedColumnId, 'before')} disabled={!!btnLoading.insertColumn} aria-pressed={columnInsertDirection === 'before'} style={{ padding: '4px 9px', border: columnInsertDirection === 'before' ? '2px solid #c2410c' : '1px solid #fdba74', borderRadius: 4, background: columnInsertDirection === 'before' ? '#fed7aa' : '#fff', color: '#9a3412', cursor: btnLoading.insertColumn ? 'not-allowed' : 'pointer', fontSize: 11, fontWeight: columnInsertDirection === 'before' ? 700 : 500 }}>{columnInsertDirection === 'before' && btnLoading.insertColumn ? 'Inserting...' : 'Insert Before'}</button>
                     <button onClick={() => handleInsertColumn(selectedColumnId, 'after')} disabled={!!btnLoading.insertColumn} aria-pressed={columnInsertDirection === 'after'} style={{ padding: '4px 9px', border: columnInsertDirection === 'after' ? '2px solid #c2410c' : '1px solid #fdba74', borderRadius: 4, background: columnInsertDirection === 'after' ? '#fed7aa' : '#fff', color: '#9a3412', cursor: btnLoading.insertColumn ? 'not-allowed' : 'pointer', fontSize: 11, fontWeight: columnInsertDirection === 'after' ? 700 : 500 }}>{columnInsertDirection === 'after' && btnLoading.insertColumn ? 'Inserting...' : 'Insert After'}</button>
                   </div>
                 )}

                  {sheetColumns.length > 0 && (
                  <div style={{ marginTop: 16, borderTop: '1px solid #e8ddd0', paddingTop: 16 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                      <span style={{ fontWeight: 600, fontSize: 14 }}>Template Preview</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                         <button
                           onClick={() => handleInsertSampleRow('below')}
                          style={{ padding: '4px 10px', background: '#3b82f6', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                        ><i className="fas fa-plus"></i> Add Row
                        </button>
                        <button
                           onClick={() => { setSampleRows([]); setSelectedSampleRow(null); }}
                          style={{ padding: '4px 10px', background: '#6b7280', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}
                        >Clear</button>
                      </div>
                    </div>
                     <div className="template-preview-scroll">
                       <table className="hr-returns-table" style={{ fontSize: 12 }}>
                        <thead>
                          <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                            <th style={{ padding: '6px 8px', fontWeight: 600, width: 30 }}>#</th>
                             {sheetColumns.sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0)).map((col: any) => (
                              <th key={col.id} style={{ padding: '6px 8px', fontWeight: 600, whiteSpace: 'nowrap' }}>
                                {col.columnLabel || col.columnName}
                                {col.isRequired && <span style={{ color: '#dc2626', marginLeft: 2 }}>*</span>}
                                <span style={{ color: '#9ca3af', fontSize: 10, marginLeft: 4, fontWeight: 400 }}>{col.dataType}</span>
                              </th>
                            ))}
                            <th style={{ padding: '6px 8px', fontWeight: 600, width: 50 }}>Actions</th>
                          </tr>
                        </thead>
                        <tbody>
                          {sampleRows.length === 0 ? (
                            <tr>
                               <td colSpan={sheetColumns.length + 2} style={{ padding: 16, textAlign: 'center', color: '#9ca3af' }}>
                                No rows yet. Click "Add Row" to add sample data for preview.
                              </td>
                            </tr>
                          ) : (
                             sampleRows.map((row: any, rIdx: number) => (
                               <tr key={rIdx} onClick={() => setSelectedSampleRow(rIdx)} style={{ borderTop: '1px solid #f3eee8', background: selectedSampleRow === rIdx ? '#eff6ff' : '#fff', cursor: 'pointer' }}>
                                <td style={{ padding: '4px 8px', color: '#6b7280', fontSize: 11 }}>{rIdx + 1}</td>
                                 {sheetColumns.sort((a: any, b: any) => (a.columnOrder || 0) - (b.columnOrder || 0)).map((col: any) => (
                                  <td key={col.id} style={{ padding: '4px 8px' }}>
                                    <input
                                      value={row[col.columnName] ?? ''}
                                      onChange={e => {
                                        const updated = [...sampleRows];
                                        updated[rIdx] = { ...updated[rIdx], [col.columnName]: e.target.value };
                                        setSampleRows(updated);
                                      }}
                                      placeholder={`Enter ${col.columnLabel || col.columnName}`}
                                      style={{ width: '100%', minWidth: 100, border: '1px solid #d1d5db', padding: '3px 6px', borderRadius: 4, fontSize: 12 }}
                                    />
                                  </td>
                                ))}
                                <td style={{ padding: '4px 8px' }}>
                                  <button
                                     onClick={(event) => { event.stopPropagation(); setSampleRows(sampleRows.filter((_: any, i: number) => i !== rIdx)); setSelectedSampleRow(null); }}
                                    style={{ padding: '2px 6px', background: '#fecaca', color: '#dc2626', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}
                                  >Delete</button>
                                </td>
                              </tr>
                            ))
                         )}
                       </tbody>
                     </table>
                   </div>
                   {selectedSampleRow !== null && sampleRows[selectedSampleRow] && (
                     <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 10, padding: '8px 10px', border: '1px solid #bfdbfe', borderRadius: 6, background: '#eff6ff', fontSize: 12 }}>
                       <strong style={{ color: '#1d4ed8' }}>Selected row {selectedSampleRow + 1}:</strong>
                       <span style={{ flex: 1, color: '#1e40af' }}>Choose where to insert the next row.</span>
                       <button onClick={() => handleInsertSampleRow('above')} style={{ padding: '4px 9px', border: '1px solid #93c5fd', borderRadius: 4, background: '#fff', color: '#1d4ed8', cursor: 'pointer', fontSize: 11 }}>Insert Above</button>
                       <button onClick={() => handleInsertSampleRow('below')} style={{ padding: '4px 9px', border: '1px solid #93c5fd', borderRadius: 4, background: '#fff', color: '#1d4ed8', cursor: 'pointer', fontSize: 11 }}>Insert Below</button>
                     </div>
                   )}
                 </div>
                )}
              </div>
            ) : (
              <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', padding: 40, textAlign: 'center', color: '#6b7280' }}>
                Select a template from the left to configure its columns.
              </div>
            )}
          </div>
        </div>
      )}

      {activeSubTab === 'submissions' && (
        <SubmissionsGrid templates={templates} refreshVersion={refreshVersion} />
      )}

      {toast && (
        <div style={{
          position: 'fixed', bottom: 24, right: 24, zIndex: 9999,
          padding: '12px 20px', borderRadius: 8, fontSize: 14, fontWeight: 500,
          background: toast.type === 'success' ? '#059669' : '#dc2626',
          color: '#fff', boxShadow: '0 4px 12px rgba(0,0,0,0.15)',
          transition: 'opacity 0.3s'
        }}>
          {toast.type === 'success' ? '✓ ' : '✕ '}{toast.text}
        </div>
      )}
    </div>
  );
}

async function submissionErrorMessage(error: any, fallback: string) {
  let payload = error?.response?.data;
  if (typeof Blob !== 'undefined' && payload instanceof Blob) {
    const text = await payload.text().catch(() => '');
    try { payload = JSON.parse(text); } catch { payload = text; }
  }
  const message = payload?.message || payload || error?.message;
  return Array.isArray(message) ? message.join(', ') : String(message || fallback);
}

function SubmissionsGrid({ templates, refreshVersion }: { templates: any[]; refreshVersion: number }) {
  const [submissions, setSubmissions] = useState<any[]>([]);
  const [selectedSub, setSelectedSub] = useState<any>(null);
  const [subData, setSubData] = useState<any[]>([]);
  const [editingStaff, setEditingStaff] = useState<any>(null);
  const [editingValues, setEditingValues] = useState<Record<string, any>>({});
  const [lookupValues, setLookupValues] = useState<any[]>([]);
  const [editAllFields, setEditAllFields] = useState(false);
  const [selectedTemplate, setSelectedTemplate] = useState('');
  const [submissionPeriod, setSubmissionPeriod] = useState(new Date().toISOString().slice(0, 7));
  const [loading, setLoading] = useState(false);
  const [subLoading, setSubLoading] = useState<Record<string, boolean>>({});
  const [staffPage, setStaffPage] = useState(1);
  const [saveNotice, setSaveNotice] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const staffPageSize = 25;

  const withSubLoading = async (key: string, fn: () => Promise<void>) => {
    setSubLoading(prev => ({ ...prev, [key]: true }));
    try { await fn(); } catch (error) {
      setSaveNotice({ type: 'error', text: await submissionErrorMessage(error, 'The Staff Return action could not be completed.') });
    } finally { setSubLoading(prev => ({ ...prev, [key]: false })); }
  };

  const fetchSubmissions = useCallback(async (templateId?: string) => {
    setLoading(true);
    try {
      const res = await premiumStaffRecordsApi.getSubmissions(templateId || undefined);
      setSubmissions(res.data?.data || res.data || []);
    } catch { }
    setLoading(false);
  }, []);

  const handleCreateSubmission = () => {
    if (!selectedTemplate) return;
    withSubLoading('create', async () => {
      await premiumStaffRecordsApi.createSubmission({
        templateId: selectedTemplate,
        period: submissionPeriod,
        academicYear: new Date().getFullYear().toString(),
        term: 'Term 1',
      });
      setSaveNotice({ type: 'success', text: 'Draft return created successfully.' });
      fetchSubmissions(selectedTemplate);
    });
  };

  const handleSubmit = (id: string) => {
    withSubLoading(`submit_${id}`, async () => {
      try {
        await premiumStaffRecordsApi.submitSubmission(id);
        setSaveNotice({ type: 'success', text: 'Return submitted successfully.' });
        fetchSubmissions(selectedTemplate);
      } catch (error: any) {
        setSaveNotice({ type: 'error', text: await submissionErrorMessage(error, 'Return is incomplete and could not be submitted.') });
        const response = await premiumStaffRecordsApi.getSubmissionById(id).catch(() => null);
        const value = response?.data?.data?.id ? response.data.data : response?.data;
        if (value?.id === selectedSub?.id) { setSelectedSub(value); setSubData(value.data || []); }
        fetchSubmissions(selectedTemplate);
      }
    });
  };

  const handleApprove = (id: string) => {
    withSubLoading(`approve_${id}`, async () => {
      await premiumStaffRecordsApi.approveSubmission(id);
      setSaveNotice({ type: 'success', text: 'Return approved successfully.' });
      fetchSubmissions(selectedTemplate);
    });
  };

  const handleReopen = (id: string) => {
    withSubLoading(`reopen_${id}`, async () => {
      await premiumStaffRecordsApi.reopenSubmission(id);
      setSaveNotice({ type: 'success', text: 'Return reopened for correction.' });
      fetchSubmissions(selectedTemplate || undefined);
      if (selectedSub?.id === id) await handleView(id);
    });
  };

  const handleExport = (id: string) => {
    withSubLoading(`export_${id}`, async () => {
      const res = await premiumStaffRecordsApi.exportSubmissionExcel(id);
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement('a');
      a.href = url;
      a.download = `submission_${id}.xlsx`;
      a.click();
      window.URL.revokeObjectURL(url);
      setSaveNotice({ type: 'success', text: 'Excel export downloaded successfully.' });
    });
  };

  const handleDelete = (id: string) => {
    if (!window.confirm('Delete this draft return?')) return;
    withSubLoading(`delete_${id}`, async () => {
      await premiumStaffRecordsApi.deleteSubmission(id);
      setSaveNotice({ type: 'success', text: 'Draft return deleted.' });
      if (selectedSub?.id === id) setSelectedSub(null);
      fetchSubmissions(selectedTemplate || undefined);
    });
  };

  const handleView = (id: string) => {
    withSubLoading(`view_${id}`, async () => {
      const response = await premiumStaffRecordsApi.getSubmissionById(id);
      const payload = response.data;
      const value = payload?.data?.id ? payload.data : payload;
      setSelectedSub(value);
      setSubData(value?.data || []);
      setStaffPage(1);
    });
  };

  const beginEdit = (row: any, allFields = false) => {
    const fields = allFields ? (selectedSub?.template?.columns || []) : (row.missing || []);
    setEditingStaff({ ...row, fields });
    const values: Record<string, any> = {};
    fields.forEach((field: any) => { const key = field.key || field.columnName; values[key] = row.values?.[key] || ''; });
    setEditingValues(values);
  };

  const saveMissingFields = () => {
    if (!selectedSub?.id || !editingStaff) return;
    withSubLoading(`save_${editingStaff.staffId}`, async () => {
      try {
        const fields: Record<string, any> = {};
        for (const field of editingStaff.fields || editingStaff.missing || []) {
          const key = field.key || field.columnName;
          const category = lookupCategory(key);
          const current = lookupValues.find(option => option.category === category && option.label.toLowerCase() === String(editingValues[key] || '').trim().toLowerCase());
          if (category && editingValues[key] && !current) {
            await premiumStaffRecordsApi.addInstitutionalLookup({ category, label: editingValues[key], parentCode: category === 'DISTRICT' ? String(editingValues['school.province'] || '').toUpperCase().replace(/[^A-Z0-9]+/g, '_') : undefined });
          }
          fields[key] = editingValues[key] ?? '';
        }
        await premiumStaffRecordsApi.updateSubmissionStaffFields(selectedSub.id, editingStaff.staffId, fields);
        setEditingStaff(null);
        await handleView(selectedSub.id);
        fetchSubmissions(selectedTemplate || undefined);
        setSaveNotice({ type: 'success', text: 'Staff record saved and updated successfully.' });
      } catch (error: any) {
        setSaveNotice({ type: 'error', text: error?.response?.data?.message || 'Staff record could not be saved.' });
      }
    });
  };

  useEffect(() => { fetchSubmissions(); }, [fetchSubmissions]);
  useEffect(() => {
    if (refreshVersion <= 0) return;
    fetchSubmissions(selectedTemplate || undefined);
    if (selectedSub?.id) {
      premiumStaffRecordsApi.getSubmissionById(selectedSub.id).then(response => {
        const payload = response.data;
        const value = payload?.data?.id ? payload.data : payload;
        setSelectedSub(value);
        setSubData(value?.data || []);
      }).catch(() => {});
    }
  }, [refreshVersion, selectedTemplate, selectedSub?.id, fetchSubmissions]);
  useEffect(() => {
    premiumStaffRecordsApi.getInstitutionalLookups().then(response => setLookupValues(response.data?.data || response.data || [])).catch(() => setLookupValues([]));
  }, []);

  const lookupCategory = (key: string) => {
    if (key === 'staff.gender') return 'GENDER';
    if (key === 'staff.maritalStatus') return 'MARITAL_STATUS';
    if (key === 'staff.employmentStatus') return 'EMPLOYMENT_STATUS';
    if (key === 'staff.differentlyAbled') return 'DIFFERENTLY_ABLED';
    if (key === 'staff.nationality') return 'NATIONALITY';
    if (key === 'staff.additionalResponsibilities') return 'ADDITIONAL_RESPONSIBILITY';
    if (key === 'staff.highestAcademicQualification') return 'HIGHEST_ACADEMIC';
    if (key === 'staff.highestLevelOfEducation') return 'EDUCATION_LEVEL';
    if (key.includes('Position')) return 'POSITION';
    if (key.includes('Qualification')) return key.includes('Teacher') ? 'TEACHER_QUALIFICATION' : 'QUALIFICATION';
    if (key.includes('Subject')) return 'SUBJECT';
    if (key === 'staff.mainGradeTaught') return 'MAIN_GRADE_TAUGHT';
    if (key === 'staff.staffPresence') return 'STAFF_PRESENCE';
    if (key === 'staff.employer') return 'EMPLOYER';
    if (key === 'school.runningAgency') return 'RUNNING_AGENCY';
    if (key === 'school.province') return 'PROVINCE';
    if (key === 'school.district') return 'DISTRICT';
    if (key === 'school.location') return 'LOCATION';
    return null;
  };

  const optionsFor = (key: string) => {
    const category = lookupCategory(key);
    const province = editingValues['school.province'] || editingStaff?.values?.['school.province'];
    return lookupValues.filter(option => option.category === category && (category !== 'DISTRICT' || !province || option.parentCode === String(province).toUpperCase().replace(/[^A-Z0-9]+/g, '_')));
  };

  const staffPageCount = Math.max(1, Math.ceil(subData.length / staffPageSize));
  const visibleStaffRows = subData.slice((staffPage - 1) * staffPageSize, staffPage * staffPageSize);
  const incompleteCount = subData.filter((row: any) => row.status !== 'COMPLETE').length;

  return (
    <div>
      <div style={{ display: 'flex', gap: 8, marginBottom: 16, alignItems: 'center' }}>
        <select value={selectedTemplate} onChange={e => { setSelectedTemplate(e.target.value); fetchSubmissions(e.target.value); }} style={{ padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13 }}>
          <option value="">All Templates</option>
          {templates.map((t: any) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
        <input value={submissionPeriod} onChange={e => setSubmissionPeriod(e.target.value)} placeholder="Period (YYYY-MM)" style={{ width: 130, padding: '6px 10px', border: '1px solid #d1d5db', borderRadius: 6, fontSize: 13 }} />
        <button onClick={handleCreateSubmission} disabled={!selectedTemplate || !!subLoading['create']} style={{ padding: '6px 14px', background: selectedTemplate && !subLoading['create'] ? '#ea6645' : '#d1d5db', color: '#fff', border: 'none', borderRadius: 6, cursor: selectedTemplate && !subLoading['create'] ? 'pointer' : 'not-allowed', fontSize: 13 }}>
          <i className={`fas ${subLoading['create'] ? 'fa-spinner fa-spin' : 'fa-plus'}`}></i> {subLoading['create'] ? 'Creating...' : 'New Submission'}
        </button>
      </div>

      {saveNotice && <div role={saveNotice.type === 'success' ? 'status' : 'alert'} style={{ marginBottom: 12, padding: '9px 12px', borderRadius: 6, background: saveNotice.type === 'success' ? '#dcfce7' : '#fee2e2', color: saveNotice.type === 'success' ? '#166534' : '#991b1b', fontSize: 13 }}>{saveNotice.text}</div>}

      {submissions.length === 0 ? (
        <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', padding: 40, textAlign: 'center', color: '#6b7280' }}>
          {loading ? 'Loading...' : 'No submissions yet. Select a template and create a new submission.'}
        </div>
      ) : (
        <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', overflow: 'hidden' }}>
          <table className="hr-returns-table" style={{ fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Template</th>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Period</th>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Status</th>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Records</th>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Created</th>
                <th style={{ padding: '8px 12px', fontWeight: 600 }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {submissions.map((s: any) => (
                <tr key={s.id} style={{ borderTop: '1px solid #f3eee8' }}>
                  <td style={{ padding: '8px 12px', fontWeight: 500 }}>{s.template?.name || s.templateId}</td>
                  <td style={{ padding: '8px 12px' }}>{s.period || '-'}</td>
                  <td style={{ padding: '8px 12px' }}><StatusBadge status={s.status} /></td>
                  <td style={{ padding: '8px 12px' }}>{s.data?.length || 0}</td>
                  <td style={{ padding: '8px 12px', color: '#6b7280', fontSize: 12 }}>{s.createdAt ? new Date(s.createdAt).toLocaleDateString() : '-'}</td>
                  <td style={{ padding: '8px 12px' }}>
                    <div style={{ display: 'flex', gap: 4 }}>
                      {s.status === 'DRAFT' && <button onClick={() => handleSubmit(s.id)} disabled={!!subLoading[`submit_${s.id}`]} style={{ padding: '3px 8px', background: subLoading[`submit_${s.id}`] ? '#93c5fd' : '#3b82f6', color: '#fff', border: 'none', borderRadius: 4, cursor: subLoading[`submit_${s.id}`] ? 'not-allowed' : 'pointer', fontSize: 11 }}>{subLoading[`submit_${s.id}`] ? '...' : 'Submit'}</button>}
                      {s.status === 'SUBMITTED' && <button onClick={() => handleApprove(s.id)} disabled={!!subLoading[`approve_${s.id}`]} style={{ padding: '3px 8px', background: subLoading[`approve_${s.id}`] ? '#6ee7b7' : '#059669', color: '#fff', border: 'none', borderRadius: 4, cursor: subLoading[`approve_${s.id}`] ? 'not-allowed' : 'pointer', fontSize: 11 }}>{subLoading[`approve_${s.id}`] ? '...' : 'Approve'}</button>}
                      {['SUBMITTED', 'APPROVED', 'EXPORTED'].includes(s.status) && <button onClick={() => handleReopen(s.id)} disabled={!!subLoading[`reopen_${s.id}`]} style={{ padding: '3px 8px', background: '#b45309', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>{subLoading[`reopen_${s.id}`] ? '...' : 'Reopen'}</button>}
                      <button onClick={() => handleView(s.id)} disabled={!!subLoading[`view_${s.id}`]} style={{ padding: '3px 8px', background: '#475569', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>{subLoading[`view_${s.id}`] ? '...' : 'View'}</button>
                      <button onClick={() => handleExport(s.id)} disabled={!!subLoading[`export_${s.id}`]} style={{ padding: '3px 8px', background: subLoading[`export_${s.id}`] ? '#9ca3af' : '#6b7280', color: '#fff', border: 'none', borderRadius: 4, cursor: subLoading[`export_${s.id}`] ? 'not-allowed' : 'pointer', fontSize: 11 }}>{subLoading[`export_${s.id}`] ? '...' : 'Excel'}</button>
                      {s.status === 'DRAFT' && <button onClick={() => handleDelete(s.id)} disabled={!!subLoading[`delete_${s.id}`]} style={{ padding: '3px 8px', background: '#b91c1c', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 11 }}>{subLoading[`delete_${s.id}`] ? '...' : 'Delete'}</button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {selectedSub && (
        <div style={{ marginTop: 16, background: '#fff', border: '1px solid #94a3b8', borderRadius: 8, padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: '#111827' }}>Return Details</strong>
            <button onClick={() => setSelectedSub(null)} style={{ border: '1px solid #94a3b8', background: '#fff', color: '#111827', borderRadius: 4, padding: '3px 8px', cursor: 'pointer' }}>Close</button>
          </div>
           <p style={{ color: '#374151', marginTop: 8 }}>Status: {selectedSub.status || 'DRAFT'} · Records: {subData.length} · Complete: {subData.length - incompleteCount} · Incomplete: {incompleteCount}</p>
          {subData.length > 0 && (
            <div style={{ overflowX: 'auto', marginTop: 10 }}>
              <table className="hr-returns-table" style={{ fontSize: 13 }}>
                <thead><tr><th style={{ padding: '8px 10px' }}>Staff Name</th><th style={{ padding: '8px 10px' }}>Status</th><th style={{ padding: '8px 10px' }}>Missing Fields</th><th style={{ padding: '8px 10px' }}>Action</th></tr></thead>
                <tbody>{visibleStaffRows.map((row: any, index: number) => <tr key={row.staffId || (staffPage - 1) * staffPageSize + index}><td style={{ padding: '8px 10px', fontWeight: 600 }}>{row.staffName || row.values?.['staff.firstName'] || 'Staff member'}</td><td style={{ padding: '8px 10px' }}><StatusBadge status={row.status || 'DRAFT'} /></td><td style={{ padding: '8px 10px' }}>{row.missing?.length ? <><strong>{row.missing.length}</strong><div style={{ color: '#b91c1c', fontSize: 11, marginTop: 3 }}>{row.missing.map((field: any) => field.label).join(', ')}</div></> : 'None'}</td><td style={{ padding: '8px 10px' }}>{selectedSub.status === 'DRAFT' ? <><button onClick={() => { setEditAllFields(false); beginEdit(row, false); }} style={{ padding: '4px 10px', background: '#ea6645', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>Edit Missing</button> <button onClick={() => { setEditAllFields(true); beginEdit(row, true); }} style={{ padding: '4px 10px', background: '#475569', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>Edit All</button></> : <button onClick={() => handleReopen(selectedSub.id)} disabled={!!subLoading[`reopen_${selectedSub.id}`]} style={{ padding: '4px 10px', background: '#b45309', color: '#fff', border: 'none', borderRadius: 4, cursor: 'pointer', fontSize: 12 }}>{subLoading[`reopen_${selectedSub.id}`] ? 'Reopening...' : 'Reopen for Correction'}</button>}</td></tr>)}</tbody>
               </table>
               {subData.length > staffPageSize && (
                 <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 10, padding: '0 2px', color: '#475569', fontSize: 12 }}>
                   <span>Showing {(staffPage - 1) * staffPageSize + 1}-{Math.min(staffPage * staffPageSize, subData.length)} of {subData.length} staff</span>
                   <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                     <button onClick={() => setStaffPage(page => Math.max(1, page - 1))} disabled={staffPage === 1} style={{ padding: '4px 10px', border: '1px solid #cbd5e1', borderRadius: 4, background: staffPage === 1 ? '#f1f5f9' : '#fff', color: '#334155', cursor: staffPage === 1 ? 'not-allowed' : 'pointer' }}>Previous</button>
                     <span>Page {staffPage} of {staffPageCount}</span>
                     <button onClick={() => setStaffPage(page => Math.min(staffPageCount, page + 1))} disabled={staffPage === staffPageCount} style={{ padding: '4px 10px', border: '1px solid #cbd5e1', borderRadius: 4, background: staffPage === staffPageCount ? '#f1f5f9' : '#fff', color: '#334155', cursor: staffPage === staffPageCount ? 'not-allowed' : 'pointer' }}>Next</button>
                   </div>
                 </div>
               )}
             </div>
          )}
          {editingStaff && (
            <div style={{ marginTop: 14, border: '1px solid #ea6645', borderRadius: 8, padding: 14, background: '#fffaf5' }}>
              <strong style={{ color: '#111827' }}>{editAllFields ? 'Correct Staff Details' : 'Complete Missing Details'}: {editingStaff.staffName}</strong>
              <p style={{ color: '#374151', fontSize: 12, margin: '5px 0 10px' }}>{editAllFields ? 'Correct any configured value. Saving updates both this return snapshot and the canonical staff record.' : 'Only fields required by this configured return are shown. Saving updates both this return snapshot and the canonical staff record.'}</p>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                {(editingStaff.fields || editingStaff.missing || []).map((field: any) => {
                  const key = field.key || field.columnName;
                  const category = lookupCategory(key);
                  const options = optionsFor(key);
                   const dataType = String(field.dataType || '').toLowerCase();
                   const isBoolean = dataType === 'boolean';
                   const inputType = dataType === 'date' || key.toLowerCase().includes('date') ? 'date' : dataType === 'number' || dataType === 'currency' || key.toLowerCase().includes('daysabsent') ? 'number' : 'text';
                   const currentValue = editingValues[key];
                   const booleanValue = currentValue === true || String(currentValue).toLowerCase() === 'true' || String(currentValue).toLowerCase() === 'yes' ? 'true' : currentValue === false || String(currentValue).toLowerCase() === 'false' || String(currentValue).toLowerCase() === 'no' ? 'false' : '';
                   const editorValue = inputType === 'date' && currentValue ? String(currentValue).slice(0, 10) : currentValue ?? '';
                   const disabled = category === 'DISTRICT' && !editingValues['school.province'] && !editingStaff?.values?.['school.province'];
                   return <label key={key} style={{ color: '#111827', fontSize: 12, fontWeight: 700 }}>{field.label || field.columnLabel}{isBoolean ? <select disabled={disabled} value={booleanValue} onChange={event => setEditingValues(current => ({ ...current, [key]: event.target.value === '' ? '' : event.target.value === 'true' }))} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #94a3b8', borderRadius: 5, color: '#111827', background: disabled ? '#e5e7eb' : '#fff' }}><option value="">Select Yes or No</option><option value="true">Yes</option><option value="false">No</option></select> : category ? <><input list={`lookup-${key}`} disabled={disabled} type={inputType} value={editorValue} onChange={event => setEditingValues(current => ({ ...current, [key]: event.target.value }))} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #94a3b8', borderRadius: 5, color: '#111827', background: disabled ? '#e5e7eb' : '#fff' }} /><datalist id={`lookup-${key}`}>{options.map(option => <option key={option.id} value={option.label} />)}</datalist></> : <input type={inputType} value={editorValue} onChange={event => setEditingValues(current => ({ ...current, [key]: event.target.value }))} style={{ display: 'block', width: '100%', marginTop: 4, padding: '8px 10px', border: '1px solid #94a3b8', borderRadius: 5, color: '#111827', background: '#fff' }} />}</label>;
                })}
              </div>
              <div style={{ display: 'flex', gap: 8, marginTop: 12 }}><button onClick={saveMissingFields} disabled={!!subLoading[`save_${editingStaff.staffId}`]} style={{ padding: '7px 14px', background: '#059669', color: '#fff', border: 'none', borderRadius: 5, cursor: 'pointer' }}>{subLoading[`save_${editingStaff.staffId}`] ? 'Saving...' : 'Save and Update Staff Record'}</button><button onClick={() => setEditingStaff(null)} style={{ padding: '7px 14px', background: '#fff', color: '#111827', border: '1px solid #94a3b8', borderRadius: 5, cursor: 'pointer' }}>Cancel</button></div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function TransfersTab({ transfers, onRefresh, profiles }: { transfers: any[]; onRefresh: () => void; profiles: any[] }) {
  return (
    <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', overflow: 'hidden' }}>
      <div style={{ padding: 16, borderBottom: '1px solid #e8ddd0', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h3 style={{ fontSize: 16, fontWeight: 600 }}>Staff Transfers ({transfers.length})</h3>
      </div>
      {transfers.length === 0 ? (
        <div style={{ padding: 40, textAlign: 'center', color: '#6b7280' }}>No staff transfers recorded.</div>
      ) : (
        <div style={{ overflowX: 'auto' }}>
          <table className="hr-returns-table" style={{ fontSize: 13 }}>
            <thead>
              <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Type</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>From</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>To</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Date</th>
                <th style={{ padding: '10px 14px', fontWeight: 600 }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {transfers.map((t: any) => (
                <tr key={t.id} style={{ borderTop: '1px solid #f3eee8' }}>
                  <td style={{ padding: '10px 14px', fontWeight: 500 }}>{t.transferType}</td>
                  <td style={{ padding: '10px 14px', color: '#6b7280', fontSize: 12 }}>{t.fromDistrict || t.fromSchoolId?.slice(0, 8)}</td>
                  <td style={{ padding: '10px 14px', color: '#6b7280', fontSize: 12 }}>{t.toDistrict || t.toSchoolId?.slice(0, 8)}</td>
                  <td style={{ padding: '10px 14px', fontSize: 12 }}>{new Date(t.transferDate).toLocaleDateString()}</td>
                  <td style={{ padding: '10px 14px' }}><StatusBadge status={t.status} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function QualificationsTab({ profiles, onRefresh }: { profiles: any[]; onRefresh: () => void }) {
  return (
    <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', padding: 20 }}>
      <h3 style={{ fontSize: 16, fontWeight: 600, marginBottom: 16 }}>Staff Qualifications</h3>
      <p style={{ color: '#6b7280', fontSize: 14 }}>Select an HR profile to view and manage qualifications.</p>
      {profiles.length === 0 && <p style={{ color: '#9ca3af', marginTop: 12, fontSize: 13 }}>No profiles available. Sync staff first.</p>}
    </div>
  );
}

function SyncTab({ syncStatus, syncHistory, onSyncAll }: { syncStatus: any; syncHistory: any[]; onSyncAll: () => void }) {
  const [syncing, setSyncing] = useState(false);
  const handleSync = () => {
    setSyncing(true);
    onSyncAll();
    setTimeout(() => setSyncing(false), 2000);
  };
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 12, marginBottom: 20 }}>
        <div style={{ background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #e8ddd0' }}>
          <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Total</p>
          <p style={{ fontSize: 22, fontWeight: 700 }}>{syncStatus?.total || 0}</p>
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #e8ddd0' }}>
          <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Synced</p>
          <p style={{ fontSize: 22, fontWeight: 700, color: '#16a34a' }}>{syncStatus?.synced || 0}</p>
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #e8ddd0' }}>
          <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Pending</p>
          <p style={{ fontSize: 22, fontWeight: 700, color: '#92400e' }}>{syncStatus?.pending || 0}</p>
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 16, border: '1px solid #e8ddd0' }}>
          <p style={{ fontSize: 12, color: '#6b7280', marginBottom: 4 }}>Conflict</p>
          <p style={{ fontSize: 22, fontWeight: 700, color: '#dc2626' }}>{syncStatus?.conflict || 0}</p>
        </div>
      </div>
      <button onClick={handleSync} disabled={syncing} style={{ padding: '8px 16px', background: syncing ? '#d1d5db' : '#ea6645', color: '#fff', border: 'none', borderRadius: 6, cursor: syncing ? 'not-allowed' : 'pointer', marginBottom: 20, fontSize: 14 }}>
        <i className={`fas ${syncing ? 'fa-spinner fa-spin' : 'fa-sync'}`} style={{ marginRight: 6 }}></i>{syncing ? 'Syncing...' : 'Run Full Sync'}
      </button>
      <div style={{ background: '#fff', borderRadius: 12, border: '1px solid #e8ddd0', overflow: 'hidden' }}>
        <div style={{ padding: 12, borderBottom: '1px solid #e8ddd0', fontWeight: 600, fontSize: 14 }}>Sync History</div>
        {syncHistory.length === 0 ? (
          <div style={{ padding: 20, textAlign: 'center', color: '#6b7280', fontSize: 13 }}>No sync history yet.</div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table className="hr-returns-table" style={{ fontSize: 12 }}>
              <thead>
                <tr style={{ background: '#f9f5f0', textAlign: 'left' }}>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Type</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Source</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Status</th>
                  <th style={{ padding: '8px 12px', fontWeight: 600 }}>Date</th>
                </tr>
              </thead>
              <tbody>
                {syncHistory.map((h: any) => (
                  <tr key={h.id} style={{ borderTop: '1px solid #f3eee8' }}>
                    <td style={{ padding: '8px 12px' }}>{h.syncType}</td>
                    <td style={{ padding: '8px 12px' }}>{h.source}</td>
                    <td style={{ padding: '8px 12px' }}><StatusBadge status={h.status} /></td>
                    <td style={{ padding: '8px 12px', color: '#6b7280' }}>{new Date(h.syncedAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function AnalyticsTab({ analytics }: { analytics: any }) {
  return (
    <div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
        <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0' }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: '#374151' }}><i className="fas fa-circle" style={{ color: '#3b82f6', marginRight: 6, fontSize: 10 }}></i>Employment Status</h3>
          {analytics.statusBreakdown && Object.entries(analytics.statusBreakdown).map(([status, count]: any) => (
            <div key={status} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f3eee8', fontSize: 13 }}>
              <span style={{ color: '#6b7280' }}>{status}</span><span style={{ fontWeight: 600 }}>{count}</span>
            </div>
          ))}
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0' }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: '#374151' }}><i className="fas fa-circle" style={{ color: '#10b981', marginRight: 6, fontSize: 10 }}></i>Employment Type</h3>
          {analytics.typeBreakdown && Object.entries(analytics.typeBreakdown).map(([type, count]: any) => (
            <div key={type} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f3eee8', fontSize: 13 }}>
              <span style={{ color: '#6b7280' }}>{type}</span><span style={{ fontWeight: 600 }}>{count}</span>
            </div>
          ))}
        </div>
        <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0' }}>
          <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: '#374151' }}><i className="fas fa-circle" style={{ color: '#f59e0b', marginRight: 6, fontSize: 10 }}></i>Grade Levels</h3>
          {analytics.gradeBreakdown && Object.entries(analytics.gradeBreakdown).map(([grade, count]: any) => (
            <div key={grade} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f3eee8', fontSize: 13 }}>
              <span style={{ color: '#6b7280' }}>{grade}</span><span style={{ fontWeight: 600 }}>{count}</span>
            </div>
          ))}
        </div>
      </div>
      <div style={{ background: '#fff', borderRadius: 12, padding: 20, border: '1px solid #e8ddd0', marginTop: 16 }}>
        <h3 style={{ fontSize: 14, fontWeight: 600, marginBottom: 12, color: '#374151' }}><i className="fas fa-circle" style={{ color: '#8b5cf6', marginRight: 6, fontSize: 10 }}></i>Qualification Levels</h3>
        {analytics.qualificationLevels && Object.entries(analytics.qualificationLevels).map(([level, count]: any) => (
          <div key={level} style={{ display: 'flex', justifyContent: 'space-between', padding: '6px 0', borderBottom: '1px solid #f3eee8', fontSize: 13 }}>
            <span style={{ color: '#6b7280' }}>{level}</span><span style={{ fontWeight: 600 }}>{count}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, { bg: string; text: string }> = {
    DRAFT: { bg: '#f3f4f6', text: '#374151' },
    PENDING: { bg: '#fef3c7', text: '#92400e' },
    SUBMITTED: { bg: '#dbeafe', text: '#1d4ed8' },
    APPROVED: { bg: '#dcfce7', text: '#16a34a' },
    COMPLETED: { bg: '#dcfce7', text: '#16a34a' },
    REJECTED: { bg: '#fecaca', text: '#dc2626' },
    CANCELLED: { bg: '#f3f4f6', text: '#6b7280' },
    SUCCESS: { bg: '#dcfce7', text: '#16a34a' },
    FAILED: { bg: '#fecaca', text: '#dc2626' },
    CONFLICT: { bg: '#fef3c7', text: '#92400e' },
    SYNCED: { bg: '#dcfce7', text: '#16a34a' },
    ACTIVE: { bg: '#dcfce7', text: '#16a34a' },
  };
  const c = colors[status] || { bg: '#f3f4f6', text: '#374151' };
  return <span style={{ padding: '2px 8px', borderRadius: 4, fontSize: 12, fontWeight: 500, background: c.bg, color: c.text }}>{status}</span>;
}
