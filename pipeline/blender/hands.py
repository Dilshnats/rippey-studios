"""Character hands for chess_scene.py: every piece is moved by a hand, never by itself.

White = Oobie: his head is a hand (peach, four fat fingers that hang down, no thumb, two white googly eyes with black
pupils on top, no mouth) on a thick forearm body that arches back off the table.
Black = the Brain: a small pink hand on a long thin arm.

Both are smooth capsules on joint empties (no armature) plus a bevelled Bezier tube from the wrist back to a point
off camera. plan() turns each ply into hand actions -- reach, grip, lift, carry, set down, let go, go back -- and
bake() keys every frame, so a piece only moves while fingers hold it. A capture first takes the captured piece off
to the capturer's side of the table; castling moves the king, then the rook.

Shot JSON: "hands": {"pace": 1.0, "hold": 0.35} (pace > 1 = quicker hands; hold = seconds a move rests before the
other hand starts), per-ply {"hold": s, "pace": p, "rest": [x, y, z], "restYaw": deg} in "plies" (rest/restYaw: where
the moving hand waits after that ply and from then on, e.g. lower once the camera has pushed in). Placement:
"restW"/"restB" (where each hand waits),
"backW"/"backB" (where each arm goes off camera), "yawW"/"yawB" (which way each hand faces, degrees). Oobie's shape:
"oobieScale" (whole character size), "oobieWristDir" (direction the body leaves the head-hand), "oobieLift" and
"oobieArch" (how high the body arches), "oobieRest" (finger bends while waiting, e.g. [-110, -15, -10]),
"oobieSplay" (sideways spread of the four fingers while waiting, e.g. [14, 5, -5, -14] fans them out),
"oobieGripBase" (pinching fingers' base bend: -160 reaches straight down, -135 reaches forward so the head stays lower),
"oobieHandLength"/"oobieHandWidth" (stretch the head-hand along/across; 1 = as built) and "oobieHandPitch" (degrees the
head-hand tips down toward the knuckles, as in the original film's Oobie), "oobieFingerLength" (1 = as built; the
original film's fingers are short and fat, about 0.55), "oobieBodyWidth" (forearm-body thickness, 1 = as built),
"oobieApproach" (metres above a piece his fingers come in before they close on it; lower keeps his head lower,
default 0.10), "oobieWatch" (degrees he turns his head toward the Brain's hand while waiting, default 16; 0 holds him
still).
With a "slap" in the shot, Oobie winds up and sweeps his head-hand and forearm across the board along the slap path
(his forearm lies low across the board, its front edge on the unseen physics paddle that knocks the pieces), and the
Brain's hand flinches back. "handOffset": [x, y, z] in the slap moves the head-hand relative to the paddle.
"""
import math

import bpy
from mathutils import Euler, Matrix, Vector

S = 0.0579
BOARD_TOP = 0.0174


# ---------- materials and primitives ----------
def _input(node, *names):
    for n in names:
        s = node.inputs.get(n)
        if s is not None:
            return s
    return None


def _bsdf(m):
    m.use_nodes = True
    return next(n for n in m.node_tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled")


def skin_material(name, color, sss_radius=(1.0, 0.45, 0.28), rough=0.48, sss=0.25, sss_scale=0.01, coat=0.05):
    m = bpy.data.materials.new(name)
    b = _bsdf(m)
    for names, value in ((("Base Color",), (*color, 1)), (("Roughness",), rough),
                         (("Subsurface Weight", "Subsurface"), sss), (("Subsurface Radius",), sss_radius),
                         (("Subsurface Scale",), sss_scale), (("Coat Weight",), coat), (("Coat Roughness",), 0.35)):
        s = _input(b, *names)
        if s is not None:
            s.default_value = value
    return m


def glossy_material(name, color, rough, coat=0.6):
    m = bpy.data.materials.new(name)
    b = _bsdf(m)
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    s = _input(b, "Coat Weight")
    if s is not None:
        s.default_value = coat
    return m


def _link(o, parent=None):
    bpy.context.scene.collection.objects.link(o)
    if parent is not None:
        o.parent = parent
    return o


def empty(name, parent=None, loc=(0, 0, 0)):
    o = _link(bpy.data.objects.new(name, None), parent)
    o.empty_display_size = 0.01
    o.location = loc
    o.rotation_mode = "XYZ"
    return o


def _sphere_mesh(name, segments=32, rings=16):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=rings, radius=1.0)
    tmp = bpy.context.active_object
    me = tmp.data
    me.name = name
    bpy.data.objects.remove(tmp, do_unlink=True)
    return me


