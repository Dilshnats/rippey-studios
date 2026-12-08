import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Crown, Lightbulb, Megaphone, Plus, Target, Trash, Pencil } from 'lucide-react';
import { Empty, IconButton, PageHeader, Segmented } from '@/components/ui/kit';
import { Modal, askConfirm, askText } from '@/components/ui/overlays';
import { NamedIcon } from '@/components/ui/iconMap';
import { ProjectCard } from '@/pages/projects/ProjectsPage';
import { useLive } from '@/storage/hooks';
import { list, listProjects, put, remove, saveProject } from '@/storage/repo';
import { MARKETING_PRESETS, newProject } from '@/model/defaults';
import type { MarketingEntry, MarketingEntryKind, ProjectMeta } from '@/model/types';
import { uid } from '@/lib/id';
import { ChessEditDialog } from '@/features/chess/ChessEditDialog';

const PRESET_IDS = new Set(MARKETING_PRESETS.map((p) => p.id));
const METRICS = ['views', 'likes', 'shares', 'clicks', 'sales'] as const;
type Metric = (typeof METRICS)[number];
const PLATFORMS = ['TikTok', 'Instagram', 'YouTube', 'Pinterest', 'Facebook', 'Etsy', 'Amazon', 'Other'];

function ratio(w: number, h: number) {
  const g = (a: number, b: number): number => (b ? g(b, a % b) : a);
  const d = g(w, h);
  return `${w / d}:${h / d}`;
}

