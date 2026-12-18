// Автопроверки «Атласа Альвареса» (atlas.html).
// Запуск: node tests/atlas.mjs <engine>   (engine: chrome | webkit | firefox | chromium)
// Проверяем: данные (у каждого вопроса с картой есть цель, ответы в пределах вариантов), страница без ошибок,
// тренировка проходится целиком (ответ → промах → попадание → справка), олимпиада (30 вопросов, разбор, «показать на карте»),
// плавность карты при приближении и перетаскивании.
import { chromium, webkit, firefox } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = process.argv[2] || 'chrome';
const BASE = process.env.BASE || 'http://127.0.0.1:8080/';
const OUT = path.resolve('out', 'atlas-' + ENGINE);
fs.mkdirSync(OUT, { recursive: true });
const BUDGET = { chrome: 30, chromium: 30, webkit: 20, firefox: 20 }[ENGINE];
const PROFILES = ENGINE === 'webkit' ? [{ w: 390, h: 844, mobile: true, name: 'iPhone-портрет' }, { w: 844, h: 390, mobile: true, name: 'iPhone-альбом' }]
  : ENGINE === 'firefox' ? [{ w: 1366, h: 768, mobile: false, name: 'ноутбук' }]
  : [{ w: 412, h: 915, mobile: true, name: 'телефон-портрет' }, { w: 915, h: 412, mobile: true, name: 'телефон-альбом' }, { w: 1366, h: 768, mobile: false, name: 'ноутбук' }];

const browserType = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium;
const browser = await browserType.launch(ENGINE === 'chrome' ? { channel: 'chrome' } : {});
let failed = 0;
const ok = (name, pass, info) => { if (!pass) failed++; console.log((pass ? '✓ ' : '✗ ') + name + (info ? ' — ' + info : '')); };
// Тестовый Safari (WebKit в режиме телефона) иногда не прокручивает страницу к кнопке — тогда нажимаем программно, как в основных автотестах.
async function press(p, sel) {
  try { await p.locator(sel).scrollIntoViewIfNeeded({ timeout: 4000 }); await p.click(sel, { timeout: 6000 }); }
  catch (e) { await p.evaluate(q => { const b = document.querySelector(q); b.scrollIntoView({ block: 'center' }); b.click(); }, sel); console.log(`  предупреждение: ${sel} нажата программно (тестовый Safari не прокрутил к ней)`); }
}

// ---------- данные ----------
{
  const bank = JSON.parse(fs.readFileSync('atlas/bank.json', 'utf8')), map = JSON.parse(fs.readFileSync('atlas/map.json', 'utf8'));
  const Q = bank.questions;
  const noTarget = Q.filter(q => q.map && !map.targets[q.id]).map(q => q.id);
  ok('данные: у каждого вопроса с картой есть цель', noTarget.length === 0, noTarget.join(', '));
  const badQ = Q.filter(q => q.opts.length !== 5 || q.a < 0 || q.a > 4 || !q.facts.length || ![1, 2, 3].includes(q.lvl)).map(q => q.id);
  ok('данные: 5 вариантов, ответ в пределах, есть справка', badQ.length === 0, badQ.join(', '));
  const ids = new Set(Q.map(q => q.id)); ok('данные: номера вопросов не повторяются', ids.size === Q.length);
  const short = ['c1','c2','c3','c4','c5','c6','c7','c8'].filter(c => Q.filter(q => q.ch === c).length + Q.filter(q => !q.ch).length < 10);
  ok('данные: на каждую страницу главы набирается 10 вопросов', short.length === 0, short.join(', '));
  ok('данные: глава указана правильно', Q.every(q => q.ch === undefined || q.ch === null || /^c[1-8]$/.test(q.ch)));
  ok('данные: на олимпиаду хватает вопросов (15/10/5)', [1, 2, 3].every((l, i) => Q.filter(q => q.lvl === l).length >= [15, 10, 5][i]));
}

