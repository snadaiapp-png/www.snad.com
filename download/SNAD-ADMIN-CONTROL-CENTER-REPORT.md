# SNAD — ADMIN CONTROL CENTER: تقرير التنفيذ النهائي والأدلة

**التاريخ:** 2026-12-20 · **البيئة:** Development only · **الحوكمة طوال التنفيذ:** `G1=HOLD` · `PRODUCTION=NO-GO` · `PAYMENTS=OFF`

---

## 1. Repository

| البند | القيمة |
|---|---|
| Starting branch / SHA | `main` / `3854baf` |
| Final branch / SHA | `main` / `c5dfed7` |
| Application | `apps/web` — Next.js 15.5 + React 19 + Prisma 6 (SQLite dev) + Tailwind |
| Architecture | حُفظت كما هي: جلسات scrypt، RBAC على الخادم، AuditLog، Prisma db push (forward-only)، نظام التصميم الحالي — لم يُبنَ أي نظام موازٍ |

---

## 2. Admin Modules — `Module | Status | Evidence`

| Module | Status | Evidence |
|---|---|---|
| /admin Dashboard | **IMPLEMENTED + VERIFIED** | Browser: KPIs + أعلام الحوكمة + سجل تدقيق تظهر؛ `GET /api/v1/admin/overview` 200 (لقطات `05b-admin-dashboard-loaded.png`) |
| Admin Account (snad.ai.app@gmail.com = Super Admin) | **IMPLEMENTED + VERIFIED** | `npm run db:bootstrap-admin` أنشأ الحساب عبر ENV فقط؛ تشغيل ثانٍ: "Account verified (no duplicate)"; hash scrypt في DB; تسجيل دخول فعلي 200 → redirect /admin |
| Login/Logout/Session mgmt | **IMPLEMENTED + VERIFIED** | `POST /auth/login` 200; `POST /auth/logout` → الجلسة محذوفة (me → 401)؛ تغيير كلمة المرور عبر `PATCH /auth/me` (يتطلب الحالية) مُختبَر فعليًا |
| Content Management (CMS) | **IMPLEMENTED + VERIFIED** | CRUD صفحات/أقسام، Duplicate/Hide/Reorder/Publish/Unpublish; E2E: نشر صفحة terms → `/p/terms` عامة HTTP 200 |
| Rich Text Editor | **IMPLEMENTED + VERIFIED** | محرر RTL/LTR (عناوين، عريض/مائل، قوائم، روابط، محاذاة، تراجع/إعادة) + تعقيم خادمي إجباري (40 اختبارًا) |
| Draft → Preview → Publish | **IMPLEMENTED + VERIFIED** | مسودة غير منشورة → `/p/terms` HTTP 404 للعامة (مُختبَر قبل النشر)؛ معاينة `/preview/[slug]` للمحرر فقط؛ Save ≠ Publish |
| Media Library | **IMPLEMENTED + VERIFIED** | رفع PNG فعلي → 201؛ `.php` → 415؛ PNG مزوّر → 415؛ حذف ملف مستخدم → **409 MEDIA_IN_USE** مع المراجع؛ عرض عبر `/api/v1/media/[id]/raw` |
| Branding & Logo | **IMPLEMENTED + VERIFIED** | رفع شعار → تعيينه في `branding.logo.main` → الموقع العام/الإدارة يعرضه من DB (`src="/api/v1/media/…/raw"` في الترويسة والتذييل والسايدبار) — لقطة `13-admin-branding.png` |
| Contact Information | **IMPLEMENTED + VERIFIED** | `Admin → Settings → Contact`; البريد الافتراضي `snad.ai.app@gmail.com` يُقرأ من الإعدادات في صفحة التواصل والتذييل |
| Email Integration | **IMPLEMENTED + VERIFIED** | نموذج التواصل → تخزين دائم → إشعار لبريد الإدارة → إقرار للزائر؛ دفتر `EmailDelivery` يظهر في الإدارة؛ Test Send بدون SMTP → **PENDING صادقة** (لا نجاح وهمي)؛ Credentials في ENV فقط |
| Email Templates | **IMPLEMENTED + VERIFIED** | `contact_admin`/`contact_ack` قابلة للتحرير (تعقيم HTML) + معاينة/تفعيل؛ محفوظة في DB |
| Contact Messages Inbox | **IMPLEMENTED + VERIFIED** | بحث/فلترة/تحديد مقروءة/معالجة/أرشفة/إعادة إرسال/رد — SALES → PATCH رسالة = 403 |
| Social Links | **IMPLEMENTED + VERIFIED** | 5 روابط تظهر في تذييل الموقع العام (لقطة 01/02)؛ إضافة/تعطيل/ترتيب من الإدارة |
| Social API Connectors | **IMPLEMENTED (CONNECTORS) / EXTERNAL TEST BLOCKED** | الحالة صادقة محسوبة من ENV: **NOT CONNECTED** للجميع؛ نشر فعلي بلا اعتمادات → `BLOCKED_NO_CREDENTIALS` مع أسماء المتغيرات المطلوبة — لا وصول مزيّف |
| Pricing Management | **IMPLEMENTED + VERIFIED** | 3 خطط (799/1,150/2,050 SAR) من DB؛ خصم/ضريبة/إجمالي محسوبة خادميًا (918.85/1,322.5/2,357.5)؛ تغيير 799→999 انعكس على الموقع فورًا ثم استُرجع |
| Price Security | **IMPLEMENTED + VERIFIED** | checkout يأخذ السعر من DB فقط؛ عميل أرسل `total: 0.001` → الخادم حسب **4,347 SAR** (2×1890×1.15) |
| SEO Control | **IMPLEMENTED + VERIFIED** | SEO عام (title/description/OG) يقرأه `generateMetadata` من DB؛ لكل صفحة حقول SEO/OG + canonical عبر `/p/[slug]` |
| Users | **IMPLEMENTED + VERIFIED** | إنشاء SITE_EDITOR من الإدارة (كلمة مرور ≥10)؛ suspend/activate/revoke sessions |
| Roles & Permissions | **IMPLEMENTED + VERIFIED** | مصفوفة 53 صلاحية × 6 أدوار معروضة؛ الأدوار تُفحص على الخادم في كل API وكل صفحة |
| Audit Log | **IMPLEMENTED + VERIFIED** | LOGIN/CREATE/UPDATE/STATUS_CHANGE/SECURITY/SYSTEM مسجلة بـ Actor/Entity/IP/meta — عينة حقيقية في §الاختبارات |
| Version History & Restore | **IMPLEMENTED + VERIFIED** | استعادة إعدادات الهوية + استعادة الصفحة تنشئ **نسخة جديدة**؛ تاريخ الأسعار: `[3:799, 2:999, 1:799]` (append-only) |

