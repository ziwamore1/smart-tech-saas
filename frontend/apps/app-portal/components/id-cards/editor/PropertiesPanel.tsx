'use client';

import type { IdCardSettings, IdElement, ImageBinding, TextBinding } from '@/lib/id-cards/types';
import { IMAGE_BINDINGS, TEXT_BINDINGS } from '@/lib/id-cards/bindings';

const FONTS = ['Arial', 'Georgia', 'Times New Roman', 'Verdana', 'Trebuchet MS', 'Courier New', 'Impact'];

const FEATURE_TOGGLES: { key: keyof IdCardSettings; label: string }[] = [
  { key: 'showSchoolHeader', label: 'School name, logo & contact details' },
  { key: 'showStudentPhoto', label: 'Student photo' },
  { key: 'showExamNumber', label: 'Examination / candidate number' },
  { key: 'showValidity', label: 'Card validity period' },
  { key: 'showQrCode', label: 'Verification QR code' },
  { key: 'showBarcode', label: 'ID barcode' },
  { key: 'showGuardianDetails', label: 'Guardian / emergency contact' },
];

function normalizeHex(value: string): string {
  const match = value.trim().match(/^#?([0-9a-f]{3}|[0-9a-f]{6})$/i);
  if (!match) return '#000000';
  const hex = match[1];
  if (hex.length === 3) return `#${hex.split('').map((char) => char + char).join('')}`.toLowerCase();
  return `#${hex}`.toLowerCase();
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <label className="property-wide color-field">
      <span>{label}</span>
      <div className="color-input-row">
        <input type="color" value={normalizeHex(value)} onChange={(event) => onChange(event.target.value)} aria-label={`${label} picker`} />
        <input type="text" value={value} spellCheck={false} onChange={(event) => onChange(event.target.value)} aria-label={`${label} hex value`} />
      </div>
    </label>
  );
}

function NumberField({ label, value, onChange, min, step }: { label: string; value: number; onChange: (value: number) => void; min?: number; step?: number }) {
  return (
    <label>
      {label}
      <input
        type="number"
        min={min}
        step={step ?? 'any'}
        value={Number.isFinite(value) ? value : 0}
        onChange={(event) => {
          const next = Number(event.target.value);
          if (Number.isFinite(next)) onChange(next);
        }}
      />
    </label>
  );
}

