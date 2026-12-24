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
  else if (n === 'NotFoundError' || n === 'DevicesNotFoundError') code = 'notfound';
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
    { video: true, audio: false },
  ];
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
    throw new CameraError(navigator.isSecureContext === false ? 'insecure' : 'unsupported');
  }
  const stream = await getStream(facing, deviceId);
  const track = stream.getVideoTracks()[0];
  if (!track) {
    stream.getTracks().forEach(t => t.stop());
    throw new CameraError('busy');
  }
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
