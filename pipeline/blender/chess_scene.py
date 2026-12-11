"""Build and render an exact chess sequence in Blender from game_states.json (see ../chess_states.py).

    blender -b --factory-startup -P chess_scene.py -- --states S.json --shot SHOT.json --asset chess_set.gltf \
        --out OUTDIR [--engine eevee|cycles] [--stills 2.0,5.5] [--samples 64] [--res 1280x720]

SHOT.json:
    {"fromPly": 32, "toPly": 38, "fps": 30, "lead": 2.0, "tail": 0.0,
     "plies": {"33": {"move": 1.2, "hold": 1.2}, ...},          # seconds; defaults move 1.1, hold 1.0
     "camera": [{"t": 0, "target": "d3" | [x,y,z], "az": -128, "el": 38, "dist": 0.78, "lens": 38}, ...],
     "fstop": 2.8, "tableRadius": 0.78}
"tableRadius" is the round table's radius in metres (0.40 = the table in the original film, just past the board's
corners; captured pieces are set down up to ~0.45 m from the centre, so keep 0.5 or more in shots with captures).
az/el in degrees around the target (az -90 = White's side, 180 = the queenside), dist in metres.
"camera": {"auto": {"el": 30, "lens": 42, "wide": 0.8, "side": -90}} frames every move by itself: a wide start,
then each move from the side it happens on (always from White's half, so the board never flips), with a slow
push-in while the move is held.
"camera": {"side": {"az": 30, "el": 26, "dist": 1.05, "lens": 34, "follow": 0.35}} holds one 3/4 view from the
kingside (never crossing the line between the two players) and drifts toward each move ("followZ": false keeps the
view's height, so a tall hand stays in frame).
"slap": {"at": 0.6, "path": [[t, x, y, z], ...], "size": [0.05, 0.56, 0.07], "tilt": 30} knocks the pieces off with real
rigid-body physics: an unseen paddle follows the path (t in seconds from "at") and every piece becomes a physical
body at "at". With "hands", Oobie's head-hand rides the paddle, so the hand is what hits them.
"hands": {...} (see hands.py) makes Oobie's head-hand and the Brain's hand move every piece; "move" times are then
replaced by the hands' own reach, grip, carry and release, and timing.json lists each grab's lift and set-down.

Pieces keep one object each for the whole game (ids from chess_states.py), captured pieces are carried off the
board to the side, and every held position is checked square by square against the PGN before rendering.
Pieces: geometry from Poly Haven "Chess Set" (CC0), re-finished in wood. Board, table and room are built here.
"""
import argparse
import json
import math
import sys
from pathlib import Path

import bpy
from mathutils import Vector

S = 0.0579           # square size (m), matches the asset's piece spacing
BOARD_TOP = 0.0174   # piece base height on the board
HALF = 4 * S
BORDER = 0.045
TYPE_NAMES = {"P": "pawn", "N": "knight", "B": "bishop", "R": "rook", "Q": "queen", "K": "king"}


# ---------- helpers ----------
def sq_xy(name):
    f, r = ord(name[0]) - 97, int(name[1]) - 1
    return Vector(((f - 3.5) * S, (r - 3.5) * S))


def xy_sq(x, y):
    if abs(x) >= HALF or abs(y) >= HALF:
        return None
    return "abcdefgh"[int(math.floor(x / S + 4))] + str(int(math.floor(y / S + 4)) + 1)


def target_vec(t):
    if isinstance(t, str):
        v = sq_xy(t)
        return Vector((v.x, v.y, BOARD_TOP + 0.025))
    return Vector(t)


ALIASES = {"Fac": ("Fac", "Factor"), "Factor": ("Factor", "Fac")}


def sock(node, name, typ=None, out=False):
    for n in ALIASES.get(name, (name,)):
        for s in (node.outputs if out else node.inputs):
            if s.name == n and (typ is None or s.type == typ) and getattr(s, "enabled", True):
                return s
    names = [(s.name, s.type) for s in (node.outputs if out else node.inputs)]
    raise KeyError(f"{node.bl_idname} has no {'output' if out else 'input'} {name} {typ or ''}: {names}")


