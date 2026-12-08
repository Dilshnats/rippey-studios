import { useEffect } from 'react';
import type { StoreApi } from 'zustand';
import type { EditorState, Tool } from '@/state/editor';
import { addKeyframe, applyTransformEdit, findObject, removeKeyframe, reorderObject } from '@/model/ops';
import { keyframeAt, nextKeyframeFrame, prevKeyframeFrame, transformAt } from '@/model/interpolate';
import { deleteSelected, duplicateSelected, importImageFiles } from './actions';
import { playSceneAudio, preloadSceneAudio, stopSceneAudio } from '@/render/audio';
import { pickFiles } from '@/components/ui/kit';

const TOOL_KEYS: Record<string, Tool> = { v: 'select', h: 'hand', p: 'pencil', b: 'brush', e: 'eraser', r: 'rect', o: 'ellipse', t: 'triangle', l: 'line' };

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement;
  return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
}

export function useEditorShortcuts(api: StoreApi<EditorState> | null, enabled = true) {
  useEffect(() => {
    if (!api || !enabled) return;
    const down = (e: KeyboardEvent) => {
      if (isTyping(e) || document.querySelector('.backdrop')) return;
      const st = api.getState();
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const project = st.mode === 'project';
      if (mod && k === 'z') {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if (mod && k === 'y') {
        e.preventDefault();
        st.redo();
        return;
      }
      if (mod && k === 'd') {
        e.preventDefault();
        duplicateSelected(api);
        return;
      }
      if (mod && k === 'i') {
        e.preventDefault();
        pickFiles('image/*', true).then((f) => importImageFiles(api, f));
        return;
      }
      if (mod) return;
      if (k === 'delete' || k === 'backspace') {
        e.preventDefault();
        if (st.selectedKey) {
          const { objectId, keyId, prop } = st.selectedKey;
          st.apply((s) => removeKeyframe(s, objectId, keyId, prop));
        } else deleteSelected(api);
        return;
      }
      if (k === 'escape') {
        st.select(null);
        st.set({ range: null });
        return;
      }
      if (k === '0') {
        st.set({ view: { ...st.view, fitToken: st.view.fitToken + 1 } });
        return;
      }
      if ((k === '[' || k === ']') && st.selectedId) {
        const id = st.selectedId;
        st.apply((s) => reorderObject(s, id, k === ']' ? 'up' : 'down'));
        return;
      }
      // Alt + arrows nudge the selection.
      if (e.altKey && st.selectedId && k.startsWith('arrow')) {
        e.preventDefault();
        const f = findObject(st.scene, st.selectedId);
        if (!f || f.layer.locked) return;
        const t = transformAt(f.obj, st.frame);
        const d = e.shiftKey ? 10 : 1;
        const patch = k === 'arrowleft' ? { x: t.x - d } : k === 'arrowright' ? { x: t.x + d } : k === 'arrowup' ? { y: t.y - d } : { y: t.y + d };
        const id = st.selectedId;
        st.apply((s) => applyTransformEdit(s, id, patch, st.frame, st.autoKey, st.easing), `nudge:${id}`);
        return;
      }
      if (project) {
        if (e.code === 'Space') {
          e.preventDefault();
          st.setPlaying(!st.playing);
          return;
        }
        if (k === 'arrowleft' || k === ',' || k === '<') {
          e.preventDefault();
          if (e.shiftKey || k === '<') {
            const f = prevKeyframeFrame(st.scene, st.frame);
            if (f !== undefined) st.setFrame(f);
          } else st.setFrame(st.frame - 1);
          return;
        }
        if (k === 'arrowright' || k === '.' || k === '>') {
          e.preventDefault();
          if (e.shiftKey || k === '>') {
            const f = nextKeyframeFrame(st.scene, st.frame);
            if (f !== undefined) st.setFrame(f);
          } else st.setFrame(st.frame + 1);
          return;
        }
        if (k === 'home') {
          st.setFrame(st.range?.start ?? 0);
          return;
        }
        if (k === 'end') {
          st.setFrame(st.range?.end ?? st.scene.durationFrames - 1);
          return;
        }
        if (k === 'k' && st.selectedId) {
          const id = st.selectedId;
          const f = findObject(st.scene, id);
          if (!f) return;
          // K: key every property here; on a full key it removes the key instead.
          const here = keyframeAt(f.obj, st.frame);
          st.apply((s) => (here && !here.props ? removeKeyframe(s, id, here.id) : addKeyframe(s, id, st.frame, st.easing)));
          return;
        }
      }
      if (TOOL_KEYS[k] && !e.altKey) st.set({ tool: TOOL_KEYS[k] });
    };
    window.addEventListener('keydown', down);
    return () => window.removeEventListener('keydown', down);
  }, [api, enabled]);
}

/** Drives the playhead while `playing` is true (honours loop and the selected range). */
export function usePlayback(api: StoreApi<EditorState> | null) {
  useEffect(() => {
    if (!api) return;
    let raf = 0;
    let t0 = 0;
    let f0 = 0;
    const bounds = () => {
      const st = api.getState();
      return { lo: st.range?.start ?? 0, hi: st.range?.end ?? st.scene.durationFrames - 1 };
    };
    const loop = (now: number) => {
      const st = api.getState();
      if (!st.playing) return;
      const { lo, hi } = bounds();
      let f = f0 + Math.floor(((now - t0) / 1000) * st.scene.fps);
      if (f > hi) {
        if (st.loop && hi >= lo) {
          // Restart the clock at the loop point so picture and sound stay together.
          f = lo;
          f0 = lo;
          t0 = now;
          playSceneAudio(st.scene, lo, hi);
        } else {
          api.setState({ frame: hi, playing: false });
          return;
        }
      }
      if (f !== st.frame) api.setState({ frame: f });
      raf = requestAnimationFrame(loop);
    };
    const start = () => {
      const st = api.getState();
      const { lo, hi } = bounds();
      let f = st.frame;
      if (f >= hi || f < lo) f = lo;
      f0 = f;
      t0 = performance.now();
      api.setState({ frame: f });
      playSceneAudio(st.scene, f, hi);
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(loop);
    };
    preloadSceneAudio(api.getState().scene);
    const unsub = api.subscribe((s, prev) => {
      if (s.playing && !prev.playing) start();
      if (!s.playing && prev.playing) stopSceneAudio();
      if (s.scene.audio !== prev.scene.audio) {
        preloadSceneAudio(s.scene);
        if (s.playing) playSceneAudio(s.scene, s.frame, s.range?.end ?? s.scene.durationFrames - 1);
      }
    });
    return () => {
      unsub();
      cancelAnimationFrame(raf);
      stopSceneAudio();
    };
  }, [api]);
}
