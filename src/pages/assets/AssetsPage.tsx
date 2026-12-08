import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AudioLines,
  Box,
  Boxes,
  Download,
  Film,
  Folder,
  FolderPlus,
  ImageIcon,
  Images,
  LayoutGrid,
  ListMusic,
  Mountain,
  Search,
  Shapes,
  Tag,
  Trash,
  Upload,
  Users,
  Volume2,
  FilePlus2,
  Layers2,
  type LucideIcon,
} from 'lucide-react';
import { Empty, FileButton, PageHeader, TagInput, Thumb, useFileDrop } from '@/components/ui/kit';
import { askConfirm, askText, openMenu, toast } from '@/components/ui/overlays';
import { useLive } from '@/storage/hooks';
import { addAsset, deleteAsset, deleteFolder, getAssetBlob, listAssets, listFolders, put, updateAsset } from '@/storage/repo';
import { addImageAssetToProject, projectsUsingAsset } from '@/storage/projectOps';
import { ASSET_CATEGORIES, type Asset, type AssetCategory, type AssetFolder } from '@/model/types';
import { CATEGORY_LABELS } from '@/model/defaults';
import { formatBytes, relativeTime } from '@/lib/time';
import { uid } from '@/lib/id';
import { saveBlob } from '@/lib/download';
import { forgetImage } from '@/render/imageCache';
import ProjectPicker from '@/components/ProjectPicker';

export const CATEGORY_ICONS: Record<AssetCategory, LucideIcon> = {
  characters: Users,
  backgrounds: Mountain,
  props: Box,
  objects: Shapes,
  textures: Layers2,
  sfx: Volume2,
  music: ListMusic,
  images: ImageIcon,
  clips: Film,
};

function kindIcon(a: Asset): LucideIcon {
  return a.kind === 'audio' ? AudioLines : a.kind === 'video' ? Film : a.kind === 'image' ? ImageIcon : Boxes;
}

function Inspector({ asset, folders, onClose }: { asset: Asset; folders: AssetFolder[]; onClose: () => void }) {
  const nav = useNavigate();
  const [url, setUrl] = useState<string>();
  const [name, setName] = useState(asset.name);
  const [picking, setPicking] = useState(false);
  useEffect(() => setName(asset.name), [asset.id, asset.name]);
  useEffect(() => {
    let u: string | undefined;
    let alive = true;
    getAssetBlob(asset.id).then((b) => {
      if (!b || !alive) return;
      u = URL.createObjectURL(b);
      setUrl(u);
    });
    return () => {
      alive = false;
      if (u) URL.revokeObjectURL(u);
      setUrl(undefined);
    };
  }, [asset.id]);

  const remove = async () => {
    const used = await projectsUsingAsset(asset.id);
    const body = used.length ? `Used in: ${used.slice(0, 5).join(', ')}${used.length > 5 ? '…' : ''}. Those spots will show empty.` : 'This cannot be undone.';
    if (!(await askConfirm(`Delete "${asset.name}"?`, { body, ok: 'Delete', danger: true }))) return;
    await deleteAsset(asset.id);
    forgetImage(asset.id);
    onClose();
    toast('Asset deleted');
  };

  return (
    <aside className="inspector">
      <div className="panel-pad">
        <div className="thumb" style={{ aspectRatio: '4/3', marginBottom: 12 }}>
          {asset.kind === 'image' && url && <img src={url} alt={asset.name} />}
          {asset.kind === 'video' && url && <video src={url} controls style={{ width: '100%', height: '100%' }} />}
          {asset.kind === 'audio' && (
            <div style={{ display: 'grid', placeItems: 'center', gap: 10, width: '100%', padding: 12 }}>
              <AudioLines size={34} />
              {url && <audio src={url} controls style={{ width: '100%' }} />}
            </div>
          )}
        </div>
        <div className="field">
          <label>Name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name !== asset.name && updateAsset(asset.id, { name: name.trim() })} />
        </div>
        <div className="grid2">
          <div className="field">
            <label>Category</label>
            <select className="select" value={asset.category} onChange={(e) => updateAsset(asset.id, { category: e.target.value as AssetCategory })}>
              {ASSET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Folder</label>
            <select className="select" value={asset.folderId ?? ''} onChange={(e) => updateAsset(asset.id, { folderId: e.target.value || null })}>
              <option value="">—</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="field">
          <label>Tags</label>
          <TagInput tags={asset.tags} onChange={(tags) => updateAsset(asset.id, { tags })} />
        </div>
        <div className="kv" style={{ marginBottom: 14 }}>
          <span>Type</span>
          <span>{asset.mime || asset.kind}</span>
          <span>Size</span>
          <span className="num">{formatBytes(asset.size)}</span>
          {asset.width && (
            <>
              <span>Pixels</span>
              <span className="num">
                {asset.width} × {asset.height}
              </span>
            </>
          )}
          {asset.duration ? (
            <>
              <span>Length</span>
              <span className="num">{asset.duration.toFixed(1)}s</span>
            </>
          ) : null}
          <span>Added</span>
          <span>{relativeTime(asset.createdAt)}</span>
        </div>
        <div className="btn-row">
          <button className="btn primary sm" disabled={asset.kind !== 'image'} onClick={() => setPicking(true)} data-tip={asset.kind === 'image' ? 'Place on a project canvas' : 'Audio and video in the timeline are planned'}>
            <FilePlus2 size={14} /> Add to project
          </button>
          <button
            className="btn sm"
            onClick={async () => {
              const b = await getAssetBlob(asset.id);
              if (b) saveBlob(b, `${asset.name}.${(asset.mime.split('/')[1] || 'bin').replace('jpeg', 'jpg').replace('svg+xml', 'svg')}`);
            }}
          >
            <Download size={14} />
          </button>
          <button className="btn sm danger" onClick={remove} data-tip="Delete">
            <Trash size={14} />
          </button>
        </div>
        {asset.kind === 'audio' && (
          <div className="dim" style={{ marginTop: 12, fontSize: 12 }}>
            Studio → timeline → Sound → + adds it at the playhead
          </div>
        )}
        {asset.kind !== 'image' && asset.kind !== 'audio' && (
          <div className="soon-box" style={{ marginTop: 12 }}>
            <span className="badge soon">Planned</span> Video clips in the timeline
          </div>
        )}
      </div>
      {picking && (
        <ProjectPicker
          title="Add to project"
          onClose={() => setPicking(false)}
          onPick={async (id) => {
            setPicking(false);
            const p = await addImageAssetToProject(id, asset);
            if (p) {
              toast(`Added to ${p.name}`);
              nav(`/studio/${p.id}`);
            }
          }}
        />
      )}
    </aside>
  );
}

