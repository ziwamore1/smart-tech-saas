'use client';

import { Plus, Redo2, Save, Undo2 } from 'lucide-react';
import type { IdElement } from '@/lib/id-cards/types';

export function Toolbar({
  side,
  setSide,
  add,
  undo,
  redo,
  save,
  saving,
}: {
  side: 'front' | 'back';
  setSide: (side: 'front' | 'back') => void;
  add: (element: IdElement) => void;
  undo: () => void;
  redo: () => void;
  save: () => void;
  saving?: boolean;
}) {
  const base = { id: crypto.randomUUID(), x: 8, y: 8, width: 35, height: 8, rotation: 0, zIndex: Date.now(), locked: false, visible: true };

  return (
    <div className="id-toolbar">
      <button className={`id-tab ${side === 'front' ? 'active' : ''}`} type="button" onClick={() => setSide('front')}>
        Front
      </button>
      <button className={`id-tab ${side === 'back' ? 'active' : ''}`} type="button" onClick={() => setSide('back')}>
        Back
      </button>
      <span className="id-toolbar-spacer" />
      <button className="id-tool" type="button" onClick={() => add({ ...base, type: 'text', text: 'New text', fontFamily: 'Arial', fontSize: 4, fontWeight: 600, color: '#10243e', align: 'left' })}>
        <Plus size={15} /> Text
      </button>
      <button className="id-tool" type="button" onClick={() => add({ ...base, width: 24, height: 30, type: 'image', src: '', binding: 'student.photo', shape: 'rounded', borderWidth: 0.5, borderColor: '#dbe3ef' })}>
        <Plus size={15} /> Photo
      </button>
      <button className="id-tool" type="button" onClick={() => add({ ...base, width: 14, height: 14, type: 'image', src: '', binding: 'school.logo', shape: 'circle', borderWidth: 0.5, borderColor: '#dbe3ef' })}>
        <Plus size={15} /> Logo
      </button>
      <button className="id-tool" type="button" onClick={() => add({ ...base, width: 14, height: 14, type: 'qr', binding: 'student.verificationUrl', foreground: '#10243e', background: '#ffffff' })}>
        <Plus size={15} /> QR
      </button>
      <button className="id-tool" type="button" onClick={() => add({ ...base, width: 38, height: 10, type: 'barcode', binding: 'student.idNumber', format: 'code128', showText: true })}>
        <Plus size={15} /> Barcode
      </button>
      <button
        className="id-tool"
        type="button"
        onClick={() => add({ ...base, width: 20, height: 6, type: 'shape', shape: 'rounded', fill: '#e8b95f', stroke: '#e8b95f', strokeWidth: 0, cornerRadius: 1.5 })}
      >
        <Plus size={15} /> Shape
      </button>
      <button className="id-tool" type="button" onClick={undo} title="Undo">
        <Undo2 size={15} />
      </button>
      <button className="id-tool" type="button" onClick={redo} title="Redo">
        <Redo2 size={15} />
      </button>
      <button className="id-save" type="button" onClick={save} disabled={saving}>
        <Save size={15} /> {saving ? 'Saving...' : 'Save version'}
      </button>
    </div>
  );
}
