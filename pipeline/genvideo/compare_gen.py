"""Side-by-side check of a generated shot against the original footage.

    python compare_gen.py OUT_DIR --orig ORIG_DIR --orig-first 346 --orig-count 97 --gen "GEN_GLOB" [--gen-fps 16]
                          [--guide GUIDE_DIR] [--size 832x480] [--label "Wan VACE 1.3B"]
                          [--also "EARLIER_GLOB" --also-label "E2"]

ORIG_DIR holds the original frames fNNNNN.png (30 fps); GEN_GLOB matches the generated frames in order; GUIDE_DIR the
guide frames ####.png at 30 fps (first = 0001). Writes OUT_DIR/compare.mp4 (original | generated, 30 fps, the
generated frame shown is the one nearest in time, no interpolation) and OUT_DIR/compare.jpg (rows at five times:
original | guide | generated). --also puts an earlier try's frames (same fps) between the original and the new one,
to see what a change did.
"""
import argparse
import glob
import subprocess
import sys
import tempfile
from pathlib import Path

import cv2
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
sys.dont_write_bytecode = True
from rs_tools import ffmpeg_bin  # noqa: E402


def fit(img, w, h):
    ih, iw = img.shape[:2]
    s = max(w / iw, h / ih)
    r = cv2.resize(img, (round(iw * s), round(ih * s)), interpolation=cv2.INTER_AREA)
    y0, x0 = (r.shape[0] - h) // 2, (r.shape[1] - w) // 2
    return r[y0:y0 + h, x0:x0 + w]


def label(img, text):
    out = img.copy()
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, 0.55, 1)
    cv2.rectangle(out, (8, 8), (20 + tw, 18 + th), (0, 0, 0), -1)
    cv2.putText(out, text, (14, 13 + th), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1, cv2.LINE_AA)
    return out


def guide_img(path, top, w, h):
    g = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if g.ndim == 2:
        g = cv2.cvtColor(np.clip(g.astype(np.float32) / top * 255, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
    return fit(g, w, h)


def main():
    p = argparse.ArgumentParser()
    p.add_argument("out")
    p.add_argument("--orig", required=True)
    p.add_argument("--orig-first", type=int, required=True)
    p.add_argument("--orig-count", type=int, required=True)
    p.add_argument("--orig-fps", type=float, default=30.0)
    p.add_argument("--gen", required=True)
    p.add_argument("--gen-fps", type=float, default=16.0)
    p.add_argument("--guide", default="")
    p.add_argument("--size", default="832x480")
    p.add_argument("--label", default="Generated")
    p.add_argument("--also", default="", help="an earlier try's frames, shown between the original and the new one")
    p.add_argument("--also-label", default="Earlier try")
    a = p.parse_args()
    w, h = map(int, a.size.split("x"))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    clips = []
    for pattern, name in ([(a.also, a.also_label)] if a.also else []) + [(a.gen, a.label)]:
        files = sorted(glob.glob(pattern))
        if not files:
            raise SystemExit(f"no generated frames match {pattern}")
        clips.append(([fit(cv2.imread(f), w, h) for f in files], name))
    orig = [Path(a.orig) / f"f{a.orig_first + k:05d}.png" for k in range(a.orig_count)]

    def at(frames, t):
        return frames[min(len(frames) - 1, round(t * a.gen_fps))]

    with tempfile.TemporaryDirectory() as tmp:
        for k, f in enumerate(orig):
            t = k / a.orig_fps
            row = [label(fit(cv2.imread(str(f)), w, h), "OpenArt original")]
            row += [label(at(frames, t), name) for frames, name in clips]
            cv2.imwrite(f"{tmp}/{k:04d}.png", np.hstack(row))
        subprocess.run([ffmpeg_bin(), "-v", "error", "-y", "-framerate", str(a.orig_fps), "-i", f"{tmp}/%04d.png",
                        "-c:v", "libx264", "-crf", "16", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                        str(out / "compare.mp4")], check=True)
    guide = sorted(Path(a.guide).glob("*.png")) if a.guide else []
    top = max(float(cv2.imread(str(g), cv2.IMREAD_UNCHANGED).max()) for g in guide) if guide else 1.0
    times = [i * (a.orig_count - 1) / a.orig_fps / 4 for i in range(5)]
    rows = []
    for t in times:
        k = min(a.orig_count - 1, round(t * a.orig_fps))
        cells = [label(fit(cv2.imread(str(orig[k])), w, h), f"OpenArt {t:.1f}s")]
        if guide:
            cells.append(label(guide_img(guide[min(len(guide) - 1, k)], top, w, h), "depth guide (Blender)"))
        cells += [label(at(frames, t), name) for frames, name in clips]
        rows.append(np.hstack(cells))
    sheet = np.vstack(rows)
    sheet = cv2.resize(sheet, (sheet.shape[1] // 2, sheet.shape[0] // 2), interpolation=cv2.INTER_AREA)
    cv2.imwrite(str(out / "compare.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 88])
    print(f"wrote {out / 'compare.mp4'} ({len(orig)} frames) and {out / 'compare.jpg'}")


if __name__ == "__main__":
    main()
