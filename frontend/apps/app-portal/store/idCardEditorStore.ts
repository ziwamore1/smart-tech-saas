import { create } from 'zustand';
import type { IdCardDesign, IdCardSettings, IdElement } from '@/lib/id-cards/types';

type Side = 'front' | 'back';

type State = {
  design: IdCardDesign;
  side: Side;
  selectedId: string | null;
  past: IdCardDesign[];
  future: IdCardDesign[];
  setDesign: (design: IdCardDesign) => void;
  setSide: (side: Side) => void;
  setCardBackground: (background: string) => void;
  setCardSettings: (settings: Partial<IdCardSettings>) => void;
  select: (id: string | null) => void;
  update: (id: string, patch: Partial<IdElement>) => void;
  add: (element: IdElement) => void;
  remove: (id: string) => void;
  undo: () => void;
  redo: () => void;
};

export const useIdCardEditorStore = create<State>((set) => ({
  design: { version: 1, card: { widthMm: 85.6, heightMm: 53.98, orientation: 'landscape', background: '#fff' }, front: { elements: [] }, back: { elements: [] } },
  side: 'front',
  selectedId: null,
  past: [],
  future: [],
  setDesign: (design) => set({ design, past: [], future: [] }),
  setSide: (side) => set({ side, selectedId: null }),
  setCardBackground: (background) =>
    set((state) => {
      if (state.design.card.background === background) return state;
      return {
        design: { ...state.design, card: { ...state.design.card, background } },
        past: [...state.past, state.design],
        future: [],
      };
    }),
  setCardSettings: (settings) =>
    set((state) => ({
      design: { ...state.design, card: { ...state.design.card, settings: { ...state.design.card.settings, ...settings } } },
      past: [...state.past, state.design],
      future: [],
    })),
  select: (selectedId) => set({ selectedId }),
  update: (id, patch) =>
    set((state) => {
      const next = structuredClone(state.design);
      next[state.side].elements = next[state.side].elements.map((el) => (el.id === id ? ({ ...el, ...patch } as IdElement) : el));
      return { design: next, past: [...state.past, state.design], future: [] };
    }),
  add: (element) =>
    set((state) => {
      const next = structuredClone(state.design);
      next[state.side].elements.push(element);
      return { design: next, selectedId: element.id, past: [...state.past, state.design], future: [] };
    }),
  remove: (id) =>
    set((state) => {
      const next = structuredClone(state.design);
      next[state.side].elements = next[state.side].elements.filter((el) => el.id !== id);
      return { design: next, selectedId: null, past: [...state.past, state.design], future: [] };
    }),
  undo: () =>
    set((state) => {
      const previous = state.past.at(-1);
      return previous ? { design: previous, past: state.past.slice(0, -1), future: [state.design, ...state.future] } : state;
    }),
  redo: () =>
    set((state) => {
      const next = state.future[0];
      return next ? { design: next, past: [...state.past, state.design], future: state.future.slice(1) } : state;
    }),
}));
