"""Draws app-icon.png (1024x1024): the title-bar logo, scaled up.

A white square frame on black with a green square bottom-left and a magenta
square top-right, the same proportions as `.logo` in src/style.css
(18 px box, 1.5 px border, 5 px squares 2 px in from the border).

Run:  python scripts/make_icon.py  then  npm run icon
Pure standard library, no Pillow needed.
"""
import struct
import zlib
from pathlib import Path

SIZE = 1024
UNITS = 36  # the 18 px logo on a half-pixel grid, so the 1.5 px border is whole

BLACK = (0, 0, 0, 255)
WHITE = (255, 255, 255, 255)
GREEN = (107, 255, 31, 255)    # --green
MAGENTA = (240, 102, 240, 255)  # --magenta

FRAME = 3  # border width in units
# squares as (x0, y0, x1, y1) in units, end exclusive
SQUARES = [
    ((7, 19, 17, 29), GREEN),     # bottom-left
    ((19, 7, 29, 17), MAGENTA),   # top-right
]


def edge(u):
    """Pixel index where unit u starts."""
    return round(u * SIZE / UNITS)


def pixel(x, y):
    f = edge(FRAME)
    if x < f or y < f or x >= SIZE - f or y >= SIZE - f:
        return WHITE
    for (x0, y0, x1, y1), colour in SQUARES:
        if edge(x0) <= x < edge(x1) and edge(y0) <= y < edge(y1):
            return colour
    return BLACK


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
