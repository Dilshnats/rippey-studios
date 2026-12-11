# Production pipeline

Free, local tools for fixing and finishing a film. Media and tools stay outside the repo in
`RIPPEY_STUDIO_HOME` (default `~/RippeyStudio`). The studio's **Productions** page reads
`RIPPEY_STUDIO_HOME/productions/<name>/production.json` through the dev server (read-only).

| Needs | Where |
| --- | --- |
| FFmpeg | `RIPPEY_STUDIO_HOME/tools/ffmpeg/bin` or PATH |
| Blender 5.x | `RIPPEY_STUDIO_HOME/tools/blender*/blender.exe` |
| Python 3.12 | `pip install chess numpy opencv-python-headless pillow` |
| ComfyUI (portable) + Wan 2.1 VACE 1.3B, only for `genvideo/` | `RIPPEY_STUDIO_HOME/tools/comfyui`; model files in `RIPPEY_STUDIO_HOME/models` via ComfyUI's `extra_model_paths.yaml`; server at `RIPPEY_COMFY_URL` (default `http://127.0.0.1:8188`), started with `--input-directory RIPPEY_STUDIO_HOME/comfy/input --output-directory RIPPEY_STUDIO_HOME/comfy/output` |
| Or a rented GPU (Wan 2.1 VACE 14B), only for `genvideo/` | A Runpod pod from `genvideo/runpod_gpu.py` (see "Remote GPU" below); `RUNPOD_API_KEY` in the environment, never in the repo |

## Tools

