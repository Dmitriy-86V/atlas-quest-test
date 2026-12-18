// Автопроверки мини-игры «Широта по Полярной звезде» (polar.html).
// Запуск: node tests/polar.mjs <engine>   (engine: chrome | webkit | firefox | chromium)
// Проверяем: данные неба (1492 год, раунды), загрузку без ошибок, все шаги двух замеров с ошибками и верными ответами,
// реакцию на промахи, перетаскивание квадранта, плавность вращающегося неба.
import { chromium, webkit, firefox } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = process.argv[2] || 'chrome';
const BASE = process.env.BASE || 'http://127.0.0.1:8080/';
const OUT = path.resolve('out', 'polar-' + ENGINE);
fs.mkdirSync(OUT, { recursive: true });
const BUDGET = { chrome: 30, chromium: 30, webkit: 20, firefox: 20 }[ENGINE];
const PROFILES = ENGINE === 'webkit' ? [{ w: 844, h: 390, mobile: true, name: 'iPhone-альбом' }, { w: 390, h: 844, mobile: true, name: 'iPhone-портрет' }]
  : ENGINE === 'firefox' ? [{ w: 1366, h: 768, mobile: false, name: 'ноутбук' }]
  : [{ w: 915, h: 412, mobile: true, name: 'телефон-альбом' }, { w: 412, h: 915, mobile: true, name: 'телефон-портрет' }, { w: 1366, h: 768, mobile: false, name: 'ноутбук' }];

const browserType = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium;
const browser = await browserType.launch(ENGINE === 'chrome' ? { channel: 'chrome' } : {});
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log((pass ? '✓ ' : '✗ ') + name + (info ? ' — ' + info : '')); };
async function press(p, sel) { // тестовый Safari иногда не прокручивает к кнопке — тогда нажимаем программно
  try { await p.locator(sel).first().scrollIntoViewIfNeeded({ timeout: 3000 }); await p.locator(sel).first().click({ timeout: 5000 }); }
  catch (e) { await p.evaluate(q => document.querySelector(q).click(), sel); console.log(`  предупреждение: ${sel} нажата программно`); }
}

// ---------- данные ----------
{
  const d = JSON.parse(fs.readFileSync('polar/sky.json', 'utf8'));
  ok('данные: звёзд в каталоге достаточно', d.stars.length > 1500, String(d.stars.length));
  ok('данные: Полярная в 1492 году в ~3,5° от полюса', Math.abs(90 - d.named.polaris[1] - 3.46) < 0.1, (90 - d.named.polaris[1]).toFixed(2) + '°');
  for (const r of d.rounds) {
    ok(`данные: ${r.id} — Полярная над горизонтом на севере`, r.polarisAlt > 15 && (r.polarisAz > 350 || r.polarisAz < 10), `высота ${r.polarisAlt}, азимут ${r.polarisAz}`);
    ok(`данные: ${r.id} — высота минус поправка = широта (±1°)`, Math.abs(Math.round(r.polarisAlt) - Math.round(r.corr) - r.lat) <= 1, `${r.polarisAlt} − ${r.corr} → ${r.lat}`);
    ok(`данные: ${r.id} — ковш Большой Медведицы виден`, r.dubhe[0] > 10, `Дубхе на высоте ${r.dubhe[0]}°`);
  }
}

