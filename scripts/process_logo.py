#!/usr/bin/env python3
"""Process the uploaded SNAD logo render into web assets.
- Inspect background color
- Trim uniform margins
- Save full wordmark to apps/web/public/logo.png
- Build square favicon apps/web/app/icon.png (512x512, dark canvas, wordmark centered)
"""
from PIL import Image, ImageOps
import os

SRC = '/home/z/my-project/upload/pasted_image_1797731788903.png'
OUT_DIR = '/home/z/my-project/apps/web/public'
APP_DIR = '/home/z/my-project/apps/web/app'
os.makedirs(OUT_DIR, exist_ok=True)

img = Image.open(SRC).convert('RGB')
w, h = img.size
print('source size:', img.size)

# sample corners + edges to understand background
px = img.load()
corners = [px[0, 0], px[w - 1, 0], px[0, h - 1], px[w - 1, h - 1], px[w // 2, 2], px[2, h // 2]]
print('corner samples:', corners)

# Build a background mask: pixels close to the median border color
import statistics
border_pixels = []
for x in range(0, w, 7):
    border_pixels.append(px[x, 0]); border_pixels.append(px[x, h - 1])
for y in range(0, h, 7):
    border_pixels.append(px[0, y]); border_pixels.append(px[w - 1, y])
bg_r = statistics.median(p[0] for p in border_pixels)
bg_g = statistics.median(p[1] for p in border_pixels)
bg_b = statistics.median(p[2] for p in border_pixels)
print('estimated bg color:', (bg_r, bg_g, bg_b))

def dist(c):
    return abs(c[0] - bg_r) + abs(c[1] - bg_g) + abs(c[2] - bg_b)

# bounding box of "content" = pixels far from bg
thresh = 60
minx, miny, maxx, maxy = w, h, 0, 0
for y in range(0, h, 2):
    for x in range(0, w, 2):
        if dist(px[x, y]) > thresh:
            if x < minx: minx = x
            if x > maxx: maxx = x
            if y < miny: miny = y
            if y > maxy: maxy = y
print('content bbox:', minx, miny, maxx, maxy)

pad = 18
minx = max(0, minx - pad); miny = max(0, miny - pad)
maxx = min(w - 1, maxx + pad); maxy = min(h - 1, maxy + pad)
trimmed = img.crop((minx, miny, maxx + 1, maxy + 1))
tw, th = trimmed.size
print('trimmed size:', trimmed.size, 'aspect:', round(tw / th, 3))
trimmed.save(os.path.join(OUT_DIR, 'logo.png'), optimize=True)

# favicon: square dark canvas, wordmark centered at 86% width
side = 512
canvas = Image.new('RGB', (side, side), (int(bg_r), int(bg_g), int(bg_b)))
scale = (side * 0.84) / tw
nw, nh = int(tw * scale), int(th * scale)
resized = trimmed.resize((nw, nh), Image.LANCZOS)
canvas.paste(resized, ((side - nw) // 2, (side - nh) // 2))
canvas.save(os.path.join(APP_DIR, 'icon.png'), optimize=True)
print('favicon saved 512x512')

# also a small header variant (height 80px, width auto) not needed: next/image scales
print('DONE')
