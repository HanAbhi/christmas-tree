#!/usr/bin/env bash
cd "$(dirname "$0")"
command -v node >/dev/null || { echo "Install Node.js LTS from https://nodejs.org first."; exit 1; }
[ -d node_modules ] || npm install
(sleep 2; (xdg-open http://localhost:5173 || open http://localhost:5173) >/dev/null 2>&1) &
npm run dev -- --port 5173 --strictPort