def principled(nt):
    return next(n for n in nt.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled")


def set_in(node, name, value):
    try:
        sock(node, name).default_value = value
    except KeyError:
        pass


def wood_material(name, c1, c2, rough, coat=0.0, coat_rough=0.08, scale=210.0, axis="X", noise=30.0,
                  distort=4.0, contrast=0.6, normal_img=None, ao_img=None, normal_strength=0.45):
    """Procedural wood: wave bands warped by noise, per-object random phase. Object-space, metres."""
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nodes, links = nt.nodes, nt.links
    bsdf = principled(nt)
    tc = nodes.new("ShaderNodeTexCoord")
    info = nodes.new("ShaderNodeObjectInfo")
    off = nodes.new("ShaderNodeVectorMath")
    off.operation = "ADD"
    rnd = nodes.new("ShaderNodeCombineXYZ")
    mul = nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    mul.inputs[1].default_value = 7.3
    links.new(sock(info, "Random", out=True), mul.inputs[0])
    links.new(mul.outputs[0], sock(rnd, "X"))
    links.new(mul.outputs[0], sock(rnd, "Y"))
    links.new(mul.outputs[0], sock(rnd, "Z"))
    links.new(sock(tc, "Object", out=True), off.inputs[0])
    links.new(sock(rnd, "Vector", out=True), off.inputs[1])
    # long streaky grain: noise stretched across the grain direction (scale = stretch, noise = base frequency)
    stretch = nodes.new("ShaderNodeVectorMath")
    stretch.operation = "MULTIPLY"
    stretch.inputs[1].default_value = tuple(1.0 if ax == axis else scale for ax in "XYZ")
    links.new(off.outputs[0], stretch.inputs[0])
    nz = nodes.new("ShaderNodeTexNoise")
    sock(nz, "Scale").default_value = noise
    sock(nz, "Detail").default_value = 10.0
    sock(nz, "Roughness").default_value = 0.62
    set_in(nz, "Distortion", distort)
    links.new(stretch.outputs[0], sock(nz, "Vector"))
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.5 - contrast / 2
    ramp.color_ramp.elements[1].position = 0.5 + contrast / 2
    ramp.color_ramp.elements[0].color = (*c2, 1)
    ramp.color_ramp.elements[1].color = (*c1, 1)
    links.new(sock(nz, "Fac", out=True), sock(ramp, "Fac"))
    color_out = sock(ramp, "Color", out=True)
    if ao_img is not None:
        img = nodes.new("ShaderNodeTexImage")
        img.image = ao_img
        img.image.colorspace_settings.name = "Non-Color"
        sep = nodes.new("ShaderNodeSeparateColor")
        links.new(sock(img, "Color", out=True), sep.inputs[0])
        ao = nodes.new("ShaderNodeMix")
        ao.data_type = "RGBA"
        ao.blend_type = "MULTIPLY"
        sock(ao, "Factor", "VALUE").default_value = 0.8
        links.new(color_out, sock(ao, "A", "RGBA"))
        links.new(sep.outputs[0], sock(ao, "B", "RGBA"))
        color_out = sock(ao, "Result", "RGBA", out=True)
    links.new(color_out, sock(bsdf, "Base Color"))
    sock(bsdf, "Roughness").default_value = rough
    set_in(bsdf, "Coat Weight", coat)
    set_in(bsdf, "Coat Roughness", coat_rough)
    if normal_img is not None:
        img = nodes.new("ShaderNodeTexImage")
        img.image = normal_img
        img.image.colorspace_settings.name = "Non-Color"
        nm = nodes.new("ShaderNodeNormalMap")
        sock(nm, "Strength").default_value = normal_strength
        links.new(sock(img, "Color", out=True), sock(nm, "Color"))
        links.new(sock(nm, "Normal", out=True), sock(bsdf, "Normal"))
    return m


def plain_material(name, color, rough):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = principled(m.node_tree)
    sock(b, "Base Color").default_value = (*color, 1)
    sock(b, "Roughness").default_value = rough
    return m


def box(name, size, loc, bevel=0.0, mat=None):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel:
        mod = o.modifiers.new("bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 3
    if mat:
        o.data.materials.append(mat)
    return o


def find_image(part):
    return next((im for im in bpy.data.images if part in im.name), None)


# ---------- scene ----------
def build_set(asset, table_radius=0.78):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=asset)
    board = bpy.data.objects.get("board")
    if board:
        bpy.data.objects.remove(board, do_unlink=True)
    w_nor, b_nor = find_image("pieces_white_nor"), find_image("pieces_black_nor")
    w_arm, b_arm = find_image("pieces_white_arm"), find_image("pieces_black_arm")
    mats = {
        "w": wood_material("boxwood", (0.74, 0.56, 0.32), (0.63, 0.46, 0.24), 0.33, coat=0.35, scale=30,
                           axis="Z", noise=12, distort=0.3, contrast=0.3, normal_img=w_nor, ao_img=w_arm),
        "b": wood_material("ebony", (0.034, 0.020, 0.012), (0.016, 0.010, 0.007), 0.26, coat=0.6, scale=30,
                           axis="Z", noise=12, distort=0.3, contrast=0.4, normal_img=b_nor, ao_img=b_arm),
    }
    pieces = {}
    for o in bpy.data.objects:
        if o.name.startswith("piece_"):
            _, kind, color = o.name.split("_")[:3]
            o.data.materials.clear()
            o.data.materials.append(mats["w" if color == "white" else "b"])
            o.rotation_euler = (0, 0, math.pi)  # asset faces the other way round
            pieces.setdefault((color[0], kind), []).append(o)
    for v in pieces.values():
        v.sort(key=lambda o: o.name)

    maple = wood_material("maple", (0.53, 0.33, 0.14), (0.43, 0.25, 0.095), 0.34, coat=0.25, coat_rough=0.14,
                          scale=40, axis="X", noise=6, distort=0.4, contrast=0.5)
    walnut = wood_material("walnut", (0.085, 0.040, 0.017), (0.045, 0.019, 0.008), 0.34, coat=0.25,
                           coat_rough=0.14, scale=40, axis="Y", noise=6, distort=0.4, contrast=0.6)
    frame_m = wood_material("frame", (0.10, 0.045, 0.020), (0.060, 0.026, 0.011), 0.34, coat=0.25,
                            coat_rough=0.14, scale=40, axis="X", noise=4, distort=0.4, contrast=0.5)
    table_m = wood_material("table", (0.070, 0.033, 0.015), (0.040, 0.018, 0.008), 0.45, coat=0.12, scale=35,
                            axis="X", noise=2.5, distort=0.6, contrast=0.4)
    wall_m = plain_material("wall", (0.035, 0.020, 0.012), 0.85)

    size = 2 * HALF + 2 * BORDER
    box("board_frame", (size, size, 0.0160), (0, 0, 0.0080), bevel=0.003, mat=frame_m)
    box("board_inlay", (2 * HALF + 0.008, 2 * HALF + 0.008, 0.0010), (0, 0, 0.0163), mat=maple)
    tile_mesh = {}
    for f in range(8):
        for r in range(8):
            dark = (f + r) % 2 == 0
            key = "d" if dark else "l"
            x, y = (f - 3.5) * S, (r - 3.5) * S
            if key not in tile_mesh:
                o = box(f"tile_{key}", (S - 0.0005, S - 0.0005, 0.0020), (x, y, BOARD_TOP - 0.0010), bevel=0.0004,
                        mat=walnut if dark else maple)
                tile_mesh[key] = o.data
                o.name = f"tile_{'abcdefgh'[f]}{r + 1}"
            else:
                o = bpy.data.objects.new(f"tile_{'abcdefgh'[f]}{r + 1}", tile_mesh[key])
                bpy.context.collection.objects.link(o)
                o.location = (x, y, BOARD_TOP - 0.0010)
                o.modifiers.new("bevel", "BEVEL").width = 0.0004
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=table_radius, depth=0.035, location=(0, 0, -0.0175))
    t = bpy.context.active_object
    t.name = "table"
    t.data.materials.append(table_m)
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=2.6, depth=4.0, location=(0, 0, 0.6), end_fill_type="NOTHING")
    w = bpy.context.active_object
    w.name = "room"
    w.data.materials.append(wall_m)
    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=2.6, fill_type="NGON", location=(0, 0, -0.75))
    fl = bpy.context.active_object
    fl.name = "floor"
    fl.data.materials.append(table_m)
    return pieces


