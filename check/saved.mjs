import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

export function savedPhoto(device, out, jpg, say) {
  const dir = device ? path.join(os.homedir(), 'Library/Developer/CoreSimulator/Devices', device.udid, 'data/Media/DCIM') : path.join(os.homedir(), 'Downloads');
  const files = () => fs.existsSync(dir) ? fs.readdirSync(dir, {recursive:true}).filter(f => /\.jpe?g$/i.test(f)) : [];
  const before = new Set(files());
  return async () => {
    if (device) {
      try { execFileSync('bash', ['check/save-photo.sh', device.udid, out], {timeout:240000, stdio:'inherit'}); }
      finally { execFileSync('xcrun',['simctl','io',device.udid,'screenshot',path.join(out,'after-save.png')]); }
    }
    for (let i = 0; i < 15; i++) {
      for (const name of files()) {
        if (before.has(name)) continue;
        const src = path.join(dir,name);
        if (!fs.readFileSync(src).equals(jpg)) continue;
        const png = path.join(out,'decoded.png');
        execFileSync('sips',['-s','format','png',src,'--out',png]);
        const buf = fs.readFileSync(png);
        if (buf.readUInt32BE(16)!==1200 || buf.readUInt32BE(20)!==3600) throw Error('decoded dimensions');
        fs.copyFileSync(src,path.join(out,'saved.jpg'));
        say('저장본 검증 성공 ' + (device?'DCIM/':'Downloads/') + name + ' 원본 바이트 일치, PNG 디코딩 1200x3600');
        return;
      }
      await new Promise(r=>setTimeout(r,1000));
    }
    throw Error('새로 저장한 원본 일치 JPG 없음 ' + files().filter(f=>!before.has(f)).join(','));
  };
}
