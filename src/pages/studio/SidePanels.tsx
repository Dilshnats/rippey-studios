import { useState } from 'react';
import { Bot, FileBraces, History, Plug, RotateCcw, Save, Sparkles, Trash } from 'lucide-react';
import { NamedIcon } from '@/components/ui/iconMap';
import { useNavigate } from 'react-router-dom';
import { useEditor, useEditorApi } from '@/state/editor';
import { Empty } from '@/components/ui/kit';
import { Modal, askConfirm, askText, toast } from '@/components/ui/overlays';
import { CAPABILITY_INFO, type AiCapability } from '@/ai/types';
import { listProviders, providerFor } from '@/ai/registry';
import { buildRequest } from '@/ai/context';
import { findObject } from '@/model/ops';
import type { Character, ProjectDoc } from '@/model/types';
import { useLive } from '@/storage/hooks';
import { list, listVersions, remove, saveVersion } from '@/storage/repo';
import { relativeTime } from '@/lib/time';

export function AiPanel() {
  const nav = useNavigate();
  const api = useEditorApi();
  const frame = useEditor((s) => s.frame);
  const range = useEditor((s) => s.range);
  const selectedId = useEditor((s) => s.selectedId);
  const scene = useEditor((s) => s.scene);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const [cap, setCap] = useState<AiCapability | null>(null);
  const [prompt, setPrompt] = useState('');
  const [json, setJson] = useState<string | null>(null);
  const connected = listProviders().filter((p) => p.isReady());
  const sel = selectedId ? findObject(scene, selectedId) : undefined;
  const layer = scene.layers.find((l) => l.id === activeLayerId);
  const frames = range ?? { start: frame, end: frame };

  const preview = async () => {
    const doc = api.getState().scene as ProjectDoc;
    const characters = await list<Character>('characters');
    const req = buildRequest({
      capability: cap ?? 'inbetween',
      prompt,
      project: doc,
      characters,
      scope: { projectId: doc.id, frames, objectIds: selectedId ? [selectedId] : [], layerIds: layer ? [layer.id] : [] },
    });
    setJson(JSON.stringify(req, null, 2));
  };

  return (
    <div>
      <div className="prop-section">
        <h3>
          <Bot size={12} /> Provider<span className="grow" />
          {connected.length ? <span className="badge ok">{connected[0].name}</span> : <span className="badge off">Not connected</span>}
        </h3>
        {!connected.length && (
          <button className="btn sm" onClick={() => nav('/settings')} data-tip="AI tools stay off until a generation provider is connected">
            <Plug size={13} /> Settings
          </button>
        )}
      </div>
      <div className="prop-section">
        <h3>Scope</h3>
        <div className="kv">
          <span>Frames</span>
          <span className="num">{frames.start === frames.end ? `f ${frames.start}` : `${frames.start}–${frames.end}`}</span>
          <span>Target</span>
          <span>{sel ? sel.obj.name : 'Whole frame'}</span>
          <span>Layer</span>
          <span>{layer?.name ?? '—'}</span>
          <span>Original</span>
          <span>Kept · new layer + version</span>
        </div>
      </div>
      <div className="prop-section">
        <h3>Tools</h3>
        <div className="grid" style={{ ['--card' as string]: '78px', gap: 6 }}>
          {(Object.keys(CAPABILITY_INFO) as AiCapability[]).map((k) => {
            const info = CAPABILITY_INFO[k];
            const ready = !!providerFor(k);
            return (
              <button
                key={k}
                className={`card ${cap === k ? 'selected' : ''}`}
                style={{ padding: '9px 4px 7px', display: 'grid', placeItems: 'center', gap: 4, opacity: ready ? 1 : 0.55, background: 'var(--bg-2)' }}
                data-tip={`${info.tip}${ready ? '' : ' · needs a provider'}`}
                onClick={() => setCap(k)}
              >
                <NamedIcon name={info.icon} />
                <span style={{ fontSize: 11 }}>{info.label}</span>
              </button>
            );
          })}
        </div>
        {cap && (
          <div style={{ marginTop: 10 }}>
            <textarea className="textarea" placeholder={CAPABILITY_INFO[cap].tip} value={prompt} onChange={(e) => setPrompt(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
            <div className="btn-row" style={{ marginTop: 6 }}>
              <button className="btn sm primary" disabled={!providerFor(cap)} data-tip={providerFor(cap) ? '' : 'No provider connected'}>
                <Sparkles size={13} /> Generate
              </button>
              <button className="btn sm" onClick={preview} data-tip="Show the exact request a provider would receive">
                <FileBraces size={13} /> Request
              </button>
            </div>
          </div>
        )}
      </div>
      {json && (
        <Modal title="Generation request (preview)" icon={<FileBraces size={16} />} onClose={() => setJson(null)} width={640}>
          <pre style={{ margin: 0, fontSize: 11.5, fontFamily: 'var(--mono)', whiteSpace: 'pre-wrap', maxHeight: '60vh', overflow: 'auto' }}>{json}</pre>
        </Modal>
      )}
    </div>
  );
}

export function VersionsPanel({ projectId }: { projectId: string }) {
  const api = useEditorApi();
  const past = useEditor((s) => s.past.length);
  const future = useEditor((s) => s.future.length);
  const versions = useLive(['versions'], () => listVersions(projectId), [projectId]);

  const save = async () => {
    const label = await askText('Version name', `Version ${new Date().toLocaleString()}`, 'Save');
    if (!label) return;
    await saveVersion(api.getState().scene as ProjectDoc, label);
    toast('Version saved');
  };
  const restore = async (doc: ProjectDoc, label: string) => {
    if (!(await askConfirm(`Restore "${label}"?`, { body: 'The current state is saved as a version first.', ok: 'Restore' }))) return;
    const cur = api.getState().scene as ProjectDoc;
    await saveVersion(cur, `Before restore · ${new Date().toLocaleTimeString()}`);
    api.getState().replaceScene({ ...structuredClone(doc), id: cur.id, name: cur.name, updatedAt: Date.now() } as ProjectDoc, true);
    toast('Restored');
  };

  return (
    <div>
      <div className="prop-section">
        <h3>
          <History size={12} /> Versions<span className="grow" />
        </h3>
        <button className="btn sm primary" onClick={save}>
          <Save size={13} /> Save version
        </button>
        <div className="dim num" style={{ fontSize: 11.5, marginTop: 8 }}>
          Undo {past} · Redo {future}
        </div>
      </div>
      {versions && versions.length === 0 && <Empty icon={History} label="No saved versions" />}
      {versions?.map((v) => (
        <div key={v.id} className="prop-row" style={{ padding: '6px 12px', margin: 0, borderBottom: '1px solid var(--line)' }}>
          <div style={{ width: 54, flex: 'none' }}>
            <div className="thumb" style={{ aspectRatio: '16/10' }}>
              {v.thumbnail ? <img src={v.thumbnail} alt="" /> : <History size={14} />}
            </div>
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontSize: 12.5 }}>{v.label}</div>
            <div className="dim" style={{ fontSize: 11 }}>
              {relativeTime(v.createdAt)}
            </div>
          </div>
          <button className="ibtn sm" data-tip="Restore" onClick={() => restore(v.doc, v.label)}>
            <RotateCcw size={14} />
          </button>
          <button
            className="ibtn sm"
            data-tip="Delete version"
            onClick={async () => (await askConfirm(`Delete version "${v.label}"?`, { ok: 'Delete', danger: true })) && remove('versions', v.id)}
          >
            <Trash size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}
