# -*- coding: utf-8 -*-
"""Небо 1492 года для «Широты по Полярной звезде».
Запуск: python3 polar/build_sky.py <папка data из d3-celestial>
Звёзды до 5,3 звёздной величины (каталог HYG через d3-celestial, лицензия BSD), линии Большой и Малой
Медведицы и Кассиопеи. Координаты пересчитаны на 1492 год (прецессия): тогда Полярная была в ~3,5° от полюса.
Для каждого раунда — местное звёздное время (по юлианской дате, как в судовом журнале Колумба)."""
import json, math, os, sys
D = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/cel/data'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sky.json')
EPOCH = 1492.75
T = (EPOCH - 2000) / 100
asec = lambda s: math.radians(s / 3600)
Z1 = asec(2306.2181 * T + 0.30188 * T * T + 0.017998 * T ** 3)
Z = asec(2306.2181 * T + 1.09468 * T * T + 0.018203 * T ** 3)
TH = asec(2004.3109 * T - 0.42665 * T * T - 0.041833 * T ** 3)

def prec(ra, dec):  # градусы J2000 -> градусы 1492
    ra, dec = math.radians(ra), math.radians(dec)
    A = math.cos(dec) * math.sin(ra + Z1)
    B = math.cos(TH) * math.cos(dec) * math.cos(ra + Z1) - math.sin(TH) * math.sin(dec)
    C = math.sin(TH) * math.cos(dec) * math.cos(ra + Z1) + math.cos(TH) * math.sin(dec)
    return (math.degrees(math.atan2(A, B) + Z)) % 360, math.degrees(math.asin(max(-1, min(1, C))))

stars = []
for f in json.load(open(os.path.join(D, 'stars.6.json')))['features']:
    m = f['properties']['mag']
    if m > 5.3: continue
    ra, dec = f['geometry']['coordinates']
    r, d = prec(ra % 360, dec)
    bv = f['properties'].get('bv'); bv = float(bv) if bv not in (None, '') else 0.6
    stars.append([round(r, 3), round(d, 3), m, round(bv, 2), f['id']])
lines = {}
for f in json.load(open(os.path.join(D, 'constellations.lines.json')))['features']:
    if f['id'] in ('UMa', 'UMi', 'Cas'):
        lines[f['id']] = [[[round(v, 3) for v in prec(p[0] % 360, p[1])] for p in seg] for seg in f['geometry']['coordinates']]
NAMED = {'polaris': 11767, 'dubhe': 54061, 'merak': 53910, 'kochab': 72607, 'pherkad': 75097}   # номера HIP
byid = {s[4]: s for s in stars}
named = {k: byid[v][:2] for k, v in NAMED.items()}

def jd_julian(y, m, d, h):  # юлианский календарь
    if m <= 2: y -= 1; m += 12
    return int(365.25 * (y + 4716)) + int(30.6001 * (m + 1)) + d + h / 24 - 1524.5
def lst(y, m, d, lmt, lon):
    ut = lmt - lon / 15
    jd = jd_julian(y, m, d, ut); t = (jd - 2451545.0) / 36525
    gmst = 280.46061837 + 360.98564736629 * (jd - 2451545) + 0.000387933 * t * t - t ** 3 / 38710000
    return (gmst + lon) % 360
def altaz(ra, dec, lat, L):
    h = math.radians((L - ra) % 360); dc, la = math.radians(dec), math.radians(lat)
    alt = math.asin(math.sin(dc) * math.sin(la) + math.cos(dc) * math.cos(la) * math.cos(h))
    az = math.atan2(-math.sin(h) * math.cos(dc), math.cos(la) * math.sin(dc) - math.sin(la) * math.cos(dc) * math.cos(h))
    return math.degrees(alt), math.degrees(az) % 360

ROUNDS = [
    dict(id='gomera', lat=28.1, lon=-17.6, date=(1492, 9, 8, 5.0), title='8 сентября 1492 года, предрассветная вахта',
         where='Флотилия только что вышла от острова Гомера (Канарские острова) и берёт курс на запад.'),
    dict(id='landfall', lat=24.1, lon=-74.3, date=(1492, 10, 12, 2.0), title='Ночь на 12 октября 1492 года',
         where='Тридцать три дня в открытом океане. До земли остались считанные часы.'),
]
for r in ROUNDS:
    r['lst'] = round(lst(*r['date'][:3], r['date'][3], r['lon']), 3)
    a, z = altaz(*named['polaris'], r['lat'], r['lst'])
    r['polarisAlt'] = round(a, 2); r['polarisAz'] = round(z, 2); r['corr'] = round(a - r['lat'], 2)
    da, dz = altaz(*named['dubhe'], r['lat'], r['lst']); r['dubhe'] = [round(da, 1), round(dz, 1)]
    print(r['id'], 'LST', r['lst'], 'Полярная: высота', r['polarisAlt'], 'азимут', r['polarisAz'], 'поправка', r['corr'], '| Дубхе', r['dubhe'])
json.dump({'epoch': EPOCH, 'stars': [s[:4] for s in stars], 'ids': [s[4] for s in stars], 'lines': lines, 'named': named, 'rounds': ROUNDS},
          open(OUT, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print('звёзд', len(stars), '|', os.path.getsize(OUT) // 1024, 'КБ', '| Полярная 1492:', named['polaris'], 'до полюса', round(90 - named['polaris'][1], 2), '°')