---

## 3. Tests — `Test | Command | Result | Evidence`

| Test | Command | Result | Evidence |
|---|---|---|---|
| Unit (passwords/permissions/scoring/totals/i18n) | `npx vitest run` | **PASS** | 18 passed |
| Unit (XSS sanitizer / pricing / media / social honesty / settings) | `npx vitest run` | **PASS** | 22 passed — الإجمالي **40/40** |
| Typecheck | `npx tsc --noEmit` | **PASS** | exit 0 |
| Lint | `npx next lint` | **PASS** (تحذيران pre-existing: خط مخصص + deps) | لا أخطاء |
| Build | `npm run build` | **PASS** | ✓ Compiled successfully |
| Anonymous → Admin API | curl | **PASS (DENIED)** | `HTTP 401 UNAUTHENTICATED` |
| Anonymous → /admin page | curl | **PASS (DENIED)** | `307 → /login?next=/admin` |
| SALES → Pricing POST | curl | **PASS (DENIED)** | `403 FORBIDDEN:pricing.manage` |
| SALES → CMS POST | curl | **PASS (DENIED)** | `403 FORBIDDEN:content.manage` |
| SALES → Message PATCH (IDOR) | curl | **PASS (DENIED)** | `403 FORBIDDEN:contacts.manage` |
| SALES → /admin page | curl | **PASS (DENIED)** | `307 → /dashboard` |
| **SITE_EDITOR → Pricing PATCH** (اختبار الأمر الحرفي) | curl | **PASS (DENIED)** | `403 FORBIDDEN:pricing.manage` |
| SITE_EDITOR → /admin/pricing (صفحة) | Playwright | **PASS (DENIED)** | `→ /admin?denied=pricing.view`؛ السايدبار يخفي الأسعار والمؤسسات |
| XSS end-to-end (حفظ عبر API) | curl + DB inspect | **PASS** | الخزّن: `<p>نص سليم</p>x</a>` — سكربت/onerror/javascript: مُزالة |
| Upload: `.php` | curl | **PASS (BLOCKED)** | `415 UNSUPPORTED_TYPE` |
| Upload: PNG مزيّر (8 bytes) | curl | **PASS (BLOCKED)** | `415` (sniffing) |
| Upload: PNG حقيقي | curl | **PASS** | `201`, عرض `200 image/png` |
| Delete-protection | curl | **PASS (BLOCKED)** | `409 MEDIA_IN_USE` + قائمة المراجع |
| Price tampering | curl | **PASS (DEFENDED)** | العميل: total=0.001 → الخادم: **4347 SAR** |
| Contact form E2E | curl | **PASS** | رسالة NEW في الصندوق + دفتران (إشعار الإدارة + إقرار) → `snad.ai.app@gmail.com` |
| Social publish بلا اعتمادات | curl | **PASS (BLOCKED صادق)** | `BLOCKED_NO_CREDENTIALS: missing credentials: SOCIAL_X_API_KEY…` |
| Bootstrap idempotency | npm script ×2 | **PASS** | لا تكرار للحساب |
| Browser verification (21 سيناريو، سطح + لوحات + موبايل) | `node scripts/browser-verify.mjs` | **PASS** | **NONE** — لا console errors، لا page errors، لا HTTP ≥400 |
| Responsive | Playwright 390×844 | **PASS** | لقطات موبايل + drawer سايدبار |

