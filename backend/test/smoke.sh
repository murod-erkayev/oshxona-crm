#!/usr/bin/env bash
# API smoke test. Backend ishlab turgan va DEV_AUTH_BYPASS=true bo'lishi kerak.
#   bash test/smoke.sh            (yoki: npm run test:smoke)
#   BASE=http://localhost:3000/api bash test/smoke.sh
# Kerak: curl, jq.
# Yon ta'sirlar: arxivlangan "Smoke test ovqat" va "Smoke test mijoz", bekor qilingan test cheklar,
# bekor qilingan test qarz to'lovi, 1 ta yopilgan smena. Test xarajatlari oxirida o'chiriladi.
# Bugungi menyu va AI o'zgartirgan narxlar oxirida joyiga qaytariladi.
set -u
BASE="${BASE:-http://localhost:3000/api}"
PASS=0; FAIL=0; ROWS=()

code() { # code METHOD PATH [JSON] — faqat HTTP status
  curl -sS -o /dev/null -w '%{http_code}' -X "$1" "$BASE$2" -H 'Content-Type: application/json' ${3:+-d "$3"}
}
api() { # api METHOD PATH [JSON]
  if [ $# -ge 3 ]; then
    curl -sS -X "$1" "$BASE$2" -H 'Content-Type: application/json' -d "$3"
  else
    curl -sS -X "$1" "$BASE$2"
  fi
}
check() { # check "nom" <shart: 0/1> "tafsilot"
  if [ "$2" = "1" ]; then PASS=$((PASS+1)); ROWS+=("| $1 | ✅ PASS | $3 |")
  else FAIL=$((FAIL+1)); ROWS+=("| $1 | ❌ FAIL | $3 |"); fi
}
is() { [ "$1" = "$2" ] && echo 1 || echo 0; }

TODAY=$(TZ=Asia/Tashkent date +%F)

# 0. health
H=$(api GET /health)
check "health" "$(is "$(jq -r .ok <<<"$H")" true)" "ok=$(jq -r .ok <<<"$H")"

# 1. bootstrap
B=$(api GET /menu/bootstrap)
NC=$(jq '.categories|length' <<<"$B"); NI=$(jq '.items|length' <<<"$B")
check "menu bootstrap" "$( [ "${NC:-0}" -gt 0 ] && [ "${NI:-0}" -gt 0 ] && echo 1 || echo 0)" "$NC kategoriya, $NI ovqat"
CAT=$(jq '.categories[0].id' <<<"$B")
PREV_TODAY=$(jq -c '[.items[]|select(.isToday)|.id]' <<<"$B")
PREV_QK=$(jq -c '[.items[]|select(.name=="Qozon kabob")][0] // empty | {id,price,halfPrice}' <<<"$B")
NON_ID=$(jq '[.items[]|select(.name=="Non")][0].id // null' <<<"$B")

# 2. ovqat qo'shish
C=$(api POST /menu "{\"name\":\"Smoke test ovqat\",\"price\":28000,\"categoryId\":$CAT}")
ID=$(jq -r .id <<<"$C")
check "ovqat qo'shish" "$( [ "$ID" != null ] && [ "$(jq .price <<<"$C")" = 28000 ] && echo 1 || echo 0)" "id=$ID, narx=$(jq .price <<<"$C")"

# 3. tahrirlash
E=$(api PATCH "/menu/$ID" '{"price":30000,"halfPrice":18000}')
check "ovqat tahrirlash" "$( [ "$(jq .price <<<"$E")" = 30000 ] && [ "$(jq .halfPrice <<<"$E")" = 18000 ] && echo 1 || echo 0)" "narx=$(jq .price <<<"$E"), yarim=$(jq .halfPrice <<<"$E")"

# 4. 1.5 porsiyali chek: 30000 + 18000 = 48000, + Non 4000 = 52000
S0=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
OID=$(cat /proc/sys/kernel/random/uuid)
NOW=$(date -u +%Y-%m-%dT%H:%M:%S.000Z)
ORDER="{\"orders\":[{\"id\":\"$OID\",\"paymentType\":\"cash\",\"createdAt\":\"$NOW\",\"items\":[
  {\"menuItemId\":$ID,\"name\":\"Smoke test ovqat\",\"price\":30000,\"halfPrice\":18000,\"qty\":1.5},
  {\"menuItemId\":$NON_ID,\"name\":\"Non\",\"price\":4000,\"halfPrice\":null,\"qty\":1}]}]}"
R1=$(api POST /orders/sync "$ORDER")
T=$(api GET "/orders?date=$TODAY" | jq --arg id "$OID" '[.[]|select(.id==$id)][0].total')
check "chek sync (1.5 porsiya)" "$( [ "$(jq -r '.saved[0]' <<<"$R1")" = "$OID" ] && [ "$T" = 52000 ] && echo 1 || echo 0)" "total=$T (kutilgan 52000)"

S1=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
D=$(( $(jq .total <<<"$S1") - $(jq .total <<<"$S0") ))
check "hisobot chekni ko'rdi" "$(is "$D" 52000)" "bugungi total +$D"

# 5. idempotent sync
R2=$(api POST /orders/sync "$ORDER")
check "takroriy sync → skipped" "$( [ "$(jq '.saved|length' <<<"$R2")" = 0 ] && [ "$(jq -r '.skipped[0]' <<<"$R2")" = "$OID" ] && echo 1 || echo 0)" "saved=$(jq -c .saved <<<"$R2"), skipped=$(jq '.skipped|length' <<<"$R2")"

# 6. bekor qilish — sababsiz rad etiladi, sabab bilan o'tadi
C400=$(code POST "/orders/$OID/cancel" '{}')
check "sababsiz bekor qilish → 400" "$(is "$C400" 400)" "HTTP $C400"
X=$(api POST "/orders/$OID/cancel" '{"reason":"Smoke test"}')
S2=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
check "chekni bekor qilish" "$( [ "$(jq .canceled <<<"$X")" = true ] && [ "$(jq -r .cancelReason <<<"$X")" = "Smoke test" ] && [ "$(jq .total <<<"$S2")" = "$(jq .total <<<"$S0")" ] && echo 1 || echo 0)" "sabab=$(jq -r .cancelReason <<<"$X"), total qaytdi: $(jq .total <<<"$S2")"

# 7. bugungi hisobot
check "bugungi hisobot" "$( [ "$(( $(jq .cash <<<"$S2") + $(jq .card <<<"$S2") + $(jq .debt <<<"$S2") ))" = "$(jq .total <<<"$S2")" ] && [ "$(jq .canceledCount <<<"$S2")" -ge 1 ] && echo 1 || echo 0)" "cheklar=$(jq .ordersCount <<<"$S2"), jami=$(jq .total <<<"$S2"), bekor=$(jq .canceledCount <<<"$S2")"

# 7a. porsiya qoldig'i: stock=12, 3 porsiya sotiladi → 9, bekor qilinsa → 12
api PATCH "/menu/$ID" '{"stock":12}' >/dev/null
SID=$(cat /proc/sys/kernel/random/uuid)
api POST /orders/sync "{\"orders\":[{\"id\":\"$SID\",\"paymentType\":\"card\",\"createdAt\":\"$NOW\",\"items\":[{\"menuItemId\":$ID,\"name\":\"Smoke test ovqat\",\"price\":30000,\"halfPrice\":18000,\"qty\":3}]}]}" >/dev/null
ST1=$(api GET /menu/bootstrap | jq --argjson id "$ID" '[.items[]|select(.id==$id)][0].stock')
api POST "/orders/$SID/cancel" '{"reason":"Smoke test"}' >/dev/null
ST2=$(api GET /menu/bootstrap | jq --argjson id "$ID" '[.items[]|select(.id==$id)][0].stock')
STK=$(api GET /reports/summary | jq --arg n "Smoke test ovqat" '[.stock[]|select(.name==$n)]|length')
check "porsiya qoldig'i" "$( [ "$ST1" = 9 ] && [ "$ST2" = 12 ] && [ "$STK" = 1 ] && echo 1 || echo 0)" "12 → sotuv 3 → $ST1 → bekor → $ST2"

# 7b. nasiya: mijoz → nasiya chek → qarz → qisman to'lov → to'lovni bekor qilish
CU=$(api POST /customers '{"name":"Smoke test mijoz","phone":"+998900000000"}'); CID=$(jq .id <<<"$CU")
DID_O=$(cat /proc/sys/kernel/random/uuid)
D400=$(code POST /orders/sync "{\"orders\":[{\"id\":\"$DID_O\",\"paymentType\":\"debt\",\"createdAt\":\"$NOW\",\"items\":[{\"name\":\"Aralash\",\"price\":45000,\"qty\":1}]}]}")
check "nasiya mijozsiz → 400" "$(is "$D400" 400)" "HTTP $D400"
SD0=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
api POST /orders/sync "{\"orders\":[{\"id\":\"$DID_O\",\"paymentType\":\"debt\",\"customerId\":$CID,\"createdAt\":\"$NOW\",\"items\":[{\"name\":\"Aralash\",\"price\":45000,\"qty\":1}]}]}" >/dev/null
DEBT1=$(api GET "/customers/$CID" | jq .debt)
SD1=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
check "nasiya chek → qarz" "$( [ "$DEBT1" = 45000 ] && [ "$(( $(jq .debt <<<"$SD1") - $(jq .debt <<<"$SD0") ))" = 45000 ] && echo 1 || echo 0)" "qarz=$DEBT1, hisobotda nasiya +$(( $(jq .debt <<<"$SD1") - $(jq .debt <<<"$SD0") ))"
SHC0=$(api GET /shifts/current | jq .expectedCash)
PY=$(api POST "/customers/$CID/payments" '{"amount":20000,"method":"cash"}')
SHC1=$(api GET /shifts/current | jq .expectedCash)
check "qarz to'lovi (naqd)" "$( [ "$(jq .debt <<<"$PY")" = 25000 ] && [ "$(( SHC1 - SHC0 ))" = 20000 ] && echo 1 || echo 0)" "qarz 45000 → $(jq .debt <<<"$PY"), kassadagi naqd +$(( SHC1 - SHC0 ))"
PID=$(api GET "/customers/$CID" | jq -r '[.history[]|select(.kind=="payment")][0].id')
PC=$(api POST "/customers/payments/$PID/cancel" '{"reason":"Smoke test"}')
check "qarz to'lovini bekor qilish" "$(is "$(jq .debt <<<"$PC")" 45000)" "qarz yana $(jq .debt <<<"$PC")"
api POST "/orders/$DID_O/cancel" '{"reason":"Smoke test"}' >/dev/null
DEBT2=$(api GET "/customers/$CID" | jq .debt)
check "nasiya chekni bekor qilish" "$(is "$DEBT2" 0)" "qarz=$DEBT2"
api PATCH "/customers/$CID" '{"archived":true}' >/dev/null

# 7c. xarajat: matndan → foyda = savdo − xarajat
SE0=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
EX=$(api POST /expenses/text "{\"text\":\"Xarajat: go'sht 1.2 mln, guruch 300 ming, gaz 50000\"}")
SE1=$(api GET "/reports/summary?from=$TODAY&to=$TODAY")
check "xarajat matndan" "$( [ "$(jq .total <<<"$EX")" = 1550000 ] && [ "$(jq '.items|length' <<<"$EX")" = 3 ] && echo 1 || echo 0)" "$(jq -c '[.items[]|"\(.name) \(.amount)"]' <<<"$EX")"
check "foyda = savdo − xarajat" "$( [ "$(( $(jq .expenses <<<"$SE1") - $(jq .expenses <<<"$SE0") ))" = 1550000 ] && [ "$(jq .profit <<<"$SE1")" = "$(( $(jq .total <<<"$SE1") - $(jq .expenses <<<"$SE1") ))" ] && echo 1 || echo 0)" "xarajat +1 550 000, foyda=$(jq .profit <<<"$SE1")"
for eid in $(jq '.items[].id' <<<"$EX"); do api DELETE "/expenses/$eid" >/dev/null; done
check "taqqoslash (o'tgan hafta)" "$( [ "$(jq -r .prev.label <<<"$SE1")" != null ] && [ "$(jq -r .prev.from <<<"$SE1")" = "$(TZ=Asia/Tashkent date -d '7 days ago' +%F)" ] && echo 1 || echo 0)" "$(jq -r .prev.label <<<"$SE1"): $(jq .prev.total <<<"$SE1"), $(jq .prev.changePct <<<"$SE1")%"

# 8. arxivlash
api DELETE "/menu/$ID" >/dev/null
INB=$(api GET /menu/bootstrap | jq --argjson id "$ID" '[.items[]|select(.id==$id)]|length')
INA=$(api GET '/menu?archived=true' | jq --argjson id "$ID" '[.[]|select(.id==$id and .archived)]|length')
check "ovqat arxivlash" "$( [ "$INB" = 0 ] && [ "$INA" = 1 ] && echo 1 || echo 0)" "kassada yo'q, arxivda bor"

# 9. smena yopish
SC=$(api GET /shifts/current); EXP=$(jq .expectedCash <<<"$SC")
SH=$(api POST /shifts/close "{\"countedCash\":$EXP}")
check "smena yopish" "$( [ "$(jq .diff <<<"$SH")" = 0 ] && [ "$(jq .id <<<"$SH")" != null ] && echo 1 || echo 0)" "kutilgan naqd=$EXP, farq=$(jq .diff <<<"$SH")"

# 10. AI parse + apply
P=$(api POST /ai/parse "{\"text\":\"Bugungi menyu: qozonkabob 35 ming, sho'rva 30 ming, kompot 5000\"}")
DID=$(jq .id <<<"$P")
PI=$(jq -c '[.items[]|{name,price}]' <<<"$P")
check "AI parse" "$( [ "$(jq '.items|length' <<<"$P")" = 3 ] && [ "$(jq .replaceToday <<<"$P")" = true ] && [ "$(jq '[.items[].price]' -c <<<"$P")" = '[35000,30000,5000]' ] && echo 1 || echo 0)" "$(sed 's/|/\//g' <<<"$PI")"
A=$(api POST "/ai/drafts/$DID/apply" '{}')
TD=$(api GET /menu/bootstrap | jq -c '[.items[]|select(.isToday)|.name]|sort')
check "AI draft apply" "$( [ "$(( $(jq .created <<<"$A") + $(jq .updated <<<"$A") ))" = 3 ] && [ "$(jq length <<<"$TD")" = 3 ] && echo 1 || echo 0)" "created=$(jq .created <<<"$A"), updated=$(jq .updated <<<"$A"), bugun=$TD"

# 11. backup
BK=$(curl -sS "$BASE/backup" | gunzip 2>/dev/null | jq -c '{app, orders:(.tables.orders|length), customers:(.tables.customers|length)}' 2>/dev/null)
check "backup yuklab olish" "$( [ "$(jq -r .app <<<"${BK:-{\}}" 2>/dev/null)" = oshxona-kassa ] && echo 1 || echo 0)" "${BK:-xato}"

# Tozalash: bugungi menyu va Qozon kabob narxini qaytarish
api POST /menu/today "{\"ids\":$PREV_TODAY}" >/dev/null
if [ -n "$PREV_QK" ]; then
  api PATCH "/menu/$(jq .id <<<"$PREV_QK")" "$(jq -c '{price,halfPrice}' <<<"$PREV_QK")" >/dev/null
fi

echo
echo "| Tekshiruv | Natija | Tafsilot |"
echo "|---|---|---|"
printf '%s\n' "${ROWS[@]}"
echo
echo "Jami: $PASS o'tdi, $FAIL yiqildi"
[ "$FAIL" = 0 ]
