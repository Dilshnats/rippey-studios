import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  Music,
  Plus,
  Video,
  Volume2,
  VolumeX,
  ChevronLeft,
  ChevronRight,
  Circle,
  Diamond,
  Ghost,
  Pause,
  Play,
  Repeat,
  SkipBack,
  SkipForward,
  StepBack,
  StepForward,
  X,
  Flag,
  Trash,
} from 'lucide-react';
import { useEditor, useEditorApi } from '@/state/editor';
import { IconButton, pickFiles } from '@/components/ui/kit';
import { askText, openMenu, toast } from '@/components/ui/overlays';
import { addAsset } from '@/storage/repo';
import { decodeAudio, peaks } from '@/render/audio';
import type { AudioClip } from '@/model/types';
import { timecode } from '@/lib/time';
import { keyEasing, keyHas, keyProps, nextKeyframeFrame, prevKeyframeFrame } from '@/model/interpolate';
import {
  addAudioClip,
  addKeyframe,
  addMarker,
  findCamera,
  removeAudioClip,
  updateAudioClip,
  findObject,
  moveKeyframe,
  removeKeyframe,
  removeMarker,
  setKeyframeEasing,
  setObjectRange,
  shiftObjectTime,
} from '@/model/ops';
import { EASING_LABELS, PROP_LABELS } from '@/model/defaults';
import { ANIM_PROPS, type AnimProp, type Easing } from '@/model/types';
import { uid, round } from '@/lib/id';
import { PROP_ICONS } from './propIcons';

const PAD = 12;

function tickStep(ppf: number, fps: number): { minor: number; major: number } {
  const candidates = [1, 2, 5, 10, Math.round(fps / 2), fps, fps * 2, fps * 5, fps * 10, fps * 30, fps * 60];
  const major = candidates.find((c) => c * ppf >= 56) ?? fps * 60;
  const minorCands = [1, 2, 5, 10, Math.round(fps / 4), Math.round(fps / 2), fps, fps * 5];
  const minor = minorCands.find((c) => c * ppf >= 8 && major % c === 0) ?? major;
  return { minor, major };
}

