"""Read-only Blender inventory and isolated character previews.

Run with Blender's -b and --disable-autoexec. Never saves the input .blend.
The output directory must be new; report/PNGs may contain private asset data.
"""
import argparse
import json
import math
import re
import sys
from pathlib import Path
from itertools import combinations

import bpy
from mathutils import Vector

def args():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument("--group", action="append", default=[], metavar="LABEL=collection:NAME|prefix:NAME|object:NAME")
    p.add_argument("--frame", type=int)
    p.add_argument("--size", type=int, default=480, choices=range(128, 1025), metavar="128..1024")
    p.add_argument("--front", choices=["-Y", "+Y", "-X", "+X"], default="-Y")
    tokens = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    # Negative axis labels are values, not option flags.
    for i in range(len(tokens) - 1):
        if tokens[i] == "--front" and tokens[i + 1] in ("-Y", "-X"):
            tokens[i:i + 2] = [f"--front={tokens[i + 1]}"]
            break
    return p.parse_args(tokens)

def limits(points):
    return [[min(p[i] for p in points) for i in range(3)],
            [max(p[i] for p in points) for i in range(3)]]

def bound(obj):
    return limits([obj.matrix_world @ Vector(corner) for corner in obj.bound_box])

def volume(box):
    return math.prod(max(0.0, box[1][i] - box[0][i]) for i in range(3))

def overlap(a, b):
    both = [[max(a[0][i], b[0][i]) for i in range(3)],
            [min(a[1][i], b[1][i]) for i in range(3)]]
    denom = min(volume(a), volume(b))
    return volume(both) / denom if denom > 1e-15 else 0.0

def select(meshes, selector):
    kind, sep, name = selector.partition(":")
    if not sep or not name:
        raise ValueError(f"Invalid selector: {selector}")
    if kind == "collection":
        c = bpy.data.collections.get(name)
        if c is None:
            raise ValueError(f"No collection {name!r}")
        names = {obj.name for obj in c.all_objects}
        return [obj for obj in meshes if obj.name in names]
    if kind == "prefix":
        return [obj for obj in meshes if obj.name.startswith(name)]
    if kind == "object":
        return [obj for obj in meshes if obj.name == name]
    raise ValueError(f"Unknown selector type: {kind}")

def render_groups(src, groups, deps, out, size, front):
    # Create a temporary scene; only evaluated mesh copies, no original scene edits.
    scene = bpy.data.scenes.new("Review - temporary")
    scene.render.engine = "BLENDER_WORKBENCH"
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    shade = scene.display.shading
    shade.light = "STUDIO"
    shade.color_type = "MATERIAL"
    shade.show_shadows = True
    shade.show_cavity = True
    shade.cavity_type = "BOTH"
    shade.background_type = "WORLD"
    scene.world = bpy.data.worlds.new("Review world")
    scene.world.color = (0.10, 0.10, 0.10)
    cam_data = bpy.data.cameras.new("Review camera")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("Review camera", cam_data)
    scene.collection.objects.link(cam)
    scene.camera = cam
    prepared = []
    for label, objects in groups:
        copies = []
        for obj in objects:
            ev = obj.evaluated_get(deps)
            mesh = bpy.data.meshes.new_from_object(ev, preserve_all_data_layers=True, depsgraph=deps)
            if len(mesh.vertices) == 0:
                bpy.data.meshes.remove(mesh)
                continue
            copy = bpy.data.objects.new("review_" + obj.name, mesh)
            scene.collection.objects.link(copy)
            copy.matrix_world = ev.matrix_world.copy()
            copy.hide_render = True
            copies.append(copy)
        if not copies:
            raise ValueError(f"Group {label!r} has no renderable vertices")
        # Use actual world-space transformed vertices to avoid stale bound_box data.
        points = [o.matrix_world @ Vector(corner) for o in copies for corner in o.bound_box]
        box = limits(points)
        center = Vector([(box[0][i] + box[1][i]) / 2 for i in range(3)])
        for copy in copies:
            m = copy.matrix_world.copy()
            m.translation -= center
            copy.matrix_world = m
        # Common scale across all candidates, preserving relative size.
        radius = max((p - center).length for p in points)
        prepared.append((label, copies, radius))
    radius = max(p[2] for p in prepared)
    if radius <= 0:
        raise ValueError("Degenerate candidate geometry")
    cam_data.ortho_scale = radius * 2.25
    cam_data.clip_end = radius * 40 + 10
    cam_data.clip_start = max(radius * 0.001, 0.000001)
    f = Vector({"-Y": (0,-1,0), "+Y": (0,1,0), "-X": (-1,0,0), "+X": (1,0,0)}[front])
    right = Vector((-f.y, f.x, 0))
    views = {"front": f, "side": right, "back": -f, "three_quarter": (f + right * 0.75 + Vector((0,0,0.12))).normalized()}
    files = []
    for label, copies, _ in prepared:
        for copy in copies:
            copy.hide_render = False
        for view, direction in views.items():
            cam.location = direction * radius * 5
            cam.rotation_euler = (-cam.location).to_track_quat("-Z", "Y").to_euler()
            name = f"{label}__{view}.png"
            scene.render.filepath = str(out / name)
            bpy.ops.render.render(write_still=True, scene=scene.name)
            files.append(name)
        for copy in copies:
            copy.hide_render = True
    return files

