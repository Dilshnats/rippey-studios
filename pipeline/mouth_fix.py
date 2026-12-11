"""Remove a mouth (or any small feature) from a shot: track the head, fill the area with smooth skin, keep the rest.

    python mouth_fix.py VIDEO OUTDIR --start 6.5 --end 9.333 --ref 7.9 \
        --ellipse 655 422 85 34 --track 370 175 1080 400

--ellipse CX CY RX RY : the area to remove, in reference-frame pixels (cover the mouth at its widest + its crease)
--track X0 Y0 X1 Y1   : a rigid area that moves with the head (glasses, eyes), used to follow the head
--dark RATIO          : also mask, frame by frame, the dark mouth opening that touches the ellipse (pixels darker
                        than RATIO x the skin around it), closed to its outline and grown by --grow px. Use it when
                        the mouth opens and closes; the ellipse alone covers a mouth that keeps its shape.
                        Dark shapes that run out of the search area (--search x the ellipse), like glasses rims or
                        hair, are ignored: a mouth sits inside it.
--follow              : for an open mouth on a fast-moving head (waving): instead of tracking the head, the
                        ellipse follows the dark opening itself from frame to frame (needs --dark). Frames where
                        no opening is found near the last spot are left as they were.
Everything outside the (feathered) mask stays byte-for-byte the original frame. If tracking is lost (a cut, a fast
move), that frame and the rest of the range in that direction are left exactly as they were, and the count is printed.

Writes OUTDIR/fixed.mp4, OUTDIR/before_after.mp4 (side by side), OUTDIR/check.jpg (crops: before, mask, after)
and OUTDIR/track.json (per-frame transform).
"""
import argparse
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np

from rs_tools import ffmpeg_bin


def extract(video, start, end, folder):
    folder.mkdir(parents=True, exist_ok=True)
    for f in folder.glob("*.png"):
        f.unlink()
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-ss", f"{start:.3f}", "-to", f"{end:.3f}",
                    "-i", str(video), "-fps_mode", "passthrough", str(folder / "%04d.png")], check=True)
    return sorted(folder.glob("*.png"))


def ellipse_points(cx, cy, rx, ry, n=72):
    a = np.linspace(0, 2 * np.pi, n, endpoint=False)
    return np.stack([cx + rx * np.cos(a), cy + ry * np.sin(a)], 1).astype(np.float32)


def track(ref_gray, cur_gray, box, warp_init):
    x0, y0, x1, y1 = box
    tpl = ref_gray[y0:y1, x0:x1]
    cur = cur_gray[y0:y1, x0:x1]
    warp = warp_init.copy()
    try:
        _, warp = cv2.findTransformECC(tpl, cur, warp, cv2.MOTION_AFFINE,
                                       (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 200, 1e-5), None, 5)
        return warp, True
    except cv2.error:
        return warp_init, False


def harmonic_fill(img, hole, levels=4, iters=80):
    """Smoothest surface that matches the pixels around the hole (coarse-to-fine Laplace solve)."""
    pyr_i, pyr_h = [img], [hole]
    for _ in range(levels):
        pyr_i.append(cv2.resize(pyr_i[-1], None, fx=0.5, fy=0.5, interpolation=cv2.INTER_AREA))
        pyr_h.append(cv2.resize(pyr_h[-1].astype(np.float32), None, fx=0.5, fy=0.5,
                                interpolation=cv2.INTER_AREA) > 0.001)
    x = pyr_i[-1].copy()
    x[pyr_h[-1]] = x[~pyr_h[-1]].mean(axis=0)
    for lv in range(levels, -1, -1):
        if lv < levels:
            up = cv2.resize(x, (pyr_i[lv].shape[1], pyr_i[lv].shape[0]), interpolation=cv2.INTER_LINEAR)
            x = pyr_i[lv].copy()
            x[pyr_h[lv]] = up[pyr_h[lv]]
        h = pyr_h[lv]
        for _ in range(iters):
            avg = (np.roll(x, 1, 0) + np.roll(x, -1, 0) + np.roll(x, 1, 1) + np.roll(x, -1, 1)) * 0.25
            x[h] = avg[h]
    return x


def poly_mask(shape, pts):
    m = np.zeros(shape[:2], np.uint8)
    cv2.fillPoly(m, [np.round(pts).astype(np.int32)], 255)
    return m > 0


