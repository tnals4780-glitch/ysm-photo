// 저장·공유·QR
import qrcode from '../vendor/qrcode.mjs';

export const canShareFile = file => !!navigator.canShare?.({ files: [file] });

// 사파리는 손짓 직후에만 공유 창을 연다. navigator.share보다 앞에 await를 두지 않는다.
export async function shareFile(file, text) {
  try {
    await navigator.share({ files: [file], text });
    return 'shared';
  } catch (e) { return e.name === 'AbortError' ? 'cancelled' : 'failed'; }
}

export function download(file) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = file.name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 600000);   // 저장 위치를 묻는 브라우저에서 고르는 동안 사라져 빈 파일이 남지 않게
}

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch {}
  // 다른 앱 안에서 열린 브라우저는 위 방법을 막기도 한다
  const box = document.createElement('textarea');
  box.value = text;
  box.readOnly = true;
  box.style.cssText = 'position:fixed;left:-9999px;top:0';
  document.body.append(box);
  box.select();
  box.setSelectionRange(0, text.length);
  const ok = document.execCommand('copy');
  box.remove();
  return ok;
}

// 칸 하나가 1px인 QR. 크기는 CSS가 정한다. 둘레에 조용한 여백 네 칸을 둔다.
export function qrCanvas(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const n = qr.getModuleCount(), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  canvas.width = canvas.height = n + 8;
  canvas.style.imageRendering = 'pixelated';
  ctx.fillStyle = '#EEF3F1';
  ctx.fillRect(0, 0, n + 8, n + 8);
  ctx.fillStyle = '#1F4B3F';
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.isDark(y, x)) ctx.fillRect(x + 4, y + 4, 1, 1);
  return canvas;
}
