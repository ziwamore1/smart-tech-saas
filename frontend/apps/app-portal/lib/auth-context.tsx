'use client';

import { createContext, useContext, ReactNode, useState, useEffect } from 'react';
import { authApi, roleApi } from '@/lib/api';

interface User {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  phone?: string;
  username?: string;
  schoolId?: string | null;
  roles: string[];
  platformRoles?: string[];
  schoolRoles?: string[];
  role?: string;
  teacherId?: string;
  classTeacherOf?: string;
  institutionType?: string | null;
}

interface AuthContextType {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isSuperAdmin: boolean;
  isPureSuperAdmin: boolean;
  isDirector: boolean;
  isTeacher: boolean;
  isClassTeacher: boolean;
  isAdministrationUser: boolean;
  allRoles: string[];
  login: (identifier: string, password: string, isSuperAdmin?: boolean, schoolId?: string) => Promise<User>;
  logout: () => void;
  switchToSchool: (schoolId: string) => Promise<void>;
  switchToSuperAdmin: () => void;
  isImpersonating: boolean;
  canReturnToSuperAdmin: boolean;
  isAuthenticated: boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function mergeAllRoles(user: User | null): string[] {
  if (!user) return [];
  const seen = new Set<string>();
  const merged: string[] = [];
  const add = (r: string) => {
    const key = r.toLowerCase().replace(/\s+/g, '');
    if (!seen.has(key)) { seen.add(key); merged.push(r); }
  };
  (user.roles || []).forEach(add);
  (user.platformRoles || []).forEach(add);
  (user.schoolRoles || []).forEach(add);
  return merged;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasSuperAdminSession, setHasSuperAdminSession] = useState(false);

  useEffect(() => {
    const storedToken = localStorage.getItem('auth_token');
    const storedUser = localStorage.getItem('user');
    
    if (!storedToken || !storedUser) {
      // Do not let a stale cookie make middleware redirect back to the dashboard.
      document.cookie = 'auth_token=;path=/;max-age=0';
      document.cookie = 'institution_type=;path=/;max-age=0';
      setToken(null);
      setUser(null);
      setHasSuperAdminSession(false);
      setIsLoading(false);
      return;
    }

    setToken(storedToken);
    try {
      const parsedUser = JSON.parse(storedUser);
      setUser(parsedUser);
      setHasSuperAdminSession(!!localStorage.getItem('sa_token'));
      setIsLoading(false);
    } catch (e) {
      localStorage.removeItem('auth_token');
      localStorage.removeItem('user');
      localStorage.removeItem('sa_token');
      localStorage.removeItem('sa_user');
      setToken(null);
      setUser(null);
      setHasSuperAdminSession(false);
      setIsLoading(false);
    }
  }, []);

  const login = async (identifier: string, password: string, isSuperAdmin: boolean = false, schoolId?: string) => {
    try {
      const response = isSuperAdmin 
        ? await authApi.superAdminLogin(identifier, password)
        : await authApi.login(identifier, password, schoolId);
      
      const responseData = response.data?.data || response.data;
      const access_token = responseData?.access_token;
      
      if (!access_token) {
        console.error('[Auth] No access token in response');
        throw new Error('Login failed: No access token received');
      }
      
      localStorage.setItem('auth_token', access_token);
      setToken(access_token);

      const payload = JSON.parse(atob(access_token.split('.')[1]));
      console.log('[Auth] JWT Payload:', JSON.stringify(payload));
      
      let userData: User;
      if (isSuperAdmin || payload.type === 'super_admin') {
        localStorage.setItem('sa_token', access_token);
        setHasSuperAdminSession(true);
        userData = {
          id: payload.sub,
          email: responseData?.user?.email || identifier,
          fullName: responseData?.user?.fullName || '',
          firstName: responseData?.user?.fullName?.split(' ')[0] || '',
          lastName: responseData?.user?.fullName?.split(' ').slice(1).join(' ') || '',
          phone: responseData?.user?.phone,
          roles: ['SuperAdmin'],
          role: 'SuperAdmin',
          schoolId: null,
        };
        localStorage.setItem('sa_user', JSON.stringify(userData));
      } else {
        localStorage.removeItem('sa_token');
        localStorage.removeItem('sa_user');
        setHasSuperAdminSession(false);
        userData = {
          id: payload.sub,
          email: responseData?.user?.email || identifier,
          firstName: responseData?.user?.firstName || payload.firstName || '',
          lastName: responseData?.user?.lastName || payload.lastName || '',
          phone: responseData?.user?.phone,
          schoolId: payload.schoolId,
          roles: payload.roles || [],
          platformRoles: payload.platformRoles || responseData?.user?.platformRoles || [],
          schoolRoles: payload.schoolRoles || responseData?.user?.schoolRoles || [],
          teacherId: payload.teacherId,
          classTeacherOf: payload.classTeacherOf,
          institutionType: payload.institutionType || null,
        };
        console.log('[Auth] User data set:', JSON.stringify(userData));
        console.log('[Auth] responseData.user:', JSON.stringify(responseData?.user));
      }
      
      localStorage.setItem('user', JSON.stringify(userData));
      setUser(userData);

      document.cookie = `auth_token=${access_token};path=/;max-age=${7 * 24 * 60 * 60};SameSite=Lax`;
      const instType = userData.institutionType || '';
      document.cookie = `institution_type=${instType};path=/;max-age=${7 * 24 * 60 * 60};SameSite=Lax`;

      return userData;
    } catch (error: any) {
      console.error('[Auth] Login error:', error);
      throw error;
    }
  };

