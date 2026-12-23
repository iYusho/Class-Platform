#!/usr/bin/env bash
set -euo pipefail

OUT_DIR="${1:-./test-videos}"
mkdir -p "$OUT_DIR"

if ! command -v ffmpeg >/dev/null 2>&1; then
  echo "Error: ffmpeg is required to generate test videos." >&2
  exit 1
fi

echo "Generating 1080p 20s timecode test video..."
ffmpeg -y -f lavfi -i "testsrc2=size=1920x1080:rate=30:duration=20" \
  -f lavfi -i "sine=frequency=440:sample_rate=44100:duration=20" \
  -vf "drawtext=text='Class-Platform 1080p %{pts\\:hms}':x=(w-text_w)/2:y=h-80:fontsize=48:fontcolor=white:box=1:boxcolor=black@0.6" \
  -c:v libx264 -pix_fmt yuv420p -g 60 -c:a aac -shortest \
  "$OUT_DIR/sample-1080p-20s.mp4"

echo "Generating 720p 15s timecode test video..."
ffmpeg -y -f lavfi -i "testsrc2=size=1280x720:rate=30:duration=15" \
  -f lavfi -i "sine=frequency=523:sample_rate=44100:duration=15" \
  -vf "drawtext=text='Class-Platform 720p %{pts\\:hms}':x=(w-text_w)/2:y=h-60:fontsize=36:fontcolor=white:box=1:boxcolor=black@0.6" \
  -c:v libx264 -pix_fmt yuv420p -g 60 -c:a aac -shortest \
  "$OUT_DIR/sample-720p-15s.mp4"

echo "Done. Files created in $OUT_DIR"
