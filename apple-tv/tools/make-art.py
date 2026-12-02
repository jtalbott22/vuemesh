#!/usr/bin/env python3
"""Draws the Apple TV app's art into VUEMeshTV/Assets.xcassets: the layered app icon (Home Screen
and App Store) and the Top Shelf images. Run from apple-tv/: python3 tools/make-art.py

The icon is the site's mark (public/icon.svg): a mesh of dots with the tally lamp at its centre, in
three layers so the Apple TV tilts them apart when it's focused. Back: the navy field. Middle: the
mesh, its dots and the lines between them. Front: the red tally lamp and its glow.
The Top Shelf is the share card's look (public/og.png): the colour bars along the top, the mark,
the name in Barlow Condensed and one line about what it does.
"""
import json
import math
import os
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, '..', 'VUEMeshTV'))
FONTS = os.path.join(ROOT, 'Resources', 'Fonts')
OUT = os.path.join(ROOT, 'Assets.xcassets')
BRAND = os.path.join(OUT, 'App Icon & Top Shelf Image.brandassets')

NAVY = (0x1a, 0x20, 0x38)
NAVY_DEEP = (0x10, 0x14, 0x26)
DOT = (0xb9, 0xbf, 0xd6)
TALLY = (0xe8, 0x35, 0x2b)
TEXT = (0xec, 0xec, 0xef)
TEXT2 = (0xa9, 0xac, 0xb4)
BARS = [(0xc0, 0xc0, 0xc0), (0xc0, 0xc0, 0x00), (0x00, 0xc0, 0xc0), (0x00, 0xc0, 0x00), (0xc0, 0x00, 0xc0), (0xc0, 0x00, 0x00), (0x00, 0x00, 0xc0)]
SS = 4  # supersampling: drawn at 4x, then scaled down, for smooth edges
INFO = {'author': 'xcode', 'version': 1}


def font(name, px):
    return ImageFont.truetype(os.path.join(FONTS, name), px)


def write_json(path, obj):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w') as f:
        json.dump(obj, f, indent=2)
        f.write('\n')


def finish(img, w, h):
    return img.resize((w, h), Image.LANCZOS)


# ---- the icon's layers --------------------------------------------------------------------------
# The mark sits in the middle of a 5:3 field, its height about 62% of the icon's so it stays clear
# of the edges when the system scales and tilts the layers.
def mesh_geometry(w, h):
    size = h * 0.62
    step = size / 3
    cx, cy = w / 2, h / 2
    pts = [(cx + (i - 1) * step, cy + (j - 1) * step) for j in range(3) for i in range(3)]
    return pts, step


