'use client';

import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '@/lib/auth-context';
import { districtPlatformApi, unwrapDistrictData } from '@/lib/district-platform';

export type DistrictThemeId = 'civic-hybrid' | 'transparent-civic' | 'miombo-nature' | 'kafue-wetlands' | 'custom';

export type DistrictTheme = {
  id: DistrictThemeId;
  name: string;
  description: string;
  primary: string;
  accent: string;
  background: string;
  surface: string;
  ink: string;
  muted: string;
  border: string;
  glow: string;
  translucent: boolean;
};

export const DISTRICT_THEMES: DistrictTheme[] = [
  {
    id: 'civic-hybrid', name: 'Civic Hybrid', description: 'Confident navy, river teal and warm amber for formal administration.',
    primary: '#16324f', accent: '#0f8b8d', background: '#eef3f5', surface: '#ffffff', ink: '#142231', muted: '#627386', border: '#d8e2e7', glow: 'rgba(15,139,141,0.18)', translucent: false,
  },
  {
    id: 'transparent-civic', name: 'Transparent Civic', description: 'A glass-forward interface for open, traceable public service.',
    primary: '#173b59', accent: '#4aa3a2', background: '#e7f1f3', surface: 'rgba(255,255,255,0.72)', ink: '#122538', muted: '#617586', border: 'rgba(255,255,255,0.82)', glow: 'rgba(74,163,162,0.24)', translucent: true,
  },
  {
    id: 'miombo-nature', name: 'Miombo Nature', description: 'Forest green, clay and sunlight inspired by Zambia’s living landscapes.',
    primary: '#214d3a', accent: '#b9783a', background: '#f1f3ea', surface: '#fffdf8', ink: '#1c2b23', muted: '#6b766c', border: '#dce3d3', glow: 'rgba(185,120,58,0.2)', translucent: false,
  },
  {
    id: 'kafue-wetlands', name: 'Kafue Wetlands', description: 'Deep water blue and reed green for calm, data-rich oversight.',
    primary: '#123b5d', accent: '#2a9d8f', background: '#eaf3f2', surface: '#ffffff', ink: '#122532', muted: '#5e7480', border: '#d5e4e5', glow: 'rgba(42,157,143,0.2)', translucent: false,
  },
];

type ThemeContextValue = {
  theme: DistrictTheme;
  themeId: DistrictThemeId;
  setTheme: (id: DistrictThemeId) => void;
  setCustomTheme: (patch: Partial<DistrictTheme>) => void;
  themes: DistrictTheme[];
};

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function DistrictThemeProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const storageKey = `smarttech.district-theme.${user?.id || 'anonymous'}`;
  const [themeId, setThemeId] = useState<DistrictThemeId>('civic-hybrid');
  const [custom, setCustom] = useState<DistrictTheme>(DISTRICT_THEMES[0]);
  const [preferenceLoaded, setPreferenceLoaded] = useState(false);
  const scopeQuery = useQuery({ queryKey: ['district-theme-scope', user?.id], queryFn: () => districtPlatformApi.scope().then((response) => unwrapDistrictData<any>(response)), enabled: Boolean(user?.platformRoles?.length), staleTime: 5 * 60 * 1000 });
  const organisation = scopeQuery.data?.assignments?.[0]?.office?.organisation;

  useEffect(() => {
    try {
      const stored = localStorage.getItem(storageKey);
      const saved = JSON.parse(stored || 'null');
      if (saved?.themeId) setThemeId(saved.themeId);
      if (saved?.custom) setCustom({ ...DISTRICT_THEMES[0], ...saved.custom, id: 'custom', name: 'Custom office theme' });
    } catch {
      // A corrupt local preference should never prevent an officer from signing in.
    }
    setPreferenceLoaded(true);
  }, [storageKey]);

  useEffect(() => {
    if (!preferenceLoaded || !organisation?.branding) return;
    const branding = organisation.branding;
    if (branding.themeId) setThemeId(branding.themeId as DistrictThemeId);
    if (branding.primary || branding.accent || branding.background || branding.surface) {
      setCustom((current) => ({ ...current, id: 'custom', name: 'Custom office theme', primary: branding.primary || current.primary, accent: branding.accent || current.accent, background: branding.background || current.background, surface: branding.surface || current.surface }));
    }
  }, [organisation?.branding, preferenceLoaded]);

  const theme = useMemo(() => themeId === 'custom' ? custom : DISTRICT_THEMES.find((item) => item.id === themeId) || DISTRICT_THEMES[0], [custom, themeId]);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.districtTheme = theme.id;
    root.style.setProperty('--district-primary', theme.primary);
    root.style.setProperty('--district-accent', theme.accent);
    root.style.setProperty('--district-background', theme.background);
    root.style.setProperty('--district-surface', theme.surface);
    root.style.setProperty('--district-ink', theme.ink);
    root.style.setProperty('--district-muted', theme.muted);
    root.style.setProperty('--district-border', theme.border);
    root.style.setProperty('--district-glow', theme.glow);
    root.style.setProperty('--district-translucent', theme.translucent ? '1' : '0');
    localStorage.setItem(storageKey, JSON.stringify({ themeId, custom }));
  }, [custom, storageKey, theme, themeId]);

  const persistOrganisationTheme = (nextTheme: DistrictTheme, nextThemeId: DistrictThemeId) => {
    if (!organisation?.id) return;
    districtPlatformApi.updateOrganisationBranding(organisation.id, { themeId: nextThemeId, primary: nextTheme.primary, accent: nextTheme.accent, background: nextTheme.background, surface: nextTheme.surface }).catch(() => undefined);
  };

  const value = useMemo<ThemeContextValue>(() => ({
    theme, themeId, themes: DISTRICT_THEMES,
    setTheme: (id) => { const nextTheme = id === 'custom' ? custom : DISTRICT_THEMES.find((item) => item.id === id) || DISTRICT_THEMES[0]; setThemeId(id); persistOrganisationTheme(nextTheme, id); },
    setCustomTheme: (patch) => { const next: DistrictTheme = { ...custom, ...patch, id: 'custom', name: 'Custom office theme' }; setCustom(next); setThemeId('custom'); persistOrganisationTheme(next, 'custom'); },
  }), [custom, organisation?.id, theme, themeId]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useDistrictTheme() {
  const value = useContext(ThemeContext);
  if (!value) throw new Error('useDistrictTheme must be used inside DistrictThemeProvider');
  return value;
}