def lights():
    scene = bpy.context.scene
    world = bpy.data.worlds.new("dark")
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs[0].default_value = (0.0035, 0.0022, 0.0016, 1)
    scene.world = world

    def add(kind, name, loc, color, power, size=None, rot_to=(0, 0, 0)):
        d = bpy.data.lights.new(name, kind)
        d.color = color
        d.energy = power
        if kind == "SPOT":
            d.spot_size = math.radians(42)
            d.spot_blend = 0.55
            d.shadow_soft_size = size
        elif kind == "AREA":
            d.shape = "DISK"
            d.size = size
        o = bpy.data.objects.new(name, d)
        scene.collection.objects.link(o)
        o.location = loc
        direction = Vector(rot_to) - Vector(loc)
        o.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
        if hasattr(d, "use_shadow_jitter"):
            d.use_shadow_jitter = True
        return o

    add("SPOT", "key_spot", (0.08, -0.22, 1.25), (1.0, 0.74, 0.50), 165, size=0.16)
    add("AREA", "rim", (0.15, 0.95, 0.55), (1.0, 0.64, 0.38), 40, size=0.9)
    add("AREA", "fill", (-0.75, -0.85, 0.45), (1.0, 0.80, 0.62), 6, size=1.2)
    add("AREA", "wall_glow", (0.0, 1.6, 1.1), (1.0, 0.60, 0.34), 60, size=1.5, rot_to=(0, 2.6, 0.4))


