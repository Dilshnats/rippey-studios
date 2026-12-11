"""Camera from the board's two line families (vanishing points), then line positions on the board plane.

    python board_vp.py LINES.json FRAME.png OUT_PREFIX [CX CY]

LINES.json comes from board_lines.py. Family A = segments with angle < 90 (down-right in the image),
family B = angle > 90. Prints f (px), the board directions, and the plane positions of every segment's line
(grouped), so the square spacing and labels can be read off.
"""
import json
import sys

import cv2
import numpy as np

d = json.load(open(sys.argv[1]))
img = cv2.imread(sys.argv[2])
out = sys.argv[3]
cx, cy = (float(sys.argv[4]), float(sys.argv[5])) if len(sys.argv) > 5 else (img.shape[1] / 2, img.shape[0] / 2)
segs = np.array(d["segs"])
ang = np.array(d["ang"])


def line_of(s):
    p, q = np.array([s[0], s[1], 1.0]), np.array([s[2], s[3], 1.0])
    l = np.cross(p, q)
    return l / np.hypot(l[0], l[1])


def vp(fam):
    L = np.array([line_of(s) for s in fam])
    w = np.hypot(fam[:, 2] - fam[:, 0], fam[:, 3] - fam[:, 1])
    # minimise sum w*(l . [x y 1])^2 over the point: SVD of weighted lines
    _, _, vt = np.linalg.svd(L * w[:, None])
    v = vt[-1]
    return v, L


famA, famB = segs[ang < 90], segs[ang >= 90]
vA, LA = vp(famA)
vB, LB = vp(famB)
print("VP A:", (vA[:2] / vA[2]).round(1) if abs(vA[2]) > 1e-12 else vA, " VP B:", (vB[:2] / vB[2]).round(1))
# focal length from orthogonal vanishing points: (vA - c).(vB - c) = -f^2
pa, pb = vA[:2] / vA[2], vB[:2] / vB[2]
f2 = -np.dot(pa - [cx, cy], pb - [cx, cy])
f = float(np.sqrt(f2)) if f2 > 0 else float("nan")
print("f px:", round(f, 1), "-> Blender lens (36mm sensor, 1280 wide):", round(f * 36 / img.shape[1], 2))
K = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])
Ki = np.linalg.inv(K)
dA = Ki @ vA
dB = Ki @ vB
dA /= np.linalg.norm(dA)
dB /= np.linalg.norm(dB)
print("angle between directions (deg):", round(float(np.degrees(np.arccos(abs(dA @ dB)))), 2))
n = np.cross(dA, dB)
n /= np.linalg.norm(n)
if n[1] > 0:  # plane normal should point up (toward -y in camera coords: image y is down)
    n = -n


def plane(x, y):
    r = Ki @ np.array([x, y, 1.0])
    X = r / -(n @ r)  # plane n.X = -1  (camera 1 unit above the plane)
    return np.array([X @ dA, X @ dB])


def positions(fam, along):
    # coordinate across the family: lines of family A run along dA, so they are separated in dB
    res = []
    for s in fam:
        a, b = plane(s[0], s[1]), plane(s[2], s[3])
        res.append(((a + b) / 2)[1 - along])
    return np.array(res)


pA = positions(famA, 0)
pB = positions(famB, 1)
for name, p, fam in (("A (runs along dA)", pA, famA), ("B (runs along dB)", pB, famB)):
    order = np.argsort(p)
    print(name)
    for i in order:
        s = fam[i]
        print(f"   pos {p[i]:+.4f}   seg ({s[0]:.0f},{s[1]:.0f})-({s[2]:.0f},{s[3]:.0f})")
json.dump({"f": f, "cx": cx, "cy": cy, "dA": dA.tolist(), "dB": dB.tolist(), "n": n.tolist(),
           "vpA": pa.tolist(), "vpB": pb.tolist()}, open(out + ".json", "w"), indent=1)
