// 폰으로 사진 보내기. 사진은 두 기기 사이로만 오간다.

const OPEN_FOR = 10 * 60 * 1000, CONNECT_WITHIN = 20000;
// PeerJS 기본값에는 중계(TURN) 서버가 들어 있다. 사진이 다른 서버를 거치지 않게 주소만 알려 주는 STUN만 쓴다.
const RTC = { config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] } };

async function openPeer(...id) {
  await import('../vendor/peerjs.min.js');   // window.Peer를 만든다
  const peer = new Peer(...id, RTC);
  await new Promise((ok, no) => { peer.on('open', ok); peer.on('error', no); });
  return peer;
}

export async function sendToPhone(blob, onState) {
  const id = 'ysmphoto-' + Array.from(crypto.getRandomValues(new Uint8Array(24)), v => v.toString(16).padStart(2, '0')).join('');
  const data = await blob.arrayBuffer(), peer = await openPeer(id);
  let closed = false;
  const say = state => { if (!closed) onState(state); };
  const close = () => { closed = true; clearTimeout(expiry); peer.destroy(); };
  const expiry = setTimeout(() => { close(); onState('expired'); }, OPEN_FOR);   // 창을 열어 둔 채 자리를 떠도 주소가 살아 있지 않게
  peer.on('error', () => say('failed'));
  peer.on('connection', conn => {
    let got = false;
    conn.on('open', () => { say('sending'); conn.send(data); });
    conn.on('data', () => { got = true; say('done'); });   // 폰이 다 받았다고 답했을 때만
    conn.on('close', () => { if (!got) say('failed'); });
  });
  say('waiting');
  return { url: location.href.split('#')[0] + '#get=' + id, close };
}

export async function receiveFromPc(id, onState) {
  let peer, clock;
  const late = new Promise((_, no) => { clock = setTimeout(no, CONNECT_WITHIN, Error('timeout')); });
  try {
    peer = await Promise.race([openPeer(), late]);
    const conn = peer.connect(id, { reliable: true });
    const data = await Promise.race([late, new Promise((ok, no) => {
      peer.on('error', no);
      conn.on('open', () => { clearTimeout(clock); onState('receiving'); });
      conn.on('data', ok);
      conn.on('close', () => no(Error('incomplete')));
    })]);
    if (!(data instanceof ArrayBuffer || ArrayBuffer.isView(data))) throw Error('bad-data');
    conn.send('ok');
    setTimeout(() => peer.destroy(), 1500);   // 받았다는 답이 나갈 시간
    // 이름과 종류는 내용을 보고 정한다. 다르게 붙이면 폰 갤러리가 열지 못한다
    const gif = (await new Blob([data]).slice(0, 3).text()) === 'GIF';
    return new File([data], `ysm-photo-${Date.now()}.${gif ? 'gif' : 'jpg'}`, { type: gif ? 'image/gif' : 'image/jpeg' });
  } catch (e) {
    peer?.destroy();
    throw e;
  } finally { clearTimeout(clock); }
}
