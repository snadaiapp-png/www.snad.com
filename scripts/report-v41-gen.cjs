/* SNAD — Commercial Acceptance Report V4.1 — FINAL VERSION CONSOLIDATION. */
const L = require("./report-v4-lib.cjs");
const {
  Document, Packer, Paragraph, TextRun, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, SectionType, TableOfContents,
  run, body, bodyRuns, h1, h2, bullet, buildCoverR1RTL, shot, table, tableTitle, P, AR, fs,
} = L;

const OUT = "/home/z/my-project/download/SANAD-Commercial-Acceptance-Report-V4.1.docx";
const pgSize = { width: 11906, height: 16838 };
const pgMargin = { top: 1440, bottom: 1440, left: 1417, right: 1701 };

function pageNumFooter() {
  return new Footer({
    children: [new Paragraph({
      alignment: AlignmentType.CENTER,
      children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, color: "888888", font: AR })],
    })],
  });
}
function pageHeader() {
  return new Header({
    children: [new Paragraph({
      bidirectional: true, alignment: AlignmentType.RIGHT,
      border: { bottom: { style: "single", size: 2, color: P.table.innerLine, space: 4 } },
      children: [run("SNAD — تقرير توحيد النسخة النهائية V4.1", { size: 16, color: "888888" })],
    })],
  });
}

const bodyChildren = [];

// ── 1. الملخص التنفيذي
bodyChildren.push(h1("1. الملخص التنفيذي"));
bodyChildren.push(body("نُفِّذ توجيه «التوحيد النهائي للنسخة V4.1» كاملًا محليًا: تثبيت الحالة المقاسة، حماية كل العمل السابق من الفقدان (حزمة Git Bundle آمنة + حزمة تقارير مستقلة)، مراجعة استمرارية وظائف V3.1 الثماني عشرة وإثبات غياب المفقود قبل استكماله، توحيد النسخة التجارية في التزام واحد، ثم حزمة القبول النهائي على النسخة الموحدة نفسها."));
bodyChildren.push(bodyRuns([
  run("النتيجة: ", { bold: true }),
  run("النسخة الموحدة ", {}),
  run("6dd4df0+", { bold: true, color: P.accent }),
  run(" على الفرع التجاري feat/commercial-launch-v3 تجتاز حزمة القبول كاملة: فحص الأنواع، وحدوية 91/91، رحلات API 48/48، E2E ‏64/64 (سطح مكتب + جوال)، بناء إنتاج 153 صفحة، ترحيل واستعادة على PostgreSQL 19 محلي معزول، عزل مستأجرين 51/51، والمدفوعات معطلة بأربع طبقات إثبات. التصنيف الرسمي: ", {}),
  run("UNIFIED COMMERCIAL RELEASE CANDIDATE — READY_FOR_STAGING_REVIEW", { bold: true, color: P.accent }),
  run(".", { bold: true }),
]));
bodyChildren.push(table(
  ["المؤشر", "القيمة"],
  [
    ["التصنيف النهائي", "UNIFIED COMMERCIAL RELEASE CANDIDATE — READY_FOR_STAGING_REVIEW"],
    ["PRODUCTION", "NO-GO"],
    ["PAYMENTS", "OFF (كود + واجهة + API + حوكمة اللوحة)"],
    ["الفرع التجاري", "feat/commercial-launch-v3 = main المحلي (محلي فقط، بلا دفع)"],
    ["حزمة الاسترجاع", "Git Bundle آمنة متحقق منها (خالية من الأسرار) + ZIP تقارير وصور"],
    ["وظائف V3.1 الثماني عشرة", "17 مُتحقق منها (منها 11 مُستكملة هذه الجلسة) + 1 مُقوّى"],
    ["ما يمنع الإنتاج", "بيانات المالك الحقيقية، دمج طلبات الدمج، تهيئة البريد، سر المدير الفعلي"],
  ],
  [30, 70]
));

