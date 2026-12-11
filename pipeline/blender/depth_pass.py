"""Render a depth guide (near = white, far = black) from a scene saved by chess_scene.py, for video models
that take a depth control (Wan VACE in ComfyUI).

    blender -b SCENE.blend -P depth_pass.py -- --out DIR [--near 0.4] [--far 4.0] [--start 1] [--end N] [--hide oobie_,brain_]

Every object gets an emission material whose brightness is the normalised inverse view depth
((1/z - 1/far) / (1/near - 1/far)), so the guide is linear in disparity like the depth maps these models
were trained on. Motion blur and depth of field are off; the camera, its animation and the timing are the scene's.
--hide leaves out every object whose name starts with one of the given prefixes (oobie_,brain_ = the characters,
for a guide that repaints only the board around a character kept from the footage).
"""
import argparse
import sys
from pathlib import Path

import bpy


def depth_material(near, far):
    m = bpy.data.materials.new("depth_guide")
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    cam = nt.nodes.new("ShaderNodeCameraData")
    inv = nt.nodes.new("ShaderNodeMath")
    inv.operation = "DIVIDE"
    inv.inputs[0].default_value = 1.0
    nt.links.new(cam.outputs["View Z Depth"], inv.inputs[1])
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.clamp = True
    rng.inputs["From Min"].default_value = 1.0 / far
    rng.inputs["From Max"].default_value = 1.0 / near
    nt.links.new(inv.outputs[0], rng.inputs["Value"])
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(rng.outputs["Result"], emit.inputs["Color"])
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(emit.outputs[0], out.inputs["Surface"])
    return m


def main():
    a = argparse.ArgumentParser()
    a.add_argument("--out", required=True)
    a.add_argument("--near", type=float, default=0.4)
    a.add_argument("--far", type=float, default=4.0)
    a.add_argument("--start", type=int, default=0)
    a.add_argument("--end", type=int, default=0)
    a.add_argument("--samples", type=int, default=8)
    a.add_argument("--hide", default="", help="comma-separated object name prefixes to leave out")
    args = a.parse_args(sys.argv[sys.argv.index("--") + 1:])
    scene = bpy.context.scene
    scene.view_layers[0].material_override = depth_material(args.near, args.far)
    scene.world = bpy.data.worlds.new("depth_black")
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0, 0, 0, 1)
        bg.inputs["Strength"].default_value = 0.0
    hide = tuple(p for p in args.hide.split(",") if p)
    for o in scene.objects:
        if o.type == "LIGHT" or (hide and o.name.startswith(hide)):
            o.hide_render = True
    r = scene.render
    r.use_motion_blur = False
    if scene.camera and scene.camera.data:
        scene.camera.data.dof.use_dof = False
    for vt in ("Raw", "Standard"):  # Raw writes the emission value as is (no display curve)
        try:
            scene.view_settings.view_transform = vt
            break
        except TypeError:
            pass
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.view_settings.gamma = 1.0
    scene.display_settings.display_device = "sRGB"
    if hasattr(scene, "eevee"):
        scene.eevee.taa_render_samples = args.samples
        for attr in ("use_raytracing", "use_bloom", "use_gtao", "use_ssr"):
            if hasattr(scene.eevee, attr):
                setattr(scene.eevee, attr, False)
    r.image_settings.file_format = "PNG"
    r.image_settings.color_mode = "BW"
    r.image_settings.color_depth = "16"
    r.use_overwrite = True
    r.use_placeholder = False
    if args.start:
        scene.frame_start = args.start
    if args.end:
        scene.frame_end = args.end
    r.filepath = str(Path(args.out) / "####")
    bpy.ops.render.render(animation=True)
    print(f"DEPTH DONE frames {scene.frame_start}-{scene.frame_end} -> {args.out}")


main()
