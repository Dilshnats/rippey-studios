import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ArrowRightLeft,
  Camera,
  Clapperboard,
  Copy,
  Ellipsis,
  ImagePlus,
  Images,
  MessageSquare,
  Play,
  Plus,
  Send,
  StickyNote,
  Timer,
  Trash,
  Users,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { StoreApi } from 'zustand';
import { Empty, IconButton, PageHeader, Segmented, Thumb, pickFiles, useFileDrop } from '@/components/ui/kit';
import { Modal, askConfirm, askText, openMenu, toast } from '@/components/ui/overlays';
import { useLive } from '@/storage/hooks';
import { addAsset, get, list, put, remove, saveProject } from '@/storage/repo';
import type { CameraMove, Scene, ShotType, Storyboard, StoryboardPanel, Transition } from '@/model/types';
import { CAMERA_LABELS, SHOT_LABELS, SIZE_PRESETS, newPanel } from '@/model/defaults';
import { clonePanel, newStoryboard, panelWithPhoto, storyboardToProject, totalSeconds } from '@/model/storyboard';
import { EditorContext, createEditorStore, type EditorState } from '@/state/editor';
import { sceneThumbnail } from '@/render/renderer';
import { relativeTime } from '@/lib/time';
import { cleanPaperSketch } from '@/lib/media';
import EditorStage from '../studio/EditorStage';
import Toolbar from '../studio/Toolbar';
import PropertiesPanel from '../studio/PropertiesPanel';
import LayersPanel from '../studio/LayersPanel';
import InsertDialog from '../studio/InsertDialog';
import { useEditorShortcuts } from '../studio/hooks';
import { importImageFiles } from '../studio/actions';
import { AspectGlyph } from '../projects/NewProjectDialog';
import Animatic from './Animatic';

function NewStoryboardDialog({ onClose, onCreate }: { onClose: () => void; onCreate: (sb: Storyboard) => void }) {
  const [name, setName] = useState('New storyboard');
  const [preset, setPreset] = useState('16x9');
  const p = SIZE_PRESETS.find((x) => x.id === preset)!;
  return (
    <Modal
      title="New storyboard"
      icon={<Clapperboard size={16} color="var(--accent)" />}
      onClose={onClose}
      width={460}
      footer={
        <>
          <button className="btn ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn primary" onClick={() => onCreate(newStoryboard(name.trim() || 'Storyboard', p.width, p.height))}>
            Create
          </button>
        </>
      }
    >
      <div className="field">
        <label>Name</label>
        <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} onFocus={(e) => e.target.select()} />
      </div>
      <div className="grid" style={{ ['--card' as string]: '84px', gap: 8 }}>
        {SIZE_PRESETS.slice(0, 5).map((s) => (
          <button key={s.id} className={`card ${preset === s.id ? 'selected' : ''}`} style={{ padding: '10px 4px 8px', display: 'grid', placeItems: 'center', gap: 6, background: 'var(--bg-1)' }} onClick={() => setPreset(s.id)}>
            <AspectGlyph w={s.width} h={s.height} color={preset === s.id ? 'var(--accent)' : undefined} />
            <span style={{ fontSize: 11.5 }}>{s.label}</span>
          </button>
        ))}
      </div>
    </Modal>
  );
}

