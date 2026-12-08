// The editing canvas: renders the scene, shows selection handles and the
// motion path, and handles select / move / scale / rotate / draw / shape input.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Maximize, Minus, Plus } from 'lucide-react';
import { useEditor, useEditorApi, type EditorState } from '@/state/editor';
import { drawObject, drawScene } from '@/render/renderer';
import { useImageVersion } from '@/render/imageCache';
import { corners, hitTest, localToWorld, rotateVec, worldToLocal, type Pt } from '@/model/geometry';
import { isVisibleAt, keyHas, transformAt } from '@/model/interpolate';
import { addObject, applyTransformEdit, finishDrawing, findCamera, findObject, replaceObject } from '@/model/ops';
import { newDrawing, newShape } from '@/model/defaults';
import type { DrawingObject, Scene, SceneObject, ShapeKind, Stroke, Transform } from '@/model/types';
import { uid } from '@/lib/id';
import { toast } from '@/components/ui/overlays';

type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w' | 'rot';
const HANDLE_DIRS: Record<Exclude<Handle, 'rot'>, [number, number]> = {
  nw: [-1, -1],
  n: [0, -1],
  ne: [1, -1],
  e: [1, 0],
  se: [1, 1],
  s: [0, 1],
  sw: [-1, 1],
  w: [-1, 0],
};
const HANDLE_CURSOR: Record<Handle, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  rot: 'grab',
};

type Drag =
  | { kind: 'pan'; x0: number; y0: number; panX: number; panY: number }
  | { kind: 'move'; id: string; t0: Transform; p0: Pt; started: boolean }
  | { kind: 'scale'; id: string; t0: Transform; w: number; h: number; hx: number; hy: number; anchor: Pt; started: boolean }
  | { kind: 'rotate'; id: string; t0: Transform; a0: number; started: boolean }
  | { kind: 'draw'; targetId?: string; fresh?: DrawingObject; layerId: string; t: Transform; w: number; h: number; stroke: Stroke; minDist: number }
  | { kind: 'shape'; shape: ShapeKind; p0: Pt; p1: Pt; layerId: string };

const RAD = Math.PI / 180;

function activeWritableLayer(st: EditorState) {
  const layer = st.scene.layers.find((l) => l.id === st.activeLayerId);
  if (!layer) return null;
  if (layer.locked) {
    toast('Layer is locked', 'info');
    return null;
  }
  if (!layer.visible) {
    toast('Layer is hidden', 'info');
    return null;
  }
  return layer;
}

