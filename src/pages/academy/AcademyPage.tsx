import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  Circle,
  ExternalLink,
  GraduationCap,
  ImageIcon,
  Link2,
  NotebookPen,
  Plus,
  Search,
  Trash,
  Video,
  Pencil,
  type LucideIcon,
} from 'lucide-react';
import { Empty, IconButton, PageHeader, Segmented, TagInput, Thumb, pickFiles } from '@/components/ui/kit';
import { Modal, askConfirm, openMenu } from '@/components/ui/overlays';
import { NamedIcon, TOPIC_ICON_CHOICES } from '@/components/ui/iconMap';
import { useLive } from '@/storage/hooks';
import { addAsset, get, getAssetBlob, list, listAssets, put, remove } from '@/storage/repo';
import type { AcademyItem, AcademyItemKind, AcademyTopic } from '@/model/types';
import { uid } from '@/lib/id';

const KIND_ICON: Record<AcademyItemKind, LucideIcon> = { note: NotebookPen, link: Link2, image: ImageIcon, video: Video };
const COLORS = ['#ff5c9e', '#f59e0b', '#34d399', '#60a5fa', '#a78bfa', '#f472b6', '#22d3ee', '#fbbf24', '#fb7185', '#4ade80', '#f97316'];

function host(url?: string) {
  try {
    return url ? new URL(url).hostname.replace(/^www\./, '') : '';
  } catch {
    return '';
  }
}

function ItemDialog(props: { topicId: string; item?: AcademyItem; onClose: () => void }) {
  const it = props.item;
  const [kind, setKind] = useState<AcademyItemKind>(it?.kind ?? 'note');
  const [title, setTitle] = useState(it?.title ?? '');
  const [url, setUrl] = useState(it?.url ?? '');
  const [body, setBody] = useState(it?.body ?? '');
  const [tags, setTags] = useState<string[]>(it?.tags ?? []);
  const [assetId, setAssetId] = useState<string | undefined>(it?.assetId);
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (!assetId) return;
    let u: string | undefined;
    getAssetBlob(assetId).then((b) => b && setPreview((u = URL.createObjectURL(b))));
    return () => {
      if (u) URL.revokeObjectURL(u);
    };
  }, [assetId]);
  const validUrl = !url || /^https?:\/\//i.test(url);
  const save = async () => {
    const item: AcademyItem = {
      id: it?.id ?? uid('ai'),
      topicId: props.topicId,
      kind,
      title: title.trim() || (kind === 'link' || kind === 'video' ? host(url) : 'Untitled'),
      body,
      url: kind === 'link' || kind === 'video' ? url.trim() : undefined,
      assetId: kind === 'image' ? assetId : undefined,
      done: it?.done ?? false,
      tags,
      createdAt: it?.createdAt ?? Date.now(),
    };
    await put('academyItems', item);
    props.onClose();
  };
  return (
    <Modal
      title={it ? 'Edit' : 'Add to topic'}
      onClose={props.onClose}
      width={520}
      footer={
        <>
          <button className="btn ghost" onClick={props.onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!validUrl || (kind === 'image' && !assetId)}>
            Save
          </button>
        </>
      }
    >
      <div className="field">
        <Segmented
          value={kind}
          onChange={setKind}
          options={[
            { value: 'note', label: 'Note', icon: NotebookPen },
            { value: 'link', label: 'Tutorial link', icon: Link2 },
            { value: 'video', label: 'Video link', icon: Video },
            { value: 'image', label: 'Reference image', icon: ImageIcon },
          ]}
        />
      </div>
      <div className="field">
        <label>Title</label>
        <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      {(kind === 'link' || kind === 'video') && (
        <div className="field">
          <label>URL</label>
          <input className="input" placeholder="https://" value={url} onChange={(e) => setUrl(e.target.value)} style={validUrl ? undefined : { borderColor: 'var(--danger)' }} />
        </div>
      )}
      {kind === 'image' && (
        <div className="field">
          <button
            className="card"
            style={{ padding: 0, maxWidth: 220 }}
            onClick={async () => {
              const [f] = await pickFiles('image/*');
              if (f) setAssetId((await addAsset(f, f.name, { category: 'images', tags: ['academy'] })).id);
            }}
          >
            <Thumb src={preview} aspect={4 / 3} icon={ImageIcon} />
          </button>
        </div>
      )}
      <div className="field">
        <label>Notes</label>
        <textarea className="textarea" value={body} onChange={(e) => setBody(e.target.value)} style={{ minHeight: 110 }} />
      </div>
      <div className="field">
        <label>Tags</label>
        <TagInput tags={tags} onChange={setTags} />
      </div>
    </Modal>
  );
}

