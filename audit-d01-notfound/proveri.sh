#!/bin/sh
# Pokrenuti uz upaljen "npm start". Druga adresa je kontrola: ona i sada ima pun sadržaj.
BASE="${1:-http://localhost:3211}"
for u in /ok-ili-404/nepostojeca /nema/takve/rute; do
  html=$(curl -s -w '\n%{http_code}' "$BASE$u")
  code=$(printf '%s' "$html" | tail -1)
  tag=$(printf '%s' "$html" | grep -o '<html[^>]*>' | head -1)
  if printf '%s' "$html" | grep -q '<h1>404 iz not-found.js</h1>'; then body="ima sadržaj"; else body="PRAZNO"; fi
  echo "$u  $code  $tag  $body"
done
