# Production pipeline

Free, local tools for fixing and finishing a film. Media and tools stay outside the repo in
`RIPPEY_STUDIO_HOME` (default `~/RippeyStudio`). The studio's **Productions** page reads
`RIPPEY_STUDIO_HOME/productions/<name>/production.json` through the dev server (read-only).

| Needs | Where |
| --- | --- |
| FFmpeg | `RIPPEY_STUDIO_HOME/tools/ffmpeg/bin` or PATH |
| Blender 5.x | `RIPPEY_STUDIO_HOME/tools/blender*/blender.exe` |
| Python 3.12 | `pip install chess numpy opencv-python-headless pillow` |

## Tools

| Tool | Does |
| --- | --- |
| `shots.py VIDEO OUTDIR` | Finds the cuts → `shots.json`, one picture per shot, contact sheets. `--dense START END` for a close look. |
| `chess_states.py GAME.pgn OUT.json` | Checks every move is legal and writes each move and position (piece ids that follow each piece). |
| `mouth_fix.py VIDEO OUTDIR --start --end --ref --ellipse CX CY RX RY --track X0 Y0 X1 Y1` | Removes a feature (a mouth) from a shot: tracks a rigid area, fills the moving mask, matches the grain. `--dark 0.55` makes the mask follow a mouth that opens (dark shapes that run out of the search area, like glasses rims, are skipped). `--follow` tracks the open mouth itself instead of the head, for fast moves. Only the mask changes; frames where tracking is lost stay untouched. Writes `fixed/`, `fixed.mp4`, `before_after.mp4`, `check.jpg`, `track.json`. |
| `compare.py OUT.jpg --row LABEL VIDEO 1.5:4=S02 ...` | Before/after stills: one labeled row per video at the times you pick. |
| `keyframes.py PRODUCTION SHOT [--every 0.5]` | Keyframes from the original at full quality: decodes every frame of the shot losslessly, scores sharpness (motion blur scores low) and keeps the first, the last and the sharpest frame in each half second. Writes `keyframes/SHOT/` (PNGs, `keyframes.json`, `sheet.jpg`); a corrected version goes in `keyframes/SHOT/fixed/` under the same name. The Productions page shows them in the shot panel. |
| `blender/chess_scene.py` | 3D chess from the game file: wood set, lights, camera keys (or `"camera": {"auto": {}}` to frame each move, `"camera": {"side": {}}` for a steady 3/4 view that never crosses the line between the players), piece moves with lifts, captures, castling, and an optional rigid-body `"slap"`. With `"hands"` every piece is moved by a character's hand (see `hands.py`). Checks the start and every held position against the game before rendering; writes `timing.json` (when each move starts, lands, ends, and with hands each grab's lift and set-down). |
| `blender/hands.py` | The hands for `chess_scene.py`: Oobie's head-hand (four fat fingers, googly eyes, forearm body) for White and the Brain's small hand on a long thin arm for Black, built from smooth shapes. Plans every ply as reach, grip, lift, carry, set down, let go and go back (captures: the taken piece goes to the capturer's side first; castling: king, then rook), keys every frame, and in a slap shot makes Oobie sweep the board with his head-hand and forearm. `"hands": {"pace": 1.2, "hold": 0.3}` sets the speed. |
| `sfx.py chess TIMING.json OUT.wav` | Synthesised sound (no samples): room tone, wooden piece lifts and landings in time with a render (with hands: at each grab), the slap's clatter. |
| `assemble.py PRODUCTION CUT.json [--register]` | Builds a new cut from a list of pieces: original shots, mouth-fixed shots (fixed frames replace the original ones, exactly matched), renders. Every frame at full quality, room tone and piece sounds, a fade-out; writes the MP4, a timeline and thumbnails, and adds the cut to `production.json`. |

```sh
blender -b --factory-startup -P blender/chess_scene.py -- \
  --states game_states.json --shot blender/examples/t2_shot.json \
  --asset chess_set_2k.gltf --out OUTDIR [--engine eevee|cycles] [--samples 64] [--stills 6.5:12.4]
```

`blender/examples/hands_shot.json` renders the same moves made by the characters' hands.

The chess set is Poly Haven's CC0 "Chess Set" (glTF 2k); only its shapes, normal and AO maps are used.

## Not here yet

- The hands are simple shapes, not full characters: the one-finger scratch and the Brain's last look still need 3D Oobie and Brain models.
- Boards seen behind the characters in original shots still show the original (wrong) positions.
- Music: the original score can't follow the new cut; cuts get room tone and piece sounds only.
- AI video generation is not connected.
