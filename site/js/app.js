// 화면 흐름과 상태. 시작 → 촬영 → 고르기 → 꾸미기 → 결과를 history에 쌓는다.
import { LAYOUTS } from './frames.js';
import { openCamera, closeCamera, listCameras, grabFrame, canvasToBlob, blobToCanvas } from './camera.js';
import * as sound from './sound.js';
import { env, touch, openExternal } from './inapp.js';
import { canShareFile, shareFile, download, copyText, qrCanvas } from './save.js';
import { wide, el, icon, pad, dateText, newDoc, prepare, prepareToSave, drawPaper, findFaces, composeFinal, movingPaper, movingCut } from './compose.js';
import { createEditor } from './decorate.js';

const $ = id => document.getElementById(id);
const BURST = 6, MAX_SHOTS = 12;
const CAM_KEY = 'ysm-photo-camera', TIMER_KEY = 'ysm-photo-timer';   // PC에서 고른 카메라와 촬영 시간만 기억한다
const siteUrl = location.href.split('#')[0];
const wait = ms => new Promise(ok => setTimeout(ok, ms));

// shots: { id, blob, url, mirror(보일 때 반전할지), clip(움직이는 네컷용), canvas·faces·person(꾸미기에서 채움) }
let shots = [], picks = [], doc = newDoc(), result = null, saved = false, nextId = 1;
let timer = savedTimer(), retake = null, screen = '';

/* ---- 화면 전환 ---- */
const can = {
  start: () => true, shoot: () => true, receive: () => true,
  pick: () => shots.length > 0, decorate: () => pickedEnough(), result: () => freshResult(),
};
const enter = { start: enterStart, shoot: enterShoot, pick: enterPick, decorate: enterDecorate, result: enterResult };
const leave = { shoot: leaveShoot, decorate: () => { making++; lock(false); editor.close(); }, result: () => { dropGif(); stopPeek(); } };

// 결과는 그때의 사진과 꾸민 내용으로만 유효하다. 하나라도 바뀌면 버린다.
const recipe = () => JSON.stringify([picks.map(id => [id, shots.find(s => s.id === id)?.rev]), doc]);
function freshResult() { if (result && result.recipe !== recipe()) dropResult(); return !!result; }
const lostRetake = state => state?.retake && !shots.some(s => s.id === state.retake);

function show(name) {
  if (!can[name]?.()) name = 'start';
  if ($('dlg').open) $('dlg').close();
  if (screen) leave[screen]?.();
  screen = name;
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name;
  scrollTo(0, 0);
  enter[name]?.();
  if (document.activeElement === document.body) $(name).querySelector('h1').focus({ preventScroll: true });
}
const depth = () => history.state?.depth ?? 0;
let at = 0, staying = false, era = 0;   // era: 새로 찍기마다 늘어 늦게 끝난 앞사람 작업을 버린다
function go(name, more) { history.pushState({ ...more, screen: name, depth: at = depth() + 1 }, ''); document.activeElement?.blur(); show(name); }
addEventListener('popstate', e => {
  if (location.hash.startsWith('#get=') && screen !== 'receive') return location.reload();
  const to = e.state?.depth ?? 0, stay = () => { staying = true; history.go(at - to); };
  if (staying) { staying = false; at = to; return; }
  if ($('dlg').open && to < at) { $('dlg').close(); return stay(); }   // 창이 떠 있으면 뒤로 가기는 창만 닫는다
  let name = e.state?.screen ?? 'start';
  if (name === 'shoot' && lostRetake(e.state) && shots.length) { name = 'pick'; history.replaceState({ screen: name, depth: to }, ''); }
  if (to > at && (!can[name]?.() || name === 'shoot' && lostRetake(e.state))) return stay();   // 갈 수 없는 앞 화면이면 제자리에 둔다
  if (name === 'start' && shots.length) { stopBurst(); stay(); return askLeave(); }
  at = to; document.activeElement?.blur(); show(name);
});
// 다음 사람에게 앞사람 사진이 보이지 않게, 시작 화면은 사진을 지워야만 갈 수 있다
const askLeave = () => askErase('처음으로 돌아갈까요?', '찍은 사진과 꾸민 내용을 모두 지워요.', '지우고 처음으로');
for (const b of document.querySelectorAll('[data-back]')) b.onclick = () => history.back();
addEventListener('beforeunload', e => { if (shots.length && !saved) e.preventDefault(); });

/* ---- 알림과 창 ---- */
let toastTimer;
function toast(text) {
  clearTimeout(toastTimer); ($('dlg').open ? $('dlg') : document.body).append($('toast')); $('toast').textContent = text; $('toast').classList.add('on');
  toastTimer = setTimeout(() => $('toast').classList.remove('on'), Math.max(3200, text.length * 110));
}
function dialog(title, body, buttons, onClose, look = '') {
  const d = $('dlg'); d.className = look;
  $('dlg-title').textContent = title; $('dlg-body').replaceChildren(...body); $('dlg-foot').replaceChildren(...buttons);
  // 닫힘은 조금 늦게 알려 온다. 그사이 새 창이 떴으면 앞 창의 것이니 넘긴다. 닫은 창에는 사진을 남기지 않는다.
  d.onclose = () => { if (d.open) return; d.onclose = null; onClose?.(); $('dlg-body').replaceChildren(); };
  d.showModal();
}
const btn = (text, onclick, main) => el('button', { type: 'button', className: main ? 'main small' : 'btn', onclick }, el('span', {}, text));
const closeBtn = (text = '닫기') => btn(text, () => $('dlg').close());
const askErase = (title, text, yes) => dialog(title, [el('p', {}, text)], [closeBtn('그대로 두기'), btn(yes, () => { $('dlg').close(); reset(); }, true)]);
async function copyAddress(tip = '') {
  toast(await copyText(siteUrl) ? '주소를 복사했어요.' + tip : `주소를 복사하지 못했어요. 직접 적어 주세요: ${siteUrl}`);
}

/* ---- 시작 ---- */
const outside = env.os === 'ios' ? '사파리' : '인터넷 앱(크롬, 삼성 인터넷)', openOut = env.os === 'ios' ? '사파리로 열기' : '인터넷 앱으로 열기';
const leaveApp = () => { if (!openExternal(siteUrl)) toast('이 앱에서는 바로 열 수 없어요. 주소를 복사해 사파리에 붙여 넣어 주세요.'); };
// 아이폰은 공유 창의 "이미지 저장"이라야 사진 앱에 들어간다. 안드로이드 공유 창에는 저장이 없어 바로 내려받는다.
const sheet = file => env.os === 'ios' && canShareFile(file);
// 카카오톡 같은 앱 안에서는 웹이 만든 사진을 저장하지 못한다. 다 꾸민 뒤에 알게 되지 않게 시작할 때 묻는다.
const trapped = env.app && !sheet(new File(['x'], 'x.jpg', { type: 'image/jpeg' }));
const begin = next => trapped ? dialog('여기서는 저장할 수 없어요', [el('p', {}, `이 앱 안에서는 사진을 만들어도 저장이 안 돼요. ${outside}에서 열면 바로 저장돼요.`)],
  [btn('그냥 해 보기', () => { $('dlg').close(); next(); }), btn(openOut, leaveApp, true)]) : next();