for (const pr of PROFILES) {
  const ctx = await browser.newContext({ viewport: { width: pr.w, height: pr.h }, isMobile: pr.mobile && ENGINE !== 'firefox', hasTouch: pr.mobile && ENGINE !== 'firefox' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource|downloadable font/.test(m.text())) errs.push(m.text()); });
  await p.goto(BASE + 'atlas.html', { waitUntil: 'load' });
  await p.waitForFunction(() => window.__atlas && window.__atlas.ready, null, { timeout: 30000 });
  ok(`${pr.name}: атлас загрузился`, await p.isVisible('#goTrain'));
  await p.screenshot({ path: path.join(OUT, `1-меню-${pr.name}.png`) });

  // все цели находятся касанием в свою точку (проверка геометрии и логики попадания) — один раз, на первом профиле
  if (pr === PROFILES[0]) {
    await press(p, '#goTrain');
    const bad = await p.evaluate(() => { const A = window.__atlas, out = [];
      for (const id in A.MAP.targets) { A.focus(id); const t = A.MAP.targets[id], [x, y] = t.lp; if (!A.judge(t, x, y).ok) out.push(id); }
      return out; });
    ok(`${pr.name}: каждая цель засчитывается при касании в неё`, bad.length === 0, bad.join(', '));
    const far = await p.evaluate(() => { const A = window.__atlas, out = [];
      for (const id in A.MAP.targets) { A.focus(id); const t = A.MAP.targets[id], b = t.bb, x = b[2] + 0.6, y = b[1]; if (A.judge(t, x, y).ok) out.push(id); }
      return out; });
    ok(`${pr.name}: касание далеко от цели не засчитывается`, far.length === 0, far.join(', '));
    await p.goto(BASE + 'atlas.html'); await p.waitForFunction(() => window.__atlas && window.__atlas.ready);
  }

  // ---------- тренировка ----------
  await press(p, '#goTrain');
  let mapDone = 0, missDone = false, expected = 0;
  for (let i = 0; i < 10; i++) {
    const q = await p.evaluate(() => { const g = window.__atlas.G; return { id: g.q.id, a: g.q.a, lvl: g.q.lvl, map: !!window.__atlas.MAP.targets[g.q.id] }; });
    // в половине вопросов отвечаем неверно — проверяем показ правильного ответа
    const pick = i % 2 ? (q.a + 1) % 5 : q.a;
    await p.click(`.opt[data-i="${pick}"]`);
    if (pick === q.a) expected += q.lvl;
    else ok(`${pr.name}: при ошибке подсвечен верный ответ`, await p.isVisible(`.opt.r[data-i="${q.a}"]`));
    if (q.map) {
      const cr = await p.locator('#cv').boundingBox();
      if (!missDone) { // нарочно мимо
        await p.evaluate(() => window.__atlas.focus(window.__atlas.G.q.id));
        await p.mouse.click(cr.x + 4, cr.y + cr.height - 4);
        ok(`${pr.name}: промах на карте — подсказка, попытка не сгорела`, /Мимо/.test(await p.textContent('#aimsay')) && await p.isVisible('#giveup'));
        missDone = true;
      }
      await p.evaluate(() => window.__atlas.focus(window.__atlas.G.q.id));
      await p.waitForTimeout(50);
      const [sx, sy] = await p.evaluate(() => window.__atlas.targetScreen(window.__atlas.G.q.id));
      await p.mouse.click(cr.x + sx, cr.y + sy);
      const found = /Нашёл/.test(await p.textContent('#aimsay'));
      if (!found) ok(`${pr.name}: попадание в цель ${q.id}`, false, await p.textContent('#aimsay'));
      else { mapDone++; expected++; }
      if (i === 0 || mapDone === 1) await p.screenshot({ path: path.join(OUT, `2-карта-${pr.name}.png`) });
    }
    ok(`${pr.name}: справка после вопроса ${i + 1}`, await p.isVisible('.facts'), null);
    await p.click('#next');
  }
  const res = await p.textContent('#resbox');
  const got = +(res.match(/(\d+)\s*из\s*\d+\s*баллов/) || [])[1];
  ok(`${pr.name}: тренировка завершена, баллы посчитаны верно`, /Тренировка окончена/.test(res) && got === expected, `ожидалось ${expected}, на экране ${got}, найдено на карте ${mapDone}`);
  await p.screenshot({ path: path.join(OUT, `3-итоги-${pr.name}.png`), fullPage: ENGINE !== 'webkit' }); // в WebKit снимок во всю длину сбивает прокрутку

  // ---------- олимпиада ----------
  await press(p, '#menu'); await press(p, '#goOlymp');
  ok(`${pr.name}: олимпиада — таймер идёт`, /⏱ 4[45]:/.test(await p.textContent('#timer')));
  const lv = await p.evaluate(() => window.__atlas.G.list.map(q => q.lvl).join(''));
  ok(`${pr.name}: олимпиада — 30 вопросов 15/10/5`, lv === '1'.repeat(15) + '2'.repeat(10) + '3'.repeat(5));
  let oexp = 0;
  for (let i = 0; i < 30; i++) {
    const q = await p.evaluate(() => ({ a: window.__atlas.G.q.a, lvl: window.__atlas.G.q.lvl }));
    if (i % 7 === 3) { await p.click('#skip'); continue; }
    const pick = i % 3 ? q.a : (q.a + 2) % 5; if (pick === q.a) oexp += q.lvl;
    await p.click(`.opt[data-i="${pick}"]`); await p.click('#next');
  }
  const ores = await p.textContent('#resbox'), og = +(ores.match(/(\d+)\s*из\s*50\s*баллов/) || [])[1];
  ok(`${pr.name}: олимпиада — итог из 50 баллов посчитан верно`, og === oexp, `ожидалось ${oexp}, на экране ${og}`);
  const showBtn = p.locator('[data-show]').first();
  if (await showBtn.count()) {
    await press(p, '[data-show]'); await p.waitForTimeout(900);
    ok(`${pr.name}: «Показать на карте» из разбора`, await p.isVisible('#cv') && await p.isVisible('#back'));
    await p.screenshot({ path: path.join(OUT, `4-разбор-на-карте-${pr.name}.png`) });
    await press(p, '#back');
  }

  // ---------- плавность карты ----------
  await press(p, '#menu'); await press(p, '#goTrain');
  const cr = await p.locator('#cv').boundingBox();
  if (cr && cr.height > 50) {
    const perf = await p.evaluate(() => new Promise(done => {
      const fr = []; let last = performance.now(); const t0 = last, cv = document.getElementById('cv'), r = cv.getBoundingClientRect();
      const f = now => { fr.push(now - last); last = now; const k = (now - t0) / 4000;
        cv.dispatchEvent(new WheelEvent('wheel', { deltaY: Math.sin(k * 12) * 40, clientX: r.left + r.width * (.3 + .4 * k), clientY: r.top + r.height / 2, bubbles: true, cancelable: true }));
        if (now - t0 < 4000) requestAnimationFrame(f); else { fr.sort((a, b) => a - b); done({ fps: fr.length / 4, p95: fr[Math.floor(fr.length * .95)], longest: fr[fr.length - 1] }); } };
      requestAnimationFrame(f); }));
    ok(`${pr.name}: карта плавная при приближении`, perf.fps >= BUDGET, `${perf.fps.toFixed(1)} к/с, 95% кадров быстрее ${perf.p95.toFixed(0)} мс, самый долгий ${perf.longest.toFixed(0)} мс`);
  }
  ok(`${pr.name}: без ошибок на странице`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}
