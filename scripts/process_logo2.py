#!/usr/bin/env python3
"""Refine logo crop: isolate the wordmark+ball from the vignette, then compose
final assets on a clean dark brand canvas matching the site's ink-900."""
from PIL import Image, ImageFilter
import os

SRC = '/home/z/my-project/upload/pasted_image_1797731788903.png'
OUT_DIR = '/home/z/my-project/apps/web/public'
APP_DIR = '/home/z/my-project/apps/web/app'

img = Image.open(SRC).convert('RGB')
w, h = img.size
px = img.load()

# The wordmark is teal (low R, mid G/B) and the ball gold (high R, mid G, low B).
# Find tight bbox of strongly colored (non-grey) pixels.
minx, miny, maxx, maxy = w, h, 0, 0
for y in range(0, h, 2):
    for x in range(0, w, 2):
        r, g, b = px[x, y]
        sat = max(r, g, b) - min(r, g, b)
        bright = max(r, g, b)
        if sat > 45 and bright > 40:  # colored, not just vignette
            if x < minx: minx = x
            if x > maxx: maxx = x
            if y < miny: miny = y
            if y > maxy: maxy = y
print('colored bbox:', minx, miny, maxx, maxy)

pad = 26
minx = max(0, minx - pad); miny = max(0, miny - pad)
maxx = min(w - 1, maxx + pad); maxy = min(h - 1, maxy + pad)
crop = img.crop((minx, miny, maxx + 1, maxy + 1))
cw, ch = crop.size
print('crop size:', crop.size, 'aspect:', round(cw / ch, 3))
crop.save('/tmp/logo_crop.png')

# --- Compose brand tiles on clean dark canvas (ink-900 from tailwind) ---
INK900 = (11, 31, 42)  # tailwind ink-900 #0b1f2a

def compose(wordmark, side, scale_w, out_path, bg=(10, 15, 18), radius=0):
    canvas = Image.new('RGB', (side, side), bg)
    tw, th = wordmark.size
    scale = (side * scale_w) / tw
    nw, nh = int(tw * scale), int(th * scale)
    resized = wordmark.resize((nw, nh), Image.LANCZOS)
    canvas.paste(resized, ((side - nw) // 2, (side - nh) // 2))
    canvas.save(out_path, optimize=True)
    print('saved', out_path, canvas.size)

# public/logo.png — wide dark banner canvas with wordmark at 88% width
side_h = int(ch * 1.12)
banner = Image.new('RGB', (int(cw * 1.08), side_h), INK900)
bw, bh = banner.size
scale = min((bw * 0.9) / cw, (bh * 0.88) / ch)
nw, nh = int(cw * scale), int(ch * scale)
banner.paste(crop.resize((nw, nh), Image.LANCZOS), ((bw - nw) // 2, (bh - nh) // 2))
banner.save(os.path.join(OUT_DIR, 'logo.png'), optimize=True)
print('saved banner', banner.size)

# favicon square
compose(crop, 512, 0.88, os.path.join(APP_DIR, "icon.png"), bg=INK900)
print('DONE')
