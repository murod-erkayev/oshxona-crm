# 🧾 Oshxona kassa — Telegram WebApp

Oshxona uchun tezkor kassa: ovqatni bosasiz → 💵 Naqd / 💳 Karta → tamom.
Qog'oz o'rniga. Internet uzilsa ham ishlaydi.

## Imkoniyatlar

| Modul | Nima qiladi |
|---|---|
| **Kassa** | ⭐ Bugungi menyu tabi, katta tugmalar, `+½ / −½ / +1`, **uzoq bosish = yarim porsiya**, 🧮 kalkulyator (aralash ovqat: `35000+15000+12000`), 📌 savatni shablon qilib saqlash, to'lovdan oldin tasdiqlash oynasi, offline navbat |
| **Menyu** | Ovqat qo'shish/tahrirlash/o'chirish (arxiv), rasm (ixtiyoriy), yarim porsiya narxi, porsiya soni (qoldiq), turlar (kategoriya) — o'zlari qo'shadi, ✨ matndan AI orqali qo'shish |
| **Bot** | 🎤 Ovozli xabar → menyu ("Bugungi menyu qozon kabob 35 ming, sho'rva 30 ming") → tasdiqlash. `/hisobot`, `/excel`, `/xarajat`, `/qarz`, `/backup`, har kuni avtomatik hisobot |
| **Cheklar** | Kunlik cheklar ro'yxati (◀ kun ▶), naqd/karta/nasiya filtri. Chekni bosish → qaysi ovqat, qaysi vaqt, qanday to'lov. Bekor qilish **faqat sabab bilan** — egasiga botda darhol xabar boradi |
| **Nasiya** | Kassada 📒 Nasiya → mijozni tanlash/qo'shish. Qarz daftari: kim qancha qarz, to'lov qabul qilish (naqd/karta, qisman), tarix. Naqd qaytarilgan qarz smenadagi kassa summasiga qo'shiladi |
| **Xarajat / foyda** | "Xarajat: go'sht 1.2 mln, guruch 300 ming" — botga yoki Hisobot sahifasiga. Hisobotda **Savdo − Xarajat = Foyda** |
| **Hisobot** | Bugun/kecha/hafta/oy, naqd/karta/nasiya, xarajat va foyda, oldingi davr bilan taqqoslash (📈 +12% o'tgan payshanbaga nisbatan), ovqatlar va soatlar bo'yicha, bekor qilinganlar summasi, porsiya qoldig'i, Excel botga, 🔒 smenani yopish |
| **Porsiya** | Ovqatga "porsiya soni" qo'yilsa: sotilganda kamayadi, `LOW_STOCK` (10) ga tushganda va tugaganda bot egasiga yozadi |
| **Backup** | Har kecha `BACKUP_TIME` (23:30) da butun baza `backups/` ga saqlanadi va botga fayl bo'lib keladi. `/backup` — hozir. Tiklash — bitta komanda |

## Tuzilishi

```
oshxona-kassa/
├── docker-compose.yml        # Postgres
├── backend/                  # NestJS + TypeORM + grammY
│   ├── test/smoke.sh         # API smoke test (24 tekshiruv)
│   └── src/
│       ├── main.ts
│       ├── app.module.ts
│       ├── auth/             # Telegram initData tekshiruvi (HMAC) + ruxsat ro'yxati
│       ├── common/           # summa formulasi, Toshkent vaqti, egasiga xabar (notify), summa parser
│       ├── scripts/          # seed-mock (test ma'lumot), restore-backup
│       ├── database/         # entity'lar + boshlang'ich menyu (seed)
│       └── modules/
│           ├── categories/   # ovqat turlari
│           ├── menu/         # ovqatlar, bugungi menyu
│           ├── orders/       # cheklar (idempotent sync, bekor qilish)
│           ├── reports/      # hisobot + Excel
│           ├── shifts/       # smena yopish
│           ├── customers/    # nasiya: mijozlar, qarz, to'lovlar
│           ├── expenses/     # xarajatlar
│           ├── backup/       # kunlik backup (JSON.gz) + yuklab olish
│           ├── uploads/      # rasm yuklash
│           ├── ai/           # STT (Whisper) + menyu parser (Claude yoki oddiy regex) + qoralamalar
│           └── bot/          # Telegram bot
└── frontend/                 # React + Vite (Telegram WebApp)
    └── src/
        ├── lib/              # api, store (offline navbat), telegram, money
        ├── pages/            # Kassa, Cheklar, Nasiya, Menu, Reports
        └── components/       # Numpad, ItemForm, DraftEditor
```

---

## 🚀 Ishga tushirish (lokal)

### 1. Postgres

```bash
docker compose up -d
```
- `docker compose` — `docker-compose.yml` dagi servislarni boshqaradi
- `up` — servislarni yaratadi va ishga tushiradi
- `-d` — fonda (detached) ishlaydi, terminal band bo'lmaydi

5432 port band bo'lsa: `DB_PORT=5433 docker compose up -d` va `backend/.env` da `DB_PORT=5433`.

Docker bo'lmasa — o'zingizdagi Postgres'da `oshxona` user va bazasini yarating.

### 2. Backend

```bash
cd backend
cp .env.example .env
npm install
npm run start:dev
```
- `cp .env.example .env` — namuna sozlamalardan haqiqiy `.env` fayl yaratadi (keyin uni tahrirlaysiz)
- `npm install` — `package.json` dagi kutubxonalarni `node_modules` ga o'rnatadi
- `npm run start:dev` — NestJS'ni `--watch` rejimida ishga tushiradi: kod o'zgarsa o'zi qayta yuklanadi

Birinchi ishga tushganda jadvallar avtomatik yaratiladi (`DB_SYNC=true`) va **boshlang'ich menyu** qo'shiladi (osh, lag'mon, sho'rva, choy, non...). Narxlarni keyin to'g'rilaysiz.

### 3. Frontend

```bash
cd frontend
npm install
npm run dev
```
- `npm run dev` — Vite dev server, `http://localhost:5173`. `/api` so'rovlari avtomatik `localhost:3000` ga yo'naltiriladi (`vite.config.ts` dagi `proxy`).

### 4. Brauzerda Telegram'siz sinash

`backend/.env` da:
```
DEV_AUTH_BYPASS=true
```
Shunda initData tekshirilmaydi va `http://localhost:5173` ni oddiy brauzerda ochib, hammasini sinab ko'rasiz.
⚠️ **Serverga chiqarishda albatta `false` qiling!**

---

## 🤖 Telegram'ga ulash

1. **@BotFather** → `/newbot` → token oling → `.env` dagi `BOT_TOKEN` ga yozing.
2. O'zingizning Telegram ID'ingizni bilish: botga `/start` yozing — bot ID'ni yozadi. Shuni `SUPER_ADMIN_IDS` ga qo'ying. Bo'sh bo'lsa `ALLOWED_TG_IDS` dagi birinchi ID super admin hisoblanadi.
   Ishchilar `.env` ga yozilmaydi, botdan qo'shiladi: `/start` → **➕ Ishchi qo'shish** → Telegram ID → rol.

   | Rol | Nima qila oladi |
   |---|---|
   | Super admin | hammasi + ishchilarni qo'shish/o'chirish |
   | Admin | kassa, cheklar, nasiya, menyu, hisobot, xarajat, backup |
   | Kassir | kassa, cheklar, nasiya, smenani yopish. Chekni sabab bilan bekor qiladi (adminga darhol xabar boradi). Narx o'zgartirmaydi |
   | Oshpaz | menyu, porsiyalar, golos bilan menyu qo'shish |
3. WebApp **HTTPS** talab qiladi. Lokal sinash uchun:

```bash
cd frontend && npm run build
```
- `npm run build` — TypeScript'ni tekshiradi va `frontend/dist` ga tayyor statik fayllarni chiqaradi. Backend `FRONTEND_DIST=../frontend/dist` orqali shu fayllarni o'zi beradi — bitta port (3000) yetadi.

```bash
ngrok http 3000
```
- `ngrok` — lokal 3000-portni internetga HTTPS manzil bilan ochib beradi (masalan `https://ab12.ngrok-free.app`)
- Shu manzilni `.env` dagi `WEBAPP_URL` ga yozing va backend'ni qayta ishga tushiring.

4. Botga `/start` → **🧾 Kassani ochish** tugmasi chiqadi. Chap pastdagi menyu tugmasi ham kassani ochadi.
5. To'liq ekran: ilova o'zi so'raydi (Telegram 8.0+). Profildagi **Open App** tugmasi uchun @BotFather → Main App → URL'ga `WEBAPP_URL` ni yozing, **Fullscreen** tanlang, Save.

---

## ✨ AI sozlash (ixtiyoriy)

| O'zgaruvchi | Nima uchun | Bo'lmasa |
|---|---|---|
| `GEMINI_API_KEY` | **Bitta kalit bilan ikkalasi:** matndan menyuni ajratish va ovozli xabarni matnga aylantirish (bepul tarifi bor, aistudio.google.com) | Pastdagilar yoki oddiy parser |
| `OPENAI_API_KEY` | Ovozli xabarni matnga aylantirish (Whisper, `language=uz`) | Ovoz o'chiq, matn ishlaydi |
| `ANTHROPIC_API_KEY` | Matndan menyuni aqlli ajratish ("o'ttiz besh ming", "qozonkabob" → "Qozon kabob", kategoriya tanlash) | Oddiy regex parser ishlaydi: `Osh 35 ming, sho'rva 30000` |

AI natijasi **hech qachon avtomatik saqlanmaydi** — avval ro'yxat ko'rsatiladi, kassir ✅ bosadi yoki ✏️ tahrirlaydi.

> O'zbek tilida STT shovqinli oshxonada xato qilishi mumkin. Haqiqiy joyda sinab ko'ring; kerak bo'lsa `STT_MODEL` ni almashtiring (`gpt-4o-transcribe`) yoki `ai.services.ts` dagi `SttService` ni boshqa provayderga ulang — interfeys bitta funksiya: `transcribe(buffer) → string`.

---

## 💡 Muhim qarorlar

- **Offline-first.** Chek avval telefon xotirasiga (localStorage) yoziladi va darhol fonda serverga ketadi. Internet uzilsa — navbatda turadi, qaytganda yuboriladi. Tepada holat: `● saqlandi / ● 3 kutmoqda / ● offline`.
- **Dublikat yo'q.** Chek UUID'si telefonda yaratiladi; server bir xil ID'ni ikkinchi marta yozmaydi.
- **To'lovdan oldin tasdiqlash.** Naqd/Karta/Nasiya bosilganda summa va ovqatlar katta oynada chiqadi: "Ha" — chek darhol saqlanadi, kutish yo'q. Keyin kassir yoki admin bekor qila oladi (sabab bilan).
- **Narx nusxasi.** Har chekda sotilgan paytdagi nom va narx saqlanadi — narx o'zgarsa eski hisobotlar buzilmaydi.
- **O'chirish = arxiv.** Ovqat bazadan o'chmaydi, "O'chirilgan ovqatlar" dan qaytarsa bo'ladi.
- **Yarim porsiya:** `qty=1.5` → `narx + yarim_narx`. Yarim narx bo'sh bo'lsa `narx/2`. Formula backend va frontend'da bir xil (`common/money.ts`, `lib/money.ts`).
- **Summalar serverda qayta hisoblanadi** — client faqat narx va sonni yuboradi.

## 🧪 Test ma'lumot, test, backup

```bash
cd backend
npm run seed:mock               # 30 kunlik 1000 ta chek, nasiya, xarajatlar (cheklar bo'lsa — to'xtaydi)
npm run seed:mock -- --reset    # avval cheklar, nasiya va xarajatlarni TOZALAB, qayta yaratadi
npm run test:smoke              # API smoke test (DEV_AUTH_BYPASS=true va backend ishlab turishi kerak)
npm run backup:restore -- backups/oshxona_2026-12-10_2330.json.gz          # faqat tekshiradi
npm run backup:restore -- backups/oshxona_2026-12-10_2330.json.gz --force  # bazani backup bilan ALMASHTIRADI
```
- `--` — npm'ga "keyingi argumentlar skriptga tegishli" deydi
- Mock cheklar `SUPER_ADMIN_IDS` (yoki `ALLOWED_TG_IDS`) dagi birinchi ID nomidan yoziladi (yoki `MOCK_TG_ID`)
- Backup — oddiy JSON.gz: `pg_dump` kerak emas, boshqa serverdagi bo'sh bazaga ham tiklanadi (jadvallar o'zi yaratiladi)

