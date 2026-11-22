"""Draws app-icon.png (1024x1024): a neon-green pixel "+" on black.

Run:  python scripts/make_icon.py  then  npm run icon
Pure standard library, no Pillow needed.
"""
import struct
import zlib
from pathlib import Path

SIZE = 1024
GRID = 16
CELL = SIZE // GRID

BLACK = (0, 0, 0, 255)
PANEL = (14, 14, 14, 255)
GREEN = (107, 255, 31, 255)
MAGENTA = (240, 102, 240, 255)
CYAN = (61, 214, 245, 255)

# 16x16 pixel map. . = panel, G = green, M = magenta, C = cyan
PIXELS = [
    "................",
    "................",
    "............MM..",
    "............MM..",
    "......GGGG......",
    "......GGGG......",
    "......GGGG......",
    "..GGGGGGGGGGGG..",
    "..GGGGGGGGGGGG..",
    "......GGGG......",
    "......GGGG......",
    "......GGGG......",
    "..CC............",
    "..CC............",
    "................",
    "................",
]
COLORS = {".": PANEL, "G": GREEN, "M": MAGENTA, "C": CYAN}
RADIUS = 160  # rounded outer corners


def pixel(x, y):
    # rounded-square mask
    cx = min(x, SIZE - 1 - x)
    cy = min(y, SIZE - 1 - y)
    if cx < RADIUS and cy < RADIUS:
        dx, dy = RADIUS - cx, RADIUS - cy
        if dx * dx + dy * dy > RADIUS * RADIUS:
            return (0, 0, 0, 0)
    return COLORS[PIXELS[y // CELL][x // CELL]]


def main():
    rows = bytearray()
    for y in range(SIZE):
        rows.append(0)
        for x in range(SIZE):
            rows.extend(pixel(x, y))

    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    png = b"\x89PNG\r\n\x1a\n"
    png += chunk(b"IHDR", struct.pack(">IIBBBBB", SIZE, SIZE, 8, 6, 0, 0, 0))
    png += chunk(b"IDAT", zlib.compress(bytes(rows), 9))
    png += chunk(b"IEND", b"")
    out = Path(__file__).resolve().parent.parent / "app-icon.png"
    out.write_bytes(png)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
