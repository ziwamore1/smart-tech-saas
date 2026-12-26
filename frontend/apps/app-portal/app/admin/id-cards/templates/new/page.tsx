'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { getApiErrorMessage, idCardApi } from '@/lib/api';
import { DEFAULT_DESIGN } from '@/lib/id-cards/types';

export default function NewIdCardTemplatePage() {
  const router = useRouter();
  const [name, setName] = useState('Professional Blue Landscape');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      const response = await idCardApi.createTemplate({
        name,
        description: 'Professional landscape student ID with verification-ready front and back.',
        orientation: 'LANDSCAPE',
        designJson: DEFAULT_DESIGN,
      });
      const created = response.data?.data ?? response.data;
      if (!created?.id) throw new Error('Template was created without an id.');
      router.push(`/admin/id-cards/templates/${created.id}/edit`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not create template.'));
      setSaving(false);
    }
  };

  return (
    <main style={{ maxWidth: 680, margin: '50px auto', padding: 24 }}>
      <p className="eyebrow">Template library</p>
      <h1>New ID card template</h1>
      <p style={{ color: '#718096' }}>Start with a blank CR80 landscape canvas, then add your school identity and student fields. You can also duplicate and recolor any design from the Student ID Card Hub.</p>
      <form onSubmit={submit} style={{ background: '#fff', border: '1px solid #e5eaf1', borderRadius: 14, padding: 24, display: 'grid', gap: 16 }}>
        <label>
          Template name
          <input value={name} onChange={(event) => setName(event.target.value)} required style={{ display: 'block', width: '100%', marginTop: 6, padding: 10, boxSizing: 'border-box' }} />
        </label>
        {error && <p style={{ color: '#a42c23', margin: 0 }}>{error}</p>}
        <button type="submit" disabled={saving} style={{ background: '#11365f', color: '#fff', border: 0, borderRadius: 8, padding: 12, fontWeight: 700, cursor: saving ? 'wait' : 'pointer', opacity: saving ? 0.7 : 1 }}>
          {saving ? 'Creating...' : 'Open visual editor'}
        </button>
      </form>
    </main>
  );
}
