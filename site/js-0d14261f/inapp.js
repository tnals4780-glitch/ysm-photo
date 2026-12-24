// 어떤 기기인지, 다른 앱 안에서 열렸는지 한 번만 정한다

const ua = navigator.userAgent;
const ios = /iPhone|iPad|iPod/.test(ua) || /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;   // 아이패드는 맥이라고 말한다

export const env = {
  os: ios ? 'ios' : /Android/.test(ua) ? 'android' : 'desktop',
  app: /KAKAOTALK/i.test(ua) ? 'kakaotalk' : /\bLine\//i.test(ua) ? 'line' : /Instagram|FBAN|FBAV|FB_IAB|NAVER|; ?wv\)/i.test(ua) ? 'other' : null,
};
// 폰과 태블릿만 true. 터치되는 노트북은 마우스가 기본이라 PC로 본다.
export const touch = env.os !== 'desktop' || matchMedia('(pointer: coarse)').matches;

export function openExternal(url) {
  const to = new URL(url);
  if (env.app === 'kakaotalk') location.href = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);   // iOS와 안드로이드 모두 기본 브라우저가 열린다
  else if (env.app === 'line') { to.searchParams.set('openExternalBrowser', '1'); location.href = to; }
  else if (env.os === 'android') location.href = `intent://${to.host}${to.pathname}${to.search}${to.hash}#Intent;scheme=${to.protocol.slice(0, -1)};end`;
  else return false;   // 아이폰의 다른 앱 안에서는 밖으로 보낼 방법이 없다
  return true;
}
