"""Prepare inputs for a Wan VACE run: a control video from 30 fps guide frames and a reference image.

    python prep_inputs.py control GUIDE_DIR OUT.mp4 --frames 53 [--fps 16] [--src-fps 30] [--first 1] [--size 832x480]
    python prep_inputs.py ref IMAGE OUT.png [--size 832x480]
    python prep_inputs.py control GUIDE_DIR OUT.mp4 --frames 17 --span 3.2     # 17 frames spread over 3.2 s (preview)
    python prep_inputs.py control GUIDE_DIR OUT.mp4 --frames 53 --roll 1.19   # add the footage camera's roll
    python prep_inputs.py control GUIDE_DIR OUT.mp4 --frames 53 --lock-first KEYFRAME.png

--roll DEG rotates every guide frame about its centre, which is exactly a camera roll (board_camera.py prints the
footage camera's roll; chess_scene.py cameras have none).

--lock-first puts a still (a corrected keyframe from the footage, at the footage's framing) in place of the first
guide frame and writes OUT_mask.mp4 next to OUT.mp4 (first frame black = keep it, the rest white = generate), so
the run starts on that exact picture and the guide steers the motion after it (job keys control_video, control_mask).

Guide frames are numbered PNGs (Blender's ####.png, 8 or 16 bit). Depth guides are scaled with one shot-wide
maximum so they do not flicker. Frames are resized to cover SIZE and centre-cropped (same as the reference).
"""
import argparse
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


def roll(img, deg):
    if not deg:
        return img
    ih, iw = img.shape[:2]
    m = cv2.getRotationMatrix2D((iw / 2, ih / 2), deg, 1.0)
    return cv2.warpAffine(img, m, (iw, ih), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)


def control(a):
    w, h = map(int, a.size.split("x"))
    files = sorted(Path(a.src).glob("*.png"))
    by_num = {int(f.stem): f for f in files if f.stem.isdigit()}
    if a.span:
        times = [a.span * k / (a.frames - 1) for k in range(a.frames)]
    else:
        times = [k / a.fps for k in range(a.frames)]
    picks = [a.first + round(t * a.src_fps) for t in times]
    missing = [p for p in picks if p not in by_num]
    if missing:
        raise SystemExit(f"missing guide frames: {missing[:5]}")
    imgs = [cv2.imread(str(by_num[p]), cv2.IMREAD_UNCHANGED) for p in picks]
    top = max(float(i.max()) for i in imgs) or 1.0
    with tempfile.TemporaryDirectory() as tmp:
        for k, im in enumerate(imgs):
            if im.ndim == 2:
                im = cv2.cvtColor(np.clip(im.astype(np.float32) / top * 255, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
            elif im.dtype != np.uint8:
                im = (im / 257).astype(np.uint8)
            if k == 0 and a.lock_first:
                im = cv2.imread(a.lock_first)
                if im is None:
                    raise SystemExit(f"cannot read {a.lock_first}")
                cv2.imwrite(f"{tmp}/{k:04d}.png", fit(im, w, h))
            else:
                cv2.imwrite(f"{tmp}/{k:04d}.png", fit(roll(im, a.roll), w, h))
            if a.lock_first:
                cv2.imwrite(f"{tmp}/m{k:04d}.png", np.full((h, w, 3), 0 if k == 0 else 255, np.uint8))
        rate = (a.frames - 1) / a.span if a.span else a.fps
        outs = [("%04d.png", a.out)]
        if a.lock_first:
            mask_out = str(Path(a.out).with_name(Path(a.out).stem + "_mask.mp4"))
            outs.append(("m%04d.png", mask_out))
        for pattern, out in outs:
            subprocess.run([ffmpeg_bin(), "-v", "error", "-y", "-framerate", f"{rate:.6f}", "-i", f"{tmp}/{pattern}",
                            "-c:v", "libx264", "-crf", "10", "-pix_fmt", "yuv420p", "-r", f"{rate:.6f}", out],
                           check=True)
    print(f"control {a.out}: {a.frames} frames from guide frames {picks[0]}-{picks[-1]} at {w}x{h}"
          + (f"; first frame {a.lock_first}, mask {mask_out}" if a.lock_first else ""))


def ref(a):
    w, h = map(int, a.size.split("x"))
    im = cv2.imread(a.src)
    cv2.imwrite(a.out, fit(im, w, h))
    print(f"reference {a.out} at {w}x{h}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("kind", choices=["control", "ref"])
    p.add_argument("src")
    p.add_argument("out")
    p.add_argument("--frames", type=int, default=53)
    p.add_argument("--fps", type=float, default=16.0)
    p.add_argument("--src-fps", type=float, default=30.0)
    p.add_argument("--first", type=int, default=1)
    p.add_argument("--span", type=float, default=0.0)
    p.add_argument("--size", default="832x480")
    p.add_argument("--roll", type=float, default=0.0)
    p.add_argument("--lock-first", default="")
    args = p.parse_args()
    (control if args.kind == "control" else ref)(args)
