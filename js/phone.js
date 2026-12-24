// 폰으로 사진 보내기 (PeerJS, 버튼을 누를 때만 동적 import)

const CHUNK = 64 * 1024;
const MAX = 25 * 1024 * 1024;
const TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif' };
const TTL = 20000;
const OPEN_FOR = 10 * 60 * 1000;
// PeerJS 기본값에는 중계(TURN) 서버가 들어 있다. 사진이 다른 서버를 거치지 않게 주소만 알려 주는 STUN만 쓴다.
const RTC = { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } };

let libP = null;

function loadPeer() {
  const P = window.Peer;
  if (P) return Promise.resolve(P);
  if (!libP) {
    libP = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = new URL('../vendor/peerjs.min.js', import.meta.url).href;
      s.onload = () => (window.Peer ? ok(window.Peer) : no(new Error('peer')));
      s.onerror = () => { libP = null; no(new Error('peer')); };
      document.head.appendChild(s);
    });
  }
  return libP;
}

function newId() {
  const b = new Uint8Array(24);
  crypto.getRandomValues(b);
  let s = 'ysmphoto-';
  for (const v of b) s += v.toString(16).padStart(2, '0');
  return s;
}

function toBytes(d) {
  if (d instanceof Uint8Array) return d;
  if (d instanceof ArrayBuffer) return new Uint8Array(d);
  if (ArrayBuffer.isView(d)) return new Uint8Array(d.buffer, d.byteOffset, d.byteLength);
  return null;
}

function wait(ms) {
  return new Promise(r => setTimeout(r, ms));
}

async function drain(conn, limit) {
  const dc = conn.dataChannel;
  if (!dc) return;
  let guard = 0;
  while (dc.readyState === 'open' && dc.bufferedAmount > limit && guard++ < 6000) await wait(5);
}

export async function sendToPhone(blob, filename, onState = () => {}) {
  const Peer = await loadPeer();
  const id = newId();
  const peer = new Peer(id, RTC);
  let closed = false;
  let opened = false;
  const conns = new Set();
  let bytesP = null;
  const bytes = () => (bytesP || (bytesP = blob.arrayBuffer().then(a => new Uint8Array(a))));

  const deliver = async (conn) => {
    const data = await bytes();
    onState('sending');
    conn.send({ name: filename || 'ysm-photo.jpg', type: blob.type, size: data.length });
    for (let off = 0; off < data.length; off += CHUNK) {
      if (closed || !conn.open) throw new Error('closed');
      await drain(conn, 1024 * 1024);
      conn.send(data.slice(off, Math.min(off + CHUNK, data.length)));
    }
    await drain(conn, 0);
    if (!closed) onState('done');
  };

  peer.on('connection', (conn) => {
    if (closed) { try { conn.close(); } catch {} return; }
    conns.add(conn);
    let started = false;
    conn.on('open', () => {
      if (started) return;
      started = true;
      deliver(conn).catch(() => { if (!closed) onState('failed'); });
    });
    const drop = () => conns.delete(conn);
    conn.on('close', drop);
    conn.on('error', drop);
  });
  peer.on('error', () => {
    if (opened && !closed) onState('failed');
  });

  await new Promise((resolve, reject) => {
    let settled = false;
    peer.on('open', () => {
      if (settled) return;
      settled = true;
      opened = true;
      resolve();
    });
    peer.on('error', (e) => {
      if (settled) return;
      settled = true;
      try { peer.destroy(); } catch {}
      reject(new Error('peer:' + ((e && e.type) || 'error')));
    });
  });

  onState('waiting');
  const base = location.href.split('#')[0];
  const close = () => {
    if (closed) return;
    closed = true;
    clearTimeout(expiry);
    for (const c of conns) { try { c.close(); } catch {} }
    conns.clear();
    try { peer.destroy(); } catch {}
  };
  const expiry = setTimeout(() => { close(); onState('expired'); }, OPEN_FOR);   // 창을 열어 둔 채 자리를 떠도 주소가 살아 있지 않게
  return { url: base + '#get=' + id, close };
}

export async function receiveFromPc(id, onState = () => {}) {
  if (typeof id !== 'string' || !id) throw new Error('timeout');
  const Peer = await loadPeer();
  let peer = null;
  let conn = null;
  let timer = null;
  let settled = false;
  let started = false;
  let meta = null;
  let got = 0;
  const chunks = [];

  const cleanup = () => {
    try { if (conn) conn.close(); } catch {}
    try { if (peer) peer.destroy(); } catch {}
  };
  const finish = (err, val) => {
    if (settled) return;
    settled = true;
    if (timer) clearTimeout(timer);
    if (err) {
      onState('failed');
      cleanup();
      rejectP(err);
    } else {
      onState('done');
      cleanup();
      resolveP(val);
    }
  };

  let resolveP, rejectP;
  const promise = new Promise((resolve, reject) => { resolveP = resolve; rejectP = reject; });

  timer = setTimeout(() => finish(new Error('timeout')), TTL);
  onState('connecting');
  try {
    peer = new Peer(RTC);
  } catch {
    finish(new Error('peer'));
    return promise;
  }

  peer.on('error', (e) => {
    const t = e && e.type;
    if (!started && t === 'peer-unavailable') finish(new Error('timeout'));
    else if (!settled) finish(new Error('peer:' + (t || 'error')));
  });

  peer.on('open', () => {
    if (settled) return;
    try {
      conn = peer.connect(id, { reliable: true });
    } catch {
      finish(new Error('timeout'));
      return;
    }
    conn.on('open', () => {
      if (settled) return;
      started = true;
      if (timer) { clearTimeout(timer); timer = null; }
      onState('receiving');
    });
    conn.on('data', (d) => {
      if (settled) return;
      if (!meta) {
        // 첫 데이터는 반드시 이미지 메타데이터 객체여야 한다. 이름은 받는 쪽에서 새로 정한다.
        if (!d || typeof d !== 'object' || d instanceof ArrayBuffer || ArrayBuffer.isView(d)) {
          finish(new Error('bad-meta'));
          return;
        }
        const type = d.type;
        const size = d.size;
        if (typeof type !== 'string' || !Object.prototype.hasOwnProperty.call(TYPES, type)) {
          finish(new Error('bad-type'));
          return;
        }
        if (!Number.isSafeInteger(size) || size <= 0) {
          finish(new Error('bad-meta'));
          return;
        }
        if (size > MAX) {
          finish(new Error('too-large'));
          return;
        }
        meta = { type, size };
        return;
      }
      const u = toBytes(d);
      if (!u) {
        finish(new Error('bad-data'));
        return;
      }
      got += u.byteLength;
      if (got > meta.size) {
        finish(new Error('overflow'));
        return;
      }
      chunks.push(u.slice());
      if (got === meta.size) {
        const all = new Uint8Array(meta.size);
        let off = 0;
        for (const c of chunks) { all.set(c, off); off += c.byteLength; }
        finish(null, {
          blob: new Blob([all], { type: meta.type }),
          filename: 'ysm-photo-' + Date.now() + '.' + TYPES[meta.type],
        });
      }
    });
    conn.on('close', () => { if (!settled) finish(new Error('incomplete')); });
    conn.on('error', () => { if (!settled) finish(new Error('incomplete')); });
  });

  return promise;
}
