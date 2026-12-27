'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { getApiErrorMessage, idCardApi, schoolApi } from '@/lib/api';
import type { IdCardTemplate } from '@/lib/id-cards/types';
import { buildBrandedCardData, type StudentCardData } from '@/lib/id-cards/bindings';
import { useIdCardEditorStore } from '@/store/idCardEditorStore';
import { CanvasStage } from './CanvasStage';
import { PropertiesPanel } from './PropertiesPanel';
import { Toolbar } from './Toolbar';
import './editor.css';

export function IdCardEditor({ template }: { template: IdCardTemplate }) {
  const router = useRouter();
  const { design, side, selectedId, setDesign, setSide, setCardBackground, setCardSettings, select, update, add, remove, undo, redo } = useIdCardEditorStore();
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [cardData, setCardData] = useState<StudentCardData | undefined>(undefined);

  useEffect(() => {
    setDesign(template.designJson);
  }, [template.designJson, setDesign]);

  useEffect(() => {
    let active = true;
    schoolApi
      .getBranding()
      .then((response) => {
        if (!active) return;
        const branding = response.data?.data ?? response.data;
        setCardData(buildBrandedCardData(branding));
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  const selected = design[side].elements.find((element) => element.id === selectedId) || null;

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setSaveError('');
    try {
      await idCardApi.updateTemplate(template.id, { designJson: design });
      router.push('/admin/id-cards');
    } catch (error) {
      setSaveError(getApiErrorMessage(error, 'Could not save this template. Please try again.'));
      setSaving(false);
    }
  };

  return (
    <div className="id-editor">
      <Toolbar side={side} setSide={setSide} add={add} undo={undo} redo={redo} save={save} saving={saving} />
      <div className="id-editor-body">
        <main>
          <div className="editor-heading">
            <div>
              <p className="eyebrow">Template workspace</p>
              <h1>{template.name}</h1>
            </div>
            <div className="editor-heading-meta">
              <span className="editor-status">{side === 'front' ? 'Editing front side' : 'Editing back side'}</span>
              {saveError && (
                <span className="editor-error" role="alert">
                  {saveError}
                </span>
              )}
            </div>
          </div>
          <CanvasStage
            design={design}
            side={side}
            zoom={1}
            selectedId={selectedId}
            onSelect={select}
            onMove={(id, x, y) => update(id, { x, y })}
            data={cardData}
          />
        </main>
        <PropertiesPanel
          element={selected}
          cardBackground={design.card.background}
          settings={design.card.settings}
          update={(patch) => selected && update(selected.id, patch)}
          updateSettings={setCardSettings}
          remove={() => selected && remove(selected.id)}
          setCardBackground={setCardBackground}
        />
      </div>
    </div>
  );
}
