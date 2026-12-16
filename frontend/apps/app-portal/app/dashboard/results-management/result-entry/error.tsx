'use client';

export default function ResultEntryError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  console.error('Result Entry route error:', error);
  return (
    <div style={{ minHeight: '60vh', display: 'grid', placeItems: 'center', padding: 24 }}>
      <section style={{ maxWidth: 560, padding: 28, border: '1px solid #fecaca', borderRadius: 16, background: '#fff7f7', color: '#7f1d1d' }}>
        <h2 style={{ margin: '0 0 8px', fontSize: 20 }}>Result Entry could not be opened</h2>
        <p style={{ margin: '0 0 18px', color: '#991b1b', lineHeight: 1.5 }}>The result-entry workspace encountered an error while loading. Your saved results are not affected. Try again, or return to Result Management.</p>
        {error?.message && <p style={{ margin: '0 0 18px', color: '#7f1d1d', fontSize: 12, fontFamily: 'monospace', overflowWrap: 'anywhere' }}>{error.message}</p>}
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button onClick={reset} style={{ padding: '10px 16px', border: 0, borderRadius: 8, color: '#fff', background: '#b91c1c', fontWeight: 700, cursor: 'pointer' }}>Try again</button>
          <a href="/dashboard/results-management" style={{ padding: '10px 16px', borderRadius: 8, color: '#7f1d1d', background: '#fee2e2', fontWeight: 700, textDecoration: 'none' }}>Result Management</a>
        </div>
      </section>
    </div>
  );
}
