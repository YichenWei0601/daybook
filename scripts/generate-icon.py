#!/usr/bin/env python3
"""Generate the Daybook app icon (desktop/build/icon.png + icon.iconset).

A quiet paper tile with a Charter serif "D" and a cobalt full stop.
Requires Pillow and macOS system fonts. Run from the project root:
    python3 scripts/generate-icon.py
Then rebuild the .icns with:
    iconutil -c icns desktop/build/icon.iconset -o desktop/build/icon.icns
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
BUILD = ROOT / "desktop" / "build"
ICONSET = BUILD / "icon.iconset"
BUILD.mkdir(parents=True, exist_ok=True)
ICONSET.mkdir(parents=True, exist_ok=True)

SIZE = 1024
PAPER = (251, 251, 249, 255)
INK = (17, 17, 16, 255)
COBALT = (31, 63, 214, 255)
HAIRLINE = (17, 17, 16, 22)

image = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
draw = ImageDraw.Draw(image)

# Paper tile (macOS-style inset and corner radius).
tile = (64, 64, 960, 960)
draw.rounded_rectangle(tile, radius=228, fill=PAPER)
draw.rounded_rectangle(tile, radius=228, outline=HAIRLINE, width=4)

# Charter Bold "D" with a cobalt full stop, like the site wordmark.
font = ImageFont.truetype("/System/Library/Fonts/Supplemental/Charter.ttc", 600, index=3)
draw.text((458, 532), "D", font=font, fill=INK, anchor="mm")
draw.ellipse((700, 724, 796, 820), fill=COBALT)

image.save(BUILD / "icon.png")

sizes = {
    "icon_16x16.png": 16,
    "icon_16x16@2x.png": 32,
    "icon_32x32.png": 32,
    "icon_32x32@2x.png": 64,
    "icon_128x128.png": 128,
    "icon_128x128@2x.png": 256,
    "icon_256x256.png": 256,
    "icon_256x256@2x.png": 512,
    "icon_512x512.png": 512,
    "icon_512x512@2x.png": 1024,
}
for name, px in sizes.items():
    image.resize((px, px), Image.LANCZOS).save(ICONSET / name)

print("✓ wrote desktop/build/icon.png and icon.iconset")
