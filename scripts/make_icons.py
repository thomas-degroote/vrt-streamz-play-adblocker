"""Tekent de icoontjes (icons/icon-*.png) zonder externe libraries.

Groen afgerond vierkant met een wit 'doorspoelen naar volgende'-symbool (▶▶|).
Gebruik: python3 scripts/make_icons.py
"""
import os
import struct
import zlib

GREEN_TOP = (0x16, 0xA3, 0x72)
GREEN_BOTTOM = (0x0B, 0x6E, 0x4B)
WHITE = (255, 255, 255)

# Vormen in een eenheidsvierkant (0..1).
TRI1 = [(0.20, 0.28), (0.20, 0.72), (0.46, 0.50)]
TRI2 = [(0.44, 0.28), (0.44, 0.72), (0.70, 0.50)]
BAR = (0.71, 0.28, 0.80, 0.72)  # x0, y0, x1, y1
RADIUS = 0.22


def in_tri(x, y, t):
    (x1, y1), (x2, y2), (x3, y3) = t
    d1 = (x - x2) * (y1 - y2) - (x1 - x2) * (y - y2)
    d2 = (x - x3) * (y2 - y3) - (x2 - x3) * (y - y3)
    d3 = (x - x1) * (y3 - y1) - (x3 - x1) * (y - y1)
    neg = d1 < 0 or d2 < 0 or d3 < 0
    pos = d1 > 0 or d2 > 0 or d3 > 0
    return not (neg and pos)


def in_rounded(x, y, r):
    cx = min(max(x, r), 1 - r)
    cy = min(max(y, r), 1 - r)
    return (x - cx) ** 2 + (y - cy) ** 2 <= r * r


def in_glyph(x, y):
    return in_tri(x, y, TRI1) or in_tri(x, y, TRI2) or (BAR[0] <= x <= BAR[2] and BAR[1] <= y <= BAR[3])


def render(size, ss=8, pad=0):
    """pad = transparante rand in pixels (Web Store: 16 px bij 128)."""
    inner = size - 2 * pad
    rows = []
    for py in range(size):
        row = bytearray([0])  # filter type 0
        for px in range(size):
            bg = fg = 0
            for sy in range(ss):
                for sx in range(ss):
                    x = (px - pad + (sx + 0.5) / ss) / inner
                    y = (py - pad + (sy + 0.5) / ss) / inner
                    if not (0 <= x <= 1 and 0 <= y <= 1):
                        continue
                    if in_rounded(x, y, RADIUS):
                        bg += 1
                        if in_glyph(x, y):
                            fg += 1
            n = ss * ss
            t = min(max((py - pad + 0.5) / inner, 0), 1)
            base = [GREEN_TOP[i] * (1 - t) + GREEN_BOTTOM[i] * t for i in range(3)]
            if bg:
                k = fg / bg
                col = [round(base[i] * (1 - k) + WHITE[i] * k) for i in range(3)]
            else:
                col = [0, 0, 0]
            row += bytes(col) + bytes([round(255 * bg / n)])
        rows.append(bytes(row))
    return png(size, size, b"".join(rows))


def png(w, h, raw):
    def chunk(tag, data):
        c = tag + data
        return struct.pack(">I", len(data)) + c + struct.pack(">I", zlib.crc32(c) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr) + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b"")


if __name__ == "__main__":
    out = os.path.join(os.path.dirname(__file__), "..", "icons")
    os.makedirs(out, exist_ok=True)
    for s in (16, 32, 48, 128):
        with open(os.path.join(out, f"icon-{s}.png"), "wb") as f:
            f.write(render(s, pad=16 if s == 128 else 0))
        print(f"icons/icon-{s}.png")
