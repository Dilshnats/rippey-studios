"""A gray guide for fix_keyframe.py: a render of the right position (blender/still.py with the characters hidden)
turned to grayscale, with its tones matched to the original frame. Unlike a depth guide it says which pieces are
black, so the repaint keeps every piece's side and shape; the prompt then names the colours.

    python gray_guide.py RENDER.png DEPTH.png ORIGINAL.png OUT.png [--roll DEG] [--match x0,y0,x1,y1] [--bg x0,y0,x1,y1]

RENDER and DEPTH (blender/depth_pass.py, same frame and hidden objects) come from the matched camera; --roll adds the
footage camera's roll when comparing them with ORIGINAL. Tones are matched by quantiles inside --match (in the
original's pixels; default: the bottom quarter, where the board is in most shots), using only pixels the depth pass
shows. Pixels the depth pass leaves empty (nothing nearer than its far limit) get the original's median inside --bg
(default: the top right corner, plain background in most shots). OUT keeps the render's framing: give
fix_keyframe.py the same --roll.
"""
import argparse
import sys
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.dont_write_bytecode = True
from prep_inputs import roll  # noqa: E402


def box(spec, w, h, default):
    x0, y0, x1, y1 = map(int, spec.split(",")) if spec else default(w, h)
    return slice(y0, y1), slice(x0, x1)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("render")
    ap.add_argument("depth")
    ap.add_argument("original")
    ap.add_argument("out")
    ap.add_argument("--roll", type=float, default=0.0)
    ap.add_argument("--match", default="")
    ap.add_argument("--bg", default="")
    a = ap.parse_args()
    orig = cv2.imread(a.original, cv2.IMREAD_GRAYSCALE)
    h, w = orig.shape
    ren = cv2.imread(a.render, cv2.IMREAD_GRAYSCALE)
    dep = cv2.imread(a.depth, cv2.IMREAD_UNCHANGED)
    if ren is None or dep is None or ren.shape != (h, w) or dep.shape[:2] != (h, w):
        raise SystemExit(f"RENDER and DEPTH must be {w}x{h} like ORIGINAL")
    shown = dep > 0 if dep.ndim == 2 else dep[..., 0] > 0
    framed = roll(ren, a.roll).astype(np.float32)
    framed_shown = roll(shown.astype(np.uint8), a.roll) > 0
    sel = np.zeros((h, w), bool)
    sel[box(a.match, w, h, lambda w, h: (0, h * 3 // 4, w, h))] = True
    sel &= framed_shown
    if sel.sum() < 1000:
        raise SystemExit("too few board pixels inside --match to match tones")
    qs = np.linspace(0, 1, 101)
    src = np.maximum.accumulate(np.quantile(framed[sel], qs) + qs * 1e-3)
    dst = np.quantile(orig[sel].astype(np.float32), qs)
    out = np.interp(ren.astype(np.float32), src, dst)
    out[~shown] = float(np.median(orig[box(a.bg, w, h, lambda w, h: (w * 3 // 4, 0, w, h // 4))]))
    g = np.clip(out, 0, 255).astype(np.uint8)
    cv2.imwrite(a.out, cv2.merge([g, g, g]))
    print(f"gray guide {a.out}: tones matched on {int(sel.sum())} px, background {np.median(out[~shown]):.0f}")


if __name__ == "__main__":
    main()