## ☁️ Serverga (VPS) chiqarish — qisqa yo'riqnoma

Kompyuter o'chsa kassa ham to'xtaydi, shuning uchun real ishda VPS kerak (Ubuntu, 1 GB RAM yetadi) + domen.

1. Serverda: Docker, Node 22, git o'rnating. Loyihani ko'chiring.
2. `docker compose up -d` — Postgres.
3. `backend/.env`: `BOT_TOKEN`, `SUPER_ADMIN_IDS`, `WEBAPP_URL=https://kassa.sizningdomen.uz`, **`DEV_AUTH_BYPASS=false`**, `DB_PASS` ni o'zgartiring (compose'da ham).
4. Build:
   ```bash
   cd frontend && npm ci && npm run build
   cd ../backend && npm ci && npm run build
   ```
   - `npm ci` — `package-lock.json` dagi aniq versiyalarni toza o'rnatadi (serverda `install` dan ishonchliroq)
5. Doimiy ishlashi uchun systemd (`/etc/systemd/system/oshxona.service`):
   ```ini
   [Unit]
   Description=Oshxona kassa
   After=network.target docker.service
   [Service]
   WorkingDirectory=/opt/oshxona-kassa/backend
   ExecStart=/usr/bin/node dist/main.js
   Restart=always
   Environment=NODE_ENV=production
   [Install]
   WantedBy=multi-user.target
   ```
   `sudo systemctl enable --now oshxona` — yoqadi va server qayta yonganda ham o'zi ishga tushadi.
