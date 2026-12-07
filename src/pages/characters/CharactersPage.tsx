import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  ClipboardCopy,
  Ellipsis,
  FilePlus2,
  ImagePlus,
  Lock,
  Palette,
  Plus,
  Search,
  Trash,
  Users,
  X,
  ImageIcon,
  Star,
} from 'lucide-react';
import { Empty, IconButton, PageHeader, TagInput, Thumb, pickFiles } from '@/components/ui/kit';
import { askConfirm, askText, openMenu, toast } from '@/components/ui/overlays';
import { useLive } from '@/storage/hooks';
import { addAsset, get, list, listAssets, put, remove } from '@/storage/repo';
import { addImageAssetToProject } from '@/storage/projectOps';
import type { Asset, Character, LabeledImage } from '@/model/types';
import { uid } from '@/lib/id';
import { characterPromptText } from '@/ai/context';
import ProjectPicker from '@/components/ProjectPicker';

type GalleryKey = 'references' | 'expressions' | 'poses' | 'styles' | 'animationRefs';

const GALLERIES: { key: GalleryKey; label: string }[] = [
  { key: 'references', label: 'Reference images' },
  { key: 'expressions', label: 'Expressions' },
  { key: 'poses', label: 'Poses' },
  { key: 'styles', label: 'Art styles' },
  { key: 'animationRefs', label: 'Animation references' },
];

function newCharacter(name: string): Character {
  const now = Date.now();
  return {
    id: uid('ch'),
    name,
    description: '',
    references: [],
    views: {},
    expressions: [],
    poses: [],
    styles: [],
    animationRefs: [],
    palette: [],
    rules: [],
    tags: [],
    createdAt: now,
    updatedAt: now,
  };
}

async function uploadFor(c: Character, accept = 'image/*', multiple = true): Promise<Asset[]> {
  const files = await pickFiles(accept, multiple);
  const out: Asset[] = [];
  for (const f of files) out.push(await addAsset(f, f.name, { category: 'characters', tags: [c.name.toLowerCase()] }));
  return out;
}

