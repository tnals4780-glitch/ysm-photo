// 진짜 브라우저를 WebDriver로 움직여 촬영부터 저장까지 해 본다. 사용: node check/device.mjs mac-safari|mac-chrome|iphone|ipad|android|tablet
import { spawn, execSync } from 'node:child_process';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

const kind = process.argv[2], out = path.join('out', kind), fox = kind === 'firefox', touch = !fox && !kind.startsWith('mac'), ios = kind === 'iphone' || kind === 'ipad', android = kind === 'android' || kind === 'tablet';
fs.mkdirSync(out, { recursive: true });
const lines = [], fails = [], say = t => { console.log(t); lines.push(t); fs.writeFileSync(path.join(out, 'log.txt'), lines.join('\n')); };
const check = (ok, text) => { say(`${ok ? '통과' : '실패'} [${kind}] ${text}`); if (!ok) fails.push(text); return ok; };
const wait = ms => new Promise(r => setTimeout(r, ms)), sh = c => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim(); } catch (e) { return 'ERR ' + (e.stderr || e.message).slice(0, 300); } };

/* 사이트 서버: localhost라야 카메라를 쓸 수 있다 */
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };
let plainCanvas = false;   // true면 시험 서버가 모든 2D 캔버스를 가속 없이 열게 하는 스크립트를 맨 앞에 끼운다. 사이트 파일은 그대로다
const PLAIN = `const real = HTMLCanvasElement.prototype.getContext; HTMLCanvasElement.prototype.getContext = function (t, o) { return real.call(this, t, t === '2d' ? { ...o, willReadFrequently: true } : o); };`;
http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname); if (p.endsWith('/')) p += 'index.html';
  if (p === '/check-plain.js') { r.writeHead(200, { 'content-type': 'text/javascript' }); return r.end(PLAIN); }
  if (plainCanvas && p === '/index.html') { r.writeHead(200, { 'content-type': TYPES.html }); return r.end(fs.readFileSync('site/index.html', 'utf8').replace('<script type="module"', '<script src="/check-plain.js"></script>\n<script type="module"')); }
  const f = path.join('site', path.normalize(p)); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  r.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream', 'content-length': fs.statSync(f).size }); fs.createReadStream(f).pipe(r);
}).listen(+process.env.SITE_PORT || 8080);
const url = `http://localhost:${process.env.SITE_PORT || 8080}/`;