# ---------- animation ----------
def assign(pieces, states, from_ply):
    """Map game ids -> asset objects (one object per physical piece for the whole game)."""
    pos0 = states["positions"][0]["pieces"]
    by_kind = {}
    for pid in sorted(pos0):
        c, t, sq = pid.split("_")
        by_kind.setdefault((c, TYPE_NAMES[t]), []).append(pid)
    objs = {}
    for k, ids in by_kind.items():
        for pid, o in zip(ids, pieces[k]):
            objs[pid] = o
            o.name = "pc_" + pid
    return objs


def graveyard_spot(color, k):
    side = 1 if color == "w" else -1          # white pieces taken by Black sit on the kingside edge
    col, row = divmod(k, 8)
    return Vector((side * (HALF + BORDER + 0.045 + col * 0.05), (3.5 - row) * 0.055, 0.0))


def taken_spot(color, k):
    """Hands mode: the capturer keeps what it took on its own side of the table, queenside, rows of five."""
    side = -1 if color == "b" else 1          # black pieces taken by White sit in front of White (y < 0)
    row, col = divmod(k, 5)
    return Vector((-0.035 - col * 0.052, side * (HALF + BORDER + 0.045 + row * 0.052), 0.0))


def animate_hands(states, shot, objs, rigs, hands):
    fps = shot.get("fps", 30)
    bpy.context.scene.render.fps = fps
    a = shot["fromPly"]
    taken, grave = {"w": 0, "b": 0}, {}
    for p in states["plies"][:a]:
        if p["captured"]:
            c = p["captured"][0]
            grave[p["captured"]] = taken_spot(c, taken[c])
            taken[c] += 1
    start_pos = {}
    for pid, info in states["positions"][a]["pieces"].items():
        v = sq_xy(info["square"])
        start_pos[pid] = Vector((v.x, v.y, BOARD_TOP))

    def grave_spot(pid):
        c = pid[0]
        taken[c] += 1
        return taken_spot(c, taken[c] - 1)

    tracks, carries, timeline, holds, events, end = hands.plan(states, shot, objs, rigs, start_pos, grave_spot)
    hands.bake(tracks, carries, objs, start_pos, grave, fps, end)
    return holds, end, timeline, events


def key_loc(o, frame, loc):
    o.location = loc
    o.keyframe_insert("location", frame=frame)


