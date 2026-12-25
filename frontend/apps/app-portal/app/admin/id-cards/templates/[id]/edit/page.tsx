'use client';
import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import { idCardApi } from '@/lib/api';
import { IdCardEditor } from '@/components/id-cards/editor/IdCardEditor';
import type { IdCardTemplate } from '@/lib/id-cards/types';
export default function EditIdCardTemplatePage() { const params = useParams<{ id: string }>(); const [template, setTemplate] = useState<IdCardTemplate | null>(null); const [error, setError] = useState(''); useEffect(() => { idCardApi.getTemplate(params.id).then((response) => setTemplate(response.data?.data || response.data)).catch(() => setError('Template could not be loaded.')); }, [params.id]); if (error) return <main style={{ padding: 40 }}>{error}</main>; if (!template) return <main style={{ padding: 40 }}>Loading editor...</main>; return <IdCardEditor template={template} />; }
