"""Find the board's square-edge lines in a frame (two line families) and draw them numbered.

    python board_lines.py FRAME.png OUT_PREFIX X0 Y0 X1 Y1
"""
import json
import sys

import cv2
import numpy as np

frame, out = sys.argv[1], sys.argv[2]
x0, y0, x1, y1 = map(int, sys.argv[3:7])
img = cv2.imread(frame)
g = cv2.cvtColor(img, cv2.COLOR_BGR2GRAY)
roi = np.zeros_like(g)
roi[y0:y1, x0:x1] = 255
gb = cv2.GaussianBlur(g, (0, 0), 1.6)
edges = cv2.Canny(gb, 18, 45)
edges &= roi
segs = cv2.HoughLinesP(edges, 1, np.pi / 720, threshold=40, minLineLength=45, maxLineGap=6)
segs = [] if segs is None else segs.reshape(-1, 4).astype(float)
print("segments:", len(segs))
ang = np.degrees(np.arctan2(segs[:, 3] - segs[:, 1], segs[:, 2] - segs[:, 0])) % 180
length = np.hypot(segs[:, 2] - segs[:, 0], segs[:, 3] - segs[:, 1])
hist, bins = np.histogram(ang, bins=90, range=(0, 180), weights=length)
order = np.argsort(hist)[::-1]
print("angle peaks (deg, weight):", [(round(float(bins[i] + 1), 1), round(float(hist[i]))) for i in order[:8]])
over = img.copy()
cols = [(0, 255, 255), (255, 255, 0), (0, 255, 0), (255, 0, 255)]
for k, (s, a) in enumerate(zip(segs, ang)):
    c = cols[0] if a < 90 else cols[1]
    cv2.line(over, (int(s[0]), int(s[1])), (int(s[2]), int(s[3])), c, 1, cv2.LINE_AA)
cv2.imwrite(out + ".jpg", over[max(0, y0 - 60):y1, max(0, x0 - 40):x1], [cv2.IMWRITE_JPEG_QUALITY, 90])
json.dump({"segs": segs.tolist(), "ang": ang.tolist()}, open(out + ".json", "w"))