def animate(states, shot, objs):
    fps = shot.get("fps", 30)
    scene = bpy.context.scene
    scene.render.fps = fps
    fr = lambda t: round(t * fps) + 1
    a, b = shot["fromPly"], shot["toPly"]
    start_pos = states["positions"][a]["pieces"]
    taken = {"w": 0, "b": 0}
    for p in states["plies"][:a]:
        if p["captured"]:
            c = p["captured"][0]
            spot = graveyard_spot(c, taken[c])
            taken[c] += 1
            key_loc(objs[p["captured"]], 1, spot)
    for pid, info in start_pos.items():
        v = sq_xy(info["square"])
        key_loc(objs[pid], 1, Vector((v.x, v.y, BOARD_TOP)))
    t = shot.get("lead", 2.0)
    holds, timeline = [(a, 1)], []
    for p in states["plies"][a:b]:
        spec = shot.get("plies", {}).get(str(p["ply"]), {})
        dur, hold = spec.get("move", 1.1), spec.get("hold", 1.0)
        timeline.append((p, t, dur, hold))
        o = objs[p["piece"]]
        A, B = sq_xy(p["from"]), sq_xy(p["to"])
        lift = 0.045 if p["piece"].split("_")[1] == "N" else 0.028
        key_loc(o, fr(t), Vector((A.x, A.y, BOARD_TOP)))
        if p["captured"]:
            co = objs[p["captured"]]
            C = sq_xy(p["capturedOn"])
            c = p["captured"][0]
            spot = graveyard_spot(c, taken[c])
            taken[c] += 1
            key_loc(co, fr(t), Vector((C.x, C.y, BOARD_TOP)))
            key_loc(co, fr(t + 0.22 * dur), Vector((C.x, C.y, BOARD_TOP + 0.07)))
            key_loc(co, fr(t + 0.62 * dur), spot + Vector((0, 0, 0.07)))
            key_loc(co, fr(t + 0.80 * dur), spot)
            t_move = t + 0.30 * dur      # the taker waits until the square is being cleared
        else:
            t_move = t
        d = dur - (t_move - t)
        key_loc(o, fr(t_move), Vector((A.x, A.y, BOARD_TOP)))
        key_loc(o, fr(t_move + 0.25 * d), Vector((A.x, A.y, BOARD_TOP + lift)))
        key_loc(o, fr(t_move + 0.78 * d), Vector((B.x, B.y, BOARD_TOP + lift)))
        key_loc(o, fr(t + dur), Vector((B.x, B.y, BOARD_TOP)))
        if p["rook"]:
            ro = objs[p["rook"]["piece"]]
            RA, RB = sq_xy(p["rook"]["from"]), sq_xy(p["rook"]["to"])
            key_loc(ro, fr(t + 0.45 * dur), Vector((RA.x, RA.y, BOARD_TOP)))
            key_loc(ro, fr(t + 0.62 * dur), Vector((RA.x, RA.y, BOARD_TOP + 0.03)))
            key_loc(ro, fr(t + 0.92 * dur), Vector((RB.x, RB.y, BOARD_TOP + 0.03)))
            key_loc(ro, fr(t + dur + 0.1), Vector((RB.x, RB.y, BOARD_TOP)))
        t += dur
        holds.append((p["ply"], fr(t + min(0.3, hold / 2))))
        t += hold
    end = t + shot.get("tail", 0.0)
    scene.frame_start, scene.frame_end = 1, fr(end)
    for o in objs.values():
        if o.animation_data and o.animation_data.action:
            for fc in action_fcurves(o.animation_data.action):
                for kp in fc.keyframe_points:
                    kp.interpolation = "BEZIER"
                    kp.handle_left_type = kp.handle_right_type = "AUTO_CLAMPED"
    return holds, end, timeline


def action_fcurves(action):
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    out = []  # Blender 5 layered actions
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.extend(bag.fcurves)
    return out


