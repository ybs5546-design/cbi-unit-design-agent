"""Render the five teaching-workflow chapters and mix their Korean narration."""

import argparse
from pathlib import Path
import subprocess
import tempfile
import wave

import imageio_ffmpeg
from process_final import SCENES as EARLIER_SCENES, asset
from render import ROOT, render
from scenes import CHECK, FLOW, WRITER


VIDEO = ROOT / "video"
previous = {scene[2]: scene for scene in EARLIER_SCENES}


def reuse(seconds, title):
    return (seconds, *previous[title][1:])


SCENES = [
    (8, "title", "수업을 설계하며 다시 만든 탐구 설계실", "교사가 실제로 쓰는 순서로 돌아본 개발 기록",
     "실제 요청 발췌  “먼저 실제 작동하는 초기 버전을 확보하고 화면을 기록해 줘.”"),
    reuse(13, "첫 화면에서 출발점 고르기"),
    (8, "quote", "교육과정에서 출발하는 단원 설계", "“처음에는 교육과정 분석 이라는 탭이 있으면 좋겠어.”",
     "교육과정 분석을 첫 구역에 두고, 원문의 핵심 아이디어와 교사가 정할 단원 핵심 아이디어를 구별했다.",
     "실제 교사 요청 · 설계 흐름 개편 4dd5938"),
    (11, "demo", "분석도 교사의 기록으로", "교육과정 근거를 읽고, 분석 문안을 편집해 저장한다.",
     asset("design-flow-2026-12-05T04-42-12-525Z/03a-analysis-record.png"), "분석 기록 · 검증 화면",
     "분석부터 개념·일반화·질문·평가·차시까지 여덟 구역을 오가며 협의한다."),
    reuse(10, "버튼을 누르면 어떤 일이 생길까"),
    reuse(6, "빈 설계안 점검"),
    (11, "demo", "보낼 범위를 먼저 확인", "항목과 관련 있는 범위를 고르고 질문 초안을 확인한다.",
     asset("teacher-controls-2026-12-06/03-public-start-scope.jpg"), "공개 배포 · 항목별 범위",
     "전송 후에는 남은 요청 횟수와 진행 단계를 안내하도록 했다."),
    (8, "demo", "제안과 확정 구별", "후보를 그대로 확정하거나 보류하거나 채택하지 않을 수 있다.",
     asset("teacher-controls-2026-12-06/01-local-start-scope-candidates.jpg",(.72,.1,1,.93)), "모의 단원 · 교사 결정 영역",
     "공개 체험판에서 사용법을 물으면 도움말을 제공하고, 명시적으로 연습할 때 후보를 보여준다."),
    reuse(8, "노트북에서 잘 보이지 않던 협의 기록"),
    reuse(8, "대화를 읽을 공간 확보하기"),
    (10, "demo", "지난 협의로 돌아가기", "좌우 패널을 접어 긴 답변을 읽고, 이전 회차와 최신 답변을 오간다.",
     asset("workspace-navigation-2026-12-06/01-local-wide-input-history.jpg"), "기록 탐색 · 모의 단원",
     "긴 글은 별도 작성 창에서 고친 뒤 입력창에 적용한다."),
    (7, "pair", "같은 기능은 같은 모습으로", "제목 글꼴과 버튼 높이, 카드 간격, 상태 표시의 강조를 정리했다.",
     asset("visual-polish-2026-12-07/01-before-local.jpg"), "수정 전 · 같은 모의 단원",
     asset("visual-polish-2026-12-07/04-after-final-local.jpg"), "수정 후 · 버튼과 상태 표시 통일"),
    reuse(8, "실제 단원을 내려받으며 발견한 문제"),
    reuse(9, "차시를 수업하는 순서로"),
    (10, "demo", "단원의 연결 읽기", "연결 표에서 질문·차시·평가를 보고 필요한 차시만 펼친다.",
     asset(FLOW,(.07,.11,.92,.72)), "4학년 과학 · 실제 단원 자료 복제본",
     "새 근거가 들어오면 저장된 분석도 다시 살펴볼 수 있게 했다."),
    (9, "demo", "내보내기 전 점검", "설계 상태, 연결 정보, 자료와 수업 준비를 나누어 확인한다.",
     asset(CHECK), "공개 배포 · 구조 점검", "미확정 항목과 참조 관계를 확인하고 교사가 최종안을 내려받는다."),
    (12, "title", "설계한 단원을 다음 날에도", "로컬 저장에서 Supabase 비공개 스냅샷으로",
     "Render의 임시 저장에 의존하던 작업 공간에 원격 저장과 복원을 연결했다."),
    (12, "quote", "저장과 복원 검증", "시험 단원과 메모 저장 → 서버 재시작 → 같은 브라우저에서 복원",
     "배포 후 시험 단원과 메모 원문을 다시 열어 확인했다. 화면 연결부터 데이터 보존까지 실제 수업 준비의 흐름을 점검했다.",
     "배포 검증 기록 · 99e1f92"),
    (7, "title", "탐구 설계실 개발 기록", "함께 살펴봐 주셔서 감사합니다",
     "실제 요청은 prompts.md, 수정 이유와 검증 결과는 CHECKLIST.md, 전후 화면은 screenshots/에 기록했다."),
]