def capsule(name, r, length, mat, parent=None):
    """Smooth capsule along +Z from the base sphere centre (origin) to the tip sphere centre (0, 0, length)."""
    me = _sphere_mesh(name + "_mesh")
    for v in me.vertices:
        v.co = v.co * r
        if v.co.z > 1e-7:
            v.co.z += length
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    return _link(bpy.data.objects.new(name, me), parent)


def ellipsoid(name, half, mat, parent=None, loc=(0, 0, 0), segments=40, rings=20):
    me = _sphere_mesh(name + "_mesh", segments, rings)
    for v in me.vertices:
        v.co = Vector((v.co.x * half[0], v.co.y * half[1], v.co.z * half[2]))
    for p in me.polygons:
        p.use_smooth = True
    me.materials.append(mat)
    o = _link(bpy.data.objects.new(name, me), parent)
    o.location = loc
    return o


def tube(name, radius, mat, taper=None):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.resolution_u = 20
    cu.bevel_depth = radius
    cu.bevel_resolution = 8
    cu.use_fill_caps = True
    sp = cu.splines.new("BEZIER")
    sp.bezier_points.add(2)
    for bp, rad in zip(sp.bezier_points, taper or (1, 1, 1)):
        bp.handle_left_type = bp.handle_right_type = "FREE"
        bp.radius = rad
    o = _link(bpy.data.objects.new(name, cu))
    o.data.materials.append(mat)
    return o


# ---------- rigs ----------
class Rig:
    """A hand. Root space: x across the knuckles, +y toward the fingertips, +z = back of the hand (up)."""

    def __init__(self, name):
        self.name = name
        self.root = empty(f"{name}_root")
        self.fingers = []                  # [(knuckle, lengths, tip radius, joints)]
        self.poses = {}
        self.arch = 0.10                   # how high the arm arches, per metre of arm length

    def finger(self, i, knuckle, r, lengths, mat, taper=0.07):
        joints, parent, loc = [], self.root, knuckle
        for k, L in enumerate(lengths):
            j = empty(f"{self.name}_f{i}_j{k}", parent, loc)
            capsule(f"{self.name}_f{i}_s{k}", r * (1 - taper * k), L, mat, parent=j)
            joints.append(j)
            parent, loc = j, (0, 0, L)
        self.fingers.append((Vector(knuckle), list(lengths), r * (1 - taper * (len(lengths) - 1)), joints))

    def set_pose(self, pose):
        for (_, _, _, joints), angles in zip(self.fingers, pose):
            for j, e in zip(joints, angles):
                j.rotation_euler = Euler(tuple(math.radians(a) for a in e), "XYZ")

    def tips(self, pose):
        """Fingertip sphere centres in root space (forward kinematics of the joint chain)."""
        out = []
        for (knuckle, lengths, _, _), angles in zip(self.fingers, pose):
            m = Matrix.Translation(knuckle)
            for L, e in zip(lengths, angles):
                m = m @ Euler(tuple(math.radians(a) for a in e), "XYZ").to_matrix().to_4x4()
                m = m @ Matrix.Translation((0, 0, L))
            out.append(m.translation.copy())
        return out


def blend_pose(p, q, s):
    return [[tuple(a + (b - a) * s for a, b in zip(ea, eb)) for ea, eb in zip(fa, fb)] for fa, fb in zip(p, q)]


OOBIE_FINGER_R = 0.0165
OOBIE_X = (-0.0555, -0.0185, 0.0185, 0.0555)


