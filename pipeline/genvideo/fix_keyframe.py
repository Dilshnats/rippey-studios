"""Correct a keyframe of the original film with Wan VACE on this PC (free): repaint the masked part so it matches an
accurate guide, such as a depth pass of the right chess position, and keep every other pixel of the original.

    python fix_keyframe.py PRODUCTION SHOT FRAME --guide GUIDE.png --mask MASK.png [--roll DEG] [--depth-top N]
                           [--prompt TEXT] [--negative TEXT] [--size WxH] [--steps 20] [--cfg 3.0] [--seed 42]
                           [--feather 6]

FRAME is a keyframe's frame number in keyframes/SHOT/keyframes.json (keyframes.py makes them). MASK is white where to
repaint, at the original's size. GUIDE is rendered from the matched camera: a gray guide from gray_guide.py (keeps
which pieces are black), a 16-bit depth pass from blender/depth_pass.py (near = white; divided by --depth-top,
default its own maximum; shapes only, so the model guesses each piece's colour) or any 8-bit control image; --roll
rotates it about its centre to add the footage camera's roll. The repaint runs on the ComfyUI server comfy_vace.py
uses, at SIZE: by default the original's exact shape in multiples of 16 up to about 832x480 (768x432 for 16:9), so
it covers the whole frame.

Writes keyframes/SHOT/fixed/fNNNNN.png at the original's size (the original's pixels outside the mask, blended over
FEATHER px) and keyframes/SHOT/fixed/fNNNNN/ (control.png and mask.png as the model saw them, job.json,
job.result.json, check.jpg = original | what was asked for | fixed), then marks the keyframe fixed in keyframes.json
and redraws sheet.jpg, so the Productions page shows the corrected frame.
"""
import argparse
import json
import shutil
import sys
from pathlib import Path

import cv2
import numpy as np

HERE = Path(__file__).resolve().parent
sys.path[:0] = [str(HERE), str(HERE.parent)]
sys.dont_write_bytecode = True
import comfy_vace  # noqa: E402
from keyframes import sheet  # noqa: E402
from prep_inputs import fit, roll  # noqa: E402
from rs_tools import production  # noqa: E402

# Name the colours plainly: "dark brown wood" made the black pieces maroon in the first S05 fix
PROMPT = ("Cinematic 3D animated film still, soft warm light, muted natural colors, shallow depth of field. A wooden "
          "chess set: the white pieces are pale cream maple wood, the black pieces are glossy black ebony. Wooden "
          "chess board with light maple and dark walnut squares, plain dark brown background.")
NEGATIVE = ("red, maroon, purple, yellow, orange pieces, saturated colors, overexposed, blurry details, subtitles, "
            "text, watermark, painting, worst quality, low quality, JPEG compression artifacts, deformed, mutated, "
            "disfigured, messy background")


def guide_image(path, top, deg, size):
    g = cv2.imread(str(path), cv2.IMREAD_UNCHANGED)
    if g is None:
        raise SystemExit(f"cannot read {path}")
    if g.ndim == 2:  # a depth pass
        top = top or float(g.max()) or 1.0
        g = cv2.cvtColor(np.clip(g.astype(np.float32) / top * 255, 0, 255).astype(np.uint8), cv2.COLOR_GRAY2BGR)
    elif g.dtype != np.uint8:
        g = (g / 257).astype(np.uint8)
    g = roll(g[..., :3], deg)
    if (g.shape[1], g.shape[0]) != size:
        g = cv2.resize(g, size, interpolation=cv2.INTER_AREA)
    return g


def model_size(w, h, area=832 * 480):
    """The biggest frame with exactly the original's shape, sides in multiples of 16, at most `area` pixels."""
    for mh in range(480, 223, -16):
        mw = mh * w / h
        if abs(mw - round(mw)) < 1e-6 and round(mw) % 16 == 0 and round(mw) * mh <= area:
            return round(mw), mh
    return 832, 480