// ── 2. الحالة المقاسة
bodyChildren.push(h1("2. تثبيت الحالة الفعلية (بدون افتراضات)"));
bodyChildren.push(bullet("الـ HEAD المُبلَّغ 546baa0 (تثبيت قبول V4.0 التجاري) مُتحقق منه في التاريخ — أب النسخة الحالية مباشرة."));
bodyChildren.push(bullet("الفرع التجاري feat/commercial-launch-v3 موجود محليًا @ 0af285c، وmain يسبقه التزامين دون أي انحراف (fast-forward فقط) — أي أن كل عمل V3/V4.0 محفوظ."));
bodyChildren.push(bullet("الـ HEAD السابق المُبلَّغ 03cd24a8… غير موجود في كامل مخزن الكائنات (56 التزامًا شاملًا الكائنات المعلقة) → سُجل REPORTED_UNVERIFIED بصدق."));
bodyChildren.push(bullet("ضوضاء إعادة التدوير (75 تغيير وضع ملفات بلا أي سطر محتوى) طُبِّعت، والـ stash الذي يحفظ .gitignore الأصلي (44 سطرًا) استُعيد وحُفظ."));
bodyChildren.push(bullet("وظائف السجل السابقة: تحقق كامل من مراجع Git والملاحظات المعلقة والنسخ المحلية قبل أي استكمال — لم يُفترض أن فقدان الفرع يعني فقدان الوظائف، ولم يُحذف أو يُستبدل أي عمل."));

// ── 3. حماية العمل
bodyChildren.push(h1("3. حماية العمل من الفقدان (قبل أي تعديل)"));
bodyChildren.push(body("فُحص كامل مخزن الكائنات (691 كائن blob) بحثًا عن أسرار قبل بناء الحزمة. النتائج: صفر رموز/مفاتيح؛ وثلاث ملاحظات صُنفت بصدق: كتلة env التاريخية تحمل رابط Supabase ببيانات اعتماد (خطر حقيقي في التاريخ المحلي فقط)، وملف .env.example المتتبع يحمل كلمة مرور قاعدة شبه حقيقية (موجودة أصلًا في فرع المالك البعيد)، وسطر مثالي placeholder في سكربت الترحيل (ليس سرًا)."));
bodyChildren.push(bullet("حزمة Git Bundle آمنة: بُنيت من مرآة مؤقتة بعد حذف كل مسارات env من كامل التاريخ وإخفاء بيانات .env.example في كل الالتزامات — تحقق 1:1 لشجرة كل المراجع (14 مرجعًا، صفر فروقات خارج المسارات المستبعدة)، فحص أسرار بعد التنظيف = صفر، واسترجاع مستقل من ملف الحزمة يُعيد الفروع الأربعة كاملة."));
bodyChildren.push(bullet("حزمة التقارير والصور والسجلات: ZIP مستقل (73 عنصرًا: 63 لقطة شاشة + 3 وثائق إطلاق + 4 تقارير بوابات + تقرير V4 بصيغتي PDF/DOCX + بيان تكامل) مع فحص سلامة وبصمة SHA256."));
bodyChildren.push(bullet("روابط التنزيل الفعلية في مجلد التسليم أدناه (قسم 9) — لا مسارات بيئة داخلية."));
bodyChildren.push(bullet("لا اعتماد على استمرارية بيئة التنفيذ المؤقتة: كل ما يلزم لاسترجاع العمل موجود في الحزم القابلة للتنزيل، ولم يُنفَّذ أي push أو merge دون تفويض."));

