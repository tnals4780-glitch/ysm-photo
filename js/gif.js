// 움직이는 네컷 GIF 만들기

import { GIFEncoder, quantize, applyPalette } from '../vendor/gifenc.esm.js';

const rest = () => new Promise(r => setTimeout(r, 0));

export async function makeGif({ width, height, count, delay = 400, draw, onProgress = () => {} }) {
  if (!width || !height || !count || count < 1 || typeof draw !== 'function') throw new Error('args');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  onProgress(0);

  // 팔레트는 첫 프레임과 중간 프레임을 섞어 한 번만 만든다. 프레임마다 팔레트가 바뀌면 깜빡인다.
  const sample = (i) => {
    draw(ctx, i);
    const d = ctx.getImageData(0, 0, width, height).data;
    const px = width * height;
    const step = Math.max(1, Math.floor(px / 250000));
    const n = Math.floor(px / step);
    const out = new Uint8Array(n * 4);
    for (let k = 0; k < n; k++) {
      const p = k * step * 4;
      out[k * 4] = d[p];
      out[k * 4 + 1] = d[p + 1];
      out[k * 4 + 2] = d[p + 2];
      out[k * 4 + 3] = d[p + 3];
    }
    return out;
  };

  const picks = count > 1 ? [0, Math.floor(count / 2)] : [0];
  const parts = picks.map(sample);
  let mixed = parts[0];
  if (parts.length > 1) {
    mixed = new Uint8Array(parts[0].length + parts[1].length);
    mixed.set(parts[0], 0);
    mixed.set(parts[1], parts[0].length);
  }
  const palette = quantize(mixed, 256, { format: 'rgb565' });
  await rest();

  const gif = GIFEncoder();
  for (let i = 0; i < count; i++) {
    draw(ctx, i);
    const data = ctx.getImageData(0, 0, width, height).data;
    const index = applyPalette(data, palette, 'rgb565');
    if (i === 0) gif.writeFrame(index, width, height, { palette, delay, repeat: 0 });
    else gif.writeFrame(index, width, height, { delay });
    onProgress((i + 1) / count);
    await rest();
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
