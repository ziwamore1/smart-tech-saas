'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, CircleAlert, Copy, LayoutTemplate, LoaderCircle, Palette, Plus, Printer, RefreshCw, Trash2, Upload } from 'lucide-react';
import { getApiErrorMessage, idCardApi, schoolApi } from '@/lib/api';
import type { IdCardTemplate } from '@/lib/id-cards/types';
import { buildBrandedCardData, type StudentCardData } from '@/lib/id-cards/bindings';
import { CARD_THEMES, recolorDesign, type CardTheme } from '@/lib/id-cards/themes';
import { TemplateThumbnail } from './TemplateThumbnail';

function cleanName(name: string): string {
  return name.replace(/^\d+\s*[-–—]?\s*/, '') || name;
}

export function TemplateHub() {
  const router = useRouter();
  const [templates, setTemplates] = useState<IdCardTemplate[]>([]);
  const [original, setOriginal] = useState<Record<string, IdCardTemplate['designJson']>>({});
  const [appliedTheme, setAppliedTheme] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [restoring, setRestoring] = useState(false);
  const [cardData, setCardData] = useState<StudentCardData | undefined>(undefined);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [response, brandingResponse] = await Promise.all([
        idCardApi.listTemplates(),
        schoolApi.getBranding().catch(() => null),
      ]);
      const payload = response.data?.data ?? response.data;
      const list: IdCardTemplate[] = Array.isArray(payload) ? payload : [];
      setTemplates(list);
      setOriginal(Object.fromEntries(list.map((template) => [template.id, structuredClone(template.designJson)])));
      setAppliedTheme({});
      if (brandingResponse) {
        const branding = brandingResponse.data?.data ?? brandingResponse.data;
        setCardData(buildBrandedCardData(branding));
      }
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load templates. Check your connection and permissions.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const duplicate = async (id: string) => {
    setError('');
    try {
      await idCardApi.duplicateTemplate(id);
      await load();
      setNotice('Template duplicated. You can now customize the copy.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not duplicate this template.'));
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm('Delete this template? This cannot be undone.')) return;
    setError('');
    try {
      await idCardApi.deleteTemplate(id);
      await load();
      setNotice('Template deleted.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not delete this template.'));
    }
  };

  const applyTheme = async (template: IdCardTemplate, theme: CardTheme) => {
    if (busyId) return;
    setBusyId(template.id);
    setError('');
    try {
      const base = original[template.id] ?? template.designJson;
      const nextDesign = recolorDesign(base, theme);
      await idCardApi.updateTemplate(template.id, { designJson: nextDesign });
      setTemplates((current) => current.map((item) => (item.id === template.id ? { ...item, designJson: nextDesign } : item)));
      setAppliedTheme((current) => ({ ...current, [template.id]: theme.id }));
      setNotice(`Applied ${theme.name} colors to ${cleanName(template.name)}.`);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not recolor this template. Please try again.'));
    } finally {
      setBusyId(null);
    }
  };

  const restoreGallery = async () => {
    setRestoring(true);
    setError('');
    try {
      const response = await idCardApi.restoreStarterGallery();
      const payload = response.data?.data ?? response.data;
      const created = typeof payload?.created === 'number' ? payload.created : 0;
      await load();
      setNotice(created > 0 ? `Added ${created} starter template${created === 1 ? '' : 's'} to your library.` : 'All starter templates are already in your library.');
    } catch (err) {
      setError(getApiErrorMessage(err, 'Could not add starter templates.'));
    } finally {
      setRestoring(false);
    }
  };

  return (
    <section className="hub">
      <div className="hub-hero">
        <div>
          <button className="hub-back" type="button" onClick={() => router.replace('/dashboard')} aria-label="Back to dashboard">
            <ArrowLeft size={15} /> Dashboard
          </button>
          <p className="eyebrow">Student identity operations</p>
          <h1>Student ID Card Hub</h1>
          <p>Design once, issue consistently, and verify every card in the field.</p>
        </div>
        <div className="hub-actions">
          <button className="hub-secondary" type="button" onClick={() => router.push('/admin/id-cards/generate')}>
            <Printer size={16} /> Generate cards
          </button>
          <button className="hub-secondary" type="button" onClick={() => router.push('/admin/id-cards/bulk-photos')}>
            <Upload size={16} /> Bulk photos
          </button>
          <button className="hub-primary" type="button" onClick={() => router.push('/admin/id-cards/templates/new')}>
            <Plus size={16} /> New template
          </button>
        </div>
      </div>

      <div className="hub-stats">
        <div>
          <span>{templates.length}</span>
          <small>Templates</small>
        </div>
        <div>
          <span>{templates.filter((template) => template.status === 'ACTIVE').length}</span>
          <small>Active designs</small>
        </div>
        <div>
          <span>{templates.reduce((sum, template) => sum + (template.isDefault ? 1 : 0), 0)}</span>
          <small>Default layouts</small>
        </div>
      </div>

      {error && (
        <div className="hub-error" role="alert">
          <CircleAlert size={17} />
          <span>{error}</span>
          <button type="button" onClick={() => void load()}>
            Retry
          </button>
        </div>
      )}
      {notice && (
        <div className="hub-notice" role="status">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="hub-empty">
          <LoaderCircle size={28} className="hub-spin" />
          <p>Loading your design library...</p>
        </div>
      ) : templates.length === 0 ? (
        <div className="hub-empty">
          <LayoutTemplate size={34} />
          <h3>Your design library is ready to fill</h3>
          <p>Add the starter gallery of 14 campus-ready designs, or start a blank template from scratch.</p>
          <div className="hub-empty-actions">
            <button className="hub-primary" type="button" disabled={restoring} onClick={() => void restoreGallery()}>
              {restoring ? <LoaderCircle size={16} className="hub-spin" /> : <RefreshCw size={16} />} Add starter gallery
            </button>
            <button className="hub-secondary" type="button" onClick={() => router.push('/admin/id-cards/templates/new')}>
              <Plus size={16} /> Create blank template
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="hub-toolbar">
            <div>
              <h2>Template library</h2>
              <p>Click a color swatch on any card to recolor the whole design, or open the editor to fine-tune every element.</p>
            </div>
            <button className="hub-secondary" type="button" disabled={restoring} onClick={() => void restoreGallery()}>
              {restoring ? <LoaderCircle size={16} className="hub-spin" /> : <RefreshCw size={16} />} Restore starter gallery
            </button>
          </div>

          <div className="template-grid">
            {templates.map((template) => {
              const busy = busyId === template.id;
              const activeTheme = appliedTheme[template.id];
              return (
                <article className="template-card" key={template.id} aria-busy={busy}>
                  <div className="template-preview-wrap">
                    <TemplateThumbnail design={template.designJson} data={cardData} />
                    {busy && (
                      <div className="template-busy">
                        <LoaderCircle size={18} className="hub-spin" /> Recoloring...
                      </div>
                    )}
                  </div>
                  <div className="template-card-body">
                    <div className="template-title-row">
                      <h3>{cleanName(template.name)}</h3>
                      <div className="template-pills">
                        <span className={`pill ${template.status === 'ACTIVE' ? 'pill-active' : ''}`}>{template.status}</span>
                        {template.isDefault && <span className="pill pill-default">Default</span>}
                      </div>
                    </div>
                    <p className="template-description">{template.description || 'Editable front and back ID card design'}</p>
                    <div className="template-meta">
                      <span>{template.orientation === 'LANDSCAPE' ? 'Landscape' : 'Portrait'}</span>
                      <span>
                        {template.widthMm} × {template.heightMm} mm
                      </span>
                      <span>Front + Back</span>
                    </div>

                    <div className="recolor-row">
                      <span className="recolor-label">
                        <Palette size={13} /> Quick recolor
                      </span>
                      <div className="swatches" role="group" aria-label={`Recolor ${cleanName(template.name)}`}>
                        {CARD_THEMES.map((theme) => (
                          <button
                            key={theme.id}
                            type="button"
                            className={`swatch ${activeTheme === theme.id ? 'swatch-active' : ''}`}
                            style={{ background: `linear-gradient(135deg, ${theme.primary} 0 55%, ${theme.accent} 55% 100%)` }}
                            title={theme.name}
                            aria-label={`Recolor to ${theme.name}`}
                            disabled={busy}
                            onClick={() => void applyTheme(template, theme)}
                          />
                        ))}
                      </div>
                    </div>

                    <div className="template-card-actions">
                      <button className="edit-button" type="button" onClick={() => router.push(`/admin/id-cards/templates/${template.id}/edit`)}>
                        Edit design
                      </button>
                      <button title="Duplicate template" type="button" onClick={() => void duplicate(template.id)}>
                        <Copy size={15} />
                      </button>
                      <button title="Delete template" type="button" onClick={() => void remove(template.id)}>
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <style>{hubStyles}</style>
    </section>
  );
}

const hubStyles = `
.hub{--hub-ink:#10243e;--hub-navy:#11365f;--hub-blue:#4d6580;--hub-slate:#5f7388;--hub-green:#177245;--hub-amber:#8a5b0e;max-width:1240px;margin:0 auto;padding:34px 24px;color:#10243e}
.hub-hero{background:linear-gradient(120deg,#102f54,#1c5078);border-radius:22px;padding:32px;color:#fff;display:flex;justify-content:space-between;gap:20px;align-items:end}
.hub-back{border:1px solid rgba(255,255,255,.4);background:transparent;color:#fff;border-radius:8px;padding:7px 10px;display:inline-flex;align-items:center;gap:6px;cursor:pointer;font:inherit;font-size:12px;font-weight:750;margin-bottom:10px}
.hub-hero h1{font-size:34px;margin:6px 0}
.hub-hero p:not(.eyebrow){margin:0;color:#c7dae9}
.eyebrow{font-size:11px;text-transform:uppercase;letter-spacing:.14em;font-weight:800;color:#6f849c}
.hub-hero .eyebrow{color:#98d9d1}
.hub-actions{display:flex;gap:10px;flex-wrap:wrap}
.hub-primary,.hub-secondary{border:0;border-radius:9px;padding:11px 15px;display:inline-flex;align-items:center;gap:7px;cursor:pointer;font-weight:750;font:inherit;font-size:14px}
.hub-primary{background:#e8b95f;color:#182b43}
.hub-secondary{background:#fff;color:#173a60;border:1px solid #dbe4ee}
.hub-primary:disabled,.hub-secondary:disabled{opacity:.6;cursor:wait}
.hub-stats{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin:20px 0}
.hub-stats div{background:#fff;border:1px solid #e5eaf1;border-radius:14px;padding:18px}
.hub-stats span{display:block;font-size:25px;font-weight:800}
.hub-stats small{color:#738198}
.hub-error{display:flex;align-items:center;gap:10px;padding:12px 14px;background:#fff4f3;color:#a42c23;border-radius:10px;margin-bottom:15px;font-size:14px}
.hub-error button{margin-left:auto;border:1px solid #eab8b3;background:#fff;color:#a42c23;border-radius:7px;padding:6px 11px;font-weight:700;cursor:pointer}
.hub-notice{padding:11px 14px;background:#eaf7f1;color:#146c45;border-radius:10px;margin-bottom:15px;font-size:14px;font-weight:600}
.hub-toolbar{display:flex;justify-content:space-between;align-items:center;gap:16px;margin:26px 0 16px;flex-wrap:wrap}
.hub-toolbar h2{margin:0 0 4px;font-size:21px}
.hub-toolbar p{margin:0;color:#6d7f93;font-size:13.5px}
.template-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:20px}
.template-card{background:#fff;border:1px solid #e5eaf1;border-radius:18px;overflow:hidden;box-shadow:0 8px 24px #183b5b0b;display:flex;flex-direction:column}
.template-card[aria-busy="true"]{opacity:.9}
.template-preview-wrap{position:relative;padding:20px 20px 12px;background:radial-gradient(circle at 20% 0,rgba(18,74,120,.1),transparent 55%),linear-gradient(160deg,#eef3f8,#e5edf5)}
.template-busy{position:absolute;inset:0;background:rgba(255,255,255,.78);display:flex;align-items:center;justify-content:center;gap:8px;font-size:13px;font-weight:700;color:#274460;z-index:10}
.template-card-body{padding:8px 18px 18px;display:flex;flex-direction:column;flex:1}
.template-title-row{display:flex;justify-content:space-between;gap:8px;align-items:flex-start}
.template-title-row h3{margin:0;font-size:16px;line-height:1.3}
.template-pills{display:flex;gap:5px;flex-wrap:wrap;justify-content:flex-end}
.pill{font-size:9.5px;font-weight:800;letter-spacing:.06em;padding:3px 7px;border-radius:999px;background:color-mix(in srgb,var(--hub-slate) 10%,transparent);border:1px solid color-mix(in srgb,var(--hub-slate) 30%,transparent);color:#5f7388;text-transform:uppercase;white-space:nowrap}
.pill-active{background:color-mix(in srgb,var(--hub-green) 10%,transparent);border-color:color-mix(in srgb,var(--hub-green) 30%,transparent);color:#177245}
.pill-default{background:color-mix(in srgb,var(--hub-amber) 10%,transparent);border-color:color-mix(in srgb,var(--hub-amber) 30%,transparent);color:#8a5b0e}
.template-description{color:#6d7f93;font-size:13px;margin:7px 0 10px;line-height:1.45;flex:1}
.template-meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:12px}
.template-meta span{font-size:11px;font-weight:700;color:#4d6580;background:color-mix(in srgb,var(--hub-blue) 10%,transparent);border:1px solid color-mix(in srgb,var(--hub-blue) 30%,transparent);padding:3px 8px;border-radius:6px}
.recolor-row{border-top:1px solid #edf1f6;padding-top:11px}
.recolor-label{display:inline-flex;align-items:center;gap:5px;font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:#5f7388;margin-bottom:8px}
.swatches{display:flex;flex-wrap:wrap;gap:7px}
.swatch{width:24px;height:24px;border-radius:50%;border:2px solid #fff;padding:0;cursor:pointer;box-shadow:0 0 0 1px #cfdbe7;transition:transform .12s ease,box-shadow .12s ease}
.swatch:hover:not(:disabled){transform:scale(1.14);box-shadow:0 0 0 2px #7ea2c4}
.swatch-active{box-shadow:0 0 0 2px #11365f}
.swatch:disabled{opacity:.55;cursor:wait}
.template-card-actions{display:flex;gap:7px;margin-top:14px}
.template-card-actions button{border:1px solid #dbe3ef;background:#fff;border-radius:8px;padding:8px 10px;cursor:pointer;color:#35506d;display:inline-flex;align-items:center;justify-content:center;font:inherit;font-size:13px}
.template-card-actions .edit-button{flex:1;font-weight:750;background:#11365f;color:#fff;border-color:#11365f}
.template-card-actions button:hover{border-color:#95a8c1}
.template-card:hover{background:color-mix(in srgb,var(--hub-ink) 5%,#fff);border-color:color-mix(in srgb,var(--hub-navy) 30%,transparent)}
.hub-empty{text-align:center;padding:70px 20px;border:1px dashed #b9c8d8;border-radius:16px;background:#fff;display:flex;flex-direction:column;align-items:center;gap:8px}
.hub-empty>svg{box-sizing:content-box;padding:12px;border-radius:50%;background:color-mix(in srgb,var(--hub-navy) 10%,transparent);color:#11365f}
.hub-empty h3{margin:8px 0 0}
.hub-empty p{color:#738198;margin:0;max-width:460px}
.hub-empty-actions{display:flex;gap:10px;margin-top:14px;flex-wrap:wrap;justify-content:center}
.hub-spin{animation:hub-spin 1s linear infinite}
@keyframes hub-spin{to{transform:rotate(360deg)}}
@media(max-width:700px){.hub{padding:18px 12px}.hub-hero{align-items:flex-start;flex-direction:column;padding:24px}.hub-hero h1{font-size:28px}.hub-stats{grid-template-columns:1fr}.template-grid{grid-template-columns:1fr}.hub-toolbar{align-items:flex-start;flex-direction:column}}
`;
