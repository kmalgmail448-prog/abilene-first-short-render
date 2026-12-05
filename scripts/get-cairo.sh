#!/usr/bin/env bash
# Downloads Cairo (SIL OFL) into kit/public/fonts/Cairo.ttf for the Arabic captions.
set -e
mkdir -p public/fonts
if curl -fsSL -o public/fonts/Cairo.ttf 'https://github.com/google/fonts/raw/main/ofl/cairo/Cairo%5Bslnt%2Cwght%5D.ttf'; then
  echo "Cairo from google/fonts"
else
  curl -fsSL -o /tmp/cairo.zip 'https://fonts.google.com/download?family=Cairo'
  unzip -o -q /tmp/cairo.zip -d /tmp/cairo
  F=$(find /tmp/cairo -name 'Cairo-Black.ttf' | head -1)
  [ -z "$F" ] && F=$(find /tmp/cairo -name 'Cairo*.ttf' | head -1)
  cp "$F" public/fonts/Cairo.ttf
  echo "Cairo from fonts.google.com"
fi
file public/fonts/Cairo.ttf || true
