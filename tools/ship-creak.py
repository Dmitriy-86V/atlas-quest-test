# Монотонный скрип в ритме качки: корабль переваливается с борта на борт каждые 3,33 с (полный период 6,67 с,
# в петле 40 с ровно 6 периодов). На каждом крене — один протяжный скрип «кр-р-р-ряк»: дробь трения ускоряется,
# пока корпус кренится, и замедляется к концу крена. Два борта звучат по-своему (два набора частот дерева),
# но каждый раз одинаково — отсюда монотонность. Гул корпуса дышит в том же ритме.
import numpy as np, subprocess, sys
from scipy.signal import lfilter, butter, sosfilt
SR = 44100; DUR = 40.0; N = int(SR * DUR); P = DUR / 6; rng = np.random.default_rng(11)
out = np.zeros(N + SR * 3)
def resonate(x, fs, qs, gs):
    y = np.zeros_like(x)
    for f, q, g in zip(fs, qs, gs):
        w = 2 * np.pi * f / SR; r = np.exp(-w / (2 * q)); y += g * lfilter([1 - r], [1, -2 * r * np.cos(w), r * r], x)
    return y
SIDES = [dict(fs=[235, 380, 545, 790, 1030, 1370], qs=[22, 26, 24, 28, 26, 24], gs=[1, .9, .7, .5, .35, .2]),
         dict(fs=[205, 340, 495, 720, 960, 1290], qs=[20, 24, 26, 26, 28, 24], gs=[1, .85, .75, .5, .3, .18])]
def creak(dur, side):
    n = int(dur * SR); x = np.zeros(n); t = 0.0
    while t < dur:
        k = t / dur; rate = 45 + 115 * np.sin(np.pi * k) ** 1.4     # протяжный скрип: частота трения плавно растёт и спадает
        t += (1 / rate) * (1 + rng.uniform(-.12, .12)); i = int(t * SR)
        if i < n: x[i] += rng.uniform(.7, 1)
    env = np.sin(np.pi * np.linspace(0, 1, n)) ** 1.2
    s = SIDES[side]; return resonate(x, s['fs'], s['qs'], s['gs']) * env
for h in range(12):                                   # 12 кренов за 40 с
    t = h * P / 2 + P * .12 + rng.uniform(-.06, .06); d = 1.35 + rng.uniform(-.1, .1)
    c = creak(d, h % 2); i = int(t * SR); out[i:i + len(c)] += c * (0.85 + 0.15 * rng.random())
    if h % 3 == 1:                                     # тихий отзвук снастей на том же крене
        c2 = creak(.6, 1 - h % 2) * .35; j = i + int(.5 * SR); out[j:j + len(c2)] += c2
br = np.cumsum(rng.normal(0, 1, len(out))); br -= np.convolve(br, np.ones(4410) / 4410, 'same')
br = sosfilt(butter(2, [55, 150], 'band', fs=SR, output='sos'), br)
roll = 0.5 + 0.5 * np.abs(np.sin(np.pi * np.arange(len(out)) / SR / (P / 2) * .5 * 2))   # громче на кренах
out += br / np.abs(br).max() * 0.06 * roll
tail = out[N:N + SR * 3].copy(); out = out[:N]; out[:len(tail)] += tail
out = sosfilt(butter(2, 70, 'hp', fs=SR, output='sos'), out)
out = sosfilt(butter(4, 1500, 'lp', fs=SR, output='sos'), out)   # приглушённо: скрип слышен сквозь доски
out = out / np.abs(out).max() * 0.8
st = np.stack([out, np.roll(out, 300) * .92], 1)
subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 's16le', '-ar', str(SR), '-ac', '2', '-i', '-', '-b:a', '128k', sys.argv[1]],
               input=(np.clip(st, -1, 1) * 32767).astype('<i2').tobytes(), check=True)
print('период качки', round(P, 2), 'с; скрип на каждом крене (каждые', round(P / 2, 2), 'с)')
