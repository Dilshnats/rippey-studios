import { useEffect, useRef, useState } from 'react';
import { Pause, Play, SkipBack, StepBack, StepForward, X } from 'lucide-react';
import type { Storyboard, StoryboardPanel } from '@/model/types';
import { drawScene } from '@/render/renderer';
import { assetIdsInScene, ensureImages } from '@/render/imageCache';
import { IconButton } from '@/components/ui/kit';
import { CAMERA_LABELS, SHOT_LABELS } from '@/model/defaults';
import { totalSeconds } from '@/model/storyboard';

const XFADE = 0.4;

/** Camera move for a panel at progress u (0..1): scale and offset as fractions of the frame. */
export function cameraAt(p: StoryboardPanel, u: number, t: number) {
  const e = u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2;
  switch (p.camera) {
    case 'zoom-in':
      return { s: 1 + 0.2 * e, x: 0, y: 0 };
    case 'zoom-out':
      return { s: 1.2 - 0.2 * e, x: 0, y: 0 };
    case 'pan-left':
      return { s: 1.15, x: -0.06 + 0.12 * e, y: 0 };
    case 'pan-right':
      return { s: 1.15, x: 0.06 - 0.12 * e, y: 0 };
    case 'tilt-up':
      return { s: 1.15, x: 0, y: -0.06 + 0.12 * e };
    case 'tilt-down':
      return { s: 1.15, x: 0, y: 0.06 - 0.12 * e };
    case 'shake':
      return { s: 1.06, x: Math.sin(t * 37) * 0.008, y: Math.cos(t * 29) * 0.008 };
    default:
      return { s: 1, x: 0, y: 0 };
  }
}

function paintPanel(ctx: CanvasRenderingContext2D, sb: Storyboard, p: StoryboardPanel, u: number, t: number) {
  const cam = cameraAt(p, u, t);
  ctx.save();
  ctx.translate(sb.width / 2 + cam.x * sb.width, sb.height / 2 + cam.y * sb.height);
  ctx.scale(cam.s, cam.s);
  ctx.translate(-sb.width / 2, -sb.height / 2);
  drawScene(ctx, p.scene, 0, { placeholders: false });
  ctx.restore();
}

export default function Animatic({ sb, startIndex = 0, onClose }: { sb: Storyboard; startIndex?: number; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [playing, setPlaying] = useState(true);
  const [time, setTime] = useState(() => sb.panels.slice(0, startIndex).reduce((s, p) => s + p.duration, 0));
  const [ready, setReady] = useState(false);
  const timeRef = useRef(time);
  timeRef.current = time;
  const total = totalSeconds(sb);
  const starts = sb.panels.reduce<number[]>((acc, _p, i) => [...acc, i === 0 ? 0 : acc[i - 1] + sb.panels[i - 1].duration], []);
  const index = Math.max(0, starts.findLastIndex((s) => s <= time + 1e-6));
  const panel = sb.panels[index];

  useEffect(() => {
    ensureImages(sb.panels.flatMap((p) => assetIdsInScene(p.scene))).then(() => setReady(true));
  }, [sb]);

  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.code === 'Space') {
        e.preventDefault();
        setPlaying((p) => !p);
      }
      if (e.key === 'ArrowRight') setTime(starts[Math.min(sb.panels.length - 1, index + 1)]);
      if (e.key === 'ArrowLeft') setTime(starts[Math.max(0, index - 1)]);
    };
    window.addEventListener('keydown', k, true);
    return () => window.removeEventListener('keydown', k, true);
  });

  useEffect(() => {
    if (!playing || !ready) return;
    let raf = 0;
    let last = performance.now();
    const loop = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      const next = timeRef.current + dt;
      if (next >= total) {
        setTime(total - 0.0001);
        setPlaying(false);
        return;
      }
      setTime(next);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, ready, total]);

  // paint
  useEffect(() => {
    const c = canvasRef.current;
    if (!c || !panel) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#050507';
    ctx.fillRect(0, 0, c.width, c.height);
    const scale = Math.min(c.width / sb.width, c.height / sb.height);
    const ox = (c.width - sb.width * scale) / 2;
    const oy = (c.height - sb.height * scale) / 2;
    ctx.setTransform(scale, 0, 0, scale, ox, oy);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, sb.width, sb.height);
    ctx.clip();
    const local = time - starts[index];
    const u = panel.duration > 0 ? Math.min(1, local / panel.duration) : 1;
    paintPanel(ctx, sb, panel, u, time);
    if (local < XFADE && index > 0 && panel.transition !== 'cut') {
      const a = 1 - local / XFADE;
      ctx.globalAlpha = a;
      if (panel.transition === 'fade') {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, sb.width, sb.height);
      } else paintPanel(ctx, sb, sb.panels[index - 1], 1, time);
      ctx.globalAlpha = 1;
    }
    ctx.restore();
  }, [time, panel, index, sb, starts, ready]);

  return (
    <div className="animatic">
      <canvas ref={canvasRef} />
      <div className="stage-chip" style={{ top: 14 }}>
        P{index + 1} · {SHOT_LABELS[panel?.shot ?? 'wide']}
        {panel && panel.camera !== 'static' && ` · ${CAMERA_LABELS[panel.camera]}`}
      </div>
      {panel?.dialogue && <div className="sub">{panel.dialogue}</div>}
      <div className="bar">
        <IconButton icon={SkipBack} tip="Restart" onClick={() => { setTime(0); setPlaying(true); }} />
        <IconButton icon={StepBack} tip="Previous panel" keyHint="←" onClick={() => setTime(starts[Math.max(0, index - 1)])} />
        <IconButton icon={playing ? Pause : Play} tip="Play / pause" keyHint="Space" active={playing} onClick={() => setPlaying(!playing)} />
        <IconButton icon={StepForward} tip="Next panel" keyHint="→" onClick={() => setTime(starts[Math.min(sb.panels.length - 1, index + 1)])} />
        <span className="num dim" style={{ minWidth: 90 }}>
          {time.toFixed(1)}s / {total.toFixed(1)}s
        </span>
        <div className="segs">
          {sb.panels.map((p, i) => {
            const fill = i < index ? 1 : i > index ? 0 : Math.min(1, (time - starts[i]) / p.duration);
            return (
              <div key={p.id} style={{ flex: p.duration }} onClick={() => setTime(starts[i])} data-tip={`Panel ${i + 1} · ${p.duration}s`}>
                <span style={{ transform: `scaleX(${fill})` }} />
              </div>
            );
          })}
        </div>
        <IconButton icon={X} tip="Close" keyHint="Esc" onClick={onClose} />
      </div>
    </div>
  );
}
