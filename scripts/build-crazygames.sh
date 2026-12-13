#!/usr/bin/env bash
# Build one CrazyGames upload folder (and zip) per game: index.html = that game.
# The CrazyGames uploader wants loose files: drag the CONTENTS of dist/crazygames/<Game>/ into it.
# Each zip gets the CrazyGames SDK v3 <script> injected into <head>; the Netlify/itch
# site is untouched (shared/kit.js only turns its CrazyGames code on when the SDK is present).
#
#   scripts/build-crazygames.sh            # all games
#   scripts/build-crazygames.sh Uno powerplay # just these
#
# Test a zip locally: unzip it, serve the folder, open  /index.html?useLocalSdk=true
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$ROOT/dist/crazygames"
SDK_TAG='<script src="https://sdk.crazygames.com/crazygames-sdk-v3.js"></script>'

GAMES=("$@")
if [[ ${#GAMES[@]} -eq 0 ]]; then
  GAMES=(Uno ruthless flipside powerplay)
fi

mkdir -p "$OUT_DIR"
for game in "${GAMES[@]}"; do
  src="$ROOT/$game.html"
  [[ -f "$src" ]] || { echo "No such game: $game" >&2; exit 1; }
  stage="$OUT_DIR/$game"
  zip="$OUT_DIR/$game.zip"
  rm -rf "$stage" "$zip"
  mkdir -p "$stage/assets"

  # shared kit + only the asset folders this game references
  rsync -a --exclude '.DS_Store' --exclude 'README.md' "$ROOT/shared/" "$stage/shared/"
  for dir in $(grep -oE 'assets/[A-Za-z0-9_-]+/' "$src" | sort -u); do
    rsync -a --exclude '.DS_Store' "$ROOT/$dir" "$stage/$dir"
  done
  rmdir "$stage/assets" 2>/dev/null || true
  # the in-game Rules links open rules.html
  cp "$ROOT/rules.html" "$stage/rules.html"

  # the game becomes index.html, with the SDK loaded before any game script
  awk -v tag="$SDK_TAG" '{ print } /<head>/ && !done { print "  " tag; done = 1 }' "$src" > "$stage/index.html"
  grep -q 'crazygames-sdk-v3' "$stage/index.html" || { echo "$game: no <head> to inject the SDK into" >&2; exit 1; }

  (cd "$stage" && zip -qr -X "$zip" . -x '*.DS_Store')
  echo "Built: $stage/  (upload these files)  +  $zip"
done