def back_layer(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGB', (W, H), NAVY_DEEP)
    # a soft light behind the mark: navy in the middle, deeper at the edges
    glow = Image.new('L', (W, H), 0)
    d = ImageDraw.Draw(glow)
    r = max(W, H) * 0.55
    d.ellipse([W / 2 - r, H / 2 - r * 0.8, W / 2 + r, H / 2 + r * 0.8], fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(W * 0.12))
    img = Image.composite(Image.new('RGB', (W, H), NAVY), img, glow)
    # the colour bars, faint, along the top: the site's signature
    bar_h = H * 0.035
    bw = W / len(BARS)
    d = ImageDraw.Draw(img)
    for i, c in enumerate(BARS):
        faint = tuple(int(c[k] * 0.55 + NAVY_DEEP[k] * 0.45) for k in range(3))
        d.rectangle([i * bw, 0, (i + 1) * bw + 1, bar_h], fill=faint)
    return finish(img, w, h)


def middle_layer(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pts, step = mesh_geometry(W, H)
    # the mesh: each dot joined to its neighbours (the devices linked to each other)
    line = (*DOT, 70)
    lw = max(2, int(step * 0.045))
    for a in range(9):
        for b in range(a + 1, 9):
            ax, ay = a % 3, a // 3
            bx, by = b % 3, b // 3
            if abs(ax - bx) + abs(ay - by) == 1 or (abs(ax - bx) == 1 and abs(ay - by) == 1):
                d.line([pts[a], pts[b]], fill=line, width=lw)
    r = step * 0.36
    for k, (x, y) in enumerate(pts):
        if k == 4:
            continue  # (the centre is the tally lamp, in front)
        d.ellipse([x - r, y - r, x + r, y + r], fill=(*DOT, 255))
    return finish(img, w, h)


def front_layer(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    pts, step = mesh_geometry(W, H)
    x, y = pts[4]
    r = step * 0.5
    # the lamp's glow, then the lamp
    glow = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    gd = ImageDraw.Draw(glow)
    gr = r * 1.18  # (tight: it mustn't tint the grey dots beside it, which are behind it)
    gd.ellipse([x - gr, y - gr, x + gr, y + gr], fill=(*TALLY, 110))
    glow = glow.filter(ImageFilter.GaussianBlur(r * 0.2))
    img = Image.alpha_composite(img, glow)
    d = ImageDraw.Draw(img)
    d.ellipse([x - r, y - r, x + r, y + r], fill=(*TALLY, 255))
    # a highlight across its top, as a lit lamp has
    hl = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(hl)
    hd.ellipse([x - r * 0.62, y - r * 0.82, x + r * 0.62, y - r * 0.05], fill=(255, 255, 255, 60))
    hl = hl.filter(ImageFilter.GaussianBlur(r * 0.12))
    return finish(Image.alpha_composite(img, hl), w, h)


def flat_icon(w, h):
    img = back_layer(w, h).convert('RGBA')
    img = Image.alpha_composite(img, middle_layer(w, h))
    return Image.alpha_composite(img, front_layer(w, h))


def imagestack(name, sizes):
    """sizes: [(scale, w, h)]. Three layers, each an imageset with its scales."""
    stack = os.path.join(BRAND, f'{name}.imagestack')
    layers = [('Front', front_layer), ('Middle', middle_layer), ('Back', back_layer)]
    write_json(os.path.join(stack, 'Contents.json'), {'info': INFO, 'layers': [{'filename': f'{n}.imagestacklayer'} for n, _ in layers]})
    for n, draw in layers:
        layer = os.path.join(stack, f'{n}.imagestacklayer')
        write_json(os.path.join(layer, 'Contents.json'), {'info': INFO})
        iset = os.path.join(layer, 'Content.imageset')
        images = []
        for scale, w, h in sizes:
            fn = f'{n.lower()}{"" if scale == "1x" else "@" + scale}.png'
            os.makedirs(iset, exist_ok=True)
            draw(w, h).save(os.path.join(iset, fn))
            images.append({'filename': fn, 'idiom': 'tv', 'scale': scale})
        write_json(os.path.join(iset, 'Contents.json'), {'images': images, 'info': INFO})


# ---- Top Shelf --------------------------------------------------------------------------------------
def top_shelf(w, h):
    W, H = w * SS, h * SS
    img = Image.new('RGB', (W, H), NAVY_DEEP)
    # light from the left, behind the mark
    glow = Image.new('L', (W, H), 0)
    gd = ImageDraw.Draw(glow)
    gd.ellipse([-W * 0.15, -H * 0.4, W * 0.55, H * 1.4], fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(H * 0.35))
    img = Image.composite(Image.new('RGB', (W, H), NAVY), img, glow)
    d = ImageDraw.Draw(img)
    # colour bars along the top
    bar_h = H * 0.022
    bw = W / len(BARS)
    for i, c in enumerate(BARS):
        d.rectangle([i * bw, 0, (i + 1) * bw + 1, bar_h], fill=c)
    # the mark on the left, a square of side 52% of the height
    side = H * 0.52
    # (the wide image fills the screen edge to edge and loses about (2320 - 1920) / 2 a side,
    # so its content sits where the standard one's does: inside the middle 1920)
    mx0 = H * 0.24 + (W - H * 1920 / 720) / 2
    my0 = (H - side) / 2
    step = side / 3
    pts = [(mx0 + step * (i + 0.5), my0 + step * (j + 0.5)) for j in range(3) for i in range(3)]
    lw = max(2, int(step * 0.045))
    for a in range(9):
        for b in range(a + 1, 9):
            ax, ay, bx, by = a % 3, a // 3, b % 3, b // 3
            if abs(ax - bx) <= 1 and abs(ay - by) <= 1:
                d.line([pts[a], pts[b]], fill=tuple(int(DOT[k] * 0.3 + NAVY[k] * 0.7) for k in range(3)), width=lw)
    x, y = pts[4]
    rr = step * 0.5
    halo = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    hd = ImageDraw.Draw(halo)
    hd.ellipse([x - rr * 1.5, y - rr * 1.5, x + rr * 1.5, y + rr * 1.5], fill=(*TALLY, 90))
    halo = halo.filter(ImageFilter.GaussianBlur(rr * 0.4))
    img = Image.alpha_composite(img.convert('RGBA'), halo)  # (behind the dots, so they stay clean)
    d = ImageDraw.Draw(img)
    r = step * 0.36
    for k, (px, py) in enumerate(pts):
        if k != 4:
            d.ellipse([px - r, py - r, px + r, py + r], fill=DOT)
    d.ellipse([x - rr, y - rr, x + rr, y + rr], fill=TALLY)
    # the name and the line
    tx = mx0 + side + H * 0.12
    name_f = font('barlow-condensed-latin-800-normal.ttf', int(H * 0.25))
    line_f = font('barlow-latin-500-normal.ttf', int(H * 0.068))
    tag_f = font('barlow-condensed-latin-600-normal.ttf', int(H * 0.05))
    d.text((tx, H * 0.27), 'VUEMesh', font=name_f, fill=TEXT)
    d.text((tx, H * 0.56), 'The studio’s program, on the big screen.', font=line_f, fill=TEXT2)
    tag = 'PROGRAM  ·  RECORDINGS  ·  QR BEACON'
    d.text((tx, H * 0.70), tag, font=tag_f, fill=tuple(int(TEXT2[k] * 0.8) for k in range(3)))
    return finish(img.convert('RGB'), w, h)


def shelf_set(name, w, h):
    iset = os.path.join(BRAND, f'{name}.imageset')
    os.makedirs(iset, exist_ok=True)
    images = []
    for scale, k in (('1x', 1), ('2x', 2)):
        fn = f'{name.lower().replace(" ", "-")}{"" if k == 1 else "@2x"}.png'
        top_shelf(w * k, h * k).save(os.path.join(iset, fn))
        images.append({'filename': fn, 'idiom': 'tv', 'scale': scale})
    write_json(os.path.join(iset, 'Contents.json'), {'images': images, 'info': INFO})


def main():
    write_json(os.path.join(OUT, 'Contents.json'), {'info': INFO})
    write_json(os.path.join(BRAND, 'Contents.json'), {'assets': [
        {'filename': 'App Icon - App Store.imagestack', 'idiom': 'tv', 'role': 'primary-app-icon', 'size': '1280x768'},
        {'filename': 'App Icon.imagestack', 'idiom': 'tv', 'role': 'primary-app-icon', 'size': '400x240'},
        {'filename': 'Top Shelf Image Wide.imageset', 'idiom': 'tv', 'role': 'top-shelf-image-wide', 'size': '2320x720'},
        {'filename': 'Top Shelf Image.imageset', 'idiom': 'tv', 'role': 'top-shelf-image', 'size': '1920x720'},
    ], 'info': INFO})
    imagestack('App Icon', [('1x', 400, 240), ('2x', 800, 480)])
    imagestack('App Icon - App Store', [('1x', 1280, 768)])
    shelf_set('Top Shelf Image', 1920, 720)
    shelf_set('Top Shelf Image Wide', 2320, 720)
    # previews (not in the app): the icon flattened, to look at
    prev = os.path.join(HERE, 'preview')
    os.makedirs(prev, exist_ok=True)
    flat_icon(1280, 768).save(os.path.join(prev, 'icon.png'))
    print('Art written to', OUT)


if __name__ == '__main__':
    main()
