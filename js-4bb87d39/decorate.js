// 꾸미기 편집기. doc(꾸민 내용)만 바꾸고, 그림은 그때그때 doc에서 다시 만든다. 되돌리기는 doc의 JSON을 쌓아 둔다.
import { LAYOUTS, FRAMES, letterOf, STICKERS, STICKER_NAMES } from './frames.js';
import { BEAUTY, FILTERS, COLOR, defaultBeauty } from './beauty.js';
import { PROPS } from './props.js';
import { blobToCanvas } from './camera.js';
import { SCENES, loadCutter } from './cutout.js';
import { wide, frameOf, el, icon, pic, canvasOf, reuse, prepare, loadImage, ready, sceneSrc, renderCut, aimCuts, findFaces, beautyEngine, drawPhoto, drawPaper, slack, strokeLayer, drawStroke, drawStickers, stickerSize, dateText, FONTS } from './compose.js';

const TABS = [['frame', '프레임'], ['bg', '배경'], ['beauty', '보정'], ['color', '색감'], ['props', '소품'], ['stickers', '스티커'], ['text', '글씨'], ['draw', '그리기']];
const PER_CUT = { bg: ['bg'], beauty: ['level', 'beauty'], color: ['color'], props: ['props', 'mix'] };   // 컷마다 다르게 꾸미는 탭과 그 값
const ALL = [0, 1, 2, 3];
const SLOTS = [['head', '머리'], ['eyes', '눈'], ['nose', '코'], ['mouth', '입']];
const PENS = [['pen', '펜'], ['glitter', '반짝이'], ['erase', '지우개']];
const INKS = [['#FFFFFF', '눈색'], ['#A3182F', '크랜베리'], ['#1F4B3F', '솔잎'], ['#F3B94D', '황동'], ['#BFD9DA', '서리'], ['#10261F', '먹색']];
const NIBS = [[.008, '가는', 8], [.016, '중간', 14], [.032, '굵은', 22]];
const LEVELS = [['natural', '자연스럽게'], ['strong', '또렷하게'], ['off', '끄기']];
const levelValues = id => Object.fromEntries(Object.entries(defaultBeauty()).map(([k, v]) => [k, id === 'strong' ? Math.min(100, Math.round(v * 1.8)) : v]));
const ZOOMS = [1, 1.5, 2, 3, 4];   // 화면 확대 단추가 멈추는 배율
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = v => Math.round(v * 1e4) / 1e4;

