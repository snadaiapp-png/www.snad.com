#!/usr/bin/env python3
"""Background removal via border flood-fill on low-saturation pixels,
then compose seamless ink-900 brand assets (banner + square favicon)."""
from PIL import Image, ImageFilter
from collections import deque
import os

SRC = '/home/z/my-project/upload/pasted_image_1797731788903.png'
OUT_DIR = '/home/z/my-project/apps/web/public'
APP_DIR = '/home/z/my-project/apps/web/app'
INK900 = (11, 31, 42)

img = Image.open(SRC).convert('RGB')

# tight crop around colored content (from previous step's logic)
w, h = img.size
px = img.load()
minx, miny, maxx, maxy = w, h, 0, 0
for y in range(0, h, 2):
    for x in range(0, w, 2):
        r, g, b = px[x, y]
        if max(r, g, b) - min(r, g, b) > 45 and max(r, g, b) > 40:
            if x < minx: minx = x
            if x > maxx: maxx = x
            if y < miny: miny = y
            if y > maxy: maxy = y
pad = 30
minx = max(0, minx - pad); miny = max(0, miny - pad)
maxx = min(w - 1, maxx + pad); maxy = min(h - 1, maxy + pad)
crop = img.crop((minx, miny, maxx + 1, maxy + 1)).convert('RGBA')
cw, ch = crop.size
cpx = crop.load()

# flood fill background from all border pixels: low saturation = background
visited = [[False] * cw for _ in range(ch)]
q = deque()
def sat(p):
    return max(p[0], p[1], p[2]) - min(p[0], p[1], p[2])
for x in range(cw):
    for y in (0, ch - 1):
        if sat(cpx[x, y]) < 48:
            q.append((x, y)); visited[y][x] = True
for y in range(ch):
    for x in (0, cw - 1):
        if sat(cpx[x, y]) < 48:
            q.append((x, y)); visited[y][x] = True
filled = 0
while q:
    x, y = q.popleft()
    filled += 1
    for dx, dy in ((1,0),(-1,0),(0,1),(0,-1)):
        nx, ny = x + dx, y + dy
        if 0 <= nx < cw and 0 <= ny < ch and not visited[ny][nx]:
            if sat(cpx[nx, ny]) < 48:
                visited[ny][nx] = True
                q.append((nx, ny))
print('background pixels filled:', filled, '/', cw * ch)

# build alpha mask: background -> 0, content -> 255
mask = Image.new('L', (cw, ch), 255)
mp = mask.load()
for y in range(ch):
    for x in range(cw):
        if visited[y][x]:
            mp[x, y] = 0
# feather edges
mask = mask.filter(ImageFilter.GaussianBlur(1.2))
crop.putalpha(mask)

def on_canvas(canvas_bg, out_path, scale_to=None):
    bg = Image.new('RGBA', canvas_bg, INK900 + (255,))
    if scale_to:
        ratio = min(scale_to[0] / cw, scale_to[1] / ch)
        nw, nh = int(cw * ratio), int(ch * ratio)
        item = crop.resize((nw, nh), Image.LANCZOS)
    else:
        item = crop
    bg.paste(item, ((canvas_bg[0] - item.size[0]) // 2, (canvas_bg[1] - item.size[1]) // 2), item)
    bg.convert('RGB').save(out_path, optimize=True)
    print('saved', out_path, bg.size)

# transparent master for reuse
crop.save(os.path.join(OUT_DIR, 'logo-transparent.png'), optimize=True)
# seamless dark banner for header tiles: aspect ~2.4:1
bw, bh = int(ch * 2.35), int(ch * 1.25)
on_canvas((bw, bh), os.path.join(OUT_DIR, 'logo.png'), scale_to=(int(bw * 0.94), int(bh * 0.9)))
# square favicon 512
on_canvas((512, 512), os.path.join(APP_DIR, 'icon.png'), scale_to=(460, 440))
print('DONE')
