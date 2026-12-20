// SNAD — Final Acceptance Report (docx, Arabic RTL, cover recipe R1 + DM-1)
const { createRequire } = require('node:module');
const require2 = createRequire('/home/z/.npm-global/lib/node_modules/');
const {
  Document, Packer, Paragraph, TextRun, Table, TableRow, TableCell,
  HeadingLevel, AlignmentType, BorderStyle, WidthType, ShadingType,
  TableLayoutType, PageBreak, Footer, PageNumber, NumberFormat, VerticalAlign,
} = require2('docx');
const fs = require('node:fs');

const P = {
  bg: '162235', accent: '37DCF2',
  cover: { titleColor: 'FFFFFF', subtitleColor: 'B0B8C0', metaColor: '90989F', footerColor: '687078' },
  table: { headerBg: '1B6B7A', headerText: 'FFFFFF', accentLine: '1B6B7A', innerLine: 'C8DDE2', surface: 'EDF3F5' },
};
const NB = { style: BorderStyle.NONE, size: 0, color: 'FFFFFF' };
const noBorders = { top: NB, bottom: NB, left: NB, right: NB };
const allNoBorders = { top: NB, bottom: NB, left: NB, right: NB, insideHorizontal: NB, insideVertical: NB };

const AR = { ascii: 'Arial', cs: 'Arial', eastAsia: 'Arial' };
const ar = (text, opts = {}) => new TextRun({ text, font: AR, rightToLeft: true, size: 22, ...opts });

const PASSES = 0;

function arPara(text, opts = {}) {
  return new Paragraph({
    bidirectional: true, alignment: AlignmentType.JUSTIFIED,
    spacing: { line: 312, after: 120 },
    children: [ar(text, opts)],
  });
}
function bullet(text) {
  return new Paragraph({
    bidirectional: true, alignment: AlignmentType.RIGHT,
    spacing: { line: 312, after: 60 }, indent: { right: 400 },
    children: [ar('• ' + text)],
  });
}
function heading(text, level) {
  return new Paragraph({
    bidirectional: true, alignment: AlignmentType.RIGHT,
    heading: level, spacing: { before: 240, after: 160, line: 312 },
    children: [ar(text, { bold: true, size: level === HeadingLevel.HEADING_1 ? 32 : 26 })],
  });
}

const thin = { style: BorderStyle.SINGLE, size: 4, color: P.table.innerLine };
const tableBorders = { top: thin, bottom: thin, left: thin, right: thin, insideHorizontal: thin, insideVertical: thin };

function cell(text, opts = {}) {
  const { header = false, w, align = AlignmentType.RIGHT, tone } = opts;
  const fill = header ? P.table.headerBg : (tone ? P.table.surface : undefined);
  return new TableCell({
    verticalAlign: VerticalAlign.CENTER,
    shading: fill ? { type: ShadingType.CLEAR, fill } : undefined,
    margins: { top: 80, bottom: 80, left: 120, right: 120 },
    width: w ? { size: w, type: WidthType.PERCENTAGE } : undefined,
    children: [new Paragraph({
      bidirectional: true, alignment: align, spacing: { line: 276 },
      children: [ar(text, { bold: header, size: header ? 21 : 20, color: header ? P.table.headerText : (tone === 'pass' ? '1B7A3D' : tone === 'blocked' ? '9A6700' : tone === 'fail' ? 'B42318' : undefined) })],
    })],
  });
}
function table(headers, widths, rows, captions = {}) {
  return new Table({
    visuallyRightToLeft: true,
    layout: TableLayoutType.FIXED,
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: tableBorders,
    rows: [
      new TableRow({ tableHeader: true, cantSplit: true, children: headers.map((h, i) => cell(h, { header: true, w: widths[i], align: AlignmentType.CENTER })) }),
      ...rows.map((r) => new TableRow({ cantSplit: true, children: r.map((c, i) => {
        const isObj = typeof c === 'object';
        return cell(isObj ? c.t : c, { w: widths[i], tone: isObj ? c.tone : undefined, align: i === 0 ? AlignmentType.RIGHT : AlignmentType.CENTER });
      }) })),
    ],
  });
}
function caption(text) {
  return new Paragraph({
    bidirectional: true, alignment: AlignmentType.RIGHT, spacing: { before: 120, after: 60 },
    keepNext: true, children: [ar(text, { bold: true, size: 20 })],
  });
}