export function createEditor({ $, toast, shapeOf }) {
  const stage = $('deco-stage'), paper = $('paper'), canvas = $('deco-view'), ctx = canvas.getContext('2d'), body = $('tabbody');
  let doc, shots = [], tab = 'frame', cut = null, open = false, sel = null, dragging = false, raw = false, zoom = 1, gliding = false, locked = false;   // locked: 완성하는 중. cut: 고른 컷, null이면 전체. gliding: 화면을 밀거나 확대하는 중
  let hist = [], cache = [], base = null, ink = null, raf = 0, stale = true, inkStale = true, looking = Promise.resolve(), cutting = looking, session = 0;
  let view = { x: 0, y: 0, w: 1, h: 1 }, full = { x: 0, y: 0, w: 1, h: 1 };   // 네컷에서 보이는 부분(0~1), 네컷 한 장이 #paper 안에서 차지하는 자리(화면 px)
  let faceState = 'wait';
  const pen = { kind: 'pen', color: INKS[1][0], w: NIBS[1][0] }, words = { text: '', font: FONTS[0].id, color: INKS[1][0] };

  /* ---- 되돌리기 ---- */
  function commit() {
    const now = JSON.stringify(doc);
    if (now === hist.at(-1)) return;
    hist.push(now); if (hist.length > 61) hist.shift();
    $('undo').disabled = hist.length < 2;
  }
  function undo() {
    if (!open || locked || hist.length < 2 || finger.size) return;
    hist.pop(); Object.assign(doc, JSON.parse(hist.at(-1)));
    if (!doc.stickers.some(s => s.id === sel)) sel = null;
    $('undo').disabled = hist.length < 2;
    prepare(doc).then(redraw); cutRow(); layout(); panel();
  }
  // 되돌릴 단계가 아닌 바꿈(자동 맞춤, 배경 실패)은 쌓아 둔 기록에도 똑같이 넣는다
  function amend(fn) {
    fn(doc);
    hist = hist.map(h => { const d = JSON.parse(h); fn(d); return JSON.stringify(d); }).filter((h, i, all) => h !== all[i - 1]);
    $('undo').disabled = hist.length < 2;
  }
  $('undo').onclick = undo;
  addEventListener('keydown', e => {
    if (!open || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && e.target.type !== 'text') { e.preventDefault(); undo(); }
  });
  const change = fn => { fn(); commit(); redraw(); };
  const now = () => doc.cuts[cut ?? 0];   // 조작판에 보여 줄 컷. 전체에서는 1번 컷
  const each = fn => (cut == null ? doc.cuts : [doc.cuts[cut]]).forEach(fn);

  /* ---- 무대 ---- */
  const L = () => LAYOUTS[doc.layout];
  const onStickers = () => tab === 'stickers' || tab === 'text';   // 붙인 것을 고르고 옮기는 탭
  const placing = () => onStickers() || tab === 'draw';
  const moving = () => cut != null && !placing();   // 사진을 끌어 자리를 맞출 때
  function layout() {
    if (!open) return;
    const { w: W, h: H, cuts } = L(), c = cuts[cut], rim = c && Math.min(c.w * .04, 34);   // 옆 컷이 보이지 않을 만큼만 둘레를 남긴다
    const all = c ? { x: (c.x - rim) / W, y: (c.y - rim) / H, w: (c.w + rim * 2) / W, h: (c.h + rim * 2) / H } : { x: 0, y: 0, w: 1, h: 1 };   // 100%에서 보이는 부분
    const [mx, my] = wide.matches ? [80, 32] : [24, 18], sw = Math.max(60, stage.clientWidth - mx), sh = Math.max(60, stage.clientHeight - my);
    const k = zoom * Math.min(sw / all.w / W, sh / all.h / H), w = Math.min(sw, all.w * W * k), h = Math.min(sh, all.h * H * k);   // 무대를 채울 때까지 커지고, 그 뒤로는 보이는 부분만 줄어든다
    view = { w: w / W / k, h: h / H / k, x: view.x, y: view.y };
    view.x = clamp(view.x, all.x, all.x + all.w - view.w); view.y = clamp(view.y, all.y, all.y + all.h - view.h);
    full = { w: W * k, h: H * k, x: -view.x * W * k, y: -view.y * H * k };
    paper.style.width = w + 'px'; paper.style.height = h + 'px';
    const cw = Math.round(Math.min(1400, w * Math.min(devicePixelRatio, 2))), ch = Math.round(cw * h / w);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
    paper.classList.toggle('touch', moving() || zoom > 1); paper.classList.toggle('pen', tab === 'draw'); paper.classList.toggle('edit', onStickers()); paper.classList.toggle('enter', cut == null && !placing());
    $('cuts').querySelectorAll('input').forEach((r, i) => { r.checked = i === (cut == null ? 0 : cut + 1); });
    const { text, lang } = letterOf(frameOf(doc), doc.lang), name = $('letter-name');
    if (name.textContent !== text) { name.textContent = text; name.lang = lang; }
    $('letters').classList.toggle('off', cut != null); stage.classList.toggle('whole', cut == null);
    $('zoom-fit').textContent = Math.round(zoom * 100) + '%'; $('zoom-out').disabled = zoom <= 1; $('zoom-in').disabled = zoom >= 4;
    marks(); inkStale = true; redraw();
  }
  function pan(x, y) { view.x += x; view.y += y; layout(); }
  // 화면의 (x, y)에 보이던 곳이 그 자리에 그대로 있게 확대한다
  function zoomTo(to, x, y) {
    const a = at({ x, y }), u = a.x / full.w, v = a.y / full.h;
    zoom = clamp(to, 1, 4); layout();
    const b = at({ x, y }); pan(u - b.x / full.w, v - b.y / full.h);
  }
  function step(to) { const r = stage.getBoundingClientRect(); zoomTo(to, r.left + r.width / 2, r.top + r.height / 2); }
  $('zoom-in').onclick = () => step(ZOOMS.find(z => z > zoom + .01) ?? 4);
  $('zoom-out').onclick = () => step(ZOOMS.findLast(z => z < zoom - .01) ?? 1);
  $('zoom-fit').onclick = () => step(1);
  // 두 언어뿐이라 어느 쪽으로 넘겨도 짝으로 간다
  $('letter-prev').onclick = $('letter-next').onclick = () => {
    change(() => { doc.lang = letterOf(frameOf(doc), doc.lang).lang === 'ko' ? 'en' : 'ko'; });
    layout(); prepare(doc).then(redraw); body.querySelector('.frames')?.refresh();
  };
  // 네컷 한 장이 캔버스에서 차지하는 자리
  const spot = () => { const k = canvas.width / full.w / view.w; return { x: full.x * k, y: full.y * k, w: full.w * k, h: full.h * k }; };
  function cutRow() {
    const face = i => { const p = el('img', { src: shots[i].url, alt: '', draggable: false }); if (doc.cuts[i].flip) p.style.transform = 'scaleX(-1)'; return el('span', { className: 'mini' }, p, el('b', {}, String(i + 1))); };
    $('cuts').replaceChildren(seg('꾸밀 컷', [[null, el('span', { className: 'whole' }, shapeOf(L()), '전체'), '전체'], ...ALL.map(i => [i, face(i), `${i + 1}번 컷`])], cut, enter));
  }
  function enter(i) {
    cut = i; raw = false; sel = null; zoom = 1;
    if (i != null && tab === 'frame') return choose('bg');
    layout(); panel();
  }
  new ResizeObserver(layout).observe(stage);

  function redraw() { stale = true; tick(); }
  function tick() { if (open && !raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  const shown = c => c.x / L().w < view.x + view.w && (c.x + c.w) / L().w > view.x && c.y / L().h < view.y + view.h && (c.y + c.h) / L().h > view.y;
  function photo(i) {
    const s = shots[i], c = doc.cuts[i];
    if (!s?.canvas || !shown(L().cuts[i])) return null;   // 안 보이는 컷은 다시 만들지 않는다
    const side = cut != null || zoom >= 2 ? (dragging ? 900 : 1280) : dragging ? 480 : 800;
    const key = JSON.stringify([s.id, s.rev, !!s.faces, !!s.person, raw, c.bg, c.level === 'off' ? 0 : c.beauty, c.color, c.props, c.mix, loaded]);
    // 화면을 움직이는 동안에는 크기만 다른 것을 새로 만들지 않는다
    if (cache[i]?.key !== key || cache[i].side !== side && !gliding) cache[i] = { key, side, img: renderCut(s, c, side, raw, cache[i]?.img) };
    return { ...c, img: cache[i].img };
  }
  function paint() {
    if (!open) return;
    const W = canvas.width, H = canvas.height, p = spot();
    if (stale || base?.width !== W || base.height !== H) {
      base = reuse(base, W, H); const g = base.getContext('2d');
      g.save(); g.translate(p.x, p.y); drawPaper(g, p.w, doc, photo); g.restore(); stale = false;
    }
    if (inkStale || !ink) { ink = strokeLayer(W, H, doc.strokes, ink, p); inkStale = false; }
    ctx.drawImage(base, 0, 0); ctx.drawImage(ink, 0, 0);
    ctx.save(); ctx.translate(p.x, p.y); drawStickers(ctx, p.w, p.h, doc.stickers); ctx.restore();
  }

  /* ---- 얼굴 찾기와 사람 오려내기 ---- */
  let loaded = 0;   // 소품과 배경 그림을 받을 때마다 올려 컷을 다시 만들게 한다
  const dress = () => prepare(doc).then(() => { loaded++; redraw(); });
  const cutPeople = () => { cutting = cutting.then(cutNew); };   // 차례로 해야 같은 사진을 두 번 오려내지 않는다
  async function cutNew() {
    const mine = session, gone = () => !open || mine !== session, waits = (c, i) => c.bg && shots[i].person === undefined;
    try {
      const arts = await Promise.all(doc.cuts.map(sceneSrc).filter(Boolean).map(loadImage));
      if (arts.includes(null)) throw Error('배경 그림을 받지 못함');
      if (gone() || !doc.cuts.some(waits)) return;
      const cutOut = await loadCutter();
      for (const s of new Set(shots)) {
        if (gone()) return;
        if (!doc.cuts.some((c, i) => shots[i] === s && waits(c, i))) continue;
        s.canvas ??= await blobToCanvas(s.blob);
        if (gone()) return;
        s.person = cutOut(s.canvas); redraw(); note(); await new Promise(r => setTimeout(r));
      }
    } catch (e) {
      console.warn(e); if (gone()) return;
      amend(d => d.cuts.forEach((c, i) => { const src = sceneSrc(c); if (waits(c, i) || src && !ready(src)) c.bg = ''; }));
      toast('배경을 바꾸지 못했어요. 인터넷 연결을 확인하고 다시 골라 주세요.'); panel(); redraw();
    }
  }
  async function look() {
    const mine = session, live = () => open && mine === session;
    faceState = 'wait';
    const aim = () => { amend(d => aimCuts(d, shots)); resync(); };
    for (const s of new Set(shots)) {
      s.canvas ??= await blobToCanvas(s.blob);
      if (!live()) return;
      redraw();
    }
    if (tab === 'color' || tab === 'bg') panel();
    cutPeople();
    try {
      const d = await findFaces();
      for (const s of new Set(shots)) { if (!live()) return; if (!s.faces) { s.faces = await d.still(s.canvas); if (!live()) return; aim(); redraw(); await new Promise(r => setTimeout(r)); } }
      faceState = 'ok';
    } catch (e) { console.warn(e); faceState = 'fail'; }
    if (live()) { redraw(); note(); }
  }
  function noteText() {
    const who = cut == null ? ALL : [cut], none = (list, why) => list.length ? (cut == null ? `${list.map(i => i + 1).join(', ')}번 컷에서는 ` : '이 컷에서는 ') + why : '';
    if (!beautyEngine().ok) return '이 브라우저에서는 배경, 얼굴 보정, 색감, 소품을 쓸 수 없어요. 프레임과 스티커는 그대로 쓸 수 있어요.';
    if (tab === 'bg') {
      const set = who.filter(i => doc.cuts[i].bg);
      return set.some(i => shots[i].person === undefined) ? '사람을 오려내는 중이에요.' : none(set.filter(i => !shots[i].person), '사람을 찾지 못해 배경을 바꿀 수 없어요.');
    }
    if (faceState === 'fail') return '얼굴 인식을 불러오지 못했어요. 색감은 쓸 수 있어요.';
    if (who.some(i => !shots[i].faces)) return '얼굴을 찾고 있어요.';
    return none(who.filter(i => !shots[i].faces.length), tab === 'props' ? '얼굴을 찾지 못해 소품을 씌울 수 없어요.' : '얼굴을 찾지 못했어요. 색감은 쓸 수 있어요.');
  }
  const again = () => tab !== 'bg' && faceState === 'fail' && beautyEngine().ok;
  function note() {
    const n = body.querySelector('.facenote'); if (!n) return;
    n.firstChild.textContent = noteText(); n.hidden = !noteText(); n.lastChild.hidden = !again();
  }
  const noteLine = () => el('div', { className: 'line facenote', role: 'status', hidden: !noteText() }, el('span', { className: 'hint' }, noteText()),
    el('button', { type: 'button', className: 'btn', hidden: !again(), onclick() { looking = look(); note(); } }, '다시 불러오기'));

  /* ---- 조작판 부품 ---- */
  function opt(face, on, onclick, label, cls = '') {
    return el('button', { type: 'button', className: 'opt ' + cls, 'aria-pressed': String(!!on), 'aria-label': label, onclick }, ...[face].flat());
  }
  function seg(title, list, value, onpick, cls = '') {
    const name = 'g' + Math.random().toString(36).slice(2);
    return el('fieldset', { className: 'seg ' + cls }, el('legend', { className: 'sr' }, title), ...list.map(([id, face, label]) =>
      el('label', {}, el('input', { type: 'radio', name, checked: id === value, 'aria-label': label, onchange: () => onpick(id) }), typeof face === 'string' ? el('span', {}, face) : face)));
  }
  function slider(name, min, max, get, set, step = 1, show = v => v) {
    const out = el('output', {}, String(show(get())));
    const input = el('input', { type: 'range', min, max, step, 'aria-label': name }); input.value = get();
    const fill = () => { input.style.setProperty('--p', (input.value - min) / (max - min) * 100 + '%'); out.textContent = show(+input.value); };
    fill();
    input.oninput = () => { dragging = true; set(+input.value); fill(); redraw(); };
    input.onchange = () => { dragging = false; set(+input.value); fill(); commit(); redraw(); };
    input.refresh = () => { input.value = get(); fill(); };
    return el('label', { className: 'slider' }, el('span', {}, name), out, input);
  }
  function toggle(name, on, onclick) {
    const b = el('button', { type: 'button', className: 'tool', 'aria-pressed': String(on) }, el('span', {}, name), el('i', { className: 'sw' }));
    b.onclick = () => { const v = b.getAttribute('aria-pressed') !== 'true'; b.setAttribute('aria-pressed', String(v)); change(() => onclick(v)); };
    return b;
  }
  const resync = () => { for (const i of body.querySelectorAll('input[type=range]')) i.refresh(); };
  const group = (title, ...kids) => el('div', { className: 'group' }, title && el('h2', {}, title), ...kids);
  const press = (box, on) => { for (const b of box.children) b.setAttribute('aria-pressed', String(b === on)); };

  /* ---- 탭 ---- */
  const PANELS = {
    frame() {
      const box = el('div', { className: 'frames' }, ...FRAMES.map(f => {
        const c = canvasOf(150, 150 * L().h / L().w), b = opt([c, el('span', {}, f.name)], doc.frame === f.id, () => { press(box, b); change(() => { doc.frame = f.id; }); layout(); prepare(doc).then(redraw); });
        b.refresh = () => { const mini = { ...doc, frame: f.id, stickers: [], text: '' }; prepare(mini, true).then(() => open && drawPaper(c.getContext('2d'), c.width, { ...mini, lang: doc.lang }, i => shots[i]?.canvas && { ...doc.cuts[i], img: shots[i].canvas }, true)); };
        b.refresh(); return b;
      }));
      box.refresh = () => { for (const b of box.children) b.refresh(); };
      return [seg('모양', Object.entries(LAYOUTS).map(([id, l]) => [id, shapeOf(l), l.name]), doc.layout, id => { change(() => { doc.layout = id; aimCuts(doc, shots); }); zoom = 1; cutRow(); layout(); panel(); }, 'shapes'), box];
    },
    bg() {
      if (!beautyEngine().ok) return [noteLine()];   // 사람 오려내기도 WebGL이 있어야 돌아간다
      const box = el('div', { className: 'tiles scenes' }, ...SCENES.map(s => {
        let face = s.thumb && pic(s.thumb);
        if (s.color) { face = el('i', { className: 'plain' }); face.style.background = s.color; }
        if (!face) {
          const n = s.id ? 16 : 160, img = shots[cut ?? 0].canvas;   // 작게 줄였다가 늘려 보여 주면 흐려진다
          face = canvasOf(n, n * .75); if (img) drawPhoto(face.getContext('2d'), { x: 0, y: 0, w: n, h: n * .75 }, img, { flip: now().flip });
        }
        const b = opt([face, el('span', {}, s.name)], now().bg === s.id, () => { press(box, b); change(() => each(c => { c.bg = s.id; })); dress(); cutPeople(); note(); });
        return b;
      }));
      return [noteLine(), box];
    },
    beauty() {
      const values = BEAUTY.map(b => slider(b.name, 0, 100, () => now().level === 'off' ? 0 : now().beauty[b.key], v => {
        each(c => {
          if (c.level === 'off') for (const k in c.beauty) c.beauty[k] = 0;
          c.level = 'own'; c.beauty[b.key] = v;
        });
        for (const r of levels.querySelectorAll('input')) r.checked = false;
      }));
      const levels = seg('보정 세기', LEVELS, now().level, id => {
        change(() => each(c => { c.level = id; if (id !== 'off') c.beauty = levelValues(id); }));
        resync();
      });
      const hold = el('button', { type: 'button', className: 'btn hold' }, '누르고 있으면 원본');
      const see = v => { if (raw !== v) { raw = v; redraw(); } };
      hold.onpointerdown = e => { hold.setPointerCapture(e.pointerId); see(true); };
      hold.onpointerup = hold.onpointercancel = hold.onlostpointercapture = hold.onblur = () => see(false);
      hold.onkeydown = e => { if (e.code === 'Space' || e.code === 'Enter') { e.preventDefault(); see(true); } };
      hold.onkeyup = () => see(false); hold.oncontextmenu = e => e.preventDefault();
      const can = beautyEngine().ok;   // 쓸 수 없는 조작은 보여 주지 않는다
      return [
        noteLine(), ...(can ? [el('div', { className: 'line between' }, levels, hold), el('div', { className: 'sliders' }, ...values)] : []),
        cut != null && group('사진 위치', el('p', { className: 'hint' }, '사진 크기를 키운 뒤 끌어서 맞춰요.'),
          el('div', { className: 'sliders' }, slider('사진 크기', 1, 3, () => now().zoom, v => { now().zoom = v; }, .01, v => v.toFixed(1) + '배'),
            slider('좌우 위치', -100, 100, () => Math.round(now().x * 100), v => { now().x = v / 100; }), slider('위아래 위치', -100, 100, () => Math.round(now().y * 100), v => { now().y = v / 100; }),
            toggle('좌우반전', now().flip, v => { now().flip = v; cutRow(); }))),
      ];
    },
    color() {
      const g = beautyEngine();
      if (!g.ok) return [noteLine()];
      const img = shots[cut ?? 0].canvas, thumb = img && canvasOf(150, 150 * img.height / img.width);
      thumb?.getContext('2d').drawImage(img, 0, 0, thumb.width, thumb.height);
      const box = el('div', { className: 'tiles filters' }, ...FILTERS.map(f => {
        const c = canvasOf(150, 150), b = opt([c, el('span', {}, f.name)], now().color.filter === f.id, () => { press(box, b); change(() => each(c => { c.color.filter = f.id; })); });
        if (thumb) drawPhoto(c.getContext('2d'), { x: 0, y: 0, w: 150, h: 150 }, g.render(thumb, thumb.width, thumb.height, [], null, { ...now().color, filter: f.id, amount: 100 }), { flip: now().flip });
        return b;
      }));
      const s = (name, key, a, b) => slider(name, a, b, () => now().color[key], v => each(c => { c.color[key] = v; }));
      return [box, toggle('자동 밝기', now().color.auto, v => each(c => { c.color.auto = v; })),
        el('div', { className: 'sliders' }, s('필터 세기', 'amount', 0, 100), ...COLOR.map(c => s(c.name, c.key, -50, 50)))];
    },
    props() {
      if (!beautyEngine().ok) return [noteLine()];
      const rows = SLOTS.map(([slot, name]) => {
        const box = el('div', { className: 'tiles' }, ...[null, ...PROPS.filter(p => p.slot === slot)].map(p => {
          const on = () => now().props[slot] === (p?.id ?? null) && !(slot === 'head' && now().mix);
          const b = opt(p ? [pic(p.src), el('span', {}, p.name)] : el('span', {}, '없음'), on(), () => {
            const id = p && !on() ? p.id : null;   // 쓰던 것을 다시 누르면 빠진다
            press(box, id ? b : box.firstChild); change(() => each(c => { c.props[slot] = id; if (slot === 'head') c.mix = false; })); dress();
            mix.setAttribute('aria-pressed', String(now().mix));
          }, p ? undefined : name + ' 소품 없음');
          return b;
        }));
        return group(name, box);
      });
      const mix = toggle('사람마다 다르게', now().mix, v => { each(c => { c.mix = v; if (v) c.props.head = null; }); const heads = rows[0].querySelector('.tiles'); press(heads, v ? null : heads.firstChild); dress(); });
      return [noteLine(), rows[0], mix, ...rows.slice(1)];
    },
    stickers() {
      const tile = (src, i) => opt(pic(src), false, () => stick({ src, size: i < 24 ? .28 : .45 }), STICKER_NAMES[i]);
      const all = STICKERS.map(tile); all.forEach(b => b.removeAttribute('aria-pressed'));
      return [tools('스티커를 누르면 사진에 붙어요.'), el('div', { className: 'tiles' }, ...all.slice(0, 24)), el('div', { className: 'tiles wide' }, ...all.slice(24))];
    },
    text() {
      const line = el('input', { type: 'text', maxLength: 18, value: doc.text, autocomplete: 'off', name: 'line', placeholder: '예: 우리 네 번째 크리스마스…', 'aria-label': '아래에 넣을 한 줄' });
      line.oninput = () => { doc.text = line.value.slice(0, 18); prepare(doc).then(redraw); redraw(); };
      line.onchange = commit;
      const mine = () => doc.stickers.find(s => s.id === sel && s.text != null), cur = mine() ?? words;
      const free = el('input', { type: 'text', maxLength: 20, value: mine()?.text ?? words.text, autocomplete: 'off', name: 'free', placeholder: '예: 산타 왔다 감…', 'aria-label': '사진 위에 붙일 글씨' });
      const edit = (k, v, done) => {
        words[k] = v; const s = mine();
        if (s && (k !== 'text' || v.trim())) { s[k] = v; prepare(doc).then(() => { marks(); redraw(); }); if (done) commit(); }
      };
      free.oninput = () => edit('text', free.value); free.onchange = () => { if (mine()) commit(); };
      const add = el('button', { type: 'button', className: 'btn' }, '붙이기');
      add.onclick = () => {
        const text = free.value.trim();
        if (!text) { free.focus(); return toast('붙일 글씨를 먼저 적어 주세요.'); }
        stick({ text, font: words.font, color: words.color, size: .09 }); words.text = '';
      };
      free.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !mine()) add.click(); };
      const fonts = (value, onpick) => {
        const box = el('div', { className: 'line' }, ...FONTS.map(f => {
          const b = opt(el('span', {}, f.name), value === f.id, () => { press(box, b); onpick(f.id); }); b.style.cssText = `font-family:"${f.id}";font-weight:${f.weight};padding:0 12px;font-size:${16 * (f.fit ?? 1)}px`; return b;
        }));
        return box;
      };
      // 아래 띠 전체의 글꼴. 고른 것을 다시 누르면 프레임의 원래 조판으로 돌아간다
      const setLine = id => { change(() => { doc.font = doc.font === id ? null : id; }); prepare(doc).then(redraw); panel(); };
      return [
        ...(cut == null ? [group('아래에 넣을 한 줄', line, fonts(doc.font, setLine)), toggle(`날짜 넣기 (${dateText()})`, doc.date, v => { doc.date = v; })] : []),
        group('사진 위에 붙일 글씨', el('div', { className: 'row' }, free, add), fonts(cur.font, id => edit('font', id, true)), inks(cur.color, c => edit('color', c, true))), tools(''),
      ];
    },
    draw() {
      const nibs = el('div', { className: 'line nibs' }, ...NIBS.map(([w, name, px]) => {
        const dot = el('i'); dot.style.cssText = `width:${px}px;height:${px}px`;
        const b = opt(dot, pen.w === w, () => { press(nibs, b); pen.w = w; }, `${name} 굵기`); return b;
      }));
      return [el('div', { className: 'line between' }, seg('도구', PENS, pen.kind, v => { pen.kind = v; }), nibs), inks(pen.color, c => { pen.color = c; if (pen.kind === 'erase') { pen.kind = 'pen'; panel(); } }),
        el('div', { className: 'line between' }, cut == null ? el('p', { className: 'hint' }, '컷을 고르면 크게 보면서 그릴 수 있어요.') : null,
          el('button', { type: 'button', className: 'btn', onclick() { if (doc.strokes.length) change(() => { doc.strokes = []; inkStale = true; }); } }, '그림 모두 지우기'))];
    },
  };
  function inks(value, onpick) {
    const box = el('div', { className: 'dots' }, ...INKS.map(([c, name]) => { const dot = el('i'); dot.style.background = c; const b = opt(dot, c === value, () => { press(box, b); onpick(c); }, name); return b; }));
    return box;
  }
  function panel() {
    const top = body.scrollTop, kids = PANELS[tab]().filter(Boolean), keys = PER_CUT[tab];
    if (keys && beautyEngine().ok) {
      if (cut == null) kids.unshift(el('p', { className: 'hint' }, '네 컷에 똑같이 들어가요.'));
      else kids.push(el('button', { type: 'button', className: 'btn', onclick() {
        change(() => doc.cuts.forEach(c => { for (const k of keys) c[k] = structuredClone(now()[k]); })); cutPeople();
        toast(`${TABS.find(t => t[0] === tab)[1]}을 네 컷에 똑같이 넣었어요.`);
      } }, '네 컷에 똑같이'));
    }
    // 판을 새로 그려도 키보드 초점은 같은 단추에 남긴다. 화살표로 이어서 고를 수 있어야 한다
    const spots = () => [...body.querySelectorAll('button, input')], same = n => n && n.tagName + (n.getAttribute('aria-label') ?? n.textContent), old = document.activeElement, i = spots().indexOf(old);
    body.replaceChildren(...kids); body.scrollTop = top;
    const next = spots()[i]; if (next && same(next) === same(old)) next.focus({ preventScroll: true });
  }

  const tabButtons = TABS.map(([id, name]) => el('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'tabbody', onclick: () => choose(id) }, name));
  $('tabs').append(...tabButtons);
  $('tabs').onkeydown = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    const i = (TABS.findIndex(t => t[0] === tab) + step + TABS.length) % TABS.length;
    choose(TABS[i][0]); tabButtons[i].focus();
  };
  function choose(id) {
    tab = id; raw = false; if (id === 'frame' && cut != null) { cut = null; zoom = 1; } if (!onStickers()) sel = null;
    tabButtons.forEach((b, i) => { const on = TABS[i][0] === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    body.setAttribute('aria-labelledby', 'tab-' + id); body.scrollTop = 0;
    layout(); panel(); body.scrollTop = 0;
  }

  /* ---- 스티커와 글씨 ---- */
  const picked = () => doc.stickers.find(s => s.id === sel);
  function unstick(s) { doc.stickers = doc.stickers.filter(x => x !== s); sel = null; }
  async function stick(s) {
    const mine = session;
    if (s.src && !await loadImage(s.src)) return toast('이 스티커를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
    if (mine !== session) return;   // 그림을 받는 사이 화면을 떠났다
    // 보이는 곳의 아홉 자리 가운데 다른 스티커에서 가장 먼 곳에 붙인다. 얼굴이 많은 가운데는 나중이다. 크기도 보이는 폭에 맞춘다.
    const spots = [.77, .23, .5].flatMap(y => [.23, .77, .5].map(x => ({ x: view.x + view.w * x, y: view.y + view.h * y })));
    const room = a => Math.min(...doc.stickers.map(b => Math.hypot((a.x - b.x) * full.w, (a.y - b.y) * full.h)));
    const one = { id: Math.max(0, ...doc.stickers.map(x => x.id)) + 1, ...spots.reduce((a, b) => room(b) > room(a) ? b : a), rot: 0, flip: false, ...s, size: s.size * view.w };
    sel = one.id; doc.stickers.push(one);
    prepare(doc).then(() => { marks(); redraw(); });
    commit(); marks(); showTools(); redraw();
  }
  function tools(hint) {
    const box = el('div', { className: 'line stk-tools' });
    box.hint = hint; box.fill = () => {
      const s = picked(), act = (name, fn) => el('button', { type: 'button', className: 'btn', onclick() { fn(); commit(); marks(); showTools(); redraw(); } }, name);
      box.replaceChildren(...(s ? [
        act('맨 앞으로', () => { doc.stickers = [...doc.stickers.filter(x => x !== s), s]; }),
        act('좌우반전', () => { s.flip = !s.flip; }),
        act('삭제', () => unstick(s)),
      ] : box.hint ? [el('p', { className: 'hint' }, box.hint)] : []));
    };
    box.fill(); return box;
  }
  function showTools() { body.querySelector('.stk-tools')?.fill(); }
  function select(id) {
    if (sel === id) return;
    sel = id; marks(); showTools();
    if (tab === 'text') panel();
  }
  // 스티커마다 투명한 손잡이 요소를 겹쳐 두면 스크롤과 끌기가 부딪히지 않고 키보드로도 고를 수 있다
  const boxes = new Map(), grip = el('div', { className: 'grip', role: 'presentation' }, icon('turn'));
  let corner = [1, 1];   // 손잡이를 둔 모서리
  function marks() {
    const { w: W, h: H } = full, pw = W * view.w, ph = H * view.h, on = onStickers(), z0 = $('zoom').getBoundingClientRect(), p0 = paper.getBoundingClientRect();
    for (const [id, b] of boxes) if (!on || !doc.stickers.some(s => s.id === id)) { b.remove(); boxes.delete(id); }
    if (!on) return grip.remove();
    doc.stickers.forEach(s => {
      let b = boxes.get(s.id);
      if (!b) {
        b = el('button', { type: 'button', className: 'stk' }); boxes.set(s.id, b); paper.append(b);
        b.onfocus = () => { if (b.matches(':focus-visible')) select(s.id); };
        b.onkeydown = e => nudge(e, s.id);
      }
      const z = stickerSize(s, W), w = Math.max(40, z.w), h = Math.max(40, z.h), sx = full.x + s.x * W, sy = full.y + s.y * H, far = Math.hypot(w, h) / 2;
      b.hidden = sx < -far || sx > pw + far || sy < -far || sy > ph + far;   // 다른 컷에 붙은 것
      b.setAttribute('aria-label', `${s.text ?? STICKER_NAMES[STICKERS.indexOf(s.src)] ?? '스티커'}. 화살표로 옮기고 더하기와 빼기로 크기를 바꿔요`);
      b.sid = s.id; b.classList.toggle('on', s.id === sel);
      b.style.cssText = `left:${sx - w / 2}px;top:${sy - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${s.rot}rad)`;
      if (s.id === sel) {
        // 스티커를 덮지 않게 모서리 바깥에 두고, 종이 밖으로 나가면 다른 모서리로 옮긴다. 돌리는 동안에는 옮기지 않는다.
        const cos = Math.cos(s.rot), sin = Math.sin(s.rot), spot = ([a, b]) => { const x = a * (w / 2 + 14), y = b * (h / 2 + 14); return [sx + x * cos - y * sin, sy + x * sin + y * cos]; };
        const inside = c => { const [x, y] = spot(c); return x >= 16 && x <= pw - 16 && y >= 16 && y <= ph - 16 && !(x > z0.left - p0.left - 16 && y > z0.top - p0.top - 16); };   // 확대 단추 밑도 피한다
        if (!grab?.turn) corner = [[1, 1], [-1, 1], [1, -1], [-1, -1]].find(inside) ?? [1, 1];
        const [x, y] = spot(corner); grip.style.left = clamp(x, 16, pw - 16) + 'px'; grip.style.top = clamp(y, 16, ph - 16) + 'px';
        paper.append(grip);
      }
    });
    if (!picked()) grip.remove();
  }
  // 보이는 곳 밖으로는 나가지 않게 옮긴다. 이미 밖에 걸쳐 있던 것은 튀지 않고 안쪽으로만 움직인다.
  function put(s, x, y) {
    s.x = clamp(x, Math.min(view.x, s.x), Math.max(view.x + view.w, s.x)); s.y = clamp(y, Math.min(view.y, s.y), Math.max(view.y + view.h, s.y));
  }
  function nudge(e, id) {
    const s = doc.stickers.find(x => x.id === id), d = (e.shiftKey ? .05 : .01) * view.w, v = d * full.w / full.h, move = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -v], ArrowDown: [0, v] }[e.key];
    if (move) put(s, s.x + move[0], s.y + move[1]);
    else if (e.key === '+' || e.key === '=') s.size = clamp(s.size * 1.08, .01, 1.5);
    else if (e.key === '-') s.size = clamp(s.size / 1.08, .01, 1.5);
    else if (e.key === '[' || e.key === ']') s.rot += e.key === '[' ? -.1 : .1;
    else if (e.key === 'Delete' || e.key === 'Backspace') { unstick(s); showTools(); body.focus(); }
    else return;
    e.preventDefault(); commit(); marks(); redraw();
  }

  /* ---- 손짓: 스티커, 사진 위치, 그리기, 화면 확대와 이동 ---- */
  const finger = new Map(); let grab = null;   // grab은 stroke(그리기), item(스티커), photo(사진 위치), pan(화면) 가운데 하나를 갖는다
  const at = p => { const r = paper.getBoundingClientRect(); return { x: p.x - r.left - full.x, y: p.y - r.top - full.y }; };   // 화면 자리를 네컷 왼쪽 위에서 잰 자리로
  const span = () => { const [a, b] = [...finger.values()]; return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  // p에서 반지름 r 안에 그림이 있는 맨 위 스티커. 상자가 아니라 그려진 화소로 골라야 투명한 구석이 아래 것을 가로채지 않는다.
  const lens = canvasOf(21, 21).getContext('2d', { willReadFrequently: true });
  function seenAt(p, r) {
    return doc.stickers.findLast(s => {
      lens.setTransform(1, 0, 0, 1, 0, 0); lens.clearRect(0, 0, 21, 21); lens.translate(10.5 - p.x, 10.5 - p.y);
      drawStickers(lens, full.w, full.h, [s]);
      const { data } = lens.getImageData(0, 0, 21, 21);
      for (let i = 0; i < 441; i++) if (data[i * 4 + 3] > 60 && Math.hypot(i % 21 - 10, (i / 21 | 0) - 10) <= r) return true;
    })?.id;
  }
  function hold() {   // 손가락 수가 바뀔 때마다 기준을 다시 잡아 튀지 않게 한다
    grab.p = finger.size > 1 ? span() : [...finger.values()][0]; grab.d = grab.p.d; grab.zoom = zoom;
    if (grab.item || grab.photo) grab.t = { ...(grab.photo ? doc.cuts[cut] : picked()) };
  }
  stage.onpointerdown = e => {
    if (e.button || !open || e.target.closest('.zoom')) return;
    if (e.isPrimary) finger.clear();   // 떼는 신호를 놓친 손가락이 남아 있으면 두 손가락으로 잘못 안다
    finger.set(e.pointerId, { x: e.clientX, y: e.clientY }); stage.setPointerCapture(e.pointerId);
    if (finger.size > 1) {   // 스티커를 잡고 있지 않으면 두 손가락은 언제나 화면 확대와 이동이다
      if (grab?.stroke) { inkStale = true; tick(); }
      if (!grab?.item) { grab = { pan: true, far: true }; dragging = false; }
    } else grab = paper.contains(e.target) && start(e) || { pan: true };
    stage.classList.toggle('busy', !grab.pan);
    hold();
  };
  function start(e) {
    const p = at(e);
    if (tab === 'draw') {
      done = strokeLayer(canvas.width, canvas.height, doc.strokes, done, spot());   // 그리는 동안에는 이 밑그림 위에 지금 획만 얹는다
      return { stroke: { pen: pen.kind, color: pen.color, w: pen.w * view.w, pts: dot(p) } };
    }
    if (moving()) return zoom === 1 && { photo: true };
    const box = e.target.closest('.stk'), handle = e.target.closest('.grip');
    if (!box && !handle) return;
    const seen = seenAt(p, 0), g = handle?.getBoundingClientRect();
    const turn = !!g && (seen == null || Math.hypot(e.clientX - g.left - g.width / 2, e.clientY - g.top - g.height / 2) <= 15);   // 보이는 동그라미 안이거나, 둘레에 다른 그림이 없을 때
    if (!turn) select(seen ?? seenAt(p, e.pointerType === 'mouse' ? 3 : 10) ?? (document.elementsFromPoint(e.clientX, e.clientY).includes(boxes.get(sel)) ? sel : box.sid));
    return { item: true, turn };
  }
  function tap(e) {   // 끌지 않고 누르기만 했을 때
    if (onStickers()) return select(null);
    if (cut != null || tab === 'draw' || !paper.contains(document.elementFromPoint(e.clientX, e.clientY))) return;
    const p = at(e), x = p.x / full.w * L().w, y = p.y / full.h * L().h, i = L().cuts.findIndex(c => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
    if (i >= 0) enter(i); else if (y >= L().foot.y) choose('text');   // 글자가 있는 아래 띠
  }
  // 누른 상자가 아니라 고른 스티커에 초점을 주어 화살표가 그것을 옮기게 한다
  paper.onmousedown = e => { if (grab?.item) { e.preventDefault(); boxes.get(sel).focus({ preventScroll: true }); } };
  const dot = p => [round(p.x / full.w), round(p.y / full.h)];
  stage.onpointermove = e => {
    if (!finger.has(e.pointerId) || !grab) return;
    if (grab.stroke) {
      const s = grab.stroke;
      for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const d = dot(at(c)), n = s.pts.length; if (d[0] !== s.pts[n - 2] || d[1] !== s.pts[n - 1]) s.pts.push(...d); }
      ink = reuse(ink, canvas.width, canvas.height); const g = ink.getContext('2d'), o = spot();
      g.drawImage(done, 0, 0); g.save(); g.translate(o.x, o.y); drawStroke(g, o.w, o.h, s); g.restore();
      return tick();
    }
    finger.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const two = finger.size > 1, now = two ? span() : finger.get(e.pointerId), was = grab.p, t0 = grab.t, { w: W, h: H } = full, dx = now.x - was.x, dy = now.y - was.y;
    if (grab.pan) {
      if (!grab.far && Math.hypot(dx, dy) < 6) return;
      grab.far = gliding = true; grab.p = now;
      pan(-dx / W, -dy / H); if (two) zoomTo(grab.zoom * now.d / grab.d, now.x, now.y);
      return;
    }
    dragging = true;
    if (grab.photo) {
      const c = doc.cuts[cut], src = shots[cut].canvas, k = W / L().w; if (!src) return;
      const s = slack(src, { w: L().cuts[cut].w * k, h: L().cuts[cut].h * k }, c.zoom);
      if (s.x) c.x = clamp(t0.x + dx / s.x, -1, 1);
      if (s.y) c.y = clamp(t0.y + dy / s.y, -1, 1);
      return tick();
    }
    const s = picked(); if (!s) return;
    if (grab.turn && !two) {
      const a = at(was), b = at(now), cx = t0.x * W, cy = t0.y * H;
      s.size = clamp(t0.size * Math.hypot(b.x - cx, b.y - cy) / Math.hypot(a.x - cx, a.y - cy), .01, 1.5);
      s.rot = t0.rot + Math.atan2(b.y - cy, b.x - cx) - Math.atan2(a.y - cy, a.x - cx);
      const near = Math.round(s.rot / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(s.rot - near) < .06) s.rot = near;
    } else {
      put(s, t0.x + dx / W, t0.y + dy / H);
      if (two) { s.size = clamp(t0.size * now.d / was.d, .01, 1.5); s.rot = t0.rot + now.a - was.a; }
    }
    marks(); tick();
  };
  let done = null;
  stage.onpointerup = stage.onpointercancel = e => {
    if (!finger.delete(e.pointerId)) return;
    if (finger.size) return hold();
    const { stroke, photo, pan, far } = grab, up = e.type === 'pointerup';
    grab = null; dragging = false; stage.classList.remove('busy');
    if (stroke) { if (up && (stroke.pen !== 'erase' || doc.strokes.length)) doc.strokes = [...doc.strokes, stroke]; inkStale = true; }
    commit(); settle();
    if (photo) resync();
    if (pan && !far && up) tap(e);
  };
  // 화면 움직이기가 끝나면 사진을 지금 배율에 맞는 크기로 만든다
  function settle() { gliding = false; if (zoom < 1.02) zoom = 1; layout(); }
  function wheel(e, to) {
    e.preventDefault(); if (!open || finger.size) return;
    gliding = true; zoomTo(to, e.clientX, e.clientY);
    clearTimeout(resting); resting = setTimeout(settle, 200);
  }
  let resting, from;
  // 터치패드로 벌리면 ctrl을 누른 휠로 온다. 한 번에 움직이는 양이 작아 더 크게 센다. 파이어폭스는 줄 수로 알려 준다.
  stage.addEventListener('wheel', e => wheel(e, zoom * Math.exp(-clamp(e.deltaY * (e.deltaMode ? 33 : 1), -120, 120) * (e.ctrlKey ? .01 : .0015))), { passive: false });
  // 맥 사파리는 터치패드 벌리기를 따로 알려 준다. 아이패드에서 손가락으로 벌리면 이것도 함께 오지만 위의 손짓이 이미 확대하므로 막기만 한다.
  stage.addEventListener('gesturestart', e => { e.preventDefault(); from = finger.size ? 0 : zoom; });
  stage.addEventListener('gesturechange', e => { if (from) wheel(e, from * e.scale); else e.preventDefault(); });
  stage.addEventListener('gestureend', e => e.preventDefault());

  return {
    open(d, list) {
      if (doc !== d) { tab = 'frame'; cut = null; }
      doc = d; shots = list; open = true; session++; sel = null; dragging = raw = gliding = false; zoom = 1;
      hist = [JSON.stringify(doc)]; $('undo').disabled = true;
      cutRow(); choose(tab); dress();
      looking = look().catch(e => { console.warn(e); toast('사진을 다시 읽지 못했어요. 뒤로 가서 다시 골라 주세요.'); });
      looking.then(() => { if (open && tab === 'frame') panel(); });
    },
    close() { open = false; session++; cancelAnimationFrame(raf); raf = 0; for (const c of [...cache.map(x => x?.img), base, ink, done]) if (c) c.width = 0; cache = []; base = ink = done = null; finger.clear(); grab = null; for (const b of boxes.values()) b.remove(); boxes.clear(); },
    forget() { doc = null; shots = []; hist = []; body.replaceChildren(); $('cuts').replaceChildren(); },
    // 완성하는 동안 무대와 조작판을 못 누르게 한다. 나가는 단추는 그대로 둔다.
    lock(on) { locked = on; for (const n of [$('undo'), ...$('decorate').querySelectorAll(':scope > :not(.bar)')]) n.inert = on; },
    // 저장 전에 얼굴 찾기와 오려내기를 기다린다. 너무 오래 걸리면 없이라도 만들고 알린다.
    async settled() {
      const late = job => Promise.race([job.then(() => false), new Promise(r => setTimeout(() => r(true), 15000))]);
      if (await late(looking) && doc.cuts.some(c => c.level !== 'off')) toast('얼굴 인식이 늦어져 보정 없이 만들었어요.');
      if (await late(cutting)) toast('배경이 늦어져 원래 배경으로 만들었어요.');
      for (const s of shots) s.canvas ??= await blobToCanvas(s.blob);
    },
  };
}