function Profile({ id }: { id: string }) {
  const nav = useNavigate();
  const c = useLive(['characters'], () => get<Character>('characters', id), [id]);
  const assets = useLive(['assets'], listAssets);
  const thumbs = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a])), [assets]);
  const [desc, setDesc] = useState('');
  const [rule, setRule] = useState('');
  const [picking, setPicking] = useState<string | null>(null);
  useEffect(() => setDesc(c?.description ?? ''), [c?.id, c?.description]);

  if (c === undefined) return null;
  if (!c)
    return (
      <Empty icon={Users} label="Character not found">
        <button className="btn" onClick={() => nav('/characters')}>
          Back
        </button>
      </Empty>
    );

  const save = (patch: Partial<Character>) => put('characters', { ...c, ...patch, updatedAt: Date.now() });
  const thumb = (assetId?: string) => (assetId ? thumbs.get(assetId)?.thumbnail : undefined);

  const imageMenu = (el: HTMLElement | { x: number; y: number }, img: LabeledImage, key: GalleryKey) =>
    openMenu(el, [
      { label: 'Set as cover', icon: <Star size={14} />, onClick: () => save({ coverAssetId: img.assetId }) },
      { label: 'Add to project…', icon: <FilePlus2 size={14} />, onClick: () => setPicking(img.assetId) },
      {
        label: 'Rename',
        onClick: async () => {
          const label = await askText('Label', img.label, 'Save');
          if (label) save({ [key]: c[key].map((x) => (x.id === img.id ? { ...x, label } : x)) });
        },
      },
      { divider: true, label: '' },
      { label: 'Remove', icon: <X size={14} />, danger: true, onClick: () => save({ [key]: c[key].filter((x) => x.id !== img.id) }) },
    ]);

  const viewSlot = (k: 'front' | 'side' | 'back') => (
    <div className="view-slot" key={k}>
      <button
        className="card"
        style={{ padding: 0 }}
        onClick={async (e) => {
          if (c.views[k]) {
            openMenu(e.currentTarget, [
              {
                label: 'Replace',
                icon: <ImagePlus size={14} />,
                onClick: async () => {
                  const [a] = await uploadFor(c, 'image/*', false);
                  if (a) save({ views: { ...c.views, [k]: a.id } });
                },
              },
              { label: 'Add to project…', icon: <FilePlus2 size={14} />, onClick: () => setPicking(c.views[k]!) },
              { label: 'Remove', icon: <X size={14} />, danger: true, onClick: () => save({ views: { ...c.views, [k]: undefined } }) },
            ]);
          } else {
            const [a] = await uploadFor(c, 'image/*', false);
            if (a) save({ views: { ...c.views, [k]: a.id } });
          }
        }}
      >
        <Thumb src={thumb(c.views[k])} aspect={3 / 4} icon={ImagePlus} />
      </button>
      <span className="cap">{k}</span>
    </div>
  );

  return (
    <div className="page">
      <PageHeader icon={Users} title={c.name}>
        <IconButton icon={ArrowLeft} tip="All characters" onClick={() => nav('/characters')} />
        <button
          className="btn"
          onClick={async () => {
            await navigator.clipboard.writeText(characterPromptText(c));
            toast('AI rules copied');
          }}
          data-tip="Copy name, rules and colors as text for any AI tool"
        >
          <ClipboardCopy size={15} /> Copy AI rules
        </button>
        <button className="btn primary" disabled={!c.coverAssetId} onClick={() => setPicking(c.coverAssetId!)} data-tip={c.coverAssetId ? 'Place the cover picture in a project' : 'Add a cover picture first'}>
          <FilePlus2 size={15} /> Use in project
        </button>
        <IconButton
          icon={Ellipsis}
          tip="More"
          onClick={(e) =>
            openMenu(e.currentTarget, [
              {
                label: 'Rename',
                onClick: async () => {
                  const name = await askText('Rename character', c.name, 'Rename');
                  if (name) save({ name });
                },
              },
              {
                label: 'Delete character',
                icon: <Trash size={14} />,
                danger: true,
                onClick: async () => {
                  if (await askConfirm(`Delete ${c.name}?`, { body: 'Pictures stay in the Asset Library.', ok: 'Delete', danger: true })) {
                    await remove('characters', c.id);
                    nav('/characters');
                  }
                },
              },
            ])
          }
        />
      </PageHeader>
      <div className="page-body">
        <div className="char-wrap">
          <div>
            <button
              className="card"
              style={{ padding: 0, width: '100%' }}
              data-tip="Change cover picture"
              onClick={async () => {
                const [a] = await uploadFor(c, 'image/*', false);
                if (a) save({ coverAssetId: a.id, references: [...c.references, { id: uid('li'), assetId: a.id, label: a.name }] });
              }}
            >
              <Thumb src={thumb(c.coverAssetId)} aspect={1} icon={ImagePlus} cover />
            </button>
            <div className="field" style={{ marginTop: 12 }}>
              <label>Description</label>
              <textarea className="textarea" value={desc} onChange={(e) => setDesc(e.target.value)} onBlur={() => desc !== c.description && save({ description: desc })} placeholder="Who is this character?" />
            </div>
            <div className="field">
              <label>Tags</label>
              <TagInput tags={c.tags} onChange={(tags) => save({ tags })} />
            </div>
          </div>
          <div>
            <div className="char-block">
              <div className="section-label">
                <Lock size={11} /> Permanent design rules
              </div>
              {c.rules.map((r) => (
                <div key={r.id} className="rule">
                  <Lock size={14} className="lock" />
                  <span className="t">{r.text}</span>
                  <IconButton icon={X} size="xs" tip="Remove rule" onClick={() => save({ rules: c.rules.filter((x) => x.id !== r.id) })} />
                </div>
              ))}
              <form
                className="btn-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!rule.trim()) return;
                  save({ rules: [...c.rules, { id: uid('rl'), text: rule.trim() }] });
                  setRule('');
                }}
              >
                <input className="input" style={{ flex: 1 }} placeholder="e.g. Always three legs" value={rule} onChange={(e) => setRule(e.target.value)} />
                <button className="btn" type="submit" disabled={!rule.trim()}>
                  <Plus size={15} /> Rule
                </button>
              </form>
            </div>

            <div className="char-block">
              <div className="section-label">Turnaround</div>
              <div className="grid3" style={{ maxWidth: 480 }}>
                {viewSlot('front')}
                {viewSlot('side')}
                {viewSlot('back')}
              </div>
            </div>

            <div className="char-block">
              <div className="section-label">
                <Palette size={11} /> Colors
              </div>
              <div className="btn-row">
                {c.palette.map((p) => (
                  <div key={p.id} style={{ display: 'grid', justifyItems: 'center', gap: 3 }}>
                    <label className="swatch big" style={{ background: p.hex, position: 'relative' }} data-tip={`${p.name} ${p.hex} · right-click to remove`}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        openMenu({ x: e.clientX, y: e.clientY }, [
                          {
                            label: 'Rename',
                            onClick: async () => {
                              const name = await askText('Color name', p.name, 'Save');
                              if (name) save({ palette: c.palette.map((x) => (x.id === p.id ? { ...x, name } : x)) });
                            },
                          },
                          { label: 'Remove', danger: true, onClick: () => save({ palette: c.palette.filter((x) => x.id !== p.id) }) },
                        ]);
                      }}
                    >
                      <input
                        type="color"
                        value={p.hex}
                        style={{ opacity: 0, position: 'absolute', inset: 0, cursor: 'pointer' }}
                        onChange={(e) => save({ palette: c.palette.map((x) => (x.id === p.id ? { ...x, hex: e.target.value.toUpperCase() } : x)) })}
                      />
                    </label>
                    <span className="dim" style={{ fontSize: 10.5 }}>
                      {p.name}
                    </span>
                  </div>
                ))}
                <button
                  className="gal-add swatch big"
                  data-tip="Add color"
                  onClick={async () => {
                    const name = await askText('Color name', `Color ${c.palette.length + 1}`, 'Add');
                    if (name) save({ palette: [...c.palette, { id: uid('pc'), name, hex: '#FF5C9E' }] });
                  }}
                >
                  <Plus size={16} />
                </button>
              </div>
            </div>

            {GALLERIES.map((g) => (
              <div className="char-block" key={g.key}>
                <div className="section-label">
                  {g.label}
                  <span className="dim num" style={{ textTransform: 'none' }}>
                    {c[g.key].length || ''}
                  </span>
                </div>
                <div className="gal">
                  {c[g.key].map((img) => (
                    <div key={img.id} className="gal-item">
                      <div
                        className="card"
                        onClick={(e) => imageMenu(e.currentTarget, img, g.key)}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          imageMenu({ x: e.clientX, y: e.clientY }, img, g.key);
                        }}
                      >
                        <Thumb src={thumb(img.assetId)} aspect={1} icon={ImageIcon} />
                      </div>
                      <div className="lbl" title={img.label}>
                        {img.label}
                      </div>
                    </div>
                  ))}
                  <button
                    className="gal-add"
                    data-tip={`Add ${g.label.toLowerCase()}`}
                    onClick={async () => {
                      const added = await uploadFor(c, g.key === 'animationRefs' ? 'image/*,video/*' : 'image/*');
                      if (added.length) {
                        const fresh = (await get<Character>('characters', c.id)) ?? c;
                        await put('characters', {
                          ...fresh,
                          [g.key]: [...fresh[g.key], ...added.map((a) => ({ id: uid('li'), assetId: a.id, label: a.name }))],
                          coverAssetId: fresh.coverAssetId ?? added.find((a) => a.kind === 'image')?.id,
                          updatedAt: Date.now(),
                        });
                      }
                    }}
                  >
                    <Plus size={20} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
      {picking && (
        <ProjectPicker
          title={`Add ${c.name} to project`}
          onClose={() => setPicking(null)}
          onPick={async (pid) => {
            const asset = thumbs.get(picking);
            setPicking(null);
            if (!asset) return;
            const p = await addImageAssetToProject(pid, asset, c.id);
            if (p) {
              toast(`${c.name} added to ${p.name}`);
              nav(`/studio/${p.id}`);
            } else toast('Only pictures can be placed', 'info');
          }}
        />
      )}
    </div>
  );
}

