'use client';

import { useState, useEffect } from 'react';
import { identityApi } from '@/lib/api';
import { useAuth } from '@/lib/auth-context';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { toast } from 'sonner';
import {
  Search, Shield, UserPlus, Lock, Unlock, RefreshCw, Send, Key,
  Smartphone, Monitor, AlertTriangle, CheckCircle, XCircle,
  Clock, Eye, EyeOff, Copy, Download, FileText, Loader2,
} from 'lucide-react';

export default function PasswordHubPage() {
  const { user, isSuperAdmin, isDirector } = useAuth();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selectedUser, setSelectedUser] = useState<any>(null);
  const [showUserDetail, setShowUserDetail] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 1 });
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [deliveryChannel, setDeliveryChannel] = useState<'SMS' | 'EMAIL'>('SMS');
  const [bulkLoading, setBulkLoading] = useState(false);

  useEffect(() => {
    loadUsers();
  }, [roleFilter, statusFilter, page]);

  const loadUsers = async () => {
    setLoading(true);
    try {
      const params: any = {};
      if (roleFilter !== 'all') params.role = roleFilter;
      if (statusFilter !== 'all') params.accountStatus = statusFilter;
      if (search) params.search = search;
      params.page = page;
      params.limit = 25;
      const res = await identityApi.getPasswordHub(params);
      const rawPayload = res.data?.data ?? res.data ?? {};
      const payload = Array.isArray(rawPayload)
        ? { data: rawPayload, pagination: res.data?.pagination }
        : rawPayload;
      setUsers(payload.data || []);
      if (payload.pagination) setPagination(payload.pagination);
      setSelectedIds([]);
    } catch (error: any) {
      toast.error('Failed to load users');
    } finally {
      setLoading(false);
    }
  };

  const toggleSelected = (id: string, checked: boolean) => {
    setSelectedIds((current) => checked ? Array.from(new Set([...current, id])) : current.filter((item) => item !== id));
  };

  const togglePageSelection = (checked: boolean) => {
    setSelectedIds(checked ? users.map((row) => row.id) : []);
  };

  const handleBulkDelivery = async () => {
    if (!selectedIds.length) return;
    setBulkLoading(true);
    try {
      const response = await identityApi.bulkGenerateCredentials(selectedIds, deliveryChannel);
      const result = response.data?.data || response.data || {};
      toast.success(`Credentials processed: ${result.succeeded ?? 0} succeeded, ${result.failed ?? 0} failed`);
      await loadUsers();
    } catch (error: any) {
      toast.error(error.response?.data?.message || 'Bulk credential delivery failed');
    } finally {
      setBulkLoading(false);
    }
  };

  const handleAction = async (action: string, userId: string) => {
    setActionLoading(`${action}-${userId}`);
    try {
      const row = users.find((candidate) => candidate.id === userId);
      if (action === 'request-phone-correction' && row?.parentRecordId) {
        const response = await identityApi.requestParentPhoneCorrection(row.parentRecordId, row.schoolId || user?.schoolId || undefined);
        const result = response.data?.data || response.data || {};
        toast.success(result.guidance || 'The class teacher was notified by SMS to collect the correct parent phone number.');
        await loadUsers();
        return;
      }
      const parentAccount = row?.roles?.some((role: string) => role.toLowerCase() === 'parent');
      const studentAccount = row?.roles?.some((role: string) => role.toLowerCase() === 'student');
      if (parentAccount && ['generate', 'resend', 'reset'].includes(action)) {
        if (!row.parentRecordId) throw new Error('No parent record is linked to this login. Link the account to a parent and child before delivering credentials.');
        const response = await identityApi.sendParentCredentialsBySms(row.parentRecordId, row.schoolId || user?.schoolId || undefined);
        const result = response.data?.data || response.data || {};
        if (!result.success) {
          toast.warning(result.guidance || result.error || 'No SMS was sent. Check the recorded parent phone issue.');
        } else {
          toast.success(`Parent and ${result.childCount} linked child credential set(s) sent by SMS.`);
        }
        await loadUsers();
        return;
      }
      switch (action) {
        case 'generate':
          {
            const response = await identityApi.generateCredentials(userId, studentAccount ? 'SMS' : 'EMAIL');
            const result = response.data?.data || response.data || {};
            if (studentAccount && !result.success) toast.warning(result.guidance || result.error || 'No student credentials were sent. Check linked parent phone records.');
            else toast.success(studentAccount ? result.guidance || 'Student credentials sent to linked parents by SMS.' : 'Credentials generated and sent');
          }
          break;
        case 'resend':
          {
            const response = await identityApi.resendCredentials(userId, studentAccount ? 'SMS' : 'EMAIL');
            const result = response.data?.data || response.data || {};
            if (studentAccount && !result.success) toast.warning(result.guidance || result.error || 'No student credentials were sent. Check linked parent phone records.');
            else toast.success(studentAccount ? result.guidance || 'Student credentials sent to linked parents by SMS.' : 'Credentials resent');
          }
          break;
        case 'reset':
          const res = await identityApi.resetPassword(userId);
          const resetResult = res.data?.data || res.data || {};
          if ((parentAccount || studentAccount) && !resetResult.success) toast.warning(resetResult.guidance || resetResult.error || 'Credentials were not sent.');
          else toast.success(parentAccount || studentAccount ? resetResult.guidance || 'Credentials sent by SMS.' : 'Password reset successfully');
          if (!parentAccount && !studentAccount && resetResult.newPassword) {
            navigator.clipboard.writeText(resetResult.newPassword);
            toast.info('New password copied to clipboard');
          }
          break;
        case 'lock':
          await identityApi.lockAccount(userId);
          toast.success('Account locked');
          break;
        case 'unlock':
          await identityApi.unlockAccount(userId);
          toast.success('Account unlocked');
          break;
        case 'force-logout':
          await identityApi.forceLogoutUser(userId);
          toast.success('All devices logged out');
          break;
        case 'force-change':
          await identityApi.forcePasswordChange(userId);
          toast.success('Password change forced');
          break;
      }
      loadUsers();
    } catch (error: any) {
      toast.error(error.response?.data?.message || `Action failed: ${action}`);
    } finally {
      setActionLoading(null);
    }
  };

  const getStatusBadge = (status: string) => {
    const variants: Record<string, any> = {
      ACTIVE: { label: 'Active', className: 'text-green-600 bg-green-50 dark:bg-green-950/30' },
      LOCKED: { label: 'Locked', className: 'text-red-600 bg-red-50 dark:bg-red-950/30' },
      SUSPENDED: { label: 'Suspended', className: 'text-yellow-600 bg-yellow-50 dark:bg-yellow-950/30' },
      INACTIVE: { label: 'Inactive', className: 'text-muted-foreground' },
    };
    const config = variants[status] || { label: status, className: '' };
    return <Badge className={config.className}>{config.label}</Badge>;
  };

  if (!isSuperAdmin && !isDirector) {
    return (
      <div className="flex items-center justify-center h-96">
        <Card className="w-96">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Shield className="w-5 h-5 text-red-500" />
              Access Denied
            </CardTitle>
            <CardDescription>Only SuperAdmin and Director can access the Password Management Hub.</CardDescription>
          </CardHeader>
        </Card>
      </div>
    );
  }

  return (
    <div className="container mx-auto p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold flex items-center gap-2">
            <Shield className="w-8 h-8 text-blue-600" />
            Password Management Hub
          </h1>
          <p className="text-muted-foreground mt-1">
            Centralized credential governance and identity security management
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" onClick={loadUsers} disabled={loading}>
            <RefreshCw className={`w-4 h-4 mr-2 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
        </div>
      </div>

      <Card>
        <CardContent className="pt-6">
          <div className="flex flex-wrap gap-4 items-center">
            <div className="flex-1 min-w-[200px] relative">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <Input
                placeholder="Search users by name, email, or username..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && loadUsers()}
                className="pl-10"
              />
            </div>
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="w-[180px]">
                <SelectValue placeholder="All Roles" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Roles</SelectItem>
                <SelectItem value="Student">Students</SelectItem>
                <SelectItem value="Parent">Parents</SelectItem>
                <SelectItem value="Teacher">Teachers</SelectItem>
                <SelectItem value="Class Teacher">Class Teachers</SelectItem>
                <SelectItem value="HOD">HOD</SelectItem>
                <SelectItem value="Director">Directors</SelectItem>
                <SelectItem value="Deputy Director">Deputy Directors</SelectItem>
                <SelectItem value="Head Teacher">Head Teachers</SelectItem>
                <SelectItem value="Accountant">Accountants</SelectItem>
                <SelectItem value="Secretary">Secretaries</SelectItem>
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-[160px]">
                <SelectValue placeholder="All Status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Status</SelectItem>
                <SelectItem value="ACTIVE">Active</SelectItem>
                <SelectItem value="LOCKED">Locked</SelectItem>
                <SelectItem value="SUSPENDED">Suspended</SelectItem>
                <SelectItem value="INACTIVE">Inactive</SelectItem>
              </SelectContent>
            </Select>
            <Button onClick={loadUsers} disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Search className="w-4 h-4 mr-2" />}
              Search
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="py-4 flex flex-wrap items-center gap-3">
          <div className="font-medium text-sm">{selectedIds.length} selected</div>
          <Select value={deliveryChannel} onValueChange={(value: 'SMS' | 'EMAIL') => setDeliveryChannel(value)}>
            <SelectTrigger className="w-[160px]"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="SMS">Send by SMS</SelectItem>
              <SelectItem value="EMAIL">Send by Email</SelectItem>
            </SelectContent>
          </Select>
          <Button onClick={handleBulkDelivery} disabled={!selectedIds.length || bulkLoading}>
            {bulkLoading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
            Send credentials
          </Button>
          <Button variant="outline" onClick={() => togglePageSelection(selectedIds.length !== users.length)} disabled={!users.length}>
            {selectedIds.length === users.length ? 'Clear page' : 'Select page'}
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Account Overview</CardTitle>
          <CardDescription>{users.length} user(s) found</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px]">
              <thead>
                <tr className="border-b text-left text-sm font-medium text-muted-foreground">
                    <th className="pb-3 pr-4 whitespace-nowrap"><input type="checkbox" checked={users.length > 0 && selectedIds.length === users.length} onChange={(event) => togglePageSelection(event.target.checked)} /></th>
                    <th className="pb-3 pr-4 whitespace-nowrap">User</th>
                    <th className="pb-3 pr-4 whitespace-nowrap">Phone / Linked Children</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">Roles</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">Status</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">MFA</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">Last Login</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">Devices</th>
                  <th className="pb-3 pr-4 whitespace-nowrap">Actions</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12">
                      <Loader2 className="w-8 h-8 animate-spin mx-auto text-muted-foreground" />
                    </td>
                  </tr>
                ) : users.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-muted-foreground">
                      No users found matching your criteria
                    </td>
                  </tr>
                ) : (
                  users.map((u) => (
                    <tr key={u.id} className="border-b hover:bg-muted/50 cursor-pointer" onClick={() => { setSelectedUser(u); setShowUserDetail(true); }}>
                      <td className="py-3 pr-4" onClick={(event) => event.stopPropagation()}><input type="checkbox" checked={selectedIds.includes(u.id)} onChange={(event) => toggleSelected(u.id, event.target.checked)} /></td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        <div>
                          <div className="font-medium">{u.firstName} {u.lastName}</div>
                          <div className="text-sm text-muted-foreground">{u.email || 'SMS-only parent account'}</div>
                          {u.username && <div className="text-xs text-muted-foreground">@{u.username}</div>}
                        </div>
                      </td>
                      <td className="py-3 pr-4 min-w-[190px]">
                        <div className="text-sm">{u.phone || <span className="text-amber-700">No phone recorded</span>}</div>
                        {u.roles?.some((role: string) => role.toLowerCase() === 'parent') && (
                          <div className="mt-1 space-y-1">
                            <Badge className={u.parentPhoneStatus === 'VALID' ? 'text-green-700 bg-green-50' : 'text-red-700 bg-red-50'}>
                              {u.parentPhoneStatus || 'MISSING'} PHONE
                            </Badge>
                            <div className="text-xs text-muted-foreground">
                              {u.linkedChildren?.length ? `${u.linkedChildren.length} linked child(ren): ${u.linkedChildren.map((child: any) => `${child.firstName} ${child.lastName}`).join(', ')}` : 'No linked children'}
                            </div>
                            {u.phoneCorrectionRequestedAt && <div className="text-xs text-amber-700">Correction requested {new Date(u.phoneCorrectionRequestedAt).toLocaleDateString()}</div>}
                            {u.parentPhoneGuidance && <div className="text-xs text-red-700">{u.parentPhoneGuidance}</div>}
                            {u.credentialDeliveryError && <div className="text-xs text-red-700">Last delivery: {u.credentialDeliveryError}</div>}
                          </div>
                        )}
                      </td>
                      <td className="py-3 pr-4">
                        <div className="flex flex-wrap gap-1">
                          {u.roles?.map((role: string) => (
                            <Badge key={role} variant="outline" className="text-xs whitespace-nowrap">{role}</Badge>
                          ))}
                        </div>
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap">{getStatusBadge(u.accountStatus)}</td>
                      <td className="py-3 pr-4 whitespace-nowrap">
                        {u.mfaEnabled ? (
                          <Badge className="text-green-600 bg-green-50 dark:bg-green-950/30 text-xs">Enabled</Badge>
                        ) : (
                          <Badge variant="secondary" className="text-xs">Disabled</Badge>
                        )}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-sm text-muted-foreground">
                        {u.lastLogin ? new Date(u.lastLogin).toLocaleDateString() : 'Never'}
                      </td>
                      <td className="py-3 pr-4 whitespace-nowrap text-sm">{u.activeSessions || 0}</td>
                      <td className="py-3 pr-4">
                        <div className="flex gap-1" onClick={(e) => e.stopPropagation()}>
                          {u.roles?.some((role: string) => ['parent', 'student'].includes(role.toLowerCase())) ? (
                            <Button size="icon" variant="outline" title={u.roles?.some((role: string) => role.toLowerCase() === 'student') ? 'Send student credentials to linked parents by SMS' : 'Send parent and linked child credentials by SMS'} onClick={() => handleAction('generate', u.id)} disabled={actionLoading === `generate-${u.id}` || (u.roles?.some((role: string) => role.toLowerCase() === 'parent') && !u.parentRecordId)} className="hover:bg-teal-50 hover:text-teal-700 hover:border-teal-300">
                              {actionLoading === `generate-${u.id}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                            </Button>
                          ) : actionLoading === `generate-${u.id}` ? (
                            <Button size="icon" variant="outline" disabled>
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </Button>
                          ) : (
                            <Button size="icon" variant="outline" title="Generate Credentials" onClick={() => handleAction('generate', u.id)} className="hover:bg-blue-50 hover:text-blue-600 hover:border-blue-300 transition-all">
                              <Key className="w-4 h-4" />
                            </Button>
                          )}
                          {!u.parentRecordId && (actionLoading === `reset-${u.id}` ? (
                            <Button size="icon" variant="outline" disabled>
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </Button>
                          ) : (
                            <Button size="icon" variant="outline" title="Reset Password" onClick={() => handleAction('reset', u.id)} className="hover:bg-amber-50 hover:text-amber-600 hover:border-amber-300 transition-all">
                              <RefreshCw className="w-4 h-4" />
                            </Button>
                          ))}
                          {!u.parentOnly && (u.accountStatus === 'LOCKED' ? (
                            actionLoading === `unlock-${u.id}` ? (
                              <Button size="icon" variant="outline" disabled>
                                <Loader2 className="w-4 h-4 animate-spin" />
                              </Button>
                            ) : (
                              <Button size="icon" variant="outline" title="Unlock Account" onClick={() => handleAction('unlock', u.id)} className="hover:bg-green-50 hover:text-green-600 hover:border-green-300 transition-all">
                                <Unlock className="w-4 h-4 text-green-500" />
                              </Button>
                            )
                          ) : (
                            actionLoading === `lock-${u.id}` ? (
                              <Button size="icon" variant="outline" disabled>
                                <Loader2 className="w-4 h-4 animate-spin" />
                              </Button>
                            ) : (
                              <Button size="icon" variant="outline" title="Lock Account" onClick={() => handleAction('lock', u.id)} className="hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition-all">
                                <Lock className="w-4 h-4 text-red-500" />
                              </Button>
                            )
                          ))}
                          {!u.parentOnly && (actionLoading === `force-logout-${u.id}` ? (
                            <Button size="icon" variant="outline" disabled>
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </Button>
                          ) : (
                            <Button size="icon" variant="outline" title="Force Logout" onClick={() => handleAction('force-logout', u.id)} className="hover:bg-purple-50 hover:text-purple-600 hover:border-purple-300 transition-all">
                              <Monitor className="w-4 h-4" />
                            </Button>
                          ))}
                          {!u.parentRecordId && (actionLoading === `resend-${u.id}` ? (
                            <Button size="icon" variant="outline" disabled>
                              <Loader2 className="w-4 h-4 animate-spin" />
                            </Button>
                          ) : (
                            <Button size="icon" variant="outline" title="Resend Credentials" onClick={() => handleAction('resend', u.id)} className="hover:bg-teal-50 hover:text-teal-600 hover:border-teal-300 transition-all">
                              <Send className="w-4 h-4" />
                            </Button>
                          ))}
                          {u.roles?.some((role: string) => role.toLowerCase() === 'parent') && !u.parentRecordId && (
                            <Button size="icon" variant="outline" title="Open Parents Management to link this parent to a learner" onClick={() => { window.location.href = '/dashboard/parents'; }} className="hover:bg-blue-50 hover:text-blue-700 hover:border-blue-300">
                              <UserPlus className="w-4 h-4" />
                            </Button>
                          )}
                          {u.parentRecordId && u.parentPhoneStatus !== 'VALID' && (
                              <Button size="icon" variant="outline" title="Record request for a correct parent phone through the linked child" onClick={() => handleAction('request-phone-correction', u.id)} disabled={actionLoading === `request-phone-correction-${u.id}`} className="hover:bg-amber-50 hover:text-amber-700 hover:border-amber-300">
                              {actionLoading === `request-phone-correction-${u.id}` ? <Loader2 className="w-4 h-4 animate-spin" /> : <AlertTriangle className="w-4 h-4" />}
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>Showing {users.length} of {pagination.total} accounts</span>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" disabled={page <= 1 || loading} onClick={() => setPage((current) => current - 1)}>Previous</Button>
          <span className="px-2 py-1">Page {page} of {pagination.totalPages}</span>
          <Button variant="outline" size="sm" disabled={page >= pagination.totalPages || loading} onClick={() => setPage((current) => current + 1)}>Next</Button>
        </div>
      </div>

      <Dialog open={showUserDetail} onOpenChange={setShowUserDetail}>
        <DialogContent className="max-w-3xl">
          <DialogHeader>
            <DialogTitle>Account Details</DialogTitle>
            <DialogDescription>Full security and credential information</DialogDescription>
          </DialogHeader>
          {selectedUser && (
            <Tabs defaultValue="overview">
              <TabsList>
                <TabsTrigger value="overview">Overview</TabsTrigger>
                <TabsTrigger value="credentials">Credentials</TabsTrigger>
                <TabsTrigger value="sessions">Sessions</TabsTrigger>
                <TabsTrigger value="security">Security</TabsTrigger>
              </TabsList>
              <TabsContent value="overview" className="space-y-4 pt-4">
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm text-muted-foreground">Name</label>
                    <p className="font-medium">{selectedUser.firstName} {selectedUser.lastName}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Email</label>
                    <p className="font-medium">{selectedUser.email}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Username</label>
                    <p className="font-medium">{selectedUser.username || 'N/A'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Phone</label>
                    <p className="font-medium">{selectedUser.phone || 'N/A'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Status</label>
                    <div>{getStatusBadge(selectedUser.accountStatus)}</div>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">MFA</label>
                    <p className="font-medium">{selectedUser.mfaEnabled ? 'Enabled' : 'Disabled'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Failed Attempts</label>
                    <p className="font-medium">{selectedUser.failedAttempts}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Force Change Password</label>
                    <p className="font-medium">{selectedUser.mustChangePassword ? 'Yes' : 'No'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Last Login</label>
                    <p className="font-medium">{selectedUser.lastLogin ? new Date(selectedUser.lastLogin).toLocaleString() : 'Never'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Last Password Change</label>
                    <p className="font-medium">{selectedUser.lastPasswordChange ? new Date(selectedUser.lastPasswordChange).toLocaleString() : 'Never'}</p>
                  </div>
                  <div>
                    <label className="text-sm text-muted-foreground">Created</label>
                    <p className="font-medium">{new Date(selectedUser.createdAt).toLocaleDateString()}</p>
                  </div>
                </div>
              </TabsContent>
              <TabsContent value="credentials" className="space-y-4 pt-4">
                {selectedUser.parentRecordId && (
                  <div className="rounded-lg border bg-muted/30 p-4 space-y-3">
                    <div>
                      <h3 className="font-semibold">Parent SMS delivery and linked children</h3>
                      <p className="text-sm text-muted-foreground">Phone status: {selectedUser.parentPhoneStatus || 'UNKNOWN'} · Phone: {selectedUser.phone || 'Not recorded'}</p>
                      {selectedUser.parentPhoneGuidance && <p className="mt-1 text-sm text-red-700">{selectedUser.parentPhoneGuidance}</p>}
                    </div>
                    <div className="text-sm">
                      <strong>Linked children:</strong>{' '}
                      {selectedUser.linkedChildren?.length
                        ? selectedUser.linkedChildren.map((child: any) => `${child.firstName} ${child.lastName}${child.username ? ` (${child.username})` : ''}`).join(', ')
                        : 'None linked'}
                    </div>
                    {selectedUser.parentDeliveryHistory?.map((delivery: any) => (
                      <div key={delivery.id} className="rounded-md border bg-background p-3 text-sm">
                        <div className="flex flex-wrap justify-between gap-2 font-medium">
                          <span>{delivery.status}</span>
                          <span className="text-muted-foreground">{new Date(delivery.createdAt).toLocaleString()}</span>
                        </div>
                        {delivery.recipientPhone && <p className="text-muted-foreground">Recipient: {delivery.recipientPhone}</p>}
                        {delivery.errorMessage && <p className="mt-1 text-red-700">{delivery.errorMessage}</p>}
                      </div>
                    ))}
                    {selectedUser.parentPhoneStatus !== 'VALID' && selectedUser.parentRecordId && (
                      <Button variant="outline" onClick={() => handleAction('request-phone-correction', selectedUser.id)} disabled={actionLoading === `request-phone-correction-${selectedUser.id}`}>
                        {actionLoading === `request-phone-correction-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <AlertTriangle className="w-4 h-4 mr-2" />}
                        Notify class teacher by SMS
                      </Button>
                    )}
                  </div>
                )}
                {selectedUser.lastCredential ? (
                  <div className="space-y-2">
                    <div className="flex justify-between p-3 bg-muted rounded-lg">
                      <div>
                        <p className="text-sm"><strong>Username:</strong> {selectedUser.lastCredential.generatedUsername}</p>
                        <p className="text-sm"><strong>Channel:</strong> {selectedUser.lastCredential.deliveryChannel}</p>
                        <p className="text-sm"><strong>Status:</strong> {selectedUser.lastCredential.deliveryStatus}</p>
                      </div>
                      <div className="text-right text-sm text-muted-foreground">
                        <p>Generated: {new Date(selectedUser.lastCredential.generatedAt).toLocaleDateString()}</p>
                        {selectedUser.lastCredential.deliveredAt && (
                          <p>Delivered: {new Date(selectedUser.lastCredential.deliveredAt).toLocaleDateString()}</p>
                        )}
                      </div>
                    </div>
                    <Button size="sm" variant="outline" onClick={() => handleAction('resend', selectedUser.id)} disabled={actionLoading === `resend-${selectedUser.id}`}>
                      {actionLoading === `resend-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Send className="w-4 h-4 mr-2" />}
                      Resend Credentials
                    </Button>
                  </div>
                ) : (
                  <div className="text-center py-8 text-muted-foreground">
                    <Key className="w-12 h-12 mx-auto mb-2 opacity-50" />
                    <p>No credentials generated yet</p>
                    <Button className="mt-4" size="sm" onClick={() => handleAction('generate', selectedUser.id)} disabled={actionLoading === `generate-${selectedUser.id}`}>
                      {actionLoading === `generate-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Key className="w-4 h-4 mr-2" />}
                      Generate Credentials
                    </Button>
                  </div>
                )}
              </TabsContent>
              <TabsContent value="sessions" className="space-y-4 pt-4">
                <div className="text-center py-8 text-muted-foreground">
                  <Monitor className="w-12 h-12 mx-auto mb-2 opacity-50" />
                  <p>Active Sessions: {selectedUser.activeSessions || 0}</p>
                  <p>Active Devices: {selectedUser.activeDevices || 0}</p>
                  <Button className="mt-4" size="sm" variant="destructive" onClick={() => handleAction('force-logout', selectedUser.id)} disabled={actionLoading === `force-logout-${selectedUser.id}`}>
                    {actionLoading === `force-logout-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Monitor className="w-4 h-4 mr-2" />}
                    Force Logout All Devices
                  </Button>
                </div>
              </TabsContent>
              <TabsContent value="security" className="space-y-4 pt-4">
                <div className="flex gap-2">
                  {selectedUser.accountStatus === 'LOCKED' ? (
                    <Button size="sm" onClick={() => handleAction('unlock', selectedUser.id)} disabled={actionLoading === `unlock-${selectedUser.id}`}>
                      {actionLoading === `unlock-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Unlock className="w-4 h-4 mr-2" />}
                      Unlock Account
                    </Button>
                  ) : (
                    <Button size="sm" variant="destructive" onClick={() => handleAction('lock', selectedUser.id)} disabled={actionLoading === `lock-${selectedUser.id}`}>
                      {actionLoading === `lock-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Lock className="w-4 h-4 mr-2" />}
                      Lock Account
                    </Button>
                  )}
                  <Button size="sm" variant="outline" onClick={() => handleAction('force-change', selectedUser.id)} disabled={actionLoading === `force-change-${selectedUser.id}`}>
                    {actionLoading === `force-change-${selectedUser.id}` ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RefreshCw className="w-4 h-4 mr-2" />}
                    Force Password Change
                  </Button>
                </div>
              </TabsContent>
            </Tabs>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