# Each clip has a listening window. Never truncate the final syllable at a cut.
CUES = [
    ("opening", 2.1, 7.3, 1.0), ("line-1", 8, 21.7, .94),
    ("expanded-1", 22.7, 40, .93), ("line-4", 40.7, 56.5, .93),
    ("expanded-2", 57.5, 71.30, .90), ("candidate-diction", 71.55, 74.75, .92),
    ("consultation-diction", 75.42, 79.88, .94), ("line-3", 80.12, 90.42, .94),
    ("expanded-3", 91.4, 107.6, .88), ("line-2", 108.2, 123.4, .94),
    ("expanded-4", 125.0, 143.4, .88), ("expanded-5", 144.1, 161.8, .91),
    ("closing", 162.5, 172.0, .96),
]

TRIMS = {"expanded-2": (0, 12.10), "line-3": (3.60, None)}


def mix(silent, output):
    rate = 48000
    track = bytearray(sum(s[0] for s in SCENES) * rate * 2)
    ff = imageio_ffmpeg.get_ffmpeg_exe()
    for name, start, end, tempo in CUES:
        path = VIDEO / "process-audio" / (name + ".wav")
        with wave.open(str(path)) as wav:
            duration = wav.getnframes() / wav.getframerate()
        trim_start, trim_end = TRIMS.get(name, (0, None))
        trim_end = duration if trim_end is None else trim_end
        duration = trim_end - trim_start
        speed = max(tempo, duration / (end - start - .18))
        pitch = 1 if name == "opening" else .924
        filters = (f"atrim=start={trim_start}:end={trim_end},asetpts=PTS-STARTPTS,"
                   f"rubberband=pitch={pitch}:tempo={speed}:formant=preserved,"
                   "loudnorm=I=-18:TP=-2:LRA=9,afade=t=in:d=0.025,"
                   "areverse,afade=t=in:d=0.075,areverse")
        pcm = subprocess.check_output([ff, "-v", "error", "-i", str(path), "-af", filters,
                                       "-ar", str(rate), "-ac", "1", "-f", "s16le", "pipe:1"])
        offset = round(start * rate) * 2
        if offset + len(pcm) > round(end * rate) * 2:
            raise ValueError(f"{name} overran its scene")
        track[offset:offset + len(pcm)] = pcm
    with tempfile.TemporaryDirectory(dir=output.parent) as scratch:
        result = Path(scratch)/"film.mp4"
        subprocess.run([ff, "-v", "error", "-i", str(silent), "-f", "s16le", "-ar", str(rate),
                        "-ac", "1", "-i", "pipe:0", "-map", "0:v", "-map", "1:a",
                        "-c:v", "copy", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart",
                        str(result)], input=track, check=True)
        result.replace(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--stage", choices=["picture", "audio", "both"], default="both")
    args = parser.parse_args()
    picture = ROOT / ".cbi-local/process-expanded-picture.mp4"
    picture.parent.mkdir(exist_ok=True)
    if args.stage in {"picture", "both"}:
        render(picture, "탐구 설계실 · 개발 과정", SCENES, None)
    if args.stage in {"audio", "both"}:
        mix(picture, VIDEO / "process-expanded-v3.mp4")
