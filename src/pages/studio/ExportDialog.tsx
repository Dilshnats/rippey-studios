import { useRef, useState } from 'react';
import { Download, Film, FileArchive, Image, Images, Package } from 'lucide-react';
import { Modal, toast } from '@/components/ui/overlays';
import { Segmented } from '@/components/ui/kit';
import type { ProjectDoc } from '@/model/types';
import { exportGif, exportMp4, exportPngFrame, exportPngSequence, mp4Available } from '@/render/export';
import { exportBackup } from '@/storage/backup';
import { addAsset } from '@/storage/repo';
import { saveBlob, safeFileName } from '@/lib/download';
import { formatBytes } from '@/lib/time';

type Format = 'png' | 'seq' | 'gif' | 'mp4' | 'backup';

export default function ExportDialog(props: {
  doc: ProjectDoc;
  frame: number;
  range: { start: number; end: number } | null;
  onClose: () => void;
  beforeBackup?: () => Promise<void>;
}) {
  const { doc } = props;
  const [format, setFormat] = useState<Format>('mp4');
  const [scale, setScale] = useState(1);
  const [useRange, setUseRange] = useState(!!props.range);
  const [progress, setProgress] = useState<number | null>(null);
  // Finished videos are also kept in the Asset Library (Clips), so they can be found in the app.
  const [keepCopy, setKeepCopy] = useState(true);
  const canKeep = format === 'mp4' || format === 'gif';
  const abort = useRef<AbortController | null>(null);
  const r = useRange && props.range ? props.range : { start: 0, end: doc.durationFrames - 1 };
  const frames = r.end - r.start + 1;
  const name = safeFileName(doc.name);
  const effScale = format === 'gif' ? Math.min(scale, 640 / Math.max(doc.width, doc.height)) : scale;
  const outW = Math.round(doc.width * effScale);
  const outH = Math.round(doc.height * effScale);

  const run = async () => {
    abort.current = new AbortController();
    setProgress(0);
    const opts = { ...r, scale: effScale, onProgress: setProgress, signal: abort.current.signal };
    try {
      let blob: Blob;
      let file: string;
      if (format === 'png') {
        blob = await exportPngFrame(doc, props.frame, scale);
        file = `${name}_f${props.frame}.png`;
      } else if (format === 'seq') {
        blob = await exportPngSequence(doc, opts);
        file = `${name}_frames.zip`;
      } else if (format === 'gif') {
        blob = await exportGif(doc, opts);
        file = `${name}.gif`;
      } else if (format === 'mp4') {
        blob = await exportMp4(doc, opts);
        file = `${name}.mp4`;
      } else {
        await props.beforeBackup?.();
        blob = await exportBackup([doc.id]);
        file = `${name}.rippey.zip`;
      }
      saveBlob(blob, file);
      let kept = false;
      if (canKeep && keepCopy) {
        try {
          await addAsset(blob, file, { category: 'clips', tags: ['export', ...doc.tags], name: `${doc.name} (export)` });
          kept = true;
        } catch {
          toast('Saved the file, but could not keep a copy in Assets', 'error');
        }
      }
      toast(`Exported ${file} · ${formatBytes(blob.size)}${kept ? ' · copy in Assets → Clips' : ''}`);
      props.onClose();
    } catch (e) {
      if ((e as Error).name !== 'AbortError') toast((e as Error).message || 'Export failed', 'error');
      setProgress(null);
    }
  };

  const busy = progress !== null;
  return (
    <Modal
      title="Export"
      icon={<Download size={16} color="var(--accent)" />}
      onClose={() => {
        abort.current?.abort();
        props.onClose();
      }}
      width={480}
      footer={
        busy ? (
          <button className="btn" onClick={() => abort.current?.abort()}>
            Cancel
          </button>
        ) : (
          <>
            <button className="btn ghost" onClick={props.onClose}>
              Close
            </button>
            <button className="btn primary" onClick={run} disabled={format === 'mp4' && !mp4Available()}>
              <Download size={15} /> Export
            </button>
          </>
        )
      }
    >
      <div className="field">
        <Segmented
          value={format}
          onChange={setFormat}
          options={[
            { value: 'mp4', label: 'MP4', icon: Film, tip: 'H.264 video' },
            { value: 'gif', label: 'GIF', icon: Images, tip: 'Animated GIF (max 640 px)' },
            { value: 'seq', label: 'PNG frames', icon: FileArchive, tip: 'Every frame as PNG, zipped' },
            { value: 'png', label: 'PNG', icon: Image, tip: 'Current frame' },
            { value: 'backup', label: 'Backup', icon: Package, tip: 'Project + its images (.rippey.zip)' },
          ]}
        />
      </div>
      {format !== 'backup' && (
        <div className="grid2">
          <div className="field">
            <span className="label">Size</span>
            <select className="select" value={scale} onChange={(e) => setScale(+e.target.value)}>
              {[2, 1, 0.75, 0.5, 0.25].map((s) => (
                <option key={s} value={s}>
                  {Math.round(s * 100)}% · {Math.round(doc.width * s)}×{Math.round(doc.height * s)}
                </option>
              ))}
            </select>
          </div>
          {format !== 'png' && (
            <div className="field">
              <span className="label">Frames</span>
              <Segmented
                value={useRange ? 'range' : 'all'}
                onChange={(v) => setUseRange(v === 'range')}
                options={[
                  { value: 'all', label: 'All' },
                  ...(props.range ? [{ value: 'range' as const, label: `${props.range.start}–${props.range.end}`, tip: 'Selected range' }] : []),
                ]}
              />
            </div>
          )}
        </div>
      )}
      <div className="dim num" style={{ fontSize: 12 }}>
        {format === 'backup'
          ? 'Project file + images it uses'
          : format === 'png'
            ? `Frame ${props.frame} · ${Math.round(doc.width * scale)}×${Math.round(doc.height * scale)}`
            : `${frames} frames · ${(frames / doc.fps).toFixed(2)}s · ${doc.fps} fps · ${outW}×${outH}`}
      </div>
      {canKeep && (
        <label style={{ display: 'flex', gap: 8, alignItems: 'center', marginTop: 10, fontSize: 12.5, cursor: busy ? 'default' : 'pointer' }}>
          <input type="checkbox" checked={keepCopy} disabled={busy} onChange={(e) => setKeepCopy(e.target.checked)} />
          Keep a copy in Assets → Clips
        </label>
      )}
      {format === 'mp4' && !mp4Available() && (
        <div className="soon-box" style={{ marginTop: 10 }}>
          This browser can't encode video. Use Chrome or Edge.
        </div>
      )}
      {busy && (
        <div style={{ marginTop: 14 }}>
          <div className="progress">
            <div style={{ width: `${Math.round((progress ?? 0) * 100)}%` }} />
          </div>
          <div className="dim num" style={{ fontSize: 11.5, marginTop: 4 }}>
            {Math.round((progress ?? 0) * 100)}%
          </div>
        </div>
      )}
    </Modal>
  );
}