| Tool | Does |
| --- | --- |
| `shots.py VIDEO OUTDIR` | Finds the cuts → `shots.json`, one picture per shot, contact sheets. `--dense START END` for a close look. |
| `chess_states.py GAME.pgn OUT.json` | Checks every move is legal and writes each move and position (piece ids that follow each piece). |
| `mouth_fix.py VIDEO OUTDIR --start --end --ref --ellipse CX CY RX RY --track X0 Y0 X1 Y1` | Removes a feature (a mouth) from a shot: tracks a rigid area, fills the moving mask, matches the grain. `--dark 0.55` makes the mask follow a mouth that opens (dark shapes that run out of the search area, like glasses rims, are skipped). `--follow` tracks the open mouth itself instead of the head, for fast moves. Only the mask changes; frames where tracking is lost stay untouched. Writes `fixed/`, `fixed.mp4`, `before_after.mp4`, `check.jpg`, `track.json`. |
| `compare.py OUT.jpg --row LABEL VIDEO 1.5:4=S02 ...` | Before/after stills: one labeled row per video at the times you pick. |
| `keyframes.py PRODUCTION SHOT [--every 0.5]` | Keyframes from the original at full quality: decodes every frame of the shot losslessly, scores sharpness (motion blur scores low) and keeps the first, the last and the sharpest frame in each half second. Writes `keyframes/SHOT/` (PNGs, `keyframes.json`, `sheet.jpg`); a corrected version goes in `keyframes/SHOT/fixed/` under the same name. The Productions page shows them in the shot panel. |
| `blender/chess_scene.py` | 3D chess from the game file: wood set, lights, camera keys (or `"camera": {"auto": {}}` to frame each move, `"camera": {"side": {}}` for a steady 3/4 view that never crosses the line between the players), piece moves with lifts, captures, castling, and an optional rigid-body `"slap"`. With `"hands"` every piece is moved by a character's hand (see `hands.py`). `"tableRadius": 0.40` matches the original film's small table (default 0.78). Checks the start and every held position against the game before rendering; writes `timing.json` (when each move starts, lands, ends, and with hands each grab's lift and set-down). |
| `blender/hands.py` | The hands for `chess_scene.py`: Oobie's head-hand (four fat fingers, googly eyes, forearm body) for White and the Brain's small hand on a long thin arm for Black, built from smooth shapes. Plans every ply as reach, grip, lift, carry, set down, let go and go back (captures: the taken piece goes to the capturer's side first; castling: king, then rook), keys every frame, and in a slap shot makes Oobie sweep the board with his head-hand and forearm. `"hands": {"pace": 1.2, "hold": 0.3}` sets the speed; the `oobie...` keys in its docstring reshape Oobie, e.g. to match the original film's Oobie: `"oobieHandLength": 1.8, "oobieHandWidth": 1.3, "oobieHandPitch": 10, "oobieFingerLength": 0.55, "oobieBodyWidth": 1.25`. A ply can move a hand's resting spot from then on, e.g. lower after the camera pushes in: `"plies": {"3": {"rest": [-0.023, -0.31, 0.19]}}`. |
| `camera/board_lines.py`, `board_vp.py`, `board_camera.py` | Matches a 3D camera to footage of the board: finds the square edges, then solves the focal length and pose from them (about 1 px error on S05). Prints a `chess_scene.py` camera key and draws the solved grid over the frame to check. |
| `blender/depth_pass.py` | A depth guide (near = white) from a saved `chess_scene.py` scene: every frame, same camera and timing, no blur. `--hide oobie_,brain_` leaves the characters out, for repainting only the board around a character kept from the footage. |
| `genvideo/prep_inputs.py` | Turns guide frames into a control video at Wan's 16 fps and size (`--roll` adds the footage camera's roll), and crops a reference still to match. `--lock-first KEYFRAME.png` makes the run start on that exact picture and the guide steer the motion after it (also writes the mask video). |
| `blender/still.py` | One still from a saved `chess_scene.py` scene; `--hide oobie_,brain_` leaves the characters out. |
| `genvideo/gray_guide.py` | A gray guide for `fix_keyframe.py`: that still in grayscale, toned to the original frame. Unlike depth it shows which pieces are black (with depth alone, tests E1 and E2 showed Black's c5 pawn as a white one). |
| `genvideo/fix_keyframe.py PRODUCTION SHOT FRAME --guide G --mask M` | Corrects a keyframe from `keyframes.py`: repaints only the mask's white part with Wan VACE so it matches the guide (best: a gray guide of the right position from the matched camera) and keeps every other pixel of the original. About 1.5 minutes a frame. Writes `keyframes/SHOT/fixed/`, so the Productions page shows the corrected frame. |
| `genvideo/comfy_vace.py JOB.json` | Runs a Wan VACE job on ComfyUI (control video + reference still + prompt) and writes `JOB.result.json` (time, frames, settings). `--check [JOB.json]` shows the GPU and whether the (job's) model files are in place. When `RIPPEY_COMFY_URL` is not this PC, it uploads the job's input files first and downloads the frames into `comfy/output` after, under the same names as a local run (it never overwrites a frame; `--fetch JOB.result.json` downloads again). |
| `genvideo/runpod_gpu.py status\|rent\|models\|delete` | A rented GPU on Runpod: `status` (pods, $/hour, spend so far), `rent --price P` (an A40 48 GB with Runpod's official ComfyUI template; refuses unless P is the live price), `models POD` (Wan VACE 14B, its text encoder and VAE onto the pod, checked against their SHA-256), `delete POD` (all its billing stops). |
| `genvideo/compare_gen.py` | Original next to the generated shot: `compare.mp4` (same timing) and `compare.jpg` (original, guide, result at five times). `--also` adds an earlier try as a middle column. |
| `sfx.py chess TIMING.json OUT.wav` | Synthesised sound (no samples): room tone, wooden piece lifts and landings in time with a render (with hands: at each grab), the slap's clatter. |
| `assemble.py PRODUCTION CUT.json [--register]` | Builds a new cut from a list of pieces: original shots, mouth-fixed shots (fixed frames replace the original ones, exactly matched), renders. Every frame at full quality, room tone and piece sounds, a fade-out; writes the MP4, a timeline and thumbnails, and adds the cut to `production.json`. |

```sh
blender -b --factory-startup -P blender/chess_scene.py -- \
  --states game_states.json --shot blender/examples/t2_shot.json \
  --asset chess_set_2k.gltf --out OUTDIR [--engine eevee|cycles] [--samples 64] [--stills 6.5:12.4]
```

`blender/examples/hands_shot.json` renders the same moves made by the characters' hands.

Local AI video for one shot (ComfyUI running, see the table above):

```sh
blender -b OUTDIR/scene.blend -P blender/depth_pass.py -- --out DEPTH
python genvideo/prep_inputs.py control DEPTH COMFY_INPUT/guide.mp4 --frames 53
python genvideo/prep_inputs.py ref ORIGINAL_FRAME.png COMFY_INPUT/ref.png
python genvideo/comfy_vace.py job.json        # {"prompt": ..., "control_video": "guide.mp4", "reference_image": "ref.png", ...}
python genvideo/compare_gen.py OUT --orig FRAMES --orig-first 346 --orig-count 97 --gen "COMFY_OUTPUT/PREFIX_*.png" --guide DEPTH
```

Starting from a corrected frame of the original instead (the film's own look, the right position):

```sh
python keyframes.py oobie-vs-brain S05
blender -b OUTDIR/scene.blend -P blender/depth_pass.py -- --out BOARD --start 1 --end 1 --hide oobie_,brain_
blender -b OUTDIR/scene.blend -P blender/still.py -- --out board.png --frame 1 --hide oobie_,brain_
python genvideo/gray_guide.py board.png BOARD/0001.png PRODUCTION/keyframes/S05/f00346.png gray.png --roll 1.19
python genvideo/fix_keyframe.py oobie-vs-brain S05 346 --guide gray.png --mask MASK.png --roll 1.19   # the default prompt names the pieces' colours
python genvideo/prep_inputs.py control DEPTH COMFY_INPUT/guide.mp4 --frames 53 --roll 1.19 --lock-first PRODUCTION/keyframes/S05/fixed/f00346.png
python genvideo/comfy_vace.py job.json        # {..., "control_video": "guide.mp4", "control_mask": "guide_mask.mp4"}
```

### Remote GPU

The 14B model doesn't fit this PC, so it runs on a rented GPU. A pod bills from the moment it is created until it
is deleted (a stopped pod still bills its disk): rent only after the owner says yes to the price, and delete it as
soon as the frames are home. Its ComfyUI address is public and has no password, so it never goes in the repo.

```sh
python genvideo/runpod_gpu.py rent --price 0.59          # A40 48 GB, Secure Cloud; prints POD and its ComfyUI address
python genvideo/runpod_gpu.py models POD                  # ~42 GB onto the pod in a few minutes
RIPPEY_COMFY_URL=https://POD-8188.proxy.runpod.net python genvideo/comfy_vace.py job.json   # job: "unet": "wan2.1_vace_14B_fp16.safetensors"
python genvideo/runpod_gpu.py delete POD                  # billing stops
```

With the dev server started under the same `RIPPEY_COMFY_URL`, the studio's Settings panel shows the rented GPU.

The chess set is Poly Haven's CC0 "Chess Set" (glTF 2k); only its shapes, normal and AO maps are used.

## Not here yet

- The hands are simple shapes, not full characters: the one-finger scratch and the Brain's last look still need 3D Oobie and Brain models.
- Boards seen behind the characters in original shots still show the original (wrong) positions.
- Music: the original score can't follow the new cut; cuts get room tone and piece sounds only.
- Local AI video (Wan VACE 1.3B) runs, but one 3-second try at 832x480 takes 70-77 minutes on a GTX 1660 Ti, and it doesn't match the original's look yet: test E1 kept the board, the move and the camera but made Oobie orange and thin; E2 (Oobie's guide reshaped) got his skin, body and background close, but his fingers turn into a claw during the grab and the light is plainer than the original's. The bigger 14B model runs on a rented GPU instead (see "Remote GPU"): test E6 took 8 minutes on an A40 at $0.59 an hour and kept the knight in Oobie's fingers through the whole carry, but the skin is still softer than the original's.
