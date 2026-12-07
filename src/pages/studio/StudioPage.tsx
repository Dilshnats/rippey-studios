import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  Bot,
  Check,
  CloudAlert,
  Download,
  FolderKanban,
  History,
  Images,
  Loader,
  PenTool,
  Plus,
  Redo2,
  SlidersHorizontal,
  Undo2,
  Users,
} from 'lucide-react';
import { EditorContext, createEditorStore, useEditor, type EditorState } from '@/state/editor';
import type { StoreApi } from 'zustand';
import type { ProjectDoc } from '@/model/types';
import { getProject, listProjects, saveProject } from '@/storage/repo';
import { sceneThumbnail } from '@/render/renderer';
import { Empty, IconButton, useFileDrop } from '@/components/ui/kit';
import { toast } from '@/components/ui/overlays';
import EditorStage from './EditorStage';
import Toolbar from './Toolbar';
import PropertiesPanel from './PropertiesPanel';
import LayersPanel from './LayersPanel';
import Timeline from './Timeline';
import ExportDialog from './ExportDialog';
import InsertDialog from './InsertDialog';
import { AiPanel, VersionsPanel } from './SidePanels';
import { useEditorShortcuts, usePlayback } from './hooks';
import { importImageFiles } from './actions';
import NewProjectDialog from '../projects/NewProjectDialog';

type SaveState = 'saved' | 'saving' | 'error';

