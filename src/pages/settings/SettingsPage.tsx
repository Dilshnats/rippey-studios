import { useEffect, useState } from 'react';
import { Bot, Cloud, Cpu, Database, Download, HardDrive, Keyboard, Settings, ShieldCheck, Upload } from 'lucide-react';
import { FileButton, PageHeader, SoonBadge } from '@/components/ui/kit';
import { toast } from '@/components/ui/overlays';
import { NamedIcon } from '@/components/ui/iconMap';
import { exportBackup, importBackup } from '@/storage/backup';
import { useLive } from '@/storage/hooks';
import { list, listAssets, listProjects } from '@/storage/repo';
import { CAPABILITY_INFO, type AiCapability } from '@/ai/types';
import { listProviders } from '@/ai/registry';
import { fetchComfyStatus, type ComfyStatus } from '@/ai/comfyLocal';
import { saveBlob } from '@/lib/download';
import { formatBytes } from '@/lib/time';

const SHORTCUTS: [string, string][] = [
  ['Play / pause', 'Space'],
  ['Undo / redo', 'Ctrl Z / Ctrl Shift Z'],
  ['Prev / next frame', '← →'],
  ['Prev / next keyframe', 'Shift ← →'],
  ['Start / end', 'Home / End'],
  ['Add / remove key', 'K'],
  ['Select / Hand', 'V / H'],
  ['Pencil / Brush / Eraser', 'P / B / E'],
  ['Rect / Ellipse / Triangle / Line', 'R / O / T / L'],
  ['Brush size', '[ ]'],
  ['Duplicate', 'Ctrl D'],
  ['Import image', 'Ctrl I'],
  ['Delete', 'Del'],
  ['Nudge', 'Alt + arrows'],
  ['Fit view', '0'],
  ['Pan', 'Space drag / middle drag'],
  ['Zoom', 'Wheel'],
];

function StoragePanel() {
  const [est, setEst] = useState<{ usage: number; quota: number }>();
  const [persisted, setPersisted] = useState<boolean>();
  const refresh = async () => {
    if (navigator.storage?.estimate) {
      const e = await navigator.storage.estimate();
      setEst({ usage: e.usage ?? 0, quota: e.quota ?? 0 });
    }
    if (navigator.storage?.persisted) setPersisted(await navigator.storage.persisted());
  };
  useEffect(() => {
    refresh();
  }, []);
  const counts = useLive(['projectIndex', 'assets', 'characters', 'storyboards'], async () => ({
    projects: (await listProjects()).length,
    assets: (await listAssets()).length,
    characters: (await list('characters')).length,
    storyboards: (await list('storyboards')).length,
  }));
  const pct = est && est.quota ? Math.min(100, (est.usage / est.quota) * 100) : 0;
  return (
    <div className="panel">
      <h2>
        <HardDrive size={15} /> Storage <span className="badge ok">This browser</span>
      </h2>
      <div className="meter" data-tip={est ? `${pct.toFixed(2)}% of the browser's allowance` : undefined}>
        <div style={{ width: `${Math.max(pct, 0.5)}%` }} />
      </div>
      <div className="dim num" style={{ fontSize: 12, marginTop: 6 }}>
        {est ? `${formatBytes(est.usage)} / ${formatBytes(est.quota)}` : '—'}
      </div>
      <div style={{ display: 'flex', gap: 18, marginTop: 12, fontSize: 12 }}>
        {counts &&
          Object.entries(counts).map(([k, v]) => (
            <div key={k}>
              <div className="num" style={{ fontSize: 18, fontWeight: 650 }}>
                {v}
              </div>
              <div className="dim" style={{ textTransform: 'capitalize' }}>
                {k}
              </div>
            </div>
          ))}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 14 }}>
        <ShieldCheck size={15} color={persisted ? 'var(--ok)' : 'var(--text-2)'} />
        <span style={{ fontSize: 12.5 }} data-tip="Persistent storage asks the browser not to clear this data when disk space runs low">
          {persisted ? 'Protected from automatic clearing' : 'Browser may clear data when disk is low'}
        </span>
        {!persisted && navigator.storage?.persist && (
          <button
            className="btn sm"
            onClick={async () => {
              const ok = await navigator.storage.persist();
              toast(ok ? 'Storage protected' : 'Browser declined; keep backups', ok ? 'ok' : 'info');
              refresh();
            }}
          >
            Protect
          </button>
        )}
      </div>
    </div>
  );
}

