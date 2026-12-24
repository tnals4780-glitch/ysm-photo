// 네컷 합성과 화면들이 함께 쓰는 작은 도구. 숫자는 모두 저장 크기(px) 기준이고 그릴 때만 줄인다.
import { LAYOUTS, FRAMES, letterOf } from './frames.js';
import { createBeauty, defaultBeauty, defaultColor } from './beauty.js';
import { PROPS, preloadProps, drawProps } from './props.js';
import { loadFaces } from './face.js';
import { SCENES, loadCutter, drawScene } from './cutout.js';
import { blobToCanvas } from './camera.js';

// 무대와 조작판을 좌우로 나누는 조건. app.css의 같은 @media와 함께 바꾼다.
export const wide = matchMedia('(orientation: landscape) and (min-width: 900px), (orientation: landscape) and (max-height: 520px)');

export function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (v == null) continue;
    if (k in node && !k.startsWith('aria')) node[k] = v; else node.setAttribute(k, v);
  }
  node.append(...kids.filter(k => k != null));
  return node;
}
export function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'ico'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', '#i-' + name); svg.append(use);
  return svg;
}
const px = v => Math.max(1, Math.round(v));
export const pic = (src, alt = '') => el('img', { className: 'pic', alt, loading: 'lazy', draggable: false, onerror() { this.classList.add('gone'); }, src });
export function canvasOf(w, h) {
  const c = document.createElement('canvas'); c.width = px(w); c.height = px(h);
  return c;
}

// 크기가 같으면 지워서 다시 쓰고, 다르면 옛 캔버스의 메모리를 바로 놓는다
export function reuse(c, w, h) {
  if (c && c.width === px(w) && c.height === px(h)) { c.getContext('2d').clearRect(0, 0, c.width, c.height); return c; }
  if (c) c.width = 0;
  return canvasOf(w, h);
}

// 그림은 한 번만 받는다. 못 받으면 null이고, 그리는 쪽은 단색으로 대신한다.
const images = new Map();
export function loadImage(src) {
  if (!images.has(src)) {
    const img = new Image(); img.src = src;
    images.set(src, { img, ready: img.decode().then(() => img, () => { if (images.get(src)?.img === img) images.delete(src); return null; }) });
  }
  return images.get(src).ready;
}
export const ready = src => { const img = images.get(src)?.img; return img?.complete && img.naturalWidth ? img : null; };

const OVER = { bow: 'assets/over/bow.webp', snow: 'assets/over/snow.webp' };
export const frameOf = doc => FRAMES.find(f => f.id === doc.frame) ?? FRAMES[0];
const artOf = (frame, small) => frame.art && (small ? frame.art.replace('.webp', '-s.webp') : frame.art);
export const sceneSrc = cut => SCENES.find(s => s.id === cut.bg)?.src;

// fit: 맨 아래 글씨에서 다른 글꼴과 비슷한 크기로 보이게 하는 배율
export const FONTS = [
  { id: 'Bagel Fat One', name: '통통', weight: 400 }, { id: 'NanumSquareRound', name: '또박또박', weight: 800 },
  { id: 'Gaegu', name: '손글씨', weight: 700, fit: 1.25 }, { id: 'Gowun Batang', name: '편지', weight: 700 },
];
// 프레임 글자에만 쓰는 제목 글꼴. 쓰는 글자만 추려 두어 손님이 적는 글에는 쓰지 않는다
const TITLE_FONTS = ['Playball', 'Song Myung'];
const fontCss = (id, size) => `${TITLE_FONTS.includes(id) ? 400 : FONTS.find(f => f.id === id)?.weight ?? 700} ${size}px "${id}"`;