def dark_mask(frame, pts, ratio, search=1.8, grow=8):
    """The dark opening (mouth) that touches the tracked ellipse, closed to its outline and grown."""
    base = poly_mask(frame.shape, pts)
    c = pts.mean(0)
    big = poly_mask(frame.shape, c + (pts - c) * search)
    gray = cv2.GaussianBlur(cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY), (0, 0), 1.5)
    skin = float(np.median(gray[big & ~base]))
    dark = ((gray < skin * ratio) & big).astype(np.uint8)
    n, lab = cv2.connectedComponents(dark, connectivity=8)
    edge = big & ~cv2.erode(big.astype(np.uint8), np.ones((5, 5), np.uint8)).astype(bool)
    crossing = set(np.unique(lab[edge & (dark > 0)]))
    keep = np.isin(lab, [k for k in np.unique(lab[base & (dark > 0)]) if k > 0 and k not in crossing])
    if not keep.any():
        return keep
    m = np.zeros(dark.shape, np.uint8)
    cv2.fillPoly(m, [cv2.convexHull(cv2.findNonZero(keep.astype(np.uint8)))], 255)
    m = cv2.dilate(m, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (2 * grow + 1, 2 * grow + 1)))
    return m > 0


def follow(img, cur, ell, ratio, search):
    """Move the search ellipse onto the dark opening nearest to `cur`; (new centre, found?)."""
    pts = ellipse_points(cur[0], cur[1], ell[2], ell[3])
    blob = dark_mask(img, pts, ratio, search=search, grow=0)
    if not blob.any():
        return cur, False
    ys, xs = np.nonzero(blob)
    c1 = np.float32([xs.mean(), ys.mean()])
    if np.linalg.norm(c1 - cur) > 0.6 * ell[2]:
        return cur, False
    return c1, True


def fix_frame(frame, mask, feather, rng):
    h, w = frame.shape[:2]
    hole = mask.astype(np.uint8) * 255
    ys, xs = np.nonzero(hole)
    pad = int(max(np.ptp(xs), np.ptp(ys)) * 1.2) + 20
    x0, x1 = max(0, xs.min() - pad), min(w, xs.max() + pad)
    y0, y1 = max(0, ys.min() - pad), min(h, ys.max() + pad)
    crop = frame[y0:y1, x0:x1].astype(np.float32)
    hole_c = hole[y0:y1, x0:x1] > 0
    fill = harmonic_fill(crop, hole_c)
    # match the film grain around the hole so the patch isn't plastic-smooth
    ring = cv2.dilate(hole_c.astype(np.uint8), np.ones((15, 15), np.uint8)).astype(bool) & ~hole_c
    hp = crop - cv2.GaussianBlur(crop, (0, 0), 1.2)
    sd = hp[ring].std(axis=0) * 0.9
    fill[hole_c] += rng.normal(0, 1, (hole_c.sum(), 3)) * sd
    alpha = cv2.GaussianBlur(cv2.dilate(hole_c.astype(np.uint8) * 255, np.ones((3, 3), np.uint8)).astype(np.float32),
                             (0, 0), feather) / 255.0
    alpha = np.maximum(alpha, hole_c.astype(np.float32))[..., None]
    out = frame.copy()
    out[y0:y1, x0:x1] = np.clip(alpha * fill + (1 - alpha) * crop, 0, 255).astype(np.uint8)
    return out, (x0, y0, x1, y1)