$('go-shoot').onclick = () => begin(() => { sound.unlock(); go('shoot'); });
$('go-files').onclick = () => begin(() => $('files').click());
$('add-files').onclick = $('trouble-files').onclick = () => $('files').click();
$('go-share').onclick = () => {
  const copy = () => copyAddress(' 대화창에 붙여 넣어 주세요.');
  if (!touch || !navigator.share) return copy();
  navigator.share({ title: 'YSM사진관 크리스마스 에디션', url: siteUrl }).catch(e => { if (e.name !== 'AbortError') copy(); });
};
let dressed = false;
function enterStart() {
  if (dressed) return;
  dressed = true;
  if (env.app) {
    $('inapp').hidden = false;
    $('inapp-text').textContent = trapped ? `이 앱 안에서는 사진을 저장할 수 없어요. ${outside}에서 열어 주세요.` : `${outside}에서 열면 더 잘 돼요.`;
    $('inapp-open').textContent = openOut; $('inapp-open').onclick = leaveApp;
    $('inapp-copy').onclick = () => copyAddress();
  }
  dressWide(); wide.addEventListener('change', dressWide);
  if (!navigator.connection?.saveData) (window.requestIdleCallback ?? (f => setTimeout(f, 1200)))(() => findFaces().catch(() => {}), { timeout: 4000 });
}
function dressWide() {
  if (!wide.matches || $('start-qr').childElementCount) return;
  $('start-qr').append(qrCanvas(siteUrl)); hangSample();
}
// 부스 옆에 거는 견본. 펠트 인형 사진을 실제 합성으로 만든다.
async function hangSample() {
  const demo = { ...newDoc(), date: false }, pics = [1, 2, 3, 4].map(n => {
    const img = new Image(); img.src = `assets/ui/scene-${n}.webp`; return img.decode().then(() => ({ img }), () => null);
  });
  const [cuts] = await Promise.all([Promise.all(pics), prepare(demo, true)]);
  const c = $('sample'); c.width = 360; c.height = 1080;
  drawPaper(c.getContext('2d'), 360, demo, i => cuts[i], true);
}

/* ---- 사진 불러오기 ---- */
if (!touch) $('files').accept += ',.heic,.heif';   // PC의 파일 창에 고효율 사진도 보이게. 폰은 image/*에 들어 있다
$('files').onchange = async e => {
  const files = [...e.target.files]; e.target.value = '';
  if (!files.length) return;
  const room = MAX_SHOTS - shots.length, bad = [];
  toast('사진을 불러오는 중이에요.');
  let added = 0;
  const mine = era;
  for (const f of files.slice(0, room)) {
    try {
      const c = await blobToCanvas(f), blob = await canvasToBlob(c); c.width = 0;
      if (mine !== era) return;   // 지운 뒤에 끝난 읽기는 버린다
      addShot(blob, false); added++;
    } catch { bad.push(f.name); }
  }
  if (mine !== era) return;
  const says = [];
  if (bad.length) says.push(`${bad.join(', ')} 파일은 읽지 못했어요. JPG나 PNG 사진으로 골라 주세요.`);
  if (files.length > room) says.push(`사진은 최대 ${MAX_SHOTS}장까지 담을 수 있어요.`);
  if (says.length) toast(says.join(' ')); else $('toast').classList.remove('on');
  if (!added) return;
  if (screen === 'pick') enterPick(); else go('pick');
};
function addShot(blob, mirror, clip) {
  const s = { id: nextId++, blob, url: URL.createObjectURL(blob), mirror, clip };
  shots.push(s); saved = false;
  if (picks.length < 4) picks.push(s.id);
  return s;
}
function dropShot(s) { if (undo?.s === s) dropUndo(); URL.revokeObjectURL(s.url); dropWork(s); }
const dropWork = s => { for (const c of [s.canvas, s.person]) if (c) c.width = 0; };
// 다시 찍기 바로 전의 사진 한 장. 고르기에서 한 번 되돌릴 수 있다
let undo = null;
function dropUndo() { if (undo) URL.revokeObjectURL(undo.was.url); undo = null; }
function swapPhoto(s, photo) { dropWork(s); Object.assign(s, photo, { canvas: null, faces: null, person: undefined, rev: (s.rev ?? 0) + 1 }); }

/* ---- 촬영 ---- */
let cam = null, camTry = 0, clipTimer = 0, burst = null, reel = [], facing = 'user';
// PC에서 직접 고른 카메라만 기억한다. chosen: 이번에 막 골라서 아직 켜 보지 않은 것
let camId = touch ? undefined : savedCam(), chosen = false;
let snaps = 0, tail = Promise.resolve();   // '바로 찍기': 담는 중인 장수와 그 순서
function savedCam(id) {
  try { if (id === undefined) return localStorage.getItem(CAM_KEY) || undefined; id ? localStorage.setItem(CAM_KEY, id) : localStorage.removeItem(CAM_KEY); } catch {}
}
function savedTimer(v) {
  try {
    if (v === undefined) { const n = +localStorage.getItem(TIMER_KEY); return [3, 5, 10].includes(n) ? n : 5; }
    localStorage.setItem(TIMER_KEY, v);
  } catch {}
}

