# 최신 제출 영상 제작 코드

과정 영상은 2분 55초, 트레일러는 60초다. 제출용 MP4는 패들릿 첨부 파일로 제공한다.

## 과정 영상

저장소 루트에서 `python -m pip install -r video/requirements.txt`를 실행한 뒤 `python video/process_expanded.py --stage picture`로 화면을 생성한다. 모든 비교 장면은 저장소의 캡처를 사용한다.

음성까지 재현하려면 로컬 `video/process-audio/`에 `opening.wav`, `line-1.wav`부터 `line-4.wav`까지, `expanded-1.wav`부터 `expanded-5.wav`까지, `closing.wav`, `candidate-diction.wav`, `consultation-diction.wav`를 준비하고 `python video/process_expanded.py --stage audio`를 실행한다. 필요한 파일명과 배치 시각은 제작 코드의 `CUES`에 있다.

## 트레일러

`video/remotion/`에서 `npm ci`와 `npm run render`를 실행해 Remotion 화면을 렌더링한다. 내레이션을 추가할 때는 Rubber Band 필터를 지원하는 FFmpeg와 로컬 음성 파일을 준비한다.

```sh
python add_narration.py path/to/opening.wav path/to/lines --video trailer-60s.mp4 --output trailer-60s-narrated-v2.mp4
```

`path/to/lines`는 `line-1.wav`부터 `line-6.wav`까지 담는 폴더다. 기존 캡처 생성 코드는 `capture-baseline.mjs`에서 확인할 수 있다.