def auto_keys(cfg, timeline, end):
    """Camera keys that frame each move: start wide, then each move from its own side of White's half."""
    el, lens, wide, side = cfg.get("el", 30), cfg.get("lens", 42), cfg.get("wide", 0.80), cfg.get("side", -90)
    keys = [{"t": 0.0, "target": [0.0, -0.02, 0.03], "az": side - 25, "el": el + 8, "dist": wide, "lens": lens - 6}]
    for i, (p, t, dur, hold) in enumerate(timeline):
        A, B = sq_xy(p["from"]), sq_xy(p["to"])
        c = A * 0.4 + B * 0.6
        dist = min(0.80, max(0.52, 0.50 + (B - A).length * 0.75))
        az = side + 24 * max(-1.0, min(1.0, c.x / (2.5 * S))) + (5 if i % 2 else -5)
        tgt = [c.x, c.y, 0.03]
        keys.append({"t": max(keys[-1]["t"] + 0.45, t + 0.3 * dur), "target": tgt, "az": az, "el": el, "dist": dist,
                     "lens": lens})
        keys.append({"t": t + dur + hold * 0.6, "target": tgt, "az": az + 3, "el": el - 1, "dist": dist * 0.93,
                     "lens": lens})
    if keys[-1]["t"] < end:
        keys.append(dict(keys[-1], t=end))
    return keys


def side_keys(cfg, timeline, end):
    """One steady 3/4 view from the kingside (the camera never crosses the line between the players), drifting a
    little toward each move and pushing in slowly over the shot."""
    az, el, dist, lens = cfg.get("az", 30), cfg.get("el", 26), cfg.get("dist", 1.05), cfg.get("lens", 34)
    follow, push, swing = cfg.get("follow", 0.35), cfg.get("push", 0.06), cfg.get("swing", 6)
    follow_z = cfg.get("followZ", True)       # false: keep the target's height (keeps a tall hand in frame)
    center = Vector(cfg.get("target", (0.0, -0.03, 0.09)))
    keys = [{"t": 0.0, "target": list(center), "az": az, "el": el, "dist": dist, "lens": lens}]
    n = max(1, len(timeline))
    for i, (p, t, dur, hold) in enumerate(timeline):
        c = sq_xy(p["from"]).lerp(sq_xy(p["to"]), 0.6)
        tgt = center.lerp(Vector((c.x, c.y, 0.03 if follow_z else center.z)), follow)
        keys.append({"t": max(keys[-1]["t"] + 0.4, t + 0.5 * dur), "target": list(tgt), "az": az + swing * (i + 1) / n,
                     "el": el, "dist": dist * (1 - push * (i + 1) / n), "lens": lens})
    if keys[-1]["t"] < end:
        keys.append(dict(keys[-1], t=end))
    return keys


def camera(shot, timeline=(), end=0.0):
    scene = bpy.context.scene
    fps = scene.render.fps
    tgt = bpy.data.objects.new("cam_target", None)
    scene.collection.objects.link(tgt)
    cd = bpy.data.cameras.new("cam")
    cam = bpy.data.objects.new("cam", cd)
    scene.collection.objects.link(cam)
    scene.camera = cam
    con = cam.constraints.new("TRACK_TO")
    con.target = tgt
    con.track_axis, con.up_axis = "TRACK_NEGATIVE_Z", "UP_Y"
    cd.dof.use_dof = True
    cd.dof.focus_object = tgt
    cd.dof.aperture_fstop = shot.get("fstop", 2.8)
    cd.sensor_width = 36
    cd.clip_start = 0.01
    cam_spec = shot["camera"]
    if isinstance(cam_spec, dict) and "side" in cam_spec:
        cam_spec = side_keys(cam_spec["side"], timeline, end)
    elif cam_spec == "auto" or isinstance(cam_spec, dict):
        cam_spec = auto_keys(cam_spec.get("auto", {}) if isinstance(cam_spec, dict) else {}, timeline, end)
    for k in cam_spec:
        f = round(k["t"] * fps) + 1
        c = target_vec(k["target"])
        az, el = math.radians(k["az"]), math.radians(k["el"])
        off = Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el))) * k["dist"]
        tgt.location = c
        tgt.keyframe_insert("location", frame=f)
        cam.location = c + off
        cam.keyframe_insert("location", frame=f)
        cd.lens = k.get("lens", 40)
        cd.keyframe_insert("lens", frame=f)
    return cam


