// 레이아웃과 프레임 정의. 숫자는 모두 저장 크기(px) 기준이다.

export const LAYOUTS = {
  strip: {
    name: '세로 네컷', w: 1200, h: 3600,
    cuts: [0, 1, 2, 3].map(i => ({ x: 80, y: 130 + i * 796, w: 1040, h: 760 })),
    foot: { y: 3278, h: 322 },
  },
  grid: {
    name: '두 줄 네컷', w: 1600, h: 2400,
    cuts: [[70, 130], [820, 130], [70, 1110], [820, 1110]].map(([x, y]) => ({ x, y, w: 710, h: 940 })),
    foot: { y: 2050, h: 350 },
  },
  feature: {
    name: '크게 한 컷', w: 1600, h: 2400,
    cuts: [{ x: 70, y: 130, w: 1460, h: 1200 }, ...[70, 570, 1070].map(x => ({ x, y: 1370, w: 460, h: 640 }))],
    foot: { y: 2010, h: 390 },
  },
};

// art: 1200x3600 배경 그림. 없으면 color 단색.
// radius: 컷 모서리, line: 컷 테두리, ink와 font: 날짜와 문구, over: 덧붙이는 장식
// letter: 글자 장식 이름, lang: 그 장식의 원래 언어(없으면 영어). letterW(폭), letterY(위아래 이동), letterGap(날짜와의 간격), textScale(글 크기 배율), textW(문구 폭 비율), wrap(긴 문구를 두 줄로), x(가운데 자리 비율)는 네컷 폭 1200 기준 px
// at: 아래 끝에서 잰 글자 장식과 글의 자리(폭 1200 기준 px)
export const FRAMES = [
  { id: 'velvet', name: '벨벳 커튼', art: 'assets/frames/velvet.webp', color: '#8C1529', radius: 14, line: { w: 6, color: '#F3B94D' }, letter: 'velvet', ink: '#F6D58E', font: 'Gowun Batang', over: ['bow-top'] },
  { id: 'night', lang: 'ko', textW: .54, name: '눈 오는 밤', art: 'assets/frames/night.webp', color: '#1B2A4A', radius: 28, letter: 'night', ink: '#EEF3F1', font: 'NanumSquareRound', over: ['snow-cuts'] },
  { id: 'ginger', textW: .48, name: '진저 쿠키', art: 'assets/frames/ginger.webp', color: '#B9743A', radius: 40, line: { w: 14, color: '#FFFDF8' }, letter: 'ginger', ink: '#FFFDF8', font: 'NanumSquareRound' },
  { id: 'post', letterW: 350, letterY: -22, letterGap: 4, textScale: .82, x: .42, textW: .39, wrap: true, name: '산타 우체국', art: 'assets/frames/post.webp', color: '#F3EBDD', radius: 6, letter: 'post', ink: '#7D1425', font: 'Gowun Batang' },
  { id: 'knit', at: { letter: 186, line: 54 }, name: '스키장 니트', art: 'assets/frames/knit.webp', color: '#A3182F', radius: 20, line: { w: 10, color: '#EEF3F1' }, letter: 'knit', ink: '#EEF3F1', font: 'NanumSquareRound' },
  { id: 'silent', name: '고요한 밤', art: 'assets/frames/silent.webp', color: '#F4F6F4', radius: 4, letter: 'silent', ink: '#1F4B3F', font: 'Gowun Batang' },
  { id: 'pine', name: '솔잎', color: '#1F4B3F', radius: 4, letter: 'velvet', ink: '#EEF3F1', font: 'Gowun Batang' },
  { id: 'cherry', name: '체리', color: '#A3182F', radius: 4, letter: 'ginger', ink: '#EEF3F1', font: 'NanumSquareRound' },
  { id: 'black', name: '블랙', color: '#161817', radius: 4, letter: 'ginger', ink: '#EEF3F1', font: 'NanumSquareRound' },
];

// 글자 장식은 언어마다 그림이 한 장씩 있다. 원래 언어는 이름.webp, 짝은 이름-언어.webp. lang이 비면 원래 언어를 쓴다.
export function letterOf(frame, lang) {
  const own = frame.lang ?? 'en', now = lang ?? own;
  return { lang: now, src: `assets/letters/${frame.letter}${now === own ? '' : '-' + now}.webp`, text: (frame.letter === 'post' ? { ko: '산타 우체국', en: 'SANTA POST' } : { ko: '메리 크리스마스', en: 'Merry Christmas' })[now] };
}

export const STICKERS = [
  ...Array.from({ length: 12 }, (_, i) => `assets/stickers/a${String(i + 1).padStart(2, '0')}.webp`),
  ...Array.from({ length: 12 }, (_, i) => `assets/stickers/b${String(i + 1).padStart(2, '0')}.webp`),
  ...Array.from({ length: 8 }, (_, i) => `assets/stickers/c${i + 1}.webp`),
];

export const STICKER_NAMES = ['눈사람', '트리', '진저맨', '지팡이 사탕', '선물 상자', '종', '별', '양말', '루돌프', '산타', '펭귄', '북극곰',
  '호랑가시', '눈꽃', '리본', '하트', '코코아', '장갑', '오너먼트', '촛불', '과자집', '스노우볼', '리스', '통나무 케이크',
  '메리 크리스마스', '해피 뉴이어', '올해도 수고했어', '선물은 나야 나', '눈 와라', '산타 왔다 감', '우리 오래 보자', '호호호'];