for (const [id, L] of Object.entries(LAYOUTS)) $('shoot-layout').append(radio('layout', id, id === doc.layout, () => { doc.layout = id; syncShoot(); }, shapeOf(L), el('span', { className: 'nm' }, L.name)));
for (const n of [3, 5, 10]) $('shoot-timer').append(radio('timer', n, n === timer, () => { timer = n; savedTimer(n); syncShoot(); }, el('span', {}, `${n}초`)));
function radio(name, value, checked, onpick, ...face) {
  return el('label', {}, el('input', { type: 'radio', name, value, checked, onchange: onpick }), ...face);
}
// 구경하는 포즈. 그림은 assets/poses/{solo,duo,group}-{1~6}.webp, 못 받으면 이름만 남는다
const POSES = {
  solo: ['혼자', '브이', '꽃받침', '볼 콕', '머리 위 하트', '만세', '손가락 하트'],
  duo: ['둘이', '둘이 하트', '등 맞대기', '볼 맞대고 브이', '어깨동무', '마주 보고 웃기', '모자 씌워 주기'],
  group: ['여럿이', '다 함께 만세', '얼굴 쌓기', '한 줄 어깨동무', '손 한데 모으기', '가리키며 놀라기', '다 함께 브이'],
};
function showPoses(who) {
  $('pose-list').replaceChildren(...POSES[who].slice(1).map((name, i) => el('li', {},
    el('img', { alt: '', width: 360, height: 300, loading: 'lazy', onerror() { this.remove(); }, src: `assets/poses/${who}-${i + 1}.webp` }), name)));
}
for (const [who, [name]] of Object.entries(POSES)) $('pose-who').append(radio('who', who, who === 'solo', () => showPoses(who), el('span', {}, name)));
showPoses('solo');
// 폰은 같은 포즈를 창으로 옮겨 보여 주고, 닫으면 조작판에 돌려놓는다
$('pose-open').onclick = () => dialog('포즈가 고민이라면', [$('poses')], [closeBtn()], () => $('burst').before($('poses')));
function shapeOf(L) {
  const box = el('span', { className: 'shape' }); box.style.aspectRatio = `${L.w} / ${L.h}`;
  for (const c of L.cuts) {
    const i = el('i'); i.style.cssText = `left:${c.x / L.w * 100}%;top:${c.y / L.h * 100}%;width:${c.w / L.w * 100}%;height:${c.h / L.h * 100}%`;
    box.append(i);
  }
  return box;
}
$('sound').onclick = () => { sound.setMuted(!sound.isMuted()); syncToggles(); if (!sound.isMuted()) sound.tick(); };
function syncToggles() {
  $('sound').setAttribute('aria-pressed', String(!sound.isMuted()));
  $('sound').querySelector('use').setAttribute('href', sound.isMuted() ? '#i-mute' : '#i-sound');
}
$('swap-cam').onclick = () => { facing = facing === 'user' ? 'environment' : 'user'; startCamera(); };
$('cam-list').onchange = e => { camId = e.target.value; chosen = true; e.target.blur(); startCamera(); };
const cameras = async () => (await listCameras()).filter(c => c.deviceId);   // 허용하기 전에는 이름도 번호도 비어 있다
// 켜졌든 못 켰든 다시 읽어서, 켜지지 않는 카메라에서도 다른 카메라로 빠져나갈 수 있게 한다
async function syncCameras() {
  const all = await cameras(), many = all.length > 1, now = cam?.deviceId || camId, list = $('cam-list');
  $('swap-cam').hidden = !touch || !many; $('cam-pick').hidden = touch || !many;
  if (touch) return;
  list.replaceChildren(...all.map((c, i) => el('option', { value: c.deviceId }, c.label.replace(/\s*\([0-9a-f]{4}:[0-9a-f]{4}\)\s*$/i, '').trim() || `카메라 ${i + 1}`)));
  if (all.some(c => c.deviceId === now)) list.value = now;
  else { list.prepend(el('option', { value: '', disabled: true, hidden: true }, '골라 주세요')); list.value = ''; }
}
navigator.mediaDevices?.addEventListener?.('devicechange', () => { if (screen === 'shoot') syncCameras(); });

function enterShoot() {
  retake = history.state?.retake ?? null;
  $('drape').className = 'drape'; $('trouble').hidden = true;
  for (const r of document.getElementsByName('layout')) r.checked = r.value === doc.layout;
  for (const r of document.getElementsByName('timer')) r.checked = +r.value === timer;
  // 고르기에 보이던 번호로 부르고, 번호가 없는 사진도 알아보게 견본을 함께 둔다
  const s = shots.find(x => x.id === retake), no = picks.indexOf(retake) + 1, h = $('shoot').querySelector('h1');
  $('shoot').classList.toggle('retaking', !!s); h.classList.toggle('sr', !s);
  h.textContent = !s ? '촬영' : no ? `${no}번 사진 다시 찍기` : '이 사진 다시 찍기';
  $('retake-pic').replaceChildren(...s ? [thumb(s)] : []);
  $('shoot').querySelector('[data-back] span').textContent = s ? '취소' : '처음으로';
  syncToggles(); syncShoot(); startCamera();
  findFaces().catch(() => {});   // 꾸미기에서 바로 쓸 수 있게 미리 받아 둔다
}
function leaveShoot() { stopBurst(); shutCamera(); retake = null; $('retake-pic').replaceChildren(); }
function shutCamera() {
  camTry++; clearInterval(clipTimer); clipTimer = 0;
  if (cam) { cam.onLost = null; closeCamera(cam); cam = null; }
  reel = []; $('finder').classList.remove('mirror');
}
const setReady = on => { $('fire').disabled = $('now').disabled = !on; };

const TROUBLE = {
  denied: ['카메라가 막혀 있어요', env.os === 'ios' ? '설정 > 앱 > Safari > 카메라를 "허용"으로 바꾸거나, 주소창 왼쪽 단추에서 웹 사이트 설정을 열어 카메라를 허용해 주세요.' : '주소창 왼쪽의 자물쇠나 설정 단추를 누르고 카메라를 "허용"으로 바꿔 주세요.\n그다음 다시 켜기를 눌러 주세요.'],
  notfound: ['카메라를 찾지 못했어요', '카메라를 연결한 뒤 다시 켜거나, 가지고 있는 사진을 불러와 만들 수 있어요.'],
  busy: ['다른 앱이 카메라를 쓰고 있어요', '화상 회의나 카메라 앱을 닫고 다시 켜 주세요.'],
  insecure: ['이 주소에서는 카메라를 켤 수 없어요', '주소가 https:// 로 시작하는지 확인하고 다시 열어 주세요.'],
  unsupported: ['이 브라우저는 카메라를 열지 못해요', '크롬이나 사파리에서 열거나, 가지고 있는 사진을 불러와 주세요.'],
  unknown: ['카메라를 켜지 못했어요', '잠시 뒤 다시 켜 주세요. 계속 안 되면 사진을 불러와 만들 수 있어요.'],
  lost: ['카메라가 멈췄어요', '화면이 꺼졌거나 다른 앱으로 넘어갔어요. 찍어 둔 사진은 그대로 있어요.'],
};
function trouble(code) {
  const [title, text] = TROUBLE[code] ?? TROUBLE.unknown;
  $('trouble').querySelector('h2').textContent = title; $('trouble').querySelector('p').textContent = text;
  $('trouble').hidden = false; $('finder').hidden = true; setReady(false);
  syncCameras().then(() => { if (!$('cam-pick').hidden) $('trouble').querySelector('p').textContent = text + '\n카메라 칸에서 다른 카메라를 골라도 돼요.'; });
}
$('retry').onclick = () => startCamera();

