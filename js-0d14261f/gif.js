// 움직이는 네컷 GIF 만들기

import { GIFEncoder, quantize, applyPalette } from '../vendor/gifenc.esm.js';

const rest = () => new Promise(ok => setTimeout(ok));

export async function makeGif({ width, height, count, delay, draw, onProgress }) {
  const canvas = document.createElement('canvas'), ctx = canvas.getContext('2d', { willReadFrequently: true });
  canvas.width = width;
  canvas.height = height;
  const frame = i => { draw(ctx, i); return ctx.getImageData(0, 0, width, height).data; };

  // 팔레트는 첫 장면과 가운데 장면으로 한 번만 만든다. 장면마다 팔레트가 바뀌면 깜빡인다.
  const first = frame(0), both = new Uint8Array(first.length * 2);
  both.set(first);
  both.set(frame(count >> 1), first.length);
  const palette = quantize(both, 256, { format: 'rgb565' }), gif = GIFEncoder();
  for (let i = 0; i < count; i++) {
    gif.writeFrame(applyPalette(frame(i), palette, 'rgb565'), width, height, i ? { delay } : { palette, delay, repeat: 0 });
    onProgress((i + 1) / count);
    await rest();
  }
  gif.finish();
  return new Blob([gif.bytes()], { type: 'image/gif' });
}
