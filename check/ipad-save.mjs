// 시뮬레이터의 보통 사파리(자동화 모드 아님)에서 진짜 터치로 '사진 저장' > 'Save Image'를 누르고, 사진 앱에 들어간 파일을 다시 푼다.
// 사용: IOS=18 node check/ipad-save.mjs ipad|iphone   꾸미기까지는 끼워 넣은 스크립트가 하고, 저장부터는 SavePhoto.swift가 손가락으로 한다.
import { execFileSync, spawn } from 'node:child_process';
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { decode, samePicture } from './saved.mjs';

const kind = process.argv[2] === 'iphone' ? 'iphone' : 'ipad', out = path.resolve('out/' + kind + '-save'); fs.mkdirSync(out, { recursive: true });
const say = t => { console.log(t); fs.appendFileSync(path.join(out, 'log.txt'), t + '\n'); };
const simctl = (...a) => execFileSync('xcrun', ['simctl', ...a], { encoding: 'utf8', maxBuffer: 1e8 });
const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript', mjs: 'text/javascript', css: 'text/css', wasm: 'application/wasm', webp: 'image/webp', png: 'image/png', jpg: 'image/jpeg', woff2: 'font/woff2', webmanifest: 'application/manifest+json' };

const drive = `const $ = id => document.getElementById(id), until = async f => { while (!f()) await new Promise(r => setTimeout(r, 250)); };
const tell = (p, body) => fetch(p, { method: 'POST', body });
try {
  await until(() => typeof $('go-shoot').onclick === 'function');
  const d = new DataTransfer();
  for (const n of ['group', 'front', 'glasses', 'front']) d.items.add(new File([await (await fetch('/check-photos/' + n + '.jpg')).blob()], n + '.jpg', { type: 'image/jpeg' }));
  $('files').files = d.files; $('files').dispatchEvent(new Event('change', { bubbles: true }));
  await until(() => !$('pick').hidden && document.querySelectorAll('.shot').length === 4); $('to-deco').click();
  await new Promise(r => setTimeout(r, 2500)); $('tab-stickers').click(); await new Promise(r => setTimeout(r, 500));
  [...document.querySelectorAll('#tabbody .opt')].find(b => [b.textContent.trim(), b.getAttribute('aria-label')].includes('눈사람')).click();
  await until(() => document.querySelector('.stk.on')); $('letter-next').click(); await new Promise(r => setTimeout(r, 1000));
  $('tab-text').click(); await new Promise(r => setTimeout(r, 500)); const line = document.querySelector('input[name=line]'); if (!line) throw Error('아래 글씨 칸이 없다');
  line.value = '우리 네 번째 겨울'; line.dispatchEvent(new Event('input', { bubbles: true })); line.dispatchEvent(new Event('change', { bubbles: true }));
  [...document.querySelectorAll('#tabbody .opt')].find(b => b.textContent.trim() === '손글씨').click(); await new Promise(r => setTimeout(r, 1500)); $('finish').click(); await until(() => !$('result').hidden);
  await tell('/result', await (await fetch($('photo').src)).blob());
} catch (e) { await tell('/failed', String(e && e.stack || e)); }`;   // 사이트의 보안 정책을 그대로 두려고 같은 출처의 파일로 준다
let got, failed;
const server = http.createServer((q, r) => {
  let p = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  if (q.method === 'POST') { const l = []; q.on('data', d => l.push(d)); q.on('end', () => { const b = Buffer.concat(l); if (p === '/result') got = b; else failed = b.toString(); r.end(); }); return; }
  if (p.endsWith('/')) p += 'index.html';
  if (p === '/check-drive.js') { r.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8' }); return r.end(drive); }
  const f = p.startsWith('/check-photos/') ? path.join('check/photos', path.basename(p)) : path.join('site', path.normalize(p));
  if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); }
  let b = fs.readFileSync(f); if (p === '/index.html') b = Buffer.from(b.toString().replace('</body>', '<script type="module" src="/check-drive.js"></script></body>'));
  r.writeHead(200, { 'content-type': TYPES[path.extname(f).slice(1)] ?? 'application/octet-stream', 'content-length': b.length }); r.end(b);
}).listen(8080);
const wait = ms => new Promise(r => setTimeout(r, ms));

