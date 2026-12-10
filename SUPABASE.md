# ربط موقع KHOTWA بقاعدة بيانات Supabase

المشروع يستخدم بالفعل PostgreSQL عبر خادم Express (`pg`) مع سياسات RLS خاصة به، وSupabase هو PostgreSQL مُستضاف. لذلك **لا حاجة لتغيير الواجهة أو استخدام Supabase JS SDK**: نوجّه `DATABASE_URL` إلى قاعدة Supabase ونثبّت المخطط، وتبقى كل منطقة الأمان والصلاحيات في الخادم كما هي.

> لا تشارك كلمات المرور أو مفاتيح `service_role` في الواجهة أو في Git. كل الإعدادات `SERVER-ONLY` وتذهب في `.env` (غير مرفوع إلى Git).

---

## 1) أنشئ مشروع Supabase

1. افتح <https://supabase.com> → **New project**، اختر اسماً وكلمة مرور قوية لقاعدة البيانات (احتفظ بها) ومنطقة قريبة (مثلاً `eu-central-1`).
2. بعد اكتمال المشروع، افتح **Project Settings → Database**. ستحتاج:
   - `PROJECT_REF` (معرّف المشروع).
   - `DB_PASSWORD` (كلمة مرور قاعدة البيانات التي أدخلتها).
   - `Connection string` (URI) — مباشر أو pooler. انسخه كما هو من اللوحة؛ المنطقة والبادئة (`aws-0` / `aws-1`) تختلفان حسب المشروع.

## 2) ثبّت مخطط قاعدة البيانات

1. في Supabase افتح **SQL Editor → New query**.
2. الصق محتوى [`database/schema.sql`](database/schema.sql) وشغّله (`Run`).
   - ينشئ هذا الملف الجداول، ENUMs، الفهارس، البيانات الأساسية (58 ولاية، شركات توصيل، منتجات)، سياسات RLS (بما فيها `sys_products` للتحكم في المخزون والأسعار)، ودور `khotwa_app`.
   - استخدم SQL Editor (بصلاحية `postgres`) وليس `khotwa_app`، لأن المخطط ينشئ أدواراً وامتيازات.
3. تأكد من نجاح التنفيذ دون أخطاء. الملف **آمن لإعادة التشغيل** (idempotent): ENUMs تُنشأ داخل `DO` blocks تتجاهل `duplicate_object`، والجداول/الفهارس بـ `IF NOT EXISTS`، والمحفّزات/السياسات تُحذف بـ `DROP ... IF EXISTS` قبل إنشائها، والبيانات بـ `ON CONFLICT DO NOTHING`. لذلك يمكنك تشغيله مرة أخرى لإكمال تثبيت ناقص أو بعد تحديث المخطط.

## 3) أغلق واجهة Supabase العامة (مهم للأمان)

بشكل افتراضي يسمح Supabase لدور `anon` بالوصول إلى مخطط `public` عبر PostgREST. تطبيقنا لا يستخدم PostgREST، لذا:

1. في **SQL Editor** شغّل محتوى [`database/supabase-setup.sql`](database/supabase-setup.sql).
2. هذا يلغي صلاحيات `anon` / `authenticated` على الجداول والتسلسلات والدوال، ويُعيد تأكيد صلاحيات `khotwa_app` فقط.
3. لوحة Supabase Studio تستمر في العمل (تستخدم دوراً مميزاً خاصاً بها).

## 4) فعّل دور التطبيق بكلمة مرور

`'<STRONG_PASSWORD>'` استبدلها بكلمة مرور **مختلفة** عن كلمة مرور `postgres`، مولّدة مثلاً بـ:

```bash
node -e "console.log(require('crypto').randomBytes(24).toString('base64url'))"
```

ثم في **SQL Editor**:

```sql
ALTER ROLE khotwa_app WITH LOGIN PASSWORD '<STRONG_PASSWORD>';
```

> لا تستخدم دور `postgres` في `DATABASE_URL` للتطبيق: يمتلك `BYPASSRLS` فيتجاوز سياسات الأمان. خصصه فقط للـ migrations.
>
> `database/schema.sql` **لا** يحتوي كلمة مرور ثابتة؛ إعادة تشغيله لن تُعيد تعيين كلمة مرور `khotwa_app`. نفّذ `ALTER ROLE ...` أعلاه مرة واحدة فقط بعد إنشاء الدور.

