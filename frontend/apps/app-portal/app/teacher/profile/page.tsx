'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { identityApi, premiumStaffRecordsApi } from '@/lib/api';

function apiErrorMessage(error: any, fallback: string): string {
  const message = error?.response?.data?.message;
  return Array.isArray(message) ? message.join('; ') : (message || fallback);
}

function passwordValidationMessage(value: string): string {
  const errors: string[] = [];
  if (value.length < 8) errors.push('at least 8 characters');
  if (!/[A-Z]/.test(value)) errors.push('one uppercase letter');
  if (!/[a-z]/.test(value)) errors.push('one lowercase letter');
  if (!/[0-9]/.test(value)) errors.push('one number');
  return errors.length ? `Password must contain ${errors.join(', ')}.` : '';
}

const ADVANCED_FIELDS = [
  { key: 'gender', label: 'Gender', category: 'GENDER' },
  { key: 'dateOfBirth', label: 'Date of Birth', type: 'date' },
  { key: 'maritalStatus', label: 'Marital Status', category: 'MARITAL_STATUS' },
  { key: 'nationality', label: 'Nationality', category: 'NATIONALITY' },
  { key: 'nrcNumber', label: 'NRC Number' },
  { key: 'tsNumber', label: 'MAN/TS Number' },
  { key: 'aesNumber', label: 'AES Number' },
  { key: 'phoneNumber', label: 'Staff Return Phone' },
  { key: 'district', label: 'District Payroll Station', category: 'DISTRICT' },
  { key: 'substantivePosition', label: 'Substantive Position', category: 'POSITION' },
  { key: 'substantiveScale', label: 'Substantive Scale' },
  { key: 'payrollPoint', label: 'Paypoint Station' },
  { key: 'currentPosition', label: 'Current Position', category: 'POSITION' },
  { key: 'actingPosition', label: 'Acting Position', category: 'POSITION' },
  { key: 'administration', label: 'Additional Responsibility', category: 'ADDITIONAL_RESPONSIBILITY' },
  { key: 'dateOfFirstAppointment', label: 'First Appointment Date', type: 'date' },
  { key: 'dateOfPresentAppointment', label: 'Current Post Appointment Date', type: 'date' },
  { key: 'academicQualification', label: 'Highest Academic', category: 'HIGHEST_ACADEMIC' },
  { key: 'professionalQualification', label: 'Highest Teacher Qualification', category: 'TEACHER_QUALIFICATION' },
  { key: 'yearOfQualification', label: 'Year of Qualification', type: 'number' },
  { key: 'specialization', label: 'Specialization' },
  { key: 'gradeLevel', label: 'Main Grade Taught', type: 'text', placeholder: 'For example: Form 1, Grade 10, Grade 11' },
  { key: 'nextOfKin', label: 'Next of Kin' },
  { key: 'nextOfKinContact', label: 'Next of Kin Contact' },
  { key: 'nextOfKinRelationship', label: 'Next of Kin Relationship' },
];

const ADVANCED_DYNAMIC_FIELDS = [
  { key: 'lengthOfStayAtCurrentStation', label: 'Length of Stay at Current Station' },
  { key: 'highestLevelOfEducation', label: 'Highest Level of Education', category: 'EDUCATION_LEVEL' },
  { key: 'differentlyAbled', label: 'Differently Abled', category: 'DIFFERENTLY_ABLED' },
  { key: 'inServiceTraining', label: 'In-Service Training / CPD' },
  { key: 'staffPresence', label: 'Staff Presence', category: 'STAFF_PRESENCE' },
  { key: 'employer', label: 'Employer', category: 'EMPLOYER' },
  { key: 'subjectBeingTaughtA', label: 'Subject Being Taught (A)', category: 'SUBJECT' },
  { key: 'subjectBeingTaughtB', label: 'Subject Being Taught (B)', category: 'SUBJECT' },
  { key: 'subjectQualifiedToTeachA', label: 'Subject Qualified to Teach (A)', category: 'SUBJECT' },
  { key: 'subjectQualifiedToTeachB', label: 'Subject Qualified to Teach (B)', category: 'SUBJECT' },
];

export default function TeacherProfilePage() {
  return (
    <Suspense fallback={<div style={{ minHeight: 220, display: 'grid', placeItems: 'center', color: '#64748b' }}>Loading profile...</div>}>
      <TeacherProfilePageContent />
    </Suspense>
  );
}

