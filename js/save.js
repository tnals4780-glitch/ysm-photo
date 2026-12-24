// 저장·공유·인쇄·QR

import qrcode from '../vendor/qrcode.mjs';

// 폰과 태블릿만 true. 터치되는 노트북은 마우스가 기본이라 PC로 본다.
export function isTouchDevice() {
  try {
    return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || matchMedia('(pointer: coarse)').matches;
  } catch {
    return false;
  }
}

export function canShareFile(file) {
  try {
    return !!(file && navigator.share && navigator.canShare && navigator.canShare({ files: [file] }));
  } catch {
    return false;
  }
}

// 사파리는 손짓 직후에만 navigator.share를 허용하므로 이 함수 안에서 await를 쓰지 않는다.
export function shareFile(file, text) {
  if (!file || !navigator.share) return Promise.resolve('failed');
  const data = { files: [file] };
  if (text) data.text = text;
  try {
    if (navigator.canShare && !navigator.canShare({ files: [file] })) return Promise.resolve('failed');
    const p = navigator.share(data);
    return Promise.resolve(p).then(() => 'shared', e => (e && e.name === 'AbortError' ? 'cancelled' : 'failed'));
  } catch (e) {
    return Promise.resolve(e && e.name === 'AbortError' ? 'cancelled' : 'failed');
  }
}

export function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'ysm-photo.jpg';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => { try { URL.revokeObjectURL(url); } catch {} }, 10000);
}

export async function shareLink(url, title) {
  if (navigator.share && isTouchDevice()) {
    try {
      await navigator.share({ title: title || undefined, url });
      return 'shared';
    } catch (e) {
      return e && e.name === 'AbortError' ? 'cancelled' : 'failed';
    }
  }
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(url);
      return 'copied';
    }
  } catch {}
  try {
    const ta = document.createElement('textarea');
    ta.value = url;
    ta.setAttribute('readonly', '');
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0;';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, url.length);
    const ok = document.execCommand('copy');
    ta.remove();
    return ok ? 'copied' : 'failed';
  } catch {
    return 'failed';
  }
}

// qrcode-generator로 만든 QR을 눈색 바탕·솔잎색 모듈로 그린다.
export function qrCanvas(text, size = 240) {
  const qr = qrcode(0, 'M');
  qr.addData(String(text));
  qr.make();
  const n = qr.getModuleCount();
  const total = n + 8; // 조용한 여백 4칸씩
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#EEF3F1';
  ctx.fillRect(0, 0, size, size);
  ctx.fillStyle = '#1F4B3F';
  for (let row = 0; row < n; row++) {
    const y0 = Math.round((row + 4) * size / total);
    const y1 = Math.round((row + 5) * size / total);
    for (let col = 0; col < n; col++) {
      if (!qr.isDark(row, col)) continue;
      const x0 = Math.round((col + 4) * size / total);
      const x1 = Math.round((col + 5) * size / total);
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  }
  return canvas;
}

// 숨긴 iframe에 4x6인치 페이지를 만들어 이미지가 다 읽힌 뒤 인쇄한다.
export function printImage(url, layoutId) {
  const old = document.getElementById('ysm-print');
  if (old) old.remove();
  const frame = document.createElement('iframe');
  frame.id = 'ysm-print';
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-9999px;top:0;width:4in;height:6in;border:0;';
  document.body.appendChild(frame);
  const win = frame.contentWindow;
  const doc = frame.contentDocument;
  if (!win || !doc) { frame.remove(); return; }

  const two = layoutId === 'strip';
  const src = String(url).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  const img = `<img src="${src}" alt="">`;
  const w = two ? '2in' : '4in';
  doc.open();
  doc.write('<!doctype html><html><head><meta charset="utf-8"><style>'
    + '@page { size: 4in 6in; margin: 0; }'
    + 'html,body{margin:0;padding:0;width:4in;height:6in;overflow:hidden;background:#fff}'
    + 'body{display:flex}'
    + `img{display:block;width:${w};height:6in;object-fit:fill}`
    + `</style></head><body>${img}${two ? img : ''}</body></html>`);
  doc.close();

  let removed = false;
  const cleanup = () => {
    if (removed) return;
    removed = true;
    try { frame.remove(); } catch {}
  };
  win.addEventListener('afterprint', cleanup);
  const imgs = Array.prototype.slice.call(doc.images);
  let left = imgs.length || 1;
  const ready = () => {
    if (--left > 0) return;
    setTimeout(() => {
      if (removed) return;
      try {
        win.focus();
        win.print();
      } catch {
        cleanup();
      }
    }, 50);
  };
  imgs.forEach(im => {
    if (im.complete) { ready(); return; }
    im.addEventListener('load', ready, { once: true });
    im.addEventListener('error', ready, { once: true });
  });
  if (!imgs.length) ready();
}