function StoryboardList() {
  const nav = useNavigate();
  const boards = useLive(['storyboards'], () => list<Storyboard>('storyboards'));
  const [creating, setCreating] = useState(false);
  const sorted = [...(boards ?? [])].sort((a, b) => b.updatedAt - a.updatedAt);
  const create = async (sb: Storyboard) => {
    await put('storyboards', sb);
    nav(`/storyboards/${sb.id}`);
  };
  const fromPhotos = async () => {
    const files = await pickFiles('image/*', true);
    if (!files.length) return;
    const sb = newStoryboard('Photo storyboard', 1920, 1080);
    sb.panels = [];
    for (const f of files) {
      const a = await addAsset(f, f.name, { category: 'images', tags: ['storyboard'] });
      const p = panelWithPhoto(a, sb.width, sb.height);
      p.thumbnail = a.thumbnail;
      sb.panels.push(p);
    }
    sb.thumbnail = sb.panels[0]?.thumbnail;
    await create(sb);
    toast(`${files.length} panels from photos`);
  };
  return (
    <div className="page">
      <PageHeader icon={Clapperboard} title="Storyboards">
        <button className="btn" onClick={fromPhotos} data-tip="One panel per photo of your paper storyboard">
          <Camera size={15} /> From photos
        </button>
        <button className="btn primary" onClick={() => setCreating(true)}>
          <Plus size={15} /> New storyboard
        </button>
      </PageHeader>
      <div className="page-body">
        <div className="grid" style={{ ['--card' as string]: '220px' }}>
          <button className="new-card" onClick={() => setCreating(true)} data-tip="New storyboard">
            <Plus size={28} />
          </button>
          {sorted.map((sb) => (
            <div
              key={sb.id}
              className="card"
              onClick={() => nav(`/storyboards/${sb.id}`)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu({ x: e.clientX, y: e.clientY }, [
                  {
                    label: 'Delete',
                    icon: <Trash size={14} />,
                    danger: true,
                    onClick: async () => (await askConfirm(`Delete "${sb.name}"?`, { ok: 'Delete', danger: true })) && remove('storyboards', sb.id),
                  },
                ]);
              }}
            >
              <Thumb src={sb.thumbnail ?? sb.panels[0]?.thumbnail} aspect={16 / 10} icon={Clapperboard} bg="#fff" />
              <div className="tl">
                <span className="badge num">{sb.panels.length} panels</span>
                <span className="badge num">{totalSeconds(sb).toFixed(1)}s</span>
              </div>
              <div className="card-foot">
                <span className="card-title">{sb.name}</span>
                <span className="card-sub">{relativeTime(sb.updatedAt)}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
      {creating && <NewStoryboardDialog onClose={() => setCreating(false)} onCreate={create} />}
    </div>
  );
}

/** Drawing canvas for one panel, sharing the studio's tools. */
function PanelCanvas({ api }: { api: StoreApi<EditorState> }) {
  useEditorShortcuts(api);
  return (
    <div className="studio panel-mode">
      <Toolbar />
      <EditorStage />
      <div className="right-col">
        <div className="right-top">
          <PropertiesPanel />
        </div>
        <div className="right-bottom">
          <LayersPanel />
        </div>
      </div>
    </div>
  );
}

function PanelDetails(props: { panel: StoryboardPanel; index: number; onChange: (p: Partial<StoryboardPanel>) => void; api: StoreApi<EditorState> }) {
  const { panel } = props;
  const [inserting, setInserting] = useState(false);
  const [dialogue, setDialogue] = useState(panel.dialogue);
  const [notes, setNotes] = useState(panel.notes);
  useEffect(() => {
    setDialogue(panel.dialogue);
    setNotes(panel.notes);
  }, [panel.id, panel.dialogue, panel.notes]);
  const photo = async (clean: boolean) => {
    const [file] = await pickFiles('image/*');
    if (!file) return;
    const blob = clean ? await cleanPaperSketch(file) : file;
    const a = await addAsset(blob, file.name, { category: 'images', tags: ['storyboard'] });
    const st = props.api.getState();
    const sc = st.scene;
    const photoLayer = sc.layers[0];
    const scale = Math.min(sc.width / (a.width ?? 1), sc.height / (a.height ?? 1));
    const fresh = panelWithPhoto(a, sc.width, sc.height).scene.layers[0].objects[0];
    if (!fresh) return;
    fresh.transform = { ...fresh.transform, scaleX: scale, scaleY: scale };
    st.apply((s) => ({ ...s, layers: s.layers.map((l) => (l.id === photoLayer.id ? { ...l, objects: [...l.objects, fresh] } : l)) }));
    st.select(fresh.id);
    toast('Photo added');
  };
  return (
    <div>
      <div className="prop-section">
        <h3>
          Panel {props.index + 1}
          <span className="grow" />
        </h3>
        <div className="prop-row" style={{ marginTop: 0 }}>
          <Timer size={14} color="var(--text-2)" />
          <input
            className="input sm"
            type="number"
            min={0.1}
            step={0.1}
            value={panel.duration}
            onChange={(e) => props.onChange({ duration: Math.max(0.1, +e.target.value || 0.1) })}
            style={{ width: 80 }}
            aria-label="Duration (seconds)"
            onKeyDown={(e) => e.stopPropagation()}
          />
          <span className="dim">sec</span>
        </div>
      </div>
      <div className="prop-section">
        <h3>Shot</h3>
        <div className="btn-row">
          {(Object.keys(SHOT_LABELS) as ShotType[]).map((s) => (
            <button key={s} className={`chip ${panel.shot === s ? 'on' : ''}`} onClick={() => props.onChange({ shot: s })}>
              {SHOT_LABELS[s]}
            </button>
          ))}
        </div>
        <h3 style={{ marginTop: 12 }}>Camera</h3>
        <div className="btn-row">
          {(Object.keys(CAMERA_LABELS) as CameraMove[]).map((c) => (
            <button key={c} className={`chip ${panel.camera === c ? 'on' : ''}`} onClick={() => props.onChange({ camera: c })}>
              {CAMERA_LABELS[c]}
            </button>
          ))}
        </div>
        <h3 style={{ marginTop: 12 }}>Transition in</h3>
        <Segmented<Transition>
          value={panel.transition}
          onChange={(transition) => props.onChange({ transition })}
          options={[
            { value: 'cut', label: 'Cut' },
            { value: 'fade', label: 'Fade' },
            { value: 'dissolve', label: 'Dissolve' },
          ]}
        />
      </div>
      <div className="prop-section">
        <h3>
          <MessageSquare size={12} /> Dialogue
        </h3>
        <textarea className="textarea" value={dialogue} onChange={(e) => setDialogue(e.target.value)} onBlur={() => dialogue !== panel.dialogue && props.onChange({ dialogue })} onKeyDown={(e) => e.stopPropagation()} style={{ minHeight: 54 }} />
        <h3 style={{ marginTop: 12 }}>
          <StickyNote size={12} /> Notes
        </h3>
        <textarea className="textarea" value={notes} onChange={(e) => setNotes(e.target.value)} onBlur={() => notes !== panel.notes && props.onChange({ notes })} onKeyDown={(e) => e.stopPropagation()} style={{ minHeight: 54 }} />
      </div>
      <div className="prop-section">
        <div className="btn-row">
          <button className="btn sm" onClick={() => photo(false)} data-tip="Add a photo of this panel">
            <ImagePlus size={13} /> Photo
          </button>
          <button className="btn sm" onClick={() => photo(true)} data-tip="Paper sketch photo: paper becomes transparent">
            <Camera size={13} /> Sketch photo
          </button>
          <button className="btn sm" onClick={() => setInserting(true)} data-tip="Place a character reference">
            <Users size={13} /> Character
          </button>
        </div>
      </div>
      {inserting && (
        <EditorContext.Provider value={props.api}>
          <InsertDialog onClose={() => setInserting(false)} />
        </EditorContext.Provider>
      )}
    </div>
  );
}

function StoryboardEditor({ id }: { id: string }) {
  const nav = useNavigate();
  const [sb, setSb] = useState<Storyboard | null | undefined>(undefined);
  const [selId, setSelId] = useState<string | null>(null);
  const [playFrom, setPlayFrom] = useState<number | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropBefore, setDropBefore] = useState<string | null>(null);
  const sbRef = useRef<Storyboard | null>(null);
  const saveTimer = useRef<number | undefined>(undefined);
  const thumbTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    get<Storyboard>('storyboards', id).then((s) => {
      setSb(s ?? null);
      sbRef.current = s ?? null;
      if (s) setSelId(s.panels[0]?.id ?? null);
    });
  }, [id]);

  const flush = () => {
    window.clearTimeout(saveTimer.current);
    if (sbRef.current) put('storyboards', sbRef.current);
  };
  useEffect(() => () => flush(), []);

  const update = (fn: (s: Storyboard) => Storyboard) => {
    const cur = sbRef.current;
    if (!cur) return;
    const next = { ...fn(cur), updatedAt: Date.now() };
    next.thumbnail = next.panels[0]?.thumbnail;
    sbRef.current = next;
    setSb(next);
    window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(flush, 600);
  };
  const updatePanel = (pid: string, patch: Partial<StoryboardPanel>) => update((s) => ({ ...s, panels: s.panels.map((p) => (p.id === pid ? { ...p, ...patch } : p)) }));

  const panel = sb?.panels.find((p) => p.id === selId) ?? null;
  const index = sb && panel ? sb.panels.indexOf(panel) : -1;
  // One editor store per selected panel; edits flow back into the storyboard.
  const api = useMemo(() => (panel ? (createEditorStore<Scene>(panel.scene, { mode: 'panel', autoKey: false }) as unknown as StoreApi<EditorState>) : null), [selId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!api || !selId) return;
    const pid = selId;
    return api.subscribe((s, prev) => {
      if (s.scene === prev.scene || s.txBase) return;
      const scene = s.scene;
      update((b) => ({ ...b, panels: b.panels.map((p) => (p.id === pid ? { ...p, scene } : p)) }));
      window.clearTimeout(thumbTimer.current);
      thumbTimer.current = window.setTimeout(async () => {
        const thumb = await sceneThumbnail(scene, 0, 320);
        updatePanel(pid, { thumbnail: thumb });
      }, 500);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, selId]);

  const dropping = useFileDrop((files) => api && importImageFiles(api, files), !!api);

  if (sb === undefined) return null;
  if (!sb)
    return (
      <Empty icon={Clapperboard} label="Storyboard not found">
        <button className="btn" onClick={() => nav('/storyboards')}>
          Back
        </button>
      </Empty>
    );

  const addPanel = (after?: number) => {
    const p = newPanel(sb.width, sb.height);
    update((s) => {
      const panels = [...s.panels];
      panels.splice(after === undefined ? panels.length : after + 1, 0, p);
      return { ...s, panels };
    });
    setSelId(p.id);
  };
  const duplicate = (pid: string) => {
    const i = sb.panels.findIndex((p) => p.id === pid);
    const copy = clonePanel(sb.panels[i]);
    update((s) => {
      const panels = [...s.panels];
      panels.splice(i + 1, 0, copy);
      return { ...s, panels };
    });
    setSelId(copy.id);
  };
  const del = async (pid: string) => {
    if (sb.panels.length <= 1) return toast('A storyboard needs at least one panel', 'info');
    if (!(await askConfirm('Delete this panel?', { ok: 'Delete', danger: true }))) return;
    const i = sb.panels.findIndex((p) => p.id === pid);
    const next = sb.panels[i + 1] ?? sb.panels[i - 1];
    update((s) => ({ ...s, panels: s.panels.filter((p) => p.id !== pid) }));
    if (selId === pid) setSelId(next?.id ?? null);
  };
  const move = (pid: string, dir: -1 | 1) =>
    update((s) => {
      const panels = [...s.panels];
      const i = panels.findIndex((p) => p.id === pid);
      const j = i + dir;
      if (j < 0 || j >= panels.length) return s;
      [panels[i], panels[j]] = [panels[j], panels[i]];
      return { ...s, panels };
    });
  const reorder = (pid: string, beforeId: string | null) =>
    update((s) => {
      const panels = s.panels.filter((p) => p.id !== pid);
      const moving = s.panels.find((p) => p.id === pid)!;
      const at = beforeId ? panels.findIndex((p) => p.id === beforeId) : panels.length;
      panels.splice(at < 0 ? panels.length : at, 0, moving);
      return { ...s, panels };
    });
  const importPhotos = async () => {
    const files = await pickFiles('image/*', true);
    const added: StoryboardPanel[] = [];
    for (const f of files) {
      const a = await addAsset(f, f.name, { category: 'images', tags: ['storyboard'] });
      const p = panelWithPhoto(a, sb.width, sb.height);
      p.thumbnail = a.thumbnail;
      added.push(p);
    }
    if (added.length) {
      update((s) => ({ ...s, panels: [...s.panels, ...added] }));
      setSelId(added[0].id);
      toast(`${added.length} panels added`);
    }
  };
  const sendToStudio = async () => {
    flush();
    const p = storyboardToProject(sbRef.current!);
    try {
      p.thumbnail = await sceneThumbnail(p, 0);
    } catch {
      /* optional */
    }
    await saveProject(p);
    update((s) => ({ ...s, projectId: p.id }));
    flush();
    toast('Animation project created from storyboard');
    nav(`/studio/${p.id}`);
  };

  const panelMenu = (el: HTMLElement | { x: number; y: number }, pid: string, i: number) =>
    openMenu(el, [
      { label: 'Insert panel after', icon: <Plus size={14} />, onClick: () => addPanel(i) },
      { label: 'Duplicate', icon: <Copy size={14} />, onClick: () => duplicate(pid) },
      { label: 'Move left', icon: <ChevronLeft size={14} />, disabled: i === 0, onClick: () => move(pid, -1) },
      { label: 'Move right', icon: <ChevronRight size={14} />, disabled: i === sb.panels.length - 1, onClick: () => move(pid, 1) },
      { label: 'Play from here', icon: <Play size={14} />, onClick: () => setPlayFrom(i) },
      { divider: true, label: '' },
      { label: 'Delete', icon: <Trash size={14} />, danger: true, onClick: () => del(pid) },
    ]);

  return (
    <div className="page">
      <PageHeader icon={Clapperboard} title={sb.name}>
        <IconButton icon={ArrowLeft} tip="All storyboards" onClick={() => nav('/storyboards')} />
        <span className="dim num" style={{ fontSize: 12 }}>
          {sb.panels.length} panels · {totalSeconds(sb).toFixed(1)}s
        </span>
        <button className="btn" onClick={importPhotos} data-tip="Add photos of paper panels">
          <Images size={15} /> Photos
        </button>
        <button className="btn" onClick={sendToStudio} data-tip="New animation project: one layer per panel, markers with shots and dialogue">
          <Send size={15} /> To Studio
        </button>
        <button className="btn primary" onClick={() => setPlayFrom(0)}>
          <Play size={15} /> Animatic
        </button>
        <IconButton
          icon={Ellipsis}
          tip="More"
          onClick={(e) =>
            openMenu(e.currentTarget, [
              {
                label: 'Rename',
                onClick: async () => {
                  const name = await askText('Rename storyboard', sb.name, 'Rename');
                  if (name) update((s) => ({ ...s, name }));
                },
              },
              ...(sb.projectId ? [{ label: 'Open linked project', icon: <ArrowRightLeft size={14} />, onClick: () => nav(`/studio/${sb.projectId}`) }] : []),
              {
                label: 'Delete storyboard',
                icon: <Trash size={14} />,
                danger: true,
                onClick: async () => {
                  if (await askConfirm(`Delete "${sb.name}"?`, { ok: 'Delete', danger: true })) {
                    sbRef.current = null;
                    await remove('storyboards', sb.id);
                    nav('/storyboards');
                  }
                },
              },
            ])
          }
        />
      </PageHeader>
      <div className="sb" style={{ flex: 1, minHeight: 0 }}>
        <div className="sb-editor">{api && <EditorContext.Provider value={api}><PanelCanvas key={selId} api={api} /></EditorContext.Provider>}</div>
        <div className="sb-strip" onDragOver={(e) => e.preventDefault()} onDrop={() => dragId && reorder(dragId, dropBefore)}>
          {sb.panels.map((p, i) => (
            <div
              key={p.id}
              className={`sb-panel ${p.id === selId ? 'sel' : ''} ${p.id === dragId ? 'dragging' : ''} ${dropBefore === p.id && dragId && dragId !== p.id ? 'drop-before' : ''}`}
              draggable
              onDragStart={(e) => {
                setDragId(p.id);
                e.dataTransfer.effectAllowed = 'move';
                e.dataTransfer.setData('text/plain', p.id);
              }}
              onDragEnd={() => {
                setDragId(null);
                setDropBefore(null);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                const r = e.currentTarget.getBoundingClientRect();
                const before = e.clientX < r.left + r.width / 2 ? p.id : (sb.panels[i + 1]?.id ?? null);
                setDropBefore(before);
              }}
              onClick={() => setSelId(p.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                panelMenu({ x: e.clientX, y: e.clientY }, p.id, i);
              }}
            >
              <Thumb src={p.thumbnail} icon={Clapperboard} />
              <span className="num">{i + 1}</span>
              <div className="meta">
                <Timer size={11} /> <span className="num">{p.duration}s</span>
                <span>· {SHOT_LABELS[p.shot]}</span>
                {p.camera !== 'static' && <span data-tip={CAMERA_LABELS[p.camera]}>· <Camera size={11} /></span>}
                {p.dialogue && <MessageSquare size={11} />}
                <span style={{ flex: 1 }} />
                <button
                  className="ibtn xs"
                  onClick={(e) => {
                    e.stopPropagation();
                    panelMenu(e.currentTarget, p.id, i);
                  }}
                  aria-label="Panel menu"
                >
                  <Ellipsis size={12} />
                </button>
              </div>
            </div>
          ))}
          <button className="new-card" style={{ width: 120, flex: 'none', minHeight: 0 }} onClick={() => addPanel()} data-tip="Add panel">
            <Plus size={24} />
          </button>
        </div>
        <aside className="sb-side">{panel && api && <PanelDetails key={panel.id} panel={panel} index={index} api={api} onChange={(patch) => updatePanel(panel.id, patch)} />}</aside>
      </div>
      {playFrom !== null && <Animatic sb={sb} startIndex={playFrom} onClose={() => setPlayFrom(null)} />}
      {dropping && <div className="drop-hint">Drop images into this panel</div>}
    </div>
  );
}

export default function StoryboardsPage() {
  const { storyboardId } = useParams();
  return storyboardId ? <StoryboardEditor key={storyboardId} id={storyboardId} /> : <StoryboardList />;
}