// ---------- Cover (Recipe R1, Arabic) ----------
const titleLines = ['SANAD — ULTRA INTELLIGENT', 'COMMERCE ENGINE', 'تقرير القبول النهائي'];
function buildCover() {
  const children = [];
  children.push(new Paragraph({ spacing: { before: 2400 } }));
  children.push(new Paragraph({
    indent: { left: 1200, right: 800 }, spacing: { after: 500 },
    border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: P.accent, space: 8 } },
    children: [new TextRun({ text: 'F I N A L   A C C E P T A N C E   R E P O R T', size: 18, color: P.accent, font: { ascii: 'Calibri' } })],
  }));
  for (let i = 0; i < titleLines.length; i++) {
    children.push(new Paragraph({
      indent: { left: 1200, right: 800 }, bidirectional: i === 2,
      alignment: i === 2 ? AlignmentType.RIGHT : AlignmentType.LEFT,
      spacing: { after: i < titleLines.length - 1 ? 100 : 300, line: 760, lineRule: 'atLeast' },
      children: [new TextRun({ text: titleLines[i], size: i === 2 ? 44 : 52, bold: true, color: P.cover.titleColor, font: AR, rightToLeft: i === 2 })],
    }));
  }
  const sub = 'SMART STORE + ADMIN CONTROL CENTER + QUOTATIONS + SHIPPING + DELIVERY + OFFERS — مُنفَّذ داخل المعمارية الحالية (وليس Mockup)';
  children.push(new Paragraph({
    bidirectional: true, alignment: AlignmentType.RIGHT, indent: { left: 1200, right: 800 }, spacing: { after: 700, line: 312 },
    children: [ar(sub, { size: 22, color: P.cover.subtitleColor })],
  }));
  const meta = [
    'التاريخ: 20 ديسمبر 2026',
    'بيئة التنفيذ والتحقق: Dev/Test محلي (127.0.0.1:3000) — PRODUCTION=NO-GO',
    'المفتاح الحاكم: PAYMENTS=OFF — بانتظار تفويض مستقل',
    'التصنيف النهائي: PARTIAL — EXTERNAL CREDENTIALS BLOCKED',
  ];
  for (const line of meta) {
    children.push(new Paragraph({
      bidirectional: true, alignment: AlignmentType.RIGHT,
      indent: { left: 1200, right: 1000 }, spacing: { after: 80 },
      border: { right: { style: BorderStyle.SINGLE, size: 8, color: P.accent, space: 12 } },
      children: [ar(line, { size: 22, color: P.cover.metaColor })],
    }));
  }
  children.push(new Paragraph({ spacing: { before: 1800 } }));
  children.push(new Paragraph({
    bidirectional: true, alignment: AlignmentType.RIGHT,
    indent: { left: 1200, right: 800 },
    border: { top: { style: BorderStyle.SINGLE, size: 2, color: P.accent, space: 8 } },
    spacing: { before: 200 },
    children: [
      new TextRun({ text: 'SNAD — Intelligent Commerce Platform', size: 16, color: P.cover.footerColor, font: { ascii: 'Arial' } }),
      new TextRun({ text: '                                          ', font: { ascii: 'Arial' } }),
      new TextRun({ text: 'Build v3.0 — 124/124 tests', size: 16, color: P.cover.footerColor, font: { ascii: 'Arial' } }),
    ],
  }));
  return new Table({
    width: { size: 100, type: WidthType.PERCENTAGE },
    layout: TableLayoutType.FIXED,
    borders: allNoBorders,
    rows: [new TableRow({
      height: { value: 16838, rule: 'exact' },
      children: [new TableCell({ shading: { type: ShadingType.CLEAR, fill: P.bg }, borders: noBorders, children })],
    })],
  });
}

// ---------- Content ----------
const body = [];