**ملاحظة صادقة:** الاختبارات الخارجية الفعلية (SMTP إرسال حقيقي، OAuth للمنصات الاجتماعية) = **BLOCKED** لغياب الاعتمادات — البنية كاملة والتصنيف ظاهر في الواجهة، والرسائل لا تُفقد (تُخزَّن وتُسمّى PENDING).

---

## 4. Integrations — `Provider | Status | Authentication | Evidence | Blocker`

| Provider | Status | Authentication | Evidence | Blocker |
|---|---|---|---|---|
| Email (SMTP → snad.ai.app@gmail.com) | ARCHITECTURE COMPLETE — **BLOCKED (external)** | SMTP_HOST/PORT/USER/PASS من ENV (App Password لـ Gmail) | `Admin → Email` يعرض الحالة + آخر خطأ مُقنَّع؛ Test Send → PENDING | يلزم: App Password من myaccount.google.com/apppasswords ثم ملء `.env` |
| Instagram / X / TikTok / LinkedIn / YouTube | ARCHITECTURE COMPLETE — **NOT CONNECTED / BLOCKED (external)** | OAuth/API official فقط عبر `SOCIAL_*` env — لا تخزين ولا scraping | كل Connector يعرض المانع والمتغيرات المطلوبة | يلزم: developer apps + tokens رسمية لكل منصة |

---

## 5. Security

| Area | Result |
|---|---|
| Authentication | scrypt hashing + جلسات httpOnly + انتهاء صلاحية + حذف عند logout + revoke — مُختبَر |
| Authorization | كل API وكل صفحة إدارية مُصْوّلة (grep: **صفر** مسارات admin بدون `requirePermission`) |
| RBAC | Super Admin ≠ كل شيء تلقائيًا للبقية؛ SITE_EDITOR بلا pricing/users/platform — 403 فعلي |
| Tenant isolation | admin users API يرفض تعديل مستخدمي المؤسسات (`TENANT_USER_USE_TENANT_CONSOLE`)؛ مسارات المؤسسات على حواجزها |
| XSS | تعقيم خادمي لكل rich-text/HTML (قائمة بيضاء) + SVG — 12 اختبار هجوم مرفوض |
| Upload Security | MIME sniffing + حد 5MB + تعقيم SVG + منع PHP/HTML — 415 فعلي |
| Price Tampering | الخادم مصدر السعر الوحيد — دفاع مُثبت بطلب حقيقي |
| Secret Handling | لا كلمات مرور/توكنز في الكود أو Git؛ bootstrap عبر ENV فقط؛ لا secrets في الردود أو السجلات (masking للأخطاء) |
| Audit | غير قابل للتعديل من الواجهة — append-only عبر `AuditLog` و`EntityVersion` |

