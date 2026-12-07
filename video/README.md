# 제출 영상 제작 자료

## 제출용 MP4 다시 만들기

Codex가 작성한 `render.py`는 저장소의 `screenshots/`와 `scenes.py`를 읽어 자막과 화면을 합성한다. 두 영상은 한글 자막으로 진행하며 음성은 없다.

| 파일 | 길이 | 구성 |
|---|---:|---|
| `process.mp4` | 2분 30초 | 시작 안내, 차시 순서, 협의 영역의 전후 3회 비교. 실제 요청 발췌, 변경 이유, 구현 커밋, 공개 배포 확인 화면 포함 |
| `trailer.mp4` | 50초 | 대상 교사, 교육과정 근거 찾기, 설계 연결 보기, 구조 점검과 내보내기, 공개 모의 체험 주소 |

Windows 맑은 고딕을 기본 사용한다. 다른 환경에서는 한글을 지원하는 글꼴의 일반·굵은 파일을 각각 `CBI_VIDEO_FONT`와 `CBI_VIDEO_FONT_BOLD`로 지정한다. 프로젝트 루트에서 실행한다.

```powershell
python -m pip install -r video/requirements.txt
python video/render.py --previews
```

기본 출력은 `.cbi-local/submission-video/`다. `--output`으로 다른 경로를 지정할 수 있고, `--previews`를 생략하면 MP4만 출력한다. 과정 영상의 실제 요청 출처는 루트의 `prompts.md`다. 영상에 쓰인 역사 화면, 동일 자료 복제본, 공개 배포 캡처는 장면에 표시했다. 공개 체험 주소는 고정 모의 응답을 쓰는 GitHub Pages이며 실제 에이전트 화면은 Render 캡처다.

## 초기 캡처 기록

초기 화면을 캡처한 코드는 capture-baseline.mjs다. 프로젝트 루트에서 Node와 Windows Edge가 설치된 환경으로 다음을 실행하면 새로운 시각의 screenshots/baseline-* 폴더에 저장한다. 화면에 사용되는 교사와 단원 데이터는 시연용이며, 로컬 임시 DB와 모의 협의를 사용한다.

~~~powershell
& 'C:\Program Files\nodejs\node.exe' video/capture-baseline.mjs
~~~