body.push(heading('أولًا — الملخص التنفيذي', HeadingLevel.HEADING_1));
body.push(arPara('طُوِّر متجر SANAD إلى منظومة تجارة فائقة الذكاء داخل المعمارية الحالية (Next.js 15 + Prisma + SQLite) دون إعادة بناء من الصفر، وبقي مفتاحا الحوكمة كما هما: PRODUCTION=NO-GO و PAYMENTS=OFF. تُغطي المنظومة 27 وحدة إدارية تحت Admin → Store، وواجهة متجر كاملة (كتالوج، بحث عربي/إنجليزي، صفحة منتج احترافية بصورة وفيديو، سلة، إتمام طلب، عروض أسعار قابلة للطباعة)، ومحركات خادمية موحدة: التسعير (مصدر حقيقة واحد)، العروض بانتهاء حقيقي، العملات، الشحن، التسليم، مؤشر تنفيذ الطلب، التوصيات، المساعد الذكي، والتحليلات.'));
body.push(arPara('نتيجة التحقق: 76 اختبار وحدة + 48 اختبار API + 3 رحلات متصفح كاملة + اختبار انتهاء عرض حقيقي زمنيًا — كلها ناجحة. كل ما هو محلي ومتاح للمتجر: PASS. أما التكاملات الخارجية التي تتطلب بيانات اعتماد لم تُوفَّر (بوابات الدفع، مزود أسعار الصرف، مزود الشحن) فهي BLOCKED بموجب قاعدة §40 — وبذلك يكون التصنيف النهائي PARTIAL وليس COMPLETE.'));

body.push(heading('ثانيًا — جدول معايير القبول النهائي (§40)', HeadingLevel.HEADING_1));
body.push(caption('الجدول 1: معايير §40 — الحالة والأدلة'));
body.push(table(['المعيار', 'الحالة', 'الدليل'], [46, 18, 36], [
  ['Store Admin works (27 وحدة)', { t: 'PASS', tone: 'pass' }, 'متصفح: /admin/store + 26 صفحة فرعية — لقطات 08/18'],
  ['Product CRUD works', { t: 'PASS', tone: 'pass' }, 'API 48/48 + إنشاء "كاميرا E2E" من الواجهة — لقطة 11'],
  ['Images work (معرض/زوم/سحب/Lazy)', { t: 'PASS', tone: 'pass' }, 'لقطة 02 + معرض 3 صور/منتج SVG'],
  ['Video works (بدون صوت تلقائي)', { t: 'PASS', tone: 'pass' }, 'فيديو MP4 حقيقي + Poster + preload=none'],
  ['Pricing source is centralized', { t: 'PASS', tone: 'pass' }, 'resolveProductPrice يُلغي أي سعر من المتصفح — اختبار تلاعب'],
  ['Offers work', { t: 'PASS', tone: 'pass' }, 'PERCENT/FIXED/Bundle بنطاقات ALL/PRODUCT/CATEGORY/COLLECTION'],
  ['Real expiry logic works', { t: 'PASS', tone: 'pass' }, 'اختبار زمني حقيقي: 1840 → انتهاء 15 ثانية → ارتد إلى 1955'],
  ['Multi-currency (SAR/USD/EUR/AED/GBP)', { t: 'PASS', tone: 'pass' }, 'تحويل 375 SAR→100 USD + مصدر MANUAL معلن بصدق'],
  ['Shipping calculation works', { t: 'PASS', tone: 'pass' }, 'FIXED/FREE/WEIGHT/ORDER_VALUE + مناطق SA/GCC/INTL'],
  ['Delivery estimation works', { t: 'PASS', tone: 'pass' }, 'نوافذ earliest/latest معلنة "تقدير غير مضمون"'],
  ['Delivery timer works', { t: 'PASS', tone: 'pass' }, 'SO-1056: بدء تنفيذ → عدّاد حي 23:59:53 من الخادم — لقطتا 09/10'],
  ['Training options work', { t: 'PASS', tone: 'pass' }, '5 عامة + خيار منتج + اختيار في السلة (+250 ر.س)'],
  ['Customer notes work', { t: 'PASS', tone: 'pass' }, 'حفظ في السلة + ظهور في الطلب — بلا تأثير على السعر'],
  ['Product terms work', { t: 'PASS', tone: 'pass' }, 'تبويب شروط + termsVersion مسجلة عند الإتمام'],
  ['Quote Request works', { t: 'PASS', tone: 'pass' }, 'SN-Q-2026-000007 من المتصفح + مرجع فريد'],
  ['Quote Admin works', { t: 'PASS', tone: 'pass' }, 'تحويل SN-Q→QT-2090 + اعتماد + إرسال + V2 بلا تمسّ V1'],
  ['Printable/PDF Quote works', { t: 'PASS', tone: 'pass' }, 'صفحة عميل عبر shareToken + تصدير PDF — لقطة 14'],
  ['RBAC works (§35)', { t: 'PASS', tone: 'pass' }, 'SITE_EDITOR→403 / STORE_MANAGER→201 / Anonymous→401'],
  ['Price tampering protection', { t: 'PASS', tone: 'pass' }, 'طريقة شحن مزورة→422؛ CARD→مرفوض؛ الكوبون يُدقق خادميًا'],
  ['Responsive verification', { t: 'PASS', tone: 'pass' }, 'iPhone 15 — لقطتا 15/16'],
  ['RTL passes', { t: 'PASS', tone: 'pass' }, 'الواجهة العربية dir=rtl افتراضيًا — لقطات المتجر'],
  ['LTR passes', { t: 'PASS', tone: 'pass' }, 'التبديل للإنجليزية — لقطة 19'],
  ['Build passes', { t: 'PASS', tone: 'pass' }, 'npm run build — exit 0 بلا أخطاء'],
  ['E2E passes', { t: 'PASS', tone: 'pass' }, 'رحلات §38/§39 كاملة — 19 لقطة + PDF'],
  ['بوابات الدفع (Card/Apple Pay/Mada)', { t: 'BLOCKED', tone: 'blocked' }, 'لا بيانات اعتماد + يتطلب تفويض حوكمة مستقل'],
  ['مزود أسعار الصرف', { t: 'BLOCKED', tone: 'blocked' }, 'أسعار MANUAL معلنة — لا اتصال مزود فعلي'],
  ['مزود الشحن (تسعير API)', { t: 'BLOCKED', tone: 'blocked' }, 'قواعد ثابتة/وزن/قيمة فقط — مزود NOT CONNECTED'],
]));

