# 탐구 설계실 60초 트레일러

프로젝트의 기존 화면을 사용하는 Remotion 영상이다. 첫 9초에 대상 교사와 수업 설계의 이점을 소개한다. 전체 1,440프레임, 24fps, 1280×720이며 한글 자막으로 진행한다.

이 폴더에서 다음 명령으로 H.264 MP4를 만든다.

```sh
npm ci
npm run render
```

결과 파일은 `trailer-60s.mp4`다. 설치된 Edge를 사용하는 Windows에서는 다음 명령으로 렌더링할 수 있다.

```powershell
npm.cmd run render -- '--browser-executable=C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
```