export default function AssetsPage() {
  const assets = useLive(['assets'], listAssets);
  const folders = useLive(['folders'], listFolders) ?? [];
  const [cat, setCat] = useState<AssetCategory | 'all'>('all');
  const [folder, setFolder] = useState<string | 'all'>('all');
  const [q, setQ] = useState('');
  const [tag, setTag] = useState<string | null>(null);
  const [selId, setSelId] = useState<string | null>(null);
  const [cardSize, setCardSize] = useState(150);
  const [busy, setBusy] = useState(0);

  const upload = async (files: File[]) => {
    setBusy(files.length);
    let n = 0;
    for (const f of files) {
      try {
        await addAsset(f, f.name, { category: cat === 'all' ? undefined : cat, folderId: folder === 'all' ? null : folder });
        n++;
      } catch (e) {
        console.error(e);
        toast(`Could not add ${f.name}`, 'error');
      }
      setBusy((b) => b - 1);
    }
    if (n) toast(`${n} file${n > 1 ? 's' : ''} added`);
  };
  const dragging = useFileDrop(upload);

  const counts = useMemo(() => {
    const m: Record<string, number> = { all: assets?.length ?? 0 };
    for (const a of assets ?? []) m[a.category] = (m[a.category] ?? 0) + 1;
    return m;
  }, [assets]);
  const allTags = useMemo(() => [...new Set((assets ?? []).flatMap((a) => a.tags))].sort(), [assets]);
  const shown = (assets ?? []).filter(
    (a) =>
      (cat === 'all' || a.category === cat) &&
      (folder === 'all' || a.folderId === folder) &&
      (!tag || a.tags.includes(tag)) &&
      (!q || a.name.toLowerCase().includes(q.toLowerCase()) || a.tags.some((t) => t.includes(q.toLowerCase()))),
  );
  const selected = assets?.find((a) => a.id === selId);

  const newFolder = async () => {
    const name = await askText('New folder', 'New folder', 'Create');
    if (name) {
      const f: AssetFolder = { id: uid('fd'), name, createdAt: Date.now() };
      await put('folders', f);
      setFolder(f.id);
    }
  };

  return (
    <div className="page">
      <PageHeader icon={Images} title="Asset Library">
        <div className="search">
          <Search size={14} />
          <input className="input" placeholder="Search name or tag" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <span data-tip="Thumbnail size" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <LayoutGrid size={14} color="var(--text-2)" />
          <input type="range" min={100} max={260} value={cardSize} onChange={(e) => setCardSize(+e.target.value)} style={{ width: 80, accentColor: 'var(--accent)' }} />
        </span>
        <FileButton accept="image/*,audio/*,video/*" multiple onFiles={upload} className="btn primary">
          <Upload size={15} /> Upload
        </FileButton>
      </PageHeader>
      <div className="split">
        <nav className="side">
          <div className="section-label">Categories</div>
          <button className={`nav-item ${cat === 'all' ? 'on' : ''}`} onClick={() => setCat('all')}>
            <LayoutGrid size={15} />
            <span className="t">All</span>
            <span className="count">{counts.all || ''}</span>
          </button>
          {ASSET_CATEGORIES.map((c) => {
            const Icon = CATEGORY_ICONS[c];
            return (
              <button key={c} className={`nav-item ${cat === c ? 'on' : ''}`} onClick={() => setCat(c)}>
                <Icon size={15} />
                <span className="t">{CATEGORY_LABELS[c]}</span>
                <span className="count">{counts[c] || ''}</span>
              </button>
            );
          })}
          <div className="section-label">
            Folders<span className="grow" />
            <button className="ibtn xs" onClick={newFolder} data-tip="New folder">
              <FolderPlus size={13} />
            </button>
          </div>
          <button className={`nav-item ${folder === 'all' ? 'on' : ''}`} onClick={() => setFolder('all')}>
            <Folder size={15} />
            <span className="t">Any folder</span>
          </button>
          {folders.map((f) => (
            <button
              key={f.id}
              className={`nav-item ${folder === f.id ? 'on' : ''}`}
              onClick={() => setFolder(f.id)}
              onContextMenu={(e) => {
                e.preventDefault();
                openMenu({ x: e.clientX, y: e.clientY }, [
                  {
                    label: 'Rename',
                    onClick: async () => {
                      const name = await askText('Rename folder', f.name, 'Rename');
                      if (name) await put('folders', { ...f, name });
                    },
                  },
                  {
                    label: 'Delete folder',
                    danger: true,
                    onClick: async () => {
                      if (await askConfirm(`Delete folder "${f.name}"?`, { body: 'Assets inside stay in the library.', ok: 'Delete', danger: true })) {
                        await deleteFolder(f.id);
                        setFolder('all');
                      }
                    },
                  },
                ]);
              }}
              data-tip="Right-click to rename or delete"
            >
              <Folder size={15} />
              <span className="t">{f.name}</span>
              <span className="count">{(assets ?? []).filter((a) => a.folderId === f.id).length || ''}</span>
            </button>
          ))}
          {allTags.length > 0 && (
            <>
              <div className="section-label">
                <Tag size={11} /> Tags
              </div>
              <div className="btn-row" style={{ padding: '0 4px' }}>
                {allTags.map((t) => (
                  <button key={t} className={`chip ${tag === t ? 'on' : ''}`} onClick={() => setTag(tag === t ? null : t)}>
                    {t}
                  </button>
                ))}
              </div>
            </>
          )}
        </nav>
        <div className="page-body">
          {busy > 0 && (
            <div className="dim" style={{ marginBottom: 10 }}>
              Adding {busy}…
            </div>
          )}
          {assets && shown.length === 0 ? (
            <Empty icon={Upload} label={assets.length ? 'Nothing matches' : 'Drop files here or Upload'}>
              <FileButton accept="image/*,audio/*,video/*" multiple onFiles={upload} className="btn">
                <Upload size={15} /> Upload
              </FileButton>
            </Empty>
          ) : (
            <div className="grid" style={{ ['--card' as string]: `${cardSize}px`, gap: 10 }}>
              {shown.map((a) => {
                const Icon = kindIcon(a);
                return (
                  <div key={a.id} className={`card ${a.id === selId ? 'selected' : ''}`} onClick={() => setSelId(a.id === selId ? null : a.id)}>
                    <Thumb src={a.thumbnail} aspect={1} icon={Icon} />
                    <div className="tl">
                      {a.kind !== 'image' && (
                        <span className="badge">
                          <Icon size={11} />
                          {a.duration ? `${a.duration.toFixed(1)}s` : ''}
                        </span>
                      )}
                    </div>
                    <div className="card-foot">
                      <span className="card-title" title={a.name}>
                        {a.name}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
        {selected && <Inspector asset={selected} folders={folders} onClose={() => setSelId(null)} />}
      </div>
      {dragging && <div className="drop-hint">Drop to add to the library</div>}
    </div>
  );
}