  const logout = () => {
    localStorage.removeItem('auth_token');
    localStorage.removeItem('sa_token');
    localStorage.removeItem('user');
    localStorage.removeItem('sa_user');
    document.cookie = 'auth_token=;path=/;max-age=0';
    document.cookie = 'institution_type=;path=/;max-age=0';
    setToken(null);
    setUser(null);
    setHasSuperAdminSession(false);
    setTimeout(() => {
      window.location.href = '/login';
    }, 50);
  };

  const switchToSchool = async (schoolId: string) => {
    const saToken = localStorage.getItem('sa_token');
    if (!saToken) {
      console.error('[Auth] No SuperAdmin token available for identity switch');
      throw new Error('No SuperAdmin token available. Please log in as Super Admin first.');
    }

    if (!localStorage.getItem('sa_user') && user) {
      localStorage.setItem('sa_user', JSON.stringify(user));
    }

    const response = await authApi.switchIdentity(schoolId);
    const data = response.data?.data || response.data;
    if (!data?.access_token) throw new Error('Failed to switch identity');

    localStorage.setItem('auth_token', data.access_token);
    localStorage.setItem('user', JSON.stringify(data.user));
    setHasSuperAdminSession(true);
    document.cookie = `auth_token=${data.access_token};path=/;max-age=${7 * 24 * 60 * 60};SameSite=Lax`;
    const instType = data.user?.institutionType || '';
    document.cookie = `institution_type=${instType};path=/;max-age=${7 * 24 * 60 * 60};SameSite=Lax`;
    window.location.href = '/dashboard';
  };

  const switchToSuperAdmin = () => {
    const saToken = localStorage.getItem('sa_token');
    const saUser = localStorage.getItem('sa_user');
    if (!saToken || !saUser) {
      window.location.href = '/login';
      return;
    }
    localStorage.setItem('auth_token', saToken);
    localStorage.setItem('user', saUser);
    document.cookie = `auth_token=${saToken};path=/;max-age=${7 * 24 * 60 * 60};SameSite=Lax`;
    document.cookie = 'institution_type=;path=/;max-age=0';
    window.location.href = '/super-admin';
  };

  const allRoles = mergeAllRoles(user);
  const isSuperAdmin = allRoles.includes('SuperAdmin');
  const isPureSuperAdmin = isSuperAdmin && !user?.schoolId;
  const isImpersonating = isSuperAdmin && !!user?.schoolId;
  const canReturnToSuperAdmin = hasSuperAdminSession && !!user?.schoolId;
  const isDirector = allRoles.includes('Director') || allRoles.includes('SuperAdmin');
  const isTeacher = allRoles.includes('Teacher') || allRoles.includes('Class Teacher') || allRoles.includes('ClassTeacher');
  const isClassTeacher = allRoles.includes('Class Teacher') || allRoles.includes('ClassTeacher') || !!user?.classTeacherOf;
  const isAdministrationUser = !!user?.platformRoles?.length && !isSuperAdmin;

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isLoading,
        isSuperAdmin,
        isPureSuperAdmin,
        isDirector,
        isTeacher,
         isClassTeacher,
         isAdministrationUser,
        allRoles,
        login,
        logout,
        switchToSchool,
        switchToSuperAdmin,
        isImpersonating,
        canReturnToSuperAdmin,
        isAuthenticated: !!token && !!user,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}

export function useUserRoles() {
  const { allRoles } = useAuth();
  return allRoles;
}

export function useIsSuperAdmin() {
  const { isSuperAdmin } = useAuth();
  return isSuperAdmin;
}

export function useIsPureSuperAdmin() {
  const { isPureSuperAdmin } = useAuth();
  return isPureSuperAdmin;
}

export function useIsDirector() {
  const { isDirector } = useAuth();
  return isDirector;
}

export function useIsTeacher() {
  const { isTeacher } = useAuth();
  return isTeacher;
}

export function useIsClassTeacher() {
  const { isClassTeacher } = useAuth();
  return isClassTeacher;
}

export function hasRole(roles: string[], requiredRole: string): boolean {
  return roles.some(r => r.toLowerCase().replace(/\s+/g, '') === requiredRole.toLowerCase().replace(/\s+/g, ''));
}

export function hasAnyRole(roles: string[], requiredRoles: string[]): boolean {
  return requiredRoles.some(role => hasRole(roles, role));
}