async function startCamera() {
  shutCamera();
  const mine = camTry;
  $('trouble').hidden = true; $('finder').hidden = false; setReady(false);
  $('wait').hidden = $('drape').classList.contains('open');
  const forget = () => { savedCam(''); camId = undefined; };
  const slow = setTimeout(syncCameras, 2000);   // 응답 없는 카메라를 기다리는 동안에도 다른 것을 고를 수 있게
  try {
    if (camId && !chosen) {
      const all = await cameras();
      if (mine !== camTry) return;
      if (all.length && !all.some(c => c.deviceId === camId)) forget();
    }
    const got = await openCamera({ facing, deviceId: camId, into: $('finder') });
    if (mine !== camTry) return closeCamera(got);   // 기다리는 사이 화면을 떠났다
    cam = got;
    if (camId && cam.deviceId !== camId) forget();   // 다른 카메라가 대신 켜졌다
    else if (chosen) savedCam(camId);
    chosen = false;
  } catch (e) {
    if (mine !== camTry) return;
    if (camId && e.code !== 'denied') {
      if (!chosen) { forget(); return startCamera(); }
      savedCam('');
    }
    return trouble(e.code);
  } finally { clearTimeout(slow); }
  cam.onLost = lost;
  $('wait').hidden = true; setReady(true);
  $('finder').classList.toggle('mirror', mirror());
  clipTimer = setInterval(keepClip, 118);   // 언제 눌러도 움직이는 네컷 장면을 담아 둔다
  fitFinder();
  openDrape();
  if (!document.activeElement || document.activeElement === document.body || document.activeElement.tagName === 'H1') $('now').focus({ preventScroll: true });
  syncCameras();
}
function openDrape() {
  const d = $('drape');
  if (d.classList.contains('open')) return;
  d.classList.add('open'); setTimeout(() => d.classList.add('gone'), 950);
}
function lost() {
  if (screen !== 'shoot' || !cam) return;
  stopBurst(); shutCamera(); trouble('lost');
}
// 다른 앱에 갔다 오면 카메라를 한 번 다시 켠다. 셔터는 누르지 않고 찍은 장수에서 이어 찍게 한다.
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { away = screen === 'shoot' && !!cam; lost(); } else if (away) { away = false; if (screen === 'shoot') startCamera(); }
});
let away = false;

function fitFinder() {
  if (screen !== 'shoot') return;
  const box = $('finder-stage'), c = LAYOUTS[doc.layout].cuts[0], css = getComputedStyle(box), low = innerHeight <= 520;
  fitTaken(c, low);
  const pad = wide.matches && !low ? burst ? 40 : 72 : low ? 16 : 24, edge = wide.matches && !low ? 48 : 12;
  const k = Math.min((box.clientWidth - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - pad) / c.w, (box.clientHeight - parseFloat(css.paddingTop) - edge) / c.h);
  const w = Math.max(80, Math.floor(c.w * k)), h = Math.max(80, Math.floor(c.h * k));
  $('finder').style.width = w + 'px'; $('finder').style.height = h + 'px';
  $('count').style.setProperty('--fx', $('finder').offsetLeft + 'px'); $('count').style.setProperty('--fy', $('finder').offsetTop + 'px');
}
// 찍은 사진을 첫 컷의 비율 그대로, 남는 자리에 가장 크게 들어가는 칸 수로 놓는다
function fitTaken(c, low) {
  $('shoot').style.setProperty('--cut', c.w / c.h);
  if ($('burst').hidden) return;
  const box = $('finder-stage'), list = $('taken'), gap = parseFloat(getComputedStyle(list).columnGap), W = list.clientWidth, high = id => $(id).offsetHeight;
  let H;
  if (!wide.matches) {   // 세로 화면은 카메라가 먼저다. 사진 줄에는 남는 높이를 주되 이만큼은 늘 지킨다
    const all = box.clientHeight - parseFloat(getComputedStyle(box).paddingTop) - 12 + list.offsetHeight;
    H = Math.max(burst ? 112 : 98, all - (box.clientWidth - 24) * c.h / c.w);
  } else if (burst) H = box.clientHeight - high('now') - high('stop') - (low ? high('nth') + 54 : 74);
  else H = $('burst').clientHeight - (low ? 0 : high('nth') + 10);
  const fit = cols => { const rows = BURST / cols; return Math.floor(Math.min((W - gap * (cols - 1)) / cols, (H - gap * (rows - 1)) / rows * c.w / c.h)); };
  const [a, b] = wide.matches && burst ? [2, 3] : [3, 6], cols = fit(b) > fit(a) ? b : a;
  list.style.setProperty('--cols', Math.min(cols, quota())); list.style.setProperty('--cell', Math.max(24, fit(cols)) + 'px');
}
new ResizeObserver(fitFinder).observe($('finder-stage'));

const mirror = () => cam?.facing !== 'environment';

const quota = () => retake ? 1 : BURST;
const bursted = () => retake ? [] : shots.filter(s => s.burst);
function syncShoot() {
  const n = bursted().length, on = !!burst, pc = touch ? '' : ' 스페이스바를 누르면 바로 찍혀요.';
  const [label, note] = retake ? ['한 장 다시 찍기', '이 사진 한 장만 바꿔요.']
    : n >= BURST ? ['새로 6장 촬영', '전에 찍은 6장을 지우고 다시 찍어요.']
    : n ? ['이어서 촬영', `${timer}초마다 남은 ${BURST - n}장을 이어 찍어요.`]
    : ['촬영 시작', `${timer}초마다 6장을 찍고 4장을 골라요.${pc}`];
  $('fire').querySelector('span').textContent = label; $('shoot-say').textContent = note;
  $('shape-say').hidden = doc.layout !== 'feature'; $('fill-say').hidden = !!retake || !shots.length || shots.length >= 4; $('shoot-panel').classList.toggle('has-shots', n > 0);
  $('to-pick').hidden = !shots.length || !!retake; $('to-pick').textContent = `고르러 가기 (${shots.length}장)`;
  $('taken').replaceChildren(...Array.from({ length: quota() }, (_, i) => { const s = bursted()[i]; return el('li', { className: i === n - 1 ? 'new' : i === n ? 'next' : '' }, s ? thumb(s) : null); }));
  $('burst').hidden = !(on || n > 0);
  $('nth').textContent = `${Math.min(n + snaps + 1, quota())} / ${quota()}`;
  $('now').classList.toggle('main', on);   // 세는 동안에는 바로 찍기가 주 단추가 된다
  $('fire').hidden = on; $('stop').hidden = !on;
  fitFinder();
}
function thumb(s) { const i = el('img', { src: s.url, alt: '' }); if (s.mirror) i.style.transform = 'scaleX(-1)'; return i; }
$('to-pick').onclick = async () => { await tail; if (screen === 'shoot') go('pick'); };   // 담는 중인 사진까지 데려간다
// 0에 맞춰 저절로 찍힌 순간의 누름은 그 한 장으로 친다. 바로 찍기로 찍은 뒤에는 곧바로 또 눌러도 된다
const shootNow = () => { if (!burst) snap(); else if (performance.now() - burst.zero > 500) burst.now = true; };
$('now').onclick = shootNow;
$('fire').onclick = startBurst;
// 셔터가 이미 눌렸으면 그 장을 다 담은 뒤 멈춘다
$('stop').onclick = () => { if (burst?.saving) burst.stop = true; else if (burst) endBurst(); };
function endBurst() { stopBurst(); if (!retake && shots.length) go('pick'); }
// 스페이스는 바로 찍기. 키보드로 옮겨 다니는 중인 단추에서는 그 단추를 누르는 키로 남겨 둔다.
let spaceShot = false;
addEventListener('keydown', e => {
  if (e.code !== 'Space' || screen !== 'shoot' || $('dlg').open) return;
  const on = e.target.closest?.('button, input, select, a'), now = $('now');
  if (on && (now.disabled || on.matches('select') || !on.matches('#now, #fire') && on.matches(':focus-visible') && !on.checked)) return;
  e.preventDefault(); if (e.repeat || now.disabled) return;
  spaceShot = true; shootNow();
});
addEventListener('keyup', e => { if (e.code === 'Space' && spaceShot) { spaceShot = false; e.preventDefault(); } });   // 뗄 때 단추가 한 번 더 눌리지 않게