def main():
    a = args()
    out = a.out.resolve()
    out.mkdir(parents=True, exist_ok=False)
    src = bpy.context.scene
    if a.frame is not None:
        src.frame_set(a.frame)
    deps = bpy.context.evaluated_depsgraph_get()
    meshes = sorted((o for o in src.objects if o.type == "MESH"), key=lambda o: o.name)
    items = []
    for obj in meshes:
        ev = obj.evaluated_get(deps)
        items.append({
            "name": obj.name, "collections": sorted(c.name for c in obj.users_collection),
            "parent": obj.parent.name if obj.parent else None,
            "vertices": len(obj.data.vertices), "polygons": len(obj.data.polygons),
            "evaluated_vertices": len(ev.data.vertices), "evaluated_polygons": len(ev.data.polygons), "bounds": bound(ev),
            "materials": [m.material.name if m.material else None for m in obj.material_slots],
            "modifiers": [{"name": m.name, "type": m.type} for m in obj.modifiers],
            "hide_render": obj.hide_render, "hide_viewport": obj.hide_viewport,
            "visible": obj.visible_get(), "mesh_data": obj.data.name,
        })
    groups = []
    for spec in a.group:
        label, sep, selector = spec.partition("=")
        if not sep or not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", label):
            raise ValueError("Group requires a unique safe label, e.g. ai=collection:Candidate")
        if any(label == x[0] for x in groups):
            raise ValueError(f"Repeated group {label}")
        found = select(meshes, selector)
        if not found:
            raise ValueError(f"No matching meshes for {spec}")
        groups.append((label, found))
    records = []
    # Keep widget/edge-only mesh objects in inventory, not in overlap screening.
    surfaced = [item for item in items if item["evaluated_polygons"] > 0]
    for x, y in combinations(surfaced, 2):
        ratio = overlap(x["bounds"], y["bounds"])
        if ratio >= 0.85:
            records.append({"a": x["name"], "b": y["name"], "smaller_box_overlap": round(ratio, 4),
                            "same_mesh_datablock": x["mesh_data"] == y["mesh_data"]})
    records.sort(key=lambda v: v["smaller_box_overlap"], reverse=True)
    report = {
        "schema": 1, "blender": bpy.app.version_string, "frame": src.frame_current,
        "scene": src.name, "mesh_count": len(items), "objects": items,
        "overlap_mesh_count": len(surfaced), "excluded_surface_less_mesh_count": len(items) - len(surfaced),
        "high_bounds_overlap_count": len(records), "high_bounds_overlap_candidates": records[:200],
        "warning": "Bounding box overlap is a screening heuristic, NOT proof of mesh intersection, duplicate geometry or origin. Joint overlaps and nested mask/body geometry can be intentional.",
        "groups": [{"label": l, "objects": [o.name for o in obs],
                    "hidden_members": [{"name": o.name, "hide_render": o.hide_render,
                                        "hide_viewport": o.hide_viewport,
                                        "visible_in_view_layer": o.visible_get()}
                                       for o in obs if o.hide_render or o.hide_viewport or not o.visible_get()]}
                   for l, obs in groups],
        "previews": [],
    }
    report_path = out / "report.json"
    report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    if groups:
        report["previews"] = render_groups(src, groups, deps, out, a.size, a.front)
        report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
    print(f"RIPPEY_REVIEW_OK: {len(items)} meshes, {len(report['previews'])} previews")

if __name__ == "__main__":
    main()