body.push(heading('ثالثًا — وحدات مركز إدارة المتجر (§1)', HeadingLevel.HEADING_1));
body.push(caption('الجدول 2: Store Modules — Module | Status | Evidence'));
body.push(table(['الوحدة', 'الحالة', 'الدليل'], [34, 16, 50], [
  ['Overview', { t: 'PASS', tone: 'pass' }, 'KPIs من بيانات فعلية — لقطة 08'],
  ['Products', { t: 'PASS', tone: 'pass' }, 'إنشاء/تعديل/نسخ/نشر/أرشفة + محرر غني'],
  ['Categories', { t: 'PASS', tone: 'pass' }, 'CRUD + عدد المنتجات'],
  ['Collections', { t: 'PASS', tone: 'pass' }, 'CRUD + عناصر + نشر'],
  ['Media', { t: 'PASS', tone: 'pass' }, 'إعادة استخدام مكتبة الوسائط الحالية (/admin/media)'],
  ['Videos', { t: 'PASS', tone: 'pass' }, 'جرد عبر المنتجات + إضافة من محرر المنتج'],
  ['Pricing', { t: 'PASS', tone: 'pass' }, 'سعر أساسي + سعر عرض + ضريبة — مسجلة بالتدقيق'],
  ['Offers', { t: 'PASS', tone: 'pass' }, 'نوافذ حقيقية + scope + حد استخدام'],
  ['Discounts', { t: 'PASS', tone: 'pass' }, 'صفحة القواعد الموحدة + تطبيق خادمي'],
  ['Coupons', { t: 'PASS', tone: 'pass' }, 'SNAD10 فعال + WELCOME50 منتهي مرفوض'],
  ['Customers', { t: 'PASS', tone: 'pass' }, 'عرض 360: طلبات/عروض/تذاكر لكل عميل'],
  ['Carts', { t: 'PASS', tone: 'pass' }, 'سلات نشطة بالقيم الفعلية'],
  ['Abandoned Carts', { t: 'PASS', tone: 'pass' }, '>24 ساعة + تمييز — بلا تسويق آلي دون موافقة'],
  ['Orders', { t: 'PASS', tone: 'pass' }, 'حالات + مؤشر تنفيذ + ملاحظات داخلية — لقطة 09'],
  ['Quotations', { t: 'PASS', tone: 'pass' }, 'SN-Q → QT + نسخ V2 + سهم حالات كامل'],
  ['Shipping', { t: 'PASS', tone: 'pass' }, 'مناطق + 4 أنواع طرق — لقطة داخل الجدول'],
  ['Delivery', { t: 'PASS', tone: 'pass' }, '5 أنواع تسليم بتقديرات'],
  ['Payments', { t: 'PASS', tone: 'pass' }, 'OFFLINE ENABLED + بوابات NOT CONNECTED مقفلة حوكميًا'],
  ['Currencies', { t: 'PASS', tone: 'pass' }, '5 عملات + تعديل يدوي مسجل + قفل الأساس'],
  ['Taxes', { t: 'PASS', tone: 'pass' }, 'SA 15٪ + افتراضي 0'],
  ['Reviews', { t: 'PASS', tone: 'pass' }, 'إشراف + عرض الموثق فقط'],
  ['Training', { t: 'PASS', tone: 'pass' }, 'عام + لكل منتج'],
  ['Inventory', { t: 'PASS', tone: 'pass' }, 'مخزون + وزن + توفر'],
  ['Store Appearance', { t: 'PASS', tone: 'pass' }, 'مسودة→نشر→استعادة + تحذيرات WCAG — لقطات 12/13/17'],
  ['SEO', { t: 'PASS', tone: 'pass' }, 'عناوين/أوصاف SEO لكل منتج + generateMetadata'],
  ['Analytics', { t: 'PASS', tone: 'pass' }, 'قمع + إيراد يومي + مصطلحات بحث + بحث صفري'],
  ['Store Settings', { t: 'PASS', tone: 'pass' }, 'حدود الملاحظات + واتساب + نسخة الشروط — PAYMENTS مقفل'],
]));