async function startBurst() {
  if (burst || snaps || !cam) return;
  sound.unlock();
  if (!retake) clearFull();
  $('toast').classList.remove('on');
  const run = burst = { now: false, zero: -Infinity };
  const from = $('finder').getBoundingClientRect();
  $('shoot').classList.add('shooting');
  syncShoot(); glide(from); $('now').focus({ preventScroll: true });
  try {
    while (burst === run && (retake || bursted().length < BURST)) {
      if (!await countdown(run)) return;
      await capture(run);
      if (burst !== run) return;
      if (retake) { stopBurst(); return history.back(); }
      if (run.stop) return endBurst();
      syncShoot();
      if (bursted().length < BURST) for (let t = 0; t < 700 && !run.now; t += 35) await wait(35);   // 숨 돌리는 사이에도 바로 찍기는 기다리지 않는다
    }
    if (burst !== run) return;
    await wait(500);
    if (burst === run) { stopBurst(); go('pick'); }
  } catch (e) {
    console.warn(e); if (burst !== run) return;
    if (run.stop) endBurst(); else stopBurst();
    toast('사진을 담지 못했어요. 다시 찍어 주세요.');
  }
}
// 조작판이 사라질 때 카메라가 튀지 않게 있던 자리에서 이어서 움직인다
function glide(from) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const to = $('finder').getBoundingClientRect(), transformOrigin = '0 0';
  $('finder').animate([{ transformOrigin, transform: `translate(${from.x - to.x}px, ${from.y - to.y}px) scale(${from.width / to.width})` }, { transformOrigin, transform: 'none' }], { duration: 300, easing: 'ease-out' });
}
function clearFull() {
  if (bursted().length < BURST) return;
  bursted().forEach(dropShot);
  shots = shots.filter(s => !s.burst); picks = picks.filter(id => shots.some(s => s.id === id));
}
// '바로': 누른 순간의 화면을 잡아 두고, 누른 순서대로 담는다
function snap() {
  if (burst || !cam || $('now').disabled || snaps && (retake || bursted().length + snaps >= BURST)) return;
  const target = retake, mine = era, before = tail;
  sound.unlock(); $('toast').classList.remove('on');
  if (!target) clearFull();
  snaps++;
  const shot = expose([...reel]);
  shot.catch(() => {});
  syncShoot();
  tail = before.then(async () => {
    let got;
    try { got = await shot; } catch (e) { console.warn(e); }
    snaps--;
    if (mine !== era || screen !== 'shoot' || retake !== target) return;
    if (!got) { syncShoot(); return toast('사진을 담지 못했어요. 다시 찍어 주세요.'); }
    store(got);
    if (target) { setReady(false); return history.back(); }
    syncShoot();
    if (bursted().length >= BURST) finishSnaps(mine);
  });
}
// 연달아 누르던 손이 다음 화면의 단추를 누르지 않게 잠깐 쉬었다 넘어간다
async function finishSnaps(mine) {
  setReady(false); await wait(500);
  if (mine !== era || screen !== 'shoot') return;
  if ($('dlg').open) setReady(!!cam); else go('pick');
}
async function countdown(run) {
  const until = performance.now() + timer * 1000; let shown = 0;
  for (;;) {
    const left = until - performance.now();
    if (burst !== run) return false;
    if (run.now || left <= 0) return true;   // 바로 찍기: 기다리지 않고 지금 장면을 찍는다
    const n = Math.ceil(left / 1000);
    if (n !== shown) { shown = n; $('count').textContent = n; sound.tick(); if (n === 1) $('shoot').classList.add('lit'); }
    await wait(Math.min(40, Math.max(4, left)));
  }
}
let filming = false;
function keepClip() {
  if (!cam || filming) return;   // 느린 폰에서는 앞 장면을 다 담을 때까지 건너뛴다. 밀리면 단추가 늦게 눌린다
  filming = true;
  const c = grabFrame(cam.video, 480);   // 꾸밈은 꾸미기에서 입힌다
  if (reel.length >= 12) reel.shift();
  reel.push(canvasToBlob(c, 'image/jpeg', .85).catch(() => null).finally(() => { c.width = 0; filming = false; }));
}
async function capture(run) {
  if (!run.now) run.zero = performance.now();
  run.now = false; run.saving = true;
  const shot = expose(reel);
  $('count').textContent = ''; $('shoot').classList.remove('lit');
  const got = await shot;
  run.saving = false;
  if (burst === run) store(got);
}
async function expose(clip) {
  const flip = mirror(), raw = grabFrame(cam.video);
  sound.shutter();
  const f = $('flash'); f.classList.remove('on'); void f.offsetWidth; f.classList.add('on');
  try { const [blob, ...frames] = await Promise.all([canvasToBlob(raw), ...clip]); return { blob, flip, frames: frames.filter(Boolean) }; } finally { raw.width = 0; }
}
function store({ blob, flip, frames }) {
  if (!retake) return addShot(blob, flip, frames).burst = true;
  const s = shots.find(x => x.id === retake); dropUndo();
  undo = { s, was: { blob: s.blob, url: s.url, mirror: s.mirror, clip: s.clip } };
  swapPhoto(s, { blob, url: URL.createObjectURL(blob), mirror: flip, clip: frames });
}
function stopBurst() {
  burst = null; $('count').textContent = ''; $('shoot').classList.remove('lit', 'shooting');
  syncShoot();
}

