"""Synthesised sound for rendered shots: room tone and wooden chess-piece sounds, made from numbers (no samples).

    python sfx.py chess TIMING.json OUT.wav [--from 0.0] [--to 11.1] [--seed 3]
    python sfx.py clatter OUT.wav --seconds 2.0 --at 0.45 [--pieces 15]
    python sfx.py room OUT.wav --seconds 4.0

chess   : one soft lift and one landing "tok" per move from chess_scene.py's timing.json; captures add the taken
          piece being set down beside the board, castling adds the rook landing. With hands, each grab's own lift
          and set-down times are used.
clatter : a whoosh and a burst of pieces hitting wood (the slap); a negative --at gives only the falling pieces.
room    : quiet room tone only (every mode mixes it in).
WAV files are 48 kHz stereo 16-bit.
"""
import argparse
import json
import wave
from pathlib import Path

import numpy as np

SR = 48000


def room_tone(seconds, rng, level_db=-52.0):
    n = int(seconds * SR)
    white = rng.normal(0, 1, (n + SR, 2))
    brown = np.cumsum(white, axis=0)
    brown -= np.convolve(brown[:, 0], np.ones(2400) / 2400, "same")[:, None]  # drift removal (~20 Hz high-pass)
    brown = brown[SR:]
    brown /= np.sqrt(np.mean(brown ** 2)) + 1e-9
    hiss = rng.normal(0, 1, (n, 2)) * 0.08
    return (brown + hiss) * 10 ** (level_db / 20)


def tok(rng, strength=1.0, pitch=1.0, dull=0.0, seconds=0.14):
    """A felt-based wooden piece landing on a wooden board."""
    t = np.arange(int(seconds * SR)) / SR
    p = pitch * rng.uniform(0.93, 1.07)
    s = rng.normal(0, 1, len(t)) * np.exp(-t / 0.0012) * 0.6                 # contact transient
    for f, decay, amp in ((1050, 0.016, 0.55), (2300, 0.010, 0.30 * (1 - dull)), (4100, 0.006, 0.14 * (1 - dull))):
        s += amp * np.sin(2 * np.pi * f * p * rng.uniform(0.96, 1.04) * t + rng.uniform(0, 6.28)) * np.exp(-t / decay)
    s += 0.45 * np.sin(2 * np.pi * 210 * p * t) * np.exp(-t / 0.022)              # board thump
    s *= strength / (np.abs(s).max() + 1e-9)
    pan = rng.uniform(-0.25, 0.25)
    return np.stack([s * (1 - pan), s * (1 + pan)], 1) * 0.5


def whoosh(rng, seconds=0.35):
    n = int(seconds * SR)
    noise = rng.normal(0, 1, n)
    env = np.sin(np.linspace(0, np.pi, n)) ** 2
    # crude band-pass: difference of two moving averages
    lo = np.convolve(noise, np.ones(6) / 6, "same") - np.convolve(noise, np.ones(60) / 60, "same")
    s = lo * env
    s /= np.abs(s).max() + 1e-9
    return np.stack([s * 0.8, s], 1) * 0.35


def place(buf, clip, at):
    i = int(round(at * SR))
    if i >= len(buf) or i + len(clip) <= 0:
        return
    a, b = max(0, i), min(len(buf), i + len(clip))
    buf[a:b] += clip[a - i:b - i]


def silence(seconds):
    return np.zeros((int(seconds * SR), 2))


def chess(timing, t0, t1, rng, room=True):
    buf = room_tone(t1 - t0, rng) if room else silence(t1 - t0)
    for p in timing["plies"]:
        if "grabs" in p:  # hands mode: a soft tick as fingers lift each piece, a tok where it is set down
            for g in p["grabs"]:
                place(buf, tok(rng, 0.08, pitch=1.3, dull=0.6, seconds=0.06), g["lift"] - t0 + 0.02)
                if g["role"] == "taken":  # set down on the table beside the board
                    place(buf, tok(rng, 0.22, pitch=0.85, dull=0.4), g["set"] - t0)
                else:
                    place(buf, tok(rng, 0.30 if g["role"] == "rook" else 0.42 if p["capture"] else 0.34,
                                   pitch=0.95 if g["role"] == "rook" else 1.0), g["set"] - t0)
            continue
        start, land = p["start"] - t0, p["land"] - t0
        dur = land - start
        lift_at = start + (0.3 * dur if p["capture"] else 0.0) + 0.04
        place(buf, tok(rng, 0.08, pitch=1.3, dull=0.6, seconds=0.06), lift_at)
        if p["capture"]:
            place(buf, tok(rng, 0.06, pitch=1.25, dull=0.6, seconds=0.06), start + 0.05)
            place(buf, tok(rng, 0.22, pitch=0.85, dull=0.4), start + 0.80 * dur)  # taken piece set down
        place(buf, tok(rng, 0.42 if p["capture"] else 0.34), land)
        if p["castle"]:
            place(buf, tok(rng, 0.30, pitch=0.95), land + 0.1)
    return buf


def clatter(seconds, at, pieces, rng, room=True):
    buf = room_tone(seconds, rng) if room else silence(seconds)
    if at >= 0:  # a negative "at" continues a clatter that started before this clip: falling pieces only
        place(buf, whoosh(rng), max(0.0, at - 0.18))
        place(buf, tok(rng, 0.9, pitch=0.8), at)
    for k in range(pieces * 3):
        dt = rng.exponential(0.28)
        when = at + 0.02 + dt
        if 0 <= when < seconds - 0.05:
            place(buf, tok(rng, float(np.clip(0.75 * np.exp(-dt / 0.6) * rng.uniform(0.4, 1.0), 0.05, 0.9)),
                           pitch=rng.uniform(0.75, 1.2), dull=rng.uniform(0, 0.5)), when)
    return buf


def write_wav(path, buf):
    buf = np.clip(buf, -1, 1)
    data = (buf * 32767).astype("<i2").tobytes()
    with wave.open(str(path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(data)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["chess", "clatter", "room"])
    ap.add_argument("args", nargs="+")
    ap.add_argument("--from", dest="t0", type=float, default=0.0)
    ap.add_argument("--to", dest="t1", type=float, default=None)
    ap.add_argument("--seconds", type=float, default=2.0)
    ap.add_argument("--at", type=float, default=0.4)
    ap.add_argument("--pieces", type=int, default=15)
    ap.add_argument("--seed", type=int, default=3)
    a = ap.parse_args()
    rng = np.random.default_rng(a.seed)
    if a.mode == "chess":
        timing = json.loads(Path(a.args[0]).read_text())
        t1 = timing["seconds"] if a.t1 is None else a.t1
        buf, out = chess(timing, a.t0, t1, rng), a.args[1]
    elif a.mode == "clatter":
        buf, out = clatter(a.seconds, a.at, a.pieces, rng), a.args[0]
    else:
        buf, out = room_tone(a.seconds, rng), a.args[0]
    write_wav(out, buf)
    print(f"{out}: {len(buf) / SR:.2f}s")


if __name__ == "__main__":
    main()
