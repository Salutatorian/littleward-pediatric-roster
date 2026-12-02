#!/bin/bash
set -e
cd -- "$(dirname -- "$0")"
export HOST=0.0.0.0
export PORT=4173
if [ -x ./runtime/node ]; then
  exec ./runtime/node launch.mjs
elif command -v node >/dev/null 2>&1; then
  exec node launch.mjs
else
  echo 'Download the Mac release, or install Node.js 24 LTS.'
  read -r -p 'Press Return to close.'
  exit 1
fi
