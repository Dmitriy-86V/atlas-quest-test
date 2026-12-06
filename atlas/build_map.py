# -*- coding: utf-8 -*-
"""Сборка данных «Атласа Альвареса».
Запуск: python3 atlas/build_map.py <папка geojson Natural Earth>
Читает docs/atlas/bank.json, пишет atlas/bank.json и atlas/map.json.

Карта — проекция Natural Earth 1, координаты уже спроецированы и умножены на 10000 (целые числа),
чтобы браузер рисовал без пересчёта. Цели вопросов — точка, линия или область в тех же единицах."""
import json, math, os, sys

NE = sys.argv[1] if len(sys.argv) > 1 else '/home/claude/ne/nev/geojson'
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
K = 10000

def proj(lon, lat):
    l, p = math.radians(lon), math.radians(lat)
    p2 = p * p; p4 = p2 * p2
    x = l * (0.8707 - 0.131979 * p2 + p4 * (-0.013791 + p4 * (0.003971 * p2 - 0.001529 * p4)))
    y = p * (1.007226 + p2 * (0.015085 + p4 * (-0.044475 + 0.028874 * p2 - 0.005916 * p4)))
    return x, -y

def dp(pts, tol):
    """Дуглас — Пекер для списка точек (x, y)."""
    if len(pts) < 3: return pts
    keep = [False] * len(pts); keep[0] = keep[-1] = True; st = [(0, len(pts) - 1)]
    while st:
        a, b = st.pop(); ax, ay = pts[a]; bx, by = pts[b]; dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
        best, bi = -1, -1
        for i in range(a + 1, b):
            px, py = pts[i]
            if L == 0: d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L)); qx, qy = ax + t * dx, ay + t * dy; d = (px - qx) ** 2 + (py - qy) ** 2
            if d > best: best, bi = d, i
        if best > tol * tol: keep[bi] = True; st += [(a, bi), (bi, b)]
    return [p for p, k in zip(pts, keep) if k]

def enc(ring, tol, closed):
    pts = [proj(x, y) for x, y in ring]
    s = dp(pts, tol)
    if closed and len(s) < 4: return None
    out = []
    for x, y in s:
        out += [round(x * K), round(y * K)]
    return out

def polys(geom):
    if geom is None: return []
    if geom['type'] == 'Polygon': return [geom['coordinates']]
    if geom['type'] == 'MultiPolygon': return geom['coordinates']
    return []

def lines(geom):
    if geom is None: return []
    if geom['type'] == 'LineString': return [geom['coordinates']]
    if geom['type'] == 'MultiLineString': return geom['coordinates']
    return []

def enc_poly(geom, tol):
    rings = []
    for poly in polys(geom):
        for r in poly:
            e = enc(r, tol, True)
            if e: rings.append(e)
    return rings

def enc_lines(geom, tol):
    return [e for e in (enc(l, tol, False) for l in lines(geom)) if e and len(e) >= 4]

load = lambda f: json.load(open(os.path.join(NE, f), encoding='utf-8'))['features']

# ---------- основа карты ----------
countries = load('ne_50m_admin_0_countries_lakes.geojson')
base = {'land': [], 'kz': [], 'rivers': [], 'grat': [], 'sphere': None}
for f in countries:
    r = enc_poly(f['geometry'], 0.0012)
    if r: base['land'].append(r)
    if f['properties']['ADM0_A3'] == 'KAZ': base['kz'] = r
for f in load('ne_50m_rivers_lake_centerlines.geojson'):
    if f['properties'].get('featurecla') != 'River': continue
    base['rivers'] += enc_lines(f['geometry'], 0.0015)
# экватор, тропики, полярные круги
for lat in (0, 23.44, -23.44, 66.56, -66.56):
    base['grat'].append([v for lon in range(-180, 181, 5) for v in (round(proj(lon, lat)[0] * K), round(proj(lon, lat)[1] * K))])
edge = [(-180, la) for la in range(-90, 91, 2)] + [(180, la) for la in range(90, -91, -2)]
base['sphere'] = [v for lo, la in edge for v in (round(proj(lo, la)[0] * K), round(proj(lo, la)[1] * K))]

# ---------- справочники для целей ----------
by_country = {}
for f in load('ne_10m_admin_0_countries.geojson'):
    by_country.setdefault(f['properties']['NAME_RU'], []).append(f['geometry'])