function TopicDialog({ onClose, topic }: { onClose: () => void; topic?: AcademyTopic }) {
  const [title, setTitle] = useState(topic?.title ?? '');
  const [icon, setIcon] = useState(topic?.icon ?? 'BookBookmark');
  const [color, setColor] = useState(topic?.color ?? COLORS[0]);
  const save = async () => {
    const all = await list<AcademyTopic>('academyTopics');
    await put('academyTopics', { id: topic?.id ?? uid('at'), title: title.trim() || 'Topic', icon, color, order: topic?.order ?? all.length, builtIn: topic?.builtIn ?? false });
    onClose();
  };
  return (
    <Modal
      title={topic ? 'Edit topic' : 'New topic'}
      onClose={onClose}
      width={420}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={save} disabled={!title.trim()}>
            Save
          </button>
        </>
      }
    >
      <div className="field">
        <label>Title</label>
        <input className="input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} />
      </div>
      <div className="field">
        <span className="label">Icon</span>
        <div className="btn-row">
          {TOPIC_ICON_CHOICES.map((n) => (
            <button key={n} className={`ibtn ${icon === n ? 'active' : ''}`} onClick={() => setIcon(n)}>
              <NamedIcon name={n} />
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="label">Color</span>
        <div className="btn-row">
          {COLORS.map((c) => (
            <button key={c} className="swatch" style={{ background: c, outline: c === color ? '2px solid #fff' : undefined }} onClick={() => setColor(c)} aria-label={c} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

function TopicView({ id }: { id: string }) {
  const nav = useNavigate();
  const topic = useLive(['academyTopics'], () => get<AcademyTopic>('academyTopics', id), [id]);
  const items = useLive(['academyItems'], async () => (await list<AcademyItem>('academyItems')).filter((i) => i.topicId === id).sort((a, b) => a.createdAt - b.createdAt), [id]);
  const assets = useLive(['assets'], listAssets);
  const thumbs = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a.thumbnail])), [assets]);
  const [filter, setFilter] = useState<'all' | AcademyItemKind>('all');
  const [editing, setEditing] = useState<AcademyItem | 'new' | null>(null);
  const [editTopic, setEditTopic] = useState(false);
  if (!topic) return null;
  const shown = (items ?? []).filter((i) => filter === 'all' || i.kind === filter);
  const done = (items ?? []).filter((i) => i.done).length;

  return (
    <div className="page">
      <header className="page-head">
        <IconButton icon={ArrowLeft} tip="All topics" onClick={() => nav('/academy')} />
        <span style={{ width: 28, height: 28, borderRadius: 8, display: 'grid', placeItems: 'center', background: `${topic.color}22`, color: topic.color }}>
          <NamedIcon name={topic.icon} />
        </span>
        <h1>{topic.title}</h1>
        <span className="dim num" style={{ fontSize: 12 }}>
          {done}/{items?.length ?? 0}
        </span>
        <IconButton icon={Pencil} size="sm" tip="Edit topic" onClick={() => setEditTopic(true)} />
        <div className="grow" />
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'all', label: 'All' },
            { value: 'note', icon: NotebookPen, tip: 'Notes' },
            { value: 'link', icon: Link2, tip: 'Tutorials' },
            { value: 'video', icon: Video, tip: 'Videos' },
            { value: 'image', icon: ImageIcon, tip: 'Reference images' },
          ]}
        />
        <button className="btn primary" onClick={() => setEditing('new')}>
          <Plus size={15} /> Add
        </button>
      </header>
      <div className="page-body">
        {items && shown.length === 0 && <Empty icon={GraduationCap} label="Nothing saved here yet" />}
        <div className="grid" style={{ ['--card' as string]: '220px' }}>
          {shown.map((it) => {
            const Icon = KIND_ICON[it.kind];
            const open = () => {
              if ((it.kind === 'link' || it.kind === 'video') && it.url) window.open(it.url, '_blank', 'noopener,noreferrer');
              else setEditing(it);
            };
            return (
              <div
                key={it.id}
                className="card"
                onClick={open}
                onContextMenu={(e) => {
                  e.preventDefault();
                  openMenu({ x: e.clientX, y: e.clientY }, [
                    { label: 'Edit', icon: <Pencil size={14} />, onClick: () => setEditing(it) },
                    { label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: async () => (await askConfirm(`Delete "${it.title}"?`, { ok: 'Delete', danger: true })) && remove('academyItems', it.id) },
                  ]);
                }}
                style={{ opacity: it.done ? 0.6 : 1 }}
              >
                {it.kind === 'image' ? (
                  <Thumb src={it.assetId ? thumbs.get(it.assetId) : undefined} aspect={16 / 10} icon={ImageIcon} cover />
                ) : (
                  <div style={{ padding: '14px 14px 4px', minHeight: 92 }}>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: topic.color, marginBottom: 6 }}>
                      <Icon size={15} />
                      {it.url && <span className="dim" style={{ fontSize: 11 }}>{host(it.url)}</span>}
                      {it.url && <ExternalLink size={11} color="var(--text-2)" />}
                    </div>
                    <div className="muted" style={{ fontSize: 12, display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                      {it.body}
                    </div>
                  </div>
                )}
                <div className="card-foot">
                  <span className="card-title">{it.title}</span>
                  <button
                    className="ibtn sm"
                    data-tip={it.done ? 'Mark not done' : 'Mark done'}
                    onClick={(e) => {
                      e.stopPropagation();
                      put('academyItems', { ...it, done: !it.done });
                    }}
                  >
                    {it.done ? <CheckCircle2 size={16} color="var(--ok)" /> : <Circle size={16} />}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      {editing && <ItemDialog topicId={id} item={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} />}
      {editTopic && <TopicDialog topic={topic} onClose={() => setEditTopic(false)} />}
    </div>
  );
}

export default function AcademyPage() {
  const { topicId } = useParams();
  const nav = useNavigate();
  const topics = useLive(['academyTopics'], () => list<AcademyTopic>('academyTopics'));
  const items = useLive(['academyItems'], () => list<AcademyItem>('academyItems'));
  const [q, setQ] = useState('');
  const [newTopic, setNewTopic] = useState(false);
  if (topicId) return <TopicView id={topicId} />;
  const sorted = [...(topics ?? [])].sort((a, b) => a.order - b.order);
  const stats = (id: string) => {
    const list = (items ?? []).filter((i) => i.topicId === id);
    return { total: list.length, done: list.filter((i) => i.done).length };
  };
  const results = q ? (items ?? []).filter((i) => (i.title + ' ' + i.body + ' ' + i.tags.join(' ')).toLowerCase().includes(q.toLowerCase())) : [];

  return (
    <div className="page">
      <PageHeader icon={GraduationCap} title="Academy">
        <div className="search">
          <Search size={14} />
          <input className="input" placeholder="Search notes & links" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn primary" onClick={() => setNewTopic(true)}>
          <Plus size={15} /> Topic
        </button>
      </PageHeader>
      <div className="page-body">
        {q ? (
          results.length ? (
            <div style={{ display: 'grid', gap: 6, maxWidth: 760 }}>
              {results.map((i) => {
                const t = topics?.find((x) => x.id === i.topicId);
                const Icon = KIND_ICON[i.kind];
                return (
                  <button key={i.id} className="nav-item" style={{ height: 36 }} onClick={() => nav(`/academy/${i.topicId}`)}>
                    <Icon size={15} />
                    <span className="t">{i.title}</span>
                    <span className="count">{t?.title}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <Empty icon={Search} label="No matches" />
          )
        ) : (
          <div className="grid" style={{ ['--card' as string]: '210px' }}>
            {sorted.map((t) => {
              const s = stats(t.id);
              return (
                <div key={t.id} className="card" onClick={() => nav(`/academy/${t.id}`)} style={{ padding: 14 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 14 }}>
                    <span style={{ width: 40, height: 40, borderRadius: 11, display: 'grid', placeItems: 'center', background: `${t.color}22`, color: t.color }}>
                      <NamedIcon name={t.icon} size={20} />
                    </span>
                    <span style={{ fontWeight: 650, flex: 1 }}>{t.title}</span>
                  </div>
                  <div className="progress" data-tip={`${s.done} of ${s.total} done`}>
                    <div style={{ width: s.total ? `${(s.done / s.total) * 100}%` : '0%', background: t.color }} />
                  </div>
                  <div className="dim num" style={{ fontSize: 11.5, marginTop: 6 }}>
                    {s.total ? `${s.done}/${s.total}` : '—'}
                  </div>
                </div>
              );
            })}
            <button className="new-card" onClick={() => setNewTopic(true)} data-tip="New topic">
              <Plus size={26} />
            </button>
          </div>
        )}
      </div>
      {newTopic && <TopicDialog onClose={() => setNewTopic(false)} />}
    </div>
  );
}
