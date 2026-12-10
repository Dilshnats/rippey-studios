"""Compare stills: one labeled row of frames per video, at the times you pick.

    python compare.py OUT.jpg --row Original original.mp4 10.4:44.5:70.5 --row New new.mp4 6.5:12.4:18.6

A time can carry a caption: 44.5=S17 shows "S17 · 0:44.5" under that frame.
"""
import argparse
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageDraw

from rs_tools import ffmpeg_bin
from shots import font

CELL_W, CELL_H, GAP, LABEL_W, CAP_H = 560, 315, 8, 150, 30


def grab(video, t, out):
    subprocess.run([ffmpeg_bin(), "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", str(video), "-frames:v", "1",
                    "-q:v", "2", str(out)], check=True)
    return Image.open(out).convert("RGB")


def parse_times(spec):
    out = []
    for part in spec.replace(",", ":").split(":"):
        t, _, cap = part.partition("=")
        out.append((float(t), cap))
    return out


def fmt(t):
    m = int(t // 60)
    return f"{m}:{t - 60 * m:04.1f}"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("out")
    ap.add_argument("--row", nargs=3, action="append", required=True, metavar=("LABEL", "VIDEO", "TIMES"))
    a = ap.parse_args()
    rows = [(label, Path(video), parse_times(times)) for label, video, times in a.row]
    cols = max(len(r[2]) for r in rows)
    W = LABEL_W + cols * (CELL_W + GAP) + GAP
    H = len(rows) * (CELL_H + CAP_H + GAP) + GAP
    sheet = Image.new("RGB", (W, H), (16, 16, 20))
    d = ImageDraw.Draw(sheet)
    f_label, f_cap = font(26), font(17)
    with tempfile.TemporaryDirectory() as tmp:
        for r, (label, video, times) in enumerate(rows):
            y = GAP + r * (CELL_H + CAP_H + GAP)
            d.text((16, y + CELL_H // 2), label, font=f_label, fill=(236, 236, 241), anchor="lm")
            for c, (t, cap) in enumerate(times):
                x = LABEL_W + GAP + c * (CELL_W + GAP)
                im = grab(video, t, Path(tmp) / f"{r}_{c}.png").resize((CELL_W, CELL_H), Image.LANCZOS)
                sheet.paste(im, (x, y))
                text = f"{cap} · {fmt(t)}" if cap else fmt(t)
                d.text((x + 4, y + CELL_H + 6), text, font=f_cap, fill=(167, 167, 179))
    sheet.save(a.out, quality=90)
    print(a.out)


if __name__ == "__main__":
    main()