---

## 6. Browser Verification — `Route | Workflow | Result | Evidence`

| Route | Workflow | Result | Evidence (download/admin-evidence/) |
|---|---|---|---|
| `/` | Landing: أسعار DB + تواصل + روابط اجتماعية + شعار DB | PASS | `02-landing-pricing.png` |
| `/p/about` | صفحة CMS منشورة للعامة | PASS | `04-public-cms.png` |
| `/p/terms` (مسودة→منشورة) | حماية المسودة ثم النشر | PASS (404 ثم 200) | سجل الاختبار |
| `/admin` | تسجيل دخول Super Admin → Dashboard | PASS | `05b-admin-dashboard-loaded.png` |
| `/admin/content` | قائمة/محرر/أقسام/نشر | PASS | `07-admin-content-editor.png` |
| `/admin/media` | مكتبة الوسائط | PASS | سجل الاختبار |
| `/admin/pricing` | الخطط من DB + مصدرها | PASS | `09-admin-pricing.png` |
| `/admin/messages` | صندوق الرسائل | PASS | سجل الاختبار |
| `/admin/email` | حالة البريد + القوالب + دفتر التسليم | PASS | `11-admin-email.png` |
| `/admin/social` | روابط + Connectors صادقة + Composer | PASS | `12-admin-social.png` |
| `/admin/settings/branding` | الشعار من DB | PASS | `13-admin-branding.png` |
| `/admin/users` `/admin/roles` `/admin/audit` `/admin/tenants` | إدارة المنصة | PASS | سجل الاختبار (مصفوفة 53×6) |
| `/admin` (محرر) | حرمان دقيق: sidebar مخفي + redirect `?denied=` | PASS | سجل الاختبار |
| Mobile 390px | Landing + Admin متجاوبان RTL | PASS | `21-mobile-admin.png` |

**Console/Network:** صفر أخطاء في الجولة النهائية عبر كل المسارات أعلاه.

---

## 7. Remaining Blockers (صريحة، بلا إخفاء)

1. **SMTP الإرسال الحقيقي — BLOCKED (خارجي):** يلزم App Password من صاحب البريد `snad.ai.app@gmail.com` وتعيين `SMTP_HOST/PORT/USER/PASS` في `.env` ثم أعد `Test Send`. البنية والقوالب والدفتر جاهزة وكل رسالة محفوظة حتى نجاح الإرسال.
2. **Social APIs — BLOCKED (خارجي):** يلزم إنشاء تطبيقات مطور رسمية وإصدار OAuth tokens لكل منصة عبر متغيرات `SOCIAL_*` المعلَنة في الواجهة. Composer والسجل والتصنيفات صادقة ومكتملة.
3. **الإنتاج:** `G1=HOLD` و`PRODUCTION=NO-GO` و`PAYMENTS=OFF` باقية كما أمر التكليف — لم يُلمس أي Production أو مدفوعات.

**بيانات التطوير:** حساب Super Admin جُرِّب بكلمة مرور عشوائية عبر ENV ثم حُذف ملفها المؤقت — شغّل `npm run db:bootstrap-admin` مع سرّك لتعيين/تأكيد كلمة مرورك (أو `SANAD_INITIAL_ADMIN_RESET=1` لإعادة التعيين).

---

## 8. Final Classification

# `COMPLETE + VERIFIED`

(لنطاق مركز التحكم الإداري المُكَلَّف — على بيئة التطوير، مع بنود خارجية مصنفة BLOCKED بالدليل)
