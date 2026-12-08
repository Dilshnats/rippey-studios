import {
  ArrowDown,
  ArrowUp,
  ChevronLeft,
  ChevronRight,
  Copy,
  Diamond,
  ImageIcon,
  Link2,
  Link2Off,
  PenLine,
  Shapes,
  Trash,
  Eraser,
  CornerDownRight,
  CornerDownLeft,
  X,
  Camera,
  Video,
} from 'lucide-react';
import { useState } from 'react';
import { useEditor, useEditorApi } from '@/state/editor';
import { IconButton, ScrubNumber } from '@/components/ui/kit';
import { isAnimated, keyEasing, keyframeAt, keyHas, nextKeyframeFrame, prevKeyframeFrame, transformAt } from '@/model/interpolate';
import {
  addKeyframe,
  applyTransformEdit,
  clearKeyframes,
  findObject,
  moveObjectToLayer,
  removeKeyframe,
  reorderObject,
  setDuration,
  setFps,
  setKeyframeEasing,
  setObjectRange,
  updateObject,
} from '@/model/ops';
import { ANIM_PROPS, type AnimProp, type BlendMode, type Easing, type ShapeObject, type Transform } from '@/model/types';

const BLEND_LABELS: Record<BlendMode, string> = {
  normal: 'Normal',
  add: 'Add (glow)',
  screen: 'Screen',
  multiply: 'Multiply',
  overlay: 'Overlay',
  color: 'Color',
  saturation: 'Saturation (gray)',
};
import { EASING_LABELS, FPS_OPTIONS, PROP_LABELS } from '@/model/defaults';
import { PROP_ICONS } from './propIcons';
import { round } from '@/lib/id';
import { deleteSelected, duplicateSelected } from './actions';
import { produce } from 'immer';

function useTransformEditor(objectId: string) {
  const api = useEditorApi();
  const change = (patch: Partial<Transform>) => {
    const st = api.getState();
    const fn = (base: typeof st.scene) => applyTransformEdit(base, objectId, patch, st.frame, st.autoKey, st.easing);
    if (st.txBase) st.preview(fn);
    else st.apply(fn);
  };
  return { change, begin: () => api.getState().begin(), end: () => api.getState().end() };
}