// ── 4. استمرارية V3.1
bodyChildren.push(h1("4. مراجعة استمرارية V3.1 — الوظائف الثماني عشرة"));
bodyChildren.push(body("الفحص بالتفتيش الكودي + بحث كامل التاريخ (كل المراجع والكائنات المعلقة) + تشغيل الاختبارات. لكل وظيفة مفقودة أُثبت الغياب (صفر نتائج في أي مرجع أو كائن) قبل استكمالها — ولم يُفترض العكس."));
bodyChildren.push(tableTitle("جدول 1: تصنيف الوظائف الثماني عشرة"));
bodyChildren.push(table(
  ["الوظيفة", "التصنيف النهائي", "الدليل"],
  [
    ["Atomic DocumentCounter", "مفقود → مُستكمل ومُتحقق", "عدّاد ذري DocCounter (UPDATE…increment) + ترحيل backfill يحفظ تسلسل الأرقام"],
    ["Concurrent Number Allocation", "مفقود → مُستكمل ومُتحقق", "إثبات: 96 تخصيصًا متوازيًا (24×4) — صفر تكرار وتتابع كامل"],
    ["Rate Limiting", "جزئي → مُستكمل ومُتحقق", "مُحدِّد مشترك: تسجيل دخول (فشل فقط: 10/15د IP + 5/15د بريد) وتسجيل (20/س IP)"],
    ["Session Revocation", "موجود ومُتحقق", "خروج + revoke_sessions إداري + إبطال عند تعليق المستأجر/المستخدم"],
    ["Session Idle Timeout", "مفقود → مُستكمل ومُتحقق", "lastSeenAt + سياسة 60 دقيقة خمول (وحدوية) — الجلسة الخاملة تُلغى"],
    ["Session Retention", "مفقود → مُستكمل ومُتحقق", "تنظيف جلسات منتهية/خاملة أقدم من 30 يومًا عند الدخول/التسجيل"],
    ["Ticket SLA", "مفقود → مُستكمل ومُتحقق", "مواعيد أول رد/حل حسب الأولوية (URGENT 2س/8س … LOW 72س/168س) + backfill"],
    ["Ticket Escalation", "مفقود → مُستكمل ومُتحقق", "escalatedAt تُثبت مرة واحدة عند تجاوز موعد الحل للتذاكر المفتوحة؛ إعادة الفتح تصفّر النافذة"],
    ["Ticket Lifecycle", "موجود ومُتحقق", "OPEN→PENDING→RESOLVED→CLOSED + تعيين/إعادة فتح (رحلات API)"],
    ["Supplier RFQ", "موجود ومُتحقق", "طلبات SN-Q → تحويل QT → اعتماد → إرسال → طباعة موقعة (رحلة كاملة)"],
    ["RFQ Feature Flag", "مفقود → مُستكمل ومُتحقق", "rfqEnabled: مفتاح بلوحة الإدارة + بوابة API (403) + إخفاء زر الطلب بالواجهة"],
    ["Self-hosted Cairo Fonts", "مفقود → مُستكمل ومُتحقق", "Cairo متغير woff2 ×3 مستضافة محليًا (بدون CDN) — E2E يؤكد عدم طلب أي خط خارجي"],
    ["Standalone Static Assets", "موجود ومُتحقق", "أصول كاملة في public/ تُخدم من التطبيق نفسه"],
    ["CRM Acceptance Journeys", "موجود ومُتحقق", "الرحلات الثماني ناجحة (أدلة V4.0 + إعادة تشغيل 48/48)"],
    ["SEO JSON-LD", "مفقود → مُستكمل ومُتحقق", "Organization+WebSite (الرئيسية)، ItemList (المتجر)، Product+Offer بسعر حقيقي، Article (CMS)"],
    ["Canonical URLs", "جزئي → مُستكمل ومُتحقق", "canonical للرئيسية والمتجر وصفحة المنتج إضافة لصفحات CMS"],
    ["Accessibility Tests", "جزئي → مُقوّى", "اختبار تباين WCAG قائم + E2E جديد: معالم الصفحة وأسماء الوصول وخط محلي"],
    ["Backup and Restore Tools", "موجود ومُتحقق", "نسخ منطقي → قاعدة جديدة → ترحيلات → استعادة → سلامة (PASS 1186/1186)"],
  ],
  [22, 26, 52]
));

// ── 5. توحيد النسخة
bodyChildren.push(h1("5. توحيد النسخة التجارية"));
bodyChildren.push(bullet("التزام موحد واحد يجمع كل نتائج V4.0 التجارية والبصرية + استكمالات V4.1 — الفرع التجاري انتقل fast-forward إليه دون أي فقدان."));
bodyChildren.push(bullet("ترحيل جديد 20251224000000_v41_consolidation: جدول DocCounter + lastSeenAt للجلسات + حقول SLA + backfills يحفظ الاستمرارية — مُطبق بنجاح على PostgreSQL 19 محلي معزول (3 ترحيلات كاملة)."));
bodyChildren.push(bullet("البيانات الاصطناعية أُعيد بذرها على المخطط النهائي (3 مستأجرين، 12 منتجًا، 12 عدّادًا) — واستعادة كاملة 1:1 (1186/1186 صفًا، صفر يتيمة FK، السجلات المفتاحية سليمة)."));
bodyChildren.push(bullet("عزل المستأجرين: 51/51 جدول تطبيقي مفعّل عليه RLS بالرفض الافتراضي (الاستثناء الوحيد دفتر _prisma_migrations الداخلي)."));
bodyChildren.push(bullet("توافق مسار PostgreSQL: provider=postgresql + directUrl مُتحقق طرفًا لطرف على قاعدة محلية — دون لمس أي قاعدة إنتاج أو تعديل حماية GitHub أو دمج أي طلب دمج."));