def build_oobie(skin, eye_white, eye_black, back, k=1.0, length=1.0, width=1.0, pitch=0.0, fingers=1.0, body=1.0):
    """k scales the whole character (head-hand, fingers, eyes, body); grips and moves adapt to it. length and width
    stretch the head-hand (the back of the hand) along and across, and pitch tips it down toward the knuckles
    (degrees); the eyes keep their size and spacing. fingers scales the fingers' length (not their thickness), body
    the forearm-body's thickness."""
    r = Rig("oobie")
    tilt = Matrix.Rotation(math.radians(-pitch), 3, "X")          # pitch > 0: knuckles down, wrist up

    def at(x, y, z):
        return tuple(tilt @ Vector((x * k, y * k * length, z * k)))

    head = ellipsoid("oobie_head", (0.082 * k * width, 0.070 * k * length, 0.044 * k), skin, parent=r.root)
    head.rotation_euler = (math.radians(-pitch), 0, 0)
    for i, x in enumerate(OOBIE_X):
        r.finger(i, at(x * width, 0.044, -0.012), OOBIE_FINGER_R * k,
                 tuple(L * k * fingers for L in (0.046, 0.036, 0.030)), skin)
    for sx in (-1, 1):
        eye = ellipsoid(f"oobie_eye_{sx}", (0.026 * k, 0.025 * k, 0.026 * k), eye_white, parent=r.root,
                        loc=at(sx * 0.029, -0.016, 0.050))
        ellipsoid(f"oobie_pupil_{sx}", (0.0105 * k, 0.0055 * k, 0.0105 * k), eye_black, parent=eye,
                  loc=(-sx * 0.003 * k, 0.0215 * k, 0.003 * k))
    r.arm = tube("oobie_body", 0.054 * k * body, skin, taper=(0.92, 1.0, 1.05))
    r.wrist, r.wrist_dir, r.back, r.lift = Vector(at(0, -0.035, 0.004)), Vector((0, -1, 0.75)), back, 0.13 * k
    r.poses["rest"] = [[(-128, 0, 0), (-22, 0, 0), (-18, 0, 0)]] * 4
    r.poses["flat"] = [[(-96, 0, 0), (-12, 0, 0), (-8, 0, 0)]] * 4          # fingers straight out, for the slap
    tuck = [(-78, 0, 0), (-72, 0, 0)]
    r.tuck = [[(-112, -10, 0)] + tuck, None, None, [(-112, 10, 0)] + tuck]
    r.grip_base = -160.0          # middle fingers' base bend when pinching: -160 = straight down under the head
    return r


def build_brain(skin, back):
    r = Rig("brain")
    ellipsoid("brain_palm", (0.0190, 0.0170, 0.0095), skin, parent=r.root)
    for i, x in enumerate((-0.0118, -0.0039, 0.0039, 0.0118)):
        r.finger(i, (x, 0.0130, -0.002), 0.0047, (0.0115, 0.0095), skin, taper=0.06)
    r.finger(4, (-0.0165, 0.001, -0.004), 0.0052, (0.0095, 0.0085), skin, taper=0.06)
    r.arm = tube("brain_arm", 0.0075, skin, taper=(1.0, 0.9, 1.15))
    r.wrist, r.wrist_dir, r.back, r.lift = Vector((0, -0.013, 0.002)), Vector((0, -1, 0.45)), back, 0.08
    r.poses["rest"] = [[(-112, 0, 0), (-38, 0, 0)]] * 4 + [[(-95, 0, -40), (-20, 0, 0)]]
    r.poses["open"] = [[(-118, 0, 0), (-22, 0, 0)]] * 4 + [[(-105, 0, -45), (-12, 0, 0)]]
    r.poses["closed"] = [[(-152, 0, 0), (-60, 0, 0)]] * 4 + [[(-140, 0, -58), (-38, 0, 0)]]
    return r


# ---------- grips ----------
def piece_dims(o):
    """(height, head radius) of a piece object standing upright."""
    mw = o.matrix_world
    vs = [mw @ v.co for v in o.data.vertices]
    z0 = min(v.z for v in vs)
    h = max(v.z for v in vs) - z0
    cx = sum(v.x for v in vs) / len(vs)
    cy = sum(v.y for v in vs) / len(vs)
    rh = max(math.hypot(v.x - cx, v.y - cy) for v in vs if v.z - z0 > 0.72 * h)
    return h, rh


def oobie_grip(r, rh, extra=0.0):
    """Two middle fingers hang down and close on the piece's head from both sides (spread with a sideways tilt)."""
    want = 2 * (rh + r.fingers[1][2] * 0.92 + extra)
    lo, hi = -15.0, 30.0
    for _ in range(40):
        mid = (lo + hi) / 2
        g = r.grip_base
        pose = [r.tuck[0], [(g, mid, 0), (-10, 0, 0), (-6, 0, 0)], [(g, -mid, 0), (-10, 0, 0), (-6, 0, 0)],
                r.tuck[3]]
        t = r.tips(pose)
        if (t[1] - t[2]).length < want:
            lo = mid
        else:
            hi = mid
    t = r.tips(pose)
    return pose, (t[1] + t[2]) / 2