function TeacherProfilePageContent() {
  const { isAuthenticated, isLoading: authLoading, user } = useAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const showAdvancedProfile = searchParams.get('section') === 'advanced';
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const [profile, setProfile] = useState({ firstName: '', lastName: '', email: '', phone: '' });
  const [password, setPassword] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [accountInfo, setAccountInfo] = useState<{
    id?: string; email?: string; firstName?: string; lastName?: string; fullName?: string; phone?: string; roles?: string[]; createdAt?: string;
  }>({});

  const gradGreen = 'linear-gradient(135deg, #10b981, #059669)';

  useEffect(() => {
    if (!authLoading && !isAuthenticated) { router.push('/login'); }
  }, [isAuthenticated, authLoading, router]);

  useEffect(() => {
    if (!isAuthenticated) return;
    if (showAdvancedProfile) setLoading(false);
    else loadProfile();
  }, [isAuthenticated, showAdvancedProfile]);

  const loadProfile = async () => {
    try {
      setLoading(true);
      const response = await identityApi.getAccountCenter();
      const envelope = response.data?.data || response.data || {};
      const data = envelope.profile || envelope;
      setAccountInfo({ ...data, roles: data.roles || [] });
      setProfile({
        firstName: data.firstName || user?.firstName || '',
        lastName: data.lastName || user?.lastName || '',
        email: data.email || user?.email || '',
        phone: data.phone || '',
      });
    } catch (error) {
      if (user) {
        setProfile({ firstName: user.firstName || '', lastName: user.lastName || '', email: user.email || '', phone: '' });
        setAccountInfo({ id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName, fullName: user.fullName, roles: user.roles });
      }
    } finally { setLoading(false); }
  };

  const handleProfileUpdate = async () => {
    try {
      setSaving(true);
      const response = await identityApi.updateProfile({ firstName: profile.firstName, lastName: profile.lastName, email: profile.email, phone: profile.phone });
      const updated = response.data?.data || response.data || {};
      setAccountInfo(current => ({ ...current, ...updated, fullName: `${updated.firstName || profile.firstName} ${updated.lastName || profile.lastName}`.trim() }));
      setMessage({ type: 'success', text: 'Profile updated successfully!' });
      setTimeout(() => setMessage(null), 3000);
    } catch (error: any) {
      setMessage({ type: 'error', text: apiErrorMessage(error, 'Failed to update profile') });
      setTimeout(() => setMessage(null), 3000);
    } finally { setSaving(false); }
  };

  const handlePasswordChange = async () => {
    if (password.newPassword !== password.confirmPassword) {
      setMessage({ type: 'error', text: 'New passwords do not match' });
      setTimeout(() => setMessage(null), 3000);
      return;
    }
    const passwordError = passwordValidationMessage(password.newPassword);
    if (passwordError) {
      setMessage({ type: 'error', text: passwordError });
      setTimeout(() => setMessage(null), 3000);
      return;
    }
    try {
      setSaving(true);
      await identityApi.changePassword(password.currentPassword, password.newPassword);
      setMessage({ type: 'success', text: 'Password changed successfully!' });
      setPassword({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setTimeout(() => setMessage(null), 3000);
    } catch (error: any) {
      setMessage({ type: 'error', text: apiErrorMessage(error, 'Failed to change password. Check your current password.') });
      setTimeout(() => setMessage(null), 3000);
    } finally { setSaving(false); }
  };

  if (authLoading || loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5efe8' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '48px', height: '48px', background: gradGreen, borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 'bold', fontSize: '18px' }}>ST</div>
          <div style={{ width: '40px', height: '40px', border: '3px solid #e8ddd0', borderTopColor: '#10b981', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!isAuthenticated) return null;

  if (showAdvancedProfile) {
    return (
      <main style={{ minHeight: 'calc(100vh - 64px)', padding: '24px clamp(16px, 4vw, 40px)', background: '#f5f7fb' }}>
        <div style={{ maxWidth: 1060, margin: '0 auto' }}>
          <ProfileSectionTabs active="advanced" />
          <AdvancedStaffProfileCard />
        </div>
      </main>
    );
  }

  const roleCandidates = [...(accountInfo.roles || []), ...(user?.schoolRoles || []), ...(user?.roles || []), ...(user?.role ? [user.role] : [])];
  const normalizeRole = (role: string) => role.toLowerCase().replace(/[^a-z]/g, '');
  const profileRole = ['Director', 'Deputy Director', 'Head Teacher', 'Deputy Head', 'Principal', 'Teacher', 'Class Teacher']
    .find(expected => roleCandidates.some(role => normalizeRole(role) === normalizeRole(expected))) || roleCandidates[0] || 'Staff';

  return (
    <div>
      <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      {message && (
        <div style={{ position: 'fixed', top: '20px', right: '20px', zIndex: 1000, padding: '14px 20px', borderRadius: '12px', background: message.type === 'success' ? gradGreen : '#fee2e2', color: message.type === 'success' ? 'white' : '#991b1b', fontSize: '14px', fontWeight: 500, boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}>
          {message.type === 'success' ? <i className="fa fa-check-circle" style={{ marginRight: '8px' }}></i> : <i className="fa fa-exclamation-circle" style={{ marginRight: '8px' }}></i>}
          {message.text}
        </div>
      )}

      <div style={{ marginBottom: '32px' }}>
        <h1 style={{ fontSize: '24px', fontWeight: 700, color: '#1f2937', margin: '0 0 8px' }}>Profile</h1>
        <p style={{ fontSize: '14px', color: '#6b7280', margin: 0 }}>Manage your account settings and security</p>
      </div>
      <ProfileSectionTabs active="account" />

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(480px, 1fr))', gap: '24px', maxWidth: '1000px' }}>
        <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', border: '1px solid #e8ddd0', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <div style={{ width: '48px', height: '48px', background: gradGreen, borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 600, fontSize: '18px' }}>
              {user?.firstName?.[0]}{user?.lastName?.[0]}
            </div>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: 0 }}>Profile Details</h2>
              <p style={{ fontSize: '13px', color: '#9ca3af', margin: '2px 0 0' }}>Update your personal information</p>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '16px', marginBottom: '16px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>First Name</label>
              <input type="text" value={profile.firstName} onChange={e => setProfile({ ...profile, firstName: e.target.value })}
                style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box', color: '#1f2937' }}
                onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Last Name</label>
              <input type="text" value={profile.lastName} onChange={e => setProfile({ ...profile, lastName: e.target.value })}
                style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box', color: '#1f2937' }}
                onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
            </div>
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Email Address</label>
            <input type="email" value={profile.email} onChange={e => setProfile({ ...profile, email: e.target.value })}
              style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box', color: '#1f2937' }}
              onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
          </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Phone Number</label>
            <input type="tel" value={profile.phone} onChange={e => setProfile({ ...profile, phone: e.target.value })}
              style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box', color: '#1f2937' }}
              onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
          </div>

          <button onClick={handleProfileUpdate} disabled={saving}
            style={{ padding: '12px 28px', background: saving ? '#9ca3af' : gradGreen, color: 'white', border: 'none', borderRadius: '10px', fontWeight: 600, fontSize: '14px', cursor: saving ? 'not-allowed' : 'pointer', transition: 'all 0.2s' }}
            onMouseEnter={e => { if (!saving) e.currentTarget.style.opacity = '0.9'; }} onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
            {saving ? <><i className="fa fa-spinner fa-spin" style={{ marginRight: '8px' }}></i> Saving...</> : 'Save Changes'}
          </button>
        </div>

        <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', border: '1px solid #e8ddd0', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <div style={{ width: '48px', height: '48px', background: 'linear-gradient(135deg, #6366f1, #4f46e5)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>
              <i className="fa fa-lock" style={{ fontSize: '20px' }}></i>
            </div>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: 0 }}>Change Password</h2>
              <p style={{ fontSize: '13px', color: '#9ca3af', margin: '2px 0 0' }}>Update your account password</p>
            </div>
          </div>

          <div style={{ marginBottom: '16px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Current Password</label>
            <input type="password" value={password.currentPassword} onChange={e => setPassword({ ...password, currentPassword: e.target.value })}
              style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
          </div>

           <div style={{ marginBottom: '16px' }}>
             <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>New Password</label>
             <input type="password" value={password.newPassword} onChange={e => setPassword({ ...password, newPassword: e.target.value })}
               style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box' }}
               onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
             <p style={{ fontSize: '12px', color: '#6b7280', margin: '6px 0 0', lineHeight: 1.4 }}>Use at least 8 characters with one uppercase letter, one lowercase letter, and one number.</p>
             {password.newPassword && passwordValidationMessage(password.newPassword) && <p style={{ fontSize: '12px', color: '#b45309', margin: '4px 0 0' }}>{passwordValidationMessage(password.newPassword)}</p>}
           </div>

          <div style={{ marginBottom: '24px' }}>
            <label style={{ display: 'block', fontSize: '13px', fontWeight: 500, color: '#374151', marginBottom: '6px' }}>Confirm New Password</label>
            <input type="password" value={password.confirmPassword} onChange={e => setPassword({ ...password, confirmPassword: e.target.value })}
              style={{ width: '100%', padding: '10px 14px', border: '1px solid #e8ddd0', borderRadius: '10px', fontSize: '14px', outline: 'none', background: 'white', boxSizing: 'border-box' }}
              onFocus={e => e.target.style.borderColor = '#10b981'} onBlur={e => e.target.style.borderColor = '#e8ddd0'} />
          </div>

          <button onClick={handlePasswordChange} disabled={saving || !password.currentPassword || !password.newPassword || !password.confirmPassword}
            style={{ padding: '12px 28px', background: (saving || !password.currentPassword || !password.newPassword || !password.confirmPassword) ? '#9ca3af' : 'linear-gradient(135deg, #6366f1, #4f46e5)', color: 'white', border: 'none', borderRadius: '10px', fontWeight: 600, fontSize: '14px', cursor: (saving || !password.currentPassword || !password.newPassword || !password.confirmPassword) ? 'not-allowed' : 'pointer', transition: 'all 0.2s' }}
            onMouseEnter={e => { if (!saving && password.currentPassword && password.newPassword && password.confirmPassword) e.currentTarget.style.opacity = '0.9'; }} onMouseLeave={e => e.currentTarget.style.opacity = '1'}>
            {saving ? <><i className="fa fa-spinner fa-spin" style={{ marginRight: '8px' }}></i> Updating...</> : 'Update Password'}
          </button>
        </div>

        <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', border: '1px solid #e8ddd0', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '24px' }}>
            <div style={{ width: '48px', height: '48px', background: 'linear-gradient(135deg, #10b981, #059669)', borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white' }}>
              <i className="fa fa-info-circle" style={{ fontSize: '20px' }}></i>
            </div>
            <div>
              <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: 0 }}>Account Info</h2>
              <p style={{ fontSize: '13px', color: '#9ca3af', margin: '2px 0 0' }}>Your account details</p>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: '#f5efe8', borderRadius: '10px' }}>
              <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: 500 }}>User ID</span>
              <span style={{ fontSize: '13px', color: '#1f2937', fontWeight: 600, fontFamily: 'monospace' }}>{accountInfo.id || user?.id || '-'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: '#f5efe8', borderRadius: '10px' }}>
              <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: 500 }}>Email</span>
              <span style={{ fontSize: '13px', color: '#1f2937', fontWeight: 600 }}>{accountInfo.email || user?.email || '-'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: '#f5efe8', borderRadius: '10px' }}>
              <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: 500 }}>Full Name</span>
              <span style={{ fontSize: '13px', color: '#1f2937', fontWeight: 600 }}>{accountInfo.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || '-'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: '#f5efe8', borderRadius: '10px' }}>
              <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: 500 }}>Role</span>
              <span style={{ fontSize: '13px', color: '#1f2937', fontWeight: 600 }}>
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: '4px', padding: '4px 10px', background: '#dcfce7', borderRadius: '9999px', fontSize: '12px', color: '#166534' }}>
                  <i className="fa fa-user-tag" style={{ fontSize: '10px' }}></i> {profileRole}
                </span>
              </span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '12px 16px', background: '#f5efe8', borderRadius: '10px' }}>
              <span style={{ fontSize: '13px', color: '#6b7280', fontWeight: 500 }}>Joined</span>
              <span style={{ fontSize: '13px', color: '#1f2937', fontWeight: 600 }}>{accountInfo.createdAt ? new Date(accountInfo.createdAt).toLocaleDateString() : 'N/A'}</span>
            </div>
          </div>
        </div>
      </div>

    </div>
  );
}