def encode(folder, pattern, out, fps):
    subprocess.run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-framerate", str(fps), "-i",
                    str(folder / pattern), "-c:v", "libx264", "-preset", "slow", "-crf", "15", "-pix_fmt", "yuv420p",
                    str(out)], check=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("video")
    ap.add_argument("outdir")
    ap.add_argument("--start", type=float, required=True)
    ap.add_argument("--end", type=float, required=True)
    ap.add_argument("--ref", type=float, required=True)
    ap.add_argument("--ellipse", type=float, nargs=4, required=True, metavar=("CX", "CY", "RX", "RY"))
    ap.add_argument("--track", type=int, nargs=4, required=True, metavar=("X0", "Y0", "X1", "Y1"))
    ap.add_argument("--feather", type=float, default=4.0)
    ap.add_argument("--dark", type=float, default=0.0, metavar="RATIO")
    ap.add_argument("--grow", type=int, default=8)
    ap.add_argument("--search", type=float, default=1.8)
    ap.add_argument("--follow", action="store_true")
    ap.add_argument("--fps", type=float, default=30.0)
    a = ap.parse_args()
    out = Path(a.outdir)
    src = extract(Path(a.video), a.start, a.end, out / "src")
    ref_i = min(len(src) - 1, max(0, round((a.ref - a.start) * a.fps)))
    ref = cv2.imread(str(src[ref_i]))
    ref_gray = cv2.cvtColor(ref, cv2.COLOR_BGR2GRAY).astype(np.float32)
    x0, y0 = a.track[0], a.track[1]
    pts_ref = ellipse_points(*a.ellipse) - np.float32([x0, y0])  # in track-box coordinates
    (out / "fixed").mkdir(exist_ok=True)
    (out / "pair").mkdir(exist_ok=True)
    rng = np.random.default_rng(7)
    log, warp, crops = [], np.eye(2, 3, dtype=np.float32), []
    order = list(range(ref_i, len(src))) + list(range(ref_i - 1, -1, -1))  # walk out from the reference frame
    warps, outlines = {}, {}
    lost = False
    ratio = a.dark if a.dark > 0 else 0.55
    cur = cur_ref = np.float32(a.ellipse[:2])
    for i in order:
        if i == ref_i - 1:
            warp, lost, cur = warps[ref_i], False, cur_ref
        img = cv2.imread(str(src[i]))
        ok = False
        if a.follow:
            cur, ok = follow(img, cur, a.ellipse, ratio, a.search)
            if i == ref_i:
                cur_ref = cur
            warp = np.float32([[1, 0, cur[0] - a.ellipse[0]], [0, 1, cur[1] - a.ellipse[1]]])
        elif not lost:
            warp, ok = track(ref_gray, cv2.cvtColor(img, cv2.COLOR_BGR2GRAY).astype(np.float32), a.track, warp)
        warps[i] = warp
        if not ok:  # lost: keep this frame (and, when tracking the head, the rest in this direction) untouched
            lost = not a.follow
            cv2.imwrite(str(out / "fixed" / src[i].name), img)
            h, w = img.shape[:2]
            half = cv2.resize(img, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
            cv2.imwrite(str(out / "pair" / src[i].name), np.hstack([half, half]))
            log.append({"frame": i, "t": round(a.start + i / a.fps, 3), "tracked": False, "kept": True, "maskArea": 0,
                        "dx": 0.0, "dy": 0.0, "scale": 1.0})
            continue
        if a.follow:
            mask = dark_mask(img, ellipse_points(cur[0], cur[1], a.ellipse[2], a.ellipse[3]), ratio,
                             search=a.search, grow=a.grow)
        else:
            pts = cv2.transform(pts_ref[None], warp)[0] + np.float32([x0, y0])
            mask = poly_mask(img.shape, pts)
            if a.dark > 0:
                mask |= dark_mask(img, pts, a.dark, search=a.search, grow=a.grow)
        fixed, box = fix_frame(img, mask, a.feather, rng)
        cv2.imwrite(str(out / "fixed" / src[i].name), fixed)
        h, w = img.shape[:2]
        pair = np.zeros((h // 2, w, 3), np.uint8)
        pair[:, : w // 2] = cv2.resize(img, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
        pair[:, w // 2:] = cv2.resize(fixed, (w // 2, h // 2), interpolation=cv2.INTER_AREA)
        cv2.imwrite(str(out / "pair" / src[i].name), pair)
        log.append({"frame": i, "t": round(a.start + i / a.fps, 3), "tracked": ok, "maskArea": int(mask.sum()),
                    "dx": float(warp[0, 2]), "dy": float(warp[1, 2]), "scale": float(np.sqrt(abs(np.linalg.det(warp[:, :2]))))})
        outlines[i] = (box, cv2.findContours(mask.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)[0])
    log.sort(key=lambda r: r["frame"])
    biggest = max(log, key=lambda r: r["maskArea"])["frame"]
    for i in sorted({0, ref_i, len(src) // 2, len(src) - 1, biggest} & set(outlines)):
        (bx0, by0, bx1, by1), contours = outlines[i]
        img, fixed = cv2.imread(str(src[i])), cv2.imread(str(out / "fixed" / src[i].name))
        dbg = img.copy()
        cv2.drawContours(dbg, contours, -1, (0, 255, 0), 1)
        crops.append(np.hstack([img[by0:by1, bx0:bx1], dbg[by0:by1, bx0:bx1], fixed[by0:by1, bx0:bx1]]))
    (out / "track.json").write_text(json.dumps(log, indent=1))
    hmax = max(c.shape[0] for c in crops)
    wmax = max(c.shape[1] for c in crops)
    sheet = np.vstack([cv2.copyMakeBorder(c, 0, hmax - c.shape[0] + 4, 0, wmax - c.shape[1], cv2.BORDER_CONSTANT)
                       for c in crops])
    cv2.imwrite(str(out / "check.jpg"), sheet, [cv2.IMWRITE_JPEG_QUALITY, 92])
    encode(out / "fixed", "%04d.png", out / "fixed.mp4", a.fps)
    encode(out / "pair", "%04d.png", out / "before_after.mp4", a.fps)
    kept = sum(bool(r.get("kept")) for r in log)
    moved = [abs(r["dx"]) + abs(r["dy"]) for r in log if not r.get("kept")]
    print(f"{len(src) - kept} frames fixed, {kept} left as they were (tracking lost); max move {max(moved):.1f}px")
    print(out / "fixed.mp4")


if __name__ == "__main__":
    main()
