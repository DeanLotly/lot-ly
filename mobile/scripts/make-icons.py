#!/usr/bin/env python3
"""Draws the Lot-ly app icon (the site's "L" mark) and the splash screen into the iOS and Android projects.
Run from mobile/:  python3 scripts/make-icons.py   (needs Pillow). These are placeholders in the Hearth Market colors;
swap in final artwork by replacing the files this script writes (see docs/MOBILE.md, "Icons and screenshots").
iOS wants one opaque 1024x1024 square with no rounded corners (Apple rounds it). Android wants a launcher icon plus an
adaptive foreground that keeps the mark inside the middle 66%."""
from PIL import Image, ImageDraw, ImageFont
import os

CREAM, RUST, BROWN = (243, 230, 212), (158, 59, 18), (42, 28, 18)
FONT = next(p for p in ["/usr/share/fonts/truetype/dejavu/DejaVuSerif-Bold.ttf"] if os.path.exists(p))
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

def mark(size, bg=CREAM, border=True, scale=0.62, round_corner=False):
    img = Image.new("RGBA", (size, size), bg + (255,) if bg else (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if border:
        m = int(size * 0.047)
        d.rounded_rectangle([m, m, size - m, size - m], radius=int(size * 0.19), outline=RUST, width=max(2, int(size * 0.05)))
    f = ImageFont.truetype(FONT, int(size * scale))
    bb = d.textbbox((0, 0), "L", font=f)
    d.text(((size - (bb[2] - bb[0])) / 2 - bb[0], (size - (bb[3] - bb[1])) / 2 - bb[1]), "L", font=f, fill=RUST)
    if round_corner:
        mask = Image.new("L", (size, size), 0)
        ImageDraw.Draw(mask).ellipse([0, 0, size - 1, size - 1], fill=255)
        img.putalpha(mask)
    return img

# iOS: opaque square, no alpha.
ios = os.path.join(ROOT, "ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png")
mark(1024).convert("RGB").save(ios)

# Android launcher icons.
res = os.path.join(ROOT, "android/app/src/main/res")
for dpi, px in {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}.items():
    d = os.path.join(res, f"mipmap-{dpi}")
    mark(px * 4).resize((px, px), Image.LANCZOS).save(os.path.join(d, "ic_launcher.png"))
    mark(px * 4, round_corner=True).resize((px, px), Image.LANCZOS).save(os.path.join(d, "ic_launcher_round.png"))
    fg = round(px * 108 / 48)  # adaptive foreground is 108dp, the visible circle is the middle 72dp
    mark(fg * 2, bg=None, border=False, scale=0.40).resize((fg, fg), Image.LANCZOS).save(os.path.join(d, "ic_launcher_foreground.png"))
with open(os.path.join(res, "values/ic_launcher_background.xml"), "w") as fh:
    fh.write('<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">#F3E6D4</color>\n</resources>\n')

# Splash: Hearth brown with the mark centered (iOS asset catalog and Android drawable).
def splash(w, h):
    img = Image.new("RGB", (w, h), BROWN)
    m = mark(min(w, h) // 4, bg=CREAM).convert("RGB")
    img.paste(m, ((w - m.width) // 2, (h - m.height) // 2))
    return img
for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
    p = os.path.join(ROOT, "ios/App/App/Assets.xcassets/Splash.imageset", name)
    if os.path.exists(p): splash(2732, 2732).save(p)
for folder in os.listdir(res):
    if folder.startswith("drawable-") and (folder.endswith("dpi")) and os.path.exists(os.path.join(res, folder, "splash.png")):
        p = os.path.join(res, folder, "splash.png")
        w, h = Image.open(p).size
        splash(w, h).save(p)
if os.path.exists(os.path.join(res, "drawable/splash.png")):
    p = os.path.join(res, "drawable/splash.png"); w, h = Image.open(p).size; splash(w, h).save(p)
print("icons and splash written")