def slap(shot, objs):
    """Rigid-body sweep that knocks the pieces off the board; pieces stay animated until the hit."""
    cfg = shot["slap"]
    scene = bpy.context.scene
    fps = scene.render.fps
    f_hit = round(cfg["at"] * fps) + 1
    if scene.rigidbody_world is None:
        bpy.ops.rigidbody.world_add()
    rbw = scene.rigidbody_world
    rbw.substeps_per_frame = cfg.get("substeps", 40)
    rbw.solver_iterations = 30
    rbw.point_cache.frame_start = 1
    rbw.point_cache.frame_end = scene.frame_end

    def body(o, kind, shape, mass=1.0, friction=0.5, bounce=0.2):
        bpy.ops.object.select_all(action="DESELECT")
        o.select_set(True)
        bpy.context.view_layer.objects.active = o
        bpy.ops.rigidbody.object_add(type=kind)
        rb = o.rigid_body
        rb.collision_shape = shape
        rb.mass, rb.friction, rb.restitution = mass, friction, bounce
        rb.use_margin, rb.collision_margin = True, 0.0004
        return rb

    size = 2 * HALF + 2 * BORDER
    for name, dims, loc in (("collide_board", (size, size, 0.02), (0, 0, BOARD_TOP - 0.01)),
                            ("collide_table", (1.56, 1.56, 0.04), (0, 0, -0.02))):
        c = box(name, dims, loc)
        c.hide_render = True
        body(c, "PASSIVE", "BOX", friction=0.6, bounce=0.25)
    for o in objs.values():
        if o.parent is not None:
            mw = o.matrix_world.copy()
            o.parent = None
            o.matrix_world = mw
        rb = body(o, "ACTIVE", "CONVEX_HULL", mass=0.035, friction=0.45, bounce=0.3)
        rb.linear_damping, rb.angular_damping = 0.05, 0.15
        rb.kinematic = True
        rb.keyframe_insert("kinematic", frame=f_hit - 1)
        rb.kinematic = False
        rb.keyframe_insert("kinematic", frame=f_hit)
    sw = box("paddle", tuple(cfg.get("size", (0.05, 0.56, 0.07))), tuple(cfg["path"][0][1:]))
    sw.rotation_euler = (0.0, math.radians(cfg.get("tilt", 0.0)), 0.0)  # leading face tipped up = a scoop
    sw.hide_render = True
    body(sw, "PASSIVE", "BOX", friction=0.4, bounce=0.1).kinematic = True
    for tt, x, y, z in cfg["path"]:
        key_loc(sw, f_hit + round(tt * fps), Vector((x, y, z)))
    for fc in action_fcurves(sw.animation_data.action):
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    for f in range(1, scene.frame_end + 1):   # simulate in order so the cache is whole before rendering
        scene.frame_set(f)
    gone = sum(1 for o in objs.values() if xy_sq(o.matrix_world.translation.x, o.matrix_world.translation.y))
    print(f"SLAP at frame {f_hit}: {gone} piece(s) still over the board at the last frame")


def check_positions(states, objs, holds):
    scene = bpy.context.scene
    bad = []
    for ply, frame in holds:
        scene.frame_set(frame)
        want = {pid: v["square"] for pid, v in states["positions"][ply]["pieces"].items()}
        have = {}
        for pid, o in objs.items():
            p = o.matrix_world.translation
            s = xy_sq(p.x, p.y)
            if s and p.z < BOARD_TOP + 0.002:
                have[pid] = s
        if have != want:
            bad.append((ply, sorted(set(have.items()) ^ set(want.items()))))
    return bad


