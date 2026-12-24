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
    name: '큰 컷+작은 셋', w: 1600, h: 2400,
    cuts: [{ x: 70, y: 130, w: 1460, h: 1200 }, ...[70, 570, 1070].map(x => ({ x, y: 1370, w: 460, h: 640 }))],
    foot: { y: 2010, h: 390 },
  },
};

// art: 1200x3600 배경 그림. 없으면 color 단색.
// radius: 컷 모서리, line: 컷 테두리, ink와 font: 날짜와 문구, over: 덧붙이는 장식
// letter: 프레임 글자의 조판(TYPE의 이름), lang: 처음에 보이는 언어(없으면 영어). mark: 글자를 두르는 것(stamp 테두리 도장, label 천 이름표)
// letterSize(손님이 고른 글꼴로 쓸 때의 크기), letterY(위아래 이동), letterGap(날짜와의 간격), textScale(글 크기 배율), textW(글자와 문구의 폭 비율), wrap(긴 문구를 두 줄로), x(가운데 자리 비율)는 네컷 폭 1200 기준 px
// at: 아래 끝에서 잰 글자 장식과 글의 자리(폭 1200 기준 px)
export const FRAMES = [
  { id: 'velvet', name: '벨벳 커튼', art: 'assets/frames/velvet.webp', color: '#8C1529', radius: 14, line: { w: 6, color: '#F3B94D' }, letter: 'script', ink: '#F6D58E', font: 'Gowun Batang', over: ['bow-top'] },
  { id: 'night', lang: 'ko', textW: .54, name: '눈 오는 밤', art: 'assets/frames/night.webp', color: '#1B2A4A', radius: 28, letter: 'round', ink: '#EEF3F1', font: 'NanumSquareRound', over: ['snow-cuts'] },
  { id: 'ginger', textW: .48, name: '진저 쿠키', art: 'assets/frames/ginger.webp', color: '#B9743A', radius: 40, line: { w: 14, color: '#FFFDF8' }, letter: 'puffy', ink: '#FFFDF8', font: 'NanumSquareRound' },
  { id: 'post', mark: 'stamp', letterSize: 50, letterY: -22, letterGap: 10, textScale: .82, x: .42, textW: .39, wrap: true, name: '산타 우체국', art: 'assets/frames/post.webp', color: '#F3EBDD', radius: 6, letter: 'stamp', ink: '#7D1425', font: 'Gowun Batang' },
  { id: 'knit', mark: 'label', letterSize: 60, textW: .37, at: { letter: 186, line: 54 }, name: '스키장 니트', art: 'assets/frames/knit.webp', color: '#A3182F', radius: 20, line: { w: 10, color: '#EEF3F1' }, letter: 'label', ink: '#EEF3F1', font: 'NanumSquareRound' },
  { id: 'silent', name: '고요한 밤', art: 'assets/frames/silent.webp', color: '#F4F6F4', radius: 4, letter: 'quiet', ink: '#1F4B3F', font: 'Gowun Batang' },
  { id: 'pine', name: '솔잎', color: '#1F4B3F', radius: 4, letter: 'classic', ink: '#EEF3F1', font: 'Gowun Batang' },
  { id: 'cherry', name: '체리', color: '#A3182F', radius: 4, letter: 'script', ink: '#EEF3F1', font: 'NanumSquareRound' },
  { id: 'black', name: '블랙', color: '#161817', radius: 4, letter: 'wide', ink: '#EEF3F1', font: 'NanumSquareRound' },
];

// 프레임 글자의 조판: 글꼴, 크기(폭 1200 기준 px), 자간(크기에 대한 비율), 대문자로만 쓸지
const TYPE = {
  script: { en: ['Playball', 104], ko: ['Song Myung', 94, .03] },
  classic: { en: ['Song Myung', 84, .01], ko: ['Song Myung', 94, .03] },
  quiet: { en: ['Gowun Batang', 62, .05], ko: ['Gowun Batang', 66, .12] },
  round: { en: ['NanumSquareRound', 74, .01], ko: ['NanumSquareRound', 80, .05] },
  wide: { en: ['NanumSquareRound', 52, .16, true], ko: ['NanumSquareRound', 66, .2] },
  puffy: { en: ['Bagel Fat One', 80], ko: ['Bagel Fat One', 88, .02] },
  stamp: { en: ['Song Myung', 52, .06], ko: ['Song Myung', 56, .08] },
  label: { en: ['Gowun Batang', 44, .06, true], ko: ['Gowun Batang', 58, .06] },
};
// 프레임에 쓸 글자. lang이 비면 프레임의 처음 언어, font가 있으면 조판 대신 손님이 고른 글꼴로 쓴다.
export function letterOf(frame, lang, font) {
  const now = lang ?? frame.lang ?? 'en', [own, size, track = 0, caps] = TYPE[frame.letter][now];
  const text = (frame.mark === 'stamp' ? { ko: '산타 우체국', en: 'SANTA POST' } : { ko: '메리 크리스마스', en: 'Merry Christmas' })[now];
  return { lang: now, text, ...(font ? { font, size: frame.letterSize ?? 84, track: 0, print: text } : { font: own, size, track, print: caps ? text.toUpperCase() : text }) };
}

export const STICKERS = [
  ...Array.from({ length: 12 }, (_, i) => `assets/stickers/a${String(i + 1).padStart(2, '0')}.webp`),
  ...Array.from({ length: 12 }, (_, i) => `assets/stickers/b${String(i + 1).padStart(2, '0')}.webp`),
  ...Array.from({ length: 8 }, (_, i) => `assets/stickers/c${i + 1}.webp`),
];

export const STICKER_NAMES = ['눈사람', '트리', '진저맨', '지팡이 사탕', '선물 상자', '종', '별', '양말', '루돌프', '산타', '펭귄', '북극곰',
  '호랑가시', '눈꽃', '리본', '하트', '코코아', '장갑', '오너먼트', '촛불', '과자집', '스노우볼', '리스', '통나무 케이크',
  '메리 크리스마스', '해피 뉴이어', '올해도 수고했어', '선물은 나야 나', '눈 와라', '산타 왔다 감', '우리 오래 보자', '호호호'];
