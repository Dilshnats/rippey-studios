"""Solve a camera (focal length + pose, principal point at the image centre) that matches footage of the board.

    python board_camera.py LINES.json VP.json FRAME.png OUT_PREFIX REF_A STEP_A REF_B STEP_B [--maxfile=N] [--maxrank=N]

LINES.json from board_lines.py, VP.json from board_vp.py. Read REF/STEP off board_vp.py's printed plane positions:
REF_A = position of the h-file edge line and STEP_A = one square, for family A (file lines); REF_B = position of the
rank-1 edge line and STEP_B = one square, for family B (rank lines). Each segment gets the nearest grid label and
the fit minimises the distance of points sampled along every segment to its projected grid line
(Levenberg-Marquardt), so a short segment is never extrapolated across the board.

Writes OUT_PREFIX.jpg (the solved grid drawn over the frame: check it lines up with the squares) and
OUT_PREFIX.json with a chess_scene.py camera key. Its target is where the view axis meets the board; slide it
along the axis to the subject to put the focus there.
"""
import json
import math
import sys

import cv2
import numpy as np

S, BOARD_TOP = 0.0579, 0.0174
lines_path, vp_path, frame, out = sys.argv[1:5]
refA, stepA, refB, stepB = map(float, sys.argv[5:9])
opt = {a.split("=")[0]: a.split("=")[1] for a in sys.argv[9:] if "=" in a}
maxi, maxj = int(opt.get("--maxfile", 8)), int(opt.get("--maxrank", 8))
d, v = json.load(open(lines_path)), json.load(open(vp_path))
img = cv2.imread(frame)
H_, W_ = img.shape[:2]
cx, cy = W_ / 2, H_ / 2
segs, ang = np.array(d["segs"]), np.array(d["ang"])
K0 = np.array([[v["f"], 0, v["cx"]], [0, v["f"], v["cy"]], [0, 0, 1.0]])
Ki = np.linalg.inv(K0)
dA, dB, n = np.array(v["dA"]), np.array(v["dB"]), np.array(v["n"])


def plane(x, y):
    r = Ki @ np.array([x, y, 1.0])
    X = r / -(n @ r)
    return np.array([X @ dA, X @ dB])


samples = []  # (fam, label, x, y)
used = {"A": set(), "B": set()}
for s, a in zip(segs, ang):
    fam = "A" if a < 90 else "B"
    p = (plane(s[0], s[1]) + plane(s[2], s[3])) / 2
    pos = p[1] if fam == "A" else p[0]
    k = (abs(pos) - abs(refA)) / stepA if fam == "A" else (abs(refB) - abs(pos)) / stepB
    lab = int(round(k))
    if abs(k - lab) > 0.2 or lab < 0 or (fam == "A" and lab > maxi) or (fam == "B" and lab > maxj) or lab > 8:
        continue
    used[fam].add(lab)
    L = math.hypot(s[2] - s[0], s[3] - s[1])
    for t in np.linspace(0, 1, max(2, int(L / 10) + 1)):
        samples.append((fam, lab, s[0] + t * (s[2] - s[0]), s[1] + t * (s[3] - s[1])))
print("file lines:", sorted(used["A"]), " rank lines:", sorted(used["B"]), " samples:", len(samples))
ends = []
for fam, lab, x, y in samples:
    if fam == "A":
        ends.append(([(4 - lab) * S, -4 * S, BOARD_TOP], [(4 - lab) * S, 4 * S, BOARD_TOP]))
    else:
        ends.append(([4 * S, (-4 + lab) * S, BOARD_TOP], [-4 * S, (-4 + lab) * S, BOARD_TOP]))
P1 = np.array([e[0] for e in ends])
P2 = np.array([e[1] for e in ends])
XY = np.array([[s[2], s[3]] for s in samples])


def residuals(p):
    f, rv, tv = p[0], p[1:4], p[4:7]
    K = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])
    a, _ = cv2.projectPoints(P1, rv, tv, K, None)
    b, _ = cv2.projectPoints(P2, rv, tv, K, None)
    a, b = a.reshape(-1, 2), b.reshape(-1, 2)
    dirv = b - a
    dirv /= np.linalg.norm(dirv, axis=1, keepdims=True)
    rel = XY - a
    return rel[:, 0] * dirv[:, 1] - rel[:, 1] * dirv[:, 0]


