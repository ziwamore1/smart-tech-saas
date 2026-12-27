'use client';

import type { ComponentType, ReactNode } from 'react';
import { Group, Layer, Rect, Stage } from 'react-konva';
import type { IdCardDesign } from '@/lib/id-cards/types';
import { SAMPLE_CARD_DATA, applyCardSettings, isElementActive, type StudentCardData } from '@/lib/id-cards/bindings';
import { ElementRenderer } from './ElementRenderer';

type StageLikeProps = {
  width: number;
  height: number;
  children?: ReactNode;
  onMouseDown?: (event: { target: { getStage?: () => unknown } }) => void;
};
type DragEvent = { target: { x: () => number; y: () => number; position: (position: { x: number; y: number }) => void } };
type HoverEvent = { target: { getStage: () => { container: () => { style: { cursor: string } } } | null } };
const StageWithChildren = Stage as unknown as ComponentType<StageLikeProps>;

export function CanvasStage({
  design,
  side,
  zoom,
  selectedId,
  onSelect,
  onMove,
  data,
}: {
  design: IdCardDesign;
  side: 'front' | 'back';
  zoom: number;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onMove: (id: string, x: number, y: number) => void;
  data?: StudentCardData;
}) {
  const scale = 5 * zoom;
  const width = design.card.widthMm * scale;
  const height = design.card.heightMm * scale;
  const effectiveData = applyCardSettings(design.card.settings, data ?? SAMPLE_CARD_DATA);
  const elements = [...design[side].elements].sort((a, b) => a.zIndex - b.zIndex);

  return (
    <div className="canvas-scroll" style={{ overflow: 'auto', padding: 30, background: '#e8edf4', borderRadius: 16 }}>
      <StageWithChildren
        width={width + 60}
        height={height + 60}
        onMouseDown={(event) => {
          if (event.target === event.target.getStage?.()) onSelect(null);
        }}
      >
        <Layer x={30} y={30}>
          <Rect width={width} height={height} fill={design.card.background} shadowBlur={20} shadowOpacity={0.15} cornerRadius={4} listening={false} />
          <Group clipX={0} clipY={0} clipWidth={width} clipHeight={height}>
            {elements.map((element) => {
              const selected = element.id === selectedId;
              const active = isElementActive(element, effectiveData);
              return (
                <Group
                  key={element.id}
                  draggable={!element.locked && element.visible && active}
                  onClick={() => onSelect(element.id)}
                  onTap={() => onSelect(element.id)}
                  onDragEnd={(event: DragEvent) => {
                    const node = event.target;
                    const nextX = Math.round((element.x + node.x() / scale) * 100) / 100;
                    const nextY = Math.round((element.y + node.y() / scale) * 100) / 100;
                    node.position({ x: 0, y: 0 });
                    onMove(element.id, nextX, nextY);
                  }}
                  onMouseEnter={(event: HoverEvent) => {
                    const stage = event.target.getStage();
                    if (stage) stage.container().style.cursor = element.locked || !element.visible || !active ? 'pointer' : 'move';
                  }}
                  onMouseLeave={(event: HoverEvent) => {
                    const stage = event.target.getStage();
                    if (stage) stage.container().style.cursor = 'default';
                  }}
                >
                  <ElementRenderer element={element} scale={scale} data={effectiveData} />
                  <Rect
                    x={element.x * scale}
                    y={element.type === 'shape' && element.shape === 'line' ? element.y * scale - Math.max(8, element.height * scale) / 2 : element.y * scale}
                    width={element.width * scale}
                    height={element.type === 'shape' && element.shape === 'line' ? Math.max(8, element.height * scale) : element.height * scale}
                    rotation={element.rotation}
                    fill="rgba(0,0,0,0.001)"
                    visible={element.visible && active}
                  />
                  {selected && element.visible && active && (
                    <Rect
                      x={element.x * scale - 2}
                      y={element.y * scale - 2}
                      width={element.width * scale + 4}
                      height={element.height * scale + 4}
                      rotation={element.rotation}
                      stroke="#2563eb"
                      strokeWidth={1.5}
                      dash={[5, 4]}
                      listening={false}
                    />
                  )}
                </Group>
              );
            })}
          </Group>
        </Layer>
      </StageWithChildren>
    </div>
  );
}