body.push(heading('رابعًا — الاختبارات (§37)', HeadingLevel.HEADING_1));
body.push(caption('الجدول 3: Tests — Command | Result | Evidence'));
body.push(table(['المجموعة', 'الأمر', 'النتيجة', 'الدليل'], [30, 30, 12, 28], [
  ['محركات التسعير/العروض/الكوبونات', 'npm run test:unit (vitest)', { t: '76/76', tone: 'pass' }, 'tests/unit/commerce.test.ts + القديمة'],
  ['التسعير الخادمي وإعادة الحساب', 'npm run test:unit', { t: 'PASS', tone: 'pass' }, 'computeTotals + spread الخصم على المنتجات فقط'],
  ['انتهاء العرض الحقيقي', 'node scripts/offer-expiry-test.mjs', { t: 'PASS', tone: 'pass' }, '1840 → انتهاء → 1955 (أفضل قاعدة شرعية)'],
  ['API تكاملي + أمني', 'node scripts/api-tests.mjs', { t: '48/48', tone: 'pass' }, '/tmp/api-test-results.json'],
  ['Price Tampering', 'node scripts/api-tests.mjs', { t: 'PASS', tone: 'pass' }, 'SHIPPING_METHOD_INVALID + CARD مرفوض'],
  ['RBAC (§35)', 'node scripts/api-tests.mjs', { t: 'PASS', tone: 'pass' }, '401/403/201 حسب الدور'],
  ['XSS', 'npm run test:unit + api-tests', { t: 'PASS', tone: 'pass' }, 'sanitizeRichText يزيل script/onerror/javascript:'],
  ['عزل المستأجرين', 'node scripts/api-tests.mjs', { t: 'PASS', tone: 'pass' }, 'منتج مستأجر آخر: 0 عناصر'],
  ['مسودة مخفية/منشور ظاهر', 'node scripts/api-tests.mjs', { t: 'PASS', tone: 'pass' }, 'قبل النشر 0 → بعده 1'],
  ['تحويل العملات', 'npm run test:unit', { t: 'PASS', tone: 'pass' }, '375 SAR = 100 USD (MANUAL 3.75)'],
  ['حساب الشحن', 'npm run test:unit', { t: 'PASS', tone: 'pass' }, '25/45/مجاني≥1000/وزن 10+4كجم/60/120'],
  ['ترقيم عروض الأسعار + النسخ', 'npm run test:unit', { t: 'PASS', tone: 'pass' }, 'SN-Q-YYYY-###### + QT V1/V2 غير قابل للتغيير'],
  ['Typecheck', 'npx tsc --noEmit', { t: 'PASS', tone: 'pass' }, 'exit 0'],
  ['Build', 'npm run build', { t: 'PASS', tone: 'pass' }, 'exit 0 — 44 مسارًا + 102KB shared JS'],
  ['ملاحظة honest', '—', { t: 'ملاحظة', tone: 'blocked' }, 'بحث النصوص: تطبيع عربي + بادئات — بلا Fuzzy كامل (SQLite/LIKE)'],
]));

