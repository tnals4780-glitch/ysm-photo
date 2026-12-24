// 카메라 열기, 프레임 추출, 이미지 변환
import { touch } from './inapp.js';

const CODE = { NotAllowedError: 'denied', SecurityError: 'denied', NotFoundError: 'notfound', OverconstrainedError: 'notfound', NotReadableError: 'busy', AbortError: 'busy' };
const fail = code => Object.assign(Error(code), { code });

async function getStream(facing, deviceId) {
  const target = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
  const ask = video => navigator.mediaDevices.getUserMedia({ video, audio: false });
  try {
    // 폰 카메라는 4:3이 16:9보다 옆으로 넓게 담겨 여럿이 들어온다. 노트북 웹캠은 16:9가 기본이다.
    return await ask({ ...target, width: { ideal: 1920 }, height: { ideal: touch ? 1440 : 1080 } })
      .catch(e => { if (CODE[e.name] === 'denied') throw e; return ask(target); });   // 이 크기로 못 켜는 카메라는 크기를 빼고 한 번 더
  } catch (e) { throw fail(CODE[e.name] ?? 'unknown'); }
}

// 윈도우 "휴대폰 연결", 맥의 아이폰 카메라, 방송 프로그램이 만드는 카메라. 노트북에 달린 카메라가 있으면 그쪽을 먼저 쓴다.
const BORROWED = /virtual|가상|phone|아이폰|galaxy|갤럭시|ipad|droidcam|iriun|epoccam|ivcam|\bcamo\b|\bobs\b|manycam|snap camera|desk view|데스크/i;

// 빌려 온 카메라가 잡힐 상황이면 이 기기에 달린 카메라를 돌려준다. label이 없으면 목록 맨 앞(브라우저 기본값)으로 본다.
async function ownInstead(label) {
  const list = await listCameras();
  if (BORROWED.test(label ?? list[0]?.label ?? '')) return list.find(c => c.label && !BORROWED.test(c.label))?.deviceId;
}

// 자동 재생이 막히면 다시 시도한다
async function playVideo(video, track) {
  const giveUp = Date.now() + 10000;   // 권한은 이미 받은 뒤라, 10초 동안 화면이 안 오면 다른 앱이 쓰는 중으로 본다
  for (;;) {
    if (track.readyState === 'ended' || Date.now() > giveUp) throw fail('busy');
    await video.play().catch(() => {});
    if (video.videoWidth && video.readyState >= 2) return;
    await new Promise(ok => setTimeout(ok, 80));
  }
}

export async function openCamera({ facing = 'user', deviceId, into = document.body } = {}) {
  if (!navigator.mediaDevices?.getUserMedia) throw fail(isSecureContext ? 'unsupported' : 'insecure');
  const auto = !deviceId && !touch;   // PC에서 직접 고르지 않았을 때
  if (auto) deviceId = await ownInstead();   // 전에 허용했으면 이름이 보여, 폰을 깨우지 않고 바로 고른다
  let stream = await getStream(facing, deviceId);
  if (auto) {   // 처음 허용한 때는 켜 봐야 이름을 안다
    const own = await ownInstead(stream.getVideoTracks()[0].label);
    if (own) { stream.getTracks().forEach(t => t.stop()); stream = await getStream(facing, own).catch(() => getStream(facing)); }   // 달린 카메라가 안 켜지면 켜졌던 것으로 돌아간다
  }
  const track = stream.getVideoTracks()[0], is = track.getSettings();
  const video = document.createElement('video');
  video.muted = video.playsInline = video.autoplay = true;
  video.srcObject = stream;
  into.append(video);
  const cam = {
    video, stream, deviceId: is.deviceId ?? deviceId, onLost: null,
    facing: is.facingMode || (/back|rear|environment|후면/i.test(track.label) ? 'environment' : 'user'),   // 앞뒤를 알려 주지 않으면 이름으로 짐작한다
  };
  track.onended = () => cam.onLost?.();
  try { await playVideo(video, track); } catch (e) { closeCamera(cam); throw e; }
  return cam;
}

export function closeCamera({ stream, video }) {
  stream.getTracks().forEach(t => t.stop());
  video.srcObject = null;
  video.remove();
}

export async function listCameras() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput'); } catch { return []; }
}

function shrink(source, w, h, maxSide) {
  const k = Math.min(1, maxSide / Math.max(w, h)), canvas = document.createElement('canvas'), ctx = canvas.getContext('2d');
  canvas.width = Math.round(w * k);
  canvas.height = Math.round(h * k);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export const grabFrame = (video, maxSide = 1920) => shrink(video, video.videoWidth, video.videoHeight, maxSide);

const encode = (canvas, type, quality) => new Promise(ok => canvas.toBlob(ok, type, quality));
export async function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  let blob = await encode(canvas, type, quality);
  if (!blob && canvas.width) {   // 그래픽 가속 캔버스를 JPG로 못 바꾸는 맥 사파리가 있다. 읽기용 캔버스로 옮기면 된다
    const copy = document.createElement('canvas');
    copy.width = canvas.width; copy.height = canvas.height;
    copy.getContext('2d', { willReadFrequently: true }).drawImage(canvas, 0, 0);
    blob = await encode(copy, type, quality); copy.width = 0;
  }
  if (!blob) throw Error('encode');
  return blob;
}

export async function blobToCanvas(blob, maxSide = 1920) {
  const img = new Image(), url = URL.createObjectURL(blob);
  try {
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(Error('decode')); img.src = url; });
    return shrink(img, img.naturalWidth, img.naturalHeight, maxSide);
  } catch (e) {
    // 크롬과 파이어폭스는 아이폰·갤럭시의 고효율 사진(HEIC)을 열지 못한다. 그때만 해독기를 받는다
    const { isHeic, readHeic } = await import('./heic.js');
    if (!await isHeic(blob)) throw e;
    const full = await readHeic(blob), small = shrink(full, full.width, full.height, maxSide);
    full.width = 0;
    return small;
  } finally { URL.revokeObjectURL(url); }
}
