import { useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Diamond,
  Eye,
  EyeOff,
  ImageIcon,
  Layers,
  Lock,
  LockOpen,
  Monitor,
  PenLine,
  Plus,
  Shapes,
  Trash,
  Video,
} from 'lucide-react';
import { useEditor, useEditorApi } from '@/state/editor';
import { IconButton, InlineEdit } from '@/components/ui/kit';
import { askConfirm } from '@/components/ui/overlays';
import { addCamera, addLayer, moveLayer, removeLayer, updateLayer } from '@/model/ops';
import type { SceneObject } from '@/model/types';

const typeIcon = (o: SceneObject) => (o.type === 'image' ? ImageIcon : o.type === 'drawing' ? PenLine : o.type === 'camera' ? Video : Shapes);

export default function LayersPanel() {
  const api = useEditorApi();
  const scene = useEditor((s) => s.scene);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const selectedId = useEditor((s) => s.selectedId);
  const apply = useEditor((s) => s.apply);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const layers = [...scene.layers].reverse();

  const del = async (id: string, name: string, count: number) => {
    if (count && !(await askConfirm(`Delete layer "${name}"?`, { body: `${count} object${count > 1 ? 's' : ''} on it will be removed (undo restores).`, ok: 'Delete', danger: true })))
      return;
    apply((s) => removeLayer(s, id));
  };

  return (
    <>
      <div className="layers-head">
        <Layers size={13} color="var(--text-2)" style={{ marginRight: 6 }} />
        <span className="t">Layers</span>
        <IconButton
          icon={Plus}
          size="sm"
          tip="New layer"
          onClick={() => {
            let id = '';
            apply((s) => {
              const r = addLayer(s, undefined, api.getState().activeLayerId);
              id = r.id;
              return r.scene;
            });
            if (id) api.getState().set({ activeLayerId: id });
          }}
        />
        <IconButton
          icon={Video}
          size="sm"
          tip="Camera (zoom, pan, shake)"
          onClick={() => {
            let id = '';
            apply((s) => {
              const r = addCamera(s);
              id = r.id;
              return r.scene;
            });
            if (id) api.getState().select(id);
          }}
        />
        <IconButton icon={ArrowUp} size="sm" tip="Move layer up" onClick={() => apply((s) => moveLayer(s, activeLayerId, 'up'))} />
        <IconButton icon={ArrowDown} size="sm" tip="Move layer down" onClick={() => apply((s) => moveLayer(s, activeLayerId, 'down'))} />
      </div>
      <div className="layers-list">
        {layers.map((l) => (
          <div key={l.id}>
            <div
              className={`lrow ${l.id === activeLayerId ? 'active' : ''} ${l.visible ? '' : 'dimmed'}`}
              onClick={() => api.getState().set({ activeLayerId: l.id })}
            >
              <IconButton
                icon={collapsed[l.id] ? ChevronRight : ChevronDown}
                size="xs"
                onClick={(e) => {
                  e.stopPropagation();
                  setCollapsed({ ...collapsed, [l.id]: !collapsed[l.id] });
                }}
                ariaLabel="Expand"
              />
              <span className="name">
                <InlineEdit value={l.name} onChange={(name) => apply((s) => updateLayer(s, l.id, { name }))} />
              </span>
              <span className="cnt num">{l.objects.length || ''}</span>
              <IconButton
                icon={l.visible ? Eye : EyeOff}
                size="xs"
                tip={l.visible ? 'Hide layer' : 'Show layer'}
                className={l.visible ? '' : 'active'}
                onClick={(e) => {
                  e.stopPropagation();
                  apply((s) => updateLayer(s, l.id, { visible: !l.visible }));
                }}
              />
              <IconButton
                icon={Monitor}
                size="xs"
                tip={l.screen ? 'Screen layer: stays still when the camera moves' : 'Moves with the camera (click to pin to the screen)'}
                className={l.screen ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  apply((s) => updateLayer(s, l.id, { screen: !l.screen || undefined }));
                }}
              />
              <IconButton
                icon={l.locked ? Lock : LockOpen}
                size="xs"
                tip={l.locked ? 'Unlock layer' : 'Lock layer'}
                className={l.locked ? 'active' : ''}
                onClick={(e) => {
                  e.stopPropagation();
                  apply((s) => updateLayer(s, l.id, { locked: !l.locked }));
                }}
              />
              <IconButton
                icon={Trash}
                size="xs"
                tip="Delete layer"
                disabled={scene.layers.length <= 1}
                onClick={(e) => {
                  e.stopPropagation();
                  del(l.id, l.name, l.objects.length);
                }}
              />
            </div>
            {!collapsed[l.id] &&
              [...l.objects].reverse().map((o) => {
                const Icon = typeIcon(o);
                return (
                  <div key={o.id} className={`orow ${o.id === selectedId ? 'sel' : ''}`} onClick={() => api.getState().select(o.id)}>
                    <Icon size={13} />
                    <span className="name">{o.name}</span>
                    {o.keyframes.length > 0 && (
                      <span className="kf num" data-tip={`${o.keyframes.length} keyframes`}>
                        <Diamond size={9} fill="currentColor" />
                        {o.keyframes.length}
                      </span>
                    )}
                  </div>
                );
              })}
          </div>
        ))}
      </div>
    </>
  );
}
