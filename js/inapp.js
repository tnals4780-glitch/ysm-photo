// 인앱 브라우저 판별과 외부 브라우저로 열기

export function detect() {
  let ua = '';
  try { ua = navigator.userAgent || ''; } catch {}
  let os = 'desktop';
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && (navigator.maxTouchPoints || 0) > 1)) os = 'ios';
  else if (/Android/i.test(ua)) os = 'android';

  let app = null;
  if (/KAKAOTALK/i.test(ua)) app = 'kakaotalk';
  else if (/Instagram/i.test(ua)) app = 'instagram';
  else if (/FBAN|FBAV|FB_IAB/i.test(ua)) app = 'facebook';
  else if (/Line\//i.test(ua)) app = 'line';
  else if (/NAVER/i.test(ua)) app = 'naver';
  else if (os === 'android' && /;\s*wv\)/i.test(ua)) app = 'other';

  return { app, os };
}

export function openExternal(url) {
  const { app, os } = detect();
  let target;
  if (app === 'kakaotalk') {
    // 카카오톡은 iOS·안드로이드 모두 이 스킴으로 기본 브라우저를 연다.
    target = 'kakaotalk://web/openExternal?url=' + encodeURIComponent(url);
  } else if (app === 'line') {
    const u = new URL(url, location.href);
    u.searchParams.set('openExternalBrowser', '1');
    target = u.href;
  } else if (os === 'android') {
    const u = new URL(url, location.href);
    const scheme = u.protocol.replace(':', '');
    const rest = u.href.slice(scheme.length + 3);
    target = 'intent://' + rest + '#Intent;scheme=' + scheme + ';end';
  } else {
    // iOS의 다른 인앱 브라우저는 밖으로 보낼 방법이 없다.
    return false;
  }
  location.href = target;
  return true;
}
