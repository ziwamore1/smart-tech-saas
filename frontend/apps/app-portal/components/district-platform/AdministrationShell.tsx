'use client';

import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useState, type CSSProperties, type ReactNode } from 'react';
import { BarChart3, Building2, ChevronLeft, ChevronRight, CircleHelp, ClipboardCheck, FileText, LayoutDashboard, LogOut, Menu, Palette, School, ShieldCheck, Users, X } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { useDistrictTheme } from './DistrictThemeProvider';

const navigation = [
  { label: 'Overview', href: '/administration', icon: LayoutDashboard },
  { label: 'Report library', href: '/administration/reports', icon: FileText },
  { label: 'Submission desk', href: '/administration/report-requests', icon: ClipboardCheck },
  { label: 'School registry', href: '/administration/schools', icon: School },
  { label: 'Office scope', href: '/administration/scope', icon: ShieldCheck },
  { label: 'People and desks', href: '/administration/people', icon: Users },
  { label: 'Themes and layout', href: '/administration/settings', icon: Palette },
  { label: 'Guided help', href: '/administration/help', icon: CircleHelp },
];

function initials(first?: string, last?: string) {
  return `${first?.[0] || ''}${last?.[0] || ''}`.toUpperCase() || 'MO';
}

export function AdministrationShell({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const { theme } = useDistrictTheme();
  const pathname = usePathname();
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const active = (href: string) => href === '/administration' ? pathname === href : pathname.startsWith(href);
  const displayName = user?.fullName || `${user?.firstName || ''} ${user?.lastName || ''}`.trim() || 'Education officer';
  const role = user?.platformRoles?.[0] || user?.roles?.[0] || 'Administrative user';
  const roleNames = [...(user?.roles || []), ...(user?.platformRoles || [])].map((item: string) => String(item).replace(/[^a-z0-9]/gi, '').toLowerCase());
  const isSuperAdmin = Boolean(user?.isSuperAdmin || roleNames.includes('superadmin'));
  const platformLabel = isSuperAdmin ? 'National Platform' : pathname.startsWith('/administration/provincial') || String(user?.platformRoles?.[0] || '').toLowerCase().includes('provincial') ? 'Provincial Platform' : 'District Platform';

  const nav = (
    <nav className="admin-nav" aria-label={`${platformLabel} navigation`}>
      <div className="admin-nav-label">Workspace</div>
      {navigation.map(({ label, href, icon: Icon }) => (
        <Link key={href} href={href} onClick={() => setMobileOpen(false)} className={`admin-nav-link ${active(href) ? 'active' : ''}`} aria-current={active(href) ? 'page' : undefined}>
          <Icon size={18} strokeWidth={active(href) ? 2.4 : 1.8} />
          {!collapsed && <span>{label}</span>}
        </Link>
      ))}
    </nav>
  );

  return (
    <div className="admin-app-shell" style={{ '--admin-glow': theme.glow } as CSSProperties}>
      <aside className={`admin-sidebar ${collapsed ? 'collapsed' : ''} ${mobileOpen ? 'mobile-open' : ''}`}>
        <div className="admin-brand">
          <div className="admin-brand-mark"><BarChart3 size={21} /></div>
          {!collapsed && <div><strong>{platformLabel}</strong><span>Education administration</span></div>}
          <button className="admin-mobile-close" onClick={() => setMobileOpen(false)} aria-label="Close navigation"><X size={19} /></button>
        </div>
        {nav}
        <div className="admin-sidebar-footer">
          {!collapsed && <div className="admin-scope-note"><Building2 size={16} /><span>Scope follows your active office assignment.</span></div>}
          <button className="admin-collapse" onClick={() => setCollapsed((value) => !value)} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'}>
            {collapsed ? <ChevronRight size={17} /> : <ChevronLeft size={17} />} {!collapsed && <span>Collapse menu</span>}
          </button>
        </div>
      </aside>
      {mobileOpen && <button className="admin-mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileOpen(false)} />}
      <main className={`admin-main ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <header className="admin-topbar">
          <div className="admin-topbar-left">
            <button className="admin-mobile-menu" onClick={() => setMobileOpen(true)} aria-label="Open navigation"><Menu size={21} /></button>
            <div><span className="admin-eyebrow">National education administration</span><h1>{pathname === '/administration' ? 'Command centre' : navigation.find((item) => active(item.href))?.label || 'Workspace'}</h1></div>
          </div>
          <div className="admin-topbar-actions">
             {isSuperAdmin && <Link href="/super-admin" className="admin-superadmin-return"><ShieldCheck size={15} /> SuperAdmin Platform</Link>}
             <Link href="/administration/settings" className="admin-theme-chip"><span style={{ background: theme.accent }} />{theme.name}</Link>
            <div className="admin-user-menu"><div className="admin-avatar">{initials(user?.firstName, user?.lastName)}</div><div className="admin-user-copy"><strong>{displayName}</strong><span>{role}</span></div></div>
            <button className="admin-icon-button" onClick={() => { logout(); router.push('/login'); }} aria-label="Sign out" title="Sign out"><LogOut size={18} /></button>
          </div>
        </header>
        <div className="admin-content">{children}</div>
      </main>
    </div>
  );
}