def unfit(img, w, h):
    """Undo prep_inputs.fit: the model's frame back over the original's w x h (the edges fit cropped repeat)."""
    gh, gw = img.shape[:2]
    s = max(gw / w, gh / h)
    x0, y0 = (round(w * s) - gw) // 2, (round(h * s) - gh) // 2
    m = np.float32([[1 / s, 0, x0 / s], [0, 1 / s, y0 / s]])
    return cv2.warpAffine(img, m, (w, h), flags=cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("production")
    ap.add_argument("shot")
    ap.add_argument("frame", type=int)
    ap.add_argument("--guide", required=True)
    ap.add_argument("--mask", required=True, help="white = repaint, at the original's size")
    ap.add_argument("--roll", type=float, default=0.0)
    ap.add_argument("--depth-top", type=float, default=0.0)
    ap.add_argument("--prompt", default=PROMPT)
    ap.add_argument("--negative", default=NEGATIVE)
    ap.add_argument("--size", default="")
    ap.add_argument("--steps", type=int, default=20)
    ap.add_argument("--cfg", type=float, default=3.0)
    ap.add_argument("--seed", type=int, default=42)
    ap.add_argument("--feather", type=int, default=6)
    a = ap.parse_args()
    kdir = production(a.production) / "keyframes" / a.shot
    manifest = json.loads((kdir / "keyframes.json").read_text(encoding="utf-8"))
    entry = next((k for k in manifest["frames"] if k["frame"] == a.frame), None)
    if entry is None:
        raise SystemExit(f"{a.frame} is not a keyframe of {a.shot}: {[k['frame'] for k in manifest['frames']]}")
    orig = cv2.imread(str(kdir / entry["file"]))
    h, w = orig.shape[:2]
    W, H = map(int, a.size.split("x")) if a.size else model_size(w, h)
    mask = cv2.imread(a.mask, cv2.IMREAD_GRAYSCALE)
    if mask is None or mask.shape != (h, w):
        raise SystemExit(f"the mask must be a {w}x{h} image")
    m = (mask > 127).astype(np.uint8)
    asked = np.where(m[..., None] == 1, guide_image(a.guide, a.depth_top, a.roll, (w, h)), orig)

    name = Path(entry["file"]).stem
    work = kdir / "fixed" / name
    work.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(work / "control.png"), fit(asked, W, H))
    cv2.imwrite(str(work / "mask.png"), (fit(m * 255, W, H) > 127).astype(np.uint8) * 255)
    tag = f"kf_{a.production}_{a.shot}_{name}"
    comfy_vace.INPUT_DIR.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(work / "control.png", comfy_vace.INPUT_DIR / f"{tag}_control.png")
    shutil.copyfile(work / "mask.png", comfy_vace.INPUT_DIR / f"{tag}_mask.png")
    job = {"prompt": a.prompt, "width": W, "height": H, "length": 1, "steps": a.steps, "cfg": a.cfg, "shift": 8.0,
           "seed": a.seed, "strength": 1.0, "control_video": f"{tag}_control.png",
           "control_mask": f"{tag}_mask.png", "prefix": f"keyframes/{tag}", "negative": a.negative}
    (work / "job.json").write_text(json.dumps(job, indent=1) + "\n", encoding="utf-8")
    if comfy_vace.run(work / "job.json"):
        raise SystemExit(f"the repaint failed: see {work / 'job.result.json'}")
    res = json.loads((work / "job.result.json").read_text(encoding="utf-8"))
    gen = cv2.imread(str(comfy_vace.OUTPUT_DIR / res["frames"][0]))

    k = 2 * a.feather + 1
    alpha = cv2.dilate(m.astype(np.float32), np.ones((k, k), np.uint8))
    alpha = np.clip(cv2.GaussianBlur(alpha, (0, 0), max(a.feather / 2, 0.5)), 0, 1)[..., None]
    fixed = (unfit(gen, w, h) * alpha + orig * (1 - alpha)).round().astype(np.uint8)
    out = kdir / "fixed" / entry["file"]
    cv2.imwrite(str(out), fixed)
    row = np.hstack([orig, asked, fixed])
    cv2.imwrite(str(work / "check.jpg"), cv2.resize(row, (row.shape[1] // 2, row.shape[0] // 2),
                                                     interpolation=cv2.INTER_AREA), [cv2.IMWRITE_JPEG_QUALITY, 88])
    entry["fixed"] = f"fixed/{entry['file']}"
    (kdir / "keyframes.json").write_bytes((json.dumps(manifest, indent=1) + "\n").encode("utf-8"))
    sheet(kdir, manifest["frames"], kdir / "sheet.jpg")
    print(f"fixed {out} ({res['seconds']} s); check {work / 'check.jpg'}")


if __name__ == "__main__":
    main()