6. HTTPS: nginx bo'lsa tayyor namuna — `deploy/nginx.conf.example` (asosiy domen → `landing/`, `kassa.` → bot ilovasi). Yoki Caddy — `/etc/caddy/Caddyfile`: `kassa.sizningdomen.uz { reverse_proxy localhost:3000 }` — sertifikatni o'zi oladi.
7. Botga `/start` → "🧾 Kassani ochish". Backup har kecha botga keladi — ularni saqlab boring.

⚠️ Prod'da `DB_SYNC=true` qulay, lekin entity o'zgarganda ustunlar avtomatik o'zgaradi — katta o'zgarishdan oldin `/backup` oling.

## 📡 API (qisqacha)

Hammasi `Authorization: tma <initData>` header bilan.

```
GET    /api/menu/bootstrap          kategoriyalar + ovqatlar (kassa uchun bitta so'rov)
POST   /api/menu                    ovqat qo'shish
PATCH  /api/menu/:id                tahrirlash
DELETE /api/menu/:id                arxivlash
POST   /api/menu/today {ids}        bugungi menyuni almashtirish
GET/POST/PATCH/DELETE /api/categories
POST   /api/orders/sync {orders[]}  cheklarni saqlash (idempotent)
POST   /api/orders/:id/cancel {reason}   bekor qilish (sabab majburiy, egasiga xabar)
GET    /api/orders?date=YYYY-MM-DD
GET    /api/reports/summary?from&to
POST   /api/bot/send-report {from,to,kind}   Excel/matnni botga yuborish
GET    /api/shifts/current, POST /api/shifts/close {countedCash}
GET    /api/customers               nasiya mijozlari + qarz;  POST /api/customers {name, phone}
GET    /api/customers/:id           qarz + tarix;  PATCH /api/customers/:id
POST   /api/customers/:id/payments {amount, method}   qarz qaytarish
POST   /api/customers/payments/:pid/cancel {reason}
GET    /api/expenses?from&to;  POST /api/expenses {name, amount};  POST /api/expenses/text {text};  DELETE /api/expenses/:id
GET    /api/backup                  butun baza (JSON.gz) yuklab olish
POST   /api/ai/parse {text}         → qoralama
POST   /api/ai/drafts/:id/apply
POST   /api/uploads (multipart file)
```

## 🛣 Keyingi qadamlar

- [ ] Prod: `DB_SYNC=false` + TypeORM migratsiyalar
- [x] Nasiya (qarzga ovqat) — 3-to'lov turi
- [x] Xarajatlar va foyda
- [x] Bekor qilingan cheklar nazorati (sabab + egasiga xabar)
- [x] Porsiya qoldig'i ogohlantirishi, taqqoslash, kunlik backup
- [x] Rollar: super admin / admin / kassir / oshpaz
- [ ] Click / Payme alohida to'lov turi
- [ ] Ovoz bilan sotuv ("2 ta osh, 1 choy, naqd")
- [ ] Ombor (mahsulot qoldig'i)