function ProfileSectionTabs({ active }: { active: 'account' | 'advanced' }) {
  const tabs = [
    { key: 'account' as const, label: 'Account Profile', href: '/teacher/profile', icon: 'fa-user-circle' },
    { key: 'advanced' as const, label: 'Advanced Staff Profile', href: '/teacher/profile?section=advanced', icon: 'fa-id-card' },
  ];

  return (
    <nav aria-label="Profile sections" role="tablist" style={{ display: 'flex', gap: 8, width: 'fit-content', maxWidth: '100%', overflowX: 'auto', padding: 5, marginBottom: 24, borderRadius: 12, background: '#e9edf5' }}>
      {tabs.map(tab => {
        const selected = active === tab.key;
        return (
          <Link
            key={tab.key}
            href={tab.href}
            role="tab"
            aria-selected={selected}
            aria-current={selected ? 'page' : undefined}
            className="transition-all active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
            style={{
              display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 8,
              padding: '11px 16px', borderRadius: 9, whiteSpace: 'nowrap', textDecoration: 'none',
              background: selected ? '#4338ca' : 'transparent', color: selected ? '#fff' : '#475569',
              fontSize: 14, fontWeight: selected ? 700 : 600,
              boxShadow: selected ? '0 3px 9px rgba(67, 56, 202, 0.25)' : 'none',
              transition: 'background 140ms ease, color 140ms ease, transform 120ms ease, box-shadow 140ms ease',
            }}
          >
            <i className={`fa ${tab.icon}`} aria-hidden="true"></i>{tab.label}
          </Link>
        );
      })}
    </nav>
  );
}

