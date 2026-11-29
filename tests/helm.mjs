// Автопроверки мини-игры «Штурман» (helm.html).
// Запуск: node tests/helm.mjs <engine>   (engine: chrome | webkit | firefox)
// Проверяем: страница без ошибок, игра запускается, плавность (время кадра),
// а в Chrome ещё и логику лабиринта: все три пути проходимы, обхода через стенки нет, напролом — удары.
import { chromium, webkit, firefox } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const ENGINE = process.argv[2] || 'chrome';
const BASE = process.env.BASE || 'http://127.0.0.1:8080/';
const OUT = path.resolve('out', ENGINE);
fs.mkdirSync(OUT, { recursive: true });

/* Пороги плавности. На серверах GitHub нет видеокарты, всё рисуется программно,
   поэтому пороги ниже, чем на телефоне: если тут проходим — на телефоне с видеокартой запас большой. */
const BUDGET = { chrome: { fps: 24, longest: 250 }, webkit: { fps: 15, longest: 400 }, firefox: { fps: 15, longest: 400 } }[ENGINE];
const PROFILES = ENGINE === 'chrome'
  ? [{ w: 915, h: 412, mobile: true, name: 'телефон' }, { w: 1366, h: 768, mobile: false, name: 'ноутбук' }]
  : ENGINE === 'webkit' ? [{ w: 844, h: 390, mobile: true, name: 'iPhone' }] : [{ w: 1366, h: 768, mobile: false, name: 'ноутбук' }];

const browserType = ENGINE === 'webkit' ? webkit : ENGINE === 'firefox' ? firefox : chromium;
const launchOpts = ENGINE === 'chrome' ? { channel: 'chrome', args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader'] } : {};
const browser = await browserType.launch(launchOpts);
const res = { engine: ENGINE, checks: [], failed: 0 };
const ok = (name, pass, info) => { res.checks.push({ name, pass, info }); if (!pass) res.failed++; console.log((pass ? '✓ ' : '✗ ') + name + (info ? ' — ' + info : '')); };

for (const pr of PROFILES) {
  const ctx = await browser.newContext({ viewport: { width: pr.w, height: pr.h }, isMobile: pr.mobile && ENGINE !== 'firefox', hasTouch: pr.mobile && ENGINE !== 'firefox' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/favicon|ERR_|Failed to load resource/.test(m.text())) errs.push(m.text()); });
  await p.goto(BASE + 'helm.html', { waitUntil: 'load' });
  await p.waitForTimeout(1500);
  await p.click('#go');
  await p.waitForTimeout(1500);
  ok(`${pr.name}: игра запустилась`, await p.evaluate(() => running && !!st && st.obs.length > 100));
  // автопилот по среднему пути, чтобы в кадре были рифы
  await p.evaluate(() => {
    const P = CH[1].p; let wi = 1; window.hit = () => { st.inv = 1; };
    window._ap = setInterval(() => { if (!st || st.done) return; const t = P[Math.min(wi, P.length - 1)]; if (Math.hypot(t[0] - st.px, t[1] - st.pz) < 25) wi++;
      const d = wrapA(Math.atan2(t[0] - st.px, t[1] - st.pz) - st.h); keys.r = d > .03 ? 1 : 0; keys.l = d < -.03 ? 1 : 0; }, 40);
  });
  await p.waitForTimeout(2500); // разгон: качество успевает подстроиться
  const perf = await p.evaluate(() => new Promise(done => {
    const fr = []; let last = performance.now(); const t0 = last;
    const f = now => { fr.push(now - last); last = now; if (now - t0 < 6000) requestAnimationFrame(f); else {
      fr.sort((a, b) => a - b); done({ fps: fr.length / 6, p95: fr[Math.floor(fr.length * .95)], longest: fr[fr.length - 1], q: Q.lv, gl: !!GLP }); } };
    requestAnimationFrame(f);
  }));
  ok(`${pr.name}: плавность`, perf.fps >= BUDGET.fps && perf.longest <= BUDGET.longest,
    `${perf.fps.toFixed(1)} к/с, 95% кадров быстрее ${perf.p95.toFixed(0)} мс, самый долгий ${perf.longest.toFixed(0)} мс, качество ${perf.q}, вода ${perf.gl ? 'WebGL' : 'картинка'}`);
  await p.screenshot({ path: path.join(OUT, `helm-${pr.name}.png`) });
  ok(`${pr.name}: без ошибок на странице`, errs.length === 0, errs.slice(0, 3).join(' | '));
  await ctx.close();
}