def lm(p):
    lam = 1e-3
    r = residuals(p)
    cost = (r ** 2).sum()
    for it in range(200):
        J = np.empty((len(r), len(p)))
        for k in range(len(p)):
            h = 1e-6 * max(1.0, abs(p[k])) if k else 0.5
            q = p.copy()
            q[k] += h
            J[:, k] = (residuals(q) - r) / h
        A = J.T @ J
        g = J.T @ r
        while True:
            step = np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-12), -g)
            q = p + step
            rq = residuals(q)
            cq = (rq ** 2).sum()
            if cq < cost:
                p, r, cost, lam = q, rq, cq, lam * 0.3
                break
            lam *= 10
            if lam > 1e10:
                return p, cost
        if np.abs(step).max() < 1e-9:
            break
    return p, cost


best = None
for f0 in (1400, 1800, 2200, 2600, 3000):
    # initial pose from a rough PnP on segment midpoints projected to their grid line
    K = np.array([[f0, 0, cx], [0, f0, cy], [0, 0, 1.0]])
    # junction init from the coarse plane model
    obj, ip = [], []
    for i in sorted(used["A"]):
        for j in sorted(used["B"]):
            Xw = np.array([(4 - i) * S, (-4 + j) * S, BOARD_TOP])
            # invert the coarse plane model: find the image point whose plane coords match (grid search-free:
            # use the VP camera with the labelled positions)
            uA = abs(refA) + i * stepA
            uB = abs(refB) - j * stepB
            sgnA = 1 if np.sign(np.mean([plane(*s[:2])[1] for s in segs[ang < 90]])) > 0 else -1
            sgnB = 1 if np.sign(np.mean([plane(*s[:2])[0] for s in segs[ang >= 90]])) > 0 else -1
            X = sgnB * uB * dA + sgnA * uA * dB
            X = X - n * (n @ X + 1)  # on the plane n.X = -1
            q = K0 @ X
            obj.append(Xw)
            ip.append(q[:2] / q[2])
    ok, rv, tv = cv2.solvePnP(np.array(obj), np.array(ip), K, None)
    p, cost = lm(np.concatenate([[f0], rv.ravel(), tv.ravel()]))
    rms = math.sqrt(cost / len(samples))
    if best is None or rms < best[0]:
        best = (rms, p)
rms, p = best
f, rv, tv = p[0], p[1:4], p[4:7]
R, _ = cv2.Rodrigues(rv)
C = -R.T @ tv
axis = R.T @ np.array([0, 0, 1.0])
target = C + (BOARD_TOP - C[2]) / axis[2] * axis
off = C - target
dist = float(np.linalg.norm(off))
az = math.degrees(math.atan2(off[1], off[0]))
el = math.degrees(math.asin(off[2] / dist))
up_cam = R.T @ np.array([0, -1.0, 0])
right = np.cross(axis, [0, 0, 1.0])
right /= np.linalg.norm(right)
true_up = np.cross(right, axis)
roll = math.degrees(math.atan2(np.dot(np.cross(true_up, up_cam), axis), np.dot(true_up, up_cam)))
lens = f * 36 / W_
key = {"target": [round(float(x), 4) for x in target], "az": round(az, 2), "el": round(el, 2),
       "dist": round(dist, 4), "lens": round(lens, 2)}
print(f"f {f:.0f}px (lens {lens:.2f}mm), point-to-line rms {rms:.2f}px, roll {roll:.2f} deg, camera at {C.round(4).tolist()}")
print("chess_scene camera key:", json.dumps(key))
K = np.array([[f, 0, cx], [0, f, cy], [0, 0, 1.0]])
over = img.copy()
for i in range(9):
    a = np.array([[(4 - i) * S, -4 * S, BOARD_TOP], [(4 - i) * S, 4 * S, BOARD_TOP]])
    q, _ = cv2.projectPoints(a, rv, tv, K, None)
    q = q.reshape(-1, 2)
    cv2.line(over, tuple(q[0].astype(int)), tuple(q[1].astype(int)), (0, 255, 255), 1, cv2.LINE_AA)
for j in range(9):
    a = np.array([[4 * S, (-4 + j) * S, BOARD_TOP], [-4 * S, (-4 + j) * S, BOARD_TOP]])
    q, _ = cv2.projectPoints(a, rv, tv, K, None)
    q = q.reshape(-1, 2)
    cv2.line(over, tuple(q[0].astype(int)), tuple(q[1].astype(int)), (255, 255, 0), 1, cv2.LINE_AA)
for fam, lab, x, y in samples:
    cv2.circle(over, (int(x), int(y)), 1, (0, 0, 255), -1)
cv2.imwrite(out + ".jpg", over, [cv2.IMWRITE_JPEG_QUALITY, 90])
json.dump({"key": key, "f": f, "rms": rms, "roll": roll, "rvec": list(map(float, rv)), "tvec": list(map(float, tv)),
           "C": C.tolist(), "size": [W_, H_]}, open(out + ".json", "w"), indent=1)
