// 꾸미기 편집기. doc(꾸민 내용)만 바꾸고, 그림은 그때그때 doc에서 다시 만든다. 되돌리기는 doc의 JSON을 쌓아 둔다.
import { LAYOUTS, FRAMES, STICKERS, STICKER_NAMES } from './frames.js';
import { BEAUTY, FILTERS, COLOR, defaultBeauty } from './beauty.js';
import { PROPS } from './props.js';
import { blobToCanvas } from './camera.js';
import { wide, el, icon, pic, canvasOf, reuse, prepare, loadImage, loadProps, renderCut, aimCuts, findFaces, beautyEngine, drawPhoto, drawPaper, slack, strokeLayer, drawStroke, drawStickers, stickerSize, dateText, FONTS } from './compose.js';

const TABS = [['frame', '프레임'], ['beauty', '보정'], ['color', '색감'], ['props', '소품'], ['stickers', '스티커'], ['text', '글씨'], ['draw', '그리기']];
const SLOTS = [['head', '머리'], ['eyes', '눈'], ['nose', '코'], ['mouth', '입']];
const PENS = [['pen', '펜'], ['glitter', '반짝이'], ['erase', '지우개']];
const INKS = [['#FFFFFF', '눈색'], ['#A3182F', '크랜베리'], ['#1F4B3F', '솔잎'], ['#F3B94D', '황동'], ['#BFD9DA', '서리'], ['#10261F', '먹색']];
const NIBS = [[.008, '가는', 8], [.016, '중간', 14], [.032, '굵은', 22]];
const LEVELS = [['natural', '자연스럽게'], ['strong', '또렷하게'], ['off', '끄기']];
const levelValues = id => Object.fromEntries(Object.entries(defaultBeauty()).map(([k, v]) => [k, id === 'strong' ? Math.min(100, Math.round(v * 1.8)) : v]));
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const round = v => Math.round(v * 1e4) / 1e4;

