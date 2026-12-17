#!/usr/bin/env python3
"""Generera PNG-ikoner (pokeboll) utan externa beroenden.

iOS kräver PNG för apple-touch-icon (SVG ignoreras -> skärmbild på
hemskärmen). Connectorn som pushar kod klarar bara UTF-8, så PNG:erna
genereras i GitHub Actions av den här skripten och committas av botten.
Kör: python3 scripts/make_icons.py
"""
import math
import os
import struct
import zlib

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BG = (0x14, 0x16, 0x1C)


def lerp(a, b, t):
    return tuple(round(a[i] + (b[i] - a[i]) * t) for i in range(3))


def pixel(x, y, ball_r):
    """Färg i 512-koordinater för punkten (x, y)."""
    cx = cy = 256.0
    dx, dy = x - cx, y - cy
    dist = math.hypot(dx, dy)
    if dist > ball_r:
        return BG
    # Skugga under bollen syns bara utanför; inne i bollen:
    if dist > ball_r - 7:  # kontur
        return BG
    band = ball_r * 40 / 185
    if abs(dy) <= band / 2:
        color = BG
    elif dy < 0:  # röd överdel, gradient
        t = (y - (cy - ball_r)) / ball_r
        color = lerp((0xFF, 0x5A, 0x4E), (0xB9, 0x1C, 0x1C), max(0.0, min(1.0, t)))
        # Glans uppe till vänster (roterad ellips, approximerad)
        ex, ey = (x - 186) / 78, (y - 154) / 37
        if ex * ex + ey * ey < 1:
            color = lerp(color, (255, 255, 255), 0.35)
    else:  # vit underdel
        t = dy / ball_r
        color = lerp((255, 255, 255), (0xD7, 0xDA, 0xE2), max(0.0, min(1.0, t)))
    # Mittknapp
    btn = ball_r * 63 / 185
    inner = ball_r * 41 / 185
    if dist <= btn:
        color = BG
    if dist <= inner:
        color = (0xF5, 0xF5, 0xF5)
        if dist > inner - 3:
            color = (0x9A, 0xA0, 0xAE)
    hx, hy = cx - ball_r * 13 / 185, cy - ball_r * 14 / 185
    if math.hypot(x - hx, y - hy) <= ball_r * 11 / 185:
        color = (255, 255, 255)
    return color


def render(size, ball_r):
    ss = 4  # supersampling för mjuka kanter
    rows = []
    for py in range(size):
        row = bytearray()
        for px in range(size):
            r = g = b = 0
            for sy in range(ss):
                for sx in range(ss):
                    x = (px + (sx + 0.5) / ss) * 512 / size
                    y = (py + (sy + 0.5) / ss) * 512 / size
                    c = pixel(x, y, ball_r)
                    r += c[0]; g += c[1]; b += c[2]
            n = ss * ss
            row += bytes((r // n, g // n, b // n))
        rows.append(b"\x00" + bytes(row))
    raw = b"".join(rows)

    def chunk(tag, data):
        c = struct.pack(">I", len(data)) + tag + data
        return c + struct.pack(">I", zlib.crc32(tag + data) & 0xFFFFFFFF)

    ihdr = struct.pack(">IIBBBBB", size, size, 8, 2, 0, 0, 0)
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", ihdr)
            + chunk(b"IDAT", zlib.compress(raw, 9)) + chunk(b"IEND", b""))


def main():
    targets = [
        ("apple-touch-icon.png", 180, 185),
        ("assets/apple-touch-icon.png", 180, 185),
        ("assets/icon-192.png", 192, 185),
        ("assets/icon-512.png", 512, 185),
        ("assets/icon-maskable-512.png", 512, 150),
    ]
    for rel, size, ball_r in targets:
        path = os.path.join(ROOT, rel)
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as f:
            f.write(render(size, ball_r))
        print("skrev", rel, size)


if __name__ == "__main__":
    main()