/* WebDriver */
const port = +process.env.DRIVER_PORT || 4450, driver = process.env.CHROMEDRIVER || (fox ? path.join(process.env.GECKOWEBDRIVER ?? '', 'geckodriver') : kind === 'mac-chrome' ? 'chromedriver' : 'safaridriver');
const proc = driver.includes('chromedriver') || fox ? spawn(driver, [`--port=${port}`], { stdio: fox ? 'ignore' : 'inherit' }) : spawn(driver, ['-p', String(port)], { stdio: 'inherit' });
proc.on('error', e => say('드라이버 오류 ' + e.message));
async function call(method, p, body) {
  const r = await fetch(`http://localhost:${port}${p}`, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
  const j = await r.json(); if (j.value?.error) throw Error(`${j.value.error}: ${j.value.message}`.slice(0, 500)); return j.value;
}
function pickDevice(want) {   // 깔린 시뮬레이터 가운데 가장 새 iOS의 알맞은 기기
  const all = JSON.parse(execSync('xcrun simctl list devices available --json', { encoding: 'utf8', maxBuffer: 1e8 })).devices;
  const runtimes = Object.keys(all).filter(k => new RegExp('iOS-' + (process.env.IOS ?? '')).test(k) && all[k].some(d => want.test(d.name))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })), k = runtimes.at(-1), d = all[k].find(d => want.test(d.name));
  return { udid: d.udid, name: d.name, version: k.match(/iOS-([\d-]+)/)[1].replace('-', '.') };
}
let caps = { browserName: 'safari' }, device;
if (ios) {
  device = pickDevice(kind === 'ipad' ? /^iPad (Pro 11|Air 11|\(|Pro)/ : /^iPhone \d+( Pro)?$/); say(`기기 ${device.name} iOS ${device.version}`);
  say(sh(`xcrun simctl boot ${device.udid}`)); say(sh(`xcrun simctl bootstatus ${device.udid} -b | tail -1`));
  caps = { browserName: 'Safari', platformName: 'iOS', 'safari:useSimulator': true, 'safari:deviceUDID': device.udid };
} else if (kind === 'mac-chrome') caps = { browserName: 'chrome', 'goog:chromeOptions': { args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--no-first-run'] } };
else if (fox) caps = { browserName: 'firefox', 'moz:firefoxOptions': { args: [...(process.env.DISPLAY ? [] : ['-headless']), '--width=1440', '--height=900'], prefs: { 'webgl.force-enabled': true, 'webgl.disabled': false, 'webgl.angle.force-warp': process.platform === 'win32', 'media.navigator.streams.fake': true, 'media.navigator.permission.disabled': true } } };
else if (android) caps = { browserName: 'chrome', 'goog:chromeOptions': { androidPackage: 'com.android.chrome', args: ['--no-first-run', '--disable-fre', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', ...(process.env.NOGL ? ['--disable-3d-apis'] : [])] } };

let sid;
for (let i = 0; !sid; i++) { await wait(3000); try { const s = await call('POST', '/session', { capabilities: { alwaysMatch: { ...caps, ...(android ? { unhandledPromptBehavior: 'accept' } : {}) } } }); sid = s.sessionId; say(`브라우저 ${s.capabilities.browserName} ${s.capabilities.browserVersion} ${s.capabilities.platformName ?? ''}`); } catch (e) { say('연결 다시: ' + e.message.slice(0, 200)); if (i > 8) { say('실패 브라우저를 열지 못했다'); process.exit(1); } } }
const S = (m, p, b) => call(m, `/session/${sid}${p}`, b);
await S('POST', '/timeouts', { script: 150000, pageLoad: 60000 }).catch(e => say(e.message));
async function js(fn, ...args) {
  const r = await S('POST', '/execute/async', { script: `const done = arguments[arguments.length - 1], a = [].slice.call(arguments, 0, -1); Promise.resolve().then(() => (${fn})(...a)).then(v => done({ v: v === undefined ? null : v }), e => done({ e: String(e && e.message || e) }));`, args });
  if (r.e) throw Error('페이지: ' + r.e); return r.v;
}
async function until(fn, ms, what, ...args) { const t = Date.now(); for (;;) { const v = await js(fn, ...args); if (v) return Date.now() - t; if (Date.now() - t > ms) throw Error('기다리다 멈춤: ' + what); await wait(250); } }
let n = 0; const shot = async name => { try { fs.writeFileSync(path.join(out, `${String(++n).padStart(2, '0')}-${name}.png`), Buffer.from(await S('GET', '/screenshot'), 'base64')); } catch (e) { say('화면 저장 실패 ' + e.message.slice(0, 120)); } };
const seen = sel => js(s => { const e = document.querySelector(s); return !!e && !e.closest('[hidden]') && e.getClientRects().length > 0; }, sel);
let numb = !!process.env.NUMB;   // iOS 드라이버는 손가락을 다음 누름 때에야 떼기도 한다. 그러면 늦은 click이 겹쳐 두 번 눌리므로, 한 번 그러면 그 뒤로는 스크립트로만 누른다
async function tap(sel) {   // 진짜 누르기. 안 되면 까닭을 남기고 스크립트로 누른다
  if (numb) { await js(s => document.querySelector(s).click(), sel); return wait(150); }
  const [[, id]] = Object.entries(await S('POST', '/element', { using: 'css selector', value: sel })), t = Date.now();
  await js(s => {
    if (!window.ev) { window.ev = []; for (const k of ['touchstart', 'touchmove', 'touchend', 'touchcancel', 'pointerdown', 'pointermove', 'pointerup', 'pointercancel', 'mousedown', 'click', 'contextmenu', 'gesturestart']) document.addEventListener(k, e => { if (ev.length < 60) ev.push(k + '@' + Math.round(performance.now() - window.ev0) + (e.target.id ? '#' + e.target.id : '')); }, { capture: true, passive: true }); }
    window.ev.length = 0; window.ev0 = performance.now();
    window.hit = 0; document.querySelector(s).addEventListener('click', () => { window.hit = 1; }, { once: true, capture: true });
  }, sel);
  try { await S('POST', `/element/${id}/click`, {}); } catch (e) { say(`참고: ${sel} 누르기 대신 스크립트 (${e.message.slice(0, 140)})`); await js(s => document.querySelector(s)?.click(), sel); }
  for (let i = 0; i < (ios ? 3 : 12) && !await js(() => window.hit); i++) await wait(250);
  if (!await js(() => window.hit)) { say(`참고: ${sel} 눌렀지만 단추가 받지 못했다. 들어온 신호 ${await js(() => ev.join(' ') || '없음')}. 스크립트로 누른다`); await js(s => document.querySelector(s)?.click(), sel); if (ios) { numb = true; say('참고: 두 번 눌리지 않게 여기부터는 스크립트로만 누른다. 진짜 터치는 저장 시험이 한다'); } }
  if (Date.now() - t > 4000) say(`  (${sel} 누르는 데 ${((Date.now() - t) / 1000).toFixed(1)}초)`);
}
const label = (sel, text) => js((s, t) => { const e = [...document.querySelectorAll(s)].find(x => x.textContent.trim() === t || x.getAttribute('aria-label') === t); if (!e) throw Error('없음: ' + t); e.dataset.pick = Date.now(); document.querySelectorAll('[data-pick]').forEach(x => { if (x !== e) delete x.dataset.pick; }); }, sel, text).then(() => tap('[data-pick]'));
const poke = lines => js(async lines => {
  const keep = Element.prototype.setPointerCapture; Element.prototype.setPointerCapture = () => {};
  const on = lines.map(l => document.elementFromPoint(l[0].x, l[0].y)), fire = (type, k) => lines.forEach((l, i) => on[i].dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 100 + i, pointerType: 'touch', isPrimary: i === 0, button: type === 'pointermove' ? -1 : 0, buttons: type === 'pointerup' ? 0 : 1, clientX: l[0].x + (l[1].x - l[0].x) * k, clientY: l[0].y + (l[1].y - l[0].y) * k })));
  fire('pointerdown', 0); for (let i = 1; i <= 10; i++) { await new Promise(r => setTimeout(r, 30)); fire('pointermove', i / 10); } fire('pointerup', 1); Element.prototype.setPointerCapture = keep;
}, lines);
const drag = (a, b) => ios ? poke([[a, b]]) : hand(a, b);
const hand = (a, b) => S('POST', '/actions', { actions: [{ type: 'pointer', id: 'p1', parameters: { pointerType: touch ? 'touch' : 'mouse' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(a.x), y: Math.round(a.y) }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 60 }, { type: 'pointerMove', duration: 250, x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2) }, { type: 'pointerMove', duration: 250, x: Math.round(b.x), y: Math.round(b.y) }, { type: 'pointerUp', button: 0 }] }] });
const pixels = () => js(() => { const c = document.getElementById('deco-view'), g = document.createElement('canvas'); g.width = 80; g.height = 60; const x = g.getContext('2d'); x.drawImage(c, 0, 0, 80, 60); return [...x.getImageData(0, 0, 80, 60).data]; });
const diff = (a, b) => a.reduce((s, v, i) => s + Math.abs(v - b[i]), 0) / a.length;
// 화면이 얼마나 막히는지: 3초 동안 그린 횟수와 50ms 넘게 걸린 일
const load = async where => say(`  ${where}: ${JSON.stringify(await js(async () => { let busy = 0, n = 0, f = 0; const t = performance.now(), end = t + 3000; let last = t, worst = 0; const tick = now => { f++; worst = Math.max(worst, now - last); last = now; if (now < end) requestAnimationFrame(tick); }; requestAnimationFrame(tick); try { const o = new PerformanceObserver(l => l.getEntries().forEach(e => { busy += e.duration; n++; })); o.observe({ entryTypes: ['longtask'] }); } catch {} await new Promise(r => setTimeout(r, 3200)); return { 초당그림: Math.round(f / 3), 가장긴틈ms: Math.round(worst), 긴일: n, 막힌ms: Math.round(busy) }; }))}`);
async function open() {
  try { await S('POST', '/url', { url }); } catch (e) { if (!/alert/.test(e.message)) throw e; say('참고: 나가기 확인 창이 떠서 나가기를 눌렀다'); await S('POST', '/alert/accept', {}).catch(() => {}); await wait(2000); await S('POST', '/url', { url }); } await js(() => {
    window.errs = []; addEventListener('error', e => errs.push(e.message)); addEventListener('unhandledrejection', e => errs.push('거부 ' + (e.reason?.message ?? e.reason)));
    for (const k of ['error', 'warn']) { const f = console[k]; console[k] = (...a) => { errs.push(k + ' ' + a.map(x => x?.message ?? x).join(' ')); f.apply(console, a); }; }
    return document.fonts.ready.then(() => 1);
  });
  await until(() => typeof document.getElementById('go-shoot').onclick === 'function', 30000, '첫 화면');
}
const errors = async where => { const l = (await js(() => window.errs)).filter(e => !/INFO|XNNPACK|odml|OpenGL|Graph successfully|gl_context|landmark_projection|inference_feedback|Feedback manager|NORM_RECT|unsupported in/i.test(e) && (gl || !/^warn (null|WebGL2 없음)$/.test(e))); check(!l.length, `${where}: 오류 없음 ${l.slice(0, 4).join(' | ').slice(0, fox ? 6000 : 500)}`); };
let gl = true;   // 이 컴퓨터에서 WebGL2가 정말 도는지. 사이트 코드와 따로 확인한다. 받자마자 끊기는 가상 그래픽도 없는 것으로 본다
const glWorks = () => js(async () => { const g = document.createElement('canvas').getContext('webgl2'); if (!g) return '없음'; const s = g.createShader(g.VERTEX_SHADER); g.shaderSource(s, '#version 300 es\nvoid main(){gl_Position=vec4(0);}'); g.compileShader(s); const ok = g.getShaderParameter(s, g.COMPILE_STATUS); await new Promise(r => setTimeout(r, 500)); return g.isContextLost() ? '끊김' : ok ? '' : '셰이더 실패 ' + g.getShaderInfoLog(s); });
// 캔버스를 JPG로 바꾸는 일이 이 기기에서 되는지. 사이트 코드와 따로, 크기와 그리는 방식을 바꿔 가며 본다
const encodes = async where => say(`  JPG 만들기(${where}): ` + JSON.stringify(await js(async () => {
  const v = document.querySelector('video'), out = { 영상: v ? v.videoWidth + 'x' + v.videoHeight + ' 준비' + v.readyState : '없음' };
  for (const [name, w, h, opt, src] of [['영상1920', 1920, 1080, undefined, v], ['영상1920읽기용', 1920, 1080, { willReadFrequently: true }, v], ['영상480', 480, 270, undefined, v], ['빈칸1920', 1920, 1080, undefined, null]]) {
    let ok = 0, ms = 0; for (let i = 0; i < 4; i++) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', opt); if (src) g.drawImage(src, 0, 0, w, h); else g.fillRect(0, 0, 50, 50); const t = performance.now(), b = await new Promise(r => c.toBlob(r, 'image/jpeg', .92)); ms += performance.now() - t; if (b) ok++; c.width = 0; }
    out[name] = ok + '/4 ' + Math.round(ms / 4) + 'ms';
  }
  return out;
}).catch(e => e.message)));
// 그래픽 가속 캔버스가 이 컴퓨터에서 정말 그려지는지. 애플 칩 가상 맥의 사파리는 그려도 비어 있고 JPG도 만들지 못한다. 사이트와 상관없는 확인이다
const canvasWorks = () => js(() => { const a = document.createElement('canvas'); a.width = 1920; a.height = 1080; const g = a.getContext('2d'); g.fillStyle = '#c03020'; g.fillRect(0, 0, 1920, 1080); const b = document.createElement('canvas'); b.width = 192; b.height = 108; const h = b.getContext('2d', { willReadFrequently: true }); h.drawImage(a, 0, 0, 192, 108); const red = h.getImageData(9, 9, 1, 1).data[0]; return new Promise(r => a.toBlob(x => r({ 옮긴빨강: red, JPG: !!x }), 'image/jpeg')); });
// 네컷 맨 아래 띠의 화소. 화면(#deco-view)과 완성 사진(#photo)을 같은 방법으로 줄여 견준다
const foot = (sel = '#deco-view') => js(s => { const c = document.querySelector(s), w = c.naturalWidth || c.width, h = c.naturalHeight || c.height, g = document.createElement('canvas'); g.width = 180; g.height = 48; const x = g.getContext('2d', { willReadFrequently: true }); x.drawImage(c, 0, h * 3290 / 3600, w, h * 300 / 3600, 0, 0, 180, 48); return [...x.getImageData(0, 0, 180, 48).data]; }, sel);
// 완성 사진(벨벳 커튼) 맨 아래 글자가 정말 그 글꼴인지: 사진의 금색 글자와, 그 글꼴과 다른 글꼴로 같은 자리에 쓴 글자가 겹치는 정도(0~1)를 견준다
const titleFont = (family, text, size, track) => js(async (family, text, size, track) => {
  const i = document.getElementById('photo'), c = document.createElement('canvas'), W = 760, H = 170; c.width = W; c.height = H; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(i, 220, 3300, W, H, 0, 0, W, H);
  const d = g.getImageData(0, 0, W, H).data, gold = (x, y) => { const k = (y * W + x) * 4; return Math.abs(d[k] - 246) + Math.abs(d[k + 1] - 213) + Math.abs(d[k + 2] - 142) < 110; }, rows = [];
  for (let y = 0; y < H; y++) { let n = 0; for (let x = 0; x < W; x++) n += gold(x, y); rows.push(n > 2); }
  let best = [0, 0]; for (let y = 0; y < H; y++) { let e = y; while (e < H && rows[e]) e++; if (e - y > best[1] - best[0]) best = [y, e]; y = e; }
  let l = W, r = 0; for (let y = best[0]; y < best[1]; y++) for (let x = 0; x < W; x++) if (gold(x, y)) { l = Math.min(l, x); r = Math.max(r, x); }
  const w = r - l + 1, h = best[1] - best[0], same = f => {   // 글자 테두리 상자의 왼쪽 위를 맞추고 겹친 화소 / 합친 화소. 줄임 오차를 덜려고 1px씩 밀어 본다
    const t = document.createElement('canvas'); t.width = W; t.height = H; const q = t.getContext('2d', { willReadFrequently: true }); q.font = `400 ${size}px ${f}`; let at = 30; for (const ch of track ? text : [text]) { q.fillText(ch, at, 120); at += q.measureText(ch).width + size * track; }
    const p = q.getImageData(0, 0, W, H).data, ink = (x, y) => x >= 0 && y >= 0 && x < W && y < H && p[(y * W + x) * 4 + 3] > 110; let L = W, T = H; for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (ink(x, y)) { L = Math.min(L, x); T = Math.min(T, y); }
    let top = 0; for (let ox = -3; ox <= 3; ox++) for (let oy = -3; oy <= 3; oy++) { let both = 0, any = 0; for (let y = -4; y < h + 4; y++) for (let x = -4; x < w + 4; x++) { const m = gold(l + x, best[0] + y), n = ink(L + x + ox, T + y + oy); both += m && n; any += m || n; } top = Math.max(top, both / any); }
    return +top.toFixed(2); };
  const face = [...document.fonts].filter(x => x.family.replace(/["']/g, '') === family), out = document.createElement('canvas'); out.width = 1200; out.height = 340; out.getContext('2d').drawImage(i, 0, 3260, 1200, 340, 0, 0, 1200, 340);
  return { 글꼴상태: face.map(x => x.status).join(), 사진의글자: [w, h], 이글꼴: same(`"${family}"`), 다른글꼴: ['"Gowun Batang"', 'serif', 'sans-serif'].map(same), 그림: out.toDataURL('image/png').split(',')[1] };
}, family, text, size, track).then(t => { fs.writeFileSync(path.join(out, 'title-' + family.replace(' ', '') + '.png'), Buffer.from(t.그림, 'base64')); delete t.그림; check(/loaded/.test(t.글꼴상태) && t.이글꼴 > .6 && t.다른글꼴.every(v => t.이글꼴 > v + .2), `완성 사진의 프레임 글자가 ${family}다 ${JSON.stringify(t)}`); });
// 보이는 자리. 화면에 없으면 null
const rects = (...sels) => js(l => l.map(s => { const e = document.querySelector(s), r = e?.getBoundingClientRect(); return r && r.width && r.height && getComputedStyle(e).visibility !== 'hidden' ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; }), sels);
const inside = async (...l) => { const [w, h] = await js(() => [innerWidth, innerHeight]); return l.every(r => r && r.l >= -1 && r.t >= -1 && r.r <= w + 1 && r.b <= h + 1); };
const apart = (a, b) => a.r <= b.l + 1 || b.r <= a.l + 1 || a.b <= b.t + 1 || b.b <= a.t + 1;
const posesShown = () => js(async () => { const l = [...document.querySelectorAll('#pose-list img')]; for (let i = 0; i < 40 && !l.every(x => x.complete && x.naturalWidth); i++) await new Promise(r => setTimeout(r, 250)); return l.filter(x => { const r = x.getBoundingClientRect(); return x.naturalWidth && r.width > 40 && r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth; }).length; });
const title = () => js(() => document.getElementById('dlg-title').textContent);
const photo = f => fs.readFileSync(path.join('check/photos', f + '.jpg')).toString('base64');
const grab = async (sel, file) => { const b = await js(async s => { const r = await fetch(document.querySelector(s).src), b = new Uint8Array(await r.arrayBuffer()); let t = ''; for (let i = 0; i < b.length; i += 32768) t += String.fromCharCode(...b.subarray(i, i + 32768)); return btoa(t); }, sel), buf = Buffer.from(b, 'base64'); fs.writeFileSync(path.join(out, file), buf); return buf; };
const jpeg = b => b[0] === 0xFF && b[1] === 0xD8 && b.at(-2) === 0xFF && b.at(-1) === 0xD9;

try {
  if (!touch) await S('POST', '/window/rect', { x: 0, y: 0, width: 1440, height: 900 }).catch(e => say(e.message));
  /* ---- 1. 카메라로 찍고 움직이는 네컷까지 ---- */
  await open(); say('크기 ' + JSON.stringify(await js(() => ({ w: innerWidth, h: innerHeight, dpr: devicePixelRatio, ua: navigator.userAgent, 터치: navigator.maxTouchPoints, 공유: !!navigator.canShare?.({ files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] }) }))));
  if (kind === 'mac-safari') { const c = await canvasWorks(); say('가속 캔버스 ' + JSON.stringify(c)); if (c.옮긴빨강 < 150 || !c.JPG) { plainCanvas = true; say('참고: 이 가상 컴퓨터는 가속 캔버스가 고장이라, 시험에서만 가속을 끄고 이어 간다'); await open(); } }
  { const why = await glWorks(); gl = !why; say('WebGL2 ' + (why || '정상')); }
  await wait(1500); await shot('start'); await load('첫 화면'); check(await js(() => { const a = document.querySelector('.arch').getBoundingClientRect(); return a.width > 100 && a.height > 120; }), '커튼이 보인다'); await tap('#go-shoot');
  await until(() => !document.getElementById('fire').disabled || !document.getElementById('trouble').hidden, 40000, '카메라');
  if (await seen('#trouble')) {
    say('카메라 안내: ' + await js(() => document.getElementById('trouble').innerText.replace(/\s+/g, ' '))); await shot('trouble');
    // 카메라가 없는 컴퓨터에서는 사진으로 만든 영상을 대신 흘려 보낸다
    await js(async b => { const i = new Image(); i.src = 'data:image/jpeg;base64,' + b; await i.decode(); const c = document.createElement('canvas'); c.width = 1440; c.height = 1080; const g = c.getContext('2d'); let t = 0; const paint = () => { t++; const m = Math.sin(t / 6) * 30; g.drawImage(i, m - 30, -20, 1500, 1125); }; paint(); setInterval(paint, 60); navigator.mediaDevices.getUserMedia = async () => c.captureStream(20); }, photo('group'));
    await tap('#retry'); await until(() => !document.getElementById('fire').disabled, 20000, '대신 넣은 영상');
  }
  await wait(1800); await shot('shoot'); await load('촬영 화면'); if (kind === 'mac-safari') await encodes('촬영 전'); check(!await js(() => !!document.querySelector('#shoot-props, #live-beauty')), '촬영 화면에 꾸미기가 없다');
  { const t = await js(() => [document.querySelector('#shoot-timer input:checked').value, document.getElementById('shoot-note').textContent]); check(t[0] === '5' && t[1].startsWith('5초마다 6장'), '기본은 5초 ' + t); }
  { const popup = await seen('#pose-open'), w = await js(() => innerWidth); check(popup === await js(() => !matchMedia('(orientation: landscape) and (min-width: 900px) and (min-height: 521px)').matches), `포즈는 ${popup ? '창' : '옆 칸'}으로 (폭 ${w})`);
    if (popup) { await tap('#pose-open'); await wait(600); }
    let k = await posesShown(); check(k === 6, `혼자 포즈 그림이 보인다 ${k}/6`); await shot('pose-solo');
    await label('#pose-who label', '여럿이'); k = await posesShown(); check(k === 6 && await js(() => document.querySelector('#pose-list img').src.includes('group-1')), `여럿이로 바꾸면 그림이 바뀐다 ${k}/6`); await shot('pose-group');
    if (popup) { check(await inside(...await rects('#dlg', '#dlg-foot button')), '포즈 창과 닫기가 화면 안에 있다'); await label('#dlg-foot button', '닫기'); await wait(400); check(!await js(() => document.getElementById('dlg').open) && await js(() => !!document.querySelector('#shoot-panel > #poses')), '포즈 창이 닫히고 제자리로 돌아간다'); } }
  { const say2 = () => js(() => !document.getElementById('shape-say').hidden && document.getElementById('shape-say').getClientRects().length > 0), pickShape = v => js(v => document.querySelector(`#shoot-layout input[value=${v}]`).click(), v); const a = await say2(); await pickShape('feature'); await wait(500); const b = await say2(); await shot('feature-note'); await pickShape('strip'); await wait(500); check(await js(() => document.querySelector('#shoot-layout label:last-of-type .nm').textContent) === '큰 컷+작은 셋', '모양 이름'); check(!a && b && !await say2(), '큰 컷+작은 셋에서만 "작은 세 컷은 가운데만 나와요"가 보인다'); }
  // 5초로 시작하면 정말 5부터 센다. 확인만 하고 바로 멈춘다
  await js(() => { window.counts = []; new MutationObserver(() => { const t = document.getElementById('count').textContent; if (t) { counts.push(t); if (counts.length === 1) document.getElementById('stop').click(); } }).observe(document.getElementById('count'), { childList: true, characterData: true, subtree: true }); });
  await tap('#fire'); await until(() => window.counts.length > 0, 8000, '숫자 세기');
  { const c = await js(() => counts.join()); check(c === '5' && await seen('#shoot') && await seen('#fire'), '5부터 세고, 그만 찍기로 멈춘다 ' + c); await wait(600); }
  await js(() => { [...document.querySelectorAll('#shoot-timer label')].find(l => /10초/.test(l.textContent)).querySelector('input').click(); }); await tap('#fire'); await wait(1300); await shot('count');
  const now = '#now';
  { const [finder, taken, nth, go, stop] = await rects('#finder', '#taken', '#nth', '#now', '#stop'), extra = await rects('.shoot-panel .opts', '#shoot-panel > .poses', '#pose-open', '#shoot-note', '#shoot .back', '#fire'), side = await js(() => innerWidth > innerHeight && (innerWidth >= 900 || innerHeight <= 520));
    const all = [finder, taken, nth, go, stop], mid = r => (r.t + r.b) / 2;
    check(all.every(Boolean) && await inside(...all), '세는 중에 카메라, 여섯 칸, 몇 장째, 바로 찍기, 그만 찍기가 화면 안에 있다');
    if (all.every(Boolean)) { check(all.every((a, i) => all.every((b, k) => k <= i || apart(a, b))), '서로 겹치지 않는다'); if (side) check([taken, nth, go, stop].every(r => r.l >= finder.r - 1), '찍은 사진과 단추가 카메라 오른쪽에 있다'); else check(nth.r <= go.l && go.r <= stop.l && Math.abs(mid(nth) - mid(go)) < 14 && Math.abs(mid(stop) - mid(go)) < 14, '몇 장째, 바로 찍기, 그만 찍기가 한 줄이다'); }
    check(extra.every(r => !r), '세는 중에는 설정, 포즈, 안내가 없다 ' + extra.map(r => r ? 1 : 0)); check(await js(() => document.querySelectorAll('#taken li').length === 6 && document.getElementById('nth').textContent === '1 / 6' && /^\d+$/.test(document.getElementById('count').textContent)), '1 / 6과 숫자가 나온다'); }
  const t0 = Date.now(); for (let i = 1; i <= 6 && !await seen('#pick'); i++) { const a = Date.now(); await tap(now); const b = Date.now(); await until(k => document.querySelectorAll('#taken img').length >= k || !document.getElementById('pick').hidden, 30000, i + '번째 사진', i); say(`  ${i}번째: 누르기 ${b - a}ms, 담기 ${Date.now() - b}ms`); }
  await until(() => !document.getElementById('pick').hidden, 20000, '고르기'); check(await js(() => document.querySelectorAll('.shot').length) === 6, `바로 찍기로 여섯 장 (${((Date.now() - t0) / 1000).toFixed(1)}초, 세었으면 60초)`); await wait(1500); await shot('pick'); const head = () => js(() => document.querySelector('#pick h1').textContent); check(await head() === '네 장을 골라 뒀어요', '고르기 제목 ' + await head());
  if (kind === 'iphone' || kind === 'android') check(await js(() => { const r = [...document.querySelectorAll('.shot')].map(x => x.getBoundingClientRect()); return new Set(r.map(x => Math.round(x.top))).size === 2 && r.every(x => x.bottom <= innerHeight && x.top >= 0); }), '여섯 장이 두 줄로 한눈에 보인다');
  check(await js(() => [...document.querySelectorAll('#shots li')].every(l => { const p = l.querySelector('.shot img').getBoundingClientRect(), k = l.querySelector('.look').getBoundingClientRect(), b = l.querySelector('.shot b'), n = b.hidden ? null : b.getBoundingClientRect(), t = l.querySelector('.tool').getBoundingClientRect(); return k.top >= p.bottom - 1 && t.top >= p.bottom - 1 && k.bottom <= innerHeight + 1 && (!n || n.top >= p.bottom - 6 && n.right <= t.left + 6); })), '번호, 다시 찍기, 돋보기가 사진 아래에 있다');
  { const src = () => js(() => document.querySelector('.shot img').src), first = await src(), ready = () => until(() => !document.getElementById('shoot').hidden && !document.getElementById('fire').disabled, 40000, '다시 찍기 카메라'), back = () => until(() => !document.getElementById('pick').hidden, 40000, '고르기로 돌아오기');
    await tap('#shots .tool'); await ready(); await wait(900); const h = await js(() => [document.querySelector('#shoot h1').textContent, document.querySelector('#shoot .back span').textContent, document.querySelectorAll('#retake-pic img').length].join()); check(h === '1번 사진 다시 찍기,취소,1', '어느 사진을 다시 찍는지 보인다 ' + h); await shot('retake');
    await tap('#shoot .back'); await back(); await wait(500); check(await src() === first && !await seen('#undo-shot'), '취소하면 사진이 그대로다');
    await tap('#shots .tool'); await ready(); await wait(900); await tap('#now'); await back(); await wait(900); const other = await src(); check(other !== first && await seen('#undo-shot'), '다시 찍으면 바뀌고 이전 사진으로가 나온다'); await shot('retaken');
    await tap('#undo-shot'); await wait(900); check(await src() === first && !await seen('#undo-shot') && await js(() => document.querySelector('.shot img').naturalWidth > 0), '이전 사진으로 돌아간다'); }
  await tap('#shots .look'); await wait(500); const big = () => js(() => { const i = document.querySelector('#dlg .viewer img'), r = i?.getBoundingClientRect(); return i?.naturalWidth ? Math.round(r.width) : 0; });
  { const b = await big(), small = await js(() => document.querySelector('.shot img').getBoundingClientRect().width); check(b > small * 1.8 && await title() === '1번째 사진, 1번 컷', `크게 본다 ${Math.round(small)} -> ${b}px, ${await title()}`); await shot('look'); }
  await tap('#dlg [aria-label="다음 사진"]'); await wait(300); check(await title() === '2번째 사진, 2번 컷', '다음 사진으로 넘어간다'); await label('#dlg-foot button', '빼기'); await wait(300); check(await title() === '2번째 사진' && await head() === '한 장 더 골라 주세요', '그 자리에서 빼고 제목도 바뀐다 ' + await head());
  for (let i = 0; i < 3; i++) { await tap('#dlg [aria-label="다음 사진"]'); await wait(200); } await label('#dlg-foot button', '고르기'); await wait(300); check(await title() === '5번째 사진, 4번 컷', '그 자리에서 고른다 ' + await title()); await shot('look-pick'); await label('#dlg-foot button', '닫기'); await wait(500);
  { const l = await js(() => [...document.querySelectorAll('.shot b')].map(b => b.hidden ? '-' : b.textContent).join('')); check(l === '1-234-', '고른 순서가 목록에 남는다 ' + l); }
  say('> 꾸미기로'); await tap('#to-deco'); await wait(1500); say('> 완성하기');
  // 가상 맥은 '움직임 줄이기'가 켜져 있기도 하다. 그때는 견본이 멈춰 있는 것이 맞으므로, 움직이는지는 시험에서만 설정을 끈 것으로 하고 본다
  if (await js(() => { const real = window.matchMedia; if (!real('(prefers-reduced-motion: reduce)').matches) return 0; window.matchMedia = q => /reduced-motion/.test(q) ? { matches: false } : real.call(window, q); return 1; })) say("참고: 이 컴퓨터는 '움직임 줄이기'가 켜져 있어 견본 시험에서만 끈 것으로 한다");
  await tap('#finish'); await until(() => !document.getElementById('result').hidden, 90000, '완성'); await wait(1500);
  { const got = await js(async () => { const c = document.getElementById('gif-view'), g = document.createElement('canvas'); g.width = 40; g.height = 30; const x = g.getContext('2d', { willReadFrequently: true }), set = new Set(); let lit = 0, r; for (const end = performance.now() + 60000; performance.now() < end && set.size < 4;) { x.clearRect(0, 0, 40, 30); x.drawImage(c, 0, 0, 40, 30); const d = x.getImageData(0, 0, 40, 30).data; let on = 0; for (let i = 0; i < d.length; i += 4) on += d[i + 3] > 200 && d[i] + d[i + 1] + d[i + 2] > 60; lit = Math.max(lit, on / 1200); set.add(d.join()); await new Promise(r => setTimeout(r, 170)); } r = c.getBoundingClientRect(); return { 장면: set.size, 채움: +lit.toFixed(2), 폭: Math.round(r.width), 움직임줄이기: matchMedia('(prefers-reduced-motion: reduce)').matches }; }); check(got.채움 > .05 && got.폭 > 20 && got.폭 <= 200 && got.장면 >= 4, '결과의 작은 견본이 움직인다 ' + JSON.stringify(got)); await shot('result-camera');
    if (!touch) { await S('POST', '/window/rect', { x: 0, y: 0, width: 834, height: 1000 }); await wait(1200); const w = await js(() => [innerWidth, innerHeight, Math.round(document.getElementById('gif-view').getBoundingClientRect().width), document.getElementById('gif-view').width]); check(Math.abs(w[0] - 834) < 3 && w[1] > w[0] && w[2] > 20 && w[2] <= w[3], '834 폭 세로 화면에서 견본이 원래 크기를 넘지 않는다 ' + w); await shot('result-834'); await S('POST', '/window/rect', { x: 0, y: 0, width: 1440, height: 900 }); await wait(1000); }
    await grab('#photo', 'result-camera.jpg'); await titleFont('Playball', 'Merry Christmas', 104, 0); }
  if (check(await seen('#gif'), '움직이는 네컷 단추가 있다')) {
    await tap('#gif'); const ms = await until(() => document.querySelector('#dlg img')?.naturalWidth > 0, 140000, '움직이는 네컷'), g = await grab('#dlg img', 'moving.gif'); await shot('gif');
    check(g.toString('latin1', 0, 3) === 'GIF' && g.at(-1) === 0x3B, `움직이는 네컷 ${(g.length / 1e6).toFixed(1)}MB, ${(ms / 1000).toFixed(1)}초`);
  }
  await errors('촬영과 움직이는 네컷');

  /* ---- 2. 사진을 불러와 꾸미고 저장 ---- */
  await S('POST', '/execute/sync', { script: 'window.onbeforeunload = null;', args: [] }); await open();
  const feed = () => js((...l) => { const d = new DataTransfer(); l.forEach((b, i) => { const s = atob(b), u = new Uint8Array(s.length); for (let k = 0; k < s.length; k++) u[k] = s.charCodeAt(k); d.items.add(new File([u], `p${i}.jpg`, { type: 'image/jpeg' })); }); const f = document.getElementById('files'); f.files = d.files; f.dispatchEvent(new Event('change', { bubbles: true })); }, photo('group'), photo('front'), photo('glasses'), photo('front'));
  await feed();
  await until(() => !document.getElementById('pick').hidden && document.querySelectorAll('.shot').length === 4, 30000, '사진 불러오기'); await tap('#to-deco'); await wait(2500); await shot('deco');
  let fontLooks; say('> 프레임 글자와 글꼴'); const name = () => js(() => document.getElementById('letter-name').textContent);
  { const [p, l, c] = await rects('#deco-view', '#letters', '#cuts'); check(p && l && c && await inside(l, c) && l.t >= p.b - 1 && l.b <= c.t + 1 && l.t - p.b < 80, `글자 단추가 네컷 바로 아래에 있다 ${JSON.stringify([p, l, c])}`);
    const en = await foot(); check(await name() === 'Merry Christmas', '처음은 원래 글자'); await tap('#letter-next'); await wait(1500); const ko = await foot(); check(await name() === '메리 크리스마스' && diff(en, ko) > 2, `오른쪽 단추로 한글이 된다 (${diff(en, ko).toFixed(1)})`); await shot('letter-ko');
    await tap('#undo'); await wait(900); const u = await name(); await tap('#forward'); await wait(900); check(u === 'Merry Christmas' && await name() === '메리 크리스마스' && await js(() => document.getElementById('forward').disabled), '되돌리기와 다시 하기');
    await tap('#letter-prev'); await wait(900); check(await name() === 'Merry Christmas' && diff(en, await foot()) < .5, '왼쪽 단추로 돌아온다'); await tap('#letter-next'); await wait(900);
    await tap('#finish'); await until(() => !document.getElementById('result').hidden, 90000, '한글 글자 완성'); await wait(1200); await titleFont('Song Myung', '메리 크리스마스', 94, .03); await tap('#redo'); await until(() => !document.getElementById('decorate').hidden, 20000, '다시 꾸미기'); await wait(1500); check(await name() === '메리 크리스마스', '다시 꾸미기에서 고른 글자가 남아 있다');
    await tap('#tab-frame'); await label('#tabbody .opt', '진저 쿠키'); await wait(1500); check(await name() === '메리 크리스마스', '프레임을 바꿔도 언어가 남는다'); await shot('letter-frame'); await label('#tabbody .opt', '벨벳 커튼'); await wait(1200);
    await tap('#tab-text'); { const n = await js(() => { const i = document.querySelector('input[name=line]'); i.value = '가'.repeat(25); i.dispatchEvent(new Event('input', { bubbles: true })); return [i.value.length, i.closest('.group').querySelector('.left').textContent.trim()].join(); }); check(n === '18,18자까지 넣을 수 있어요 18/18', '글자 수와 한도 ' + n); }
    await js(() => { const i = document.querySelector('input[name=line]'); i.value = '우리 네 번째 겨울'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); }); await wait(1200); check(await js(() => document.querySelector('input[name=line]').closest('.group').querySelector('.left b').textContent) === '10/18', '글자 수가 줄어든다');
    const names = await js(() => [...document.querySelector('#tabbody .group').querySelectorAll('.opt')].map(b => b.textContent.trim())), looks = []; check(names.length === 4, '아래 글씨의 글꼴 네 개: ' + names.join(', '));
    for (const f of names) { await label('#tabbody .opt', f); await wait(1200); looks.push(await foot()); await shot('font-' + (looks.length)); }
    const gaps = looks.flatMap((a, i) => looks.slice(i + 1).map(b => +diff(a, b).toFixed(2))); check(gaps.length === 6 && gaps.every(g => g > .3), '네 글꼴이 서로 다르게 그려진다 ' + gaps); await label('#tabbody .opt', '손글씨'); await wait(1200); fontLooks = Object.fromEntries(names.map((f, i) => [f, looks[i]])); }
  say('> 보정, WebGL2 ' + gl);
  if (fox) say('  얼굴 찾기 방식: ' + JSON.stringify(await js(async () => {
    const base = new URL('vendor/mediapipe/', location.href).href, { FaceLandmarker, FilesetResolver } = await import(base + 'vision_bundle.mjs'), files = await FilesetResolver.forVisionTasks(base.slice(0, -1));
    const model = new Uint8Array(await (await fetch(base + 'face_landmarker.task')).arrayBuffer()), i = document.querySelector('.shot img') || document.images[0], c = document.createElement('canvas'); c.width = 640; c.height = 480; c.getContext('2d').drawImage(i, 0, 0, 640, 480);
    const o = {}; for (const kind of ['offscreen', 'page']) { try { const g = (kind === 'page' ? document.createElement('canvas') : new OffscreenCanvas(4, 4)).getContext('webgl2'); o['gl ' + kind] = g ? g.getSupportedExtensions().filter(e => /float/.test(e)).join(',') || 'float 없음' : 'null'; } catch (e) { o['gl ' + kind] = e.message; } }
    for (const delegate of ['GPU', 'CPU']) for (const canvas of [0, 1]) { const t = performance.now(); try { const d = await FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetBuffer: model.slice(), delegate }, ...(canvas ? { canvas: document.createElement('canvas') } : {}), runningMode: 'IMAGE', numFaces: 6 }); o[delegate + (canvas ? ' 페이지 캔버스' : ' 기본')] = d.detect(c).faceLandmarks.length + '명 ' + Math.round(performance.now() - t) + 'ms'; } catch (e) { o[delegate + (canvas ? ' 페이지 캔버스' : ' 기본')] = String(e.message ?? e).slice(0, 700); } }
    return o;
  }).catch(e => e.message), null, 1)); await tap('#tab-beauty');
  if (gl) {
    const face = await until(() => document.querySelector('.facenote')?.hidden, 100000, '얼굴 찾기'); check(true, `얼굴을 찾았다 (${(face / 1000).toFixed(1)}초)`);
    await label('.seg label', '끄기'); await wait(900); const off = await pixels(); await label('.seg label', '또렷하게'); await wait(900); const on = await pixels(); check(diff(off, on) > .2, `보정이 들어간다 (${diff(off, on).toFixed(2)})`);
  } else say('보정 안내: ' + await js(() => document.getElementById('tabbody').innerText.replace(/\s+/g, ' ').slice(0, 200)));
  await shot('beauty'); say('> 배경');
  await js(() => document.querySelectorAll('#cuts input')[1].click()); await tap('#tab-bg'); await wait(700); check(!(await rects('#letters'))[0], '컷 하나를 볼 때는 글자 단추를 숨긴다');
  if (!gl) for (const id of ['bg', 'color', 'props']) { await tap('#tab-' + id); await wait(300); check(await js(() => /쓸 수 없어요/.test(document.getElementById('tabbody').textContent) && !document.querySelector('#tabbody .opt')), '쓸 수 없는 탭은 감추고 알린다 ' + id); }
  else { const plain = await pixels(); await label('#tabbody .opt', '눈 마을');
  const cutMs = await until(() => document.querySelector('.facenote')?.hidden, 90000, '사람 오려내기'); await wait(900); const scene = await pixels(); check(diff(plain, scene) > 6, `배경이 바뀐다 (${diff(plain, scene).toFixed(1)}, ${(cutMs / 1000).toFixed(1)}초)`); await shot('bg');
  await tap('#tab-props'); await label('#tabbody .opt', '산타 모자'); await wait(1500); const hat = await pixels(); check(diff(scene, hat) > .4, `소품이 씌워진다 (${diff(scene, hat).toFixed(2)})`); await shot('props');
  const none = await js(() => [...document.querySelectorAll('#tabbody .opt')].some(b => b.textContent.trim() === '없음'));
  if (none) { await js(() => document.querySelector('#tabbody .opt').click()); await wait(900); check(diff(scene, await pixels()) < .2, '없음을 누르면 소품이 빠진다'); await label('#tabbody .opt', '산타 모자'); }
  }
  await tap('#tab-stickers'); await label('#tabbody .opt', '눈사람'); await until(() => !!document.querySelector('.stk.on'), 8000, '스티커'); await wait(500);
  const box = () => js(() => { const r = document.querySelector('.stk.on').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }), a = await box(), b = { x: a.x + (await js(() => innerWidth / 2) > a.x ? 70 : -70), y: a.y + (await js(() => { const r = document.getElementById('paper').getBoundingClientRect(); return r.y + r.height / 2; }) > a.y ? 40 : -40) };
  await js(() => { (window.ev ??= []).length = 0; window.ev0 = performance.now(); }); await drag(a, b); await wait(400); if (ios) say(sh(`xcrun simctl io ${device.udid} screenshot ${path.join(out, 'drag-device.png')}`).slice(0, 100)); const c = await box(); check(Math.hypot(c.x - b.x, c.y - b.y) < 6, `스티커가 손을 따라온다 (${Math.round(c.x - a.x)}, ${Math.round(c.y - a.y)}) ${Math.hypot(c.x - b.x, c.y - b.y) < 6 ? '' : await js(() => ev.join(' ') || '신호 없음')}`);
  await label('#tabbody .opt', '트리'); await wait(700); const a2 = await box(), b2 = { x: a2.x, y: a2.y + (await js(() => { const r = document.getElementById('paper').getBoundingClientRect(); return r.y + r.height / 2; }) > a2.y ? 40 : -40) };   /* 종이 밖으로는 나가지 않으므로 가운데 쪽으로 끈다 */ await drag(a2, b2); await wait(400); const c2 = await box(); check(Math.hypot(c2.x - b2.x, c2.y - b2.y) < 6, `두 번째 스티커도 따라온다 (${Math.round(c2.y - a2.y)} / ${Math.round(b2.y - a2.y)})`); await shot('stickers');
  await tap('#tab-draw'); await wait(300); const mid = await js(() => { const r = document.getElementById('paper').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height * .2, w: r.width }; }), dry = await pixels(); await drag({ x: mid.x - mid.w * .25, y: mid.y }, { x: mid.x + mid.w * .25, y: mid.y + 30 }); await wait(400); check(diff(dry, await pixels()) > .05, '그림이 그려진다');
  if (await seen('#zoom-in')) {
    check(await js(() => document.getElementById('zoom-out').disabled), '기본 크기보다 작아지지 않는다'); await tap('#zoom-in'); await tap('#zoom-in'); await wait(500); check(await js(() => document.getElementById('zoom-fit').textContent) === '200%', '화면 확대'); await shot('zoom');
    check(await js(() => { const s = document.getElementById('deco-stage'); return s.scrollWidth <= s.clientWidth && s.scrollHeight <= s.clientHeight && visualViewport.scale < 1.01; }), '확대해도 스크롤이 없다'); await tap('#zoom-fit');
    if (touch) { const m = await js(() => { const r = document.getElementById('paper').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }), f = (id, s) => ({ type: 'pointer', id, parameters: { pointerType: 'touch' }, actions: [{ type: 'pointerMove', duration: 0, x: Math.round(m.x + s * 30), y: Math.round(m.y) }, { type: 'pointerDown', button: 0 }, { type: 'pointerMove', duration: 400, x: Math.round(m.x + s * 75), y: Math.round(m.y) }, { type: 'pointerUp', button: 0 }] });
      try { if (ios) await poke([-1, 1].map(s => [{ x: m.x + s * 30, y: m.y }, { x: m.x + s * 75, y: m.y }])); else await S('POST', '/actions', { actions: [f('f1', -1), f('f2', 1)] }); await wait(500); const z = await js(() => [document.getElementById('zoom-fit').textContent, visualViewport.scale]); check(parseInt(z[0]) > 150 && z[1] < 1.01, `두 손가락으로 확대된다 ${z}`); } catch (e) { say('참고: 두 손가락은 이 드라이버로 못 해 봤다 ' + e.message.slice(0, 160)); }
      if (!ios) await S('DELETE', '/actions').catch(() => {}); if (await js(() => !document.getElementById('zoom-out').disabled)) await tap('#zoom-fit'); }
  }
  await js(() => document.querySelectorAll('#cuts input')[0].click()); await wait(800);
  for (const t of ['stickers', 'text']) {   // 전체 보기의 사진을 눌러 그 컷으로 들어간다. 빈 자리를 고르려고 셋째 컷의 왼쪽을 누른다
    await tap('#tab-' + t); await js(() => document.querySelectorAll('#cuts input')[0].click()); await wait(700); const p = await js(() => { const r = document.getElementById('deco-view').getBoundingClientRect(); return { x: r.x + r.width * .2, y: r.y + r.height * (130 + 2.5 * 796) / 3600 }; });
    await drag(p, p); await wait(900); const k = await js(() => [...document.querySelectorAll('#cuts input')].findIndex(i => i.checked)); check(k === 3, `${t} 탭에서 사진을 누르면 그 컷이 열린다 (${k})`); }
  await shot('enter'); await js(() => document.querySelectorAll('#cuts input')[0].click()); await wait(800); await shot('whole'); await js(() => { const c = document.getElementById('finish'), one = () => [c.disabled, c.textContent.trim(), document.getElementById('undo').inert, document.getElementById('letters').inert, document.getElementById('tabbody').closest('.panel').inert, document.querySelector('#decorate .back').inert].join(); const r = []; c.addEventListener('click', () => queueMicrotask(() => r.push(one())), { once: true }); window.held = r; return 1; });
  await tap('#finish'); const made = await until(() => !document.getElementById('result').hidden, 90000, '완성'); await wait(1800); await shot('result'); { const h = await js(() => [window.held[0], document.getElementById('finish').disabled || document.getElementById('letters').inert]); check(h[0] === 'true,만드는 중…,true,true,true,false' && !h[1], '만드는 동안 편집이 잠기고 끝나면 풀린다 ' + h); }
  const jpg = await grab('#photo', 'result.jpg'), size = await js(() => [document.getElementById('photo').naturalWidth, document.getElementById('photo').naturalHeight]); check(jpeg(jpg) && size.join() === '1200,3600', `완성 사진 ${size} ${(jpg.length / 1e6).toFixed(1)}MB (${(made / 1000).toFixed(1)}초)`);
  { const p = await foot('#photo'), d = Object.entries(fontLooks).map(([f, l]) => [f, +diff(l, p).toFixed(2)]).sort((a, b) => a[1] - b[1]); check(d[0][0] === '손글씨' && d[0][1] < 12, '완성 사진의 아래 글씨가 고른 글꼴(손글씨)과 가장 가깝다 ' + d.join(' ')); }
  await errors('꾸미기와 완성');
  /* ---- 3. 저장 ---- */
  const verify = kind === 'mac-safari' ? (await import('./saved.mjs')).savedPhoto(out, jpg, say) : null;
  await tap('#save'); await wait(ios ? 4000 : 3500); say('저장 뒤 안내: ' + await js(() => document.getElementById('toast').textContent + ' / ' + document.getElementById('save-note').textContent).catch(e => e.message.slice(0, 100)));
  if (ios) {
    say(sh(`xcrun simctl io ${device.udid} screenshot ${path.join(out, 'share-sheet.png')}`).slice(0, 200));
    say(fails.length ? '여기까지 실패 ' + fails.length + '개' : '여기까지 모두 통과');
    const limit = p => Promise.race([p, wait(45000).then(() => { throw Error('드라이버가 답하지 않는다'); })]);   // 덤: 드라이버의 진짜 손가락
    try {
      await limit(S('POST', '/execute/sync', { script: 'window.onbeforeunload = null;', args: [] })); await limit(open()); await feed(); await until(() => !document.getElementById('pick').hidden && document.querySelectorAll('.shot').length === 4, 30000, '사진 불러오기'); await js(() => document.getElementById('to-deco').click()); await wait(2500);
      await js(() => document.getElementById('tab-stickers').click()); await label('#tabbody .opt', '눈사람'); await wait(1200); const at = () => js(() => { const r = document.querySelector('.stk.on').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; }), p = await at();
      await limit(hand(p, { x: p.x + 60, y: p.y - 50 })); await wait(800); const q = await limit(at()); say(`덤 [${kind}] 진짜 손가락으로 끌기: 60,-50만큼 끌었고 ${Math.round(q.x - p.x)}, ${Math.round(q.y - p.y)} 움직였다`);
    } catch (e) { say(`덤 [${kind}] 진짜 손가락으로 끌기: 못 해 봤다 (${e.message.slice(0, 160)})`); }
    say(sh(`xcrun simctl io ${device.udid} screenshot ${path.join(out, 'real-drag.png')}`).slice(0, 200));
  }
  else {
    if (verify) await verify();
    let file; for (let i = 0; i < 10 && !file; i++) { await wait(1000); if (android) { const l = sh('adb shell ls -l /sdcard/Download/'); if (/\.jpg/.test(l) && !/crdownload/.test(l)) { say(l); sh(`adb pull /sdcard/Download/. ${out}`); file = fs.readdirSync(out).filter(f => /YSM.*\.jpg$/i.test(f)).map(f => path.join(out, f))[0]; } } else { const d = path.join(os.homedir(), 'Downloads'); file = fs.readdirSync(d).filter(f => /\.jpe?g$/i.test(f)).map(f => path.join(d, f))[0]; } }
    if (check(!!file, '저장한 파일이 있다 ' + (file ? path.basename(file) : sh('ls -la ~/Downloads | tail -5')))) { const s = fs.readFileSync(file); check(jpeg(s) && s.length === jpg.length, `저장한 파일이 온전한 JPG다 ${(s.length / 1e6).toFixed(1)}MB`); }
  }
} catch (e) { check(false, '중단: ' + e.message.slice(0, 400)); await shot('stopped'); if (kind === 'mac-safari') { await encodes('멈춘 뒤').catch(() => {}); say('멈춘 뒤 WebGL2 ' + (await glWorks().catch(e => e.message) || '정상') + ', 안내 ' + await js(() => document.getElementById('toast').textContent).catch(() => '')); } await errors('멈춘 자리').catch(() => {}); if (ios) sh(`xcrun simctl io ${device.udid} screenshot ${path.join(out, 'stopped-device.png')}`); }
say(fails.length ? `\n실패 ${fails.length}개` : '\n모두 통과');
await Promise.race([S('DELETE', '').catch(() => {}), wait(5000)]); proc.kill(); process.exit(fails.length ? 1 : 0);
