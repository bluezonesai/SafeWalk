#!/bin/sh
# Renders RouteRescue-pitch.pptx to preview/RouteRescue-pitch.pdf and preview/slide-NN.png using Keynote (macOS).
# First run may ask macOS to allow the terminal to control Keynote.
set -e
DIR="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"
osascript <<APPLESCRIPT
set src to POSIX file "$DIR/RouteRescue-pitch.pptx"
set outPdf to POSIX file "$TMP/deck.pdf"
set outDir to POSIX file "$TMP/slides/"
tell application "Keynote"
  set d to open src
  delay 4
  export d to outPdf as PDF
  export d to outDir as slide images with properties {image format:PNG}
  close d saving no
end tell
APPLESCRIPT
mkdir -p "$DIR/preview"; rm -f "$DIR/preview"/slide-*.png
cp "$TMP/deck.pdf" "$DIR/preview/RouteRescue-pitch.pdf"
i=0; for f in "$TMP"/slides/*.png; do i=$((i+1)); cp "$f" "$DIR/preview/slide-$(printf %02d $i).png"; done
echo "wrote preview/RouteRescue-pitch.pdf and $i slide images"