// ---------- страницы глав и связь с игрой ----------
{
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 768 } });
  const p = await ctx.newPage(); const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  // атлас открыт по ссылке без игры: страница главы 3 стартует сразу, вопросы — главы 3 или общие
  await p.goto(BASE + 'atlas.html#c3'); await p.waitForFunction(() => window.__atlas && window.__atlas.ready);
  await p.waitForFunction(() => window.__atlas.G && window.__atlas.G.page === 'c3', null, { timeout: 5000 }).catch(() => {});
  const pg = await p.evaluate(() => { const G = window.__atlas.G; return G && { page: G.page, n: G.list.length, bad: G.list.filter(q => q.ch && q.ch !== 'c3').length, own: G.list.filter(q => q.ch === 'c3').length, ttl: document.getElementById('ttl').textContent }; });
  ok('страница главы: ссылка atlas.html#c3 открывает страницу главы 3', pg && pg.page === 'c3' && pg.n === 10 && pg.bad === 0 && /Глава 3/.test(pg.ttl), JSON.stringify(pg));
  for (let i = 0; i < 10; i++) {
    const a = await p.evaluate(() => window.__atlas.G.q.a); await p.click(`.opt[data-i="${a}"]`);
    if (await p.isVisible('#giveup')) await p.click('#giveup');
    await p.click('#next');
  }
  ok('страница главы: итог «Страница атласа пройдена»', /Страница атласа пройдена/.test(await p.textContent('#resbox')));
  await press(p, '#menu');
  ok('страница главы: лучший итог виден в меню', /лучший итог: \d+ из \d+/.test(await p.textContent('#pages')));
  // в игре пройдена только глава 1: открыты страницы 1–2, остальные закрыты; ссылка на закрытую не открывает её
  await p.evaluate(() => localStorage.setItem('atlasQuest_v1', JSON.stringify({ introSeen: true, player: { name: 'Тест', ship: 'Чайка', color: 'red' }, gold: 0,
    ch: { c1: { done: true, idx: 0, answers: {} } }, journal: [], revealed: [], seenVer: '1.19' })));
  await p.goto(BASE + 'atlas.html'); await p.waitForFunction(() => window.__atlas && window.__atlas.ready);
  const btns = await p.evaluate(() => [...document.querySelectorAll('#pages [data-page]')].map(b => b.dataset.page).join(','));
  ok('страницы глав открываются вместе с главами игры', btns === 'c1,c2', btns);
  await p.goto(BASE + 'atlas.html#c5'); await p.waitForFunction(() => window.__atlas && window.__atlas.ready); await p.waitForTimeout(300);
  ok('закрытая страница по ссылке не открывается', await p.evaluate(() => !window.__atlas.G) && await p.isVisible('#home'));
  // порт в игре: у открытых глав есть ссылка на страницу атласа, есть карточка «Атлас Альвареса»
  await p.goto(BASE + 'index.html'); await p.waitForSelector('#go'); await p.click('#go');
  await p.waitForSelector('.chapter', { timeout: 15000 });
  const hub = await p.evaluate(() => ({ links: [...document.querySelectorAll('a.atl')].map(a => a.getAttribute('href')).join(','), card: !!document.querySelector('.atlascard a[href="atlas.html"]'),
    best: (document.querySelector('a.atl[href="atlas.html#c3"]') || {}).textContent || '' }));
  ok('игра: в порту ссылки на страницы атласа у открытых глав', hub.links === 'atlas.html#c1,atlas.html#c2', hub.links);
  ok('игра: в порту карточка «Атлас Альвареса»', hub.card);
  for (const sel of ['#cineTap', '#curtain']) if (await p.isVisible(sel).catch(() => false)) { await p.click(sel).catch(() => {}); await p.waitForTimeout(800); }
  await p.evaluate(() => document.querySelector('a.atl').scrollIntoView({ block: 'start' })); await p.waitForTimeout(400);
  await p.screenshot({ path: path.join(OUT, '5-порт-игры.png') });
  ok('страницы глав и порт: без ошибок на странице', errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}
await browser.close();
console.log(failed ? `\nПРОВАЛЕНО проверок: ${failed}` : '\nВсе проверки пройдены');
process.exit(failed ? 1 : 0);
