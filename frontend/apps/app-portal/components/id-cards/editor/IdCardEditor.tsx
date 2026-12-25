'use client';
import { useEffect } from 'react';
import { useRouter } from 'next/navigation';
import { idCardApi } from '@/lib/api';
import type { IdCardTemplate } from '@/lib/id-cards/types';
import { useIdCardEditorStore } from '@/store/idCardEditorStore';
import { CanvasStage } from './CanvasStage';
import { PropertiesPanel } from './PropertiesPanel';
import { Toolbar } from './Toolbar';
import './editor.css';
export function IdCardEditor({ template }: { template: IdCardTemplate }) { const router = useRouter(); const { design, side, selectedId, setDesign, setSide, select, update, add, remove, undo, redo } = useIdCardEditorStore(); useEffect(() => setDesign(template.designJson), [template.designJson, setDesign]); const selected = design[side].elements.find((element) => element.id === selectedId) || null; const save = async () => { await idCardApi.updateTemplate(template.id, { designJson: design }); router.push('/admin/id-cards'); }; return <div className="id-editor"><Toolbar side={side} setSide={setSide} add={add} undo={undo} redo={redo} save={save} /><div className="id-editor-body"><main><div className="editor-heading"><div><p className="eyebrow">Template workspace</p><h1>{template.name}</h1></div><span className="editor-status">Draft autosaved locally</span></div><CanvasStage design={design} side={side} zoom={1} selectedId={selectedId} onSelect={select} /></main><PropertiesPanel element={selected} update={(patch) => selected && update(selected.id, patch)} remove={() => selected && remove(selected.id)} /></div></div>; }