function BackupPanel() {
  const [busy, setBusy] = useState(false);
  return (
    <div className="panel">
      <h2>
        <Database size={15} /> Backup
      </h2>
      <div className="btn-row">
        <button
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            setBusy(true);
            try {
              const blob = await exportBackup();
              saveBlob(blob, `rippey-studios-backup-${new Date().toISOString().slice(0, 10)}.zip`);
              toast(`Backup saved · ${formatBytes(blob.size)}`);
            } catch (err) {
              toast(`Backup failed: ${(err as Error).message}`, 'error');
            } finally {
              setBusy(false);
            }
          }}
          data-tip="Everything: projects, versions, assets, characters, storyboards, academy, marketing"
        >
          <Download size={15} /> Download full backup
        </button>
        <FileButton
          accept=".zip,application/zip"
          tip="Merge a backup into this browser (same items are replaced)"
          onFiles={async ([f]) => {
            setBusy(true);
            try {
              const s = await importBackup(f);
              toast(`Restored ${s.projects} projects · ${s.assets} assets · ${s.characters} characters · ${s.storyboards} storyboards`);
            } catch (err) {
              toast(`Import failed: ${(err as Error).message}`, 'error');
            } finally {
              setBusy(false);
            }
          }}
        >
          <Upload size={15} /> Restore backup
        </FileButton>
      </div>
    </div>
  );
}

function AiPanel() {
  const providers = listProviders();
  return (
    <div className="panel">
      <h2>
        <Bot size={15} /> AI generation{' '}
        {providers.length ? <span className="badge ok">{providers.length} connected</span> : <span className="badge off">No provider connected</span>}
      </h2>
      <div className="keys">
        {(Object.keys(CAPABILITY_INFO) as AiCapability[]).map((c) => {
          const p = providers.find((x) => x.capabilities.includes(c));
          return (
            <div key={c} data-tip={CAPABILITY_INFO[c].tip}>
              <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                <NamedIcon name={CAPABILITY_INFO[c].icon} size={14} />
                {CAPABILITY_INFO[c].label}
              </span>
              <span className="dim">{p ? p.name : '—'}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const COMFY_LABEL = { running: 'Running', offline: 'Not running', unavailable: 'Studio PC only' } as const;

/** ComfyUI on the studio PC (pipeline/genvideo): real status from the dev server, checked every 5 s. */
function LocalGenPanel() {
  const [s, setS] = useState<ComfyStatus | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    let timer = 0;
    const load = async () => {
      try {
        const next = await fetchComfyStatus(ctl.signal);
        setS(next);
        if (next.state !== 'unavailable') timer = window.setTimeout(() => void load(), 5000);
      } catch {
        // aborted on unmount
      }
    };
    void load();
    return () => {
      ctl.abort();
      window.clearTimeout(timer);
    };
  }, []);
  const up = s?.state === 'running';
  return (
    <div className="panel">
      <h2>
        <Cpu size={15} /> Local video models {s && <span className={`badge ${up ? 'ok' : 'off'}`}>{COMFY_LABEL[s.state]}</span>}
      </h2>
      <div className="keys">
        <div data-tip="Runs on this PC's GPU, free">
          <span>ComfyUI</span>
          <span className="dim">{s?.version ?? '—'}</span>
        </div>
        {s?.gpu && (
          <div>
            <span>GPU</span>
            <span className="dim">
              {s.gpu}
              {s.vramTotalGb ? ` · ${s.vramFreeGb ?? '?'} of ${s.vramTotalGb} GB free` : ''}
            </span>
          </div>
        )}
        {(s?.models ?? []).map((m) => (
          <div key={m.file} data-tip={m.file}>
            <span>{m.label}</span>
            <span className="dim">{up ? (m.present ? 'Installed' : 'Missing') : '—'}</span>
          </div>
        ))}
        {up && (
          <div>
            <span>Queue</span>
            <span className="dim">
              {s.running ? 'Generating' : 'Idle'}
              {s.pending ? ` · ${s.pending} waiting` : ''}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SettingsPage() {
  return (
    <div className="page">
      <PageHeader icon={Settings} title="Settings" />
      <div className="page-body">
        <div className="settings">
          <StoragePanel />
          <BackupPanel />
          <AiPanel />
          <LocalGenPanel />
          <div className="panel">
            <h2>
              <Cloud size={15} /> Cloud sync <SoonBadge />
            </h2>
            <div className="dim" style={{ fontSize: 12 }}>
              Local only · storage layer is ready for a cloud backend
            </div>
          </div>
          <div className="panel">
            <h2>
              <Keyboard size={15} /> Shortcuts
            </h2>
            <div className="keys">
              {SHORTCUTS.map(([a, k]) => (
                <div key={a}>
                  <span>{a}</span>
                  <kbd>{k}</kbd>
                </div>
              ))}
            </div>
          </div>
          <div className="dim" style={{ fontSize: 11.5, padding: '0 4px' }}>
            Rippey Studios · v0.1.0
          </div>
        </div>
      </div>
    </div>
  );
}