function ObjectProps({ id, onThumb }: { id: string; onThumb?: () => void }) {
  const api = useEditorApi();
  const scene = useEditor((s) => s.scene);
  const frame = useEditor((s) => s.frame);
  const mode = useEditor((s) => s.mode);
  const selectedKey = useEditor((s) => s.selectedKey);
  const apply = useEditor((s) => s.apply);
  const [linkScale, setLinkScale] = useState(true);
  const f = findObject(scene, id);
  const { change, begin, end } = useTransformEditor(id);
  if (!f) return null;
  const o = f.obj;
  const t = transformAt(o, frame);
  const kHere = keyframeAt(o, frame);
  const fullHere = !!kHere && !kHere.props;
  const keyedHere = (p: AnimProp) => !!kHere && keyHas(kHere, p);
  /** Field colour: keyed at this frame, animated elsewhere, or still. */
  const keyCls = (p: AnimProp) => (keyedHere(p) ? 'keyed' : isAnimated(o, p) ? 'animated' : '');
  const locked = f.layer.locked;
  const picked = selectedKey?.objectId === id ? o.keyframes.find((k) => k.id === selectedKey.keyId) : undefined;
  const activeKey = picked || kHere;
  const activeProp = picked ? selectedKey?.prop : undefined;
  const TypeIcon = o.type === 'image' ? ImageIcon : o.type === 'drawing' ? PenLine : o.type === 'camera' ? Video : Shapes;

  const scaleChange = (axis: 'scaleX' | 'scaleY', pct: number) => {
    const v = pct / 100;
    if (linkScale) {
      const ratio = t[axis] !== 0 ? v / t[axis] : 1;
      change(axis === 'scaleX' ? { scaleX: v, scaleY: t.scaleY * ratio } : { scaleY: v, scaleX: t.scaleX * ratio });
    } else change({ [axis]: v });
  };

  return (
    <>
      <div className="prop-section">
        <div className="prop-row" style={{ marginTop: 0 }}>
          <TypeIcon size={15} color="var(--accent)" />
          <input
            className="input sm"
            value={o.name}
            onChange={(e) => apply((s) => updateObject(s, id, { name: e.target.value }))}
            onKeyDown={(e) => e.stopPropagation()}
            aria-label="Name"
          />
        </div>
        <div className="prop-row">
          <select
            className="select sm"
            value={f.layer.id}
            onChange={(e) => apply((s) => moveObjectToLayer(s, id, e.target.value))}
            data-tip="Layer"
            aria-label="Layer"
          >
            {[...scene.layers].reverse().map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
          <IconButton icon={ArrowUp} size="sm" tip="Bring forward" keyHint="]" onClick={() => apply((s) => reorderObject(s, id, 'up'))} />
          <IconButton icon={ArrowDown} size="sm" tip="Send backward" keyHint="[" onClick={() => apply((s) => reorderObject(s, id, 'down'))} />
          <IconButton icon={Copy} size="sm" tip="Duplicate" keyHint="Ctrl+D" onClick={() => duplicateSelected(api)} />
          <IconButton icon={Trash} size="sm" tip="Delete" keyHint="Del" onClick={() => deleteSelected(api)} />
        </div>
      </div>

      <div className="prop-section" style={locked ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
        <h3>
          Transform<span className="grow" />
          {onThumb && <IconButton icon={Camera} size="xs" tip="Use this frame as the project thumbnail" onClick={onThumb} />}
        </h3>
        <div className="prop-grid">
          <ScrubNumber label="X" value={t.x} digits={1} className={keyCls('position')} onBegin={begin} onEnd={end} onChange={(v) => change({ x: v })} />
          <ScrubNumber label="Y" value={t.y} digits={1} className={keyCls('position')} onBegin={begin} onEnd={end} onChange={(v) => change({ y: v })} />
          <ScrubNumber label="W%" value={round(t.scaleX * 100, 1)} digits={1} className={keyCls('scale')} onBegin={begin} onEnd={end} onChange={(v) => scaleChange('scaleX', v)} tip="Scale X" />
          <div style={{ display: 'flex', gap: 4 }}>
            <ScrubNumber label="H%" value={round(t.scaleY * 100, 1)} digits={1} className={keyCls('scale')} onBegin={begin} onEnd={end} onChange={(v) => scaleChange('scaleY', v)} tip="Scale Y" />
            <IconButton icon={linkScale ? Link2 : Link2Off} size="sm" tip={linkScale ? 'Scale linked' : 'Scale unlinked'} active={linkScale} onClick={() => setLinkScale(!linkScale)} />
          </div>
          <ScrubNumber label="°" value={t.rotation} digits={1} className={keyCls('rotation')} onBegin={begin} onEnd={end} onChange={(v) => change({ rotation: v })} tip="Rotation" />
          <ScrubNumber
            label="α"
            value={round(t.opacity * 100, 0)}
            digits={0}
            min={0}
            max={100}
            suffix="%"
            className={keyCls('opacity')}
            onBegin={begin}
            onEnd={end}
            onChange={(v) => change({ opacity: v / 100 })}
            tip="Opacity"
          />
        </div>
        <div className="prop-row">
          <span className="lab">Opacity</span>
          <input
            type="range"
            min={0}
            max={100}
            value={Math.round(t.opacity * 100)}
            onPointerDown={begin}
            onPointerUp={end}
            onChange={(e) => change({ opacity: +e.target.value / 100 })}
            aria-label="Opacity"
          />
        </div>
        {o.type !== 'camera' && (
          <div className="prop-row">
            <span className="lab">Blend</span>
            <select
              className="select sm"
              value={o.blend ?? 'normal'}
              onChange={(e) => apply((s) => updateObject(s, id, { blend: e.target.value === 'normal' ? undefined : (e.target.value as BlendMode) }))}
              data-tip="How it mixes with what is below (Add = glow)"
              aria-label="Blend"
            >
              {Object.entries(BLEND_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>

      {mode === 'project' && (
        <div className="prop-section" style={locked ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
          <h3>
            <Diamond size={12} /> Keyframes<span className="grow" />
            <span className="num" style={{ textTransform: 'none', letterSpacing: 0 }}>
              {o.keyframes.length}
            </span>
          </h3>
          <div className="prop-row" style={{ marginTop: 0 }}>
            <IconButton
              icon={ChevronLeft}
              size="sm"
              tip="Previous keyframe"
              keyHint="Shift+,"
              disabled={prevKeyframeFrame(scene, frame, id) === undefined}
              onClick={() => api.getState().setFrame(prevKeyframeFrame(scene, frame, id)!)}
            />
            <button
              className={`key-btn ${fullHere ? 'on' : kHere ? 'part' : ''}`}
              data-tip={fullHere ? 'Remove keyframe here' : 'Key all properties here'}
              data-key="K"
              onClick={() => apply((s) => (fullHere ? removeKeyframe(s, id, kHere!.id) : addKeyframe(s, id, frame, api.getState().easing)))}
            >
              <Diamond size={14} />
            </button>
            <IconButton
              icon={ChevronRight}
              size="sm"
              tip="Next keyframe"
              keyHint="Shift+."
              disabled={nextKeyframeFrame(scene, frame, id) === undefined}
              onClick={() => api.getState().setFrame(nextKeyframeFrame(scene, frame, id)!)}
            />
            <select
              className="select sm"
              disabled={!activeKey}
              value={activeKey ? (activeProp ? keyEasing(activeKey, activeProp) : activeKey.easing) : ''}
              onChange={(e) => activeKey && apply((s) => setKeyframeEasing(s, id, activeKey.id, e.target.value as Easing, activeProp))}
              data-tip={activeProp ? `${PROP_LABELS[activeProp]} easing to its next key` : 'Easing from this keyframe to the next'}
              aria-label="Easing"
            >
              {!activeKey && <option value="">Easing</option>}
              {Object.entries(EASING_LABELS).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <IconButton icon={X} size="sm" tip="Clear all keyframes (keep current pose)" disabled={!o.keyframes.length} onClick={() => apply((s) => clearKeyframes(s, id, frame))} />
          </div>
          <div className="prop-row prop-keys">
            {ANIM_PROPS.map((p) => {
              const Icon = PROP_ICONS[p];
              const on = keyedHere(p);
              return (
                <button
                  key={p}
                  className={`pkey ${on ? 'on' : isAnimated(o, p) ? 'anim' : ''}`}
                  data-tip={on ? `${PROP_LABELS[p]}: remove key here` : `${PROP_LABELS[p]}: key here`}
                  aria-label={`${PROP_LABELS[p]} key`}
                  aria-pressed={on}
                  onClick={() => apply((s) => (on ? removeKeyframe(s, id, kHere!.id, p) : addKeyframe(s, id, frame, api.getState().easing, [p])))}
                >
                  <Icon size={13} />
                  <Diamond size={9} />
                </button>
              );
            })}
          </div>
          <div className="prop-row">
            <span className="lab">Visible</span>
            <ScrubNumber
              label="in"
              value={o.inFrame ?? 0}
              digits={0}
              min={0}
              tip="First visible frame"
              onChange={(v) => apply((s) => setObjectRange(s, id, v, o.outFrame))}
            />
            <IconButton icon={CornerDownRight} size="xs" tip="Start at playhead" onClick={() => apply((s) => setObjectRange(s, id, frame, o.outFrame))} />
            <ScrubNumber
              label="out"
              value={o.outFrame ?? scene.durationFrames - 1}
              digits={0}
              min={0}
              tip="Last visible frame"
              onChange={(v) => apply((s) => setObjectRange(s, id, o.inFrame, v))}
            />
            <IconButton icon={CornerDownLeft} size="xs" tip="End at playhead" onClick={() => apply((s) => setObjectRange(s, id, o.inFrame, frame))} />
          </div>
        </div>
      )}

      {o.type === 'shape' && <ShapeProps o={o} />}
      {o.type === 'drawing' && (
        <div className="prop-section">
          <h3>
            Drawing<span className="grow" />
            <span className="num" style={{ textTransform: 'none', letterSpacing: 0 }}>
              {o.strokes.length} strokes
            </span>
          </h3>
          <button
            className="btn sm"
            disabled={!o.strokes.length}
            onClick={() => apply((s) => updateObject(s, id, { strokes: o.strokes.slice(0, -1) }))}
            data-tip="Remove the last stroke of this drawing"
          >
            <Eraser size={13} /> Remove last stroke
          </button>
        </div>
      )}
    </>
  );
}

function ShapeProps({ o }: { o: ShapeObject }) {
  const apply = useEditor((s) => s.apply);
  const upd = (patch: Partial<ShapeObject>, key?: string) => apply((s) => updateObject(s, o.id, patch), key && `${key}:${o.id}`);
  const begin = () => undefined;
  const end = () => undefined;
  return (
    <div className="prop-section">
      <h3>Style</h3>
      {o.shape !== 'line' && (
        <div className="prop-row" style={{ marginTop: 0 }}>
          <span className="lab">Fill</span>
          <input type="color" className="color-input" value={o.fill ?? '#ffffff'} onChange={(e) => upd({ fill: e.target.value }, 'fill')} aria-label="Fill color" />
          <button className={`chip ${o.fill ? '' : 'on'}`} onClick={() => upd({ fill: o.fill ? null : '#ff5c9e' })}>
            None
          </button>
        </div>
      )}
      <div className="prop-row">
        <span className="lab">Line</span>
        <input type="color" className="color-input" value={o.stroke ?? '#000000'} onChange={(e) => upd({ stroke: e.target.value, strokeWidth: o.strokeWidth || 4 }, 'stroke')} aria-label="Line color" />
        <ScrubNumber label="px" value={o.strokeWidth} digits={1} min={0} max={200} onBegin={begin} onEnd={end} onChange={(v) => upd({ strokeWidth: v, stroke: o.stroke ?? '#000000' }, 'width')} tip="Line width" />
      </div>
    </div>
  );
}

function SceneProps({ onThumb }: { onThumb?: () => void }) {
  const scene = useEditor((s) => s.scene);
  const mode = useEditor((s) => s.mode);
  const apply = useEditor((s) => s.apply);
  const setBg = (bg: string) => apply((s) => produce(s, (d) => void (d.background = bg)), 'background');
  return (
    <div className="prop-section">
      <h3>
        Scene<span className="grow" />
        {onThumb && <IconButton icon={Camera} size="xs" tip="Use this frame as the project thumbnail" onClick={onThumb} />}
      </h3>
      {mode === 'project' && (
        <>
          <div className="prop-grid">
            <ScrubNumber label="W" value={scene.width} digits={0} min={16} max={4096} tip="Width (px)" onChange={(v) => apply((s) => produce(s, (d) => void (d.width = Math.round(v))))} />
            <ScrubNumber label="H" value={scene.height} digits={0} min={16} max={4096} tip="Height (px)" onChange={(v) => apply((s) => produce(s, (d) => void (d.height = Math.round(v))))} />
          </div>
          <div className="prop-row">
            <span className="lab">FPS</span>
            <select className="select sm" value={scene.fps} onChange={(e) => apply((s) => setFps(s, +e.target.value))} aria-label="Frame rate">
              {[...new Set([...FPS_OPTIONS, scene.fps])].sort((a, b) => a - b).map((f) => (
                <option key={f} value={f}>
                  {f} fps
                </option>
              ))}
            </select>
          </div>
          <div className="prop-row">
            <span className="lab">Length</span>
            <ScrubNumber
              label="s"
              value={scene.durationFrames / scene.fps}
              digits={2}
              step={0.1}
              min={0.1}
              max={600}
              tip="Duration in seconds"
              onChange={(v) => apply((s) => setDuration(s, v * s.fps))}
            />
            <ScrubNumber label="f" value={scene.durationFrames} digits={0} min={1} max={36000} tip="Duration in frames" onChange={(v) => apply((s) => setDuration(s, v))} />
          </div>
        </>
      )}
      <div className="prop-row">
        <span className="lab">Background</span>
        <input type="color" className="color-input" value={scene.background} onChange={(e) => setBg(e.target.value)} aria-label="Background color" />
        <span className="dim num" style={{ fontSize: 11.5 }}>
          {scene.background}
        </span>
      </div>
    </div>
  );
}

export default function PropertiesPanel({ onThumb }: { onThumb?: () => void }) {
  const selectedId = useEditor((s) => s.selectedId);
  return selectedId ? <ObjectProps id={selectedId} onThumb={onThumb} /> : <SceneProps onThumb={onThumb} />;
}
