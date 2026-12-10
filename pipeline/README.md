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
| `mouth_fix.py VIDEO OUTDIR --start --end --ref --ellipse CX CY RX RY --track X0 Y0 X1 Y1` | Removes a feature (a mouth) from a shot: tracks a rigid area, fills the moving mask, matches the grain. `--dark 0.55` makes the mask follow a mouth that opens. Only the mask changes; frames where tracking is lost stay untouched. Writes `fixed.mp4`, `before_after.mp4`, `check.jpg`. |
| `compare.py OUT.jpg --row LABEL VIDEO 1.5:4=S02 ...` | Before/after stills: one labeled row per video at the times you pick. |
| `blender/chess_scene.py` | 3D chess from the game file: wood set, lights, camera keys, piece moves with lifts, captures, castling. Checks every held position against the game before rendering. |

```sh
blender -b --factory-startup -P blender/chess_scene.py -- \
  --states game_states.json --shot blender/examples/t2_shot.json \
  --asset chess_set_2k.gltf --out OUTDIR [--engine eevee|cycles] [--samples 64] [--stills 6.5:12.4]
```

The chess set is Poly Haven's CC0 "Chess Set" (glTF 2k); only its shapes, normal and AO maps are used.

## Not here yet

- New character animation (one-finger scratch, the slap, the Brain's last look) needs 3D Oobie and Brain models.
- AI video generation is not connected.
