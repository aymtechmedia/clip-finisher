#!/usr/bin/env python3
"""A contact sheet so Claude can see the pictures before choosing: sheet.py <out.jpg> <name=thumb.png> ..."""
import sys

import cv2
import numpy as np

CELL, COLS = 200, 6
items = [a.split("=", 1) for a in sys.argv[2:]]
rows = -(-len(items) // COLS)
page = np.full((rows * (CELL + 34), min(len(items), COLS) * CELL, 3), (226, 236, 238), np.uint8)
for i, (name, path) in enumerate(items):
    y, x = i // COLS * (CELL + 34), i % COLS * CELL
    im = cv2.resize(cv2.imread(path, cv2.IMREAD_UNCHANGED), (CELL - 24, CELL - 24), interpolation=cv2.INTER_AREA)
    a = im[..., 3:] / 255 if im.shape[2] == 4 else 1
    spot = page[y + 12:y + CELL - 12, x + 12:x + CELL - 12]
    spot[:] = im[..., :3] * a + spot * (1 - a)
    cv2.putText(page, name[:22], (x + 10, y + CELL + 12), cv2.FONT_HERSHEY_SIMPLEX, .46, (42, 31, 27), 1, cv2.LINE_AA)
cv2.imwrite(sys.argv[1], page, [cv2.IMWRITE_JPEG_QUALITY, 86])