def brain_grip(r, rh):
    """Fingers curl over the head from the far side, the thumb on the near side: head centre just behind the tips."""
    t = r.tips(r.poses["closed"])
    c = sum(t[:4], Vector()) / 4
    return c - Vector((0, rh + 0.0042, 0))


# ---------- timing ----------
def ease(s):
    s = max(0.0, min(1.0, s))
    return 0.5 - 0.5 * math.cos(math.pi * s)


def smooth(s):
    s = max(0.0, min(1.0, s))
    return s * s * (3 - 2 * s)


class Track:
    """Timed hand root position, yaw (degrees) and finger pose; evaluated per frame."""

    def __init__(self, rig, loc, yaw):
        self.rig = rig
        self.segs = []                # (t0, t1, loc0, loc1, yaw0, yaw1, pose0, pose1, bump, idle, linear)
        self.t, self.loc, self.yaw, self.pose = 0.0, Vector(loc), yaw, rig.poses["rest"]

    def go(self, dur, loc, yaw=None, pose=None, bump=0.0, idle=False, linear=False):
        yaw = self.yaw if yaw is None else yaw
        pose = pose or self.pose
        self.segs.append((self.t, self.t + dur, self.loc.copy(), Vector(loc), self.yaw, yaw, self.pose, pose, bump,
                          idle, linear))
        self.t, self.loc, self.yaw, self.pose = self.t + dur, Vector(loc), yaw, pose

    def wait_until(self, t):
        if t > self.t + 1e-6:
            self.go(t - self.t, self.loc, idle=True)

    def at(self, t):
        """(root location, yaw, pose, idle weight): the weight is 1 while the hand waits, easing to 0 at the ends."""
        for (t0, t1, l0, l1, y0, y1, p0, p1, bump, idle, linear) in self.segs:
            if t0 <= t <= t1:
                s = (t - t0) / (t1 - t0) if t1 > t0 else 1.0
                e = s if linear else ease(s)
                loc = l0.lerp(l1, e) + Vector((0, 0, bump * math.sin(math.pi * e)))
                w = smooth(min(t - t0, t1 - t) / 0.35) if idle else 0.0
                return loc, y0 + (y1 - y0) * e, blend_pose(p0, p1, smooth(s * 1.5)), w
        return self.loc, self.yaw, self.pose, 0.0


def yaw_mat(deg):
    return Euler((0, 0, math.radians(deg)), "XYZ").to_matrix()


def facing(base_yaw, frm, to, limit=28.0):
    """Yaw that turns the hand from its base direction toward a point, within +-limit degrees."""
    d = to - frm
    want = math.degrees(math.atan2(-d.x, d.y))
    off = (want - base_yaw + 180) % 360 - 180
    return base_yaw + max(-limit, min(limit, off))