regions = {f['properties']['NAME']: f['geometry'] for f in load('ne_10m_geography_regions_polys.geojson')}
marine = {f['properties']['name']: f['geometry'] for f in load('ne_10m_geography_marine_polys.geojson')}
lakes = {}
for f in load('ne_10m_lakes.geojson'):
    lakes.setdefault(f['properties']['name'], []).append(f['geometry'])
rivers = {}
for f in load('ne_10m_rivers_lake_centerlines.geojson'):
    rivers.setdefault(f['properties']['name'], []).append(f['geometry'])
adm1 = {f['properties']['name_ru']: f['geometry'] for f in load('ne_10m_admin_1_states_provinces.geojson') if f['properties']['adm0_a3'] == 'KAZ'}

TOL = 0.0009
def C(*names): return ('pg', [g for n in names for g in by_country[n]])
def R(name): return ('pg', [regions[name]])
def M(name): return ('pg', [marine[name]])
def LK(*names): return ('pg', [g for n in names for g in lakes[n]])
def RV(*names): return ('ln', [g for n in names for g in rivers[n]])
def HAND(*pts): return ('ln', [{'type': 'LineString', 'coordinates': [list(p) for p in pts]}])

# Цель по названию в банке. Линии, которых нет в Natural Earth (течения, малые реки), — вручную, приблизительно.
T = {
    'Германия': C('Германия'), 'Индия': C('Индия'), 'Бельгия': C('Бельгия'), 'Иран': C('Иран'), 'Эфиопия': C('Эфиопия'),
    'Индонезия': C('Индонезия'), 'Эстония': C('Эстония'), 'Парагвай': C('Парагвай'), 'Мадагаскар': C('Мадагаскар'),
    'Малайзия': C('Малайзия'), 'Великобритания': C('Великобритания'), 'Испания': C('Испания'), 'Швеция': C('Швеция'),
    'Россия': C('Россия'), 'Грузия': C('Грузия'), 'Сенегал': C('Сенегал'), 'Бангладеш': C('Бангладеш'), 'Норвегия': C('Норвегия'),
    'Новая Зеландия': C('Новая Зеландия'), 'Туркменистан': C('Туркмения'),
    'Пиренейский полуостров': C('Испания', 'Португалия', 'Андорра'), 'Апеннинский полуостров': C('Италия', 'Сан-Марино', 'Ватикан'),
    'Африка': R('AFRICA'), 'Кавказ': R('CAUCASUS MTS.'), 'Западно-Сибирская равнина': R('WESTERN SIBERIAN PLAIN'),
    'Скандинавский полуостров': R('SCANDINAVIA'), 'Сахель': R('SAHEL'), 'Казахская степь': R('KAZAKH STEPPE'),
    'Атакама': R('DESIERTO DE ATACAMA'), 'Руб-эль-Хали': R('RUB’ AL KHALI'), 'Пантанал': R('PANTANAL'),
    'Кызылординская область': ('pg', [adm1['Кызылординская область']]),
    'Саргассово море': M('Sargasso Sea'), 'Адриатическое море': M('Adriatic Sea'), 'Гибралтарский пролив': M('Strait of Gibraltar'),
    'Босфор': M('Bosporus'), 'Ла-Манш': M('English Channel'), 'Каспийское море': M('Caspian Sea'),
    'Балхаш': LK('Lake Balkhash'), 'Зайсан': LK('Lake Zaysan'), 'Иссык-Куль': LK('Issyk-Kul'), 'Ладожское озеро': LK('Lake Ladoga'),
    'Озеро Виктория': LK('Lake Victoria'), 'Онтарио': LK('Lake Ontario'), 'Маркаколь': LK('Marqakol'),
    'Аральское море': LK('North Aral Sea', 'South Aral Sea'),
    'Река Или': RV('Ile'), 'Река Конго': RV('Congo'), 'Рио-Гранде': RV('Rio Grande'), 'Тибр': RV('Tevere'), 'Волга': RV('Volga'),
    'Дунай': RV('Danube'), 'Рейн': RV('Rhein', 'Rhine'), 'Иртыш': RV('Irtysh', 'Ertis'), 'Сырдарья': RV('Syr  Darya'),
    'Река Шу': HAND((75.74, 42.22), (75.6, 42.55), (75.3, 42.82), (74.6, 42.95), (74.0, 43.3), (73.7, 43.65), (73.0, 44.1), (72.0, 44.6), (71.0, 44.85), (69.5, 45.0), (67.72, 44.98)),
    'Река Шидерты': HAND((74.9, 49.6), (75.1, 50.4), (74.9, 51.2), (74.7, 51.9), (74.4, 52.65)),
    'Река Жем (Эмба)': HAND((58.6, 48.9), (58.0, 48.6), (57.0, 48.2), (56.0, 47.7), (55.0, 47.3), (54.0, 46.95), (53.35, 46.6)),
    'Бенгельское течение': HAND((18.0, -34.0), (15.5, -29.0), (13.0, -23.0), (11.5, -17.0), (9.5, -12.0)),
    'Лабрадорское течение': HAND((-62.0, 63.0), (-58.0, 58.5), (-54.0, 54.0), (-51.5, 49.5), (-50.0, 45.0)),
    'Северо-Атлантическое течение': HAND((-50.0, 42.0), (-38.0, 47.0), (-25.0, 51.0), (-12.0, 56.0), (-2.0, 61.0), (8.0, 66.0), (18.0, 70.5)),
}
# Приблизительные цели без готового контура — точка с радиусом, км.
PT = {
    'Заилийский Алатау': (43.05, 77.1, 70), 'Жетысуский Алатау': (45.2, 80.0, 130),
    'Жетысуская область': (45.02, 78.37, 180),
}
APPROX = {'Река Шу', 'Река Шидерты', 'Река Жем (Эмба)', 'Бенгельское течение', 'Лабрадорское течение', 'Северо-Атлантическое течение',
          'Заилийский Алатау', 'Жетысуский Алатау', 'Жетысуская область'}

