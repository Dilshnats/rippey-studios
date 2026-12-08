// Small helper for writing keyframes in code: set position, rotation, scale and
// opacity at any frame on their own timing, then turn them into studio keys.
import { uid } from '@/lib/id';
import { ANIM_PROPS, type AnimProp, type Easing, type Keyframe, type Transform } from '@/model/types';

interface Entry {
  frame: number;
  eases: Map<AnimProp, Easing>;
  v: Partial<Transform>;
}

export class Track {
  private keys = new Map<number, Entry>();

  constructor(public base: Transform) {}

  private at(frame: number): Entry {
    const f = Math.max(0, Math.round(frame));
    let e = this.keys.get(f);
    if (!e) {
      e = { frame: f, eases: new Map(), v: {} };
      this.keys.set(f, e);
    }
    return e;
  }

  pos(frame: number, x: number, y: number, ease: Easing = 'linear'): this {
    const e = this.at(frame);
    e.eases.set('position', ease);
    e.v.x = x;
    e.v.y = y;
    return this;
  }

  rot(frame: number, deg: number, ease: Easing = 'linear'): this {
    const e = this.at(frame);
    e.eases.set('rotation', ease);
    e.v.rotation = deg;
    return this;
  }

  scale(frame: number, sx: number, sy = sx, ease: Easing = 'linear'): this {
    const e = this.at(frame);
    e.eases.set('scale', ease);
    e.v.scaleX = sx;
    e.v.scaleY = sy;
    return this;
  }

  alpha(frame: number, a: number, ease: Easing = 'linear'): this {
    const e = this.at(frame);
    e.eases.set('opacity', ease);
    e.v.opacity = a;
    return this;
  }

  get size(): number {
    return this.keys.size;
  }

  /** Keys sorted by frame, one per frame, each listing only the groups it sets. */
  build(): Keyframe[] {
    return [...this.keys.values()]
      .filter((e) => e.eases.size > 0)
      .sort((a, b) => a.frame - b.frame)
      .map((e) => {
        const props = ANIM_PROPS.filter((p) => e.eases.has(p));
        const easing = e.eases.get(props[0])!;
        const eases: Partial<Record<AnimProp, Easing>> = {};
        for (const p of props) if (e.eases.get(p) !== easing) eases[p] = e.eases.get(p)!;
        const k: Keyframe = {
          id: uid('kf'),
          frame: e.frame,
          easing,
          ...this.base,
          ...e.v,
        };
        if (props.length < ANIM_PROPS.length) k.props = props;
        if (Object.keys(eases).length) k.eases = eases;
        return k;
      });
  }
}
