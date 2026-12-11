"""Render one still from a scene saved by chess_scene.py, optionally leaving objects out, e.g. both characters for a
gray guide that shows only the right position (genvideo/gray_guide.py).

    blender -b SCENE.blend -P still.py -- --out OUT.png [--frame 1] [--hide oobie_,brain_] [--samples 32]

--hide leaves out every object whose name starts with one of the given prefixes. Camera, lights, timing and render
size are the scene's.
"""
import argparse
import sys

import bpy


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--out", required=True)
    a.add_argument("--frame", type=int, default=1)
    a.add_argument("--hide", default="", help="comma-separated object name prefixes to leave out")
    a.add_argument("--samples", type=int, default=32)
    args = a.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    hide = tuple(p for p in args.hide.split(",") if p)
    for o in scene.objects:
        if hide and o.name.startswith(hide):
            o.hide_render = True
    if hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = args.samples
    scene.frame_set(args.frame)
    scene.render.image_settings.file_format = "PNG"
    scene.render.filepath = args.out
    bpy.ops.render.render(write_still=True)
    print(f"STILL DONE frame {args.frame} -> {args.out}")


main()
