# -*- coding: utf-8 -*-
"""Картинки мини-игры «Широта по Полярной звезде».
Запуск: python3 polar/build_assets.py <папка с исходниками polar-deck.png и polar-quadrant.png>
- палуба: приглушаем лунную дорожку на воде (луны на небе нет), чистим цветную кайму у прозрачных краёв;
- квадрант: дуга у картинки не совсем круглая — растягиваем по лучам от оси отвеса, чтобы край стал точной
  четвертью окружности: тогда шкала в градусах, нарисованная кодом, совпадает с дугой."""
import sys, os, math
import numpy as np, cv2
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else '/mnt/user-data/uploads/Колумб/Исходники'
OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'img')

# ---------- палуба ----------
d = np.array(Image.open(os.path.join(SRC, 'polar-deck.png')).convert('RGBA')).astype(np.float32)
H, W = d.shape[:2]
al = d[..., 3]
hz = int(np.argmax((al > 128).mean(1) > 0.97))  # первая строка, где непрозрачно почти всё — горизонт
r, g, b = d[..., 0], d[..., 1], d[..., 2]
lum = 0.3 * r + 0.59 * g + 0.11 * b
water = (b > r + 18) & (b > g) & (np.arange(H)[:, None] >= hz) & (np.arange(H)[:, None] < hz + 360)
k = np.clip(1 - np.clip(lum - 55, 0, None) / 200 * 0.62, 0.45, 1)
for c in range(3):
    d[..., c] = np.where(water, d[..., c] * k, d[..., c])
# кайма: полупрозрачные пиксели у края делаем темнее и тусклее (небо за ними тёмное)
edge = (al > 0) & (al < 250)
for c in range(3):
    d[..., c] = np.where(edge, d[..., c] * 0.55, d[..., c])
Image.fromarray(np.clip(d, 0, 255).astype(np.uint8)).save(os.path.join(OUT, 'polar-deck.webp'), quality=86, method=6)
print('палуба: горизонт на строке', hz, 'из', H)

# ---------- квадрант ----------
q = np.array(Image.open(os.path.join(SRC, 'polar-quadrant.png')).convert('RGBA'))
qa = q[..., 3]
CX, CY = 120.0, 160.0           # ось отвеса (центр медного кольца), измерено по картинке
def outer(t):
    r = 0
    for rr in range(60, 1400):
        x, y = int(CX + rr * math.cos(t)), int(CY + rr * math.sin(t))
        if x >= q.shape[1] or y >= q.shape[0] or qa[y, x] < 128: break
        r = rr
    return r
angs = np.radians(np.arange(0, 90.01, 0.5))
rad = np.array([outer(t) for t in angs], float)
rad = np.convolve(np.pad(rad, 4, mode='edge'), np.ones(9) / 9, mode='valid')
R = 1000.0
PAD = 40
S = int(CX + R + PAD)               # квадратный холст: ось в (CX, CY)
oy = int(R + PAD + CY) - S          # запас снизу
Wn, Hn = int(CX + R + PAD), int(CY + R + PAD)
yy, xx = np.mgrid[0:Hn, 0:Wn].astype(np.float32)
dx, dy = xx - CX, yy - CY
rr = np.hypot(dx, dy); th = np.arctan2(dy, dx)
tc = np.clip(th, 0, math.pi / 2)
src_r = np.interp(tc, angs, rad)
f = np.where(rr > 200, src_r / R, 1.0)  # ось и кольцо не трогаем, плавный переход
f = np.where((rr > 120) & (rr <= 200), 1 + (src_r / R - 1) * (rr - 120) / 80, f)
mapx = (CX + dx * f).astype(np.float32); mapy = (CY + dy * f).astype(np.float32)
out = cv2.remap(q, mapx, mapy, interpolation=cv2.INTER_CUBIC, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0, 0))
Image.fromarray(out).save(os.path.join(OUT, 'polar-quadrant.webp'), quality=88, method=6)
print('квадрант:', out.shape[1], '×', out.shape[0], 'ось', (CX, CY), 'радиус дуги', R, '| исходный радиус', rad.min(), '…', rad.max())