body.push(heading('خامسًا — التحقق عبر المتصفح (§38/§39)', HeadingLevel.HEADING_1));
body.push(caption('الجدول 4: Browser — Workflow | Result | Evidence'));
body.push(table(['الرحلة', 'النتيجة', 'الدليل'], [44, 14, 42], [
  ['Home → Store → فلاتر + بحث + اقتراحات', { t: 'PASS', tone: 'pass' }, '01-store-home.png'],
  ['Product: عدّاد حقيقي + توفير + شروط + تدريب', { t: 'PASS', tone: 'pass' }, '02-product-ai-edge.png'],
  ['Request Quote → SN-Q-2026-000007', { t: 'PASS', tone: 'pass' }, '03-quote-requested.png'],
  ['Cart: تدريب + كوبون SNAD10 + ملاحظات', { t: 'PASS', tone: 'pass' }, '04/05-cart.png'],
  ['Checkout 6 خطوات → PAYMENTS=OFF + بوابات NOT CONNECTED', { t: 'PASS', tone: 'pass' }, '06-checkout-review.png'],
  ['Order Result: AWAITING_OFFLINE + مؤشر لم يبدأ', { t: 'PASS', tone: 'pass' }, '07-order-result.png'],
  ['Admin: نظرة عامة + 27 وحدة', { t: 'PASS', tone: 'pass' }, '08-admin-store-overview.png'],
  ['Admin: بدء تنفيذ + مؤشر خادمي (تدقيق)', { t: 'PASS', tone: 'pass' }, '09-admin-order-timer.png'],
  ['Client: عدّاد حي 23:59:53 (توقيت الخادم)', { t: 'PASS', tone: 'pass' }, '10-customer-timer-live.png'],
  ['Admin→Create Product→Publish→Public Store', { t: 'PASS', tone: 'pass' }, '11-new-product-public.png (999/1,250)'],
  ['Appearance: مسودة→نشر→انعكاس CSS var على المتجر', { t: 'PASS', tone: 'pass' }, '12/13-appearance.png'],
  ['Quotation: تحويل→اعتماد→إرسال→طباعة/PDF', { t: 'PASS', tone: 'pass' }, '14-printable-quote.png + .pdf'],
  ['Mobile (iPhone 15)', { t: 'PASS', tone: 'pass' }, '15/16-mobile.png'],
  ['Appearance: استعادة نسخة → نشر → ارتداد اللون', { t: 'PASS', tone: 'pass' }, '17-appearance-restored.png'],
  ['LTR English', { t: 'PASS', tone: 'pass' }, '19-store-ltr-english.png'],
  ['Console/Errors sweep (8 صفحات متجر + 10 إدارية)', { t: 'PASS', tone: 'pass' }, 'كل الصفحات clean'],
]));

body.push(heading('سادسًا — الأداء (§33) — قياس فعلي', HeadingLevel.HEADING_1));
body.push(caption('الجدول 5: Performance — Metric | Before | After | Evidence'));
body.push(table(['المؤشر', 'قبل', 'بعد', 'الدليل'], [34, 16, 22, 28], [
  ['زمن استجابة /store (P1 محلي)', '—*', '11ms', 'curl time_total على 127.0.0.1:3000'],
  ['زمن استجابة صفحة منتج (SSR)', '—*', '19ms', 'نفس الطريقة'],
  ['زمن استجابة API الكتالوج', '—*', '8ms', 'نفس الطريقة'],
  ['First Load JS — /store', '—*', '141KB', 'مخرجات npm run build'],
  ['Shared JS baseline', '—*', '102KB', 'مخرجات npm run build'],
  ['صور المنتج', 'صور ضخمة غير مُحسنة*', 'SVG خفيف + lazy + alt', 'public/img/products/*.svg'],
  ['استعلامات الكتالوج', 'قابل لـN+1*', 'resolveCatalogPrices دفعة واحدة', 'lib/commerce/pricing-engine.ts'],
  ['فيديو', 'حمولة كاملة*', 'poster + preload=none + click-to-play', 'components/modules/commerce/product-view.tsx'],
]));
body.push(arPara('* «قبل» غير قابل للقياس بأمانة: واجهة المتجر السابقة استُبدلت بالكامل — لا نستشهد بقيم لم نقسها. القياسات أعلاه محلية (بدون شبكة خارجية) ويمكن إعادة إنتاجها بالأوامر المذكورة.', { size: 18, color: '666666' }));