export function createEditor({ $, toast, shapeOf }) {
  const stage = $('deco-stage'), paper = $('paper'), canvas = $('deco-view'), ctx = canvas.getContext('2d'), body = $('tabbody');
  let doc, shots = [], tab = 'frame', cut = 0, open = false, big = false, sel = null, dragging = false, raw = false;
  let hist = [], cache = [], base = null, ink = null, raf = 0, stale = true, inkStale = true, looking = Promise.resolve(), session = 0;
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
    if (!open || hist.length < 2 || finger.size) return;
    hist.pop(); Object.assign(doc, JSON.parse(hist.at(-1)));
    if (!doc.stickers.some(s => s.id === sel)) sel = null;
    $('undo').disabled = hist.length < 2;
    inkStale = true; prepare(doc).then(redraw); layout(); panel(); redraw();
  }
  $('undo').onclick = undo;
  addEventListener('keydown', e => {
    if (!open || document.querySelector('dialog[open]')) return;
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.code === 'KeyZ' && e.target.type !== 'text') { e.preventDefault(); undo(); }
  });
  const change = fn => { fn(); commit(); redraw(); };

  /* ---- 무대 ---- */
  const L = () => LAYOUTS[doc.layout];
  const solo = () => tab === 'beauty';
  const onStickers = () => tab === 'stickers' || tab === 'text';   // 붙인 것을 고르고 옮기는 탭
  const roomy = id => id === 'stickers' || id === 'draw';   // 크게 보기로 여는 탭
  $('zoom').onclick = () => { big = !big; layout(); redraw(); };
  function layout() {
    if (!open) return;
    const large = !solo() && big;
    $('zoom').hidden = solo();
    $('zoom').setAttribute('aria-pressed', String(big)); $('zoom').querySelector('span').textContent = big ? '전체 보기' : '크게 보기';
    stage.classList.toggle('big', large);
    const box = solo() ? L().cuts[cut] : L(), sw = stage.clientWidth, sh = stage.clientHeight - (wide.matches ? 32 : 18);
    const fit = Math.min((sw - (wide.matches ? 80 : 32)) / box.w, sh / box.h);
    const css = large ? Math.min((sw - 64) / box.w, (wide.matches ? 620 : 560) / box.w) : fit;
    const w = Math.max(60, box.w * css), h = box.h * w / box.w, dpr = Math.min(devicePixelRatio, 2);
    paper.style.width = w + 'px'; paper.style.height = h + 'px';
    const cw = Math.round(Math.min(1000, w * dpr)), ch = Math.round(cw * box.h / box.w);
    if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; inkStale = true; }
    paper.classList.toggle('touch', solo()); paper.classList.toggle('pen', tab === 'draw'); paper.classList.toggle('edit', onStickers());
    marks();
  }
  new ResizeObserver(() => { if (open) { layout(); redraw(); } }).observe(stage);

  function redraw() { stale = true; tick(); }
  function tick() { if (open && !raf) raf = requestAnimationFrame(() => { raf = 0; paint(); }); }
  function photo(i, bare = false) {
    const s = shots[i], c = doc.cuts[i];
    if (!s?.canvas) return null;
    const side = solo() ? (dragging ? 900 : 1280) : dragging ? 480 : 800;
    const key = JSON.stringify([s.id, s.rev, !!s.faces, side, bare, c.plain, c.noProps, doc.level === 'off' ? 0 : doc.beauty, doc.color, doc.props, doc.mix, propsReady]);
    if (cache[i]?.key !== key) cache[i] = { key, img: renderCut(s, doc, i, side, bare, cache[i]?.img) };
    return { ...c, img: cache[i].img };
  }
  function paint() {
    if (!open) return;
    const W = canvas.width, H = canvas.height;
    if (solo()) {
      const p = photo(cut, raw);
      ctx.fillStyle = '#143429'; ctx.fillRect(0, 0, W, H);
      ctx.imageSmoothingQuality = 'high';
      if (p) drawPhoto(ctx, { x: 0, y: 0, w: W, h: H }, p.img, p);
      return;
    }
    if (stale || base?.width !== W || base.height !== H) {
      base = reuse(base, W, H);
      drawPaper(base.getContext('2d'), W, doc, i => photo(i)); stale = false;
    }
    if (inkStale || !ink) { ink = strokeLayer(W, H, doc.strokes, ink); inkStale = false; }
    ctx.drawImage(base, 0, 0); ctx.drawImage(ink, 0, 0);
    drawStickers(ctx, W, H, doc.stickers);
  }

  /* ---- 얼굴 찾기 ---- */
  let propsReady = 0;
  function dress() { return loadProps(doc).then(() => { propsReady++; redraw(); }); }
  async function look() {
    const mine = session, live = () => open && mine === session;
    faceState = 'wait';
    // 자동 맞춤은 되돌릴 단계가 아니므로 쌓아 둔 기록에도 똑같이 넣는다
    const aim = () => { aimCuts(doc, shots); hist = hist.map(h => { const d = JSON.parse(h); aimCuts(d, shots); return JSON.stringify(d); }); resync(); };
    for (const s of new Set(shots)) {
      s.canvas ??= await blobToCanvas(s.blob);
      if (!live()) return;
      redraw();
    }
    if (tab === 'color') panel();
    try {
      const d = await findFaces();
      for (const s of new Set(shots)) { if (!live()) return; if (!s.faces) { s.faces = await d.still(s.canvas); if (!live()) return; aim(); redraw(); await new Promise(r => setTimeout(r)); } }
      faceState = 'ok';
    } catch (e) { console.warn(e); faceState = 'fail'; }
    if (live()) { redraw(); faceNote(); }
  }
  function faceText() {
    if (!beautyEngine().ok) return '이 브라우저에서는 얼굴 보정과 색감을 쓸 수 없어요. 프레임과 스티커는 그대로 쓸 수 있어요.';
    if (faceState === 'fail') return '얼굴 인식을 불러오지 못했어요. 색감은 쓸 수 있어요.';
    if (tab === 'beauty') {
      const f = shots[cut]?.faces;
      if (!f) return '얼굴을 찾고 있어요.';
      if (!f.length) return '이 컷에서는 얼굴을 찾지 못했어요. 색감은 쓸 수 있어요.';
    } else if (tab === 'props' && faceState === 'ok') {
      const none = [0, 1, 2, 3].filter(i => !shots[i]?.faces?.length).map(i => i + 1);
      if (none.length) return `${none.join(', ')}번 컷에서는 얼굴을 찾지 못해 소품을 씌울 수 없어요.`;
    }
    return '';
  }
  function faceNote() {
    const n = body.querySelector('.facenote'); if (!n) return;
    n.firstChild.textContent = faceText(); n.hidden = !faceText();
    n.lastChild.hidden = faceState !== 'fail' || !beautyEngine().ok;
  }
  const noteLine = () => el('div', { className: 'line facenote', role: 'status', hidden: !faceText() }, el('span', { className: 'hint' }, faceText()),
    el('button', { type: 'button', className: 'btn', hidden: faceState !== 'fail' || !beautyEngine().ok, onclick() { looking = look(); faceNote(); } }, '다시 불러오기'));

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
  const cutPicker = () => seg('컷 고르기', [0, 1, 2, 3].map(i => [i, `${i + 1}번`]), cut, i => { cut = i; layout(); panel(); redraw(); });

  /* ---- 탭 ---- */
  const PANELS = {
    frame() {
      const box = el('div', { className: 'frames' }, ...FRAMES.map(f => {
        const c = canvasOf(150, 150 * L().h / L().w), b = opt([c, el('span', {}, f.name)], doc.frame === f.id, () => { press(box, b); change(() => { doc.frame = f.id; }); prepare(doc).then(redraw); });
        const mini = { ...doc, frame: f.id, stickers: [], text: '' };
        prepare(mini, true).then(() => drawPaper(c.getContext('2d'), c.width, mini, i => shots[i]?.canvas && { ...doc.cuts[i], img: shots[i].canvas }, true));
        return b;
      }));
      return [seg('모양', Object.entries(LAYOUTS).map(([id, l]) => [id, shapeOf(l), l.name]), doc.layout, id => { change(() => { doc.layout = id; aimCuts(doc, shots); }); layout(); panel(); }, 'shapes'), box];
    },
    beauty() {
      const c = doc.cuts[cut], values = BEAUTY.map(b => slider(b.name, 0, 100, () => doc.level === 'off' ? 0 : doc.beauty[b.key], v => {
        if (doc.level === 'off') for (const k in doc.beauty) doc.beauty[k] = 0;
        doc.level = 'own'; doc.beauty[b.key] = v;
        for (const r of levels.querySelectorAll('input')) r.checked = false;
      }));
      const levels = seg('보정 세기', LEVELS, doc.level, id => {
        change(() => { doc.level = id; if (id !== 'off') doc.beauty = levelValues(id); });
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
        el('div', { className: 'line between' }, cutPicker(), can ? hold : null), noteLine(),
        ...(can ? [levels, el('div', { className: 'sliders' }, ...values), toggle('이 컷만 보정 끄기', c.plain, v => { c.plain = v; })] : []),
        group('사진 위치', el('p', { className: 'hint' }, '확대한 뒤 사진을 끌거나 두 손가락으로 맞춰요.'),
          el('div', { className: 'sliders' }, slider('확대', 1, 3, () => c.zoom, v => { c.zoom = v; }, .01, v => v.toFixed(1) + '배'),
            slider('좌우 위치', -100, 100, () => Math.round(c.x * 100), v => { c.x = v / 100; }), slider('위아래 위치', -100, 100, () => Math.round(c.y * 100), v => { c.y = v / 100; }),
            toggle('좌우반전', c.flip, v => { c.flip = v; }))),
      ];
    },
    color() {
      const g = beautyEngine();
      if (!g.ok) return [noteLine()];
      const thumb = shots[0]?.canvas && canvasOf(150, 150 * shots[0].canvas.height / shots[0].canvas.width);
      thumb?.getContext('2d').drawImage(shots[0].canvas, 0, 0, thumb.width, thumb.height);
      const box = el('div', { className: 'tiles filters' }, ...FILTERS.map(f => {
        const c = canvasOf(150, 150), b = opt([c, el('span', {}, f.name)], doc.color.filter === f.id, () => { press(box, b); change(() => { doc.color.filter = f.id; }); });
        if (thumb) drawPhoto(c.getContext('2d'), { x: 0, y: 0, w: 150, h: 150 }, g.render(thumb, thumb.width, thumb.height, [], null, { ...doc.color, filter: f.id, amount: 100 }), { flip: doc.cuts[0].flip });
        return b;
      }));
      const s = (name, key, a, b) => slider(name, a, b, () => doc.color[key], v => { doc.color[key] = v; });
      return [box, toggle('자동 밝기', doc.color.auto, v => { doc.color.auto = v; }),
        el('div', { className: 'sliders' }, s('필터 세기', 'amount', 0, 100), ...COLOR.map(c => s(c.name, c.key, -50, 50)))];
    },
    props() {
      const rows = SLOTS.map(([slot, name]) => {
        const box = el('div', { className: 'tiles' }, ...PROPS.filter(p => p.slot === slot).map(p => {
          const b = opt([pic(p.src), el('span', {}, p.name)], doc.props[slot] === p.id, () => {
            const on = doc.props[slot] === p.id ? null : p.id;
            press(box, on && b); change(() => { doc.props[slot] = on; if (slot === 'head' && on) doc.mix = false; }); dress();
            if (slot === 'head') mix.setAttribute('aria-pressed', String(doc.mix));
          });
          return b;
        }));
        return group(name, box);
      });
      const mix = toggle('사람마다 다르게', doc.mix, v => { doc.mix = v; if (v) { doc.props.head = null; press(rows[0].querySelector('.tiles'), null); } dress(); });
      const off = el('div', { className: 'line' }, ...[0, 1, 2, 3].map(i => {
        const b = opt(`${i + 1}번`, doc.cuts[i].noProps, () => { change(() => { doc.cuts[i].noProps = !doc.cuts[i].noProps; }); b.setAttribute('aria-pressed', String(doc.cuts[i].noProps)); }, `${i + 1}번 컷에서 소품 빼기`);
        return b;
      }));
      return [noteLine(), rows[0], mix, ...rows.slice(1), group('소품을 뺄 컷', off)];
    },
    stickers() {
      const tile = (src, i) => opt(pic(src), false, () => stick({ src, size: i < 24 ? .24 : .4 }), STICKER_NAMES[i]);
      const all = STICKERS.map(tile); all.forEach(b => b.removeAttribute('aria-pressed'));
      return [tools('스티커를 누르면 가운데에 붙어요.'), el('div', { className: 'tiles' }, ...all.slice(0, 24)), el('div', { className: 'tiles wide' }, ...all.slice(24))];
    },
    text() {
      const line = el('input', { type: 'text', maxLength: 18, value: doc.text, autocomplete: 'off', name: 'line', placeholder: '예: 우리 네 번째 크리스마스…', 'aria-label': '아래에 넣을 한 줄' });
      line.oninput = () => { doc.text = line.value.slice(0, 18); prepare(doc).then(redraw); redraw(); };
      line.onchange = commit;
      const now = () => doc.stickers.find(s => s.id === sel && s.text != null), cur = now() ?? words;
      const free = el('input', { type: 'text', maxLength: 20, value: now()?.text ?? words.text, autocomplete: 'off', name: 'free', placeholder: '예: 산타 왔다 감…', 'aria-label': '사진 위에 붙일 글씨' });
      const edit = (k, v, done) => {
        words[k] = v; const s = now();
        if (s && (k !== 'text' || v.trim())) { s[k] = v; prepare(doc).then(() => { marks(); redraw(); }); if (done) commit(); }
      };
      free.oninput = () => edit('text', free.value); free.onchange = () => { if (now()) commit(); };
      const add = el('button', { type: 'button', className: 'btn' }, '붙이기');
      add.onclick = () => {
        const text = free.value.trim();
        if (!text) { free.focus(); return toast('붙일 글씨를 먼저 적어 주세요.'); }
        stick({ text, font: words.font, color: words.color, size: .09 }); words.text = '';
      };
      free.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing && !now()) add.click(); };
      const fonts = el('div', { className: 'line' }, ...FONTS.map(f => {
        const b = opt(el('span', {}, f.name), cur.font === f.id, () => { press(fonts, b); edit('font', f.id, true); }); b.style.cssText = `font-family:"${f.id}";font-weight:${f.weight};padding:0 12px;font-size:16px`; return b;
      }));
      return [
        group('아래에 넣을 한 줄', line), toggle(`날짜 넣기 (${dateText()})`, doc.date, v => { doc.date = v; }),
        group('사진 위에 붙일 글씨', el('div', { className: 'row' }, free, add), fonts, inks(cur.color, c => edit('color', c, true))), tools(''),
      ];
    },
    draw() {
      const nibs = el('div', { className: 'line nibs' }, ...NIBS.map(([w, name, px]) => {
        const dot = el('i'); dot.style.cssText = `width:${px}px;height:${px}px`;
        const b = opt(dot, pen.w === w, () => { press(nibs, b); pen.w = w; }, `${name} 굵기`); return b;
      }));
      return [el('div', { className: 'line between' }, seg('도구', PENS, pen.kind, v => { pen.kind = v; }), nibs), inks(pen.color, c => { pen.color = c; if (pen.kind === 'erase') { pen.kind = 'pen'; panel(); } }),
        el('div', { className: 'line between' }, el('p', { className: 'hint' }, '한 손가락으로 그리고, 두 손가락으로 사진을 움직여요.'),
          el('button', { type: 'button', className: 'btn', onclick() { if (doc.strokes.length) change(() => { doc.strokes = []; inkStale = true; }); } }, '그림 모두 지우기'))];
    },
  };
  function inks(value, onpick) {
    const box = el('div', { className: 'dots' }, ...INKS.map(([c, name]) => { const dot = el('i'); dot.style.background = c; const b = opt(dot, c === value, () => { press(box, b); onpick(c); }, name); return b; }));
    return box;
  }
  function panel() { const top = body.scrollTop; body.replaceChildren(...PANELS[tab]().filter(Boolean)); body.scrollTop = top; }

  const tabButtons = TABS.map(([id, name]) => el('button', { type: 'button', role: 'tab', id: 'tab-' + id, 'aria-controls': 'tabbody', onclick: () => choose(id) }, name));
  $('tabs').append(...tabButtons);
  $('tabs').onkeydown = e => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    const i = (TABS.findIndex(t => t[0] === tab) + step + TABS.length) % TABS.length;
    choose(TABS[i][0]); tabButtons[i].focus();
  };
  function choose(id) {
    if (tab !== id && (roomy(tab) || roomy(id))) big = roomy(id);
    tab = id; raw = false; if (!onStickers()) sel = null;
    tabButtons.forEach((b, i) => { const on = TABS[i][0] === id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; });
    body.setAttribute('aria-labelledby', 'tab-' + id); body.scrollTop = 0;
    layout(); panel(); body.scrollTop = 0; redraw();
  }

  /* ---- 스티커와 글씨 ---- */
  const picked = () => doc.stickers.find(s => s.id === sel);
  function unstick(s) { doc.stickers = doc.stickers.filter(x => x !== s); sel = null; }
  async function stick(s) {
    if (s.src && !await loadImage(s.src)) return toast('이 스티커를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
    if (!open) return;
    // 지금 보이는 곳의 아홉 자리 가운데 다른 스티커에서 가장 먼 곳에 붙인다. 첫 스티커는 가운데.
    const p = paper.getBoundingClientRect(), v = stage.getBoundingClientRect(), top = Math.max(p.top, v.top) - p.top, tall = Math.min(p.bottom, v.bottom) - p.top - top;
    const spots = [.5, .2, .8].flatMap(y => [.5, .2, .8].map(x => ({ x, y: clamp((top + tall * y) / p.height, .05, .95) })));
    const room = a => Math.min(...doc.stickers.map(b => Math.hypot((a.x - b.x) * p.width, (a.y - b.y) * p.height)));
    const one = { id: Math.max(0, ...doc.stickers.map(x => x.id)) + 1, ...spots.reduce((a, b) => room(b) > room(a) ? b : a), rot: 0, flip: false, ...s };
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
    const W = paper.clientWidth, H = paper.clientHeight, on = onStickers();
    for (const [id, b] of boxes) if (!on || !doc.stickers.some(s => s.id === id)) { b.remove(); boxes.delete(id); }
    if (!on) return grip.remove();
    doc.stickers.forEach(s => {
      let b = boxes.get(s.id);
      if (!b) {
        b = el('button', { type: 'button', className: 'stk' }); boxes.set(s.id, b); paper.append(b);
        b.onfocus = () => { if (b.matches(':focus-visible')) select(s.id); };
        b.onkeydown = e => nudge(e, s.id);
      }
      const z = stickerSize(s, W), w = Math.max(40, z.w), h = Math.max(40, z.h);
      b.setAttribute('aria-label', `${s.text ?? STICKER_NAMES[STICKERS.indexOf(s.src)] ?? '스티커'}. 화살표로 옮기고 더하기와 빼기로 크기를 바꿔요`);
      b.sid = s.id; b.classList.toggle('on', s.id === sel);
      b.style.cssText = `left:${s.x * W - w / 2}px;top:${s.y * H - h / 2}px;width:${w}px;height:${h}px;transform:rotate(${s.rot}rad)`;
      if (s.id === sel) {
        // 스티커를 덮지 않게 모서리 바깥에 두고, 종이 밖으로 나가면 다른 모서리로 옮긴다. 돌리는 동안에는 옮기지 않는다.
        const cos = Math.cos(s.rot), sin = Math.sin(s.rot), spot = ([a, b]) => { const x = a * (w / 2 + 14), y = b * (h / 2 + 14); return [s.x * W + x * cos - y * sin, s.y * H + x * sin + y * cos]; };
        const inside = c => { const [x, y] = spot(c); return x >= 12 && x <= W - 12 && y >= 12 && y <= H - 12; };
        if (!grab?.turn) corner = [[1, 1], [-1, 1], [1, -1], [-1, -1]].find(inside) ?? [1, 1];
        const [x, y] = spot(corner); grip.style.left = clamp(x, 12, W - 12) + 'px'; grip.style.top = clamp(y, 12, H - 12) + 'px';
        paper.append(grip);
      }
    });
    if (!picked()) grip.remove();
  }
  function nudge(e, id) {
    const s = doc.stickers.find(x => x.id === id), d = e.shiftKey ? .05 : .01, move = { ArrowLeft: [-d, 0], ArrowRight: [d, 0], ArrowUp: [0, -d / 3], ArrowDown: [0, d / 3] }[e.key];
    if (move) { s.x = clamp(s.x + move[0], 0, 1); s.y = clamp(s.y + move[1], 0, 1); }
    else if (e.key === '+' || e.key === '=') s.size = clamp(s.size * 1.08, .03, 1.5);
    else if (e.key === '-') s.size = clamp(s.size / 1.08, .03, 1.5);
    else if (e.key === '[' || e.key === ']') s.rot += e.key === '[' ? -.1 : .1;
    else if (e.key === 'Delete' || e.key === 'Backspace') { unstick(s); showTools(); body.focus(); }
    else return;
    e.preventDefault(); commit(); marks(); redraw();
  }

  /* ---- 손짓: 스티커, 컷 위치, 그리기 ---- */
  const finger = new Map(); let grab = null;
  const at = e => { const r = paper.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const span = () => { const [a, b] = [...finger.values()]; return { d: Math.hypot(b.x - a.x, b.y - a.y) || 1, a: Math.atan2(b.y - a.y, b.x - a.x), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; };
  // p에서 반지름 r 안에 그림이 있는 맨 위 스티커. 상자가 아니라 그려진 화소로 골라야 투명한 구석이 아래 것을 가로채지 않는다.
  const lens = canvasOf(21, 21).getContext('2d', { willReadFrequently: true });
  function seenAt(p, r) {
    return doc.stickers.findLast(s => {
      lens.setTransform(1, 0, 0, 1, 0, 0); lens.clearRect(0, 0, 21, 21); lens.translate(10.5 - p.x, 10.5 - p.y);
      drawStickers(lens, paper.clientWidth, paper.clientHeight, [s]);
      const { data } = lens.getImageData(0, 0, 21, 21);
      for (let i = 0; i < 441; i++) if (data[i * 4 + 3] > 60 && Math.hypot(i % 21 - 10, (i / 21 | 0) - 10) <= r) return true;
    })?.id;
  }
  function hold() {   // 손가락 수가 바뀔 때마다 기준을 다시 잡아 튀지 않게 한다
    const t = solo() ? doc.cuts[cut] : picked();
    if (!t) { grab = null; return; }
    const one = [...finger.values()][0];
    grab = { ...grab, t: { ...t }, p: finger.size > 1 ? span() : { ...one } };
  }
  paper.onpointerdown = e => {
    if (e.button || !open) return;
    if (e.isPrimary) finger.clear();   // 떼는 신호를 놓친 손가락이 남아 있으면 두 손가락으로 잘못 안다
    const p = at(e), box = e.target.closest('.stk'), handle = e.target.closest('.grip');
    if (tab === 'draw') {
      finger.set(e.pointerId, p); paper.setPointerCapture(e.pointerId);
      if (finger.size === 1) done = strokeLayer(canvas.width, canvas.height, doc.strokes, done);   // 그리는 동안에는 이 밑그림 위에 지금 획만 얹는다
      if (finger.size === 1) grab = { stroke: { pen: pen.kind, color: pen.color, w: pen.w, pts: dot(p) } };
      else { if (grab?.stroke) { inkStale = true; tick(); } grab = { scroll: e.clientY, top: stage.scrollTop }; }
      return;
    }
    if (solo()) { finger.set(e.pointerId, p); paper.setPointerCapture(e.pointerId); grab = {}; hold(); return; }
    if (!onStickers()) return;
    if (!box && !handle && !finger.size) { select(null); return; }
    let turn = false;
    if (!finger.size) {
      const seen = seenAt(p, 0), g = handle?.getBoundingClientRect();
      turn = !!g && (seen == null || Math.hypot(e.clientX - g.left - g.width / 2, e.clientY - g.top - g.height / 2) <= 15);   // 보이는 동그라미 안이거나, 둘레에 다른 그림이 없을 때
      if (!turn) select(seen ?? seenAt(p, e.pointerType === 'mouse' ? 3 : 10) ?? (document.elementsFromPoint(e.clientX, e.clientY).includes(boxes.get(sel)) ? sel : box.sid));
    }
    finger.set(e.pointerId, p); paper.setPointerCapture(e.pointerId);
    grab = { turn }; hold();
  };
  // 누른 상자가 아니라 고른 스티커에 초점을 주어 화살표가 그것을 옮기게 한다
  paper.onmousedown = e => { if (onStickers() && picked()) { e.preventDefault(); boxes.get(sel).focus({ preventScroll: true }); } };
  const dot = p => [round(p.x / paper.clientWidth), round(p.y / paper.clientHeight)];
  paper.onpointermove = e => {
    if (!finger.has(e.pointerId) || !grab) return;
    if (grab.stroke) {
      const s = grab.stroke;
      for (const c of e.getCoalescedEvents?.().length ? e.getCoalescedEvents() : [e]) { const d = dot(at(c)), n = s.pts.length; if (d[0] !== s.pts[n - 2] || d[1] !== s.pts[n - 1]) s.pts.push(...d); }
      ink = reuse(ink, canvas.width, canvas.height); const g = ink.getContext('2d'); g.drawImage(done, 0, 0); drawStroke(g, canvas.width, canvas.height, s);
      return tick();
    }
    finger.set(e.pointerId, at(e));
    if (grab.scroll != null) { stage.scrollTop = grab.top - (e.clientY - grab.scroll); return; }
    const t0 = grab.t, W = paper.clientWidth, H = paper.clientHeight; if (!t0) return;
    const two = finger.size > 1, now = two ? span() : finger.get(e.pointerId), dx = now.x - grab.p.x, dy = now.y - grab.p.y;
    dragging = true;
    if (solo()) {
      const c = doc.cuts[cut], src = shots[cut].canvas; if (!src) return;
      if (two) c.zoom = clamp(t0.zoom * now.d / grab.p.d, 1, 3);
      const s0 = slack(src, { w: W, h: H }, t0.zoom), s1 = slack(src, { w: W, h: H }, c.zoom), k = c.zoom / t0.zoom;
      if (s1.x) c.x = clamp((t0.x * s0.x * k + dx) / s1.x, -1, 1);
      if (s1.y) c.y = clamp((t0.y * s0.y * k + dy) / s1.y, -1, 1);
      return tick();
    }
    const s = picked(); if (!s) return;
    if (grab.turn && !two) {
      const cx = t0.x * W, cy = t0.y * H;
      s.size = clamp(t0.size * Math.hypot(now.x - cx, now.y - cy) / Math.hypot(grab.p.x - cx, grab.p.y - cy), .03, 1.5);
      s.rot = t0.rot + Math.atan2(now.y - cy, now.x - cx) - Math.atan2(grab.p.y - cy, grab.p.x - cx);
      const near = Math.round(s.rot / (Math.PI / 2)) * Math.PI / 2; if (Math.abs(s.rot - near) < .06) s.rot = near;
    } else {
      s.x = clamp(t0.x + dx / W, 0, 1); s.y = clamp(t0.y + dy / H, 0, 1);
      if (two) { s.size = clamp(t0.size * now.d / grab.p.d, .03, 1.5); s.rot = t0.rot + now.a - grab.p.a; }
    }
    marks(); tick();
  };
  let done = null;
  paper.onpointerup = paper.onpointercancel = e => {
    if (!finger.delete(e.pointerId)) return;
    dragging = false;
    if (grab?.stroke) {
      if (e.type === 'pointerup' && (grab.stroke.pen !== 'erase' || doc.strokes.length)) doc.strokes = [...doc.strokes, grab.stroke];
      grab = null; inkStale = true; commit(); return tick();
    }
    if (finger.size) return hold();
    grab = null; commit(); redraw();
    if (solo()) resync();
  };
  canvas.addEventListener('wheel', e => {
    if (!open || !solo()) return;
    e.preventDefault(); const c = doc.cuts[cut]; c.zoom = clamp(c.zoom * (e.deltaY < 0 ? 1.06 : 1 / 1.06), 1, 3); redraw();
    clearTimeout(wheelEnd); wheelEnd = setTimeout(() => { if (!open) return; commit(); resync(); }, 250);
  }, { passive: false });
  let wheelEnd;

  return {
    open(d, list) {
      if (doc !== d) { tab = 'frame'; big = false; cut = 0; }
      doc = d; shots = list; open = true; session++; sel = null; inkStale = true; dragging = raw = false;
      hist = [JSON.stringify(doc)]; $('undo').disabled = true;
      choose(tab); dress(); prepare(doc).then(redraw);
      looking = look().catch(e => { console.warn(e); toast('사진을 다시 읽지 못했어요. 뒤로 가서 다시 골라 주세요.'); });
      looking.then(() => { if (open && tab === 'frame') panel(); });
    },
    close() { open = false; session++; cancelAnimationFrame(raf); raf = 0; for (const c of [...cache.map(x => x?.img), base, ink, done]) if (c) c.width = 0; cache = []; base = ink = done = null; finger.clear(); grab = null; for (const b of boxes.values()) b.remove(); boxes.clear(); },
    forget() { doc = null; shots = []; hist = []; body.replaceChildren(); },
    // 저장 전에 얼굴 찾기를 기다린다. 너무 오래 걸리면 보정 없이라도 만들고 알린다.
    async settled() {
      const slow = await Promise.race([looking.then(() => false), new Promise(r => setTimeout(() => r(true), 15000))]);
      for (const s of shots) s.canvas ??= await blobToCanvas(s.blob);
      if (slow && doc.level !== 'off') toast('얼굴 인식이 늦어져 보정 없이 만들었어요.');
      await loadProps(doc);
    },
  };
}
