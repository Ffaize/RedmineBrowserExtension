#!/usr/bin/env bash
# Завантаження ZIP у Chrome Web Store через API v2 і (за потреби) подання на рев'ю.
#
# Використання: scripts/cws-publish.sh <шлях-до-zip>
#
# Змінні середовища (усі обов'язкові, крім CWS_UPLOAD_ONLY):
#   CWS_PUBLISHER_ID   — Developer Dashboard → Publisher → Settings
#   CWS_EXTENSION_ID   — 32-символьний ID елемента (вкладка Package)
#   CWS_CLIENT_ID, CWS_CLIENT_SECRET, CWS_REFRESH_TOKEN — OAuth-клієнт Google
#                        зі scope https://www.googleapis.com/auth/chromewebstore
#   CWS_UPLOAD_ONLY    — "true": лише завантажити чернетку, без подання на рев'ю
#
# API не створює нові елементи: першу версію треба завантажити вручну в Dashboard.
set -euo pipefail

zip="${1:?Вкажіть шлях до ZIP}"
[[ -f "$zip" ]] || { echo "Файл не знайдено: $zip" >&2; exit 1; }

for var in CWS_PUBLISHER_ID CWS_EXTENSION_ID CWS_CLIENT_ID CWS_CLIENT_SECRET CWS_REFRESH_TOKEN; do
  [[ -n "${!var:-}" ]] || { echo "Не задано $var" >&2; exit 1; }
done

api="https://chromewebstore.googleapis.com"
item="publishers/${CWS_PUBLISHER_ID}/items/${CWS_EXTENSION_ID}"

echo "Отримання access token…"
token="$(curl -fsS https://oauth2.googleapis.com/token \
  --data-urlencode "client_id=${CWS_CLIENT_ID}" \
  --data-urlencode "client_secret=${CWS_CLIENT_SECRET}" \
  --data-urlencode "refresh_token=${CWS_REFRESH_TOKEN}" \
  --data-urlencode "grant_type=refresh_token" | jq -r '.access_token // empty')"
[[ -n "$token" ]] || { echo "Не вдалося отримати access token" >&2; exit 1; }
echo "::add-mask::${token}"
auth=(-H "Authorization: Bearer ${token}")

echo "Завантаження ${zip}…"
upload="$(curl -sS "${auth[@]}" -X POST -T "$zip" "${api}/upload/v2/${item}:upload")"
echo "$upload" | jq . 2>/dev/null || echo "$upload"
state="$(echo "$upload" | jq -r '.uploadState // empty' 2>/dev/null || true)"

# Великі пакети обробляються асинхронно: опитуємо fetchStatus до 5 хвилин.
for _ in $(seq 1 30); do
  [[ "$state" == "IN_PROGRESS" ]] || break
  sleep 10
  state="$(curl -fsS "${auth[@]}" "${api}/v2/${item}:fetchStatus" | jq -r '.lastAsyncUploadState // empty')"
  echo "Стан завантаження: ${state}"
done

if [[ "$state" != "SUCCEEDED" ]]; then
  echo "Завантаження не вдалося (стан: ${state:-невідомий})" >&2
  exit 1
fi
echo "Пакет завантажено."

if [[ "${CWS_UPLOAD_ONLY:-}" == "true" ]]; then
  echo "CWS_UPLOAD_ONLY=true — подання на рев'ю пропущено, чернетка чекає в Dashboard."
  exit 0
fi

echo "Подання на рев'ю…"
curl -fsS "${auth[@]}" -X POST "${api}/v2/${item}:publish" | jq .
echo "Подано. Після рев'ю версія опублікується з поточними налаштуваннями видимості."