body.push(heading('سابعًا — الأمن', HeadingLevel.HEADING_1));
body.push(caption('الجدول 6: Security — Control | Result | Evidence'));
body.push(table(['الضابط', 'النتيجة', 'الدليل'], [40, 14, 46], [
  ['مصدر سعر خادمي وحيد (tamper-proof)', { t: 'PASS', tone: 'pass' }, 'اختبارات التلاعب بالشحن/الدفع/السعر'],
  ['تدقق الكوبونات خادميًا (نافذة/حد أدنى/استخدام)', { t: 'PASS', tone: 'pass' }, 'WELCOME50→410، SNAD10→422 تحت الحد'],
  ['RBAC تفصيلي 16 صلاحية (§35) + عزل مستأجرين', { t: 'PASS', tone: 'pass' }, 'مصفوفة الأدوار + اختبارات 401/403'],
  ['تعقيم HTML/XSS عند التخزين والعرض', { t: 'PASS', tone: 'pass' }, 'sanitizeRichText + اختبار منتج مشيب'],
  ['حماية عرض السعر العام (shareToken)', { t: 'PASS', tone: 'pass' }, 'token خاطئ → 404 — العميل لا يعدّل المعتمد'],
  ['حماية عرض حالة الطلب (تحقق آخر 4 أرقام)', { t: 'PASS', tone: 'pass' }, 'VERIFICATION_REQUIRED → 403'],
  ['PAYMENTS=OFF حاكمي (لا بوابة، لا نجاح مزيف)', { t: 'PASS', tone: 'pass' }, 'CARD→422 + قفل في الإعدادات + تعرض NOT CONNECTED'],
  ['سجل تدقيق شامل (قديم/جديد/ممثل)', { t: 'PASS', tone: 'pass' }, 'أسعار/حالات/مؤشرات/عملات/مظهر — AuditLog'],
  ['Countdown صادق (خادمي، بلا إعادة تشغيل)', { t: 'PASS', tone: 'pass' }, 'انتهاء حقيقي زمنيًا + رفض الخصم المنتهي'],
  ['خصم سطري بحد سلطة 20٪ في عروض الأسعار', { t: 'PASS', tone: 'pass' }, 'اختبار الحد الأقصى في buildQuoteItems'],
  ['تتبع رحلة بالحد الأدنى (بلا PII)', { t: 'PASS', tone: 'pass' }, 'sessionKey مجهول + أنواع أحداث مسماة'],
]));

body.push(heading('ثامنًا — التكاملات (§20/§12/§14)', HeadingLevel.HEADING_1));
body.push(caption('الجدول 7: Integrations — Provider | Status | Blocker'));
body.push(table(['المزود', 'الحالة', 'المعيّق'], [30, 24, 46], [
  ['بوابة بطاقات (Card/Apple Pay/Mada)', { t: 'NOT CONNECTED', tone: 'blocked' }, 'بيانات اعتماد غير متوفرة + يتطلب تفويض حوكمة/أمان مستقل'],
  ['مزود أسعار الصرف (FX)', { t: 'MANUAL', tone: 'blocked' }, 'أسعار يدوية معلنة بتاريخها — لا ادعاء لحظية حتى الاتصال الفعلي'],
  ['مزود الشحن (تسعير API)', { t: 'NOT CONNECTED', tone: 'blocked' }, 'قواعد FIXED/FREE/WEIGHT/ORDER_VALUE تعمل محليًا'],
  ['الدفع اليدوي (COD/تحويل/فاتورة)', { t: 'ENABLED', tone: 'pass' }, 'تسوية يدوية — paymentStatus=AWAITING_OFFLINE صادق'],
  ['البريد (Nodemailer/SMTP)', { t: 'خارج نطاق هذه المهمة', tone: 'blocked' }, 'جاء من المعمارية السابقة — SMTP غير موصول (رسائل تبقى PENDING في DB)'],
]));