// ── 6. القبول النهائي
bodyChildren.push(h1("6. حزمة القبول النهائي على النسخة الموحدة"));
bodyChildren.push(tableTitle("جدول 2: نتائج القبول المقاسة (النسخة الموحدة)"));
bodyChildren.push(table(
  ["الفحص", "النتيجة", "ملاحظات"],
  [
    ["HEAD الكامل", "6dd4df0+ (فرع تجاري = main محلي)", "نسخة مرشحة موحدة"],
    ["إصدار PostgreSQL", "19.0 محلي معزول", "المسار الرسمي postgresql://"],
    ["Typecheck", "PASS (exit 0)", "خطأ واحد (enum تدقيق) اكتُشف وأُصلح أثناء الجلسة"],
    ["Lint", "PASS (exit 0)", "تحذيران سابقان غير مانعان"],
    ["Unit Tests", "PASS 91/91", "شاملًا 13 اختبار V4.1 جديد"],
    ["API Journeys", "PASS 48/48", "على نسخة الإنتاج؛ تشمل تأكيدات PAYMENTS=OFF وعزل المستأجرين"],
    ["E2E سطح المكتب", "PASS 32/32 (exit 0)", "شاملًا 4 اختبارات V4.1 (معالم/JSON-LD/خط محلي)"],
    ["E2E الجوال", "PASS 32/32 (exit 0)", "محاكاة iPhone 13 — الإجمالي 64/64 بلا أي flaky"],
    ["Production Build", "PASS — 153 صفحة ثابتة", "بلا أخطاء"],
    ["Backup/Restore", "PASS — 1186/1186", "صفر يتيمة FK + سجلات مفتاحية + 12 عدّادًا"],
    ["Payment Disabled", "OFF مؤكد ×4", "حارس الكود + AWAITING_OFFLINE + البوابات NOT_CONNECTED + قفل حوكمة اللوحة"],
    ["استمرارية التغطية", "91 ≥ 78 (V4.0) + 13 جديد؛ 64 ≥ 55 + 9 جديد", "لا فقدان أي تغطية وظيفية سابقة"],
  ],
  [22, 30, 48]
));
bodyChildren.push(h2("6.1 عيوب اكتشفها القبول نفسه وأُصلحت فورًا (دليل أن الحزمة تعمل)"));
bodyChildren.push(table(
  ["العيب", "كيف اكتُشف", "الإصلاح والتحقق"],
  [
    ["مُحدِّد تسجيل الدخول كان يحصي كل المحاولات", "فشل 12 اختبار E2E (المجموعة تسجل دخول 15+ مرة)", "سياسة «الإغلاق عند الفشل فقط» — تُحصى المحاولات الفاشلة حصرًا؛ تحقق حي 200→401→200 + اختبار وحدوي"],
    ["صفحة الهبوط بلا معلم main", "اختبار V4.1 الجديد للمعالم", "أُضيف <main> للصفحة العامة وتحقق E2E"],
    ["ترتيب تنظيف البذرة مع قيد DocCounter", "فشل إعادة البذر (RESTRICT)", "إضافة حذف العدادات ضمن معاملة البذرة وإعادة التحقق"],
    ["تلويث بيانات اختبار التنبيهات", "اختبارات متكررة دفنت الإشعار المزروع", "الجولة النهائية بالترتيب القانوني: بذرة → API → E2E"],
  ],
  [28, 32, 40]
));
bodyChildren.push(...shot("home-ar-desktop.png", "الصورة 1: الصفحة الرئيسية (عربي RTL) على النسخة الموحدة — معلم main والخط المحلي", 560));
bodyChildren.push(...shot("store-ar-desktop.png", "الصورة 2: المتجر — ItemList JSON-LD وخط Cairo المستضاف محليًا", 560));
bodyChildren.push(...shot("admin-home-desktop.png", "الصورة 3: لوحة التحكم — مركز الإدارة على النسخة الموحدة", 560));
bodyChildren.push(...shot("ticket-detail-desktop.png", "الصورة 4: تفاصيل تذكرة مع SLA والتصعيد (إضافة V4.1)", 560));