let code = 1, shots;
try {
  const all = JSON.parse(simctl('list', 'devices', 'available', '--json')).devices;
  const want = kind === 'iphone' ? /^iPhone \d+( Pro)?$/ : /^iPad/;
  const k = Object.keys(all).filter(k => k.includes('iOS-' + (process.env.IOS ?? '')) && all[k].some(d => want.test(d.name))).sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  const device = (kind === 'ipad' && all[k].find(d => /^iPad (Pro|Air)/.test(d.name))) || all[k].find(d => want.test(d.name));
  say(`시뮬레이터 ${device.name} ${k.split('.').at(-1)}`);
  if (device.state !== 'Booted') simctl('boot', device.udid);
  simctl('bootstatus', device.udid, '-b');
  try { simctl('privacy', device.udid, 'grant', 'photos-add', 'com.apple.mobilesafari'); } catch (e) { say('참고: 사진 권한을 미리 주지 못했다 ' + e.message.slice(0, 160)); }
  const dcim = path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', device.udid, 'data/Media/DCIM');
  const files = () => fs.existsSync(dcim) ? fs.readdirSync(dcim, { recursive: true }).filter(f => /\.(jpe?g|heic|png)$/i.test(f)) : [];
  // 막 켜진 시뮬레이터는 주소 열기에 답하지 않을 때가 있다
  for (let i = 1; ; i++) { try { simctl('launch', device.udid, 'com.apple.mobilesafari'); await wait(5000); simctl('openurl', device.udid, 'http://localhost:8080/'); break; } catch (e) { say(`참고: 주소 열기 ${i}번째 실패 ${e.message.slice(0, 200)}`); if (i === 6) throw e; await wait(15000); } }
  let opened = false;   // 주소 열기가 성공했다고 하고도 첫 화면에 머무는 때가 있어, 페이지를 가져가지 않으면 다시 연다
  server.on('request', q => { if (q.url === '/') opened = true; });
  for (let i = 0; !got && !failed; i++) { if (!opened && i % 40 === 39) { say('참고: 페이지를 가져가지 않아 다시 연다'); try { simctl('openurl', device.udid, 'http://localhost:8080/'); } catch {} } if (i > 240) { simctl('io', device.udid, 'screenshot', path.join(out, 'stuck.png')); throw Error('꾸민 사진이 만들어지지 않았다'); } await wait(1000); }
  if (failed) throw Error('페이지: ' + failed);
  const made = path.join(out, 'result.jpg'); fs.writeFileSync(made, got);
  say(`꾸민 사진 ${got.length}바이트 ${decode(made, out).join('x')}`);
  const before = new Set(files()); say(`저장 전 사진 앱 파일 ${before.size}개`);
  let n = 0; shots = setInterval(() => spawn('xcrun', ['simctl', 'io', device.udid, 'screenshot', '--type=jpeg', path.join(out, `tap-${String(++n).padStart(2, '0')}.jpg`)], { stdio: 'ignore' }), 8000);
  const touch = () => new Promise(r => spawn('bash', ['check/save-photo.sh', device.udid, out], { stdio: 'inherit', timeout: 900000 }).on('exit', r));
  let test = await touch();   // 터치 도구가 사파리에 붙지 못하면 아무것도 누르지 않은 것이다. 그때만 다시 한다
  for (let i = 0; i < 2 && test !== 0 && /Failed to (launch|activate|get)|Timed out attempting to launch/.test(fs.readFileSync(path.join(out, 'native.log'), 'utf8')); i++) { say('참고: 터치 도구가 사파리에 붙지 못해 다시 한다'); fs.rmSync(path.join(out, 'native'), { recursive: true, force: true }); await wait(10000); test = await touch(); }
  clearInterval(shots); say('진짜 터치 시험 종료 코드 ' + test);
  let fresh = []; for (let i = 0; i < 20 && !fresh.length; i++) { await wait(1000); fresh = files().filter(f => !before.has(f)); }
  simctl('io', device.udid, 'screenshot', path.join(out, 'after-save.png'));
  if (fresh.length !== 1) throw Error(`사진 앱에 새 파일이 ${fresh.length}개다 ${fresh}`);
  await wait(1500); const saved = path.join(out, 'saved' + path.extname(fresh[0])); fs.copyFileSync(path.join(dcim, fresh[0]), saved);
  const size = decode(saved, out), same = fs.readFileSync(saved).equals(got), gap = samePicture(made, saved, out);
  say(`사진 앱에 저장된 DCIM/${fresh[0]} ${fs.statSync(saved).size}바이트, 다시 푼 크기 ${size.join('x')}, 원본과 바이트 ${same ? '같음' : '다름'}, 화소 평균 차이 ${gap.toFixed(2)}`);
  if (test !== 0 || size.join() !== '1200,3600' || gap > 3) throw Error('저장본이 완성 사진과 다르거나 터치 시험이 실패했다');
  say('통과: ' + (kind === 'iphone' ? '아이폰' : '아이패드') + ' 사진 앱 저장'); code = 0;
} catch (e) { say('실패: ' + e.message); }
clearInterval(shots); server.close(); process.exit(code);