for (const pr of PROFILES) {
  const ctx = await browser.newContext({ viewport: { width: pr.w, height: pr.h }, isMobile: pr.mobile && ENGINE !== 'firefox', hasTouch: pr.mobile && ENGINE !== 'firefox' });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource|downloadable font/.test(m.text())) errs.push(m.text()); });
  await p.goto(BASE + 'polar.html'); await p.waitForFunction(() => window.__polar && window.__polar.R, null, { timeout: 30000 });
  await p.waitForFunction(() => [...document.images].length >= 0 && performance.now() > 1500);
  const imgs = await p.evaluate(() => Promise.all(['img/polar-deck.webp', 'img/polar-quadrant.webp'].map(src => new Promise(r => { const i = new Image(); i.onload = () => r(i.naturalWidth); i.onerror = () => r(0); i.src = src; }))));
  ok(`${pr.name}: картинки палубы и квадранта загружаются`, imgs.every(w => w > 0), imgs.join(', '));
  await p.screenshot({ path: path.join(OUT, `1-небо-${pr.name}.png`) });

  for (let round = 0; round < 2; round++) {
    const tag = `${pr.name}, замер ${round + 1}`;
    // 1. найти Полярную: подсказка, потом мимо (яркая звезда далеко от неё), потом в цель
    await press(p, '#hint'); await p.waitForTimeout(2600);   // с подсказкой небо замирает — касания точнее
    if (round === 0) await p.screenshot({ path: path.join(OUT, `2-подсказка-${pr.name}.png`) });
    const wrong = await p.evaluate(() => { const P = window.__polar, pc = P.polarisClient(), m = P.mag; let best = null;
      for (let i = 0; i < P.nStars; i++) { if (m[i] > 2.5) continue; const c = P.starClient(i); if (!c) continue; const d = Math.hypot(c[0] - pc[0], c[1] - pc[1]);
        const el = document.elementFromPoint(c[0], c[1]); if (d > 120 && el && el.id === 'cv' && (!best || m[i] < best.m)) best = { c, m: m[i] }; } return best && best.c; });
    if (wrong) { await p.mouse.click(wrong[0], wrong[1]); const tx = await p.textContent("#say"); ok(`${tag}: касание другой звезды — показан её путь`, /дорожку/.test(tx), /дорожку/.test(tx) ? "" : tx + " " + JSON.stringify(wrong)); }
    const pc = await p.evaluate(() => window.__polar.polarisClient());
    const visible = pc && await p.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); return el && el.id === 'cv'; }, pc);
    ok(`${tag}: Полярная видна на экране и не закрыта панелью`, !!visible, JSON.stringify(pc));
    if (!visible) break;
    await p.mouse.click(pc[0], pc[1]); await p.waitForTimeout(300);
    ok(`${tag}: Полярная найдена`, await p.evaluate(() => window.__polar.ph) === 'aim');
    // 2. навести квадрант: рано нажать «Замерить» — подсказка; перетаскивание меняет высоту визира
    await press(p, '#meas'); ok(`${tag}: замер мимо звезды не засчитан`, /не в визире/.test(await p.textContent('#panel')));
    const h0 = await p.evaluate(() => window.__polar.H), cb = await p.locator('#cv').boundingBox();
    const sx = cb.x + cb.width * .45, sy = cb.y + cb.height * .5;
    await p.mouse.move(sx, sy); await p.mouse.down(); await p.mouse.move(sx, sy - 40, { steps: 6 }); await p.mouse.up();
    const h1 = await p.evaluate(() => window.__polar.H);
    ok(`${tag}: движение пальцем вверх поднимает визир`, h1 > h0 + 1, `${h0.toFixed(1)}° → ${h1.toFixed(1)}°`);
    await p.evaluate(() => { window.__polar.H = window.__polar.R.polarisAlt + 0.4; });
    await p.waitForTimeout(200); if (round === 0) await p.screenshot({ path: path.join(OUT, `3-квадрант-${pr.name}.png`) });
    await press(p, '#meas');
    ok(`${tag}: замер засчитан`, await p.evaluate(() => window.__polar.ph) === 'read');
    // 3. прочитать шкалу
    const reading = await p.evaluate(() => Math.round(window.__polar.H));
    await p.waitForTimeout(200); if (round === 0) await p.screenshot({ path: path.join(OUT, `4-шкала-${pr.name}.png`) });
    await press(p, `[data-v="${reading + 5}"]`);
    ok(`${tag}: неверное число на шкале — подсказка`, /деления/.test(await p.textContent('#panel')));
    await press(p, `[data-v="${reading}"]`);
    // 4. поправка по Стражам
    const corr = await p.evaluate(() => Math.round(window.__polar.R.corr)), lat = reading - corr;
    await press(p, `[data-v="${reading + corr}"]`);
    ok(`${tag}: поправку прибавили — подсказка «вычесть»`, /вычесть/.test(await p.textContent('#panel')));
    await press(p, `[data-v="${lat}"]`);
    await p.waitForSelector('#mp'); await p.waitForTimeout(1200);
    // 5. карта
    await p.locator('#mp').scrollIntoViewIfNeeded().catch(() => {});
    const mb = await p.locator('#mp').boundingBox();
    const yWrong = await p.evaluate(l => window.__polar.latY(l), lat + 9);
    await p.mouse.click(mb.x + mb.width * .6, yWrong);
    ok(`${tag}: неверная широта на карте — подсказка`, /Нам нужно/.test(await p.textContent('#panel')));
    if (round === 0) await p.screenshot({ path: path.join(OUT, `5-карта-${pr.name}.png`) });
    const yOk = await p.evaluate(l => window.__polar.latY(l), lat);
    await p.mouse.click(mb.x + mb.width * .6, yOk);
    ok(`${tag}: широта отмечена, справка`, await p.evaluate(() => window.__polar.ph) === 'done' && /северной широты/.test(await p.textContent('#panel')), `широта ${lat}°`);
    await press(p, '#nx');
  }
  ok(`${pr.name}: итог «Широта по Полярной звезде»`, /Высота Полярной над горизонтом равна широте/.test(await p.textContent('#panel')));
  await p.screenshot({ path: path.join(OUT, `6-итог-${pr.name}.png`) });

  // плавность: вращающееся небо со всеми звёздами
  await press(p, '#again'); await p.waitForTimeout(500);
  const perf = await p.evaluate(() => new Promise(done => { const fr = []; let last = performance.now(); const t0 = last;
    const f = now => { fr.push(now - last); last = now; if (now - t0 < 4000) requestAnimationFrame(f); else { fr.sort((a, b) => a - b); done({ fps: fr.length / 4, p95: fr[Math.floor(fr.length * .95)], longest: fr[fr.length - 1] }); } };
    requestAnimationFrame(f); }));
  ok(`${pr.name}: небо вращается плавно`, perf.fps >= BUDGET, `${perf.fps.toFixed(1)} к/с, 95% кадров быстрее ${perf.p95.toFixed(0)} мс, самый долгий ${perf.longest.toFixed(0)} мс`);
  ok(`${pr.name}: без ошибок на странице`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\nПРОВАЛЕНО проверок: ${failed}` : '\nВсе проверки пройдены');
process.exit(failed ? 1 : 0);
