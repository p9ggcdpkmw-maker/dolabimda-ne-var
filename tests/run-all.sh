#!/usr/bin/env bash
# Tüm testleri tek komutla çalıştırır. Cloudflare hesabı GEREKMEZ: Worker, wrangler'ın yerel workerd + yerel D1 modunda çalışır.
# Gereksinimler: node 20+, python3, wrangler (npm i -g wrangler veya WRANGLER=/yol/wrangler), Playwright (NODE_PATH ile 'playwright' bulunabilmeli).
# Ortam: SKIP_NET=1 → internet gerektiren testleri (gerçek OCR/Tesseract) atla. Open Food Facts çağrısı logic testinde internet yoksa uyarıyla atlanır.
set -uo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WRANGLER="${WRANGLER:-npx --yes wrangler@4}"
WORK="$(mktemp -d)"; PIDS=()
killtree(){ local c; for c in $(pgrep -P "$1" 2>/dev/null); do killtree "$c"; done; kill "$1" 2>/dev/null; }   # wrangler → node → workerd zinciri: çocuklar da kapanmalı (artakalan workerd sonraki koşuyu bozar)
cleanup(){ for p in "${PIDS[@]:-}"; do killtree "$p"; done; sleep 1; for p in "${PIDS[@]:-}"; do kill -9 "$p" 2>/dev/null; done; rm -rf "$WORK"; }
trap cleanup EXIT
FAILED=0
step(){ echo; echo "════════ $1"; }
run(){ "$@" || { echo "   ✗ BAŞARISIZ: $*"; FAILED=$((FAILED+1)); }; }
export MAILS="$WORK/mails.jsonl" OUT="$WORK/mails.jsonl"; : > "$MAILS"
SECRET="$(head -c 64 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 40)"

start_worker(){   # $1 = D1 durum klasörü
  cd "$ROOT/cloudflare"
  $WRANGLER dev --local --port 8787 --persist-to "$1" \
    --var "SERVER_SECRET:${SECRET}" --var "RESEND_API_KEY:test-key" --var "MAIL_FROM:test@example.test" \
    --var "MAIL_API_URL:http://127.0.0.1:8799/emails" --var "ALLOWED_ORIGINS:http://localhost:8080,http://127.0.0.1:8080" \
    --var "PLATFORM_ADMIN_EMAILS:admin@test.local" --var "SKIP_EMAIL_VERIFY:0" > "$WORK/wrangler.log" 2>&1 &
  WPID=$!; PIDS+=($WPID); cd "$ROOT"
  for _ in $(seq 1 60); do curl -s -m 2 localhost:8787/api/health >/dev/null && return 0; sleep 1; done
  echo "Worker başlamadı:"; tail -20 "$WORK/wrangler.log"; return 1
}
d1(){ cd "$ROOT/cloudflare"; $WRANGLER d1 execute dnv_db --local --persist-to "$1" --file="$2" >/dev/null 2>&1; local rc=$?; cd "$ROOT"; return $rc; }

# Önceki koşudan artakalan Worker/sunucu portu tutuyorsa testler yanlış Worker'a bağlanır → baştan durdur
for port in 8787 8799 8080; do
  if curl -s -m 1 "localhost:$port" >/dev/null 2>&1; then echo "❌ $port portu dolu (önceki koşudan artakalan süreç). Önce onu kapatın: ps aux | grep -E 'workerd|wrangler|mailmock|http.server'"; exit 2; fi
done
step "Hazırlık: sahte e-posta servisi + statik sunucu"
node "$ROOT/tests/support/mailmock.js" & PIDS+=($!)
python3 -m http.server 8080 --directory "$ROOT" >/dev/null 2>&1 & PIDS+=($!)
sleep 1

step "1) Birim testleri (kitchen-core, sürüm/dosya tutarlılığı, tasarım kontrastı, simgeler)"
run node --test "$ROOT/tests/core.test.js" "$ROOT/tests/core-v2.test.js" "$ROOT/tests/consistency.test.js" "$ROOT/tests/contrast.test.js" "$ROOT/tests/icons.test.js"

step "2) Worker + D1 (taze v21 şeması) — API, güvenlik, eşzamanlılık"
d1 "$WORK/s1" "$ROOT/cloudflare/schema.sql" && start_worker "$WORK/s1" || { echo "kurulum hatası"; FAILED=$((FAILED+1)); }
run node --test "$ROOT/tests/worker.integration.test.mjs"

step "3) Çoklu cihaz E2E (gerçek tarayıcı + gerçek Worker + yerel D1)"
run node "$ROOT/tests/e2e/multidevice.e2e.js"
run node "$ROOT/tests/e2e/legacy.e2e.js"

step "4) Uygulama mantığı (tarifler, stok/FEFO, fiş, SKT, barkod/OFF v3 gerçek ağ)"
run node "$ROOT/tests/e2e/logic.e2e.js"

step "4b) v22 kabuk: alt gezinme/yan çubuk, Tara sayfası, taşma, dokunma hedefi, tema"
run node "$ROOT/tests/e2e/shell.e2e.js"
run node "$ROOT/tests/e2e/screens.e2e.js"
run node "$ROOT/tests/e2e/inventory.e2e.js"
run node "$ROOT/tests/e2e/extras.e2e.js"
run node "$ROOT/tests/e2e/receipt23.e2e.js"
run node "$ROOT/tests/e2e/migration22.e2e.js"

step "5) PWA / Service Worker çevrimdışı açılış"
run node "$ROOT/tests/e2e/pwa.e2e.js"

if [ "${SKIP_NET:-0}" != "1" ]; then
  step "6) Gerçek OCR (Tesseract.js, internet gerekir)"
  run node "$ROOT/tests/e2e/ocr.e2e.js"
fi

step "7) v20 → v21 D1 göçü (v20 şeması + eski veri + 0002 göç dosyası)"
killtree "$WPID"; for _ in $(seq 1 15); do curl -s -m 1 localhost:8787/api/health >/dev/null || break; sleep 1; done; kill -9 "$WPID" 2>/dev/null; sleep 1
curl -s -m 1 localhost:8787/api/health >/dev/null && { echo "Eski Worker 8787 portunu hâlâ tutuyor"; FAILED=$((FAILED+1)); }
d1 "$WORK/s2" "$ROOT/cloudflare/migrations/0001_v20_base.sql" && d1 "$WORK/s2" "$ROOT/tests/fixtures/v20-legacy-seed.sql" && d1 "$WORK/s2" "$ROOT/cloudflare/migrations/0002_v21_secure_auth_sync.sql" \
  && start_worker "$WORK/s2" && run node --test "$ROOT/tests/migration.integration.test.mjs" || { echo "göç kurulumu başarısız"; FAILED=$((FAILED+1)); }

echo; if [ "$FAILED" -eq 0 ]; then echo "✅ TÜM TEST GRUPLARI GEÇTİ"; else echo "❌ $FAILED test grubu başarısız"; fi
exit "$FAILED"