// 캔버스에 쓸 그림과 글꼴을 미리 준비하고, 못 받은 것의 이름을 돌려준다. 글꼴은 쓰는 글자 조각만 받는다. small은 사진을 꾸미지 않은 작은 견본용.
// late: 저장할 때만 준다. 이것이 끝나면 더 기다리지 않는다.
export async function prepare(doc, small = false, late = null) {
  const f = frameOf(doc), list = [[artOf(f, small), '프레임 그림']], title = lang => { const t = letterOf(f, lang, doc.font); return [t.font, t.print]; };
  const soon = job => late ? Promise.race([job, late]) : job;
  if (f.over?.includes('bow-top')) list.push([OVER.bow, '프레임 장식']);
  if (f.over?.includes('snow-cuts')) list.push([OVER.snow, '프레임 장식']);
  for (const s of doc.stickers) list.push([s.src, '스티커']);
  if (!small) list.push(...doc.cuts.map(c => [sceneSrc(c), '배경']));
  const fonts = [title(doc.lang), [doc.font ?? f.font, (doc.date || !late ? dateText() : '') + doc.text.trim()], ...doc.stickers.filter(s => s.text).map(s => [s.font, s.text])];
  const jobs = [
    ...list.filter(([src]) => src).map(async ([src, name]) => await soon(loadImage(src)) ? null : name),
    // 글꼴 목록(CSS)을 못 받았으면 load는 빈손으로 성공하므로, 목록에 있는지도 본다
    ...fonts.filter(([, t]) => t).map(async ([id, t]) => await soon(document.fonts.load(fontCss(id, 40), t).then(() => [...document.fonts].some(x => x.family.replace(/["']/g, '') === id), () => false)) ? null : '글꼴'),
  ];
  if (!small) {
    jobs.push(soon(loadProps(doc)).then(ok => ok ? null : '소품'));
    for (const lang of ['ko', 'en']) { const [id, t] = title(lang); document.fonts.load(fontCss(id, 40), t).catch(() => {}); }   // 언어를 넘길 때 글자가 잠깐 비지 않게 짝도 받되 기다리지는 않는다
  }
  return [...new Set((await Promise.all(jobs)).filter(Boolean))];
}
// 저장하기 전의 준비. 못 받은 것이 있으면 한 번 더 받아 보고, 그래도 없는 것의 이름을 돌려준다. 모두 합쳐 20초까지만 기다린다.
export async function prepareToSave(doc) {
  let timer, over = false; const late = new Promise(ok => { timer = setTimeout(() => { over = true; ok(); }, 20000); });
  let left = await prepare(doc, false, late);
  if (left.includes('글꼴') && !over) await renewFonts(late);
  if (left.length && !over) left = await prepare(doc, false, late);
  clearTimeout(timer);
  // 응답 없이 멈춘 그림은 끊어야, 다시 시도할 때 같은 요청에 매달리지 않고 새로 받는다
  if (left.length) for (const [src, { img }] of images) if (!img.complete) { images.delete(src); img.src = ''; }
  return left;
}
// 한 번 실패한 글꼴은 브라우저가 다시 받지 않는다. 글꼴 CSS를 새로 걸어야 처음부터 받는다.
async function renewFonts(late) {
  const old = document.querySelector('link[href$="fonts.css"]'), link = old?.cloneNode(); if (!old) return;
  const ok = await Promise.race([new Promise(end => { link.onload = () => end(true); link.onerror = () => end(false); old.after(link); }), late]);
  (ok ? old : link).remove();
}

const newCut = (shot = null, flip = false) => ({
  shot, flip, zoom: 1, x: 0, y: 0, bg: '', level: 'natural', beauty: defaultBeauty(), color: defaultColor(),
  props: { head: null, eyes: null, nose: null, mouth: null }, mix: false,
});
export const newDoc = () => ({ layout: 'strip', frame: 'velvet', cuts: [0, 1, 2, 3].map(() => newCut()), stickers: [], strokes: [], text: '', date: true, font: null, lang: null });   // font와 lang이 비면 프레임의 원래 것을 쓴다

export const pad = n => String(n).padStart(2, '0');
export function dateText(d = new Date()) { return `${d.getFullYear()}.${pad(d.getMonth() + 1)}.${pad(d.getDate())}`; }

/* ---- 컷 하나 ---- */
let engine;
export function beautyEngine() { return engine ??= createBeauty(); }

// 소품은 뒤쪽(작은) 얼굴부터 씌우고, 앞에 있는 큰 얼굴은 가리지 않게 그 얼굴 자리를 도려내고 그린다.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
// 컷에서 고른 소품과, 네 컷을 그리는 데 필요한 소품 그림 받기
const worn = cut => Object.values(cut.props).filter(Boolean);
const loadProps = doc => preloadProps(doc.cuts.some(c => c.mix) ? PROPS.map(p => p.id) : doc.cuts.flatMap(worn));
const HEADS = PROPS.filter(p => p.slot === 'head').map(p => p.id);
export function wearProps(ctx, w, h, faces, cut) {
  const ids = worn(cut), rest = ids.filter(id => !HEADS.includes(id));
  if (!faces.length || !ids.length && !cut.mix) return;
  const across = faces.slice().sort((a, b) => a.pts[336] - b.pts[336]), near = faces.slice().sort((a, b) => a.w - b.w);
  near.forEach((f, i) => {
    ctx.save();
    for (const g of near.slice(i + 1)) {
      const hole = new Path2D(); hole.rect(-w, -h, w * 3, h * 3);
      OVAL.forEach((n, j) => hole[j ? 'lineTo' : 'moveTo'](g.pts[n * 2] * w, g.pts[n * 2 + 1] * h)); hole.closePath();
      ctx.clip(hole, 'evenodd');
    }
    drawProps(ctx, w, h, f, cut.mix ? [HEADS[across.indexOf(f) % HEADS.length], ...rest] : ids);
    ctx.restore();
  });
}
// 얼굴 인식도 WebGL이 있어야 돌아간다. 없으면 17MB를 받지 않는다.
export const findFaces = () => beautyEngine().ok ? loadFaces() : Promise.reject(Error('WebGL2 없음'));

// 배경·보정·색감·소품까지 마친 컷. raw면 보정과 색감 없이 보여 준다.
// into: 크기가 같으면 다시 쓸 캔버스. 끄는 동안 새 캔버스가 쌓이면 아이폰에서 화면이 빈다. 배경을 합치는 scene도 하나를 돌려 쓴다.
let scene;
export function renderCut(shot, cut, side, raw = false, into = null) {
  const k = Math.min(1, side / Math.max(shot.canvas.width, shot.canvas.height));
  const out = reuse(into, shot.canvas.width * k, shot.canvas.height * k), { width: w, height: h } = out, ctx = out.getContext('2d');
  const faces = shot.faces ?? [], b = beautyEngine();
  let src = shot.canvas;
  if (cut.bg && shot.person) {
    scene = reuse(scene, w, h);
    drawScene(scene.getContext('2d'), w, h, src, shot.person, cut.bg, ready(sceneSrc(cut)));
    src = scene;
  }
  ctx.drawImage(raw || !b.ok ? src : b.render(src, w, h, faces, cut.level === 'off' ? null : cut.beauty, cut.color), 0, 0, w, h);
  wearProps(ctx, w, h, faces, cut);
  return out;
}

// 컷 칸에 사진을 채운다. x, y는 남는 폭을 -1~1로 움직인 값이라 칸 밖이 비지 않는다.
export function slack(img, box, zoom) {
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, s = Math.max(box.w / w, box.h / h) * zoom;
  return { w, h, s, x: Math.max(0, (w * s - box.w) / 2), y: Math.max(0, (h * s - box.h) / 2) };
}
// 세로로 든 폰 사진은 가로 칸에서 위아래가 많이 잘린다. 얼굴이 칸 밖으로 나가면 처음 위치만 얼굴에 맞춘다.
// 사용자가 옮긴 컷(자동으로 정한 값과 다른 컷)은 건드리지 않는다.
export function aimCuts(doc, shots) {
  doc.cuts.forEach((cut, i) => {
    const { canvas, faces } = shots[i] ?? {};
    if (!canvas || !faces?.length || canvas.height <= canvas.width || cut.zoom !== 1 || cut.x || cut.y !== (cut.auto ?? 0)) return;
    const box = LAYOUTS[doc.layout].cuts[i], k = slack(canvas, box, 1), H = k.h * k.s, spans = faces.map(f => f.pts.filter((_, n) => n % 2)).map(ys => ({ lo: Math.min(...ys), hi: Math.max(...ys) }));
    let y = 0;
    if (k.y) {
      const lo = Math.min(...spans.map(s => s.lo)) * H, hi = Math.max(...spans.map(s => s.hi)) * H, tall = Math.max(...spans.map(s => s.hi - s.lo)) * H;
      const top = Math.max(0, lo - tall * .35), end = hi + tall * .06;   // 얼굴 점은 이마까지라 머리카락 몫을 더한다
      if (top < k.y || end > k.y + box.h) {
        const view = end - top > box.h ? (lo + hi - box.h) / 2 : faces.length > 1 ? (top + end - box.h) / 2 : top - Math.min(box.h * .05, box.h - end + top);
        y = Math.round(Math.max(-1, Math.min(1, 1 - view / k.y)) * 100) / 100;
      }
    }
    cut.y = cut.auto = y;
  });
}
export function drawPhoto(ctx, box, img, { flip = false, zoom = 1, x = 0, y = 0 } = {}) {
  const k = slack(img, box, zoom);
  ctx.save();
  ctx.beginPath(); ctx.rect(box.x, box.y, box.w, box.h); ctx.clip();
  ctx.translate(box.x + box.w / 2 + x * k.x, box.y + box.h / 2 + y * k.y);
  ctx.scale(flip ? -k.s : k.s, k.s);
  ctx.drawImage(img, -k.w / 2, -k.h / 2, k.w, k.h);
  ctx.restore();
}

/* ---- 네컷 한 장 ---- */
// 2:3 레이아웃 배경은 위쪽 절반과 아래쪽 절반을 이어 붙이고 이음새 80px을 서로 섞는다.
// 끄는 동안 계속 다시 그리므로 합친 한 장을 기억한다(본 그림 하나, 작은 견본 하나).
const joined = { big: null, small: null };
function join(art, L, m, slot) {
  const key = [art.src, L.w, L.h, m].join('|'), old = joined[slot];
  if (old?.key === key) return old.img;
  if (old) old.img.width = 0;
  const k = L.w / art.naturalWidth, half = L.h / 2 + 40, part = half / k;
  const img = canvasOf(L.w * m, L.h * m), ctx = img.getContext('2d'), low = canvasOf(L.w * m, half * m), g = low.getContext('2d');
  ctx.scale(m, m); ctx.drawImage(art, 0, 0, art.naturalWidth, part, 0, 0, L.w, half);
  g.scale(m, m); g.drawImage(art, 0, art.naturalHeight - part, art.naturalWidth, part, 0, 0, L.w, half);
  const fade = g.createLinearGradient(0, 0, 0, 80); fade.addColorStop(0, 'transparent'); fade.addColorStop(1, '#000');
  g.globalCompositeOperation = 'destination-in'; g.fillStyle = fade; g.fillRect(0, 0, L.w, half);
  ctx.drawImage(low, 0, L.h - half, L.w, half); low.width = 0;
  joined[slot] = { key, img };
  return img;
}
function background(ctx, L, frame, small) {
  ctx.fillStyle = frame.color; ctx.fillRect(0, 0, L.w, L.h);
  const art = frame.art && (ready(artOf(frame, small)) ?? ready(artOf(frame, !small)));
  if (!art) return;
  const tall = Math.abs(art.naturalHeight / art.naturalWidth - L.h / L.w) < .15;
  ctx.drawImage(tall ? art : join(art, L, Math.min(1, ctx.getTransform().a), small ? 'small' : 'big'), 0, 0, L.w, L.h);
}
// iOS 15에는 roundRect가 없다. 그때는 네모로 그린다.
const round = (path, x, y, w, h, r) => path.roundRect ? path.roundRect(x, y, w, h, r) : path.rect(x, y, w, h);

function footer(ctx, L, frame, doc) {
  const words = doc.text.trim();   // 빈칸만 넣은 문구는 없는 것으로 본다
  const title = letterOf(frame, doc.lang, doc.font), font = doc.font ?? frame.font, fitOf = id => FONTS.find(f => f.id === id)?.fit ?? 1, fit = fitOf(font), cx = L.w * (frame.x ?? .5), room = L.w * (frame.textW ?? .58);
  // 긴 문구는 눌러 찌그러뜨리지 않고 글자 크기를 줄여 폭에 맞춘다
  const write = (text, size, y, room) => {
    size *= fit; ctx.font = fontCss(font, size);
    const w = ctx.measureText(text).width; if (w > room) ctx.font = fontCss(font, size * room / w);
    ctx.fillText(text, cx, y);
  };
  // 프레임 글자. 자간은 글자를 하나씩 놓아 준다(사파리의 캔버스에는 letterSpacing이 없다)
  const head = (y, k) => {
    const all = title.track ? [...title.print] : [title.print];
    let size = title.size * fitOf(title.font) * k, wide, sum;
    const measure = () => { ctx.font = fontCss(title.font, size); wide = all.map(c => ctx.measureText(c).width + size * title.track); sum = wide.reduce((a, b) => a + b) - size * title.track; };
    measure(); if (sum > room) { size *= room / sum; measure(); }
    ctx.save();
    if (frame.mark === 'stamp') {
      const w = sum + 48 * k, h = 76 * k, p = new Path2D(); round(p, cx - w / 2, y - h / 2, w, h, 12 * k); ctx.strokeStyle = frame.ink; ctx.lineWidth = 4 * k; ctx.stroke(p);
    }
    if (frame.mark === 'label') { const w = 520 * k, h = 100 * k, p = new Path2D(); round(p, cx - w / 2, y - h / 2, w, h, 6 * k); ctx.fill(p); ctx.fillStyle = frame.color; }
    // 글꼴마다 기준선이 달라 가운데는 실제 글자 높이로 맞춘다
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(title.print), base = y + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    let x = cx - sum / 2; all.forEach((c, i) => { ctx.fillText(c, x, base); x += wide[i]; });
    ctx.restore();
  };
  ctx.fillStyle = frame.ink; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let k = L.w / 1200;
  if (frame.at) {   // 무늬 띠가 있는 배경은 아래에서 잰 자리에 놓고 글은 한 줄로 쓴다
    head(L.h - frame.at.letter * k, k);
    return write([words, doc.date && dateText()].filter(Boolean).join('   '), 44 * k, L.h - frame.at.line * k, L.w * .86);
  }
  const t = frame.textScale ?? 1;
  // wrap: 옆 그림 때문에 폭을 넓힐 수 없는 프레임은 긴 문구를 둘로 나눈다. 되도록 띄어 쓴 곳에서, 두 줄의 길이가 비슷하게.
  const split = () => {
    ctx.font = fontCss(font, 54 * t * k * fit); const wide = s => ctx.measureText(s).width, all = [...words];
    if (!frame.wrap || wide(words) * .85 <= room) return [words];
    const cost = i => Math.max(wide(all.slice(0, i).join('').trim()), wide(all.slice(i).join('').trim())) + (all[i] === ' ' ? 0 : room * .15);
    const i = all.map((_, n) => n).slice(1).reduce((a, b) => cost(b) < cost(a) ? b : a);
    return [all.slice(0, i).join('').trim(), all.slice(i).join('').trim()];
  };
  const lines = [...(words ? split() : []).map((s, _, all) => [s, 54 * t, (all[1] ? 57 : 64) * t]), doc.date && [dateText(), 38 * t, 46 * t]].filter(Boolean);
  const tall = frame.mark ? 76 : title.size, gap = lines.length ? frame.letterGap ?? 16 : 0, total = tall + gap + lines.reduce((n, l) => n + l[2], 0);
  k = Math.min(k, L.foot.h * .8 / total);   // 띠가 낮은 레이아웃에서는 전체를 줄여 숨 쉴 자리를 남긴다
  let y = L.foot.y + (L.foot.h - total * k) / 2 + (frame.letterY ?? 0) * k;
  head(y + tall * k / 2, k);
  y += (tall + gap) * k;
  for (const [text, size, lh] of lines) { write(text, size * k, y + lh * k / 2, room); y += lh * k; }
}

// cutAt(i) -> { img, flip, zoom, x, y } 또는 null. 한 컷씩 불러 큰 그림을 여러 장 쥐고 있지 않게 한다.
export function drawPaper(ctx, width, doc, cutAt, small = false) {
  const L = LAYOUTS[doc.layout], F = frameOf(doc);
  ctx.save(); ctx.scale(width / L.w, width / L.w);
  ctx.imageSmoothingQuality = 'high';
  background(ctx, L, F, small);
  const snow = F.over?.includes('snow-cuts') && ready(OVER.snow), bow = F.over?.includes('bow-top') && ready(OVER.bow);
  L.cuts.forEach((c, i) => {
    const shape = new Path2D(); round(shape, c.x, c.y, c.w, c.h, F.radius);
    ctx.save(); ctx.clip(shape);
    const p = cutAt(i);
    if (p) drawPhoto(ctx, c, p.img, p);
    else { ctx.fillStyle = F.empty ?? 'rgba(238,243,241,.82)'; ctx.fillRect(c.x, c.y, c.w, c.h); }
    ctx.restore();
    if (F.line) { ctx.strokeStyle = F.line.color; ctx.lineWidth = F.line.w; ctx.stroke(shape); }
    if (snow) {
      const sw = c.w + 28, sh = Math.min(sw * snow.naturalHeight / snow.naturalWidth, c.h * .16), x = c.x - 14, y = c.y + c.h - sh + 22;
      ctx.save(); ctx.beginPath(); round(ctx, x, y - sh, sw, sh * 2, sh * .42); ctx.clip();   // 양 끝이 칼로 자른 듯 끊기지 않게 둥글린다
      ctx.drawImage(snow, x, y, sw, sh); ctx.restore();
    }
  });
  if (bow) { const s = L.w * .2; ctx.drawImage(bow, (L.w - s) / 2, L.cuts[0].y - s * .62, s, s * bow.naturalHeight / bow.naturalWidth); }
  footer(ctx, L, F, doc);
  ctx.restore();
}

/* ---- 그리기 ---- */
// 점은 네컷 크기 기준 0~1. 반짝이는 순서로 정한 자리라 다시 그려도 흔들리지 않는다.
export function drawStroke(ctx, W, H, s) {
  const p = s.pts, w = s.w * W;
  ctx.save();
  ctx.lineCap = ctx.lineJoin = 'round'; ctx.lineWidth = w; ctx.strokeStyle = s.color;
  if (s.pen === 'erase') { ctx.globalCompositeOperation = 'destination-out'; ctx.lineWidth = w * 2.4; }
  ctx.beginPath(); ctx.moveTo(p[0] * W, p[1] * H);
  if (p.length === 2) ctx.lineTo(p[0] * W + .1, p[1] * H);
  for (let i = 2; i < p.length; i += 2) {
    const x = p[i - 2] * W, y = p[i - 1] * H, nx = p[i] * W, ny = p[i + 1] * H;
    ctx.quadraticCurveTo(x, y, (x + nx) / 2, (y + ny) / 2);
    if (i === p.length - 2) ctx.lineTo(nx, ny);
  }
  ctx.stroke();
  if (s.pen === 'glitter') {
    let run = 0, n = 0;
    for (let i = 2; i < p.length; i += 2) {
      const x0 = p[i - 2] * W, y0 = p[i - 1] * H, dx = p[i] * W - x0, dy = p[i + 1] * H - y0, len = Math.hypot(dx, dy);
      for (; run < len; run += w * .38) {
        n++;
        const r = k => { const v = Math.sin(n * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
        const x = x0 + dx * run / len + (r(1) - .5) * w * 1.3, y = y0 + dy * run / len + (r(2) - .5) * w * 1.3, a = w * (.14 + r(3) * .42), q = a * .22;
        ctx.fillStyle = n % 3 ? '#FFFFFF' : '#F3B94D';
        ctx.beginPath(); ctx.moveTo(x, y - a);
        for (const [u, v] of [[q, -q], [a, 0], [q, q], [0, a], [-q, q], [-a, 0], [-q, -q]]) ctx.lineTo(x + u, y + v);
        ctx.fill();
      }
      run -= len;
    }
  }
  ctx.restore();
}
// at: 이 캔버스에서 네컷 한 장이 놓인 자리와 크기. 컷을 확대해 볼 때만 캔버스보다 크다.
export function strokeLayer(W, H, strokes, into, at = { x: 0, y: 0, w: W, h: H }) {
  const c = reuse(into, W, H), g = c.getContext('2d');
  g.save(); g.translate(at.x, at.y);
  for (const s of strokes) drawStroke(g, at.w, at.h, s);
  g.restore();
  return c;
}

/* ---- 스티커 ---- */
let ruler;
export function stickerSize(s, W) {   // size는 네컷 폭 대비 크기
  if (s.src) { const i = ready(s.src); return { w: s.size * W, h: s.size * W * (i ? i.naturalHeight / i.naturalWidth : 1) }; }
  ruler ??= canvasOf(1, 1).getContext('2d'); ruler.font = fontCss(s.font, 100);
  return { w: (ruler.measureText(s.text).width / 100 + .3) * s.size * W, h: 1.35 * s.size * W };
}
export function drawStickers(ctx, W, H, list) {
  for (const s of list) {
    const { w, h } = stickerSize(s, W);
    ctx.save(); ctx.translate(s.x * W, s.y * H); ctx.rotate(s.rot); if (s.flip) ctx.scale(-1, 1);
    if (s.src) { const i = ready(s.src); if (i) ctx.drawImage(i, -w / 2, -h / 2, w, h); }
    else {
      const px = s.size * W;
      ctx.font = fontCss(s.font, px); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = px * .2; ctx.strokeStyle = ['#FFFFFF', '#F3B94D', '#BFD9DA'].includes(s.color) ? '#143429' : '#FFFFFF';
      ctx.strokeText(s.text, 0, 0); ctx.fillStyle = s.color; ctx.fillText(s.text, 0, 0);
    }
    ctx.restore();
  }
}

/* ---- 저장용과 움직이는 네컷 ---- */
const breathe = () => new Promise(ok => setTimeout(ok));
// 두 함수 모두 부르기 전에 prepareToSave로 그림과 글꼴을 준비해 둔다
export async function composeFinal(doc, shots) {
  const L = LAYOUTS[doc.layout], out = canvasOf(L.w, L.h), ctx = out.getContext('2d'), cuts = [];
  for (let i = 0; i < 4; i++) {
    const c = L.cuts[i], full = renderCut(shots[i], doc.cuts[i], 1920), box = canvasOf(c.w, c.h);
    const g = box.getContext('2d'); g.imageSmoothingQuality = 'high';
    drawPhoto(g, { x: 0, y: 0, w: c.w, h: c.h }, full, doc.cuts[i]);
    cuts.push({ img: box }); full.width = 0;
    await breathe();
  }
  drawPaper(ctx, L.w, doc, i => cuts[i]);
  if (doc.strokes.length) ctx.drawImage(strokeLayer(L.w, L.h, doc.strokes), 0, 0);
  drawStickers(ctx, L.w, L.h, doc.stickers);
  if (joined.big) { joined.big.img.width = 0; joined.big = null; }   // 저장 크기로 만든 것은 다시 쓸 일이 없다
  if (scene) scene.width = 0;
  return out;
}

// 결과 화면의 작은 견본: 컷 하나의 장면들만 꾸민다. 작아서 얼굴과 사람은 정지 사진에서 찾은 것을 그대로 쓴다.
export async function movingCut(doc, shots, i, W, alive) {
  const s = shots[i], cut = doc.cuts[i], L = LAYOUTS[doc.layout], c = L.cuts[i], k = W / c.w, H = Math.round(c.h * k), scenes = [];
  const add = canvas => scenes.push(renderCut({ canvas, faces: s.faces, person: s.person }, cut, 320));
  for (const blob of s.clip) {
    const canvas = await blobToCanvas(blob, 320).catch(() => null); if (!alive()) return null;
    if (canvas) { add(canvas); canvas.width = 0; }
    await breathe(); if (!alive()) return null;
  }
  if (s.canvas) add(s.canvas);
  const ink = strokeLayer(W, H, doc.strokes, null, { x: -c.x * k, y: -c.y * k, w: L.w * k, h: L.h * k });
  return {
    count: scenes.length,
    draw(ctx, n) {
      drawPhoto(ctx, { x: 0, y: 0, w: W, h: H }, scenes[n], cut); ctx.drawImage(ink, 0, 0);
      ctx.save(); ctx.translate(-c.x * k, -c.y * k); drawStickers(ctx, L.w * k, L.h * k, doc.stickers); ctx.restore();
    },
  };
}

// 셔터 직전에 담아 둔 원본 장면들을 정지 컷과 똑같이 꾸민다. 사람은 장면마다 움직이니 배경도 따로 오려낸다.
export async function movingPaper(doc, shots, W, onStep) {
  const L = LAYOUTS[doc.layout], H = Math.round(W * L.h / L.w), HOLD = 4, SIDE = 480;
  const eye = await findFaces().catch(() => null);   // 얼굴 인식을 못 쓰면 색감만 입힌다
  const placed = doc.cuts.map((c, i) => c.bg && shots[i].person && shots[i]).filter(Boolean), cutOut = placed.length && await loadCutter().catch(() => null);
  const total = [...new Set(shots)].reduce((n, s) => n + (s.clip?.length ?? 0), 0), as = (shot, cut) => ({ ...cut, img: renderCut(shot, cut, SIDE) }), reels = [];
  let seen = 0;
  // 장면을 하나씩 풀어 꾸미고 바로 놓는다. 쉰 장면을 한꺼번에 쥐고 있으면 아이폰에서 탭이 다시 열릴 수 있다.
  for (const s of new Set(shots)) {
    const mine = [0, 1, 2, 3].filter(i => shots[i] === s);
    for (const i of mine) reels[i] = { still: as(s, doc.cuts[i]), reel: [] };
    for (const blob of s.clip ?? []) {
      let canvas, person;
      try {
        canvas = await blobToCanvas(blob, SIDE); person = placed.includes(s) && cutOut?.(canvas);
        const f = { canvas, faces: eye ? await eye.still(canvas) : [], person: person || s.person };
        mine.map(i => as(f, doc.cuts[i])).forEach((c, k) => reels[mine[k]].reel.push(c));
      } catch { /* 못 읽은 장면은 건너뛴다 */ } finally { for (const c of [canvas, person]) if (c) c.width = 0; }
      onStep(++seen / total); await breathe();
    }
  }
  const count = Math.max(...reels.map(r => r.reel.length)), ink = strokeLayer(W, H, doc.strokes);
  return {
    width: W, height: H, count: count + HOLD, delay: 125,
    draw(ctx, n) {
      drawPaper(ctx, W, doc, i => { const { reel, still } = reels[i]; return n < count ? reel[Math.max(0, n - count + reel.length)] ?? still : still; });
      ctx.drawImage(ink, 0, 0); drawStickers(ctx, W, H, doc.stickers);
    },
  };
}