function AdvancedStaffProfileCard() {
  const [profile, setProfile] = useState<any>(null);
  const [lookups, setLookups] = useState<Record<string, any[]>>({});
  const [form, setForm] = useState<any>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [activeReturnSheet, setActiveReturnSheet] = useState('main');

  useEffect(() => {
    if (!message) return;
    const timeout = window.setTimeout(() => {
      if (message.type === 'success') setOpen(false);
      setMessage(null);
    }, message.type === 'success' ? 30000 : 5000);
    return () => window.clearTimeout(timeout);
  }, [message]);

  const load = async () => {
    try {
      setLoading(true);
      const [profileRes, lookupRes] = await Promise.all([
        premiumStaffRecordsApi.getMyAdvancedProfile(),
        premiumStaffRecordsApi.getMyAdvancedProfileLookups(),
      ]);
      const value = profileRes.data?.data || profileRes.data || {};
      const lookupRows = lookupRes.data?.data || lookupRes.data || [];
      const grouped: Record<string, any[]> = {};
      (Array.isArray(lookupRows) ? lookupRows : []).forEach((row: any) => {
        grouped[row.category] = [...(grouped[row.category] || []), row];
      });
      setProfile(value);
      setLookups(grouped);
      const returnFields = Object.fromEntries((value.draftReturns || []).flatMap((draft: any) => (draft.fields || []).map((field: any) => [field.columnName, field.value ?? ''])));
      setForm({ ...(value.profile || {}), dynamicFields: { ...((value.profile?.dynamicFields as any) || {}) }, returnFields });
      const firstSheet = (value.draftReturns || []).flatMap((draft: any) => draft.fields || [])[0]?.sheetKey || 'main';
      setActiveReturnSheet(firstSheet);
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.response?.data?.message || 'Advanced Staff Profile could not be loaded.' });
    } finally { setLoading(false); }
  };

  useEffect(() => { load(); }, []);

  const valueFor = (field: { key: string; dynamic?: boolean }) => {
    const value = field.dynamic ? form.dynamicFields?.[field.key] : form[field.key];
    if (field.key.toLowerCase().includes('date') && value) return String(value).slice(0, 10);
    return value || '';
  };

  const setValue = (key: string, value: any, dynamic = false) => {
    if (dynamic) setForm((current: any) => ({ ...current, dynamicFields: { ...(current.dynamicFields || {}), [key]: value } }));
    else setForm((current: any) => ({ ...current, [key]: value }));
  };

  const setReturnValue = (key: string, value: any) => setForm((current: any) => ({ ...current, returnFields: { ...(current.returnFields || {}), [key]: value } }));

  const save = async () => {
    try {
      setSaving(true);
      const payload = { ...form, dynamicFields: form.dynamicFields || {} };
      const response = await premiumStaffRecordsApi.updateMyAdvancedProfile(payload);
      const result = response.data?.data || response.data || {};
      setProfile((current: any) => ({ ...current, profile: result.profile || current.profile, editable: result.editable, syncedDraftReturns: result.syncedDraftReturns }));
       setForm({ ...(result.profile || form), dynamicFields: { ...((result.profile?.dynamicFields as any) || form.dynamicFields || {}) }, returnFields: form.returnFields || {} });
      setMessage({ type: 'success', text: `Your details have been saved and synced to the Main Staff Return Hub${result.syncedDraftReturns ? ` (${result.syncedDraftReturns} open return${result.syncedDraftReturns === 1 ? '' : 's'})` : ''}.` });
    } catch (error: any) {
      setMessage({ type: 'error', text: error?.response?.data?.message || 'Advanced Staff Profile could not be saved.' });
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <div style={{ marginTop: 24, color: '#6b7280' }}>Loading Advanced Staff Profile...</div>;
  if (!profile?.profile) return (
    <div role="alert" style={{ maxWidth: 1000, padding: 20, border: '1px solid #fca5a5', borderRadius: 12, background: '#fef2f2', color: '#991b1b', lineHeight: 1.5 }}>
      <strong>Advanced Staff Profile could not be loaded.</strong>
      <div style={{ marginTop: 6 }}>{message?.text || 'This account is not linked to a staff record in the active school. Ask a school administrator to link your account to your staff profile.'}</div>
      <Link href="/dashboard/staff-records" style={{ display: 'inline-block', marginTop: 12, color: '#1d4ed8', fontWeight: 700 }}>Open Staff Returns Hub</Link>
    </div>
  );

  const editable = Boolean(profile.editable);
  const configuredFields = (() => {
    const seen = new Set<string>();
    return (profile.draftReturns || [])
      .flatMap((draft: any) => draft.fields || [])
      .filter((field: any) => {
        const identity = `${field.sheetKey || 'main'}:${field.columnOrder ?? 0}:${field.columnLabel || field.columnName}`;
        if (seen.has(identity)) return false;
        seen.add(identity);
        return true;
      })
      .sort((a: any, b: any) => (a.sheetOrder ?? 0) - (b.sheetOrder ?? 0) || (a.columnOrder ?? 0) - (b.columnOrder ?? 0));
  })();
  const returnSheets = Array.from(new Map(configuredFields.map((field: any) => [field.sheetKey || 'main', { key: field.sheetKey || 'main', label: field.sheetLabel || 'Main Return', sheetOrder: field.sheetOrder ?? 0 }])).values()).sort((a: any, b: any) => a.sheetOrder - b.sheetOrder);
  const activeFields = configuredFields.filter((field: any) => (field.sheetKey || 'main') === activeReturnSheet);
  const returnCategory = (sourceKey: string) => {
    if (sourceKey === 'staff.gender') return 'GENDER';
    if (sourceKey === 'staff.maritalStatus') return 'MARITAL_STATUS';
    if (sourceKey === 'staff.nationality') return 'NATIONALITY';
    if (sourceKey === 'staff.employmentStatus') return 'EMPLOYMENT_STATUS';
    if (sourceKey.includes('Position')) return 'POSITION';
    if (sourceKey.includes('Qualification')) return sourceKey.includes('Teacher') ? 'TEACHER_QUALIFICATION' : 'QUALIFICATION';
    if (sourceKey.includes('Subject')) return 'SUBJECT';
    if (sourceKey === 'staff.district') return 'DISTRICT';
    if (sourceKey === 'staff.mainGradeTaught') return 'MAIN_GRADE_TAUGHT';
    if (sourceKey === 'staff.staffPresence') return 'STAFF_PRESENCE';
    if (sourceKey === 'staff.employer') return 'EMPLOYER';
    return null;
  };
  const renderConfiguredInput = (field: any) => {
    const key = field.columnName;
    const sourceKey = field.sourceKey || key;
    const category = returnCategory(sourceKey);
    const options = category ? lookups[category] || [] : [];
    const headerOptions = Array.isArray(field.options) ? field.options.map((option: any) => String(option)).filter(Boolean) : [];
    const dataType = String(field.dataType || '').toLowerCase();
    const isBoolean = dataType === 'boolean';
    const inputType = dataType === 'date' || sourceKey.toLowerCase().includes('date') ? 'date' : dataType === 'number' || dataType === 'currency' ? 'number' : 'text';
    const disabled = !editable || saving || sourceKey.startsWith('school.') || sourceKey === 'return.serialNumber';
    const currentValue = form.returnFields?.[key];
    const booleanValue = currentValue === true || String(currentValue).toLowerCase() === 'true' || String(currentValue).toLowerCase() === 'yes' ? 'true' : currentValue === false || String(currentValue).toLowerCase() === 'false' || String(currentValue).toLowerCase() === 'no' ? 'false' : '';
    const editorValue = inputType === 'date' && currentValue ? String(currentValue).slice(0, 10) : currentValue ?? '';
    return <div key={`${field.sheetKey || 'main'}-${field.columnOrder ?? key}`}><label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5 }}>{field.columnLabel || key}</label>{isBoolean ? <select disabled={disabled} value={booleanValue} onChange={e => setReturnValue(key, e.target.value === '' ? '' : e.target.value === 'true')} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: disabled ? '#f3f4f6' : '#fff', color: '#1f2937', boxSizing: 'border-box' }}><option value="">Select Yes or No</option><option value="true">Yes</option><option value="false">No</option></select> : headerOptions.length ? <select disabled={disabled} value={editorValue} onChange={e => setReturnValue(key, e.target.value)} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: disabled ? '#f3f4f6' : '#fff', color: '#1f2937', boxSizing: 'border-box' }}><option value="">Select an option</option>{headerOptions.map((option: string) => <option key={option} value={option}>{option}</option>)}</select> : options.length ? <><input list={`return-lookup-${key}`} disabled={disabled} type={inputType} value={editorValue} onChange={e => setReturnValue(key, e.target.value)} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: disabled ? '#f3f4f6' : '#fff', color: '#1f2937', boxSizing: 'border-box' }} /><datalist id={`return-lookup-${key}`}>{options.map((option: any) => <option key={option.id} value={option.label} />)}</datalist></> : <input disabled={disabled} type={inputType} value={editorValue} onChange={e => setReturnValue(key, e.target.value)} placeholder={`Enter ${field.columnLabel || key}`} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: disabled ? '#f3f4f6' : '#fff', color: '#1f2937', boxSizing: 'border-box' }} />}</div>;
  };
  const renderInput = (field: any, dynamic = false) => {
    const options = field.category ? lookups[field.category] || [] : [];
    const value = valueFor({ key: field.key, dynamic });
    return (
      <div key={`${dynamic ? 'dynamic-' : ''}${field.key}`}>
        <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: '#374151', marginBottom: 5 }}>{field.label}</label>
        {options.length ? (
          <>
            <input list={`lookup-${field.key}`} disabled={!editable || saving} type={field.type || 'text'} value={value} onChange={e => setValue(field.key, e.target.value, dynamic)} placeholder={`Select or type ${field.label.toLowerCase()}`} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: editable ? '#fff' : '#f3f4f6', color: '#1f2937', boxSizing: 'border-box' }} />
            <datalist id={`lookup-${field.key}`}>
              {options.map((option: any) => <option key={option.id} value={option.label} />)}
            </datalist>
          </>
        ) : (
          <input disabled={!editable || saving} type={field.type || 'text'} value={value} onChange={e => setValue(field.key, e.target.value, dynamic)} placeholder={field.placeholder || `Enter ${field.label.toLowerCase()}`} style={{ width: '100%', padding: '9px 10px', border: '1px solid #d1d5db', borderRadius: 7, background: editable ? '#fff' : '#f3f4f6', color: '#1f2937', boxSizing: 'border-box' }} />
        )}
      </div>
    );
  };

  return (
    <div style={{ marginTop: 24, maxWidth: 1000, background: '#fefcf9', border: '1px solid #c7d2fe', borderRadius: 16, padding: 28, boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19, color: '#1e1b4b' }}><i className="fa fa-id-card" style={{ marginRight: 8, color: '#4f46e5' }}></i>Advanced Staff Profile</h2>
          <p style={{ margin: '6px 0 0', color: '#6b7280', fontSize: 13 }}>Separate from your login profile. These records support current and future Staff Return templates.</p>
        </div>
        <span style={{ padding: '6px 10px', borderRadius: 999, fontSize: 12, fontWeight: 700, color: editable ? '#166534' : '#92400e', background: editable ? '#dcfce7' : '#fef3c7' }}>{editable ? (profile.draftReturns?.length ? 'DRAFT OPEN - EDITABLE' : 'EDITABLE') : 'LOCKED'}</span>
      </div>

      <div style={{ marginTop: 16, padding: 14, borderRadius: 9, background: editable ? '#eef2ff' : '#fff7ed', color: editable ? '#3730a3' : '#9a3412', fontSize: 13, lineHeight: 1.5 }}>
        {profile.guidance?.message}
        {profile.draftReturns?.length > 0 && <div style={{ marginTop: 5, fontWeight: 600 }}>Open return: {profile.draftReturns.map((item: any) => `${item.name} (${item.period})`).join(', ')}</div>}
      </div>

      {message && <div style={{ marginTop: 12, padding: 10, borderRadius: 7, background: message.type === 'success' ? '#dcfce7' : '#fee2e2', color: message.type === 'success' ? '#166534' : '#991b1b', fontSize: 13 }}>{message.text}</div>}

      <button onClick={() => setOpen(true)} style={{ marginTop: 18, padding: '10px 18px', background: editable ? '#4f46e5' : '#9ca3af', color: '#fff', border: 'none', borderRadius: 8, cursor: editable ? 'pointer' : 'default', fontWeight: 600 }}>
        <i className="fa fa-edit" style={{ marginRight: 7 }}></i>{editable ? 'Open Advanced Staff Profile' : 'View Advanced Staff Profile'}
      </button>

      {open && (
        <div style={{ position: 'fixed', inset: 0, zIndex: 9999, background: 'rgba(15,23,42,0.55)', display: 'flex', justifyContent: 'center', alignItems: 'center', padding: 20 }}>
          <div style={{ background: '#fff', borderRadius: 14, width: 'min(980px, 100%)', maxHeight: '92vh', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
            <div style={{ padding: '16px 22px', borderBottom: '1px solid #e5e7eb', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div><h3 style={{ margin: 0, color: '#1e1b4b' }}>Advanced Staff Profile</h3><p style={{ margin: '4px 0 0', fontSize: 12, color: '#6b7280' }}>Use the lookup options where provided. Leave unknown fields for the Staff Return Hub administrator.</p></div>
              <button onClick={() => setOpen(false)} style={{ border: 'none', background: 'none', fontSize: 24, cursor: 'pointer', color: '#6b7280' }}>&times;</button>
            </div>
            {message && (
              <div role={message.type === 'success' ? 'status' : 'alert'} style={{ margin: '14px 22px 0', padding: 16, borderRadius: 12, border: `2px solid ${message.type === 'success' ? '#22c55e' : '#ef4444'}`, background: message.type === 'success' ? '#f0fdf4' : '#fef2f2', color: message.type === 'success' ? '#166534' : '#991b1b', boxShadow: '0 4px 14px rgba(22, 101, 52, 0.12)' }}>
                {message.type === 'success' ? (
                  <>
                    <div style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
                      <i className="fa fa-check-circle" aria-hidden="true" style={{ fontSize: 24, marginTop: 2 }}></i>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontSize: 16, fontWeight: 700 }}>Save successful</div>
                        <div style={{ marginTop: 5, fontSize: 14, lineHeight: 1.5 }}>{message.text}</div>
                        <div style={{ marginTop: 5, fontSize: 12, color: '#3f6212' }}>Review the saved values below. Confirm when you are ready; this notice will close automatically in 30 seconds.</div>
                      </div>
                    </div>
                    <button type="button" onClick={() => setOpen(false)} style={{ marginTop: 12, padding: '9px 14px', border: 'none', borderRadius: 7, background: '#15803d', color: '#fff', fontWeight: 700, cursor: 'pointer' }}>
                      I’ve confirmed — close profile
                    </button>
                  </>
                ) : message.text}
              </div>
            )}
            <div style={{ padding: 22, overflowY: 'auto' }}>
              <h4 style={{ margin: '0 0 12px', color: '#374151' }}>Identity and Employment Details</h4>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>{ADVANCED_FIELDS.map(field => renderInput(field))}</div>
               <h4 style={{ margin: '24px 0 12px', color: '#374151' }}>Staff Return Guidance Fields</h4>
               <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>{ADVANCED_DYNAMIC_FIELDS.map(field => renderInput(field, true))}</div>
                {configuredFields.length > 0 && <><h4 style={{ margin: '24px 0 12px', color: '#374151' }}>Current Staff Return Template Fields</h4><p style={{ margin: '0 0 12px', color: '#6b7280', fontSize: 12 }}>Fields are separated by worksheet. Institution and school details are inherited from the Main Staff Return Hub.</p><div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 14 }}>{returnSheets.map((sheet: any) => <button type="button" key={sheet.key} onClick={() => setActiveReturnSheet(sheet.key)} style={{ padding: '7px 11px', border: activeReturnSheet === sheet.key ? '2px solid #4f46e5' : '1px solid #cbd5e1', borderRadius: 7, background: activeReturnSheet === sheet.key ? '#eef2ff' : '#fff', color: activeReturnSheet === sheet.key ? '#3730a3' : '#475569', cursor: 'pointer', fontSize: 12, fontWeight: activeReturnSheet === sheet.key ? 700 : 600 }}>{sheet.label}</button>)}</div><div style={{ marginBottom: 8, color: '#3730a3', fontSize: 12, fontWeight: 700 }}>Editing worksheet: {returnSheets.find((sheet: any) => sheet.key === activeReturnSheet)?.label || 'Main Return'}</div><div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>{activeFields.map(renderConfiguredInput)}</div></>}
            </div>
            <div style={{ padding: '12px 22px', borderTop: '1px solid #e5e7eb', display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button onClick={() => setOpen(false)} style={{ padding: '9px 16px', border: '1px solid #d1d5db', background: '#fff', borderRadius: 7, cursor: 'pointer' }}>Close</button>
              <button onClick={save} disabled={!editable || saving} style={{ padding: '9px 18px', border: 'none', background: !editable || saving ? '#9ca3af' : '#4f46e5', color: '#fff', borderRadius: 7, cursor: !editable || saving ? 'not-allowed' : 'pointer', fontWeight: 600 }}>{saving ? 'Saving and syncing...' : 'Save and Sync Return'}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
