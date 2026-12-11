"""Build a cut of a production from a list of segments: original shots, mouth-fixed shots and rendered shots.

    python assemble.py PRODUCTION CUT.json [--register] [--keep-temp]

CUT.json (paths are relative to the production folder):
    {"id": "v2", "title": "v2", "fps": 30, "out": "cuts/v2/v2.mp4", "fadeOut": 1.0,
     "segments": [
       {"id": "S01", "kind": "original", "src": "original", "in": 0.0, "out": 3.8, "audio": "original"},
       {"id": "S07", "kind": "fixed", "src": "original", "in": 17.1, "out": 19.7, "fix": "fixes/S07", "audio": "room"},
       {"id": "C1", "kind": "3d", "src": "renders/C1/frames", "in": 0.0, "out": 11.1, "audio": "chess",
        "timing": "renders/C1/timing.json", "label": "1.e4 c5 2.Nf3 d6"},
       {"id": "SLAP", "kind": "physics", "src": "renders/SLAP/frames", "in": 0, "out": 2.0, "audio": "clatter", "at": 0.4},
       {"id": "S32", "kind": "fixed", "src": "original", "in": 86.5, "out": 88.267, "fix": "fixes/S32", "hold": 1.0}]}

src "original" = the production's original video, in/out in its seconds (frame-exact). "fix" = a mouth_fix.py output
folder (or a list; a later folder wins where it fixed a frame): its fixed frames replace the original ones they cover;
frames left uncovered are reported and kept. Other src values are numbered PNG folders (0001.png = 0 s).
audio: original | room | chess | clatter | silence; "sfxGainDb" (default 11) sets the piece sounds' level.
Every frame is used once at full quality (no re-timing); "hold" freezes the last frame. Room tone runs under all.
Writes the MP4 and OUT_timeline.json (each segment's start/end in the cut); --register adds the cut to
production.json under "cuts".
"""
import argparse
import json
import math
import os
import shutil
import subprocess
import wave
from pathlib import Path

import cv2
import numpy as np

import sfx
from rs_tools import ffmpeg_bin, production


def run(cmd):
    subprocess.run([str(c) for c in cmd], check=True)


def read_wav(path):
    with wave.open(str(path)) as w:
        assert w.getframerate() == sfx.SR and w.getnchannels() == 2 and w.getsampwidth() == 2, path
        return np.frombuffer(w.readframes(w.getnframes()), "<i2").reshape(-1, 2).astype(np.float64) / 32768


def extract_original(video, first, count, fps, folder):
    """Frames first..first+count-1 (0-based frame numbers) as 0001.png..."""
    folder.mkdir(parents=True, exist_ok=True)
    run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-ss", f"{(first - 0.25) / fps:.6f}", "-i", video,
         "-frames:v", str(count), "-fps_mode", "passthrough", folder / "%04d.png"])
    got = sorted(folder.glob("*.png"))
    if len(got) != count:
        raise SystemExit(f"expected {count} frames from {first}, got {len(got)}")
    return got