def radius(name):
    n = name.lower()
    if any(w in n for w in ('пролив', 'море')): return 120
    if any(w in n for w in ('вулкан', 'фудзи', 'этна', 'ньирагонго', 'хан-тенгри', 'монблан', 'чогори', 'водопад', 'проход', 'впадина', 'каньон', 'гэс')): return 70
    return 90

bank = json.load(open(os.path.join(ROOT, 'docs', 'atlas', 'bank.json'), encoding='utf-8'))
targets, missing = {}, []
for q in bank['questions']:
    m = q['map']
    if not m: continue
    name = m['name']
    key = name if name in T else name.replace('Озеро ', 'Озеро ')
    if name in T:
        kind, geoms = T[name]
        if kind == 'pg': g = [r for gg in geoms for r in enc_poly(gg, TOL)]
        else: g = [l for gg in geoms for l in enc_lines(gg, TOL)]
        if g:
            targets[q['id']] = {'k': kind, 'g': g, 'n': name, 'ap': name in APPROX}
        else:  # объект слишком мал для контура (узкий пролив) — точка в его центре
            pts = [p for gg in geoms for poly in polys(gg) for p in poly[0]]
            x, y = proj(sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts))
            targets[q['id']] = {'k': 'pt', 'g': [round(x * K), round(y * K)], 'r': 60, 'n': name, 'ap': False}
    elif name in PT:
        la, lo, r = PT[name]; x, y = proj(lo, la)
        targets[q['id']] = {'k': 'pt', 'g': [round(x * K), round(y * K)], 'r': r, 'n': name, 'ap': True}
    elif m.get('lat') is not None:
        x, y = proj(m['lon'], m['lat'])
        targets[q['id']] = {'k': 'pt', 'g': [round(x * K), round(y * K)], 'r': radius(name), 'n': name, 'ap': False}
    else:
        missing.append((q['id'], name))
    if q['id'] in targets and not targets[q['id']]['g']: missing.append((q['id'], name + ' (пусто)'))

if missing:
    print('НЕТ ГЕОМЕТРИИ:', missing); sys.exit(1)

out = os.path.join(ROOT, 'atlas')
json.dump({'base': base, 'targets': targets}, open(os.path.join(out, 'map.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
json.dump(bank, open(os.path.join(out, 'bank.json'), 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
n = lambda a: sum(len(x) for x in a) // 2
print('страны: колец', sum(len(c) for c in base['land']), 'точек', sum(n(c) for c in base['land']), '| реки', len(base['rivers']), 'точек', n(base['rivers']))
print('целей', len(targets), '| map.json', os.path.getsize(os.path.join(out, 'map.json')) // 1024, 'КБ')
