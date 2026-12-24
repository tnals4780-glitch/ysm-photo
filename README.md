# YSM사진관, 크리스마스 에디션

브라우저에서 바로 찍는 크리스마스 네컷사진입니다. 설치 없이 윈도우, 맥, 아이폰, 안드로이드에서 열립니다.

바로 쓰기: https://tnals4780-glitch.github.io/ysm-photo/

- 6장을 찍어 4장을 고르고 프레임, 배경, 얼굴 보정, 색감, 소품, 스티커, 글씨, 그림으로 꾸밉니다. 배경, 보정, 색감, 소품은 컷마다 다르게 고를 수 있습니다.
- 사진은 쓰는 사람의 기기 안에서만 처리합니다. 서버로 보내지 않습니다.
- "폰으로 받기"를 누르면 PC와 폰이 직접 연결되어 사진을 주고받습니다. 이때만 두 기기를 찾아 주는 공개 서버(PeerJS, 구글 STUN)에 접속하고, 사진은 그 서버를 거치지 않습니다.

## 구성

빌드 과정이 없는 정적 웹입니다. 이 폴더를 HTTPS로 올리면 그대로 동작합니다.

| 위치 | 내용 |
|---|---|
| `index.html`, `css-…/`, `js-…/` | 화면과 기능. 새 버전을 올릴 때마다 폴더 이름 뒤의 표시가 바뀝니다 |
| `assets/` | 프레임, 스티커, 소품 그림 (AI로 생성) |
| `vendor/` | 외부 라이브러리와 글꼴 |

## 외부 자료

| 이름 | 라이선스 |
|---|---|
| MediaPipe Tasks Vision, Face Landmarker 모델 | Apache-2.0 |
| MediaPipe Selfie Segmenter 모델 | Apache-2.0 |
| [libheif-js 1.23.7](https://github.com/catdad-experiments/libheif-js) | LGPL-3.0 |
| PeerJS, gifenc, QR Code Generator for JavaScript | MIT |
| Bagel Fat One, Gaegu, Gowun Batang, 나눔스퀘어라운드, Playball, Song Myung | SIL OFL 1.1 |

QR Code는 DENSO WAVE INCORPORATED의 등록상표입니다.