export default function EditorStage() {
  const api = useEditorApi();
  const scene = useEditor((s) => s.scene);
  const frame = useEditor((s) => s.frame);
  const view = useEditor((s) => s.view);
  const selectedId = useEditor((s) => s.selectedId);
  const tool = useEditor((s) => s.tool);
  const playing = useEditor((s) => s.playing);
  const cameraView = useEditor((s) => s.cameraView);
  const autoKey = useEditor((s) => s.autoKey);
  const mode = useEditor((s) => s.mode);
  const imgVersion = useImageVersion();

  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const cursorRef = useRef<SVGCircleElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const sizeRef = useRef(size);
  sizeRef.current = size;
  const dragRef = useRef<Drag | null>(null);
  const [shapePreview, setShapePreview] = useState<{ shape: ShapeKind; p0: Pt; p1: Pt } | null>(null);
  const spaceRef = useRef(false);
  const fitTokenRef = useRef(0);

  // ---------- sizing & fit ----------
  useLayoutEffect(() => {
    const el = wrapRef.current!;
    // Measure now so the first fit happens before paint, not when the observer fires.
    let last = { w: 0, h: 0 };
    const measure = () => {
      const r = el.getBoundingClientRect();
      if (r.width === last.w && r.height === last.h) return;
      if (last.w && last.h) {
        // keep the view centred while the panel resizes
        const v = api.getState().view;
        api.getState().set({ view: { ...v, panX: v.panX + (r.width - last.w) / 2, panY: v.panY + (r.height - last.h) / 2 } });
      }
      last = { w: r.width, h: r.height };
      setSize(last);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [api]);

  useLayoutEffect(() => {
    if (!size.w || !size.h) return;
    if (view.fitToken === fitTokenRef.current) return;
    fitTokenRef.current = view.fitToken;
    const sc = api.getState().scene;
    const zoom = Math.max(0.02, Math.min((size.w - 48) / sc.width, (size.h - 48) / sc.height));
    api.getState().set({ view: { ...view, zoom, panX: (size.w - sc.width * zoom) / 2, panY: (size.h - sc.height * zoom) / 2 } });
  }, [view, size, api]);

  // ---------- drawing ----------
  const liveRef = useRef<{ obj: DrawingObject; skipId?: string } | null>(null);
  const raf = useRef(0);
  const draw = useCallback(() => {
    raf.current = 0;
    const c = canvasRef.current;
    const { w, h } = sizeRef.current;
    if (!c || !w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const cw = Math.round(w * dpr);
    const ch = Math.round(h * dpr);
    if (c.width !== cw || c.height !== ch) {
      c.width = cw;
      c.height = ch;
    }
    const ctx = c.getContext('2d')!;
    const st = api.getState();
    const { scene: sc, frame: f, view: v } = st;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#0b0b0e';
    ctx.fillRect(0, 0, cw, ch);
    ctx.setTransform(dpr * v.zoom, 0, 0, dpr * v.zoom, dpr * v.panX, dpr * v.panY);
    const live = liveRef.current;
    const skipIds = live?.skipId ? new Set([live.skipId]) : undefined;
    // Playback (and camera view) look through the camera; editing happens in scene space.
    const camera = st.playing || st.cameraView;
    // Pasteboard: content outside the frame, faded.
    ctx.save();
    ctx.globalAlpha = 0.2;
    drawScene(ctx, sc, f, { background: false, skipIds, camera });
    ctx.restore();
    // Frame
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 24 * dpr;
    ctx.fillStyle = sc.background;
    ctx.fillRect(0, 0, sc.width, sc.height);
    ctx.restore();
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, sc.width, sc.height);
    ctx.clip();
    if (st.onion && st.mode === 'project' && !st.playing) {
      const step = Math.max(1, Math.round(sc.fps / 8));
      for (const d of [-2, -1, 1, 2]) {
        const of = f + d * step;
        if (of < 0 || of >= sc.durationFrames) continue;
        ctx.save();
        ctx.globalAlpha = Math.abs(d) === 1 ? 0.22 : 0.1;
        drawScene(ctx, sc, of, { background: false, skipIds, camera });
        ctx.restore();
      }
    }
    drawScene(ctx, sc, f, { background: false, skipIds, camera });
    if (live) drawObject(ctx, live.obj, f);
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1 / v.zoom;
    ctx.strokeRect(0, 0, sc.width, sc.height);
  }, [api]);

  const requestDraw = useCallback(() => {
    if (!raf.current) raf.current = requestAnimationFrame(draw);
  }, [draw]);

  useEffect(() => api.subscribe(requestDraw), [api, requestDraw]);
  useEffect(() => {
    requestDraw();
  }, [size, imgVersion, requestDraw]);
  useEffect(
    () => () => {
      cancelAnimationFrame(raf.current);
      raf.current = 0; // otherwise a remount (StrictMode, panel switch) never schedules another draw
    },
    [],
  );

  // ---------- keyboard: space to pan ----------
  useEffect(() => {
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      return t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable;
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === 'Space' && !typing(e) && !e.repeat && api.getState().tool !== 'hand') {
        spaceRef.current = true;
        if (wrapRef.current) wrapRef.current.style.cursor = 'grab';
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        spaceRef.current = false;
        if (wrapRef.current) wrapRef.current.style.cursor = '';
      }
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
    };
  }, [api]);

  // ---------- coordinates ----------
  const toScene = (e: { clientX: number; clientY: number }): Pt => {
    const r = wrapRef.current!.getBoundingClientRect();
    const v = api.getState().view;
    return { x: (e.clientX - r.left - v.panX) / v.zoom, y: (e.clientY - r.top - v.panY) / v.zoom };
  };
  const toScreen = (p: Pt): Pt => ({ x: p.x * view.zoom + view.panX, y: p.y * view.zoom + view.panY });

  const zoomAt = (factor: number, sx?: number, sy?: number) => {
    const v = api.getState().view;
    const zoom = Math.max(0.03, Math.min(16, v.zoom * factor));
    const mx = sx ?? sizeRef.current.w / 2;
    const my = sy ?? sizeRef.current.h / 2;
    api.getState().set({
      view: { ...v, zoom, panX: mx - ((mx - v.panX) * zoom) / v.zoom, panY: my - ((my - v.panY) * zoom) / v.zoom },
    });
  };

  useEffect(() => {
    const el = wrapRef.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.shiftKey && !e.ctrlKey) {
        const v = api.getState().view;
        api.getState().set({ view: { ...v, panX: v.panX - (e.deltaY || e.deltaX) } });
        return;
      }
      zoomAt(Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015)), e.clientX - r.left, e.clientY - r.top);
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  // ---------- pointer input ----------
  const addPoints = (d: Extract<Drag, { kind: 'draw' }>, e: PointerEvent | React.PointerEvent) => {
    const native = 'nativeEvent' in e ? e.nativeEvent : e;
    const events = native.getCoalescedEvents?.() ?? [];
    const list = events.length ? events : [native];
    const pts = d.stroke.points;
    for (const ev of list) {
      const p = toScene(ev);
      const l = worldToLocal(d.t, d.w, d.h, p.x, p.y);
      const pressure = ev.pointerType === 'pen' ? Math.max(0.05, ev.pressure || 0.5) : 1;
      const n = pts.length;
      if (n >= 3 && Math.hypot(l.x - pts[n - 3], l.y - pts[n - 2]) < d.minDist) continue;
      pts.push(l.x, l.y, pressure);
    }
    // live preview
    const st = api.getState();
    const base = d.targetId ? (findObject(st.scene, d.targetId)?.obj as DrawingObject | undefined) : d.fresh;
    if (base) liveRef.current = { obj: { ...base, strokes: [...base.strokes, { ...d.stroke, points: pts.slice() }] }, skipId: d.targetId };
    requestDraw();
  };

  const startDraw = (e: React.PointerEvent, drawTool: 'pencil' | 'brush' | 'eraser') => {
    const st = api.getState();
    let target: SceneObject | undefined;
    const sel = st.selectedId ? findObject(st.scene, st.selectedId) : undefined;
    if (sel && sel.obj.type === 'drawing' && sel.layer.visible && !sel.layer.locked && isVisibleAt(sel.obj, st.frame)) target = sel.obj;
    let layerId = target ? sel!.layer.id : '';
    if (!target) {
      const layer = activeWritableLayer(st);
      if (!layer) return;
      layerId = layer.id;
      target = [...layer.objects].reverse().find((o) => o.type === 'drawing' && isVisibleAt(o, st.frame));
    }
    if (!target && drawTool === 'eraser') {
      toast('No drawing to erase on this layer', 'info');
      return;
    }
    const fresh = target ? undefined : newDrawing(st.scene.width, st.scene.height);
    const obj = (target ?? fresh)!;
    const t = transformAt(obj, st.frame);
    const scale = Math.max(0.01, (Math.abs(t.scaleX) + Math.abs(t.scaleY)) / 2);
    const d: Drag = {
      kind: 'draw',
      targetId: target?.id,
      fresh,
      layerId,
      t,
      w: obj.width,
      h: obj.height,
      minDist: 0.8 / (st.view.zoom * scale),
      stroke: {
        id: uid('st'),
        tool: drawTool,
        color: st.color,
        size: st.sizes[drawTool] / scale,
        points: [],
      },
    };
    dragRef.current = d;
    addPoints(d, e);
  };

  const finishDraw = (d: Extract<Drag, { kind: 'draw' }>) => {
    liveRef.current = null;
    if (d.stroke.points.length < 3) {
      requestDraw();
      return;
    }
    const stroke = d.stroke;
    let id = d.targetId;
    api.getState().apply((sc) => {
      if (d.targetId) {
        const f = findObject(sc, d.targetId);
        if (!f || f.obj.type !== 'drawing') return sc;
        return finishDrawing(replaceObject(sc, { ...f.obj, strokes: [...f.obj.strokes, stroke] }), d.targetId);
      }
      const obj = { ...d.fresh!, strokes: [stroke] };
      id = obj.id;
      return finishDrawing(addObject(sc, d.layerId, obj), obj.id);
    });
    if (id && id !== api.getState().selectedId) api.getState().select(id);
  };

  const onPointerDown = (e: React.PointerEvent) => {
    const st = api.getState();
    const wrap = wrapRef.current!;
    if (e.button === 1 || spaceRef.current || (st.tool === 'hand' && e.button === 0)) {
      e.preventDefault();
      dragRef.current = { kind: 'pan', x0: e.clientX, y0: e.clientY, panX: st.view.panX, panY: st.view.panY };
      wrap.setPointerCapture(e.pointerId);
      wrap.style.cursor = 'grabbing';
      return;
    }
    if (e.button !== 0) return;
    if (st.playing) st.setPlaying(false);
    if (st.cameraView) st.set({ cameraView: false });
    wrap.setPointerCapture(e.pointerId);
    const p = toScene(e);
    const tl = st.tool;
    if (tl === 'select') {
      const handle = (e.target as Element).closest?.('[data-handle]')?.getAttribute('data-handle') as Handle | null;
      const sel = st.selectedId ? findObject(st.scene, st.selectedId) : undefined;
      if (handle && sel && !sel.layer.locked) {
        const t0 = transformAt(sel.obj, st.frame);
        if (handle === 'rot') {
          dragRef.current = { kind: 'rotate', id: sel.obj.id, t0, a0: Math.atan2(p.y - t0.y, p.x - t0.x), started: false };
        } else {
          const [hx, hy] = HANDLE_DIRS[handle];
          const w = sel.obj.width;
          const h = sel.obj.height;
          const a = { x: (-hx * w) / 2, y: (-hy * h) / 2 };
          const v = rotateVec(a.x * t0.scaleX, a.y * t0.scaleY, t0.rotation);
          dragRef.current = { kind: 'scale', id: sel.obj.id, t0, w, h, hx, hy, anchor: { x: t0.x + v.x, y: t0.y + v.y }, started: false };
        }
        return;
      }
      const hit = hitTest(st.scene, st.frame, p.x, p.y, 6 / st.view.zoom);
      if (!hit) {
        st.select(null);
        dragRef.current = null;
        return;
      }
      if (hit.id !== st.selectedId) st.select(hit.id);
      dragRef.current = { kind: 'move', id: hit.id, t0: transformAt(hit, st.frame), p0: p, started: false };
      return;
    }
    if (tl === 'pencil' || tl === 'brush' || tl === 'eraser') {
      startDraw(e, tl);
      return;
    }
    if (tl === 'rect' || tl === 'ellipse' || tl === 'triangle' || tl === 'line') {
      const layer = activeWritableLayer(st);
      if (!layer) return;
      dragRef.current = { kind: 'shape', shape: tl, p0: p, p1: p, layerId: layer.id };
      setShapePreview({ shape: tl, p0: p, p1: p });
    }
  };

  const edit = (id: string, patch: Partial<Transform>) => {
    const st = api.getState();
    st.preview((base) => applyTransformEdit(base, id, patch, st.frame, st.autoKey, st.easing));
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const st = api.getState();
    if (cursorRef.current) {
      const r = wrapRef.current!.getBoundingClientRect();
      cursorRef.current.setAttribute('cx', String(e.clientX - r.left));
      cursorRef.current.setAttribute('cy', String(e.clientY - r.top));
    }
    const d = dragRef.current;
    if (!d) return;
    if (d.kind === 'pan') {
      st.set({ view: { ...st.view, panX: d.panX + e.clientX - d.x0, panY: d.panY + e.clientY - d.y0 } });
      return;
    }
    if (d.kind === 'draw') {
      addPoints(d, e);
      return;
    }
    const p = toScene(e);
    if (d.kind === 'shape') {
      let p1 = p;
      if (e.shiftKey) {
        const dx = p.x - d.p0.x;
        const dy = p.y - d.p0.y;
        if (d.shape === 'line') {
          const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          const len = Math.hypot(dx, dy);
          p1 = { x: d.p0.x + Math.cos(ang) * len, y: d.p0.y + Math.sin(ang) * len };
        } else {
          const m = Math.max(Math.abs(dx), Math.abs(dy));
          p1 = { x: d.p0.x + Math.sign(dx || 1) * m, y: d.p0.y + Math.sign(dy || 1) * m };
        }
      }
      d.p1 = p1;
      setShapePreview({ shape: d.shape, p0: d.p0, p1 });
      return;
    }
    if (d.kind === 'move') {
      let dx = p.x - d.p0.x;
      let dy = p.y - d.p0.y;
      if (!d.started) {
        if (Math.hypot(dx, dy) * st.view.zoom < 3) return;
        const f = findObject(st.scene, d.id);
        if (f?.layer.locked) return;
        d.started = true;
        st.begin();
      }
      if (e.shiftKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      edit(d.id, { x: d.t0.x + dx, y: d.t0.y + dy });
      return;
    }
    if (d.kind === 'rotate') {
      if (!d.started) {
        d.started = true;
        st.begin();
      }
      let rot = d.t0.rotation + (Math.atan2(p.y - d.t0.y, p.x - d.t0.x) - d.a0) / RAD;
      if (e.shiftKey) rot = Math.round(rot / 15) * 15;
      edit(d.id, { rotation: rot });
      return;
    }
    if (d.kind === 'scale') {
      if (!d.started) {
        d.started = true;
        st.begin();
      }
      const { t0, w, h, hx, hy, anchor } = d;
      const v = rotateVec(p.x - anchor.x, p.y - anchor.y, -t0.rotation);
      let sx = t0.scaleX;
      let sy = t0.scaleY;
      const corner = hx !== 0 && hy !== 0;
      if (corner && !e.shiftKey) {
        const dvx = hx * w * t0.scaleX;
        const dvy = hy * h * t0.scaleY;
        const k = Math.max(0.01, (v.x * dvx + v.y * dvy) / (dvx * dvx + dvy * dvy || 1));
        sx = t0.scaleX * k;
        sy = t0.scaleY * k;
      } else {
        if (hx) sx = Math.sign(t0.scaleX || 1) * Math.max(0.005, (v.x * hx * Math.sign(t0.scaleX || 1)) / w);
        if (hy) sy = Math.sign(t0.scaleY || 1) * Math.max(0.005, (v.y * hy * Math.sign(t0.scaleY || 1)) / h);
      }
      const a = { x: (-hx * w) / 2, y: (-hy * h) / 2 };
      const off = rotateVec(a.x * sx, a.y * sy, t0.rotation);
      edit(d.id, { x: anchor.x - off.x, y: anchor.y - off.y, scaleX: sx, scaleY: sy });
    }
  };

  const onPointerUp = (e: React.PointerEvent) => {
    const d = dragRef.current;
    dragRef.current = null;
    const st = api.getState();
    try {
      wrapRef.current?.releasePointerCapture(e.pointerId);
    } catch {
      /* not captured */
    }
    if (!d) return;
    if (d.kind === 'pan') {
      wrapRef.current!.style.cursor = '';
      return;
    }
    if (d.kind === 'draw') {
      finishDraw(d);
      return;
    }
    if (d.kind === 'shape') {
      setShapePreview(null);
      const { p0, p1 } = d;
      let w = Math.abs(p1.x - p0.x);
      let h = Math.abs(p1.y - p0.y);
      let cx = (p0.x + p1.x) / 2;
      let cy = (p0.y + p1.y) / 2;
      let line: [number, number, number, number] | undefined;
      const tiny = Math.hypot(w, h) * st.view.zoom < 4;
      if (d.shape === 'line') {
        if (tiny) {
          line = [0, 0, 300, 0];
          w = 300;
          h = 1;
          cx = p0.x;
          cy = p0.y;
        } else {
          w = Math.max(1, w);
          h = Math.max(1, h);
          const minX = Math.min(p0.x, p1.x);
          const minY = Math.min(p0.y, p1.y);
          line = [p0.x - minX, p0.y - minY, p1.x - minX, p1.y - minY];
        }
      } else if (tiny) {
        w = h = Math.round(Math.min(st.scene.width, st.scene.height) / 4);
        cx = p0.x;
        cy = p0.y;
      }
      const obj = newShape(d.shape, cx, cy, w, h, st.fill, st.color);
      if (line) obj.line = line;
      st.apply((sc) => addObject(sc, d.layerId, obj));
      st.select(obj.id);
      st.set({ tool: 'select' });
      return;
    }
    if ('started' in d && d.started) st.end();
  };

  // ---------- overlay geometry ----------
  const sel = selectedId ? findObject(scene, selectedId) : undefined;
  const selVisible = sel && isVisibleAt(sel.obj, frame) && sel.layer.visible && !playing && !cameraView;
  // The camera's box, shown while editing in scene space.
  const cam = !playing && !cameraView ? findCamera(scene) : undefined;
  const camBox =
    cam && cam.layer.visible && isVisibleAt(cam.obj, frame)
      ? corners(transformAt(cam.obj, frame), cam.obj.width, cam.obj.height).map(toScreen)
      : null;
  let overlay: React.ReactNode = null;
  if (sel && selVisible) {
    const o = sel.obj;
    const t = transformAt(o, frame);
    const pts = corners(t, o.width, o.height).map(toScreen);
    const poly = pts.map((p) => `${p.x},${p.y}`).join(' ');
    const editable = !sel.layer.locked && tool === 'select';
    const handles: React.ReactNode[] = [];
    if (editable) {
      const lp: Record<Exclude<Handle, 'rot'>, Pt> = {
        nw: { x: 0, y: 0 },
        n: { x: o.width / 2, y: 0 },
        ne: { x: o.width, y: 0 },
        e: { x: o.width, y: o.height / 2 },
        se: { x: o.width, y: o.height },
        s: { x: o.width / 2, y: o.height },
        sw: { x: 0, y: o.height },
        w: { x: 0, y: o.height / 2 },
      };
      const c = toScreen({ x: t.x, y: t.y });
      const n = toScreen(localToWorld(t, o.width, o.height, lp.n.x, lp.n.y));
      const len = Math.hypot(n.x - c.x, n.y - c.y) || 1;
      const dir = { x: (n.x - c.x) / len, y: (n.y - c.y) / len };
      const r = len > 2 ? { x: n.x + dir.x * 24, y: n.y + dir.y * 24 } : { x: n.x, y: n.y - 24 };
      handles.push(
        <line key="rl" x1={n.x} y1={n.y} x2={r.x} y2={r.y} stroke="var(--accent)" strokeWidth={1} />,
        <circle key="rot" className="h" data-handle="rot" cx={r.x} cy={r.y} r={6} fill="#fff" stroke="var(--accent)" strokeWidth={1.5} style={{ cursor: HANDLE_CURSOR.rot }}>
          <title>Rotate (Shift snaps 15°)</title>
        </circle>,
      );
      for (const [k, lpos] of Object.entries(lp) as [Exclude<Handle, 'rot'>, Pt][]) {
        const sp = toScreen(localToWorld(t, o.width, o.height, lpos.x, lpos.y));
        handles.push(
          <rect
            key={k}
            className="h"
            data-handle={k}
            x={sp.x - 4.5}
            y={sp.y - 4.5}
            width={9}
            height={9}
            rx={1.5}
            fill="#fff"
            stroke="var(--accent)"
            strokeWidth={1.5}
            style={{ cursor: HANDLE_CURSOR[k] }}
          />,
        );
      }
    }
    // Motion path with one dot per frame (shows timing & spacing).
    let path: React.ReactNode = null;
    const posKeys = o.keyframes.filter((k) => keyHas(k, 'position'));
    if (posKeys.length >= 2 && mode === 'project') {
      const first = posKeys[0].frame;
      const last = posKeys[posKeys.length - 1].frame;
      const step = last - first > 600 ? Math.ceil((last - first) / 600) : 1;
      const samples: Pt[] = [];
      for (let f = first; f <= last; f += step) samples.push(toScreen(transformAt(o, f)));
      path = (
        <g>
          <polyline points={samples.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="rgba(255,92,158,0.55)" strokeWidth={1} strokeDasharray="4 3" />
          {samples.map((p, i) => (
            <circle key={i} cx={p.x} cy={p.y} r={1.6} fill="rgba(255,255,255,0.55)" />
          ))}
          {posKeys.map((k) => {
            const p = toScreen(k);
            return <rect key={k.id} x={p.x - 4} y={p.y - 4} width={8} height={8} transform={`rotate(45 ${p.x} ${p.y})`} fill={k.frame === frame ? 'var(--key)' : '#0b0b0e'} stroke="var(--key)" strokeWidth={1.5} />;
          })}
        </g>
      );
    }
    overlay = (
      <>
        {path}
        <polygon points={poly} fill="none" stroke={sel.layer.locked ? 'var(--text-2)' : 'var(--accent)'} strokeWidth={1.2} strokeDasharray={editable ? undefined : '4 3'} />
        {handles}
      </>
    );
  }

  let preview: React.ReactNode = null;
  if (shapePreview) {
    const a = toScreen(shapePreview.p0);
    const b = toScreen(shapePreview.p1);
    const x = Math.min(a.x, b.x);
    const y = Math.min(a.y, b.y);
    const w = Math.abs(a.x - b.x);
    const h = Math.abs(a.y - b.y);
    const st = { fill: 'rgba(255,92,158,0.12)', stroke: 'var(--accent)', strokeWidth: 1.2 };
    preview =
      shapePreview.shape === 'line' ? (
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--accent)" strokeWidth={2} />
      ) : shapePreview.shape === 'ellipse' ? (
        <ellipse cx={x + w / 2} cy={y + h / 2} rx={w / 2} ry={h / 2} {...st} />
      ) : shapePreview.shape === 'triangle' ? (
        <polygon points={`${x + w / 2},${y} ${x + w},${y + h} ${x},${y + h}`} {...st} />
      ) : (
        <rect x={x} y={y} width={w} height={h} {...st} />
      );
  }

  const drawTool = tool === 'pencil' || tool === 'brush' || tool === 'eraser';
  const brushR = drawTool ? (api.getState().sizes[tool] * view.zoom) / 2 : 0;
  const cursor = tool === 'hand' ? 'grab' : drawTool ? 'none' : tool === 'select' ? 'default' : 'crosshair';
  const recording = autoKey && mode === 'project';

  return (
    <div
      ref={wrapRef}
      className="stage-wrap"
      style={{ cursor }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onPointerLeave={() => cursorRef.current?.setAttribute('cx', '-100')}
      onContextMenu={(e) => e.preventDefault()}
    >
      <canvas ref={canvasRef} />
      <svg className="overlay">
        {camBox && (
          <g pointerEvents="none">
            <polygon points={camBox.map((p) => `${p.x},${p.y}`).join(' ')} fill="none" stroke="#38bdf8" strokeWidth={1.5} strokeDasharray="8 5" />
            <text x={camBox[0].x + 6} y={camBox[0].y + 16} fill="#38bdf8" fontSize={11}>
              Camera
            </text>
          </g>
        )}
        {overlay}
        {preview}
        {drawTool && <circle ref={cursorRef} cx={-100} cy={-100} r={Math.max(1.5, brushR)} fill="none" stroke="#fff" strokeWidth={1} style={{ mixBlendMode: 'difference' }} />}
      </svg>
      {recording && !playing && sel && (
        <div className="stage-chip rec">
          ● Auto-key
        </div>
      )}
      <div className="stage-hud" onPointerDown={(e) => e.stopPropagation()}>
        <button className="ibtn xs" onClick={() => zoomAt(1 / 1.25)} data-tip="Zoom out">
          <Minus size={13} />
        </button>
        <span className="z num">{Math.round(view.zoom * 100)}%</span>
        <button className="ibtn xs" onClick={() => zoomAt(1.25)} data-tip="Zoom in">
          <Plus size={13} />
        </button>
        <button className="ibtn xs" onClick={() => api.getState().set({ view: { ...view, fitToken: view.fitToken + 1 } })} data-tip="Fit" data-key="0">
          <Maximize size={13} />
        </button>
      </div>
    </div>
  );
}

/** For other modules that need to render a static scene into a canvas element. */
export function paintSceneTo(canvas: HTMLCanvasElement, sc: Scene, f: number) {
  const ctx = canvas.getContext('2d')!;
  ctx.setTransform(canvas.width / sc.width, 0, 0, canvas.height / sc.height, 0, 0);
  drawScene(ctx, sc, f);
}