// ── 7. متطلبات المالك
bodyChildren.push(h1("7. متطلبات المالك (قائمة واحدة مختصرة)"));
bodyChildren.push(body("لا تُطلب أسرار داخل المحادثة — عبر قناة آمنة فقط. التفاصيل الكاملة في docs/commercial-launch/11-OWNER-DECISIONS.md:"));
bodyChildren.push(tableTitle("جدول 3: المطلوب من المالك"));
bodyChildren.push(table(
  ["الفئة", "المطلوب بالتحديد", "طريقة التزويد"],
  [
    ["بيانات المنشأة", "الاسم القانوني، السجل التجاري، الرقم الضريبي، العنوان", "نص داخل المحادثة (ليس سرًا)"],
    ["المنتجات والأسعار", "كتالوج حقيقي بالأسعار والصور وتحديد ما هو عرض سعر فقط", "جدول + صور عبر الرفع"],
    ["السياسات التجارية", "الشروط والضمان والإرجاع والشحن (نسخة v1 مسجلة)", "وثيقة نصية"],
    ["وسائل التواصل", "هاتف رسمي، واتساب أعمال، بريد، روابط اجتماعية", "داخل المحادثة (ليست سرًا)"],
    ["الاستضافة والنطاق", "مزود التجهيز/الإنتاج وربط www.snad.com", "قرار + وصول"],
    ["الخدمات الخارجية", "SMTP (مزود + مفاتيح)؛ بوابات الدفع تظل OFF بقرار حوكمة", "مفاتيح عبر قناة آمنة فقط"],
    ["التفويضات", "خطة الدمج (#4→#6→#5→#1)، سر المدير، النشر على التجهيز، وتفويض الدفع اللاحق للفرع الموحد + تدوير كلمة مرور قاعدة المثال", "قرار صريح + أسرار بالقناة الآمنة"],
  ],
  [18, 52, 30]
));

// ── 8. خطة الاعتماد
bodyChildren.push(h1("8. خطة اعتماد النسخة الموحدة (بعد التفويض)"));
bodyChildren.push(bullet("الخطوة 1 — استرجاع النسخة من الحزمة في أي بيئة (git clone من ملف الـ Bundle) والتحقق من البصمة."));
bodyChildren.push(bullet("الخطوة 2 — المالك يزود جدول 3 ويؤكد خطة الدمج؛ تنظيف تاريخ المستودع البعيد وتدوير كلمة مرور قاعدة المثال قبل أول دفع."));
bodyChildren.push(bullet("الخطوة 3 — دمج الطلبات #4 → #6 → #5 → #1 (بحل تعارض ci.yml بدمج مهمة PostgreSQL داخل أساس CI الجديد) ثم إعادة أساس الفرع التجاري على main المتكامل."));
bodyChildren.push(bullet("الخطوة 4 — رفع البيانات الحقيقية عبر لوحة التحكم فقط (منتجات، أسعار، وسائط، سياسات، تواصل) مع التحقق من الانعكاس."));
bodyChildren.push(bullet("الخطوة 5 — سر المدير عبر القناة الآمنة → bootstrap-admin على التجهيز؛ ثم تهيئة SMTP وتأكيد التسليم."));
bodyChildren.push(bullet("الخطوة 6 — إعادة حزمة القبول نفسها على التجهيز (نفس العتبة: صفر أخطاء) ثم مراجعة المالك النهائية."));
bodyChildren.push(bullet("الخطوة 7 — قرار الإنتاج يبقى NO-GO حتى اعتماد صريح كتابي؛ وتفعيل بوابات الدفع قرار مستقل منفصل."));

