# Rippey Studios

A browser-based animation studio for original animations, character stories and animated ads.
Everything runs locally in the browser; projects are saved automatically to IndexedDB.

## Run it

```bash
npm install
npm run dev        # http://127.0.0.1:5230
npm test           # unit tests (vitest)
npm run build      # typecheck + production build in dist/
```

Requires Node 20+. MP4 export needs a browser with WebCodecs (Chrome or Edge).

## What works today

| Area | Working |
| --- | --- |
| **Projects** | New project with size presets, custom size, frame rate, length · rename · duplicate · delete · custom or automatic thumbnails · search and sort · recent row · per-project backup |
| **Animation Studio** | Canvas with pan/zoom · select, move, resize, rotate · opacity · layers (add, rename, reorder, hide, lock, delete) · import images · keyframes (add, move, delete, easing per segment) · separate keys per property (Position / Rotation / Size / Opacity rows under each object on the timeline, each with its own timing and easing) · auto-key · timeline scrubbing, ranges, markers · object in/out trimming · onion skin · play/pause/loop · undo/redo · versions (save/restore) · camera object (pan, zoom, tilt and shake with keyframes; camera view button; layers can be pinned to the screen so titles stay still) · blend modes per object (Add glow, Screen, Multiply, Overlay, Color, Saturation) · sound on the timeline (music and effect clips: drag to place, volume, mute, start at playhead, remove; plays with the playhead) |
| **Interpolation** | Position, rotation, scale and opacity between keyframes with linear, ease-in, ease-out, ease-in-out or hold. Each property follows only its own keys, so a spin can start or end at a different moment than a slide. Auto-key on keys only what you changed: place an object at 0 s, move it at 3 s, it animates. Auto-key off: edits shift the whole animation |
| **Drawing** | Pencil, pressure-sensitive brush (pen tablets), eraser, eyedropper, brush size, rectangle, ellipse, triangle, line · vector strokes on drawing objects · paper-sketch import (cleans white paper to transparent) |
| **Characters** | Profile with cover, description, tags · permanent design rules (e.g. Oobie: three legs, googly eyes, no mouth) · front/side/back turnaround · palette · reference, expression, pose, style and animation-reference galleries · place in any project · copy rules as AI text |
| **Asset Library** | Upload or drag-drop · categories (characters, backgrounds, props, objects, textures, sound effects, music, images, clips) · folders · tags · search · thumbnails · add images to a project |
| **Storyboards** | Draw panels with the studio tools · photos of hand-drawn boards (one panel per photo) · reorder by drag, duplicate, delete · duration, shot type, camera direction, transition, dialogue, notes · character insert · animatic preview with camera moves and subtitles · send to the Animation Studio as a timed project |
| **Academy** | Course-style topic library (12 principles, movement, walk/run cycles, timing, storyboarding, cinematography, camera, lighting, storytelling, color, ad psychology) · notes, tutorial and video links, reference images · done tracking · search · custom topics |
| **Marketing** | Presets for TikTok, Instagram Reels, YouTube Shorts, Pinterest video, product ad, mascot intro, commercial, brand story · **Chess edit** generator: famous sacrifice games (Opera Game 1858, Réti–Tartakower 1910, Lasker–Thomas 1912) on a blue board with a move effect per piece, capture clashes, brilliant badges, checkmate freezes, cut-out photos of the players beside the board that react to checks, brilliant moves and mate (public domain or CC0, sources in `public/chess/players/CREDITS.md`) and an original phonk beat synthesized in code, saved as a normal editable project · the chess edit can open with a mate-in-one puzzle from our book *Checkmate in One!* (book tag with its cover under the board, `public/chess/book`) and play the answer as the last game · ad project list · playbook of strategies, principles and results (numbers as entered) |
| **Saving & export** | Autosave to IndexedDB · full and per-project backup zips (restore by import) · export PNG frame, PNG sequence (zip), GIF, MP4 with sound (AAC) · MP4 and GIF exports can keep a copy in Assets → Clips |

## Not built yet (shown as "Planned" or "Not connected" in the app)

- **AI generation.** The provider interface, request builder (character rules, scope, frames, objects) and result handling (new layer + saved version, originals untouched) are in `src/ai/`. No provider is connected, so the Generate button stays disabled.
- **Cloud sync.** Storage goes through `StorageBackend` (`src/storage/backend.ts`); a cloud backend can implement it later.
- **Video clips on the timeline.** Video files can be stored in the Asset Library but not yet placed in projects. (Sound clips can.)
- **Text tool.** Titles are made as pictures (the chess edit draws its own); there is no text object to type into yet.

## Architecture

```
src/
  model/      Types, defaults, keyframe interpolation, geometry, pure scene operations (immer)
  render/     One Canvas2D renderer used by the editor, thumbnails, animatic and every export
  state/      Editor store (zustand): scene, undo/redo history, playback, tools, view
  storage/    StorageBackend interface, IndexedDB backend, repo helpers, backups, seed data
  ai/         Provider interface, registry (empty), request builder, result application
  features/   Generators; chess/ = game plans (chess.js), art, move choreography, synthesized beat and effects
  pages/      Projects, Studio, Characters, Assets, Storyboards, Academy, Marketing, Settings
  components/ UI kit, tooltips, menus, dialogs, toasts
```

- Scene edits are pure functions that return new scenes, so undo/redo is a list of snapshots that share unchanged parts.
- Objects keep a base transform plus sorted keyframes; the renderer asks `transformAt(object, frame)` for every draw.
- A keyframe's optional `props` lists the property groups it sets (none = all, which is how older projects load) and `eases` can override its easing per group.
- Storyboard panels use the same editor and store as the studio, one store per panel.
- In dev only, `POST /__rippey/save?name=file.mp4` (same origin, header `x-rippey-save: 1`) writes an export to `./exports`, which git ignores.

## Keyboard

Space play · ←/→ frame · Shift+←/→ keyframe · K key · V select · H hand · P pencil · B brush · E eraser · R/O/T/L shapes · [ ] brush size · Ctrl+Z / Ctrl+Shift+Z undo/redo · Ctrl+D duplicate · Ctrl+I import · Del delete · 0 fit
