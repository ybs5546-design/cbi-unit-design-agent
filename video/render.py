"""Render Korean-captioned H.264 films from versioned product screenshots."""

import argparse
from functools import lru_cache
import os
from pathlib import Path
import subprocess
from tempfile import TemporaryDirectory

import imageio_ffmpeg
from PIL import Image, ImageDraw, ImageFont, ImageOps
from scenes import PROCESS, TRAILER


ROOT = Path(__file__).resolve().parents[1]
SIZE = (1600, 900)
FPS = 24
INK = "#17352e"
PAPER = "#f2f3e9"
GREEN = "#bcdaac"
FONT_DIR = Path(os.environ.get("WINDIR", "C:/Windows")) / "Fonts"


@lru_cache
def font(size, bold=False):
    variable = "CBI_VIDEO_FONT_BOLD" if bold else "CBI_VIDEO_FONT"
    filename = "malgunbd.ttf" if bold else "malgun.ttf"
    return ImageFont.truetype(os.environ.get(variable, str(FONT_DIR / filename)), size)


def paragraph(draw, xy, text, size, color, width, *, bold=False):
    face = font(size, bold)
    lines = []
    for block in text.splitlines():
        current = ""
        for word in block.split():
            candidate = f"{current} {word}".strip()
            if current and face.getlength(candidate) > width:
                lines.append(current)
                current = word
            else:
                current = candidate
        lines.append(current)
    assert all(face.getlength(line) <= width for line in lines), text
    draw.multiline_text(xy, "\n".join(lines), fill=color, font=face, spacing=13)


def capture(canvas, draw, asset, box):
    path, crop = asset
    with Image.open(ROOT / "screenshots" / path) as original:
        source = original.convert("RGB")
    if crop:
        source = source.crop(tuple(round(value * ratio) for value, ratio in
                                   zip(source.size * 2, crop)))
    left, top, right, bottom = box
    draw.rounded_rectangle(box, 18, fill="#e4e9de")
    fit = ImageOps.contain(source, (right - left - 16, bottom - top - 16),
                           Image.Resampling.LANCZOS)
    canvas.paste(fit, (left + (right - left - fit.width) // 2,
                       top + (bottom - top - fit.height) // 2))


def draw_scene(scene, film, number, count):
    _, kind, heading, *content = scene
    dark = kind in {"title", "quote"}
    canvas = Image.new("RGB", SIZE, INK if dark else PAPER)
    draw = ImageDraw.Draw(canvas)
    foreground = PAPER if dark else INK
    accent = GREEN if dark else "#3b654d"
    draw.text((74, 48), film, font=font(30, True), fill=accent)
    draw.line((76, 101, 1524, 101), fill=accent, width=2)
    draw.text((76, 828), "탐구 설계실   /   Concept-Based Inquiry", font=font(25), fill=accent)
    draw.text((1524, 830), f"{number:02} / {count:02}", anchor="rt", font=font(24), fill=accent)

    if kind == "title":
        subtitle, caption = content
        draw.rectangle((76, 230, 154, 238), fill=GREEN)
        paragraph(draw, (76, 277), heading, 81, PAPER, 1440, bold=True)
        paragraph(draw, (80, 418), subtitle, 48, GREEN, 1440, bold=True)
        paragraph(draw, (80, 580), caption, 34, PAPER, 1400)
    elif kind == "quote":
        quote, reason, proof = content
        paragraph(draw, (76, 148), heading, 40, GREEN, 1440, bold=True)
        paragraph(draw, (76, 249), quote, 52, PAPER, 1420, bold=True)
        draw.line((76, 489, 1524, 489), fill=accent, width=1)
        paragraph(draw, (76, 534), reason, 38, PAPER, 1330)
        paragraph(draw, (76, 730), proof, 28, GREEN, 1440)
    elif kind == "pair":
        subtitle, before, before_label, after, after_label = content
        paragraph(draw, (76, 127), heading, 55, foreground, 1440, bold=True)
        paragraph(draw, (76, 214), subtitle, 32, accent, 1440)
        for left, asset, label in [(76, before, before_label), (814, after, after_label)]:
            paragraph(draw, (left, 281), label, 28, foreground, 708, bold=True)
            capture(canvas, draw, asset, (left, 333, left + 710, 799))
    else:
        subtitle, asset, label, caption = content
        paragraph(draw, (76, 184), heading, 57, foreground, 555, bold=True)
        paragraph(draw, (76, 328), subtitle, 40, foreground, 542)
        paragraph(draw, (76, 584), caption, 30, accent, 545)
        capture(canvas, draw, asset, (664, 146, 1524, 746))
        paragraph(draw, (664, 757), label, 27, accent, 860, bold=True)
    return canvas


def render(output, film, scenes, previews):
    ffmpeg = imageio_ffmpeg.get_ffmpeg_exe()
    with TemporaryDirectory(dir=output.parent) as tmp:
        temp = Path(tmp)
        segments = []
        for index, scene in enumerate(scenes, 1):
            duration = scene[0]
            frame = temp / f"{index:02}.png"
            draw_scene(scene, film, index, len(scenes)).save(frame)
            if previews:
                previews.mkdir(parents=True, exist_ok=True)
                frame.replace(previews / f"{output.stem}-{frame.name}")
                frame = previews / f"{output.stem}-{frame.name}"
            name = f"{index:02}.mp4"
            subprocess.run(
                [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-loop", "1",
                 "-framerate", str(FPS), "-i", str(frame), "-t", str(duration),
                 "-vf", f"fade=in:d=0.25,fade=out:st={duration - 0.25}:d=0.25",
                 "-c:v", "libx264", "-preset", "veryfast", "-crf", "20",
                 "-threads", "4", "-pix_fmt", "yuv420p", str(temp / name)], check=True)
            segments.append(f"file '{name}'\n")
        playlist = temp / "concat.txt"
        playlist.write_text("".join(segments), encoding="ascii")
        subprocess.run(
            [ffmpeg, "-hide_banner", "-loglevel", "error", "-y", "-f", "concat",
             "-i", str(playlist), "-c", "copy", "-movflags", "+faststart", str(output)],
            check=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--output", type=Path, default=ROOT / ".cbi-local/submission-video")
    parser.add_argument("--previews", action="store_true")
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    previews = args.output / "previews" if args.previews else None
    render(args.output / "process.mp4", "과정 소개", PROCESS, previews)
    render(args.output / "trailer.mp4", "공개 체험 안내", TRAILER, previews)


if __name__ == "__main__":
    main()