if (ENGINE === 'chrome') {
  const p = await browser.newPage();
  await p.goto(BASE + 'helm.html'); await p.waitForTimeout(1000);
  const logic = await p.evaluate(() => {
    window.toast = () => {}; window.tip = () => {}; window.sfx = () => {};
    const out = { paths: [], leaks: [], straight: 0 };
    // автопилот «следуй по линии фарватера»: ближайшая точка на линии + 35 м вперёд по ней
    const drive = (P) => { let hits = 0; window.hit = () => { hits++; st.inv = 1; };
      const segL = []; let tot = 0; for (let i = 0; i < P.length - 1; i++) { const L = Math.hypot(P[i + 1][0] - P[i][0], P[i + 1][1] - P[i][1]); segL.push(L); tot += L; }
      const at = s => { for (let i = 0; i < segL.length; i++) { if (s <= segL[i]) { const t = s / segL[i]; return [P[i][0] + (P[i + 1][0] - P[i][0]) * t, P[i][1] + (P[i + 1][1] - P[i][1]) * t]; } s -= segL[i]; } return P[P.length - 1]; };
      let sCur = 0;
      for (let i = 0; i < 9000 && !st.done; i++) {
        let best = 1e9; for (let s = Math.max(0, sCur - 20); s <= Math.min(tot, sCur + 60); s += 2) { const q = at(s), d = Math.hypot(q[0] - st.px, q[1] - st.pz); if (d < best) { best = d; sCur = s; } }
        const t = at(Math.min(tot, sCur + 35)); const d = wrapA(Math.atan2(t[0] - st.px, t[1] - st.pz) - st.h); keys.r = d > .02 ? 1 : 0; keys.l = d < -.02 ? 1 : 0; step(1 / 30); }
      return { hits, done: st.done }; };
    for (let run = 0; run < 5; run++) {
      for (const ch of [0, 1, 2]) { reset(); running = false; out.paths.push(drive((ch === 2 ? [[0, -20]] : []).concat(CH[ch].p))); }
      // поиск обхода: из начала в конец, не заходя в фарватеры
      reset(); const G = 5, x0 = -500, z0 = -280, W = 209, H = 284, blk = new Uint8Array(W * H);
      for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const x = x0 + i * G, z = z0 + j * G;
        if (chanClear(x, z) < 0) { blk[j * W + i] = 2; continue; }
        for (const o of near(x, z, 80)) { let h = false; for (const [a, c] of [[0, 0], [5, 0], [-5, 0], [0, 5], [0, -5]]) if (inShape(o, x + a, z + c)) { h = true; break; } if (h) { blk[j * W + i] = 1; break; } } }
      const q = [], seen = new Uint8Array(W * H); const js = Math.round((40 - z0) / G);
      for (let i = 0; i < W; i++) if (!blk[js * W + i]) { q.push(js * W + i); seen[js * W + i] = 1; }
      let leak = false; while (q.length) { const c = q.shift(), i = c % W, j = (c / W) | 0; if (z0 + j * G > LEN - 30) { leak = true; break; }
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di, b = j + dj; if (a < 0 || b < 0 || a >= W || b >= H) continue; const n = b * W + a; if (seen[n] || blk[n]) continue; seen[n] = 1; q.push(n); } }
      out.leaks.push(leak);
    }
    // ни один риф не залезает в фарватер (10 раскладок)
    out.intrude = 0; for (let r = 0; r < 10; r++) { reset(); for (const o of st.obs) for (const [a, b] of shape(o)) if (chanClear(o.x + a, o.z + b) < -0.5) { out.intrude++; break; } }
    reset(); running = false; let hits = 0; window.hit = () => { hits++; st.inv = 1; }; for (let i = 0; i < 1500; i++) step(1 / 30); out.straight = hits;
    return out;
  });
  ok('лабиринт: все три пути проходимы без ударов (5 раскладок)', logic.paths.every(r => r.done && r.hits === 0), JSON.stringify(logic.paths));
  ok('лабиринт: нет обхода через стенки (5 раскладок)', logic.leaks.every(l => !l), JSON.stringify(logic.leaks));
  ok('лабиринт: ни один риф не залезает в фарватер (10 раскладок)', logic.intrude === 0, `нарушений: ${logic.intrude}`);
  ok('лабиринт: напролом не пройти', logic.straight >= 10, `ударов: ${logic.straight}`);
}

await browser.close();
fs.writeFileSync(path.join(OUT, 'helm.json'), JSON.stringify(res, null, 1));
console.log(res.failed ? `ШТУРМАН: ошибок ${res.failed}` : 'ШТУРМАН: всё в порядке');
process.exit(res.failed ? 1 : 0);