## 5) املأ ملف `.env`

```bash
cp .env.example .env        # Windows: Copy-Item .env.example .env
```

عدّل هذه القيم:

```dotenv
NODE_ENV=development
APP_ORIGIN=http://localhost:5173

# اتصال مباشر (إن كان الـ host موجوداً في لوحة Supabase):
# DATABASE_URL=postgresql://khotwa_app:<STRONG_PASSWORD>@db.<PROJECT_REF>.supabase.co:5432/postgres

# connection pooler (موصى به، وهو ما يعمل مع مشروعنا):
DATABASE_URL=postgresql://khotwa_app.<PROJECT_REF>:<STRONG_PASSWORD>@aws-1-<REGION>.pooler.supabase.com:6543/postgres

# مثال مشروعنا (القيم الحقيقية في .env فقط):
# DATABASE_URL=postgresql://khotwa_app.otmyicvawvookoywukwv:<STRONG_PASSWORD>@aws-1-eu-west-1.pooler.supabase.com:6543/postgres

DB_SSL=true
DB_POOL_MAX=10

SESSION_SECRET=<32+ حرفاً عشوائياً>
PUBLIC_APP_URL=http://localhost:5173
VITE_API_URL=
VITE_DEV_API_URL=http://localhost:4000
```

ملاحظات:

