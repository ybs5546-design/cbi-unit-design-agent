"""Mix the approved opening and six local narration clips into the Remotion trailer."""

import argparse
import subprocess
import tempfile
import wave
from pathlib import Path


HERE = Path(__file__).resolve().parent
# The second sentence shares the opening scene. Each later cue follows a scene cut.
CUES = [(0.18, 4.82), (4.86, 8.88), (9.03, 18.78), (19.03, 28.78),
        (29.03, 40.78), (41.03, 51.78), (52.03, 59.78)]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opening", type=Path)
    parser.add_argument("lines", type=Path, help="Folder containing line-1.wav to line-6.wav")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    parser.add_argument("--video", type=Path, default=HERE / "trailer-60s.mp4")
    parser.add_argument("--output", type=Path, default=HERE / "trailer-60s-narrated.mp4")
    args = parser.parse_args()
    inputs = [args.opening] + [args.lines / f"line-{i}.wav" for i in range(1, 7)]
    rate = 48000
    track = bytearray(60 * rate * 2)
    for i, (src, (start, end)) in enumerate(zip(inputs, CUES)):
        with wave.open(str(src), "rb") as wav:
            duration = wav.getnframes() / wav.getframerate()
        filters = []
        if i:
            speed = max(1.0, duration / (end - start - 0.05))
            filters.append(f"rubberband=pitch=0.924:tempo={speed:.6f}:formant=preserved")
        filters.extend(["loudnorm=I=-18:TP=-2:LRA=9", "afade=t=in:d=0.025",
                        "areverse", "afade=t=in:d=0.09", "areverse"])
        pcm = subprocess.check_output([args.ffmpeg, "-v", "error", "-i", str(src),
                                       "-af", ",".join(filters), "-ar", str(rate),
                                       "-ac", "1", "-f", "s16le", "pipe:1"])
        offset = round(start * rate) * 2
        if offset + len(pcm) > round(end * rate) * 2:
            raise ValueError(f"{src.name} exceeds its scene")
        track[offset:offset + len(pcm)] = pcm
        print(f"{src.name}: {start:.2f}-{start + len(pcm)/(2*rate):.2f}s")
    with tempfile.TemporaryDirectory(dir=args.output.parent) as scratch:
        mixed = Path(scratch) / "narrated.mp4"
        subprocess.run([args.ffmpeg, "-v", "error", "-i", str(args.video),
                        "-f", "s16le", "-ar", str(rate), "-ac", "1", "-i", "pipe:0",
                        "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
                        "-b:a", "160k", "-movflags", "+faststart", str(mixed)],
                       input=track, check=True)
        mixed.replace(args.output)


if __name__ == "__main__":
    main()