def plan(states, shot, objs, rigs, start_pos, grave_spot):
    """Hand tracks for plies fromPly..toPly. Returns (tracks, carries, timeline, holds, events, end)."""
    fps = shot.get("fps", 30)
    cfg = shot.get("hands", {})
    a, b = shot["fromPly"], shot["toPly"]
    base_yaw = {"w": cfg.get("yawW", 0.0), "b": cfg.get("yawB", 180.0)}
    rest = {"w": Vector(cfg.get("restW", (0.03, -0.33, 0.20))), "b": Vector(cfg.get("restB", (-0.02, 0.35, 0.13)))}
    rest_yaw = dict(base_yaw)
    high = {"w": cfg.get("oobieApproach", 0.10), "b": 0.05}       # how far above a piece each hand comes in
    dims = {}
    for pid, o in objs.items():
        dims.setdefault(pid.split("_")[1], piece_dims(o))
    grips = {}
    for kind, (h, rh) in dims.items():
        closed, gl = oobie_grip(rigs["w"], rh)
        opened, _ = oobie_grip(rigs["w"], rh, extra=0.011)
        grips[("w", kind)] = (opened, closed, gl, h - rh * 1.05)
        grips[("b", kind)] = (rigs["b"].poses["open"], rigs["b"].poses["closed"], brain_grip(rigs["b"], rh),
                              h - rh * 0.6)
    tracks = {c: Track(rigs[c], rest[c], base_yaw[c]) for c in "wb"}
    pos = dict(start_pos)
    carries, timeline, holds, events = [], [], [(a, 1)], []
    t = shot.get("lead", 0.8)
    for p in states["plies"][a:b]:
        c = "w" if p["color"] in ("w", "white") else "b"
        tr, rig = tracks[c], rigs[c]
        spec = shot.get("plies", {}).get(str(p["ply"]), {})
        k = 1.0 / spec.get("pace", cfg.get("pace", 1.0))
        hold = spec.get("hold", cfg.get("hold", 0.35))
        grabs = []
        if p["captured"]:
            grabs.append((p["captured"], pos[p["captured"]], grave_spot(p["captured"]), "taken"))
        grabs.append((p["piece"], pos[p["piece"]], sq3(p["to"]), "move"))
        if p["rook"]:
            grabs.append((p["rook"]["piece"], pos[p["rook"]["piece"]], sq3(p["rook"]["to"]), "rook"))
        tr.wait_until(t)
        start, ev = t, []
        for pid, src, dst, role in grabs:
            opened, closed, gl, hg = grips[(c, pid.split("_")[1])]
            sh = rig.back

            def root_for(base, yaw, up=0.0):
                return Vector((base.x, base.y, base.z + hg + up)) - yaw_mat(yaw) @ gl

            y_src, y_dst = facing(base_yaw[c], sh, src), facing(base_yaw[c], sh, dst)
            above = root_for(src, y_src, high[c])
            tr.go(k * (0.18 + 0.50 * (above - tr.loc).length), above, y_src, opened)
            tr.go(k * 0.12, root_for(src, y_src), y_src, opened)
            tr.go(k * 0.07, root_for(src, y_src), y_src, closed)
            t_lift = tr.t
            dist = (dst - src).length
            lift = (0.045 if pid.split("_")[1] == "N" else 0.034) + 0.006 * min(dist / S, 5)
            tr.go(k * (0.24 + 0.50 * dist), root_for(dst, y_dst), y_dst, closed, bump=lift)
            carries.append({"pid": pid, "color": c, "t0": t_lift, "t1": tr.t, "dst": dst, "gl": gl, "hg": hg})
            ev.append({"role": role, "lift": round(t_lift, 3), "set": round(tr.t, 3)})
            tr.go(k * 0.07, root_for(dst, y_dst), y_dst, opened)
            tr.go(k * 0.11, root_for(dst, y_dst, high[c] * 0.6), y_dst, opened)
            pos[pid] = dst
        land = next(e["set"] for e in ev if e["role"] == "move")
        if "rest" in spec:                      # this hand waits somewhere new from now on
            rest[c] = Vector(spec["rest"])
        rest_yaw[c] = spec.get("restYaw", rest_yaw[c])
        tr.go(k * (0.28 + 0.40 * (rest[c] - tr.loc).length), rest[c], rest_yaw[c], rig.poses["rest"])
        events.append({"ply": p["ply"], "grabs": ev})
        timeline.append((p, start, land - start, hold))
        settled = max(e["set"] for e in ev)
        holds.append((p["ply"], round(settled * fps) + 2))   # the first frame after the last set-down
        t = settled + hold
    if shot.get("slap"):
        plan_slap(shot["slap"], tracks, rigs, rest, fps)
    end = max([t] + [tr.t for tr in tracks.values()]) + shot.get("tail", 0.4)
    for tr in tracks.values():
        tr.wait_until(end)
    return tracks, carries, timeline, holds, events, end


SLAP_OFFSET = (-0.039, 0.19, 0.041)   # head-hand root from the paddle centre: forearm front edge on the paddle face