/* ---- 고르기 ---- */
function enterPick() {
  $('shots').replaceChildren(...shots.map((s, i) => {
    const b = el('button', { type: 'button', className: 'shot' }, thumb(s), el('b', { hidden: true }));
    b.onclick = () => choose(s);
    b.shot = s; b.no = i + 1;
    return el('li', {}, b, el('button', { type: 'button', className: 'tool', 'aria-label': `${i + 1}번째 사진 다시 찍기`, onclick() { sound.unlock(); go('shoot', { retake: s.id }); } }, icon('flip'), '다시 찍기'), el('button', { type: 'button', className: 'look', 'aria-label': `${i + 1}번째 사진 크게 보기`, onclick: () => lookAt(i) }, icon('look')));
  }));
  $('add-files').disabled = shots.length >= MAX_SHOTS;
  $('undo-shot').hidden = !undo;
  if (undo) $('undo-shot').setAttribute('aria-label', `이전 사진으로 되돌리기, ${shots.indexOf(undo.s) + 1}번째 사진`);
  syncPick();
}
$('undo-shot').onclick = () => {
  const { s, was } = undo; undo = null;
  URL.revokeObjectURL(s.url); swapPhoto(s, was); enterPick();
  $('shots').querySelectorAll('.shot')[shots.indexOf(s)].focus({ preventScroll: true });
  toast('이전 사진으로 되돌렸어요.');
};
function choose(s) {
  if (picks.includes(s.id)) picks = picks.filter(id => id !== s.id);
  else if (picks.length < 4) picks.push(s.id);
  else return toast('네 장을 다 골랐어요. 바꾸려면 고른 사진을 먼저 눌러 빼 주세요.');
  syncPick();
}
// 눈을 감았는지 크게 보며 앞뒤로 넘기고, 그 자리에서 고른다
function lookAt(i) {
  const turn = (d, name) => el('button', { type: 'button', className: 'turn', 'aria-label': name, onclick: () => show(i + d) }, icon('back'));
  const photo = el('div', { className: 'photo' }), pickBtn = btn('', () => { choose(shots[i]); show(i); }, true);
  const show = n => {
    i = (n + shots.length) % shots.length; const s = shots[i], no = picks.indexOf(s.id) + 1, img = thumb(s);
    img.alt = `${i + 1}번째 사진`; $('dlg-title').textContent = `${i + 1}번째 사진${no ? `, ${no}번 컷` : ''}`;
    photo.replaceChildren(img); pickBtn.firstChild.textContent = no ? '빼기' : '고르기';
  };
  let from = null;
  photo.onpointerdown = e => { from = e.clientX; };
  photo.onpointerup = e => { const d = e.clientX - (from ?? e.clientX); from = null; if (Math.abs(d) > 40) show(i + (d < 0 ? 1 : -1)); };
  photo.onpointercancel = () => { from = null; };
  dialog('', [el('div', { className: 'viewer' }, photo, turn(-1, '이전 사진'), turn(1, '다음 사진'))], [closeBtn(), pickBtn], () => { $('dlg').onkeydown = null; }, 'big');
  $('dlg').onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(i + d); } };
  show(i);
}
const pickedEnough = () => picks.length === Math.min(4, shots.length) && picks.length > 0;
function syncPick() {
  for (const b of $('shots').querySelectorAll('.shot')) {
    const n = picks.indexOf(b.shot.id) + 1, tag = b.querySelector('b');
    tag.hidden = !n; tag.textContent = n || '';
    b.setAttribute('aria-pressed', String(!!n)); b.setAttribute('aria-label', `${b.no}번째 사진${n ? `, ${n}번 컷으로 고름` : ''}`);
  }
  const left = Math.min(4, shots.length) - picks.length, count = n => ['', '한', '두', '세', '네'][n] + ' 장';
  $('to-deco').disabled = !pickedEnough();
  $('pick').querySelector('h1').textContent = left ? `${count(left)} 더 골라 주세요` : `${count(picks.length)}을 골라 뒀어요`;
  $('pick-note').textContent = left ? '누른 순서대로 들어가요.' : shots.length < 4 ? '빈 칸은 같은 사진으로 채워요.' : '바꾸려면 고른 사진을 눌러 빼세요.';
  drawPick();
}
let pickRun = 0;
async function drawPick() {
  const run = ++pickRun, L = LAYOUTS[doc.layout], c = $('pick-view'), box = c.parentElement, pad = getComputedStyle(box);
  const chosen = await Promise.all(picks.map(async id => {
    const s = shots.find(x => x.id === id), img = new Image(); img.src = s.url;
    return img.decode().then(() => ({ img, flip: s.mirror }), () => null);
  }));
  await prepare(doc, true);
  if (run !== pickRun || screen !== 'pick') return;
  const k = Math.min((box.clientWidth - 40) / L.w, (box.clientHeight - parseFloat(pad.paddingBottom) - parseFloat(pad.paddingTop)) / L.h), w = L.w * k;
  c.style.width = w + 'px'; c.style.height = L.h * k + 'px';
  c.width = w * Math.min(2, devicePixelRatio); c.height = Math.round(c.width * L.h / L.w);
  drawPaper(c.getContext('2d'), c.width, { ...doc, text: '' }, i => chosen[pickedEnough() ? i % chosen.length : i], true);
}
addEventListener('resize', () => { if (screen === 'pick') drawPick(); });
$('to-deco').onclick = () => go('decorate');

/* ---- 꾸미기 ---- */
const four = () => [0, 1, 2, 3].map(i => shots.find(s => s.id === picks[i % picks.length]));
const editor = createEditor({ $, toast, shapeOf });
function enterDecorate() {
  const list = four();
  list.forEach((s, i) => {
    const key = `${s.id}.${s.rev ?? 0}`;
    if (doc.cuts[i].shot !== key) doc.cuts[i] = { ...doc.cuts[i], shot: key, flip: s.mirror, zoom: 1, x: 0, y: 0, auto: 0 };   // 다시 찍은 사진은 꾸밈을 새로 시작한다
  });
  for (const s of shots) if (!list.includes(s)) { if (s.canvas) s.canvas.width = 0; s.canvas = null; s.person = undefined; }   // 고르지 않은 원본은 내려놓는다
  editor.open(doc, list);
}
// 저장에 쓸 그림과 글꼴을 모은다. 빠진 것이 있으면 ask로 묻는다('again', 'asis', 그만두면 null). 만들어도 되면 true
async function gather(ask) {
  for (;;) {
    const miss = await prepareToSave(doc); if (!miss.length) return true;
    const say = await ask(`못 받은 것: ${miss.join(', ')}. 인터넷 연결을 확인하고 다시 시도해 주세요. 그대로 두면 그림은 빠지고 글꼴은 다른 모양으로 나와요.`);
    if (say !== 'again') return say === 'asis';
  }
}
const askMissing = text => new Promise(ok => {
  const end = v => () => { ok(v); $('dlg').close(); };
  dialog('다 받지 못했어요', [el('p', {}, text)], [btn('그대로 저장', end('asis')), btn('다시 시도', end('again'), true)], () => ok(null));
});
let making = 0;   // 완성 작업의 번호. 꾸미기를 나가면 올려서 하던 작업을 버린다
function lock(on) { $('finish').disabled = on; $('finish').querySelector('span').textContent = on ? '만드는 중…' : '완성하기'; editor.lock(on); }
$('finish').onclick = async () => {
  if ($('finish').disabled) return;
  const mine = era, job = ++making, gone = () => job !== making || mine !== era;
  lock(true);
  try {
    await editor.settled();
    if (gone() || !await gather(text => gone() ? null : askMissing(text)) || gone()) return;
    const made = recipe(), paper = await composeFinal(doc, four());
    const blob = await canvasToBlob(paper, 'image/jpeg', .95); paper.width = 0;
    if (gone()) return;
    dropResult();
    const d = new Date(), name = `ysm-photo-${dateText(d).replaceAll('.', '')}-${pad(d.getHours())}${pad(d.getMinutes())}.jpg`;
    result = { recipe: made, file: new File([blob], name, { type: 'image/jpeg' }), url: URL.createObjectURL(blob) };
    saved = false;
    $('photo').src = result.url; await $('photo').decode().catch(() => {});
    if (gone()) return;
    // 잠그기 전에 시작된 일(스티커 받기, 늦은 얼굴 맞춤)이 꾸밈을 바꿨으면 사진과 어긋난다. 꾸미기에 남아 다시 만들게 한다
    if (!freshResult()) return toast('그사이 꾸민 내용이 바뀌었어요. 완성하기를 다시 눌러 주세요.');
    editor.learn(); fresh = true; go('result');
  } catch (e) {
    console.warn(e); if (!gone()) toast('사진을 만들지 못했어요. 다른 탭이나 앱을 닫고 다시 눌러 주세요.');
  } finally { if (job === making) lock(false); }
};