/** Debounced autosave + automatic thumbnails. Returns the save state and a flush function. */
function useAutosave(api: StoreApi<EditorState<ProjectDoc>>) {
  const [state, setState] = useState<SaveState>('saved');
  const timer = useRef<number | undefined>(undefined);
  const thumb = useRef<{ url?: string; custom?: boolean; at: number }>({ at: 0 });
  const pending = useRef(false);

  const flush = async () => {
    window.clearTimeout(timer.current);
    if (!pending.current) return;
    pending.current = false;
    const st = api.getState();
    const doc = st.scene;
    setState('saving');
    try {
      const t = thumb.current;
      if (!t.custom && !doc.customThumbnail && Date.now() - t.at > 3000) {
        t.at = Date.now();
        t.url = await sceneThumbnail(doc, st.frame);
      }
      await saveProject({
        ...doc,
        thumbnail: t.url ?? doc.thumbnail,
        customThumbnail: t.custom ?? doc.customThumbnail,
        updatedAt: Date.now(),
      });
      setState(pending.current ? 'saving' : 'saved');
    } catch (e) {
      console.error(e);
      setState('error');
    }
  };

  useEffect(() => {
    const unsub = api.subscribe((s, prev) => {
      if (s.scene === prev.scene || s.txBase) return;
      pending.current = true;
      setState('saving');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(flush, 700);
    });
    const onHide = () => document.visibilityState === 'hidden' && flush();
    const onUnload = () => flush();
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('beforeunload', onUnload);
    return () => {
      unsub();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('beforeunload', onUnload);
      flush();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  const setThumbFromFrame = async () => {
    const st = api.getState();
    thumb.current = { url: await sceneThumbnail(st.scene, st.frame, 480), custom: true, at: Date.now() };
    pending.current = true;
    await flush();
    toast('Thumbnail set from this frame');
  };

  return { state, flush, setThumbFromFrame };
}

function TopBar(props: { saveState: SaveState; onExport: () => void; onInsert: (tab: 'characters' | 'assets') => void }) {
  const nav = useNavigate();
  const name = useEditor((s) => (s.scene as ProjectDoc).name);
  const canUndo = useEditor((s) => s.past.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const apply = useEditor((s) => s.apply);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(name);
  return (
    <div className="studio-top">
      <IconButton icon={FolderKanban} tip="All projects" onClick={() => nav('/projects')} />
      {editing ? (
        <input
          className="input sm"
          style={{ width: 240 }}
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={() => {
            setEditing(false);
            if (text.trim() && text.trim() !== name) apply((s) => ({ ...s, name: text.trim() }));
          }}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
            if (e.key === 'Escape') setEditing(false);
          }}
        />
      ) : (
        <span
          className="title"
          data-tip="Click to rename"
          onClick={() => {
            setText(name);
            setEditing(true);
          }}
        >
          {name}
        </span>
      )}
      <span className={`save-state ${props.saveState}`} data-tip={props.saveState === 'error' ? 'Saving failed — check browser storage in Settings' : 'Saved in this browser automatically'}>
        {props.saveState === 'saved' ? <Check size={13} /> : props.saveState === 'saving' ? <Loader size={13} /> : <CloudAlert size={13} />}
        {props.saveState === 'saved' ? 'Saved' : props.saveState === 'saving' ? 'Saving' : 'Not saved'}
      </span>
      <div className="divider-v" />
      <IconButton icon={Undo2} tip="Undo" keyHint="Ctrl+Z" disabled={!canUndo} onClick={undo} />
      <IconButton icon={Redo2} tip="Redo" keyHint="Ctrl+Shift+Z" disabled={!canRedo} onClick={redo} />
      <div className="grow" />
      <button className="btn ghost sm" onClick={() => props.onInsert('characters')} data-tip="Place a character from the library">
        <Users size={14} /> Character
      </button>
      <button className="btn ghost sm" onClick={() => props.onInsert('assets')} data-tip="Place an image from the Asset Library">
        <Images size={14} /> Asset
      </button>
      <div className="divider-v" />
      <button className="btn primary sm" onClick={props.onExport}>
        <Download size={14} /> Export
      </button>
    </div>
  );
}

function Workspace({ api, projectId }: { api: StoreApi<EditorState<ProjectDoc>>; projectId: string }) {
  const genericApi = api as unknown as StoreApi<EditorState>;
  const { state: saveState, flush, setThumbFromFrame } = useAutosave(api);
  const [tab, setTab] = useState<'props' | 'ai' | 'versions'>('props');
  const [exporting, setExporting] = useState(false);
  const [insert, setInsert] = useState<'characters' | 'assets' | null>(null);
  const [tlH, setTlH] = useState(() => Number(localStorage.getItem('rs.tlh')) || 230);
  useEditorShortcuts(genericApi);
  usePlayback(genericApi);
  const dragging = useFileDrop((files) => importImageFiles(genericApi, files));

  const startResize = (e: React.PointerEvent) => {
    const y0 = e.clientY;
    const h0 = tlH;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => setTlH(Math.max(120, Math.min(window.innerHeight * 0.6, h0 + y0 - ev.clientY)));
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      setTlH((h) => {
        localStorage.setItem('rs.tlh', String(Math.round(h)));
        return h;
      });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  return (
    <EditorContext.Provider value={genericApi}>
      <div className="studio" style={{ ['--tl-h' as string]: `${tlH}px` }}>
        <TopBar saveState={saveState} onExport={() => setExporting(true)} onInsert={setInsert} />
        <Toolbar />
        <EditorStage />
        <div className="right-col">
          <div className="tabs">
            <button className={tab === 'props' ? 'on' : ''} onClick={() => setTab('props')}>
              <SlidersHorizontal size={13} /> Properties
            </button>
            <button className={tab === 'ai' ? 'on' : ''} onClick={() => setTab('ai')}>
              <Bot size={13} /> AI
            </button>
            <button className={tab === 'versions' ? 'on' : ''} onClick={() => setTab('versions')}>
              <History size={13} /> Versions
            </button>
          </div>
          <div className="right-top">
            {tab === 'props' && <PropertiesPanel onThumb={setThumbFromFrame} />}
            {tab === 'ai' && <AiPanel />}
            {tab === 'versions' && <VersionsPanel projectId={projectId} />}
          </div>
          <div className="right-bottom">
            <LayersPanel />
          </div>
        </div>
        <Timeline onResizeStart={startResize} />
      </div>
      {exporting && (
        <ExportDialog
          doc={api.getState().scene}
          frame={api.getState().frame}
          range={api.getState().range}
          onClose={() => setExporting(false)}
          beforeBackup={flush}
        />
      )}
      {insert && <InsertDialog initialTab={insert} onClose={() => setInsert(null)} />}
      {dragging && <div className="drop-hint">Drop images to add them to the canvas</div>}
    </EditorContext.Provider>
  );
}

export default function StudioPage() {
  const { projectId } = useParams();
  const nav = useNavigate();
  const [doc, setDoc] = useState<ProjectDoc | null | undefined>(undefined);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    let alive = true;
    setDoc(undefined);
    (async () => {
      if (!projectId) {
        const last = localStorage.getItem('rs.lastProject');
        const metas = await listProjects();
        const target = metas.find((m) => m.id === last) ?? metas[0];
        if (!alive) return;
        if (target) nav(`/studio/${target.id}`, { replace: true });
        else setDoc(null);
        return;
      }
      const d = await getProject(projectId);
      if (!alive) return;
      setDoc(d ?? null);
      if (d) localStorage.setItem('rs.lastProject', d.id);
    })();
    return () => {
      alive = false;
    };
  }, [projectId, nav]);

  const api = useMemo(() => (doc ? createEditorStore<ProjectDoc>(doc, { mode: 'project' }) : null), [doc]);

  if (doc === undefined) return null;
  if (doc === null || !api)
    return (
      <div className="page">
        <Empty icon={PenTool} label={projectId ? 'Project not found' : 'No project open'}>
          <div className="btn-row">
            <button className="btn" onClick={() => nav('/projects')}>
              <FolderKanban size={15} /> Projects
            </button>
            <button className="btn primary" onClick={() => setCreating(true)}>
              <Plus size={15} /> New project
            </button>
          </div>
        </Empty>
        {creating && <NewProjectDialog onClose={() => setCreating(false)} onCreated={(p) => nav(`/studio/${p.id}`)} />}
      </div>
    );
  return <Workspace key={doc.id} api={api} projectId={doc.id} />;
}
