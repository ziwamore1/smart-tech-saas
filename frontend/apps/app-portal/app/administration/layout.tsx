'use client';

import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { AdministrationShell } from '@/components/district-platform/AdministrationShell';
import '../administration.css';

export default function AdministrationLayout({ children }: { children: React.ReactNode }) {
  const { isAuthenticated, isLoading } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (!isLoading && !isAuthenticated) router.replace('/login?redirect=/administration');
  }, [isAuthenticated, isLoading, router]);

  if (isLoading || !isAuthenticated) {
    return <div className="admin-loading"><div className="admin-loading-mark">ST</div><span>Opening your secure administration workspace…</span></div>;
  }

  return <AdministrationShell>{children}</AdministrationShell>;
}
