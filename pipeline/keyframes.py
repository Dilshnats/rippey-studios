"""Keyframes: the sharpest frames of a shot in the original film, at full quality.

    python keyframes.py PRODUCTION SHOT [--every 0.5] [--start S --end S]

Decodes every frame of the shot as lossless PNG at the video's own size, scores each for sharpness (variance of
the Laplacian, so motion-blurred frames score low) and keeps the first frame, the last frame and the sharpest frame
in each --every seconds between them. Writes keyframes/SHOT/ in the production folder:
    fNNNNN.png        a keyframe (NNNNN = 0-based frame number in the original, the numbering assemble.py uses)
    fixed/fNNNNN.png  its corrected version, made by any tool (kept when this runs again)
    keyframes.json    {"shot", "fps", "size", "start", "end", "frames": [{"frame", "time", "sharpness", "role",
                       "file", "fixed"?}]}
    sheet.jpg         every keyframe, labelled (corrected ones next to their original)
and adds SHOT to "keyframes" in production.json, so the Productions page shows them.
"""
import argparse
import json
import shutil
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageDraw

from rs_tools import ffmpeg_bin, production

THUMB_W = 480


def extract(video, first, count, fps, folder):
    """Frames first..first+count-1 as 0001.png... (the same exact seek assemble.py uses)."""
    folder.mkdir(parents=True, exist_ok=True)
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{(first - 0.25) / fps:.6f}",
                    "-i", str(video), "-frames:v", str(count), "-fps_mode", "passthrough", str(folder / "%04d.png")],
                   check=True)
    got = sorted(folder.glob("*.png"))
    if len(got) != count:
        raise SystemExit(f"expected {count} frames from {first}, got {len(got)}")
    return got


def sharpness(path):
    g = cv2.imread(str(path), cv2.IMREAD_GRAYSCALE)
    return float(cv2.Laplacian(g, cv2.CV_64F).var())


def pick(scores, fps, every):
    """Indexes to keep: the first, the last and the sharpest in each window of `every` seconds between them, at
    least half a window from any other keyframe."""
    n = len(scores)
    keep = {0: "first", n - 1: "last"}
    step = max(1, round(every * fps))
    gap = max(1, step // 2)
    for a in range(0, n, step):
        free = [i for i in range(a, min(a + step, n)) if all(abs(i - k) >= gap for k in keep)]
        if free:
            keep[max(free, key=lambda i: scores[i])] = "sharpest"
    return sorted(keep.items())


def tile(path, label):
    im = Image.open(path).convert("RGB")
    im = im.resize((THUMB_W, round(im.height * THUMB_W / im.width)))
    ImageDraw.Draw(im).text((6, 6), label, fill=(255, 255, 0))
    return im


def sheet(folder, frames, out):
    """Four keyframes a row; with corrections, one row per keyframe: original | fixed."""
    pairs = any(f.get("fixed") for f in frames)
    tiles = []
    for f in frames:
        label = f"{f['frame']}  {f['time']:.2f}s  {f['role']}  sharp {f['sharpness']:.0f}"
        tiles.append(tile(folder / f["file"], label))
        if pairs:
            tiles.append(tile(folder / f["fixed"], label + "  FIXED") if f.get("fixed") else None)
    cols = 2 if pairs else 4
    h = tiles[0].height
    W = Image.new("RGB", (THUMB_W * cols, h * ((len(tiles) + cols - 1) // cols)))
    for i, im in enumerate(tiles):
        if im is not None:
            W.paste(im, ((i % cols) * THUMB_W, (i // cols) * h))
    W.save(out, quality=88)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("production")
    ap.add_argument("shot")
    ap.add_argument("--every", type=float, default=0.5, help="seconds per window between the first and last frame")
    ap.add_argument("--start", type=float)
    ap.add_argument("--end", type=float)
    a = ap.parse_args()
    P = production(a.production)
    meta = json.loads((P / "production.json").read_text(encoding="utf-8"))
    fps = meta["info"]["fps"]
    shot = next((s for s in meta["shots"] if s["id"] == a.shot), None)
    start = a.start if a.start is not None else shot["start"]
    end = a.end if a.end is not None else shot["end"]
    first, last = round(start * fps), round(end * fps)  # frames first..last-1, like a cut piece
    out = P / "keyframes" / a.shot
    tmp = out / "_all"
    if tmp.exists():
        shutil.rmtree(tmp)
    frames = extract(P / meta["original"], first, last - first, fps, tmp)
    scores = [sharpness(f) for f in frames]
    for old in out.glob("f*.png"):
        old.unlink()
    kept = []
    for i, role in pick(scores, fps, a.every):
        n = first + i
        name = f"f{n:05d}.png"
        shutil.copyfile(frames[i], out / name)
        entry = {"frame": n, "time": round(n / fps, 3), "sharpness": round(scores[i], 1), "role": role, "file": name}
        if (out / "fixed" / name).exists():
            entry["fixed"] = f"fixed/{name}"
        kept.append(entry)
    shutil.rmtree(tmp)
    h, w = cv2.imread(str(out / kept[0]["file"])).shape[:2]
    manifest = {"shot": a.shot, "fps": fps, "size": [w, h], "start": start, "end": end, "frames": kept,
                "sharpness": {"min": round(min(scores), 1), "median": round(float(np.median(scores)), 1),
                              "max": round(max(scores), 1)}}
    (out / "keyframes.json").write_bytes((json.dumps(manifest, indent=1) + "\n").encode("utf-8"))
    sheet(out, kept, out / "sheet.jpg")
    meta = json.loads((P / "production.json").read_text(encoding="utf-8"))  # re-read: write only this change
    listed = sorted(set(meta.get("keyframes", [])) | {a.shot})
    if listed != meta.get("keyframes"):
        meta["keyframes"] = listed
        (P / "production.json").write_bytes((json.dumps(meta, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    print(f"{a.shot}: {len(kept)} keyframes of {len(frames)} frames ({w}x{h}) in {out}")
    for k in kept:
        print(f"  {k['file']}  {k['time']:7.3f}s  {k['role']:8s} sharpness {k['sharpness']}")


if __name__ == "__main__":
    main()
