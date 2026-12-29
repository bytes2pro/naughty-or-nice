#!/bin/sh
# Puts the desk on a Sprite. Run it again to update.
#   sh scripts/deploy.sh <sprite> [KEY=value ...]
# With no values it runs the demo. For a live desk give at least GITHUB_REPO and GITHUB_ME.
# FLY is the flyctl to use (0.5.44 or newer), ORG is the Fly organisation.
set -eu
FLY="${FLY:-fly}"
ORG="${ORG:-personal}"
SPRITE="${1:?Say which Sprite, for example: sh scripts/deploy.sh naughty-or-nice}"
shift
cd "$(dirname "$0")/.."

"$FLY" sprites exec -o "$ORG" -s "$SPRITE" -- mkdir -p /home/sprite/desk
"$FLY" sprites file push -o "$ORG" -s "$SPRITE" --recursive package.json src public /home/sprite/desk/
if [ -f house-notes.md ]; then "$FLY" sprites file push -o "$ORG" -s "$SPRITE" house-notes.md /home/sprite/desk/; fi

COUNT=$#
while [ "$COUNT" -gt 0 ]; do
  set -- "$@" -e "$1"
  shift
  COUNT=$((COUNT - 1))
done
"$FLY" sprites services register -o "$ORG" -s "$SPRITE" http --port 8080 --cwd /home/sprite/desk "$@" -- node src/server.ts
"$FLY" sprites services restart -o "$ORG" -s "$SPRITE" http
"$FLY" sprites url -o "$ORG" "$SPRITE"