def plan_slap(cfg, tracks, rigs, rest, fps):
    """Oobie: wind up, then follow the paddle path with the fingers straight out; the Brain's hand flinches back.
    Path times are put on the same frames chess_scene.slap() keys the paddle on, so arm and paddle never drift apart."""
    at, path = cfg["at"], cfg["path"]
    tq = lambda tk: (round(at * fps) + round(tk * fps)) / fps
    off = Vector(cfg.get("handOffset", SLAP_OFFSET))
    tr, rig = tracks["w"], rigs["w"]
    t_first = tq(path[0][0])
    t_wind = t_first - cfg.get("windup", 0.45)
    tr.wait_until(t_wind)
    tr.go(t_first - tr.t, Vector(path[0][1:]) + off, 0.0, rig.poses["flat"])
    for tk, x, y, z in path[1:]:
        tr.go(tq(tk) - tr.t, Vector((x, y, z)) + off, 0.0, rig.poses["flat"], linear=True)
    tr.go(cfg.get("recover", 0.9), rest["w"] + Vector((0.04, 0.0, 0.0)), 0.0, rig.poses["rest"])
    rig.slap_window = (t_wind, t_first - 0.05, tq(path[-1][0]), tq(path[-1][0]) + 0.6)
    trb, brain = tracks["b"], rigs["b"]
    trb.wait_until(at - 0.04)
    trb.go(0.16, rest["b"] + Vector((0.0, 0.10, 0.06)), 180.0, brain.poses["open"])
    trb.go(0.9, rest["b"] + Vector((0.0, 0.06, 0.035)), 180.0, brain.poses["rest"])


def slap_weight(rig, t):
    w = getattr(rig, "slap_window", None)
    if w is None or t <= w[0] or t >= w[3]:
        return 0.0
    if t < w[1]:
        return smooth((t - w[0]) / (w[1] - w[0]))
    if t > w[2]:
        return smooth((w[3] - t) / (w[3] - w[2]))
    return 1.0


def slap_points(rig, loc, yaw):
    """Forearm lying low across the board from the head-hand back past White's edge, then up off camera."""
    w = loc + yaw_mat(yaw) @ rig.wrist
    e = Vector((loc.x - 0.005, -0.42, loc.z + 0.004))
    b = Vector((0.55 * loc.x + 0.06, -0.95, 0.40))
    return [(w, w + Vector((0, 0.01, 0)), w + Vector((0, -0.14, 0))),
            (e, e + Vector((0, 0.14, 0)), e + Vector((0, -0.12, 0.05))),
            (b, b + Vector((0, 0.18, -0.12)), b + Vector((0, -0.01, 0)))]


def sq3(name):
    f, r = ord(name[0]) - 97, int(name[1]) - 1
    return Vector(((f - 3.5) * S, (r - 3.5) * S, BOARD_TOP))


# ---------- baking ----------
def arm_points(rig, loc, yaw):
    """Bezier (point, left handle, right handle) x3 from the wrist, arching up, back to the body point off camera."""
    R = yaw_mat(yaw)
    w = loc + R @ rig.wrist
    d = (R @ rig.wrist_dir).normalized()
    s = rig.back
    span = (s - w).length
    mid = w.lerp(s, 0.5) + Vector((0, 0, rig.lift + rig.arch * span))
    tm = (s - w).normalized() * span * 0.24
    return [(w, w - d * 0.01, w + d * span * 0.30), (mid, mid - tm, mid + tm),
            (s, s - (s - mid).normalized() * span * 0.22, s + (s - mid).normalized() * 0.01)]


def fcurves(action):
    if hasattr(action, "fcurves"):
        return list(action.fcurves)
    out = []
    for layer in action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                out.extend(bag.fcurves)
    return out


def linear_keys(idblock):
    ad = getattr(idblock, "animation_data", None)
    if ad and ad.action:
        for fc in fcurves(ad.action):
            for kp in fc.keyframe_points:
                kp.interpolation = "LINEAR"


