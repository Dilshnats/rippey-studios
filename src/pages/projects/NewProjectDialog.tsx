import { useState } from 'react';
import { FilePlus2 } from 'lucide-react';
import { Modal } from '@/components/ui/overlays';
import { Segmented } from '@/components/ui/kit';
import { FPS_OPTIONS, SIZE_PRESETS, newProject } from '@/model/defaults';
import type { ProjectDoc } from '@/model/types';
import { saveProject } from '@/storage/repo';

export function AspectGlyph({ w, h, size = 26, color }: { w: number; h: number; size?: number; color?: string }) {
  const s = size / Math.max(w, h);
  return (
    <span style={{ width: size, height: size, display: 'grid', placeItems: 'center', flex: 'none' }}>
      <span
        style={{
          width: Math.max(4, w * s),
          height: Math.max(4, h * s),
          border: `2px solid ${color ?? 'currentColor'}`,
          borderRadius: 3,
        }}
      />
    </span>
  );
}

export function ratioLabel(w: number, h: number): string {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h);
  const a = w / d;
  const b = h / d;
  return a > 50 || b > 50 ? `${w}×${h}` : `${a}:${b}`;
}

export default function NewProjectDialog(props: { onClose: () => void; onCreated: (p: ProjectDoc) => void }) {
  const [name, setName] = useState('Untitled animation');
  const [presetId, setPresetId] = useState('16x9');
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [fps, setFps] = useState(24);
  const [seconds, setSeconds] = useState(5);
  const [busy, setBusy] = useState(false);

  const choose = (id: string) => {
    setPresetId(id);
    const p = SIZE_PRESETS.find((x) => x.id === id);
    if (p) {
      setW(p.width);
      setH(p.height);
    }
  };
  const create = async () => {
    setBusy(true);
    const p = newProject({
      name: name.trim() || 'Untitled animation',
      width: Math.max(16, Math.min(4096, Math.round(w))),
      height: Math.max(16, Math.min(4096, Math.round(h))),
      fps,
      seconds: Math.max(0.1, seconds),
      preset: presetId === 'custom' ? undefined : presetId,
    });
    await saveProject(p);
    props.onCreated(p);
  };

  return (
    <Modal
      title="New project"
      icon={<FilePlus2 size={16} color="var(--accent)" />}
      onClose={props.onClose}
      width={520}
      footer={
        <>
          <button className="btn ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={create} disabled={busy}>
            Create
          </button>
        </>
      }
    >
      <div className="field">
        <label>Name</label>
        <input className="input" value={name} autoFocus onFocus={(e) => e.target.select()} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && create()} />
      </div>
      <div className="field">
        <span className="label">Size</span>
        <div className="grid" style={{ ['--card' as string]: '88px', gap: 8 }}>
          {SIZE_PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              className={`card ${presetId === p.id ? 'selected' : ''}`}
              style={{ padding: '10px 4px 8px', display: 'grid', placeItems: 'center', gap: 6, background: 'var(--bg-1)' }}
              onClick={() => choose(p.id)}
              data-tip={`${p.width} × ${p.height}`}
            >
              <AspectGlyph w={p.width} h={p.height} color={presetId === p.id ? 'var(--accent)' : undefined} />
              <span style={{ fontSize: 11.5 }}>{p.label}</span>
            </button>
          ))}
          <button
            type="button"
            className={`card ${presetId === 'custom' ? 'selected' : ''}`}
            style={{ padding: '10px 4px 8px', display: 'grid', placeItems: 'center', gap: 6, background: 'var(--bg-1)' }}
            onClick={() => setPresetId('custom')}
          >
            <AspectGlyph w={w} h={h} color={presetId === 'custom' ? 'var(--accent)' : undefined} />
            <span style={{ fontSize: 11.5 }}>Custom</span>
          </button>
        </div>
      </div>
      {presetId === 'custom' && (
        <div className="grid2 field">
          <input className="input" type="number" value={w} min={16} max={4096} onChange={(e) => setW(+e.target.value)} aria-label="Width" />
          <input className="input" type="number" value={h} min={16} max={4096} onChange={(e) => setH(+e.target.value)} aria-label="Height" />
        </div>
      )}
      <div className="grid2">
        <div className="field">
          <span className="label">Frame rate</span>
          <Segmented value={String(fps)} options={FPS_OPTIONS.map((f) => ({ value: String(f), label: String(f) }))} onChange={(v) => setFps(+v)} />
        </div>
        <div className="field">
          <label>Length (seconds)</label>
          <input className="input" type="number" min={0.1} step={0.5} value={seconds} onChange={(e) => setSeconds(+e.target.value)} />
        </div>
      </div>
      <div className="dim" style={{ fontSize: 12 }}>
        {w} × {h} · {fps} fps · {Math.round(seconds * fps)} frames
      </div>
    </Modal>
  );
}