- Supabase يرفض الاتصالات غير المشفّرة. الكود يفعّل SSL تلقائياً لأي host ينتهي بـ `supabase.com` / `supabase.co`، لكن ضبط `DB_SSL=true` صراحةً أوضح.
- شهادة الـ pooler موقّعة بـ CA خاص بـ Supabase غير موجود في مخزن شهادات Node؛ لذلك الكود يثبّت الجذر العام من `server/db/certs/supabase-root-2021.pem` ويبقي `rejectUnauthorized: true`. لا تستخدم `rejectUnauthorized: false`.
- مستخدم الـ pooler يجب أن يكون بصيغة `<role>.<PROJECT_REF>`؛ مستخدم `postgres` وحده يفشل بـ `no tenant identifier provided`.
- إذا كانت كلمة المرور تحتوي رموزاً خاصة (> # @ / :) يجب ترميزها URL-encode داخل الـ URI.
- `VITE_API_URL` يُترك فارغاً محلياً لأن Vite يعمل كـ proxy للـ `/api`؛ في الإنتاج ضع عنوان الـ API الفعلي.

## 6) تحقق من الاتصال

```bash
npm run supabase:check
```

سيطبع تقريراً: الاتصال، TLS (على الـ pooler يُقاس من جهة العميل لأن `pg_stat_ssl` يصف القفزة الداخلية)، وجود الجداول، تفعيل RLS، دور `khotwa_app`، صلاحيات واجهة Supabase العامة، واستعلام تجريبي داخل سياق RLS (`8 products` في مشروعنا). أي `[error]` يجعل الخروج برمز غير صفري.

## 7) شغّل الموقع

```bash
npm run dev:api     # الخادم على http://localhost:4000
npm run dev         # الواجهة على http://localhost:5173
```

يمكنك أيضاً التحقق سريعاً: `curl http://localhost:4000/api/health` → يجب أن يعيد `{"status":"ok","db":"postgres"}`.

---

## 8) حزمة `@supabase/server` (Supabase JS)

ثبّتّ الحزمة بالفعل، والمفتاحان الجديدان (`sb_publishable_...` / `sb_secret_...`) يعملان:

```bash
npm install @supabase/server     # تم
npm run supabase:api-check       # يتحقق من المفاتيح عبر PostgREST
```

- المتغيرات الأربعة `SUPABASE_URL` / `SUPABASE_PUBLISHABLE_KEY` / `SUPABASE_SECRET_KEY` / `SUPABASE_JWKS_URL` تُقرأ في `.env` (مستبعد من Git) وتُعرض في `.env.example` كقالب بالمفتاح السري وهمي.
- `server/lib/supabase.ts` يبني عملاء `@supabase/server/core` (`createAdminClient` للمهام الداخلية فقط، `createContextClient` للوصول المقيد بـ RLS) دون استخدام المفاتيح القديمة `anon`/`service_role`.
- نتيجة الفحص المتوقعة: `admin client OK` و`anon client محجوب (42501)` — أي أن تأمين `database/supabase-setup.sql` فعّال.
- **مهم:** هذه المفاتيح لا تُغني عن `DATABASE_URL`؛ الخادم لا يزال يستخدم `pg` لمنطق الطلبات. الانتقال الكامل إلى Supabase JS يتطلب نقل منطق `server/db/postgres.ts` إلى PostgREST/RPC.

---

## النشر على Vercel (أو منصة أخرى)

- أضف نفس المتغيرات في **Project → Settings → Environment Variables** (بدون `VITE_` للمتغيرات الحساسة).
- استخدم **pooler connection string** مع `DB_SSL=true` لتجنب استنفاد الاتصالات في serverless.
- `APP_ORIGIN` يجب أن يكون `https://...` في الإنتاج، و`SESSION_SECRET` إلزامي (≥32 حرفاً).
- الملف `vercel.json` الحالي يعيد توجيه كل المسارات إلى `index.html`، أي أن خادم Express لا يُستضاف عليه. إما:
  1. استضف الـ API منفرداً (Render / Railway / Fly / VPS) واضبط `VITE_API_URL` على عنوانه، أو
  2. أضف rewrite في `vercel.json` يوجّه `/api/*` إلى دالة الـ API قبل rewrite الخاص بـ SPA.

---

## استكشاف الأخطاء

| الخطأ | السبب | الحل |
|---|---|---|
| `no pg_hba.conf entry for host ... SSL off` | SSL معطّل | `DB_SSL=true` |
| `getaddrinfo ENOTFOUND db.<ref>.supabase.co` | الـ host المباشر غير موجود لهذا المشروع | استخدم connection string الخاص بالـ pooler من اللوحة |
| `self-signed certificate in certificate chain` | Node لا يعرف CA الخاص بـ Supabase | الكود يثبّت `server/db/certs/supabase-root-2021.pem`؛ لا تُعطّل التحقق |
| `no tenant identifier provided` | استخدمت `postgres` كاسم مستخدم pooler | استخدم `khotwa_app.<PROJECT_REF>` على منفذ 6543 |
| `tenant/user postgres.<ref> not found` | منطقة/بادئة pooler خاطئة | انسخ الـ URI الصحيح من لوحة Supabase (مثلاً `aws-1-eu-west-1`) |
| `password authentication failed` | كلمة مرور خاطئة/غير مرمّزة | أعد `ALTER ROLE ... PASSWORD` ورمّز الرموز الخاصة في URI |
| `permission denied for table ...` | دور خاطئ أو RLS | تأكد أن `DATABASE_URL` يستخدم `khotwa_app` وأن `schema.sql` طُبّق |
| `relation "invoice_seq" does not exist` | المخطط غير مكتمل | أعد تشغيل `database/schema.sql` |
| `operator does not exist: character varying = uuid` عند `v_top_products` | الربط كان يستخدم `orders.product_id = products.id`؛ العمود الأول يخزّن SKU كنص | استخدم النسخة المحدّثة: `orders.product_id = products.sku` |
| الطلبات تعمل لكن البيانات متاحة عبر anon key | لم يُطبّق تأمين PostgREST | شغّل `database/supabase-setup.sql` |

---

## ملخص الملفات المضافة/المعدّلة

- `database/supabase-setup.sql` — إلغاء صلاحيات واجهة Data API العامة.
- `server/scripts/supabase-check.ts` + `npm run supabase:check` — فحص جاهزية اتصال `pg`.
- `server/scripts/supabase-api-check.ts` + `npm run supabase:api-check` — فحص مفاتيح Supabase JS.
- `server/lib/supabase.ts` — عملاء `@supabase/server/core`.
- `server/config.ts` — تفعيل SSL تلقائياً لـ Supabase وتحميل متغيراته.
- `server/lib/pg-ssl.ts` + `server/db/certs/supabase-root-2021.pem` — تثبيت CA الخاص بـ Supabase مع إبقاء تحقق الشهادة مفعّلاً.
- `database/schema.sql` — سياسة `sys_products` وإزالة كلمة المرور الثابتة من الملف.
- `.env` / `.env.example` — القيم الحقيقية / القالب الآمن.
- `package.json` — الحزمة والسكربتات.
- `.agents/skills/supabase-server` — skill الخاص بـ `@supabase/server`.