def fix_map(fix_dir, original_frame, fps):
    """{original frame number: fixed png} for a mouth_fix.py output folder, matched to the exact source frame."""
    log = json.loads((fix_dir / "track.json").read_text())
    guess = math.ceil(log[0]["t"] * fps - 1e-6)
    first_src = cv2.imread(str(fix_dir / "src" / "0001.png"))
    f0 = None
    for cand in (guess, guess - 1, guess + 1):
        img = original_frame(cand)
        if img is not None and img.shape == first_src.shape and not np.any(cv2.absdiff(img, first_src)):
            f0 = cand
            break
    if f0 is None:
        raise SystemExit(f"{fix_dir}: could not match its first frame to the original")
    out, kept = {}, []
    for r in log:
        n = f0 + r["frame"]
        if r.get("kept"):
            kept.append(n)
        else:
            out[n] = fix_dir / "fixed" / f"{r['frame'] + 1:04d}.png"
    return out, kept


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("production")
    ap.add_argument("cut")
    ap.add_argument("--register", action="store_true")
    ap.add_argument("--keep-temp", action="store_true")
    a = ap.parse_args()
    P = production(a.production)
    meta = json.loads((P / "production.json").read_text(encoding="utf-8"))
    cut = json.loads(Path(a.cut).read_text(encoding="utf-8"))
    fps = cut.get("fps", 30)
    video = P / meta["original"]
    out_mp4 = P / cut["out"]
    work = out_mp4.parent / f"_work_{cut['id']}"
    if work.exists():
        shutil.rmtree(work)
    (work / "seq").mkdir(parents=True)
    orig_wav = P / "analysis" / "audio" / "original.wav"
    if not orig_wav.exists():
        orig_wav.parent.mkdir(parents=True, exist_ok=True)
        run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-i", video, "-vn", "-ac", "2", "-ar", sfx.SR,
             "-c:a", "pcm_s16le", orig_wav])
    orig_audio = read_wav(orig_wav)
    rng = np.random.default_rng(11)
    sfx_gain = 10 ** (cut.get("sfxGainDb", 11.0) / 20)  # piece sounds up to the original film's level

    k, t, timeline, audio_parts, warnings = 0, 0.0, [], [], []
    for si, seg in enumerate(cut["segments"]):
        if seg["src"] == "original":
            first, last = round(seg["in"] * fps), round(seg["out"] * fps)
            frames = extract_original(video, first, last - first, fps, work / f"src_{si:02d}")
            numbers = list(range(first, last))
            if seg.get("fix"):
                cache = dict(zip(numbers, frames))

                def original_frame(n, cache=cache, si=si):
                    if n not in cache:
                        p = extract_original(video, n, 1, fps, work / f"probe_{si:02d}_{n}")[0]
                        cache[n] = p
                    return cv2.imread(str(cache[n]))

                fixed = {}
                for d in [seg["fix"]] if isinstance(seg["fix"], str) else seg["fix"]:
                    fixed.update(fix_map(P / d, original_frame, fps)[0])  # a later folder wins where it fixed
                missing = [n for n in numbers if n not in fixed]
                if missing:
                    warnings.append(f"{seg['id']}: {len(missing)} frame(s) without the fix: {missing[:6]}")
                frames = [fixed.get(n, f) for n, f in zip(numbers, frames)]
        else:
            folder = P / seg["src"]
            first, last = round(seg["in"] * fps) + 1, round(seg["out"] * fps)
            frames = [folder / f"{n:04d}.png" for n in range(first, last + 1)]
            gone = [f.name for f in frames if not f.exists()]
            if gone:
                raise SystemExit(f"{seg['id']}: missing frames {gone[:5]} in {folder}")
        hold = round(seg.get("hold", 0.0) * fps)
        seq = frames + [frames[-1]] * hold
        thumb_rel = f"{Path(cut['out']).parent.as_posix()}/thumbs/{seg['id']}.jpg"
        (P / thumb_rel).parent.mkdir(parents=True, exist_ok=True)
        mid = cv2.imread(str(frames[len(frames) // 2]))
        cv2.imwrite(str(P / thumb_rel), cv2.resize(mid, (320, 180), interpolation=cv2.INTER_AREA),
                    [cv2.IMWRITE_JPEG_QUALITY, 85])
        for f in seq:
            k += 1
            os.link(f, work / "seq" / f"{k:05d}.png")
        dur = len(seq) / fps
        # audio for this segment
        kind = seg.get("audio", "room")
        n = int(round(dur * sfx.SR))
        if kind == "original":
            i0 = int(round(seg["in"] * sfx.SR))
            part = orig_audio[i0:i0 + n].copy()
            part = np.pad(part, ((0, n - len(part)), (0, 0)))
            ramp = int(0.03 * sfx.SR)
            part[:ramp] *= np.linspace(0, 1, ramp)[:, None]
            part[-ramp:] *= np.linspace(1, 0, ramp)[:, None]
        elif kind == "chess":
            timing = json.loads((P / seg["timing"]).read_text())
            part = sfx.chess(timing, seg["in"], seg["in"] + dur, rng, room=False) * sfx_gain
        elif kind == "clatter":
            part = sfx.clatter(dur, seg.get("at", 0.4), seg.get("pieces", 15), rng, room=False) * sfx_gain
        else:
            part = sfx.silence(dur)
        audio_parts.append((t, part[:n]))
        entry = {"id": seg["id"], "kind": seg.get("kind", "original"), "label": seg.get("label", ""),
                 "start": round(t, 3), "end": round(t + dur, 3), "src": seg["src"], "in": seg["in"],
                 "out": seg["out"], "thumb": thumb_rel}
        for key in ("done", "left"):
            if seg.get(key):
                entry[key] = seg[key]
        timeline.append(entry)
        t += dur

    total = k / fps
    mix = sfx.room_tone(total + 0.1, rng)[: int(round(total * sfx.SR))]
    for start, part in audio_parts:
        i = int(round(start * sfx.SR))
        mix[i:i + len(part)] += part[: len(mix) - i]
    fade = cut.get("fadeOut", 0.0)
    vf = []
    if fade > 0:
        nf = int(fade * sfx.SR)
        mix[-nf:] *= np.linspace(1, 0, nf)[:, None] ** 2
        vf = ["-vf", f"fade=t=out:st={total - fade:.3f}:d={fade:.3f}"]
    peak = float(np.abs(mix).max())
    if peak > 0.89:  # keep the loudest moment under -1 dBFS
        mix *= 0.89 / peak
    sfx.write_wav(work / "mix.wav", mix)
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    run([ffmpeg_bin(), "-hide_banner", "-loglevel", "error", "-y", "-framerate", fps, "-i", work / "seq" / "%05d.png",
         "-i", work / "mix.wav", *vf, "-c:v", "libx264", "-preset", "slow", "-crf", "17", "-pix_fmt", "yuv420p",
         "-c:a", "aac", "-b:a", "192k", "-shortest", "-movflags", "+faststart", out_mp4])
    tl = {"id": cut["id"], "title": cut.get("title", cut["id"]), "file": cut["out"], "seconds": round(total, 3),
          "fps": fps, "segments": timeline}
    tl_path = out_mp4.with_name(out_mp4.stem + "_timeline.json")
    tl_path.write_bytes((json.dumps(tl, indent=1) + "\n").encode("utf-8"))
    if a.register:
        cuts = [c for c in meta.get("cuts", []) if c.get("id") != cut["id"]]
        entry = dict(tl)
        for key in ("todo", "note"):
            if key in cut:
                entry[key] = cut[key]
        meta["cuts"] = cuts + [entry]
        (P / "production.json").write_bytes((json.dumps(meta, indent=1, ensure_ascii=False) + "\n").encode("utf-8"))
    if not a.keep_temp:
        shutil.rmtree(work)
    for w in warnings:
        print("WARNING", w)
    print(f"{out_mp4}: {total:.2f}s, {k} frames, {len(timeline)} segments")


if __name__ == "__main__":
    main()