export function PropertiesPanel({
  element,
  cardBackground,
  settings,
  update,
  updateSettings,
  remove,
  setCardBackground,
}: {
  element: IdElement | null;
  cardBackground: string;
  settings?: IdCardSettings;
  update: (patch: Partial<IdElement>) => void;
  updateSettings: (patch: Partial<IdCardSettings>) => void;
  remove: () => void;
  setCardBackground: (color: string) => void;
}) {
  return (
    <aside className="id-properties">
      <div className="property-header">
        <div>
          <p className="eyebrow">Inspector</p>
          <h3>{element ? element.type[0].toUpperCase() + element.type.slice(1) : 'Card canvas'}</h3>
        </div>
        {element && (
          <button className="danger-button" type="button" onClick={remove}>
            Delete
          </button>
        )}
      </div>

      {!element && <p className="muted">Select an element on the card to edit its content, colors, and layout. You can change the card background below at any time.</p>}

      {element && (
        <>
          <p className="property-section-title">Text &amp; data</p>

          {element.type === 'text' && (
            <>
              <label className="property-wide">
                Text content
                <input
                  value={element.binding ? element.text.replace(/\{\{[^}]+\}\}/g, '') : element.text}
                  onChange={(event) => update(element.binding ? { text: event.target.value, binding: undefined } : { text: event.target.value })}
                />
              </label>
              <label className="property-wide">
                Data binding
                <select value={element.binding ?? ''} onChange={(event) => update({ binding: (event.target.value || undefined) as TextBinding | undefined })}>
                  {TEXT_BINDINGS.map((binding) => (
                    <option key={binding.value} value={binding.value}>
                      {binding.label}
                    </option>
                  ))}
                </select>
              </label>
              {element.binding && <p className="property-hint">Live data is shown while a binding is selected. Typing here clears the binding and turns this element into custom static text.</p>}
              <label className="property-wide">
                Font family
                <select value={element.fontFamily} onChange={(event) => update({ fontFamily: event.target.value })}>
                  {[...new Set([element.fontFamily, ...FONTS])].map((font) => (
                    <option key={font} value={font}>
                      {font}
                    </option>
                  ))}
                </select>
              </label>
              <div className="property-grid">
                <NumberField label="Font size (mm)" value={element.fontSize} min={0.5} step={0.1} onChange={(fontSize) => update({ fontSize: Math.max(0.5, fontSize) })} />
                <label>
                  Weight
                  <select value={element.fontWeight} onChange={(event) => update({ fontWeight: Number(event.target.value) })}>
                    {[400, 500, 600, 700, 800, 900].map((weight) => (
                      <option key={weight} value={weight}>
                        {weight === 400 ? 'Regular' : weight === 700 ? 'Bold' : weight}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Align
                  <select value={element.align} onChange={(event) => update({ align: event.target.value as 'left' | 'center' | 'right' })}>
                    <option value="left">Left</option>
                    <option value="center">Center</option>
                    <option value="right">Right</option>
                  </select>
                </label>
              </div>
              <ColorField label="Text color" value={element.color} onChange={(color) => update({ color })} />
            </>
          )}

          {element.type === 'image' && (
            <>
              <label className="property-wide">
                Image source
                <select value={element.binding ?? ''} onChange={(event) => update({ binding: (event.target.value || undefined) as ImageBinding | undefined })}>
                  <option value="">Direct image URL</option>
                  {IMAGE_BINDINGS.map((binding) => (
                    <option key={binding.value} value={binding.value}>
                      {binding.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="property-wide">
                Image URL (optional)
                <input value={element.src} placeholder="https://..." onChange={(event) => update({ src: event.target.value })} />
              </label>
              <p className="property-hint">Leave the URL empty to use the live student photo or school logo. A placeholder is shown when no image is available.</p>
              <label className="property-wide">
                Shape
                <select value={element.shape} onChange={(event) => update({ shape: event.target.value as 'rect' | 'circle' | 'rounded' })}>
                  <option value="rect">Rectangle</option>
                  <option value="rounded">Rounded</option>
                  <option value="circle">Circle</option>
                </select>
              </label>
              <div className="property-grid">
                <NumberField label="Border width (mm)" value={element.borderWidth} min={0} step={0.1} onChange={(borderWidth) => update({ borderWidth: Math.max(0, borderWidth) })} />
              </div>
              <ColorField label="Border color" value={element.borderColor} onChange={(borderColor) => update({ borderColor })} />
            </>
          )}

          {element.type === 'shape' && (
            <>
              <label className="property-wide">
                Shape type
                <select value={element.shape} onChange={(event) => update({ shape: event.target.value as 'rect' | 'rounded' | 'circle' | 'line' })}>
                  <option value="rect">Rectangle</option>
                  <option value="rounded">Rounded rectangle</option>
                  <option value="circle">Circle / ellipse</option>
                  <option value="line">Line</option>
                </select>
              </label>
              {element.shape !== 'line' && <ColorField label="Fill color" value={element.fill} onChange={(fill) => update({ fill })} />}
              <ColorField label={element.shape === 'line' ? 'Line color' : 'Stroke color'} value={element.stroke} onChange={(stroke) => update({ stroke })} />
              <div className="property-grid">
                <NumberField label="Stroke width (mm)" value={element.strokeWidth} min={0} step={0.1} onChange={(strokeWidth) => update({ strokeWidth: Math.max(0, strokeWidth) })} />
                {element.shape === 'rounded' && (
                  <NumberField label="Corner radius (mm)" value={element.cornerRadius} min={0} step={0.1} onChange={(cornerRadius) => update({ cornerRadius: Math.max(0, cornerRadius) })} />
                )}
              </div>
            </>
          )}

          {element.type === 'qr' && (
            <>
              <p className="property-hint">QR codes encode the student&apos;s public verification URL. Both colors can be customized below.</p>
              <ColorField label="QR color" value={element.foreground} onChange={(foreground) => update({ foreground })} />
              <ColorField label="QR background" value={element.background} onChange={(background) => update({ background })} />
            </>
          )}

          {element.type === 'barcode' && (
            <>
              <p className="property-hint">The barcode encodes the student&apos;s admission / ID number.</p>
              <label className="property-wide checkbox">
                <input type="checkbox" checked={element.showText} onChange={(event) => update({ showText: event.target.checked })} /> Show ID number under barcode
              </label>
            </>
          )}

          <p className="property-section-title">Position &amp; size</p>
          <div className="property-grid">
            <NumberField label="X (mm)" value={element.x} onChange={(x) => update({ x })} />
            <NumberField label="Y (mm)" value={element.y} onChange={(y) => update({ y })} />
            <NumberField label="Width (mm)" value={element.width} min={0.1} step={0.1} onChange={(width) => update({ width: Math.max(0.1, width) })} />
            <NumberField label="Height (mm)" value={element.height} min={0.1} step={0.1} onChange={(height) => update({ height: Math.max(0.1, height) })} />
            <NumberField label="Rotation (°)" value={element.rotation} step={1} onChange={(rotation) => update({ rotation })} />
            <NumberField label="Layer order" value={element.zIndex} step={1} onChange={(zIndex) => update({ zIndex })} />
          </div>
          <label className="property-wide checkbox">
            <input type="checkbox" checked={element.visible} onChange={(event) => update({ visible: event.target.checked })} /> Visible
          </label>
          <label className="property-wide checkbox">
            <input type="checkbox" checked={element.locked} onChange={(event) => update({ locked: event.target.checked })} /> Locked (prevent dragging)
          </label>
        </>
      )}

      <p className="property-section-title">Card settings</p>
      <label className="property-wide">
        Ministry header
        <select
          value={settings?.ministryHeader ?? 'auto'}
          onChange={(event) => updateSettings({ ministryHeader: event.target.value as IdCardSettings['ministryHeader'] })}
        >
          <option value="auto">Follow school setting</option>
          <option value="show">Always show on this card</option>
          <option value="hide">Hide on this card</option>
        </select>
      </label>
      <p className="property-hint">Controls the Ministry of Education coat of arms, name and subtitle on this template. &quot;Always show&quot; overrides the school-wide setting for this card only.</p>
      <div className="property-settings-list">
        {FEATURE_TOGGLES.map((toggle) => (
          <label className="property-wide checkbox" key={toggle.key}>
            <input
              type="checkbox"
              checked={settings?.[toggle.key] !== false}
              onChange={(event) => updateSettings({ [toggle.key]: event.target.checked } as Partial<IdCardSettings>)}
            />
            {toggle.label}
          </label>
        ))}
      </div>

      <p className="property-section-title">Card background</p>
      <ColorField label="Background color" value={cardBackground} onChange={setCardBackground} />
      <p className="property-hint">Tip: drag elements directly on the canvas to reposition them.</p>
    </aside>
  );
}
