'use client';

import { useQuery } from '@tanstack/react-query';
import { aiApi, getApiErrorMessage } from '@/lib/api';

type ProviderStatus = { configured: boolean; unavailableUntil: string | null; lastError: string | null };

export default function AiStatusPage() {
  const query = useQuery({ queryKey: ['ai-status'], queryFn: async () => (await aiApi.status()).data });
  const data = query.data;

  return (
    <main style={{ maxWidth: 1100, margin: '0 auto', padding: '32px 18px 60px', color: '#17324d' }}>
      <button type="button" onClick={() => { window.location.href = '/dashboard'; }} style={{ border: 0, background: 'transparent', color: '#356080', cursor: 'pointer', padding: 0 }}>Back to dashboard</button>
      <p style={{ margin: '28px 0 8px', color: '#6b8296', fontSize: 12, fontWeight: 800, letterSpacing: 2, textTransform: 'uppercase' }}>School administration</p>
      <h1 style={{ margin: 0, fontSize: 'clamp(30px, 5vw, 46px)' }}>Smart Tech AI status</h1>
      <p style={{ maxWidth: 700, color: '#63798a', lineHeight: 1.6 }}>This is the school leadership AI status section. It is available to Directors, Deputy Directors, Head Teachers, Deputy Heads, Deputies and HODs, not only to a role named Admin.</p>
      {query.isLoading && <p>Loading AI provider status...</p>}
      {query.error && <p role="alert" style={{ color: '#b42318' }}>{getApiErrorMessage(query.error, 'Could not load AI status.')}</p>}
      {data && <>
        <section style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 16, marginTop: 24 }}>
          {(['openai', 'gemini', 'groq'] as const).map((provider) => {
            const status = data[provider] as ProviderStatus;
            const cooling = status.unavailableUntil && new Date(status.unavailableUntil).getTime() > Date.now();
            return <article key={provider} style={{ padding: 20, border: '1px solid #d9e5ed', borderRadius: 16, background: '#fff' }}>
              <p style={{ margin: 0, color: '#6b8296', fontSize: 12, fontWeight: 800, letterSpacing: 1.5, textTransform: 'uppercase' }}>{provider === 'openai' ? 'Primary provider' : provider === 'gemini' ? 'First fallback' : 'Second fallback'}</p>
              <h2 style={{ margin: '8px 0 14px', textTransform: 'capitalize' }}>{provider}</h2>
              <p style={{ color: status.configured ? '#087443' : '#b42318', fontWeight: 700 }}>{status.configured ? 'Configured' : 'Not configured'}</p>
              {cooling && <p style={{ color: '#9a6700' }}>Temporarily unavailable until {new Date(status.unavailableUntil!).toLocaleString()}.</p>}
              {status.lastError && <p style={{ color: '#b42318', fontSize: 13 }}>Last error: {status.lastError}</p>}
            </article>;
          })}
        </section>
        <section style={{ marginTop: 16, padding: 20, border: '1px solid #d9e5ed', borderRadius: 16, background: '#fff' }}>
          <h2 style={{ marginTop: 0 }}>Usage today</h2>
          <p>OpenAI: <strong>{data.callsToday?.openai || 0}</strong> calls</p>
          <p>Gemini: <strong>{data.callsToday?.gemini || 0}</strong> calls</p>
          <p>Groq: <strong>{data.callsToday?.groq || 0}</strong> calls</p>
          <p>Last provider used: <strong>{data.lastProviderUsed || 'None yet'}</strong></p>
          {data.latestCall && <p style={{ color: '#63798a', fontSize: 13 }}>Last call: {data.latestCall.feature} at {new Date(data.latestCall.createdAt).toLocaleString()}.</p>}
        </section>
      </>}
    </main>
  );
}