/* ---- 결과 ---- */
let fresh = false, gifUrl = null, gifJob = 0;
function enterResult() {
  const L = LAYOUTS[doc.layout], strip = doc.layout === 'strip';
  $('photo').width = L.w; $('photo').height = L.h;
  $('result').classList.toggle('tall', strip); $('result').classList.toggle('touch', touch);
  peek();
  $('sheet').replaceChildren(...Array.from({ length: strip ? 2 : 1 }, () => el('img', { src: result.url, alt: '' })));   // 세로 네컷은 2x6인치 두 장
  $('share').hidden = !canShareFile(result.file);
  $('save-note').replaceChildren(saveHelp(result.file), ...touch ? [] : [el('span', { id: 'print-say' }, `인쇄는 4x6인치 사진 종이에 맞춰요. ${strip ? '세로 네컷은 두 장이 나란히 나와요.' : '종이 한 장에 한 장이 나와요.'}`)]);
  $('photo').parentElement.parentElement.classList.toggle('drop', fresh);
  if (fresh) sound.bells();
  fresh = false;
}
// 움직이는 네컷 단추의 작은 견본. 완성 사진의 컷 하나를 먼저 보여 주고, 장면이 준비되면 움직인다
let peekJob = 0, peekTimer = 0;
function stopPeek() { peekJob++; clearInterval(peekTimer); }
async function peek() {
  stopPeek();
  const list = four(), i = list.findIndex(s => s.clip?.length), job = peekJob, c = $('gif-view'), ctx = c.getContext('2d'), alive = () => job === peekJob;
  $('gif').hidden = i < 0; if (i < 0) return;
  const box = LAYOUTS[doc.layout].cuts[i]; c.width = 200; c.height = Math.round(200 * box.h / box.w);
  ctx.drawImage($('photo'), box.x, box.y, box.w, box.h, 0, 0, c.width, c.height);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  await wait(700); if (!alive()) return;   // 사진이 내려오는 동안에는 일을 벌이지 않는다
  const move = await movingCut(doc, list, i, c.width, alive).catch(e => { console.warn(e); return null; });
  if (!alive() || !(move?.count > 1)) return;
  let n = 0;
  peekTimer = setInterval(() => { move.draw(ctx, Math.min(n, move.count - 1)); n = (n + 1) % (move.count + 4); }, 125);   // 끝에서는 정지 컷으로 잠깐 머문다
}
const saveHelp = file => sheet(file) ? '공유 창에서 "이미지 저장"을 고르면 사진 앱에 들어가요. 사진을 길게 눌러도 저장할 수 있어요.'
  : env.app ? `이 앱 안에서는 저장할 수 없어서 ${outside}에서 저장하도록 넘겨요.`
  : env.os === 'android' ? '갤러리의 다운로드 앨범에 저장돼요. 저장이 안 되면 사진을 길게 눌러 주세요.'
  : touch ? '저장이 안 되면 사진을 길게 눌러 저장해 주세요.' : '내려받기 폴더에 저장돼요.';
const TEXT = 'YSM사진관에서 찍었어요';
async function keep(file) {
  if (sheet(file)) {
    const r = await shareFile(file);
    if (r === 'shared') saved = true;
    if (r !== 'failed') return;
  }
  if (env.app) return moveOut(file);
  download(file); saved = true; toast('사진을 저장했어요.');
}
// 카카오톡 같은 앱 안 브라우저는 웹에서 만든 파일을 내려받지 못하고 깨진 파일만 남긴다.
// 기본 브라우저를 열어 그쪽으로 사진을 넘기고, 거기서 저장하게 한다.
async function moveOut(file) {
  const help = '넘기지 못했어요. 위 사진을 길게 눌러 저장해 보세요.', say = el('p', { role: 'status' }, `이 앱 안에서는 저장할 수 없어서 ${outside}에서 저장하도록 넘기고 있어요.`);
  const STATE = { waiting: '새로 열린 화면에서 사진을 받아 저장해 주세요. 열리지 않으면 아래 단추를 눌러 주세요. 이 화면은 닫지 마세요.', done: '사진을 넘겼어요. 새로 열린 화면에서 저장을 눌러 주세요.', failed: help, expired: help };
  const url = URL.createObjectURL(file), again = btn(openOut, () => openExternal(link.url), true);
  let link = null, over = false;
  again.hidden = true;
  dialog('사진 저장', [el('img', { src: url, alt: '저장할 사진' }), say], [closeBtn(), again], () => { over = true; link?.close(); URL.revokeObjectURL(url); });
  try {
    const { sendToPhone } = await import('./phone.js');
    const job = sendToPhone(file, s => { if (over) return; say.textContent = STATE[s] ?? say.textContent; if (s === 'done') saved = true; if (s === 'expired') again.hidden = true; });
    job.then(l => { if (over) l.close(); }, () => {});   // 창을 닫았거나 시간이 지난 뒤에 이어진 것
    link = await Promise.race([job, wait(20000)]);
    if (over) return;
    if (link && openExternal(link.url)) again.hidden = false; else throw Error('no-link');
  } catch { over = true; say.textContent = help; }
}
$('save').onclick = () => keep(result.file);
$('share').onclick = async () => {
  const r = await shareFile(result.file, TEXT);
  if (r === 'shared') saved = true;
  if (r === 'failed') toast('공유 창을 열지 못했어요. 사진 저장을 누른 뒤 보내 주세요.');
};
$('print').onclick = () => print();
$('redo').onclick = () => history.back();
$('again').onclick = () => askErase('새로 찍을까요?', `${saved ? '' : '아직 저장하지 않았어요. '}찍은 사진과 꾸민 내용을 모두 지우고 처음으로 돌아가요.`, '지우고 새로 찍기');
function reset() {
  const back = depth(); era++;
  editor.close(); editor.forget();
  shots.forEach(dropShot); shots = []; picks = []; doc = newDoc(); saved = false; retake = null; reel = [];
  dropResult(); $('shots').replaceChildren(); $('taken').replaceChildren(); $('photo').removeAttribute('src');
  for (const c of [$('pick-view'), $('deco-view'), $('gif-view')]) c.width = c.height = 1;
  if (back) history.go(-back); else show('start');
}
function dropResult() { dropGif(); stopPeek(); if (result) URL.revokeObjectURL(result.url); result = null; $('sheet').replaceChildren(); }
function dropGif() { gifJob++; if (gifUrl) URL.revokeObjectURL(gifUrl); gifUrl = null; }

