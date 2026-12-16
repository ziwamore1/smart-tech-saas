'use client';

import { useEffect, useState } from 'react';
import { useRouter, useParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { superAdminApi } from '@/lib/api';
import Link from 'next/link';

const gradBlue = 'linear-gradient(135deg, #3b82f6, #2563eb)';
const gradGreen = 'linear-gradient(135deg, #10b981, #059669)';
const gradPurple = 'linear-gradient(135deg, #8b5cf6, #7c3aed)';
const gradOrange = 'linear-gradient(135deg, #ea6645, #f59e0b)';
const gradTeal = 'linear-gradient(135deg, #0d9488, #0f766e)';
const gradBlueLight = 'linear-gradient(135deg, #dbeafe, #bfdbfe)';
const gradGreenLight = 'linear-gradient(135deg, #d1fae5, #a7f3d0)';
const gradPurpleLight = 'linear-gradient(135deg, #f3e8ff, #e9d5ff)';

export default function SchoolDetailsPage() {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();
  const params = useParams();
  const schoolId = params.id as string;

  const [school, setSchool] = useState<any>(null);
  const [directors, setDirectors] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'details' | 'directors' | 'subscription'>('details');

  const [showTypeEditor, setShowTypeEditor] = useState(false);
  const [selectedTypeCode, setSelectedTypeCode] = useState('');
  const [typeUpdating, setTypeUpdating] = useState(false);
  const [typeError, setTypeError] = useState('');

  const INSTITUTION_TYPES = [
    { code: 'PRIMARY_SCHOOL', name: 'Primary School' },
    { code: 'SECONDARY_SCHOOL', name: 'Secondary School' },
    { code: 'ADVANCED_SECONDARY', name: 'Advanced Secondary' },
    { code: 'COLLEGE', name: 'College' },
    { code: 'UNIVERSITY', name: 'University' },
  ];

  const [showDirectorForm, setShowDirectorForm] = useState(false);
  const [directorForm, setDirectorForm] = useState({
    firstName: '',
    lastName: '',
    email: '',
    password: '',
    confirmPassword: '',
    phone: '',
  });
  const [directorError, setDirectorError] = useState('');
  const [directorSubmitting, setDirectorSubmitting] = useState(false);
  const [sendingLogin, setSendingLogin] = useState<string | null>(null);
  const [loginSent, setLoginSent] = useState<string | null>(null);
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [trialEndDraft, setTrialEndDraft] = useState('');
  const [trialUpdating, setTrialUpdating] = useState(false);
  const [trialMessage, setTrialMessage] = useState('');
  const [showSchoolEditor, setShowSchoolEditor] = useState(false);
  const [schoolForm, setSchoolForm] = useState({ name: '', email: '', phone: '', address: '', website: '', motto: '' });
  const [schoolSaving, setSchoolSaving] = useState(false);
  const [schoolMessage, setSchoolMessage] = useState('');
  const [editingDirector, setEditingDirector] = useState<any>(null);
  const [directorEditForm, setDirectorEditForm] = useState({ firstName: '', lastName: '', email: '', phone: '', password: '' });
  const [directorEditSaving, setDirectorEditSaving] = useState(false);

  const handleSendLogin = async (directorId: string) => {
    setSendingLogin(directorId);
    try {
      await superAdminApi.sendSchoolLink(schoolId, directorId, 'email');
      setLoginSent(directorId);
      setTimeout(() => setLoginSent(null), 3000);
    } catch (error: any) {
      console.error('Failed to send login:', error);
      setDirectorError(error?.response?.data?.message || 'Failed to send login link');
      setTimeout(() => setDirectorError(''), 3000);
    } finally {
      setSendingLogin(null);
    }
  };

  const handleRequireRegistrationReview = async () => {
    if (!window.confirm('Move this school to pending review and require the applicant to complete the registration process?')) return;
    setReviewSubmitting(true);
    try {
      const response = await superAdminApi.requireRegistrationReview(schoolId);
      const requestId = response.data?.id || response.data?.data?.id;
      if (requestId) {
        router.push(`/super-admin/registrations/${requestId}`);
      } else {
        await loadSchool();
      }
    } catch (error: any) {
      setDirectorError(error?.response?.data?.message || 'Failed to start registration review');
    } finally {
      setReviewSubmitting(false);
    }
  };

  useEffect(() => {
    if (!isLoading && !isAuthenticated) {
      router.push('/login');
    }
  }, [isAuthenticated, isLoading, router]);

  useEffect(() => {
    if (isAuthenticated && schoolId) {
      loadSchool();
    }
  }, [isAuthenticated, schoolId]);

  const loadSchool = async () => {
    try {
      setLoading(true);
      const response = await superAdminApi.getSchool(schoolId);
      const loadedSchool = response.data?.data || response.data;
      setSchool(loadedSchool);
      setSchoolForm({ name: loadedSchool?.name || '', email: loadedSchool?.email || '', phone: loadedSchool?.phone || '', address: loadedSchool?.address || '', website: loadedSchool?.website || '', motto: loadedSchool?.motto || '' });
      setTrialEndDraft(loadedSchool?.trialEndsAt ? new Date(loadedSchool.trialEndsAt).toISOString().slice(0, 10) : '');
      await loadDirectors();
    } catch (error) {
      console.error('Failed to load school:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadDirectors = async () => {
    try {
      const response = await superAdminApi.getDirectors(schoolId);
      setDirectors(response.data?.data || response.data || []);
    } catch (error) {
      console.error('Failed to load directors:', error);
    }
  };

  const setTrialFromDays = (days: number) => {
    const expiry = new Date(Date.now() + days * 86400000);
    setTrialEndDraft(expiry.toISOString().slice(0, 10));
  };

  const saveTrialPeriod = async () => {
    if (!trialEndDraft) { setTrialMessage('Choose a trial expiry date.'); return; }
    setTrialUpdating(true);
    setTrialMessage('');
    try {
      await superAdminApi.updateSubscription(schoolId, { subscriptionStatus: 'trial', trialEndsAt: new Date(`${trialEndDraft}T23:59:59`).toISOString(), isActive: true });
      setTrialMessage('Trial period saved. The school keeps its assigned package and is active until the selected date.');
      await loadSchool();
    } catch (error: any) {
      setTrialMessage(error?.response?.data?.message || 'Could not update the trial period.');
    } finally { setTrialUpdating(false); }
  };

  const activateSchoolFully = async () => {
    setTrialUpdating(true);
    setTrialMessage('');
    try {
      await superAdminApi.updateSubscription(schoolId, { subscriptionStatus: 'active', trialEndsAt: null, isActive: true });
      setTrialMessage('School account activated fully.');
      await loadSchool();
    } catch (error: any) {
      setTrialMessage(error?.response?.data?.message || 'Could not activate the school account.');
    } finally { setTrialUpdating(false); }
  };

  const saveSchoolDetails = async () => {
    setSchoolSaving(true);
    setSchoolMessage('');
    try {
      await superAdminApi.updateSchool(schoolId, schoolForm);
      setSchoolMessage('School details updated successfully.');
      setShowSchoolEditor(false);
      await loadSchool();
    } catch (error: any) {
      setSchoolMessage(error?.response?.data?.message || 'Could not update school details.');
    } finally { setSchoolSaving(false); }
  };

  const openDirectorEditor = (director: any) => {
    setEditingDirector(director);
    setDirectorEditForm({ firstName: director.firstName || '', lastName: director.lastName || '', email: director.email || '', phone: director.phone || '', password: '' });
  };

  const saveDirectorDetails = async () => {
    if (!editingDirector) return;
    setDirectorEditSaving(true);
    setDirectorError('');
    try {
      await superAdminApi.updateDirector(schoolId, editingDirector.id, { ...directorEditForm, password: directorEditForm.password || undefined });
      setEditingDirector(null);
      await loadDirectors();
    } catch (error: any) {
      setDirectorError(error?.response?.data?.message || 'Could not update Director details.');
    } finally { setDirectorEditSaving(false); }
  };

  const handleCreateDirector = async (e: React.FormEvent) => {
    e.preventDefault();
    setDirectorError('');

    if (directorForm.password !== directorForm.confirmPassword) {
      setDirectorError('Passwords do not match');
      return;
    }

    if (directorForm.password.length < 8) {
      setDirectorError('Password must be at least 8 characters');
      return;
    }

    setDirectorSubmitting(true);
    try {
      await superAdminApi.createDirector(schoolId, {
        firstName: directorForm.firstName,
        lastName: directorForm.lastName,
        email: directorForm.email,
        password: directorForm.password,
        phone: directorForm.phone,
      });
      await loadDirectors();
      setShowDirectorForm(false);
      setDirectorForm({ firstName: '', lastName: '', email: '', password: '', confirmPassword: '', phone: '' });
    } catch (error: any) {
      console.error('Failed to create director:', error);
      setDirectorError(error?.response?.data?.message || 'Failed to create director');
    } finally {
      setDirectorSubmitting(false);
    }
  };

  const inputStyle = {
    width: '100%',
    padding: '12px 14px',
    borderRadius: '10px',
    border: '1px solid #d1d5db',
    fontSize: '14px',
    outline: 'none',
    background: '#fefcf9',
  };

  if (isLoading || loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', background: '#f5efe8' }}>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '16px' }}>
          <div style={{ width: '48px', height: '48px', background: gradBlue, borderRadius: '12px', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 700, fontSize: '18px' }}>
            <i className="fa fa-building"></i>
          </div>
          <div style={{ width: '40px', height: '40px', border: '3px solid #e8ddd0', borderTopColor: '#3b82f6', borderRadius: '50%', animation: 'spin 1s linear infinite' }}></div>
        </div>
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>
    );
  }

  if (!isAuthenticated || !school) return null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '24px' }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '16px' }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '4px' }}>
            <Link href="/super-admin/schools" style={{ color: '#9ca3af', fontSize: '20px' }}><i className="fa fa-arrow-left"></i></Link>
            <h1 style={{ fontSize: '28px', fontWeight: 700, color: '#1f2937', margin: 0 }}>{school.name}</h1>
          </div>
          <p style={{ fontSize: '14px', color: '#6b7280', margin: '0 0 0 36px' }}>School Details</p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ padding: '6px 14px', fontSize: '13px', fontWeight: 600, borderRadius: '20px', background: school.subscriptionStatus === 'active' ? '#d1fae5' : '#fef3c7', color: school.subscriptionStatus === 'active' ? '#059669' : '#d97706', textTransform: 'capitalize' }}>
            {school.subscriptionStatus || 'active'}
          </span>
          <button type="button" onClick={() => setActiveTab('subscription')} style={{ padding: '9px 14px', background: school.subscriptionStatus === 'trial' ? gradBlue : '#fff', color: school.subscriptionStatus === 'trial' ? '#fff' : '#1d4ed8', border: school.subscriptionStatus === 'trial' ? 'none' : '1px solid #bfdbfe', borderRadius: '9px', fontSize: '13px', fontWeight: 700, cursor: 'pointer' }}>
            <i className="fa fa-clock" style={{ marginRight: 6 }}></i>{school.subscriptionStatus === 'trial' ? 'Manage Trial' : 'Manage Subscription'}
          </button>
           </div>

         </div>

      {/* Tabs */}
      <div style={{ display: 'flex', gap: '4px', borderBottom: '1px solid #e8ddd0' }}>
        {(['details', 'directors', 'subscription'] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            style={{
              padding: '12px 20px',
              fontSize: '14px',
              fontWeight: 600,
              border: 'none',
              background: 'transparent',
              color: activeTab === tab ? '#3b82f6' : '#6b7280',
              borderBottom: activeTab === tab ? '2px solid #3b82f6' : '2px solid transparent',
              cursor: 'pointer',
              textTransform: 'capitalize',
            }}
          >
            {tab === 'directors' ? `Directors (${directors.length})` : tab === 'subscription' ? 'Subscription & Trial' : 'Details'}
          </button>
        ))}
      </div>

      {/* Details Tab */}
      {activeTab === 'details' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(350px, 1fr))', gap: '24px' }}>
           <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '24px', border: '1px solid #f3f4f6', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
             <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
               <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: 0 }}>School Information</h2>
               <button onClick={() => { setSchoolMessage(''); setShowSchoolEditor(true); }} style={{ padding: '7px 11px', background: '#eff6ff', color: '#1d4ed8', border: '1px solid #bfdbfe', borderRadius: 7, cursor: 'pointer', fontSize: 12, fontWeight: 600 }}><i className="fa fa-pen" style={{ marginRight: 5 }}></i>Edit Details</button>
             </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: '14px', color: '#6b7280' }}>Institution Type</span>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>
                    {school.institutionType?.name || school.institutionType?.code || 'Not set'}
                  </span>
                  <button onClick={() => { setSelectedTypeCode(school.institutionType?.code || ''); setShowTypeEditor(true); }} style={{ padding: '4px 10px', background: 'transparent', border: '1px solid #d1d5db', borderRadius: '6px', color: '#6b7280', fontSize: '12px', cursor: 'pointer' }}>
                    <i className="fa fa-pen"></i>
                  </button>
                </div>
              </div>
              {school.registrationNumber && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Registration Number</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>{school.registrationNumber}</span>
                </div>
              )}
              {school.email && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Email</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>{school.email}</span>
                </div>
              )}
              {school.phone && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Phone</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>{school.phone}</span>
                </div>
              )}
              {school.address && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Address</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937' }}>{school.address}</span>
                </div>
              )}
              {school.website && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Website</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#3b82f6' }}>{school.website}</span>
                </div>
              )}
              {school.motto && (
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span style={{ fontSize: '14px', color: '#6b7280' }}>Motto</span>
                  <span style={{ fontSize: '14px', fontWeight: 500, color: '#1f2937', fontStyle: 'italic' }}>"{school.motto}"</span>
                </div>
              )}
            </div>
           </div>
           {school.registrationRequests?.[0] && (
             <div style={{ marginTop: 20, background: '#fff7ed', borderRadius: '16px', padding: '20px', border: '1px solid #fed7aa' }}>
               <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                 <div><h2 style={{ fontSize: '16px', fontWeight: 700, color: '#9a3412', margin: 0 }}>Registration Review</h2><p style={{ fontSize: 12, color: '#c2410c', margin: '5px 0 0' }}>Landing-page registration workflow and owner checks.</p></div>
                 <span style={{ padding: '5px 10px', borderRadius: 999, background: '#fed7aa', color: '#9a3412', fontSize: 11, fontWeight: 700 }}>{String(school.registrationRequests[0].status).replace(/_/g, ' ')}</span>
               </div>
               {school.registrationRequests[0].ownerNotes && <p style={{ margin: '12px 0 0', color: '#7c2d12', fontSize: 12 }}><strong>Owner notes:</strong> {school.registrationRequests[0].ownerNotes}</p>}
               <Link href={`/super-admin/registrations/${school.registrationRequests[0].id}`} style={{ display: 'inline-block', marginTop: 12, padding: '8px 12px', borderRadius: 7, background: '#ea6645', color: '#fff', fontSize: 12, fontWeight: 700, textDecoration: 'none' }}>Open Review Process</Link>
             </div>
           )}

           <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '24px', border: '1px solid #f3f4f6', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: '0 0 16px' }}>Statistics</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
              <div style={{ background: gradBlueLight, borderRadius: '12px', padding: '16px' }}>
                <p style={{ fontSize: '28px', fontWeight: 700, color: '#2563eb', margin: 0 }}>{school._count?.students || 0}</p>
                <p style={{ fontSize: '13px', color: '#6b7280', margin: '4px 0 0' }}>Students</p>
              </div>
              <div style={{ background: gradGreenLight, borderRadius: '12px', padding: '16px' }}>
                <p style={{ fontSize: '28px', fontWeight: 700, color: '#059669', margin: 0 }}>{school._count?.teachers || 0}</p>
                <p style={{ fontSize: '13px', color: '#6b7280', margin: '4px 0 0' }}>Teachers</p>
              </div>
              <div style={{ background: gradPurpleLight, borderRadius: '12px', padding: '16px' }}>
                <p style={{ fontSize: '28px', fontWeight: 700, color: '#7c3aed', margin: 0 }}>{school._count?.classes || 0}</p>
                <p style={{ fontSize: '13px', color: '#6b7280', margin: '4px 0 0' }}>Classes</p>
              </div>
              <div style={{ background: '#fef3c7', borderRadius: '12px', padding: '16px' }}>
                <p style={{ fontSize: '28px', fontWeight: 700, color: '#d97706', margin: 0 }}>{school._count?.subjects || 0}</p>
                <p style={{ fontSize: '13px', color: '#6b7280', margin: '4px 0 0' }}>Subjects</p>
             </div>
            </div>
           </div>
           <div style={{ background: school.subscriptionStatus === 'trial' ? '#eff6ff' : '#fefcf9', borderRadius: '16px', padding: '24px', border: school.subscriptionStatus === 'trial' ? '1px solid #bfdbfe' : '1px solid #f3f4f6', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
             <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
               <div>
                 <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: '0 0 6px' }}>{school.subscriptionStatus === 'trial' ? 'Trial Management' : 'Subscription Management'}</h2>
                 <p style={{ fontSize: '13px', color: '#4b5563', margin: 0, lineHeight: 1.5 }}>
                   {school.subscriptionStatus === 'trial'
                     ? school.trialEndsAt ? `Trial ends ${new Date(school.trialEndsAt).toLocaleDateString()}.` : 'This trial has no expiry date yet.'
                     : 'Review or change this school\'s access status and trial period.'}
                 </p>
               </div>
               <i className="fa fa-clock" style={{ color: '#2563eb', fontSize: 20 }}></i>
             </div>
             <button type="button" onClick={() => setActiveTab('subscription')} style={{ marginTop: 16, padding: '9px 13px', background: gradBlue, color: '#fff', border: 'none', borderRadius: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
               {school.subscriptionStatus === 'trial' ? 'Edit Trial Period' : 'Open Subscription Controls'}
             </button>
           </div>
         </div>
        </div>
      )}

      {/* Directors Tab */}
      {activeTab === 'directors' && (
        <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '24px', border: '1px solid #f3f4f6', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '20px' }}>
            <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: 0 }}>Directors</h2>
            <button onClick={() => setShowDirectorForm(true)} style={{ padding: '10px 18px', background: gradGreen, color: 'white', borderRadius: '10px', border: 'none', fontSize: '14px', fontWeight: 600, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <i className="fa fa-plus"></i> Add Director
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {directors.map((director: any) => (
              <div key={director.id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px', borderRadius: '12px', border: '1px solid #f3f4f6' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
                  <div style={{ width: '44px', height: '44px', background: gradPurple, borderRadius: '50%', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'white', fontWeight: 600 }}>
                    {director.firstName?.[0]}{director.lastName?.[0]}
                  </div>
                  <div>
                    <p style={{ fontSize: '14px', fontWeight: 600, color: '#1f2937', margin: 0 }}>{director.firstName} {director.lastName}</p>
                     <p style={{ fontSize: '13px', color: '#6b7280', margin: 0 }}>{director.email}</p>
                     <p style={{ fontSize: '12px', color: '#6b7280', margin: '3px 0 0' }}><i className="fa fa-phone" style={{ marginRight: 5 }}></i>{director.phone || 'No phone recorded'}</p>
                  </div>
                </div>
                 <div style={{ display: 'flex', gap: '8px' }}>
                   <button onClick={() => openDirectorEditor(director)} style={{ padding: '8px 12px', background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '8px', color: '#1d4ed8', fontSize: '13px', fontWeight: 500, cursor: 'pointer' }}><i className="fa fa-pen" style={{ marginRight: 5 }}></i>Edit</button>
                  {loginSent === director.id ? (
                    <button disabled style={{ padding: '8px 14px', background: '#d1fae5', borderRadius: '8px', border: 'none', color: '#059669', fontSize: '13px', fontWeight: 500, cursor: 'default' }}>
                      <i className="fa fa-check" style={{ marginRight: '6px' }}></i> Sent!
                    </button>
                  ) : (
                    <button 
                      onClick={() => handleSendLogin(director.id)} 
                      disabled={sendingLogin === director.id}
                      style={{ padding: '8px 14px', background: '#fee2e2', borderRadius: '8px', border: 'none', color: '#dc2626', fontSize: '13px', fontWeight: 500, cursor: sendingLogin === director.id ? 'not-allowed' : 'pointer', opacity: sendingLogin === director.id ? 0.6 : 1 }}
                    >
                      <i className={`fa ${sendingLogin === director.id ? 'fa-spinner fa-spin' : 'fa-envelope'}`} style={{ marginRight: '6px' }}></i> 
                      {sendingLogin === director.id ? 'Sending...' : 'Send Login'}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {directors.length === 0 && (
              <p style={{ fontSize: '14px', color: '#9ca3af', textAlign: 'center', padding: '32px' }}>No directors found</p>
            )}
          </div>

           {/* Add Director Modal */}
           {editingDirector && (
             <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
               <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', maxWidth: '460px', width: '90%' }}>
                 <h3 style={{ fontSize: '20px', fontWeight: 700, color: '#1f2937', margin: '0 0 18px' }}>Edit Director Details</h3>
                 {directorError && <div style={{ padding: 10, marginBottom: 12, borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontSize: 13 }}>{directorError}</div>}
                 <div style={{ display: 'grid', gap: 12 }}>
                   {(['firstName', 'lastName', 'email', 'phone', 'password'] as const).map(field => <label key={field} style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>{field === 'password' ? 'New Password (optional)' : field === 'firstName' ? 'First Name' : field === 'lastName' ? 'Last Name' : field === 'email' ? 'Email' : 'Phone'}<input type={field === 'password' ? 'password' : field === 'email' ? 'email' : field === 'phone' ? 'tel' : 'text'} value={directorEditForm[field]} onChange={e => setDirectorEditForm(current => ({ ...current, [field]: e.target.value }))} style={{ ...inputStyle, display: 'block', marginTop: 5 }} /></label>)}
                 </div>
                 <div style={{ display: 'flex', gap: 10, marginTop: 18 }}><button onClick={() => setEditingDirector(null)} style={{ flex: 1, padding: 11, background: '#fff', border: '1px solid #d1d5db', borderRadius: 8, cursor: 'pointer' }}>Cancel</button><button onClick={saveDirectorDetails} disabled={directorEditSaving} style={{ flex: 1, padding: 11, background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>{directorEditSaving ? 'Saving...' : 'Save Changes'}</button></div>
               </div>
             </div>
           )}
           {showDirectorForm && (
            <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, backdropFilter: 'blur(4px)' }}>
              <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', maxWidth: '450px', width: '90%' }}>
                <h3 style={{ fontSize: '20px', fontWeight: 700, color: '#1f2937', margin: '0 0 20px' }}>Add New Director</h3>
                {directorError && (
                  <div style={{ padding: '12px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', fontSize: '13px', marginBottom: '16px' }}>{directorError}</div>
                )}
                <form onSubmit={handleCreateDirector} style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '12px' }}>
                    <div>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>First Name *</label>
                      <input required type="text" value={directorForm.firstName} onChange={(e) => setDirectorForm({ ...directorForm, firstName: e.target.value })} style={inputStyle} />
                    </div>
                    <div>
                      <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Last Name *</label>
                      <input required type="text" value={directorForm.lastName} onChange={(e) => setDirectorForm({ ...directorForm, lastName: e.target.value })} style={inputStyle} />
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Email *</label>
                    <input required type="email" value={directorForm.email} onChange={(e) => setDirectorForm({ ...directorForm, email: e.target.value })} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Phone</label>
                    <input type="tel" value={directorForm.phone} onChange={(e) => setDirectorForm({ ...directorForm, phone: e.target.value })} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Password *</label>
                    <input required type="password" minLength={8} value={directorForm.password} onChange={(e) => setDirectorForm({ ...directorForm, password: e.target.value })} style={inputStyle} />
                  </div>
                  <div>
                    <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Confirm Password *</label>
                    <input required type="password" value={directorForm.confirmPassword} onChange={(e) => setDirectorForm({ ...directorForm, confirmPassword: e.target.value })} style={inputStyle} />
                  </div>
                  <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
                    <button type="button" onClick={() => setShowDirectorForm(false)} style={{ flex: 1, padding: '12px', background: '#fefcf9', border: '1px solid #d1d5db', borderRadius: '10px', color: '#374151', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
                    <button type="submit" disabled={directorSubmitting} style={{ flex: 1, padding: '12px', background: gradGreen, color: 'white', borderRadius: '10px', border: 'none', fontSize: '14px', fontWeight: 600, cursor: directorSubmitting ? 'not-allowed' : 'pointer', opacity: directorSubmitting ? 0.6 : 1 }}>
                      {directorSubmitting ? 'Adding...' : 'Add Director'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      )}

      {/* Subscription Tab */}
      {activeTab === 'subscription' && (
        <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '24px', border: '1px solid #f3f4f6', boxShadow: '0 1px 3px rgba(0,0,0,0.06)' }}>
          <h2 style={{ fontSize: '18px', fontWeight: 600, color: '#1f2937', margin: '0 0 20px' }}>Subscription Details</h2>
           <div style={{ display: 'grid', gap: '16px', maxWidth: '400px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '16px', borderRadius: '12px', background: '#f5efe8' }}>
              <span style={{ fontSize: '14px', color: '#6b7280' }}>Current Plan</span>
              <span style={{ fontSize: '14px', fontWeight: 600, color: '#1f2937', textTransform: 'capitalize' }}>{school.subscriptionTier || 'basic'}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', padding: '16px', borderRadius: '12px', background: '#f5efe8' }}>
              <span style={{ fontSize: '14px', color: '#6b7280' }}>Status</span>
              <span style={{ fontSize: '14px', fontWeight: 600, color: school.subscriptionStatus === 'active' ? '#059669' : '#d97706', textTransform: 'capitalize' }}>{school.subscriptionStatus || 'active'}</span>
            </div>
            {school.subscription?.expiresAt && (
              <div style={{ display: 'flex', justifyContent: 'space-between', padding: '16px', borderRadius: '12px', background: '#f5efe8' }}>
                <span style={{ fontSize: '14px', color: '#6b7280' }}>Expires</span>
                <span style={{ fontSize: '14px', fontWeight: 600, color: '#1f2937' }}>{new Date(school.subscription.expiresAt).toLocaleDateString()}</span>
              </div>
            )}
            <div style={{ display: 'flex', gap: '12px', marginTop: '8px' }}>
              <button style={{ padding: '10px 18px', background: '#fee2e2', borderRadius: '10px', border: 'none', color: '#dc2626', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
                <i className="fa fa-ban" style={{ marginRight: '6px' }}></i> Deactivate
              </button>
              <button style={{ padding: '10px 18px', background: gradBlue, borderRadius: '10px', border: 'none', color: 'white', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>
                <i className="fa fa-credit-card" style={{ marginRight: '6px' }}></i> Change Plan
              </button>
            </div>
             {school.subscriptionStatus === 'trial' && !school.trialEndsAt && (
              <div style={{ marginTop: '18px', padding: '14px', borderRadius: '10px', background: '#fff7ed', border: '1px solid #fed7aa' }}>
                <p style={{ margin: '0 0 10px', fontSize: '13px', color: '#9a3412' }}>
                  This legacy trial has no expiry date and has not completed the registration review process. Login is blocked until review is completed.
                </p>
                <button onClick={handleRequireRegistrationReview} disabled={reviewSubmitting} style={{ padding: '10px 16px', background: gradOrange, borderRadius: '8px', border: 'none', color: 'white', fontSize: '13px', fontWeight: 600, cursor: reviewSubmitting ? 'not-allowed' : 'pointer', opacity: reviewSubmitting ? 0.65 : 1 }}>
                  <i className="fa fa-inbox" style={{ marginRight: '6px' }}></i> {reviewSubmitting ? 'Starting Review...' : 'Require Registration Review'}
                </button>
               </div>
             )}
             <div style={{ marginTop: '18px', padding: '18px', borderRadius: '12px', background: '#eff6ff', border: '1px solid #bfdbfe' }}>
               <h3 style={{ margin: '0 0 6px', color: '#1e3a8a', fontSize: '16px' }}>Trial Period Controls</h3>
               <p style={{ margin: '0 0 12px', color: '#1e40af', fontSize: '13px', lineHeight: 1.5 }}>Set or extend this school&apos;s trial independently. The package selected during registration is retained while the trial is active.</p>
               <input type="date" value={trialEndDraft} min={new Date().toISOString().slice(0, 10)} onChange={e => setTrialEndDraft(e.target.value)} style={inputStyle} />
               <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap', marginTop: '8px' }}>
                 {[30, 60, 90, 180, 365].map(days => <button key={days} type="button" onClick={() => setTrialFromDays(days)} style={{ padding: '6px 9px', border: '1px solid #93c5fd', borderRadius: '7px', background: '#fff', color: '#1d4ed8', cursor: 'pointer', fontSize: '12px' }}>{days} days</button>)}
               </div>
               <div style={{ display: 'flex', gap: '8px', marginTop: '12px', flexWrap: 'wrap' }}>
                 <button type="button" onClick={saveTrialPeriod} disabled={trialUpdating} style={{ padding: '9px 12px', background: '#2563eb', color: '#fff', border: 'none', borderRadius: '8px', cursor: trialUpdating ? 'not-allowed' : 'pointer', fontWeight: 600 }}>{trialUpdating ? 'Saving...' : 'Save / Extend Trial'}</button>
                 <button type="button" onClick={activateSchoolFully} disabled={trialUpdating} style={{ padding: '9px 12px', background: '#059669', color: '#fff', border: 'none', borderRadius: '8px', cursor: trialUpdating ? 'not-allowed' : 'pointer', fontWeight: 600 }}>Activate Fully</button>
               </div>
               {trialMessage && <p style={{ margin: '10px 0 0', color: trialMessage.toLowerCase().includes('could not') || trialMessage.toLowerCase().includes('choose') ? '#b91c1c' : '#166534', fontSize: '12px' }}>{trialMessage}</p>}
             </div>
           </div>
        </div>
      )}
      {showSchoolEditor && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50 }}>
          <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', maxWidth: '520px', width: '92%' }}>
            <h3 style={{ fontSize: 20, fontWeight: 700, color: '#1f2937', margin: '0 0 18px' }}>Edit School Details</h3>
            {schoolMessage && <div style={{ padding: 10, marginBottom: 12, borderRadius: 8, background: '#fee2e2', color: '#b91c1c', fontSize: 13 }}>{schoolMessage}</div>}
            <div style={{ display: 'grid', gap: 12 }}>{(['name', 'email', 'phone', 'address', 'website', 'motto'] as const).map(field => <label key={field} style={{ fontSize: 13, fontWeight: 600, color: '#374151' }}>{field[0].toUpperCase() + field.slice(1)}<input type={field === 'email' ? 'email' : 'text'} value={schoolForm[field]} onChange={e => setSchoolForm(current => ({ ...current, [field]: e.target.value }))} style={{ ...inputStyle, display: 'block', marginTop: 5 }} /></label>)}</div>
            <div style={{ display: 'flex', gap: 10, marginTop: 18 }}><button onClick={() => setShowSchoolEditor(false)} style={{ flex: 1, padding: 11, background: '#fff', border: '1px solid #d1d5db', borderRadius: 8, cursor: 'pointer' }}>Cancel</button><button onClick={saveSchoolDetails} disabled={schoolSaving} style={{ flex: 1, padding: 11, background: '#2563eb', color: '#fff', border: 'none', borderRadius: 8, cursor: 'pointer' }}>{schoolSaving ? 'Saving...' : 'Save School Details'}</button></div>
          </div>
        </div>
      )}
      {/* Institution Type Editor Modal */}
      {showTypeEditor && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.5)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 50, backdropFilter: 'blur(4px)' }}>
          <div style={{ background: '#fefcf9', borderRadius: '16px', padding: '28px', maxWidth: '420px', width: '90%' }}>
            <h3 style={{ fontSize: '20px', fontWeight: 700, color: '#1f2937', margin: '0 0 6px' }}>Change Institution Type</h3>
            <p style={{ fontSize: '14px', color: '#6b7280', margin: '0 0 20px' }}>This will update the school's modules, features, and dashboards.</p>
            {typeError && (
              <div style={{ padding: '12px', borderRadius: '8px', background: '#fee2e2', color: '#dc2626', fontSize: '13px', marginBottom: '16px' }}>{typeError}</div>
            )}
            <div style={{ marginBottom: '20px' }}>
              <label style={{ fontSize: '13px', fontWeight: 600, color: '#374151', marginBottom: '6px', display: 'block' }}>Institution Type</label>
              <select
                value={selectedTypeCode}
                onChange={(e) => setSelectedTypeCode(e.target.value)}
                style={{ width: '100%', padding: '12px 14px', borderRadius: '10px', border: '1px solid #d1d5db', fontSize: '14px', outline: 'none', background: '#fefcf9' }}
              >
                <option value="">Select type...</option>
                {INSTITUTION_TYPES.map((t) => (
                  <option key={t.code} value={t.code}>{t.name}</option>
                ))}
              </select>
            </div>
            <div style={{ display: 'flex', gap: '12px' }}>
              <button onClick={() => setShowTypeEditor(false)} style={{ flex: 1, padding: '12px', background: '#fefcf9', border: '1px solid #d1d5db', borderRadius: '10px', color: '#374151', fontSize: '14px', fontWeight: 600, cursor: 'pointer' }}>Cancel</button>
              <button
                onClick={async () => {
                  if (!selectedTypeCode) return;
                  setTypeUpdating(true);
                  setTypeError('');
                  try {
                    await superAdminApi.updateSchool(schoolId, { institutionType: selectedTypeCode });
                    setShowTypeEditor(false);
                    loadSchool();
                  } catch (err: any) {
                    setTypeError(err?.response?.data?.message || 'Failed to update institution type');
                  } finally {
                    setTypeUpdating(false);
                  }
                }}
                disabled={typeUpdating || !selectedTypeCode}
                style={{ flex: 1, padding: '12px', background: 'linear-gradient(135deg, #3b82f6, #2563eb)', color: 'white', borderRadius: '10px', border: 'none', fontSize: '14px', fontWeight: 600, cursor: typeUpdating || !selectedTypeCode ? 'not-allowed' : 'pointer', opacity: typeUpdating || !selectedTypeCode ? 0.6 : 1 }}
              >
                {typeUpdating ? 'Updating...' : 'Save'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