// ── 9. المرفقات
bodyChildren.push(h1("9. المرفقات وروابط التنزيل الفعلية"));
bodyChildren.push(table(
  ["#", "المخرَج", "الملف"],
  [
    ["1", "تقرير القبول التجاري V4.1 (PDF)", "SANAD-Commercial-Acceptance-Report-V4.1.pdf"],
    ["2", "تقرير القبول التجاري V4.1 (DOCX)", "SANAD-Commercial-Acceptance-Report-V4.1.docx"],
    ["3", "جميع صور الموقع ولوحة التحكم (ZIP)", "SANAD-V4.1-reports-screenshots-2026-12-24.zip (مُحدَّث بعد التوحيد)"],
    ["4", "قائمة متطلبات المالك", "OWNER-REQUIREMENTS-V4.1.md + وثيقة 11"],
    ["5", "سجل الاختبارات الفعلي", "TEST-LOG-V4.1.md"],
    ["6", "حزمة Git Bundle الآمنة", "SANAD-V4.1-git-bundle-2026-12-24.bundle (+ .sha256)"],
    ["7", "خطة اعتماد النسخة الموحدة", "UNIFIED-RELEASE-ADOPTION-PLAN-V4.1.md + وثيقة 14"],
  ],
  [8, 42, 50]
));
bodyChildren.push(body("منهجية: كل أرقام هذا التقرير من قياسات فعلية منفذة في هذه الجلسة (مستودع حقيقي، قاعدة PostgreSQL حقيقية، خادم إنتاج حقيقي، متصفح آلي حقيقي). كل البيانات اصطناعية في بيئة معزولة، ولا اتصال بأي نظام حقيقي، ولا بيانات اعتماد حقيقية، ولا دفع أو دمج. القياس وحده هو الدليل — عدد الاختبارات لا يُستخدم معيارًا وحيدًا، بل التغطية الوظيفية الكاملة الموثقة أعلاه."));

/* ══════════════ DOCUMENT ══════════════ */
const doc = new Document({
  styles: {
    default: {
      document: { run: { font: AR, size: 22, color: P.body }, paragraph: { spacing: { line: 312 } } },
      heading1: { run: { font: AR, size: 32, bold: true, color: P.primary }, paragraph: { spacing: { before: 360, after: 160, line: 380 }, outlineLevel: 0 } },
      heading2: { run: { font: AR, size: 26, bold: true, color: P.primary }, paragraph: { spacing: { before: 240, after: 120, line: 340 }, outlineLevel: 1 } },
    },
  },
  sections: [
    {
      properties: { page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: buildCoverR1RTL({
        englishLabel: "SANAD WEBSITE — FINAL VERSION CONSOLIDATION V4.1",
        title: "تقرير توحيد النسخة النهائية — موقع سند",
        subtitle: "www.snad.com — حماية العمل، استمرارية الوظائف، توحيد النسخة، والقبول النهائي",
        metaLines: [
          "التصنيف النهائي: UNIFIED COMMERCIAL RELEASE CANDIDATE — READY_FOR_STAGING_REVIEW",
          "PRODUCTION = NO-GO    |    PAYMENTS = OFF    |    NO UNAUTHORIZED MERGE",
          "الفرع: feat/commercial-launch-v3 (موحّد، محلي فقط، بلا دفع)",
          "بيئة القبول: PostgreSQL 19.0 محلي معزول + نسخة إنتاج",
          "التاريخ: 24 ديسمبر 2026",
        ],
        footerLeft: "SNAD Final Version Consolidation — V4.1",
        footerRight: "تقرير للمالك — أدلة مصورة ونتائج مقاسة",
      }),
    },
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } },
      },
      footers: { default: pageNumFooter() },
      children: [
        new Paragraph({
          bidirectional: true, alignment: AlignmentType.CENTER, spacing: { before: 480, after: 360 },
          children: [new TextRun({ text: "المحتويات", bold: true, size: 32, rightToLeft: true, font: AR, color: P.primary })],
        }),
        new TableOfContents("Table of Contents", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({
          bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { before: 200 },
          children: [run("ملاحظة: هذا الفهرس مُولَّد بحقول آلية. بعد أي تعديل، انقر بزر الفأرة الأيمن على الفهرس واختر «تحديث الحقل» لتحديث أرقام الصفحات.", { italics: true, size: 18, color: "888888" })],
        }),
      ],
    },
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: { default: pageHeader() },
      footers: { default: pageNumFooter() },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then(buf => {
  fs.writeFileSync(OUT, buf);
  console.log("WROTE " + OUT + " (" + buf.length + " bytes)");
});
