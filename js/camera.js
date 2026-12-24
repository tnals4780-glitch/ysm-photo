// 카메라 열기, 프레임 추출, 이미지 변환

export class CameraError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'CameraError';
    this.code = code;
  }
}

function mapError(e) {
  if (e instanceof CameraError) return e;
  const n = e && e.name;
  let code = 'unknown';
  if (n === 'NotAllowedError' || n === 'SecurityError' || n === 'PermissionDeniedError') code = 'denied';
  else if (n === 'NotFoundError' || n === 'DevicesNotFoundError' || n === 'OverconstrainedError') code = 'notfound';
  else if (n === 'NotReadableError' || n === 'AbortError' || n === 'TrackStartError') code = 'busy';
  return new CameraError(code, (e && e.message) || code);
}

const RELAX = new Set(['OverconstrainedError', 'ConstraintNotSatisfiedError', 'TypeError']);

async function getStream(facing, deviceId) {
  const md = navigator.mediaDevices;
  const target = deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: facing } };
  // 폰 카메라는 4:3이 16:9보다 옆으로 넓게 담겨 여럿이 들어온다. 노트북 웹캠은 16:9가 기본이다.
  const height = matchMedia('(pointer: coarse)').matches ? 1440 : 1080;
  const tries = [
    { video: { ...target, width: { ideal: 1920 }, height: { ideal: height } }, audio: false },
    { video: { ...target }, audio: false },
  ];
  if (!deviceId) tries.push({ video: true, audio: false });   // 고른 카메라가 없어졌을 때 말없이 다른 카메라를 켜지 않는다
  let last;
  for (const c of tries) {
    try {
      return await md.getUserMedia(c);
    } catch (e) {
      last = e;
      if (!RELAX.has(e && e.name)) throw mapError(e);
    }
  }
  throw mapError(last);
}

// 윈도우 "휴대폰 연결", 맥의 아이폰 카메라, 방송 프로그램이 만드는 카메라. 노트북에 달린 카메라가 있으면 그쪽을 먼저 쓴다.
const BORROWED = /virtual|가상|phone|아이폰|galaxy|갤럭시|ipad|droidcam|iriun|epoccam|ivcam|\bcamo\b|\bobs\b|manycam|snap camera|desk view|데스크/i;

// 빌려 온 카메라가 잡힐 상황이면 이 기기에 달린 카메라를 돌려준다. label이 없으면 목록 맨 앞(브라우저 기본값)으로 본다.
async function ownInstead(label) {
  const list = await listCameras();
  if (BORROWED.test(label ?? list[0]?.label ?? '')) return list.find(c => c.label && !BORROWED.test(c.label))?.deviceId;
}

function guessFacing(track) {
  let s = {};
  try { s = track.getSettings ? track.getSettings() : {}; } catch {}
  if (s.facingMode === 'user' || s.facingMode === 'environment') return s.facingMode;
  const label = (track.label || '').toLowerCase();
  if (/back|rear|environment|후면/.test(label)) return 'environment';
  return 'user';
}

// 화면에 붙이지 않은 video도 재생되도록 속성을 직접 박고, play 거부는 다시 시도한다.
async function playVideo(video, track) {
  const giveUp = Date.now() + 10000;   // 권한은 이미 받은 뒤라, 10초 동안 화면이 안 오면 다른 앱이 쓰는 중으로 본다
  for (;;) {
    if (track.readyState === 'ended' || Date.now() > giveUp) throw new CameraError('busy');
    try {
      await video.play();
      if (video.videoWidth > 0 && video.readyState >= 2) return;
    } catch {}
    await new Promise(r => setTimeout(r, 80));
  }
}

export async function openCamera({ facing = 'user', deviceId } = {}) {
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new CameraError(window.isSecureContext ? 'unsupported' : 'insecure');
  }
  const auto = !deviceId && !matchMedia('(pointer: coarse)').matches;   // PC에서 직접 고르지 않았을 때
  if (auto) deviceId = await ownInstead();   // 전에 허용했으면 이름이 보여, 폰을 깨우지 않고 바로 고른다
  let stream = await getStream(facing, deviceId);
  if (auto) {   // 처음 허용한 때는 켜 봐야 이름을 안다
    const own = await ownInstead(stream.getVideoTracks()[0]?.label ?? '');
    if (own) { stream.getTracks().forEach(t => t.stop()); stream = await getStream(facing, own); }
  }
  const track = stream.getVideoTracks()[0];
  if (!track) throw new CameraError('busy');
  const video = document.createElement('video');
  video.muted = true;
  video.defaultMuted = true;
  video.autoplay = true;
  video.playsInline = true;
  for (const [k, v] of [['muted', ''], ['playsinline', ''], ['webkit-playsinline', ''], ['autoplay', '']]) video.setAttribute(k, v);
  video.srcObject = stream;
  // 아이폰은 문서에 없거나 숨긴 video의 화면을 갱신하지 않을 수 있어, 보이지 않게 붙여 둔다
  video.setAttribute('aria-hidden', 'true');
  video.style.cssText = 'position:fixed;left:0;bottom:0;width:2px;height:2px;opacity:.01;pointer-events:none;z-index:-1';
  document.body.appendChild(video);

  let settings = {};
  try { settings = track.getSettings ? track.getSettings() : {}; } catch {}
  const cam = {
    video,
    stream,
    facing: guessFacing(track),
    deviceId: (settings && settings.deviceId) || deviceId || '',
    onLost: null,
  };
  track.addEventListener('ended', () => { if (cam.onLost) cam.onLost(); });

  try {
    await playVideo(video, track);
  } catch (e) {
    closeCamera(cam);
    throw e;
  }
  return cam;
}

export function closeCamera(cam) {
  if (!cam) return;
  try { cam.stream && cam.stream.getTracks().forEach(t => t.stop()); } catch {}
  try {
    if (cam.video) {
      cam.video.pause();
      cam.video.srcObject = null;
      cam.video.remove();
    }
  } catch {}
}

export async function listCameras() {
  try {
    if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return [];
    const devices = await navigator.mediaDevices.enumerateDevices();
    return devices.filter(d => d.kind === 'videoinput').map(d => ({ deviceId: d.deviceId, label: d.label || '' }));
  } catch {
    return [];
  }
}

export function grabFrame(video, maxSide = 1920) {
  const w = video.videoWidth || 1;
  const h = video.videoHeight || 1;
  const scale = Math.min(1, maxSide / Math.max(w, h));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w * scale));
  canvas.height = Math.max(1, Math.round(h * scale));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return canvas;
}

export function canvasToBlob(canvas, type = 'image/jpeg', quality = 0.92) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob(b => (b ? resolve(b) : reject(new Error('encode'))), type, quality);
    } catch (e) {
      reject(e);
    }
  });
}

export function blobToCanvas(blob, maxSide = 1920) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = URL.createObjectURL(blob);
    } catch {
      reject(new Error('decode'));
      return;
    }
    const img = new Image();
    let done = false;
    const finish = (err) => {
      if (done) return;
      done = true;
      try { URL.revokeObjectURL(url); } catch {}
      if (err) { reject(err); return; }
      const nw = img.naturalWidth || img.width;
      const nh = img.naturalHeight || img.height;
      if (!nw || !nh) { reject(new Error('decode')); return; }
      const scale = Math.min(1, maxSide / Math.max(nw, nh));
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(nw * scale));
      canvas.height = Math.max(1, Math.round(nh * scale));
      const ctx = canvas.getContext('2d');
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas);
    };
    img.onload = () => finish(null);
    img.onerror = () => finish(new Error('decode'));
    img.src = url;
  });
}
