"""Split a video into shots and make contact sheets.

    python shots.py VIDEO OUTDIR [--threshold 0.28] [--min-gap 0.5]
    python shots.py VIDEO OUTDIR --dense START END [--step 0.25]

Writes OUTDIR/shots.json, OUTDIR/scene_scores.txt, OUTDIR/thumbs/ and OUTDIR/sheet_NN.jpg.
--dense makes one sheet of frames every STEP seconds between START and END (for fast action).
"""
import argparse
import json
import re
import subprocess
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from rs_tools import ffmpeg_bin

THUMB_W = 384


def probe(video):
    out = subprocess.run(
        [ffmpeg_bin("ffprobe"), "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height,r_frame_rate,nb_frames:format=duration", "-of", "json", str(video)],
        capture_output=True, text=True, check=True).stdout
    j = json.loads(out)
    s = j["streams"][0]
    num, den = (int(x) for x in s["r_frame_rate"].split("/"))
    return {"width": s["width"], "height": s["height"], "fps": num / den,
            "frames": int(s.get("nb_frames") or 0), "duration": float(j["format"]["duration"])}


def scene_scores(video, outdir):
    path = outdir / "scene_scores.txt"
    if not path.exists():
        subprocess.run(
            [ffmpeg_bin("ffmpeg"), "-hide_banner", "-loglevel", "error", "-threads", "2", "-i", str(video),
             "-vf", f"select='gte(scene,0)',metadata=print:file={path.name}", "-an", "-f", "null", "-"],
            cwd=outdir, check=True)
    rows, t = [], None
    for line in path.read_text().splitlines():
        m = re.search(r"pts_time:([\d.]+)", line)
        if m:
            t = float(m.group(1))
            continue
        m = re.search(r"scene_score=([\d.]+)", line)
        if m and t is not None:
            rows.append((t, float(m.group(1))))
    return rows


def find_shots(rows, info, threshold, min_gap):
    cuts = [0.0]
    for t, s in rows:
        if s >= threshold and t - cuts[-1] >= min_gap:
            cuts.append(t)
    cuts.append(info["duration"])
    shots = []
    for i in range(len(cuts) - 1):
        a, b = cuts[i], cuts[i + 1]
        shots.append({"id": f"S{i + 1:02d}", "start": round(a, 3), "end": round(b, 3),
                      "length": round(b - a, 3)})
    return shots


def grab(video, times, fps, outdir):
    """Extract one JPEG per time (seconds) in a single ffmpeg pass. Returns paths in the given order."""
    outdir.mkdir(parents=True, exist_ok=True)
    idx = sorted({max(0, round(t * fps)) for t in times})
    expr = "+".join(f"eq(n\\,{n})" for n in idx)
    for old in outdir.glob("g_*.jpg"):
        old.unlink()
    subprocess.run(
        [ffmpeg_bin("ffmpeg"), "-hide_banner", "-loglevel", "error", "-threads", "2", "-i", str(video),
         "-vf", f"select='{expr}',scale={THUMB_W}:-2", "-fps_mode", "passthrough", "-q:v", "3",
         str(outdir / "g_%04d.jpg")], check=True)
    files = sorted(outdir.glob("g_*.jpg"))
    by_frame = dict(zip(idx, files))
    return [by_frame[max(0, round(t * fps))] for t in times]


def font(size):
    for name in ("arialbd.ttf", "arial.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            pass
    return ImageFont.load_default(size=size)


def sheet(cells, cols, path, title=None):
    """cells: list of (image_path, label). Grid of thumbnails with a label bar on each."""
    first = Image.open(cells[0][0])
    w, h = first.size
    bar = 26
    top = 34 if title else 0
    rows = (len(cells) + cols - 1) // cols
    img = Image.new("RGB", (cols * w + (cols + 1) * 4, top + rows * (h + bar + 4) + 4), (18, 18, 22))
    d = ImageDraw.Draw(img)
    f = font(17)
    if title:
        d.text((8, 6), title, fill=(255, 220, 120), font=font(20))
    for i, (p, label) in enumerate(cells):
        r, c = divmod(i, cols)
        x, y = 4 + c * (w + 4), top + 4 + r * (h + bar + 4)
        img.paste(Image.open(p), (x, y + bar))
        d.text((x + 4, y + 3), label, fill=(235, 235, 235), font=f)
    img.save(path, quality=88)
    return path


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("outdir")
    ap.add_argument("--threshold", type=float, default=0.28)
    ap.add_argument("--min-gap", type=float, default=0.5)
    ap.add_argument("--per-sheet", type=int, default=8)
    ap.add_argument("--dense", nargs=2, type=float, metavar=("START", "END"))
    ap.add_argument("--step", type=float, default=0.25)
    a = ap.parse_args()
    video, outdir = Path(a.video).resolve(), Path(a.outdir).resolve()
    outdir.mkdir(parents=True, exist_ok=True)
    info = probe(video)

    if a.dense:
        s, e = a.dense
        n = int((e - s) / a.step) + 1
        times = [round(s + i * a.step, 3) for i in range(n)]
        files = grab(video, times, info["fps"], outdir / "dense")
        name = outdir / f"dense_{s:06.2f}_{e:06.2f}.jpg"
        sheet([(f, f"{t:.2f}s") for f, t in zip(files, times)], 6, name, f"{s:.2f}-{e:.2f}s every {a.step}s")
        print(name)
        return

    rows = scene_scores(video, outdir)
    shots = find_shots(rows, info, a.threshold, a.min_gap)
    dt = 1 / info["fps"]
    times = []
    for sh in shots:
        a0, b0 = sh["start"], sh["end"]
        sh["thumbs"] = [round(min(a0 + 0.1, b0 - dt), 3), round((a0 + b0) / 2, 3), round(max(b0 - 0.12, a0), 3)]
        times += sh["thumbs"]
    files = grab(video, times, info["fps"], outdir / "thumbs")
    named = outdir / "shots"
    named.mkdir(exist_ok=True)
    for i, sh in enumerate(shots):  # one picture per shot (its middle frame), named by shot id
        (named / f"{sh['id']}.jpg").write_bytes(files[3 * i + 1].read_bytes())
        sh["thumb"] = f"shots/{sh['id']}.jpg"
    it = iter(files)
    cells = []
    for sh in shots:
        for k, t in enumerate(sh["thumbs"]):
            cells.append((next(it), f"{sh['id']}  {t:.2f}s" + ("" if k else f"  [{sh['start']:.2f}-{sh['end']:.2f}]")))
    per = a.per_sheet * 3
    sheets = []
    for i in range(0, len(cells), per):
        sheets.append(str(sheet(cells[i:i + per], 3, outdir / f"sheet_{i // per + 1:02d}.jpg")))
    (outdir / "shots.json").write_text(json.dumps({"video": video.name, "info": info, "threshold": a.threshold,
                                                   "shots": shots}, indent=2))
    print(f"{len(shots)} shots; sheets:")
    print("\n".join(sheets))


if __name__ == "__main__":
    main()