export default function CharactersPage() {
  const { characterId } = useParams();
  const nav = useNavigate();
  const characters = useLive(['characters'], () => list<Character>('characters'));
  const assets = useLive(['assets'], listAssets);
  const thumbs = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a.thumbnail])), [assets]);
  const [q, setQ] = useState('');
  if (characterId) return <Profile id={characterId} />;

  const create = async () => {
    const name = await askText('New character', '', 'Create');
    if (!name) return;
    const c = newCharacter(name);
    await put('characters', c);
    nav(`/characters/${c.id}`);
  };
  const shown = (characters ?? []).filter((c) => c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.updatedAt - a.updatedAt);

  return (
    <div className="page">
      <PageHeader icon={Users} title="Characters">
        <div className="search">
          <Search size={14} />
          <input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <button className="btn primary" onClick={create}>
          <Plus size={15} /> New character
        </button>
      </PageHeader>
      <div className="page-body">
        <div className="grid" style={{ ['--card' as string]: '180px' }}>
          <button className="new-card" onClick={create} data-tip="New character" style={{ aspectRatio: '1 / 1.18' }}>
            <Plus size={28} />
          </button>
          {shown.map((c) => (
            <div key={c.id} className="card" onClick={() => nav(`/characters/${c.id}`)}>
              <Thumb src={c.coverAssetId ? thumbs.get(c.coverAssetId) : undefined} aspect={1} icon={Users} cover />
              <div className="tl">
                {c.rules.length > 0 && (
                  <span className="badge" data-tip={`${c.rules.length} permanent rules`}>
                    <Lock size={10} /> {c.rules.length}
                  </span>
                )}
              </div>
              <div className="card-foot">
                <span className="card-title">{c.name}</span>
                <span className="btn-row" style={{ gap: 2 }}>
                  {c.palette.slice(0, 4).map((p) => (
                    <span key={p.id} style={{ width: 10, height: 10, borderRadius: 3, background: p.hex, display: 'inline-block' }} />
                  ))}
                </span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
