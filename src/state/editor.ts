// Editor state for one scene (a project or a storyboard panel).
// A store instance is created per open document and shared through React context,
// so the same canvas, tools and panels work in the Studio and the Storyboard editor.
import { createContext, useContext } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import type { AnimProp, Easing, Scene } from '@/model/types';
import { findObject } from '@/model/ops';
import { keyHas } from '@/model/interpolate';

export type Tool = 'select' | 'hand' | 'pencil' | 'brush' | 'eraser' | 'rect' | 'ellipse' | 'triangle' | 'line';
export type DrawTool = 'pencil' | 'brush' | 'eraser';

export interface FrameRange {
  start: number;
  end: number;
}

export interface ViewState {
  zoom: number;
  panX: number;
  panY: number;
  /** Increment to ask the stage to fit the scene. */
  fitToken: number;
}

export interface EditorState<S extends Scene = Scene> {
  mode: 'project' | 'panel';
  scene: S;
  past: S[];
  future: S[];
  txBase: S | null;
  /** Bumped on every change, used by autosave. */
  revision: number;

  frame: number;
  playing: boolean;
  loop: boolean;
  range: FrameRange | null;

  selectedId: string | null;
  /** A selected key; with `prop`, one property group of it (from the timeline's property rows). */
  selectedKey: { objectId: string; keyId: string; prop?: AnimProp } | null;
  activeLayerId: string;

  tool: Tool;
  color: string;
  fill: string;
  sizes: Record<DrawTool, number>;
  autoKey: boolean;
  easing: Easing;
  onion: boolean;
  /** Paused frames are shown through the scene camera (editing is in scene space otherwise). */
  cameraView: boolean;
  view: ViewState;

  // history
  /** Apply a change with one undo step. Calls with the same mergeKey within ~1.2 s share one step (e.g. dragging a color picker). */
  apply: (fn: (s: S) => S, mergeKey?: string) => void;
  begin: () => void;
  preview: (fn: (base: S) => S) => void;
  end: () => void;
  cancel: () => void;
  undo: () => void;
  redo: () => void;
  replaceScene: (s: S, keepHistory?: boolean) => void;

  // ui
  setFrame: (f: number) => void;
  setPlaying: (p: boolean) => void;
  set: (patch: Partial<EditorState<S>>) => void;
  select: (id: string | null) => void;
}

const HISTORY_LIMIT = 200;

export interface EditorOptions {
  mode?: 'project' | 'panel';
  autoKey?: boolean;
  easing?: Easing;
}

export function createEditorStore<S extends Scene>(initial: S, opts: EditorOptions = {}): StoreApi<EditorState<S>> {
  const topLayer = initial.layers[initial.layers.length - 1];
  let lastMerge = { key: '', at: 0 };
  return createStore<EditorState<S>>()((set, get) => {
    const clampFrame = (f: number) => Math.max(0, Math.min(get().scene.durationFrames - 1, Math.round(f)));
    const push = (prev: S, next: S) => {
      const past = get().past.concat([prev]);
      if (past.length > HISTORY_LIMIT) past.shift();
      set({ scene: next, past, future: [], revision: get().revision + 1 });
    };
    /** Keep selection and active layer valid after the scene changes. */
    const sanitize = () => {
      const s = get();
      const patch: Partial<EditorState<S>> = {};
      if (s.selectedId && !findObject(s.scene, s.selectedId)) {
        patch.selectedId = null;
        patch.selectedKey = null;
      }
      if (s.selectedKey) {
        const f = findObject(s.scene, s.selectedKey.objectId);
        const { keyId, prop } = s.selectedKey;
        if (!f || !f.obj.keyframes.some((k) => k.id === keyId && (!prop || keyHas(k, prop)))) patch.selectedKey = null;
      }
      if (!s.scene.layers.some((l) => l.id === s.activeLayerId))
        patch.activeLayerId = s.scene.layers[s.scene.layers.length - 1]?.id ?? '';
      if (s.frame > s.scene.durationFrames - 1) patch.frame = Math.max(0, s.scene.durationFrames - 1);
      if (Object.keys(patch).length) set(patch);
    };

    return {
      mode: opts.mode ?? 'project',
      scene: initial,
      past: [],
      future: [],
      txBase: null,
      revision: 0,
      frame: 0,
      playing: false,
      loop: true,
      range: null,
      selectedId: null,
      selectedKey: null,
      activeLayerId: topLayer?.id ?? '',
      tool: 'select',
      color: '#1f1b2e',
      fill: '#ff5c9e',
      sizes: { pencil: 3, brush: 14, eraser: 28 },
      autoKey: opts.autoKey ?? true,
      easing: opts.easing ?? 'easeInOut',
      onion: false,
      cameraView: false,
      view: { zoom: 1, panX: 0, panY: 0, fitToken: 1 },

      apply: (fn, mergeKey) => {
        const s = get();
        if (s.txBase) return;
        const next = fn(s.scene);
        if (next === s.scene) return;
        const now = Date.now();
        if (mergeKey && mergeKey === lastMerge.key && now - lastMerge.at < 1200 && s.past.length) {
          set({ scene: next, future: [], revision: s.revision + 1 });
        } else push(s.scene, next);
        lastMerge = { key: mergeKey ?? '', at: now };
        sanitize();
      },
      begin: () => {
        if (!get().txBase) set({ txBase: get().scene });
      },
      preview: (fn) => {
        const base = get().txBase;
        if (!base) return;
        set({ scene: fn(base) });
      },
      end: () => {
        const { txBase, scene } = get();
        if (!txBase) return;
        set({ txBase: null });
        if (scene !== txBase) push(txBase, scene);
        sanitize();
      },
      cancel: () => {
        const { txBase } = get();
        if (txBase) set({ scene: txBase, txBase: null });
      },
      undo: () => {
        const { past, future, scene, txBase } = get();
        if (txBase || past.length === 0) return;
        const prev = past[past.length - 1];
        set({ scene: prev, past: past.slice(0, -1), future: [scene, ...future], revision: get().revision + 1 });
        sanitize();
      },
      redo: () => {
        const { past, future, scene, txBase } = get();
        if (txBase || future.length === 0) return;
        const next = future[0];
        set({ scene: next, past: [...past, scene], future: future.slice(1), revision: get().revision + 1 });
        sanitize();
      },
      replaceScene: (s, keepHistory = false) => {
        if (keepHistory) push(get().scene, s);
        else set({ scene: s, past: [], future: [], revision: get().revision + 1 });
        sanitize();
      },

      setFrame: (f) => set({ frame: clampFrame(f) }),
      setPlaying: (p) => set({ playing: p }),
      set: (patch) => set(patch),
      select: (id) => {
        const patch: Partial<EditorState<S>> = { selectedId: id, selectedKey: null };
        if (id) {
          const f = findObject(get().scene, id);
          if (f) patch.activeLayerId = f.layer.id;
        }
        set(patch);
      },
    };
  });
}

export const EditorContext = createContext<StoreApi<EditorState> | null>(null);

export function useEditorApi(): StoreApi<EditorState> {
  const api = useContext(EditorContext);
  if (!api) throw new Error('Editor store missing');
  return api;
}

export function useEditor<T>(selector: (s: EditorState) => T): T {
  return useStore(useEditorApi(), selector);
}