def bake(tracks, carries, objs, start_pos, grave_init, fps, end):
    """Key every frame: hand roots, finger joints, arm tubes and every piece a hand carries."""
    n = round(end * fps) + 1
    by_piece = {}
    for cr in carries:
        by_piece.setdefault(cr["pid"], []).append(cr)
    for pid, o in objs.items():
        o.location = start_pos.get(pid, grave_init.get(pid))
        o.keyframe_insert("location", frame=1)
    for f in range(1, n + 1):
        t = (f - 1) / fps
        state, now = {}, {c: tr.at(t) for c, tr in tracks.items()}
        for c, tr in tracks.items():
            rig = tr.rig
            loc, yaw, pose, idle = now[c]
            if idle > 0:            # waiting: a slow breath, and Oobie turns his head to watch the Brain's hand
                loc = loc + Vector((0, 0, idle * 0.004 * math.sin(2 * math.pi * t / 2.6 + (0 if c == "w" else 1.7))))
                if c == "w":
                    yaw += idle * facing(0.0, loc, now["b"][0], getattr(rig, "watch", 16.0))
            state[c] = (loc, yaw)
            rig.root.location = loc
            rig.root.rotation_euler = (0, 0, math.radians(yaw))
            rig.root.keyframe_insert("location", frame=f)
            rig.root.keyframe_insert("rotation_euler", frame=f)
            rig.set_pose(pose)
            for _, _, _, joints in rig.fingers:
                for j in joints:
                    j.keyframe_insert("rotation_euler", frame=f)
            pts = arm_points(rig, loc, yaw)
            ws = slap_weight(rig, t)
            if ws > 0:
                pts = [tuple(a.lerp(b, ws) for a, b in zip(pa, pb)) for pa, pb in zip(pts, slap_points(rig, loc, yaw))]
            for bp, (co, hl, hr) in zip(rig.arm.data.splines[0].bezier_points, pts):
                bp.co, bp.handle_left, bp.handle_right = co, hl, hr
                for path in ("co", "handle_left", "handle_right"):
                    bp.keyframe_insert(path, frame=f)
        for pid, crs in by_piece.items():
            o = objs[pid]
            p = start_pos.get(pid, grave_init.get(pid))
            for cr in crs:
                if t >= cr["t0"]:
                    if t <= cr["t1"]:
                        loc, yaw = state[cr["color"]]
                        p = loc + yaw_mat(yaw) @ cr["gl"] - Vector((0, 0, cr["hg"]))
                    else:
                        p = cr["dst"]
            o.location = p
            o.keyframe_insert("location", frame=f)
    for o in objs.values():
        linear_keys(o)
    for tr in tracks.values():
        linear_keys(tr.rig.root)
        linear_keys(tr.rig.arm.data)
        for _, _, _, joints in tr.rig.fingers:
            for j in joints:
                linear_keys(j)
    bpy.context.scene.frame_start, bpy.context.scene.frame_end = 1, n


def build(cfg=None):
    cfg = cfg or {}
    oobie_skin = skin_material("oobie_skin", tuple(cfg.get("oobieColor", (0.86, 0.47, 0.32))))
    brain_skin = skin_material("brain_skin", tuple(cfg.get("brainColor", (0.80, 0.36, 0.38))),
                               sss_radius=(1.0, 0.35, 0.3))
    eye_white = glossy_material("eye_white", (0.90, 0.90, 0.88), 0.18, coat=0.7)
    eye_black = glossy_material("eye_black", (0.004, 0.004, 0.004), 0.1, coat=0.8)
    w = build_oobie(oobie_skin, eye_white, eye_black, Vector(cfg.get("backW", (0.12, -0.92, 0.50))),
                    cfg.get("oobieScale", 1.0), cfg.get("oobieHandLength", 1.0), cfg.get("oobieHandWidth", 1.0),
                    cfg.get("oobieHandPitch", 0.0), cfg.get("oobieFingerLength", 1.0), cfg.get("oobieBodyWidth", 1.0))
    if "oobieWristDir" in cfg:          # which way the body leaves the head-hand (default back and up)
        w.wrist_dir = Vector(cfg["oobieWristDir"])
    w.lift = cfg.get("oobieLift", w.lift)
    w.arch = cfg.get("oobieArch", w.arch)
    w.grip_base = cfg.get("oobieGripBase", w.grip_base)
    w.watch = cfg.get("oobieWatch", 16.0)       # degrees Oobie turns his head toward the Brain's hand while he waits
    if "oobieRest" in cfg or "oobieSplay" in cfg:   # finger bends while waiting (degrees per joint, base first)
        bend = cfg.get("oobieRest", [a for a, _, _ in w.poses["rest"][0]])
        splay = cfg.get("oobieSplay", [0, 0, 0, 0])     # sideways spread per finger, + = toward finger 0's side
        w.poses["rest"] = [[(bend[0], sp, 0)] + [(a, 0, 0) for a in bend[1:]] for sp in splay]
    b = build_brain(brain_skin, Vector(cfg.get("backB", (-0.10, 0.92, 0.42))))
    return {"w": w, "b": b}