body.push(heading('تاسعًا — المشكلات المتبقية', HeadingLevel.HEADING_1));
body.push(bullet('بوابات الدفع غير موصولة: يلزم اختيار بوابة (Mada/Apple Pay عبر مزود سعودي)، بيانات اعتماد Sandbox، ثم مراجعة حوكمة وأمان، ثم تفعيل عبر مفتاح مستقل — الكود جاهز للتركيب دون تعديل المعمارية.'));
body.push(bullet('أسعار الصرف يدوية: عند توفير مزود FX يُبدل الحقل source إلى PROVIDER مع سجل تدقيق — الواجهة تعرض المصدر بصدق حاليًا.'));
body.push(bullet('مزود الشحن: تسعير API حقيقي (Aramex/SMSA/SPL) يحتاج حساب وبيانات اعتماد؛ القواعد المحلية تعمل كاملة.'));
body.push(bullet('قاعدة البيانات Dev/Test على SQLite محلي — عند الانتقال لبيئة مشتركة يلزم PostgreSQL (مخطط schema.postgres.prisma جاهز) — لا انتقال تلقائي للإنتاج.'));
body.push(bullet('بحث النصوص: تطبيع عربي (همزات/تشكيل/تاء مربوطة) + مطابقة بادئات فقط — الفهارس المضادة (FTS) ترقية مستقبلية عند التوسع.'));
body.push(bullet('نشر الإنتاج (النشر إلى الموقع الحي) مقفول عمدًا: PRODUCTION=NO-GO حتى التفويض.'));

body.push(heading('عاشرًا — التصنيف النهائي', HeadingLevel.HEADING_1));
body.push(new Paragraph({
  bidirectional: true, alignment: AlignmentType.CENTER,
  spacing: { before: 200, after: 120 },
  shading: { type: ShadingType.CLEAR, fill: P.table.surface },
  border: { top: { style: BorderStyle.SINGLE, size: 12, color: P.table.accentLine }, bottom: { style: BorderStyle.SINGLE, size: 12, color: P.table.accentLine } },
  children: [ar('PARTIAL — EXTERNAL CREDENTIALS BLOCKED', { bold: true, size: 34, color: '9A6700' })],
}));
body.push(arPara('التبرير: كل الوحدات المحلية (24 معيارًا من §40) PASS بأدلة قابلة لإعادة الإنتاج (124 اختبارًا + 19 لقطة متصفح + PDF). ثلاثة تكاملات خارجية تتطلب بيانات اعتماد و/أو تفويضًا مستقلًا غير متوفرة (بوابات الدفع، مزود الصرف، مزود الشحن) — وبموجب §40 صراحةً: أي تكامل يحتاج بيانات اعتماد غير متوفرة = BLOCKED وليس PASS، وبالتالي لا يجوز استخدام COMPLETE + VERIFIED. لم تُفعَّل أي مدفوعات حقيقية ولم يُلمس الإنتاج.'));

const footer = new Footer({
  children: [new Paragraph({
    alignment: AlignmentType.CENTER,
    children: [
      new TextRun({ text: 'SNAD — Final Acceptance Report', size: 16, color: '888888', font: { ascii: 'Arial' } }),
      new TextRun({ text: '   |   ', size: 16, color: '888888', font: { ascii: 'Arial' } }),
      new TextRun({ children: ['Page ', PageNumber.CURRENT, ' of ', PageNumber.TOTAL_PAGES], size: 16, color: '888888', font: { ascii: 'Arial' } }),
    ],
  })],
});

const doc = new Document({
  styles: { default: { document: { run: { font: AR, size: 22 } } } },
  sections: [{
    properties: { page: { margin: { top: 900, bottom: 900, left: 900, right: 900 } }, titlePage: true },
    footers: { default: footer, first: new Footer({ children: [new Paragraph({ children: [] })] }) },
    children: [
      buildCover(),
      ...body,
    ],
  }],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync('/home/z/my-project/download/SNAD-Final-Acceptance-Report.docx', buf);
  console.log('report written:', buf.length, 'bytes');
});
