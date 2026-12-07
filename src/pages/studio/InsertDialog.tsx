import { useMemo, useState } from 'react';
import { Images, Search, Users } from 'lucide-react';
import { Modal } from '@/components/ui/overlays';
import { Empty, Segmented, Thumb } from '@/components/ui/kit';
import { useLive } from '@/storage/hooks';
import { list, listAssets } from '@/storage/repo';
import type { Asset, Character } from '@/model/types';
import { useEditorApi } from '@/state/editor';
import { addAssetToScene, addCharacterToScene } from './actions';
import { CATEGORY_LABELS } from '@/model/defaults';

/** Pick a character or library image to place on the canvas. */
export default function InsertDialog({ onClose, initialTab = 'characters' }: { onClose: () => void; initialTab?: 'characters' | 'assets' }) {
  const api = useEditorApi();
  const [tab, setTab] = useState<'characters' | 'assets'>(initialTab);
  const [q, setQ] = useState('');
  const characters = useLive(['characters'], () => list<Character>('characters'));
  const assets = useLive(['assets'], listAssets);
  const thumbs = useMemo(() => new Map((assets ?? []).map((a) => [a.id, a.thumbnail])), [assets]);
  const ql = q.toLowerCase();
  const images = (assets ?? []).filter((a) => a.kind === 'image' && (a.name.toLowerCase().includes(ql) || a.tags.some((t) => t.includes(ql))));
  const chars = (characters ?? []).filter((c) => c.name.toLowerCase().includes(ql));

  return (
    <Modal title="Insert" icon={<Images size={16} color="var(--accent)" />} onClose={onClose} width={720}>
      <div className="btn-row" style={{ marginBottom: 12 }}>
        <Segmented
          value={tab}
          onChange={setTab}
          options={[
            { value: 'characters', label: 'Characters', icon: Users },
            { value: 'assets', label: 'Images', icon: Images },
          ]}
        />
        <div className="search" style={{ marginLeft: 'auto' }}>
          <Search size={14} />
          <input className="input" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
        </div>
      </div>
      <div style={{ maxHeight: '60vh', overflow: 'auto' }}>
        {tab === 'characters' &&
          (chars.length ? (
            <div className="grid" style={{ ['--card' as string]: '130px', gap: 10 }}>
              {chars.map((c) => {
                const pics = [c.coverAssetId, c.views.front, c.views.side, c.views.back, ...c.poses.map((p) => p.assetId), ...c.expressions.map((p) => p.assetId)].filter(Boolean) as string[];
                return (
                  <div key={c.id} className="card" onClick={() => addCharacterToScene(api, c).then(onClose)} data-tip={`${pics.length} pictures`}>
                    <Thumb src={c.coverAssetId ? thumbs.get(c.coverAssetId) : undefined} aspect={1} icon={Users} />
                    <div className="card-foot">
                      <span className="card-title">{c.name}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty icon={Users} label="No characters" />
          ))}
        {tab === 'assets' &&
          (images.length ? (
            <div className="grid" style={{ ['--card' as string]: '120px', gap: 10 }}>
              {images.map((a: Asset) => (
                <div
                  key={a.id}
                  className="card"
                  onClick={() => {
                    if (addAssetToScene(api, a)) onClose();
                  }}
                  data-tip={`${CATEGORY_LABELS[a.category]} · ${a.width}×${a.height}`}
                >
                  <Thumb src={a.thumbnail} aspect={1} />
                  <div className="card-foot">
                    <span className="card-title">{a.name}</span>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <Empty icon={Images} label="No images in the library" />
          ))}
      </div>
    </Modal>
  );
}
