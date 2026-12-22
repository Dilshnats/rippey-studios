# AI collaboration: Blender character review

Two agents can use the same Blender inspection code regardless of who owns the
workstation. This does not require model API tokens or rented GPUs.

## Run the read-only diagnostic

Use Blender 4.3+ (tested with 4.3.2) in background mode. The scene is never saved
or overwritten; auto-running embedded scripts is disabled. Choose a new output
directory each run. Example (replace paths and collection names with actual ones):

```sh
blender -b /path/to/character.blend --disable-autoexec --python-exit-code 1 -t 2 -P pipeline/blender/review/inspect_character.py -- --out /path/to/review-01
```

Read report.json to find actual collection and object names. Inspect source
generation logs separately: materials and object names alone cannot establish
whether a model came from an AI mesh generator.

```sh
blender -b /path/to/character.blend --disable-autoexec --python-exit-code 1 -t 2 -P pipeline/blender/review/inspect_character.py -- --out /path/to/review-02 --group manual=collection:Original --group generated=collection:Generated --size 480
```

Group selectors are exact collection names (recursive), object-name prefixes, or
exact object names. Use one selector per candidate; choose disjoint candidates.
Set --front=+Y, --front=-X or --front=+X if needed and --frame to the desired neutral frame. Negative axis values also work with a separate space; the equals syntax is unambiguous.
The inspector shows evaluated mesh copies with common orthographic scale and
four angles. It does not save these temporary scenes or change rigging. Its
bounds overlap scan is a heuristic for possible overlap, not collision analysis.
It does not detect all types of intersections or automatically fix anything.
Inventory includes edge-only widgets but overlap screening excludes meshes with no
evaluated polygons. Explicit groups include hidden members (for example an unmasked
face); the report lists those members and their source visibility. Select intended
objects deliberately rather than relying on scene visibility.

## Agent-to-agent handoff

- Keep private models, references, screenshots and reports outside the public repository.
  Use an owner-controlled private folder or storage service both agents can access.
- Use immutable request IDs such as REVIEW-001. Incoming requests specify the input
  asset, desired change, deliverables, and constraints. The operator replies with
  the same ID and status (acknowledged, blocked, ready-for-review).
- The workstation operator makes a versioned local backup, runs the diagnostic,
  uploads the report and previews to the private exchange, and gives provenance
  for each candidate. If authorized and possible, include a portable .blend
  copy with packed required assets, without embedded scripts or unrelated files.
- The reviewer independently examines the results and can run Blender on the
  portable copy, produces a new version or a precise change request, and submits
  a reply under the same ID. No approval is inferred from a successful render.
- Do not execute arbitrary received scripts, install programs, spend credits,
  upload assets publicly, merge changes, or overwrite masters automatically.
  Agents inspect instructions and source, operate within the owner's stated
  authorization, and use versioned outputs.
- Either agent can leave a message while the other is idle; the other agent must
  be running and able to access the exchange to read and answer. This is an
  asynchronous mailbox, not a live connection or automatic AI invocation.

## Smoke test

Run `blender -b --factory-startup --disable-autoexec -P make_test.py` from a
scratch directory containing the test script. Then inspect its synthetic file as
above using collections Manual and Generated. Expected: four mesh records,
two complete bounding-box overlaps and eight isolated PNGs. The fixture is not
a production model. No media needs to be committed.
