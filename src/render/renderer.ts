// One renderer for everything: the editor canvas, thumbnails, the storyboard
// animatic and all exports draw through drawScene, so what you see is what you export.
import type { BlendMode, CameraObject, DrawingObject, Scene, SceneObject, ShapeObject, Stroke, Transform } from '@/model/types';
import { isVisibleAt, transformAt } from '@/model/interpolate';
import { strokeBounds } from '@/model/strokes';
import { assetIdsInScene, ensureImages, getImage } from './imageCache';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface DrawOptions {
  background?: boolean;
  /** Objects to skip (e.g. while being edited elsewhere). */
  skipIds?: Set<string>;
  /** Draw hidden layers too (never for export). */
  includeHidden?: boolean;
  /** Placeholder for images that are still loading. */
  placeholders?: boolean;
  /** Look through the scene camera (default). The editor turns this off to edit in scene space. */
  camera?: boolean;
}

const RAD = Math.PI / 180;

const BLEND_OPS: Record<BlendMode, GlobalCompositeOperation> = {
  normal: 'source-over',
  add: 'lighter',
  screen: 'screen',
  multiply: 'multiply',
  overlay: 'overlay',
  color: 'color',
  saturation: 'saturation',
};

/** The camera in use at a frame: the first camera on a visible layer that is visible then. */
export function activeCamera(scene: Scene, frame: number): { obj: CameraObject; t: Transform } | undefined {
  for (const layer of scene.layers) {
    if (!layer.visible) continue;
    for (const o of layer.objects) if (o.type === 'camera' && isVisibleAt(o, frame)) return { obj: o, t: transformAt(o, frame) };
  }
  return undefined;
}

/** Maps scene space to the video frame so the camera's box fills the frame. */
export function applyCamera(ctx: Ctx, scene: Scene, t: Transform) {
  ctx.translate(scene.width / 2, scene.height / 2);
  ctx.scale(1 / (t.scaleX || 1), 1 / (t.scaleY || 1));
  ctx.rotate(-t.rotation * RAD);
  ctx.translate(-t.x, -t.y);
}

export function drawScene(ctx: Ctx, scene: Scene, frame: number, opts: DrawOptions = {}) {
  ctx.save();
  if (opts.background !== false) {
    ctx.fillStyle = scene.background;
    ctx.fillRect(0, 0, scene.width, scene.height);
  }
  const cam = opts.camera === false ? undefined : activeCamera(scene, frame);
  for (const layer of scene.layers) {
    if (!layer.visible && !opts.includeHidden) continue;
    const viaCamera = cam && !layer.screen;
    if (viaCamera) {
      ctx.save();
      applyCamera(ctx, scene, cam.t);
    }
    for (const o of layer.objects) {
      if (o.type === 'camera') continue;
      if (opts.skipIds?.has(o.id)) continue;
      if (!isVisibleAt(o, frame)) continue;
      drawObject(ctx, o, frame, opts);
    }
    if (viaCamera) ctx.restore();
  }
  ctx.restore();
}

export function drawObject(ctx: Ctx, o: SceneObject, frame: number, opts: DrawOptions = {}) {
  if (o.type === 'camera') return;
  const t = transformAt(o, frame);
  if (t.opacity <= 0.001) return;
  ctx.save();
  ctx.globalAlpha *= t.opacity;
  if (o.blend && o.blend !== 'normal') ctx.globalCompositeOperation = BLEND_OPS[o.blend];
  ctx.translate(t.x, t.y);
  ctx.rotate(t.rotation * RAD);
  ctx.scale(t.scaleX, t.scaleY);
  ctx.translate(-o.width / 2, -o.height / 2);
  switch (o.type) {
    case 'image': {
      const img = getImage(o.assetId);
      if (img) {
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(img, 0, 0, o.width, o.height);
      } else if (opts.placeholders !== false) {
        ctx.fillStyle = 'rgba(128,128,140,0.25)';
        ctx.fillRect(0, 0, o.width, o.height);
      }
      break;
    }
    case 'shape':
      drawShape(ctx, o);
      break;
    case 'drawing':
      drawDrawing(ctx, o);
      break;
  }
  ctx.restore();
}