export default function Timeline({ onResizeStart }: { onResizeStart: (e: React.PointerEvent) => void }) {
  const api = useEditorApi();
  const scene = useEditor((s) => s.scene);
  const frame = useEditor((s) => s.frame);
  const playing = useEditor((s) => s.playing);
  const loop = useEditor((s) => s.loop);
  const autoKey = useEditor((s) => s.autoKey);
  const onion = useEditor((s) => s.onion);
  const cameraView = useEditor((s) => s.cameraView);
  const range = useEditor((s) => s.range);
  const selectedId = useEditor((s) => s.selectedId);
  const selectedKey = useEditor((s) => s.selectedKey);
  const activeLayerId = useEditor((s) => s.activeLayerId);
  const set = useEditor((s) => s.set);
  const [ppf, setPpf] = useState(0);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  /** Objects showing their Position / Rotation / Size / Opacity rows. */
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);
  const namesRef = useRef<HTMLDivElement>(null);
  const total = scene.durationFrames;

  // Fit the whole duration on first show and when the duration changes a lot.
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const fit = () => setPpf(Math.max(1.5, Math.min(40, (el.clientWidth - PAD * 2) / Math.max(1, total))));
    if (!ppf) fit();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [total]);

  const x = (f: number) => PAD + f * ppf;
  const frameAt = (clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(total - 1, Math.round((clientX - r.left + el.scrollLeft - PAD) / ppf)));
  };

  // keep playhead visible while playing
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !ppf) return;
    const px = x(frame);
    if (px < el.scrollLeft + 20 || px > el.scrollLeft + el.clientWidth - 20) el.scrollLeft = px - el.clientWidth / 2;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, ppf]);

  const rows = useMemo(() => {
    const out: (
      | { kind: 'layer'; layerId: string }
      | { kind: 'obj'; layerId: string; objectId: string }
      | { kind: 'prop'; layerId: string; objectId: string; prop: AnimProp }
    )[] = [];
    for (const l of [...scene.layers].reverse()) {
      out.push({ kind: 'layer', layerId: l.id });
      if (collapsed[l.id]) continue;
      for (const o of [...l.objects].reverse()) {
        out.push({ kind: 'obj', layerId: l.id, objectId: o.id });
        if (expanded[o.id]) for (const prop of ANIM_PROPS) out.push({ kind: 'prop', layerId: l.id, objectId: o.id, prop });
      }
    }
    return out;
  }, [scene.layers, collapsed, expanded]);

  const layerById = (id: string) => scene.layers.find((l) => l.id === id)!;
  const objById = (lid: string, oid: string) => layerById(lid).objects.find((o) => o.id === oid)!;

  // ---------- ruler scrub / range ----------
  const onRulerDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    const st = api.getState();
    if (st.playing) st.setPlaying(false);
    const f0 = frameAt(e.clientX);
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const shift = e.shiftKey;
    if (shift) set({ range: { start: f0, end: f0 } });
    else st.setFrame(f0);
    const move = (ev: PointerEvent) => {
      const f = frameAt(ev.clientX);
      if (shift) set({ range: { start: Math.min(f0, f), end: Math.max(f0, f) } });
      else api.getState().setFrame(f);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      const r = api.getState().range;
      if (shift && r && r.start === r.end) set({ range: null });
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
  };

  const rulerMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    const f = frameAt(e.clientX);
    openMenu({ x: e.clientX, y: e.clientY }, [
      {
        label: `Add marker at ${f}`,
        icon: <Flag size={14} />,
        onClick: async () => {
          const label = await askText('Marker label', `Marker ${scene.markers.length + 1}`, 'Add');
          if (label) api.getState().apply((s) => addMarker(s, f, label));
        },
      },
      { label: 'Clear range', icon: <X size={14} />, disabled: !range, onClick: () => set({ range: null }) },
    ]);
  };

  // ---------- generic drag helper ----------
  const dragFrames = (e: React.PointerEvent, onDelta: (df: number) => void, onClick?: () => void, onEnd?: () => void) => {
    e.stopPropagation();
    if (e.button !== 0) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const f0 = frameAt(e.clientX);
    let started = false;
    const st = api.getState();
    if (st.playing) st.setPlaying(false);
    const move = (ev: PointerEvent) => {
      const df = frameAt(ev.clientX) - f0;
      if (!started) {
        if (!df) return;
        started = true;
        api.getState().begin();
      }
      onDelta(df);
    };
    const up = () => {
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
      if (started) {
        api.getState().end();
        onEnd?.();
      } else onClick?.();
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  /** Right-click menu for a key; with `prop`, for that property's part of it. */
  const keyMenu = (e: React.MouseEvent, objectId: string, keyId: string, prop?: AnimProp) => {
    e.preventDefault();
    e.stopPropagation();
    api.getState().select(objectId);
    set({ selectedKey: { objectId, keyId, prop } });
    const k = findObject(api.getState().scene, objectId)?.obj.keyframes.find((kf) => kf.id === keyId);
    const current = k && (prop ? keyEasing(k, prop) : k.eases ? undefined : k.easing);
    openMenu({ x: e.clientX, y: e.clientY }, [
      ...Object.entries(EASING_LABELS).map(([id, label]) => ({
        label,
        icon: id === current ? <Check size={14} /> : <span style={{ width: 14 }} />,
        onClick: () => api.getState().apply((s) => setKeyframeEasing(s, objectId, keyId, id as Easing, prop)),
      })),
      { divider: true, label: '' },
      {
        label: prop ? `Delete ${PROP_LABELS[prop].toLowerCase()} key` : 'Delete keyframe',
        icon: <Trash size={14} />,
        danger: true,
        onClick: () => api.getState().apply((s) => removeKeyframe(s, objectId, keyId, prop)),
      },
    ]);
  };

  const addSound = async () => {
    const [file] = await pickFiles('audio/*', false);
    if (!file) return;
    try {
      const asset = await addAsset(file, file.name, { category: 'music' });
      const duration = asset.duration ?? (await decodeAudio(asset.id)).duration;
      const clip: AudioClip = { id: uid('au'), assetId: asset.id, name: asset.name, startFrame: frame, offset: 0, duration, volume: 1 };
      api.getState().apply((s) => addAudioClip(s, clip));
    } catch {
      toast('That sound could not be read', 'error');
    }
  };

  const clipMenu = (e: React.MouseEvent, c: AudioClip) => {
    e.preventDefault();
    e.stopPropagation();
    const upd = (patch: Partial<AudioClip>) => api.getState().apply((s) => updateAudioClip(s, c.id, patch));
    openMenu({ x: e.clientX, y: e.clientY }, [
      { label: c.muted ? 'Unmute' : 'Mute', icon: c.muted ? <Volume2 size={14} /> : <VolumeX size={14} />, onClick: () => upd({ muted: !c.muted }) },
      ...[1, 0.75, 0.5, 0.25].map((v) => ({
        label: `Volume ${v * 100}%`,
        icon: Math.abs(c.volume - v) < 0.01 ? <Check size={14} /> : <span style={{ width: 14 }} />,
        onClick: () => upd({ volume: v }),
      })),
      { label: 'Start at playhead', icon: <span style={{ width: 14 }} />, onClick: () => upd({ startFrame: frame }) },
      { divider: true, label: '' },
      { label: 'Remove sound', icon: <Trash size={14} />, danger: true, onClick: () => api.getState().apply((s) => removeAudioClip(s, c.id)) },
    ]);
  };

  /** Select the `prop` key at `f` (after a property key was dragged it may have a new id). */
  const selectPropKeyAt = (objectId: string, f: number, prop: AnimProp) => {
    const k = findObject(api.getState().scene, objectId)?.obj.keyframes.find((kf) => kf.frame === f && keyHas(kf, prop));
    if (k) set({ selectedKey: { objectId, keyId: k.id, prop } });
  };

  const { minor, major } = tickStep(ppf || 1, scene.fps);
  const ticks: React.ReactNode[] = [];
  if (ppf) {
    for (let f = 0; f <= total; f += minor) {
      const isMajor = f % major === 0;
      ticks.push(<div key={f} className={`tick ${isMajor ? 'major' : ''}`} style={{ left: x(f) }} />);
      if (isMajor)
        ticks.push(
          <span key={`l${f}`} className="lbl" style={{ left: x(f) }}>
            {f % scene.fps === 0 ? `${f / scene.fps}s` : f}
          </span>,
        );
    }
  }
  const width = x(total) + PAD + 40;

  return (
    <div className="timeline">
      <div className="tl-resize" onPointerDown={onResizeStart} />
      <div className="tl-bar">
        <IconButton icon={SkipBack} size="sm" tip="Start" keyHint="Home" onClick={() => api.getState().setFrame(range?.start ?? 0)} />
        <IconButton
          icon={ChevronLeft}
          size="sm"
          tip="Previous keyframe"
          keyHint="Shift+,"
          disabled={prevKeyframeFrame(scene, frame) === undefined}
          onClick={() => api.getState().setFrame(prevKeyframeFrame(scene, frame)!)}
        />
        <IconButton icon={StepBack} size="sm" tip="Previous frame" keyHint="←" onClick={() => api.getState().setFrame(frame - 1)} />
        <IconButton icon={playing ? Pause : Play} tip={playing ? 'Pause' : 'Play'} keyHint="Space" active={playing} onClick={() => api.getState().setPlaying(!playing)} />
        <IconButton icon={StepForward} size="sm" tip="Next frame" keyHint="→" onClick={() => api.getState().setFrame(frame + 1)} />
        <IconButton
          icon={ChevronRight}
          size="sm"
          tip="Next keyframe"
          keyHint="Shift+."
          disabled={nextKeyframeFrame(scene, frame) === undefined}
          onClick={() => api.getState().setFrame(nextKeyframeFrame(scene, frame)!)}
        />
        <IconButton icon={SkipForward} size="sm" tip="End" keyHint="End" onClick={() => api.getState().setFrame(range?.end ?? total - 1)} />
        <span className="tc num" data-tip="Time (min:sec.frame) and frame number">
          {timecode(frame, scene.fps)}
          <span className="f">
            {frame} / {total - 1}
          </span>
        </span>
        <IconButton icon={Repeat} size="sm" tip="Loop playback" active={loop} onClick={() => set({ loop: !loop })} />
        <div className="divider-v" />
        <IconButton
          icon={Circle}
          className="rec"
          size="sm"
          tip={autoKey ? 'Auto-key ON: changes add keyframes at the playhead' : 'Auto-key OFF: changes shift the whole animation'}
          active={autoKey}
          onClick={() => set({ autoKey: !autoKey })}
        />
        <IconButton icon={Ghost} size="sm" tip="Onion skin (see nearby frames)" active={onion} onClick={() => set({ onion: !onion })} />
        <IconButton
          icon={Video}
          size="sm"
          tip={findCamera(scene) ? 'Look through the camera while paused (playback always does)' : 'No camera yet (add one in Layers)'}
          disabled={!findCamera(scene)}
          active={cameraView && !!findCamera(scene)}
          onClick={() => set({ cameraView: !cameraView })}
        />
        {range && (
          <span className="chip on num" data-tip="Selected range (Shift+drag on the ruler). Playback and exports use it.">
            {range.start}–{range.end}
            <span className="x" onClick={() => set({ range: null })}>
              <X size={12} />
            </span>
          </span>
        )}
        <div className="grow" />
        <span className="mini num">
          {scene.fps} fps · {(total / scene.fps).toFixed(1)}s
        </span>
        <div className="divider-v" />
        <span className="mini" data-tip="Timeline zoom">
          <input type="range" min={1.5} max={40} step={0.5} value={ppf || 1.5} onChange={(e) => setPpf(+e.target.value)} aria-label="Timeline zoom" />
        </span>
      </div>
      <div className="tl-body">
        <div className="tl-names" ref={namesRef}>
          <div className="tl-names-inner" id="tl-names-inner">
            <div className="tl-name-head">
              <Diamond size={11} /> Layers & objects
            </div>
            {rows.map((r) => {
              if (r.kind === 'layer') {
                const l = layerById(r.layerId);
                return (
                  <div key={r.layerId} className={`tl-name layer ${l.id === activeLayerId ? 'sel' : ''}`} onClick={() => set({ activeLayerId: l.id })}>
                    <span
                      style={{ display: 'inline-grid' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        setCollapsed({ ...collapsed, [l.id]: !collapsed[l.id] });
                      }}
                    >
                      {collapsed[l.id] ? <ChevronRight size={13} /> : <ChevronDown size={13} />}
                    </span>
                    <span style={{ opacity: l.visible ? 1 : 0.45 }}>{l.name}</span>
                  </div>
                );
              }
              const o = objById(r.layerId, r.objectId);
              if (r.kind === 'prop') {
                const Icon = PROP_ICONS[r.prop];
                const animated = o.keyframes.some((k) => keyHas(k, r.prop));
                return (
                  <div
                    key={`${o.id}:${r.prop}`}
                    className={`tl-name prop ${animated ? 'anim' : ''}`}
                    onClick={() => api.getState().select(o.id)}
                    data-tip={`${PROP_LABELS[r.prop]} keys · double-click the row to add one`}
                  >
                    <Icon size={12} />
                    <span>{PROP_LABELS[r.prop]}</span>
                  </div>
                );
              }
              const open = !!expanded[o.id];
              return (
                <div key={o.id} className={`tl-name obj ${o.id === selectedId ? 'sel' : ''}`} onClick={() => api.getState().select(o.id)}>
                  <span
                    className="tw"
                    data-tip={open ? 'Hide property rows' : 'Show position, rotation, size and opacity keys'}
                    onClick={(e) => {
                      e.stopPropagation();
                      setExpanded({ ...expanded, [o.id]: !open });
                    }}
                  >
                    {open ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </span>
                  <span>{o.name}</span>
                </div>
              );
            })}
            <div className="tl-name sound" data-tip="Music and sound effects">
              <Music size={12} />
              <span className="grow">Sound</span>
              <span className="tw" data-tip="Add a sound at the playhead" onClick={addSound}>
                <Plus size={12} />
              </span>
            </div>
          </div>
        </div>
        <div
          className="tl-scroll"
          ref={scrollRef}
          onScroll={(e) => {
            const inner = namesRef.current?.firstElementChild as HTMLElement | null;
            if (inner) inner.style.transform = `translateY(${-e.currentTarget.scrollTop}px)`;
          }}
        >
          <div className="tl-content" style={{ width, minHeight: '100%' }}>
            <div className="tl-ruler" onPointerDown={onRulerDown} onContextMenu={rulerMenu} data-tip="Click to scrub · Shift+drag to select a range · Right-click for markers">
              {ticks}
              {scene.markers.map((m) => (
                <div
                  key={m.id}
                  className="marker"
                  style={{ left: x(m.frame) }}
                  data-tip={m.label}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    api.getState().setFrame(m.frame);
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    openMenu({ x: e.clientX, y: e.clientY }, [
                      { label: 'Delete marker', icon: <Trash size={14} />, danger: true, onClick: () => api.getState().apply((s) => removeMarker(s, m.id)) },
                    ]);
                  }}
                />
              ))}
            </div>
            {rows.map((r) => {
              if (r.kind === 'layer') {
                const l = layerById(r.layerId);
                const frames = [...new Set(l.objects.flatMap((o) => o.keyframes.map((k) => k.frame)))];
                return (
                  <div key={r.layerId} className="tl-row layer" onPointerDown={(e) => e.button === 0 && api.getState().setFrame(frameAt(e.clientX))}>
                    {frames.map((f) => (
                      <div key={f} className="tl-key layer-key filled" style={{ left: x(f) }} />
                    ))}
                  </div>
                );
              }
              const o = objById(r.layerId, r.objectId);
              if (r.kind === 'prop') {
                const p = r.prop;
                return (
                  <div
                    key={`${o.id}:${p}`}
                    className="tl-row prop"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      api.getState().select(o.id);
                      api.getState().setFrame(frameAt(e.clientX));
                    }}
                    onDoubleClick={(e) => {
                      const f = frameAt(e.clientX);
                      api.getState().apply((s) => addKeyframe(s, o.id, f, api.getState().easing, [p]));
                      selectPropKeyAt(o.id, f, p);
                    }}
                  >
                    {o.keyframes
                      .filter((k) => keyHas(k, p))
                      .map((k) => {
                        const e = keyEasing(k, p);
                        return (
                          <div
                            key={k.id}
                            className={`tl-key ${k.frame === frame ? 'filled' : ''} ${selectedKey?.keyId === k.id && selectedKey.prop === p ? 'sel' : ''} ${e === 'hold' ? 'hold' : ''}`}
                            style={{ left: x(k.frame) }}
                            data-tip={`${PROP_LABELS[p]} · frame ${k.frame} · ${EASING_LABELS[e]} · drag to move · right-click for easing`}
                            onContextMenu={(ev) => keyMenu(ev, o.id, k.id, p)}
                            onDoubleClick={(ev) => ev.stopPropagation()}
                            onPointerDown={(ev) => {
                              if (ev.button !== 0) return;
                              api.getState().select(o.id);
                              set({ selectedKey: { objectId: o.id, keyId: k.id, prop: p } });
                              const startFrame = k.frame;
                              const newId = uid('kf');
                              let to = startFrame;
                              dragFrames(
                                ev,
                                (df) => {
                                  to = Math.max(0, Math.min(total - 1, startFrame + df));
                                  api.getState().preview((base) => moveKeyframe(base, o.id, k.id, to, p, newId));
                                  api.getState().setFrame(to);
                                  selectPropKeyAt(o.id, to, p);
                                },
                                () => api.getState().setFrame(k.frame),
                                () => selectPropKeyAt(o.id, to, p),
                              );
                            }}
                          />
                        );
                      })}
                  </div>
                );
              }
              const inF = o.inFrame ?? 0;
              const outF = o.outFrame ?? total - 1;
              const sel = o.id === selectedId;
              return (
                <div
                  key={o.id}
                  className="tl-row"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    api.getState().select(o.id);
                    api.getState().setFrame(frameAt(e.clientX));
                  }}
                >
                  <div
                    className={`tl-bar-obj ${sel ? 'sel' : ''}`}
                    style={{ left: x(inF), width: Math.max(4, x(outF) - x(inF)) }}
                    data-tip="Drag to slide in time · drag edges to trim"
                    onPointerDown={(e) => {
                      api.getState().select(o.id);
                      dragFrames(
                        e,
                        (df) => api.getState().preview((base) => shiftObjectTime(base, o.id, df)),
                        () => api.getState().setFrame(frameAt(e.clientX)),
                      );
                    }}
                  >
                    <div
                      className="grip l"
                      onPointerDown={(e) =>
                        dragFrames(e, (df) => api.getState().preview((base) => {
                          const b = base.layers.flatMap((l) => l.objects).find((ob) => ob.id === o.id)!;
                          return setObjectRange(base, o.id, (b.inFrame ?? 0) + df, b.outFrame);
                        }))
                      }
                    />
                    <div
                      className="grip r"
                      onPointerDown={(e) =>
                        dragFrames(e, (df) => api.getState().preview((base) => {
                          const b = base.layers.flatMap((l) => l.objects).find((ob) => ob.id === o.id)!;
                          return setObjectRange(base, o.id, b.inFrame, (b.outFrame ?? base.durationFrames - 1) + df);
                        }))
                      }
                    />
                  </div>
                  {o.keyframes.map((k) => (
                    <div
                      key={k.id}
                      className={`tl-key ${k.frame === frame ? 'filled' : ''} ${selectedKey?.keyId === k.id && !selectedKey.prop ? 'sel' : ''} ${k.easing === 'hold' ? 'hold' : ''} ${k.props ? 'part' : ''}`}
                      style={{ left: x(k.frame) }}
                      data-tip={`Frame ${k.frame} · ${k.props ? keyProps(k).map((p) => PROP_LABELS[p]).join(', ') : 'All properties'} · ${EASING_LABELS[k.easing]} · drag to move · right-click for easing`}
                      onContextMenu={(e) => keyMenu(e, o.id, k.id)}
                      onPointerDown={(e) => {
                        if (e.button !== 0) return;
                        api.getState().select(o.id);
                        set({ selectedKey: { objectId: o.id, keyId: k.id } });
                        const startFrame = k.frame;
                        dragFrames(
                          e,
                          (df) => {
                            api.getState().preview((base) => moveKeyframe(base, o.id, k.id, startFrame + df));
                            api.getState().setFrame(startFrame + df);
                          },
                          () => api.getState().setFrame(k.frame),
                        );
                      }}
                    />
                  ))}
                </div>
              );
            })}
            <div className="tl-row sound" onPointerDown={(e) => e.button === 0 && api.getState().setFrame(frameAt(e.clientX))}>
              {(scene.audio ?? []).map((c) => (
                <div
                  key={c.id}
                  className={`tl-clip ${c.muted ? 'muted' : ''}`}
                  style={{ left: x(c.startFrame), width: Math.max(6, c.duration * scene.fps * ppf) }}
                  data-tip={`${c.name} · ${round(c.duration, 1)}s · drag to move · right-click for volume`}
                  onContextMenu={(e) => clipMenu(e, c)}
                  onPointerDown={(e) => {
                    const start = c.startFrame;
                    dragFrames(e, (df) => api.getState().preview((base) => updateAudioClip(base, c.id, { startFrame: start + df })));
                  }}
                >
                  <Wave clip={c} />
                  <span className="nm">
                    {c.muted ? <VolumeX size={11} /> : <Volume2 size={11} />} {c.name}
                  </span>
                </div>
              ))}
            </div>
            {range && <div className="tl-range" style={{ left: x(range.start), width: Math.max(1, x(range.end) - x(range.start)) }} />}
            <div className="tl-end" style={{ left: x(total - 1), width: 40 + PAD + ppf }} />
            <div className="tl-playhead" style={{ left: x(frame) }} />
          </div>
        </div>
      </div>
    </div>
  );
}

/** Waveform of a clip, drawn once per size. */
function Wave({ clip }: { clip: AudioClip }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let live = true;
    decodeAudio(clip.assetId)
      .then((buf) => {
        const c = ref.current;
        if (!live || !c) return;
        const w = Math.min(4000, Math.max(8, Math.round(c.clientWidth)));
        const h = Math.max(8, c.clientHeight);
        c.width = w;
        c.height = h;
        const ctx = c.getContext('2d')!;
        const pk = peaks(buf, clip.offset, clip.duration, w);
        ctx.fillStyle = 'rgba(125, 211, 252, 0.55)';
        for (let i = 0; i < w; i++) {
          const lo = pk[i * 2];
          const hi = pk[i * 2 + 1];
          ctx.fillRect(i, h / 2 - hi * (h / 2), 1, Math.max(1, (hi - lo) * (h / 2)));
        }
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [clip.assetId, clip.offset, clip.duration]);
  return <canvas ref={ref} className="wave" />;
}
