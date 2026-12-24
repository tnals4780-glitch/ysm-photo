// 저장된 파일을 맥의 sips로 끝까지 다시 풀어 완성 사진과 견준다.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';

export function decode(file, out) {   // 전체 크기로 푼 [너비, 높이]
  const png = path.join(out, 'decoded.png'); execFileSync('sips', ['-s', 'format', 'png', file, '--out', png], { stdio: 'ignore' });
  const b = fs.readFileSync(png); return [b.readUInt32BE(16), b.readUInt32BE(20)];
}
export function samePicture(a, b, out) {   // 줄인 두 그림의 화소 평균 차이 (0~255)
  const [x, y] = [a, b].map((f, i) => { const t = path.join(out, `small${i}.bmp`); execFileSync('sips', ['-s', 'format', 'bmp', '-z', '360', '120', f, '--out', t], { stdio: 'ignore' }); const d = fs.readFileSync(t); fs.rmSync(t); return d.subarray(d.readUInt32LE(10)); });
  if (x.length !== y.length) return 255;
  let s = 0; for (let i = 0; i < x.length; i++) s += Math.abs(x[i] - y[i]); return s / x.length;
}
export function savedPhoto(out, jpg, say) {   // 맥 사파리: 저장을 누르기 전에 부르고, 누른 뒤 돌려준 함수를 부른다
  const dir = path.join(os.homedir(), 'Downloads'), files = () => fs.readdirSync(dir).filter(f => /\.jpe?g$/i.test(f)), before = new Set(files());
  return async () => {
    for (let i = 0; i < 20; i++) {
      const name = files().find(f => !before.has(f) && fs.readFileSync(path.join(dir, f)).equals(jpg));
      if (name) {
        const to = path.join(out, 'saved.jpg'); fs.copyFileSync(path.join(dir, name), to); const size = decode(to, out);
        if (size.join() !== '1200,3600') throw Error('저장본 크기 ' + size);
        say(`통과 저장본: Downloads/${name} ${jpg.length}바이트, 완성 사진과 바이트 일치, 다시 푼 크기 ${size.join('x')}`); return;
      }
      await new Promise(r => setTimeout(r, 1000));
    }
    throw Error('Downloads에 새로 저장한 원본 일치 JPG가 없다: ' + fs.readdirSync(dir).join(','));
  };
}