function drawShape(ctx: Ctx, o: ShapeObject) {
  const { width: w, height: h } = o;
  ctx.beginPath();
  if (o.shape === 'rect') ctx.rect(0, 0, w, h);
  else if (o.shape === 'ellipse') ctx.ellipse(w / 2, h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  else if (o.shape === 'triangle') {
    ctx.moveTo(w / 2, 0);
    ctx.lineTo(w, h);
    ctx.lineTo(0, h);
    ctx.closePath();
  } else if (o.shape === 'line') {
    const [x1, y1, x2, y2] = o.line ?? [0, 0, w, h];
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  if (o.fill && o.shape !== 'line') {
    ctx.fillStyle = o.fill;
    ctx.fill();
  }
  if (o.stroke && o.strokeWidth > 0) {
    ctx.strokeStyle = o.stroke;
    ctx.lineWidth = o.strokeWidth;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
}

// ---------- strokes ----------

/** Smooth path through points using midpoint quadratic curves. */
function tracePath(ctx: Ctx, pts: number[]) {
  const n = pts.length / 3;
  ctx.moveTo(pts[0], pts[1]);
  if (n === 1) {
    ctx.lineTo(pts[0] + 0.01, pts[1]);
    return;
  }
  for (let i = 1; i < n - 1; i++) {
    const x = pts[i * 3];
    const y = pts[i * 3 + 1];
    const nx = pts[(i + 1) * 3];
    const ny = pts[(i + 1) * 3 + 1];
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
  }
  ctx.lineTo(pts[(n - 1) * 3], pts[(n - 1) * 3 + 1]);
}

export function drawStroke(ctx: Ctx, s: Stroke) {
  const pts = s.points;
  if (pts.length < 3) return;
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = s.color;
  ctx.fillStyle = s.color;
  if (s.tool === 'eraser') ctx.globalCompositeOperation = 'destination-out';
  if (s.tool === 'brush') {
    // Width follows pen pressure; drawn as short round segments.
    const n = pts.length / 3;
    if (n === 1) {
      ctx.beginPath();
      ctx.arc(pts[0], pts[1], (s.size * Math.max(0.15, pts[2])) / 2, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 1; i < n; i++) {
      const p = (pts[(i - 1) * 3 + 2] + pts[i * 3 + 2]) / 2;
      ctx.lineWidth = Math.max(0.5, s.size * (0.15 + 0.85 * p));
      ctx.beginPath();
      ctx.moveTo(pts[(i - 1) * 3], pts[(i - 1) * 3 + 1]);
      ctx.lineTo(pts[i * 3], pts[i * 3 + 1]);
      ctx.stroke();
    }
  } else {
    ctx.lineWidth = s.size;
    if (s.tool === 'pencil') ctx.globalAlpha *= 0.92;
    ctx.beginPath();
    tracePath(ctx, pts);
    ctx.stroke();
  }
  ctx.restore();
}

interface DrawCache {
  res: number;
  canvas: OffscreenCanvas | HTMLCanvasElement;
  minX: number;
  minY: number;
}
const drawCache = new WeakMap<Stroke[], DrawCache>();

function makeCanvas(w: number, h: number): OffscreenCanvas | HTMLCanvasElement {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function drawDrawing(ctx: Ctx, o: DrawingObject) {
  if (o.strokes.length === 0) return;
  const hasEraser = o.strokes.some((s) => s.tool === 'eraser');
  if (!hasEraser) {
    for (const s of o.strokes) drawStroke(ctx, s);
    return;
  }
  // Erasers must only cut this drawing, so render it on its own canvas first.
  const b = strokeBounds(o.strokes);
  if (!b) return;
  const m = ctx.getTransform();
  const scale = Math.sqrt(m.a * m.a + m.b * m.b);
  const res = Math.min(4, Math.max(0.25, 2 ** Math.ceil(Math.log2(Math.max(scale, 0.01)))));
  let cached = drawCache.get(o.strokes);
  if (!cached || cached.res !== res) {
    const w = Math.ceil((b.maxX - b.minX) * res) + 2;
    const h = Math.ceil((b.maxY - b.minY) * res) + 2;
    const canvas = makeCanvas(Math.min(8192, w), Math.min(8192, h));
    const c2 = canvas.getContext('2d') as Ctx;
    c2.scale(res, res);
    c2.translate(-b.minX, -b.minY);
    for (const s of o.strokes) drawStroke(c2, s);
    cached = { res, canvas, minX: b.minX, minY: b.minY };
    drawCache.set(o.strokes, cached);
  }
  ctx.drawImage(cached.canvas, cached.minX, cached.minY, cached.canvas.width / res, cached.canvas.height / res);
}

// ---------- off-screen helpers ----------

/** Renders one frame to a new canvas `scale` times the project size. Waits for images. */
export async function renderFrame(scene: Scene, frame: number, scale = 1): Promise<HTMLCanvasElement> {
  await ensureImages(assetIdsInScene(scene));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(scene.width * scale));
  c.height = Math.max(1, Math.round(scene.height * scale));
  const ctx = c.getContext('2d')!;
  ctx.scale(c.width / scene.width, c.height / scene.height);
  drawScene(ctx, scene, frame, { placeholders: false });
  return c;
}

/** Small WebP preview of a frame, longest side `max` px. */
export async function sceneThumbnail(scene: Scene, frame: number, max = 320): Promise<string> {
  const scale = Math.min(1, max / Math.max(scene.width, scene.height));
  const c = await renderFrame(scene, frame, scale);
  return c.toDataURL('image/webp', 0.8);
}