$('phone').onclick = async () => {
  let link = null, over = false;
  const say = el('p', { role: 'status' }, '보낼 준비를 하고 있어요.'), spot = el('div');
  const help = '연결하지 못했어요. 사진 저장을 누른 뒤 카카오톡 나와의 채팅으로 보내면 폰에서 받을 수 있어요.';
  const STATE = { waiting: '폰 카메라로 QR을 비춰 주세요. 받을 때까지 이 창을 열어 두세요.', sending: '사진을 보내는 중이에요.', done: '폰으로 보냈어요. 폰에서 저장을 눌러 주세요.', failed: help, expired: '시간이 지나 QR을 닫았어요. 창을 닫고 다시 눌러 주세요.' };
  dialog('폰으로 받기', [spot, say, el('p', { className: 'note' }, 'QR을 찍은 사람은 이 사진을 받을 수 있어요. 창을 닫으면 더는 받을 수 없어요. 두 기기가 같은 와이파이일 때 가장 잘 돼요.')], [closeBtn()], () => { over = true; link?.close(); });
  try {
    const { sendToPhone } = await import('./phone.js');
    link = await sendToPhone(result.file, s => { say.textContent = STATE[s] ?? say.textContent; if (s === 'expired') { over = true; spot.replaceChildren(); } if (s === 'done') saved = true; });
    if (over) return link.close();
    const qr = qrCanvas(link.url);
    qr.setAttribute('role', 'img'); qr.setAttribute('aria-label', '폰으로 사진을 받는 QR 코드'); spot.append(qr);
  } catch { say.textContent = help; }
};

$('gif').onclick = async () => {
  const job = ++gifJob, bar = el('progress', { max: 1, value: 0, 'aria-label': '만드는 정도' }), say = el('p', { role: 'status' }, '찍기 직전의 움직임을 모으고 있어요.');
  dialog('움직이는 네컷', [say, bar], [closeBtn()], dropGif);
  try {
    const ask = text => new Promise(ok => {
      const before = say.textContent, end = v => () => { say.textContent = before; bar.hidden = false; $('dlg-foot').replaceChildren(closeBtn()); ok(v); };
      if (job !== gifJob) return ok(null);
      say.textContent = text; bar.hidden = true; $('dlg-foot').replaceChildren(btn('그대로 만들기', end('asis')), btn('다시 시도', end('again'), true));
    });
    if (!await gather(ask) || job !== gifJob) return;
    const { makeGif } = await import('./gif.js');
    const plan = await movingPaper(doc, four(), doc.layout === 'strip' ? 400 : 600, p => { if (job !== gifJob) throw Error('stop'); bar.value = p * .6; });
    const blob = await makeGif({ ...plan, draw(ctx, i) { if (job !== gifJob) throw Error('stop'); plan.draw(ctx, i); }, onProgress(p) { bar.value = .6 + p * .4; } });
    if (job !== gifJob) return;
    gifUrl = URL.createObjectURL(blob);
    const file = new File([blob], result.file.name.replace('.jpg', '.gif'), { type: 'image/gif' });
    $('dlg-body').replaceChildren(el('img', { src: gifUrl, alt: '움직이는 네컷 미리보기' }));
    $('dlg-foot').replaceChildren(closeBtn(), btn('GIF 저장', () => keep(file), true));
  } catch (e) {
    if (job !== gifJob) return;
    console.warn(e); bar.remove(); say.textContent = '움직이는 네컷을 만들지 못했어요. 창을 닫고 다시 눌러 주세요.';
  }
};

/* ---- 폰에서 받기 ---- */
async function receive(id) {
  const say = $('receive-text');
  $('got-retry').hidden = true; say.hidden = false; say.textContent = 'PC와 연결하고 있어요. PC 화면을 그대로 켜 두세요.';
  try {
    const { receiveFromPc } = await import('./phone.js');
    const file = await receiveFromPc(id, s => { if (s === 'receiving') say.textContent = '사진을 받고 있어요.'; });
    $('got').src = URL.createObjectURL(file); await $('got').decode();   // 열리지 않는 사진이면 다시 받게 한다
    $('receive').querySelector('h1').textContent = '사진이 왔어요'; say.hidden = true; $('got').hidden = $('got-save').hidden = $('got-note').hidden = false;
    $('got-note').textContent = saveHelp(file);
    $('got-save').onclick = () => keep(file);
  } catch {
    say.textContent = '사진을 받지 못했어요. PC에서 "폰으로 받기" 창이 열려 있는지, 두 기기가 같은 와이파이인지 보고 다시 받아 주세요.';
    $('got-retry').hidden = false; $('got-retry').onclick = () => receive(id);
  }
}
$('got-start').onclick = () => { history.replaceState({ screen: 'start', depth: 0 }, '', location.pathname + location.search); show('start'); };

/* ---- 첫 화면 ---- */
const get = location.hash.match(/^#get=([\w-]+)$/);
at = depth();   // 새로고침해도 뒤로 갈 깊이는 그대로다
history.replaceState({ screen: get ? 'receive' : 'start', depth: at }, '');
show(get ? 'receive' : 'start');
// 카카오톡과 라인은 열리자마자 기본 브라우저로 넘긴다. 다른 앱은 막혀 있으면 오류 화면이 떠서, 단추를 눌렀을 때만 보낸다.
const moving = env.app === 'kakaotalk' || env.app === 'line' && !location.search.includes('openExternalBrowser');
if (moving) openExternal(location.href);
if (get && moving) {   // 새로 열린 쪽과 여기서 한꺼번에 받지 않는다
  $('receive-text').textContent = `${outside}에서 사진을 받아요. 열리지 않았으면 아래 단추를 눌러 주세요.`;
  $('got-retry').hidden = false; $('got-retry').onclick = () => openExternal(location.href);
} else if (get) receive(get[1]);