function EntryDialog(props: { kind: MarketingEntryKind; entry?: MarketingEntry; ads: ProjectMeta[]; onClose: () => void }) {
  const e = props.entry;
  const [title, setTitle] = useState(e?.title ?? '');
  const [body, setBody] = useState(e?.body ?? '');
  const [platform, setPlatform] = useState(e?.platform ?? '');
  const [projectId, setProjectId] = useState(e?.projectId ?? '');
  const [date, setDate] = useState(e?.date ?? new Date().toISOString().slice(0, 10));
  const [metrics, setMetrics] = useState<Partial<Record<Metric, string>>>(
    Object.fromEntries(METRICS.map((m) => [m, e?.metrics?.[m] != null ? String(e.metrics[m]) : ''])),
  );
  const isResult = props.kind === 'result';
  const save = async () => {
    const m: MarketingEntry['metrics'] = {};
    for (const k of METRICS) {
      const v = parseFloat(metrics[k] ?? '');
      if (Number.isFinite(v)) m[k] = v;
    }
    await put('marketing', {
      id: e?.id ?? uid('mk'),
      kind: props.kind,
      title: title.trim() || 'Untitled',
      body,
      platform: platform || undefined,
      projectId: projectId || undefined,
      metrics: isResult ? m : undefined,
      date,
      createdAt: e?.createdAt ?? Date.now(),
    } satisfies MarketingEntry);
    props.onClose();
  };
  return (
    <Modal
      title={`${e ? 'Edit' : 'New'} ${props.kind}`}
      onClose={props.onClose}
      width={520}
      footer={
        <>
          <button className="btn ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!title.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="field">
        <label>{isResult ? 'Ad / post' : 'Title'}</label>
        <input className="input" autoFocus value={title} onChange={(ev) => setTitle(ev.target.value)} />
      </div>
      <div className="grid2">
        <div className="field">
          <label>Platform</label>
          <select className="select" value={platform} onChange={(ev) => setPlatform(ev.target.value)}>
            <option value="">—</option>
            {PLATFORMS.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Date</label>
          <input className="input" type="date" value={date} onChange={(ev) => setDate(ev.target.value)} />
        </div>
      </div>
      {isResult && (
        <>
          <div className="field">
            <label>Project</label>
            <select className="select" value={projectId} onChange={(ev) => setProjectId(ev.target.value)}>
              <option value="">—</option>
              {props.ads.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <span className="label">Numbers (as reported by the platform)</span>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
              {METRICS.map((m) => (
                <label key={m} style={{ display: 'grid', gap: 3, fontSize: 11, color: 'var(--text-2)', textTransform: 'capitalize' }}>
                  {m}
                  <input className="input num" inputMode="numeric" value={metrics[m] ?? ''} onChange={(ev) => setMetrics({ ...metrics, [m]: ev.target.value })} />
                </label>
              ))}
            </div>
          </div>
        </>
      )}
      <div className="field">
        <label>Notes</label>
        <textarea className="textarea" value={body} onChange={(ev) => setBody(ev.target.value)} style={{ minHeight: 100 }} />
      </div>
    </Modal>
  );
}

export default function MarketingPage() {
  const nav = useNavigate();
  const projects = useLive(['projectIndex'], listProjects);
  const entries = useLive(['marketing'], () => list<MarketingEntry>('marketing'));
  const [tab, setTab] = useState<MarketingEntryKind>('strategy');
  const [editing, setEditing] = useState<MarketingEntry | 'new' | null>(null);
  const [chess, setChess] = useState(false);

  const ads = (projects ?? []).filter((p) => (p.preset && PRESET_IDS.has(p.preset)) || p.tags.includes('ad'));
  const shown = (entries ?? []).filter((e) => e.kind === tab).sort((a, b) => b.date.localeCompare(a.date) || b.createdAt - a.createdAt);
  const counts = (k: MarketingEntryKind) => (entries ?? []).filter((e) => e.kind === k).length;

  const create = async (presetId: string) => {
    const p = MARKETING_PRESETS.find((x) => x.id === presetId)!;
    const name = await askText('Ad name', `${p.label} ad`, 'Create');
    if (!name) return;
    const doc = newProject({ name, width: p.width, height: p.height, fps: p.fps, seconds: p.seconds, preset: p.id, tags: ['ad'] });
    await saveProject(doc);
    nav(`/studio/${doc.id}`);
  };

  return (
    <div className="page">
      <PageHeader icon={Megaphone} title="Marketing" />
      <div className="page-body" style={{ display: 'grid', gap: 22, alignContent: 'start' }}>
        <section>
          <div className="section-label">New ad</div>
          <div className="grid" style={{ ['--card' as string]: '150px' }}>
            {MARKETING_PRESETS.map((p) => {
              const portrait = p.height > p.width;
              return (
                <button key={p.id} className="card" style={{ padding: 12, textAlign: 'left' }} onClick={() => create(p.id)} data-tip={`${p.width}×${p.height} · ${p.fps} fps · ${p.seconds}s`}>
                  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 52 }}>
                    <span
                      style={{
                        width: portrait ? 28 : p.width === p.height ? 40 : 50,
                        height: portrait ? 50 : p.width === p.height ? 40 : 28,
                        borderRadius: 6,
                        border: `2px solid ${p.color}`,
                        display: 'grid',
                        placeItems: 'center',
                        color: p.color,
                        background: `${p.color}18`,
                      }}
                    >
                      <NamedIcon name={p.icon} size={16} />
                    </span>
                    <span className="dim num" style={{ fontSize: 11 }}>
                      {ratio(p.width, p.height)} · {p.seconds}s
                    </span>
                  </div>
                  <div style={{ fontWeight: 600, marginTop: 10, fontSize: 13 }}>{p.label}</div>
                </button>
              );
            })}
            <button className="card" style={{ padding: 12, textAlign: 'left' }} onClick={() => setChess(true)} data-tip="Famous sacrifice games with move effects and an original beat">
              <div style={{ display: 'flex', alignItems: 'flex-end', gap: 10, height: 52 }}>
                <span
                  style={{
                    width: 28,
                    height: 50,
                    borderRadius: 6,
                    border: '2px solid #4B7399',
                    display: 'grid',
                    placeItems: 'center',
                    color: '#EAE9D2',
                    background: '#4B739955',
                  }}
                >
                  <Crown size={16} />
                </span>
                <span className="dim num" style={{ fontSize: 11 }}>
                  9:16 · generated
                </span>
              </div>
              <div style={{ fontWeight: 600, marginTop: 10, fontSize: 13 }}>Chess edit</div>
            </button>
          </div>
        </section>

        <section>
          <div className="section-label">
            Ads <span className="dim num">{ads.length}</span>
          </div>
          {projects && !ads.length ? (
            <div className="dim" style={{ fontSize: 12 }}>
              —
            </div>
          ) : (
            <div className="grid" style={{ ['--card' as string]: '170px' }}>
              {ads.map((p) => (
                <ProjectCard key={p.id} p={p} onOpen={() => nav(`/studio/${p.id}`)} />
              ))}
            </div>
          )}
        </section>

        <section>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div className="section-label" style={{ margin: 0 }}>
              Playbook
            </div>
            <Segmented
              value={tab}
              onChange={setTab}
              options={[
                { value: 'strategy', label: `Strategies ${counts('strategy')}`, icon: Target },
                { value: 'principle', label: `Principles ${counts('principle')}`, icon: Lightbulb },
                { value: 'result', label: `Results ${counts('result')}`, icon: BarChart3 },
              ]}
            />
            <div className="grow" />
            <button className="btn primary sm" onClick={() => setEditing('new')}>
              <Plus size={14} /> Add
            </button>
          </div>
          {entries && !shown.length && <Empty icon={tab === 'result' ? BarChart3 : tab === 'principle' ? Lightbulb : Target} label="Nothing saved yet" />}
          {tab === 'result' && shown.length > 0 && (
            <table className="table">
              <thead>
                <tr>
                  <th>Ad</th>
                  <th>Platform</th>
                  <th>Date</th>
                  {METRICS.map((m) => (
                    <th key={m} className="num" style={{ textTransform: 'capitalize' }}>
                      {m}
                    </th>
                  ))}
                  <th />
                </tr>
              </thead>
              <tbody>
                {shown.map((e) => (
                  <tr key={e.id} onClick={() => setEditing(e)} data-tip={e.body || undefined}>
                    <td>{e.title}</td>
                    <td className="dim">{e.platform ?? '—'}</td>
                    <td className="dim num">{e.date}</td>
                    {METRICS.map((m) => (
                      <td key={m} className="num">
                        {e.metrics?.[m] != null ? e.metrics[m]!.toLocaleString() : '—'}
                      </td>
                    ))}
                    <td style={{ width: 30 }}>
                      <IconButton
                        icon={Trash}
                        size="xs"
                        tip="Delete"
                        onClick={async (ev) => {
                          ev.stopPropagation();
                          if (await askConfirm(`Delete "${e.title}"?`, { ok: 'Delete', danger: true })) remove('marketing', e.id);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {tab !== 'result' && shown.length > 0 && (
            <div className="grid" style={{ ['--card' as string]: '240px' }}>
              {shown.map((e) => (
                <div key={e.id} className="card" style={{ padding: 12 }} onClick={() => setEditing(e)}>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontWeight: 600, flex: 1 }}>{e.title}</span>
                    {e.platform && <span className="badge">{e.platform}</span>}
                    <IconButton icon={Pencil} size="xs" tip="Edit" onClick={(ev) => (ev.stopPropagation(), setEditing(e))} />
                    <IconButton
                      icon={Trash}
                      size="xs"
                      tip="Delete"
                      onClick={async (ev) => {
                        ev.stopPropagation();
                        if (await askConfirm(`Delete "${e.title}"?`, { ok: 'Delete', danger: true })) remove('marketing', e.id);
                      }}
                    />
                  </div>
                  <div className="muted" style={{ fontSize: 12, display: '-webkit-box', WebkitLineClamp: 4, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                    {e.body}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
      {chess && <ChessEditDialog onClose={() => setChess(false)} />}
      {editing && <EntryDialog kind={editing === 'new' ? tab : editing.kind} entry={editing === 'new' ? undefined : editing} ads={ads} onClose={() => setEditing(null)} />}
    </div>
  );
}
