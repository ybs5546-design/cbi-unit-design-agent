"""Build the narrated submission film from repository evidence and four voice clips."""

import argparse
from pathlib import Path
import subprocess
import tempfile

import imageio_ffmpeg
from render import ROOT, render
from scenes import START, WRITER, FLOW


def asset(path, crop=None):
    return (path, crop)


SCENES = [
    (9, "title", "교사가 직접 써 보고 고친 탐구 설계실", "개념기반 탐구수업 설계 에이전트의 개발 과정",
     "첫 작업 요청 중에서  “먼저 실제 작동하는 초기 버전을 확보하고 화면을 기록해 줘.”"),
    (11, "quote", "첫 협의를 어디서 시작할까", "“좋아. 첫 세가지부터 개선을 부탁할게!”",
     "시작 안내, 후보 결정, AI 요청 안내를 개선해 달라는 교사의 답변이다. 먼저 첫 화면에서 선택할 수 있는 행동을 드러냈다.",
     "12월 6일 · 실제 요청 발췌 · 시작 안내 구현 8aee0ee"),
    (12, "pair", "첫 화면에서 출발점 고르기", "교사가 가진 자료에 따라 다른 경로로 시작할 수 있게 했다.",
     asset("teacher-controls-2026-12-06/00-before-user-provided.png",(.19,.23,.74,.63)), "수정 전 · 교육과정 분석 요청 준비",
     asset(START,(.04,.29,.96,.57)), "수정 후 · 근거 찾기 / 자료 등록 / 분석 협의"),
    (10, "demo", "시작 경로를 고른 뒤", "협의할 항목과 범위를 선택하고 요청문을 확인한다.",
     asset(START), "공개 배포 화면", "교사가 화면을 처음 열었을 때 다음 행동을 스스로 고를 수 있도록 했다."),
    (11, "quote", "실제 단원을 내려받으며 발견한 문제", "“기존 저장 상태와 설계 ID를 변경하지 말고 표시 및 내보내기 순서만 개선해 줘.”",
     "4학년 과학 단원의 최종안에는 2차시 다음에 10차시가 나왔다. 수업 준비에 필요한 읽기 순서로 다시 정리했다.",
     "12월 6일 · 실제 요청 발췌 · 출력 순서 구현 fde06b6"),
    (12, "pair", "차시를 수업하는 순서로", "같은 단원 자료를 사용해 화면과 다운로드 문서의 순서를 대조했다.",
     asset("teacher-use-2026-12-06/02-before-clone-lessons.jpg",(.75,.46,1,1)), "수정 전 출력 순서 · L1 → L2 → L10",
     asset("teacher-use-2026-12-06/03-after-clone-lessons.jpg",(.75,.46,1,1)), "수정 후 출력 순서 · L1 → L2 → L3"),
    (10, "demo", "단원 전체를 펼쳐 보기", "정렬한 차시와 탐구 질문, 평가의 연결을 한 화면에 모았다.",
     asset(FLOW,(.07,.11,.92,.72)), "기후변화 단원 · 시험용 복제본", "교사는 전체 흐름을 살펴본 뒤 필요한 차시의 상세 내용을 열 수 있다."),
    (11, "quote", "노트북에서 잘 보이지 않던 협의 기록", "“하고 보니까 이 부분이 너무 좁아서 있는지 잘 모를 수 있을 것 같아.”",
     "교사가 보내 준 화면을 보고 제목과 입력부의 높이를 줄이는 방안을 제안했다. 교사는 “그렇게 보완해줄래?”라고 요청했다.",
     "12월 6일 · 실제 피드백 및 요청 · 협의 화면 구현 f418a38"),
    (12, "pair", "대화를 읽을 공간 확보하기", "높이가 낮은 화면에서도 교사가 협의 내용을 확인할 수 있도록 했다.",
     asset("conversation-height-2026-12-06/00-before-user-provided.png"), "수정 전 · 교사가 제보한 화면",
     asset(START,(0,.12,1,.81)), "수정 후 · 제목 아래 협의 영역 확대"),
    (10, "demo", "긴 요청 작성하기", "여러 문단을 작성한 뒤 입력창에 적용하고 전송한다.",
     asset(WRITER,(.01,.12,.99,.9)), "공개 배포 · 요청 작성 창", "긴 글을 쓸 공간과 지난 대화를 읽을 공간을 모두 확보했다."),
    (11, "quote", "처음 쓰는 교사가 알아볼 표현으로", "“좋아. 지금 화면을 캡처해놔주고 1~4번을 수정 부탁할게.”",
     "수정 전 화면을 남기고 핵심 아이디어 명칭, 요청 버튼 설명, 설계 상태, 빈 설계안의 점검 안내를 차례로 고쳤다.",
     "12월 8일 · 실제 요청 발췌 · 화면 안내 구현 d61df69"),
    (12, "pair", "버튼을 누르면 어떤 일이 생길까", "요청을 준비하는 단계에서 질문 초안과 자료 범위를 확인한다는 점을 화면에 적었다.",
     asset("clarity-2026-12-08/01-before-public.jpg",(.18,.41,.75,.96)), "수정 전 · ‘요청문 준비’",
     asset("clarity-2026-12-08/04-after-public.jpg",(.18,.41,.75,.96)), "수정 후 · ‘질문 초안 넣기’"),
    (10, "demo", "빈 설계안 점검", "확정안이 없는 단원은 ‘점검 전’ 상태로 안내한다.",
     asset("clarity-2026-12-08/05-after-public-check.jpg"), "공개 배포 · 빈 설계안 점검", "설계를 시작한 교사가 현재 상태를 이해하고 다음 행동을 고를 수 있게 했다."),
    (9, "title", "수업을 만들어 보며 앱을 다듬었다", "시작 안내에서 최종안 점검까지",
     "수정 전후 화면은 screenshots/에, 실제 요청은 prompts.md에, 변경 이유와 검증 기록은 CHECKLIST.md에 담았다."),
]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("voice_dir", nargs="?", type=Path, default=ROOT/"video/process-audio")
    args = parser.parse_args()
    output = ROOT / "video/process-final.mp4"
    with tempfile.TemporaryDirectory(dir=output.parent) as folder:
        tmp = Path(folder)
        silent = tmp / "process.mp4"
        render(silent, "탐구 설계실 · 개발 과정", SCENES, None)
        track = bytearray(150 * 48000 * 2)
        cues = [("opening.wav", 1)] + [(f"line-{i+1}.wav", 14 + 33*i) for i in range(4)]
        for i, (name, start) in enumerate(cues):
            pitch = "rubberband=pitch=0.924:formant=preserved," if i else ""
            pcm = subprocess.check_output([
                imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(args.voice_dir/name),
                "-af", pitch + "loudnorm=I=-18:TP=-2:LRA=9", "-ar", "48000",
                "-ac", "1", "-f", "s16le", "pipe:1"])
            offset = start * 48000 * 2
            track[offset:offset + len(pcm)] = pcm
        subprocess.run([imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(silent),
                        "-f", "s16le", "-ar", "48000", "-ac", "1", "-i", "pipe:0",
                        "-map", "0:v", "-map", "1:a", "-c:v", "copy", "-c:a", "aac",
                        "-b:a", "160k", "-movflags", "+faststart", str(tmp/"final.mp4")],
                       input=track, check=True)
        (tmp/"final.mp4").replace(output)


if __name__ == "__main__":
    main()