def render_settings(engine, samples, res, out):
    scene = bpy.context.scene
    r = scene.render
    r.resolution_x, r.resolution_y = res
    r.resolution_percentage = 100
    r.use_motion_blur = True
    r.motion_blur_shutter = 0.45
    r.image_settings.file_format = "PNG"
    r.image_settings.compression = 15
    r.use_overwrite = False
    r.use_placeholder = True
    r.filepath = str(out / "frames" / "####")
    vs = scene.view_settings
    vs.view_transform = "AgX"
    for look in ("AgX - Medium High Contrast", "Medium High Contrast"):
        try:
            vs.look = look
            break
        except TypeError:
            pass
    vs.exposure = 0.0
    if engine == "cycles":
        r.engine = "CYCLES"
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        for d in prefs.devices:
            d.use = d.type == "OPTIX"
        scene.cycles.device = "GPU"
        scene.cycles.samples = samples
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPTIX"
    else:
        for name in ("BLENDER_EEVEE", "BLENDER_EEVEE_NEXT"):
            try:
                r.engine = name
                break
            except TypeError:
                pass
        ee = scene.eevee
        ee.taa_render_samples = samples
        for attr, val in (("use_raytracing", True), ("use_shadows", True), ("shadow_ray_count", 2),
                          ("shadow_step_count", 8), ("use_volumetric_shadows", False)):
            if hasattr(ee, attr):
                setattr(ee, attr, val)
        if hasattr(ee, "ray_tracing_options"):
            ee.ray_tracing_options.resolution_scale = "1"


def main():
    argv = sys.argv[sys.argv.index("--") + 1:]
    ap = argparse.ArgumentParser()
    ap.add_argument("--states", required=True)
    ap.add_argument("--shot", required=True)
    ap.add_argument("--asset", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--engine", default="eevee")
    ap.add_argument("--samples", type=int, default=64)
    ap.add_argument("--res", default="1280x720")
    ap.add_argument("--stills", default="")
    ap.add_argument("--no-render", action="store_true")
    a = ap.parse_args(argv)
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    states = json.loads(Path(a.states).read_text())
    shot = json.loads(Path(a.shot).read_text())
    pieces = build_set(a.asset, shot.get("tableRadius", 0.78))
    lights()
    objs = assign(pieces, states, shot["fromPly"])
    rigs, events = None, []
    if "hands" in shot:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        sys.dont_write_bytecode = True   # no __pycache__ in the repo
        import hands
        rigs = hands.build(shot["hands"])
        holds, end, timeline, events = animate_hands(states, shot, objs, rigs, hands)
    else:
        holds, end, timeline = animate(states, shot, objs)
    camera(shot, timeline, end)
    grabs = {e["ply"]: e["grabs"] for e in events}
    timing = {"fps": shot.get("fps", 30), "seconds": round(end, 3), "plies": [
        dict({"ply": p["ply"], "san": p["san"], "start": round(t, 3), "land": round(t + dur, 3),
              "holdEnd": round(t + dur + hold, 3), "capture": bool(p["captured"]), "castle": bool(p["rook"])},
             **({"grabs": grabs[p["ply"]]} if p["ply"] in grabs else {}))
        for p, t, dur, hold in timeline]}
    (out / "timing.json").write_bytes((json.dumps(timing, indent=1) + "\n").encode("utf-8"))
    bad = check_positions(states, objs, holds)
    print(f"BOARD CHECK: {len(holds)} held positions, {'all match the PGN' if not bad else 'MISMATCH ' + str(bad)}")
    if bad:
        raise SystemExit(1)
    if shot.get("slap"):
        slap(shot, objs)
        timing["slapAt"] = shot["slap"]["at"]
        (out / "timing.json").write_bytes((json.dumps(timing, indent=1) + "\n").encode("utf-8"))
    w, h = (int(x) for x in a.res.split("x"))
    render_settings(a.engine, a.samples, (w, h), out)
    bpy.ops.wm.save_as_mainfile(filepath=str(out / "scene.blend"))
    print(f"SCENE frames 1-{bpy.context.scene.frame_end} ({end:.1f}s) saved {out / 'scene.blend'}")
    if a.no_render:
        return
    scene = bpy.context.scene
    if a.stills:
        import time
        for t in (float(x) for x in a.stills.replace(":", ",").split(",")):
            f = round(t * scene.render.fps) + 1
            scene.frame_set(f)
            scene.render.filepath = str(out / f"still_{a.engine}_{t:05.2f}.png")
            t0 = time.time()
            bpy.ops.render.render(write_still=True)
            print(f"STILL {t:.2f}s frame {f} {a.engine} {time.time() - t0:.1f}s")
        return
    bpy.ops.render.render(animation=True)
    print("RENDER DONE")


if __name__ == "__main__":
    main()
