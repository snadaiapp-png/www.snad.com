// SNAD — Development seed. Dev/test data only. No production, no real payments.
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { scryptSync, randomBytes, randomUUID } from 'node:crypto';

// ORDER 16D: data seeding runs as the restricted synthetic seeder identity
// (SANAD_SEED_DATABASE_URL, explicit permissive RLS policies, no bypass);
// the RF-2 ledger backfill stays a Test-Administration operation (ADR D7)
// and runs on SANAD_BACKFILL_DATABASE_URL when provided.
const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.SANAD_SEED_DATABASE_URL ?? process.env.DATABASE_URL, max: 8 }),
});
const hash = (pw) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
};
const pick = (arr, i) => arr[i % arr.length];
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

async function main() {
  // SAFETY GUARD (§18): this seed wipe-replaces all data (deleteMany below).
  // It is a DEVELOPMENT/TEST tool — never allowed against a production-like
  // database unless SANAD_SEED_DEMO=1 is set explicitly for a disposable seed.
  if (process.env.NODE_ENV === 'production' && process.env.SANAD_SEED_DEMO !== '1') {
    console.error('[seed] REFUSED — destructive seed blocked in production (set SANAD_SEED_DEMO=1 only for a disposable staging database).');
    process.exit(1);
  }
  console.log('Seeding SNAD development database…');
  await prisma.$transaction([
    prisma.storeEvent.deleteMany(), prisma.wishlistItem.deleteMany(), prisma.review.deleteMany(),
    prisma.productVideo.deleteMany(), prisma.productImage.deleteMany(), prisma.productRelation.deleteMany(),
    prisma.collectionItem.deleteMany(), prisma.collection.deleteMany(),
    // RF-2: a demo reset is a FULL reset — the number ledger and scope states are
    // wiped EXPLICITLY (auditable in code; never via a hidden FK cascade), and
    // re-provisioned by the idempotent backfill at the end of this seed.
    prisma.numberLedger.deleteMany(), prisma.numberScopeState.deleteMany(),
    prisma.docCounter.deleteMany(),
    prisma.quoteRequest.deleteMany(), prisma.offer.deleteMany(), prisma.coupon.deleteMany(),
    prisma.deliveryOption.deleteMany(), prisma.shippingMethod.deleteMany(), prisma.shippingZone.deleteMany(),
    prisma.trainingOption.deleteMany(), prisma.cartItem.deleteMany(), prisma.cart.deleteMany(),
    prisma.taxRate.deleteMany(), prisma.currency.deleteMany(),
    prisma.integrationEvent.deleteMany(), prisma.integration.deleteMany(),
    prisma.ticketReply.deleteMany(), prisma.ticket.deleteMany(),
    prisma.invoice.deleteMany(), prisma.quotationItem.deleteMany(), prisma.quotation.deleteMany(),
    prisma.orderItem.deleteMany(), prisma.order.deleteMany(), prisma.cartItem.deleteMany(),
    prisma.opportunity.deleteMany(), prisma.lead.deleteMany(),
    prisma.product.deleteMany(), prisma.category.deleteMany(),
    prisma.customer.deleteMany(), prisma.notification.deleteMany(),
    prisma.auditLog.deleteMany(), prisma.session.deleteMany(), prisma.user.deleteMany(),
    prisma.socialPost.deleteMany(), prisma.socialConnector.deleteMany(), prisma.socialLink.deleteMany(),
    prisma.emailDelivery.deleteMany(), prisma.emailTemplate.deleteMany(),
    prisma.cmsSection.deleteMany(), prisma.cmsPage.deleteMany(), prisma.mediaAsset.deleteMany(),
    prisma.pricingPlan.deleteMany(), prisma.entityVersion.deleteMany(), prisma.siteSetting.deleteMany(),
    prisma.message.deleteMany(),
    prisma.tenant.deleteMany(),
  ]);

  const tenant = await prisma.tenant.create({
    data: {
      name: 'SNAD Demo — الرياض', slug: 'snad-demo', plan: 'SCALE', status: 'ACTIVE',
      currency: 'SAR', taxRate: 0.15, locale: 'ar',
      storeNameAr: 'متجر سند التجريبي', storeNameEn: 'SNAD Demo Store',
    }
  });
  const tenantB = await prisma.tenant.create({
    data: { name: 'مؤسسة الأفق التجارية', slug: 'alofok', plan: 'GROWTH', status: 'ACTIVE', storeNameAr: 'متجر الأفق', storeNameEn: 'Alofok Store' }
  });
  const tenantC = await prisma.tenant.create({
    data: { name: 'Najd Coffee Roasters', slug: 'najd', plan: 'STARTER', status: 'SUSPENDED', storeNameAr: 'نجد للقهوة', storeNameEn: 'Najd Coffee' }
  });

  // SECURITY GUARD — demo credentials are NEVER auto-created in non-development
  // environments. The only Super Admin is bootstrapped from the secret store via
  // scripts/bootstrap-admin.mjs (SANAD_INITIAL_ADMIN_*). SANAD_SEED_DEMO=1 can
  // explicitly re-enable the demo accounts (e.g. a disposable staging seed).
  const DEMO_CREDENTIALS = process.env.NODE_ENV !== 'production' || process.env.SANAD_SEED_DEMO === '1';
  if (!DEMO_CREDENTIALS) console.log('[seed] production seed: demo credentials skipped (accounts only via bootstrap-admin)');
  const users = DEMO_CREDENTIALS ? await Promise.all([
    prisma.user.create({ data: { tenantId: tenant.id, email: 'owner@snad.dev', passwordHash: hash('Owner#1234'), name: 'خالد العتيبي', role: 'OWNER', phone: '0555000001' } }),
    prisma.user.create({ data: { tenantId: tenant.id, email: 'manager@snad.dev', passwordHash: hash('Manager#1234'), name: 'نورة القحطاني', role: 'MANAGER', phone: '0555000002' } }),
    prisma.user.create({ data: { tenantId: tenant.id, email: 'sales@snad.dev', passwordHash: hash('Sales#1234'), name: 'سعود الدوسري', role: 'SALES', phone: '0555000003' } }),
    prisma.user.create({ data: { tenantId: tenant.id, email: 'support@snad.dev', passwordHash: hash('Support#1234'), name: 'ريم الشمري', role: 'SUPPORT', phone: '0555000004' } }),
    prisma.user.create({ data: { tenantId: null, email: 'admin@snad.dev', passwordHash: hash('Admin#1234'), name: 'مدير المنصة', role: 'PLATFORM_ADMIN' } }),
    prisma.user.create({ data: { tenantId: null, email: 'editor@snad.dev', passwordHash: hash('Editor#1234'), name: 'محرر الموقع', role: 'SITE_EDITOR' } }),
    prisma.user.create({ data: { tenantId: tenant.id, email: 'store@snad.dev', passwordHash: hash('Store#1234'), name: 'مدير المتجر', role: 'STORE_MANAGER', phone: '0555000005' } }),
    prisma.user.create({ data: { tenantId: tenantB.id, email: 'owner@alofok.dev', passwordHash: hash('Owner#1234'), name: 'فهد الحربي', role: 'OWNER' } }),
  ]) : [];

  const cats = await Promise.all([
    prisma.category.create({ data: { tenantId: tenant.id, nameAr: 'أجهزة نقاط البيع', nameEn: 'POS Hardware' } }),
    prisma.category.create({ data: { tenantId: tenant.id, nameAr: 'برمجيات الاشتراك', nameEn: 'Software Subscriptions' } }),
    prisma.category.create({ data: { tenantId: tenant.id, nameAr: 'ملحقات ومستهلكات', nameEn: 'Accessories & Consumables' } }),
    prisma.category.create({ data: { tenantId: tenant.id, nameAr: 'أجهزة الذكاء الاصطناعي', nameEn: 'AI Devices' } }),
  ]);
  const catB = await prisma.category.create({ data: { tenantId: tenantB.id, nameAr: 'أجهزة منزلية', nameEn: 'Home Devices' } });

  const productDefs = [
    ['SNAD-POS-PRO', 'snad-pos-pro', 'جهاز نقطة بيع SNAD Pro', 'SNAD POS Pro Terminal', 'جهاز نقاط بيع بشاشة لمسية 15 بوصة مع طابعة فواتير مدمجة', '15-inch touch POS terminal with built-in receipt printer', 3450, 2200, 42, 0, 'HARDWARE', 6.5],
    ['SNAD-POS-LITE', 'snad-pos-lite', 'جهاز نقطة بيع SNAD Lite', 'SNAD POS Lite Terminal', 'نقطة بيع محمولة للمنافذ الصغيرة', 'Portable POS for small outlets', 1890, 1250, 60, 0, 'HARDWARE', 2.8],
    ['SNAD-AI-EDGE', 'snad-ai-edge', 'وحدة الذكاء الاصطناعي SNAD Edge', 'SNAD AI Edge Module', 'وحدة تحليلات فورية تتنبأ بالطلب وتقترح العروض', 'Realtime analytics module: demand forecast & offers', 5900, 3900, 12, 3, 'HARDWARE', 1.2],
    ['SNAD-CLOUD-M', 'snad-cloud-monthly', 'اشتراك سحابي — خطة شهرية', 'Cloud Subscription — Monthly', 'استضافة سحابية مع نسخ احتياطي يومي ودعم 24/7', 'Cloud hosting, daily backups, 24/7 support', 350, 90, 999, 1, 'SOFTWARE', 0],
    ['SNAD-CLOUD-Y', 'snad-cloud-yearly', 'اشتراك سحابي — خطة سنوية', 'Cloud Subscription — Yearly', 'خطة سنوية بخصم وتدريب الفريق', 'Yearly plan with discount and team onboarding', 3360, 900, 999, 1, 'SOFTWARE', 0],
    ['SNAD-KDS', 'snad-kds', 'شاشة مطبخ KDS', 'Kitchen Display Screen', 'شاشة عرض أوامر المطبخ متزامنة مع نقاط البيع', 'Kitchen order display synced with POS', 2300, 1500, 18, 0, 'HARDWARE', 3.4],
    ['SNAD-SCANNER', 'snad-scanner', 'قارئ باركود لاسلكي', 'Wireless Barcode Scanner', 'قارئ باركود 2D لاسلكي بنطاق 20 مترًا', 'Wireless 2D scanner, 20m range', 690, 420, 85, 2, 'HARDWARE', 0.4],
    ['SNAD-DRAWER', 'snad-drawer', 'درج نقدية معدني', 'Metal Cash Drawer', 'درج نقدية 5 خانات بقفل إلكتروني', '5-slot cash drawer, electronic lock', 540, 330, 30, 2, 'HARDWARE', 4.1],
    ['SNAD-ROLL-50', 'snad-rolls-50', 'لفات فواتير حرارية (50)', 'Thermal Rolls (50 pack)', 'لفات حرارية 80مم عالية الجودة', 'High-grade 80mm thermal rolls', 95, 55, 400, 2, 'HARDWARE', 5.0],
    ['SNAD-WA-LINK', 'snad-whatsapp-link', 'ربط واتساب للأعمال', 'WhatsApp Business Link', 'ربط الطلبات والتذاكر مع واتساب للأعمال', 'Link orders & tickets with WhatsApp Business', 480, 120, 999, 1, 'SERVICE', 0],
  ];
  const products = [];
  const FEATURE_LIB = {
    HARDWARE: ['تصميم مخصص لبيئات التجزئة الصعودية', 'تركيب وتشغيل خلال يوم عمل واحد', 'ضمان رسمي سنتان مع دعم فني مباشر'],
    SOFTWARE: ['تحديثات تلقائية بدون توقف', 'نسخ احتياطي يومي مشفر', 'لوحة تحكم عربية/إنجليزية'],
    SERVICE: ['تفعيل خلال 24 ساعة عمل', 'إدارة كاملة من لوحة سند', 'إلغاء في أي وقت دون غرامات'],
  };
  const SPECS_LIB = {
    HARDWARE: [
      { labelAr: 'المعالج', labelEn: 'CPU', valueAr: 'رباعي النوى 2.0GHz', valueEn: 'Quad-core 2.0GHz' },
      { labelAr: 'الذاكرة', labelEn: 'Memory', valueAr: '4GB RAM / 64GB تخزين', valueEn: '4GB RAM / 64GB storage' },
      { labelAr: 'الاتصال', labelEn: 'Connectivity', valueAr: 'WiFi + إيثرنت + بلوتوث', valueEn: 'WiFi + Ethernet + Bluetooth' },
    ],
    SOFTWARE: [
      { labelAr: 'التوافق', labelEn: 'Compatibility', valueAr: 'كل المتصفحات الحديثة', valueEn: 'All modern browsers' },
      { labelAr: 'الترخيص', labelEn: 'License', valueAr: 'اشتراك سحابي', valueEn: 'Cloud subscription' },
    ],
    SERVICE: [
      { labelAr: 'التسليم', labelEn: 'Delivery', valueAr: 'تفعيل رقمي', valueEn: 'Digital activation' },
    ],
  };
  for (const [sku, slug, nameAr, nameEn, descAr, descEn, price, cost, stock, ci, ptype, weight] of productDefs) {
    const isSub = sku.includes('CLOUD');
    products.push(await prisma.product.create({
      data: {
        tenantId: tenant.id, sku, slug, nameAr, nameEn,
        descriptionAr: descAr, descriptionEn: descEn,
        shortDescAr: descAr, shortDescEn: descEn,
        fullDescAr: `<p>${descAr}.</p><p>يشمل التجهيز الكامل والتوصيل داخل المملكة مع إعدادات أولية جاهزة للتشغيل.</p>`,
        fullDescEn: `<p>${descEn}.</p><p>Includes full setup and delivery inside Saudi Arabia with ready-to-run initial configuration.</p>`,
        problemAr: 'إدارة المبيعات والمخزون يدويًا تستهلك وقت الفريق وتسبب أخطاء التسعير والجرد.',
        problemEn: 'Manual sales and inventory management wastes team time and causes pricing and stock errors.',
        targetCustomerAr: 'متاجر التجزئة والمطاعم والصيدليات والسلاسل الصغيرة',
        targetCustomerEn: 'Retail stores, restaurants, pharmacies and small chains',
        featuresAr: JSON.stringify(FEATURE_LIB[ptype]), featuresEn: JSON.stringify(FEATURE_LIB[ptype]),
        specs: JSON.stringify(SPECS_LIB[ptype]),
        requirementsAr: ptype === 'SOFTWARE' ? 'اتصال إنترنت مستقر ومتصفح حديث' : 'مقبس كهرباء وشبكة WiFi',
        requirementsEn: ptype === 'SOFTWARE' ? 'Stable internet and a modern browser' : 'Power socket and WiFi network',
        price, offerPrice: sku === 'SNAD-CLOUD-Y' ? 2688 : null, currency: 'SAR', vatRate: 0.15,
        cost, stock, weightKg: weight, productType: ptype,
        licenseType: ptype === 'SOFTWARE' ? 'SUBSCRIPTION' : (ptype === 'SERVICE' ? 'SUBSCRIPTION' : 'PERPETUAL'),
        subscriptionPeriod: isSub || sku === 'SNAD-WA-LINK' ? (sku === 'SNAD-CLOUD-Y' ? 'ANNUAL' : 'MONTHLY') : 'NONE',
        warrantyAr: ptype === 'HARDWARE' ? 'ضمان سنتان ضد عيوب الصناعة' : 'غير منطبق — خدمة سحابية',
        warrantyEn: ptype === 'HARDWARE' ? '2-year manufacturer warranty' : 'N/A — cloud service',
        supportAr: 'دعم فني 24/7 عبر التذاكر والواتساب', supportEn: '24/7 support via tickets & WhatsApp',
        trainingAr: 'تدريب أساسي عن بعد مجاني مع كل جهاز', trainingEn: 'Free remote onboarding session included',
        deliveryEstimateAr: ptype === 'HARDWARE' ? '2-5 أيام عمل داخل السعودية' : 'تفعيل رقمي خلال ساعات',
        deliveryEstimateEn: ptype === 'HARDWARE' ? '2-5 business days in KSA' : 'Digital activation within hours',
        returnTermsAr: 'استرجاع خلال 14 يومًا بحالة الأصل', returnTermsEn: '14-day return in original condition',
        purchaseTermsAr: 'الأسعار بالريال السعودي وتشمل إعداد التشغيل الأولي', purchaseTermsEn: 'Prices in SAR include initial setup',
        installationTermsAr: ptype === 'HARDWARE' ? 'تركيب في الموقع متاح بمدن رئيسية مقابل 150 ر.س' : 'لا ينطبق',
        installationTermsEn: ptype === 'HARDWARE' ? 'On-site installation available in major cities for 150 SAR' : 'Not applicable',
        deliveryTermsAr: 'الشحن عبر شركاء معتمدين مع رقم تتبع', deliveryTermsEn: 'Ships via certified partners with tracking',
        renewalTermsAr: isSub ? 'يتجدد تلقائيًا ويمكن الإلغاء قبل 7 أيام من نهاية الدورة' : 'لا ينطبق',
        renewalTermsEn: isSub ? 'Auto-renews; cancel anytime before cycle end' : 'N/A',
        availability: stock > 0 ? 'IN_STOCK' : 'OUT_OF_STOCK',
        quoteOnly: sku === 'SNAD-AI-EDGE', // high-value AI module = quotation-first CTA
        status: 'ACTIVE', publishedAt: daysAgo(30), featured: ['SNAD-POS-PRO', 'SNAD-AI-EDGE', 'SNAD-CLOUD-Y'].includes(sku),
        seoTitle: `${nameAr} | متجر سند`, seoDescription: descAr,
        categoryId: cats[ci].id,
      },
    }));
  }
  await prisma.product.create({ data: { tenantId: tenant.id, sku: 'SNAD-LEGACY', slug: 'snad-legacy-archived', nameAr: 'جهاز قديم (مؤرشف)', nameEn: 'Legacy Terminal (archived)', price: 900, cost: 600, stock: 0, status: 'ARCHIVED', categoryId: cats[0].id } });
  await prisma.product.create({ data: { tenantId: tenantB.id, sku: 'AFK-001', slug: 'afk-smart-kettle', nameAr: 'غلاية ذكية', nameEn: 'Smart Kettle', price: 260, cost: 150, stock: 40, status: 'ACTIVE', categoryId: catB.id } });

  const cityNames = ['الرياض', 'جدة', 'الدمام', 'مكة', 'المدينة', 'الخبر', 'أبها', 'تبوك'];
  const custDefs = [
    ['مطاعم الشعور', 'info@alshoour.sa', '0551110001', 'الرياض', 'VIP'],
    ['سلسلة كافيهات رَوق', 'ops@rawq.sa', '0551110002', 'جدة', 'ACTIVE'],
    ['صيدليات الرعاية', 'purchasing@alreaya.sa', '0551110003', 'الدمام', 'ACTIVE'],
    ['سوبرماركت البقش', 'admin@albaqsh.sa', '0551110004', 'مكة', 'ACTIVE'],
    ['فنادق الواحة', 'it@oasishotels.sa', '0551110005', 'المدينة', 'ACTIVE'],
    ['متجر تِك سبايس', 'hello@techspace.sa', '0551110006', 'الخبر', 'ACTIVE'],
    ['مخبوزات سِحر', 'owner@sahrbakery.sa', '0551110007', 'أبها', 'INACTIVE'],
    ['شركة نور للتجارة', 'nour@nourtrd.sa', '0551110008', 'تبوك', 'ACTIVE'],
    ['عصائر مشروب', 'care@masroub.sa', '0551110009', 'الرياض', 'VIP'],
    ['بوتيك ليان', 'lian@boutique.sa', '0551110010', 'جدة', 'ACTIVE'],
  ];
  const customers = [];
  for (const [name, email, phone, city, status] of custDefs) {
    customers.push(await prisma.customer.create({ data: { tenantId: tenant.id, name, email, phone, city, status, notes: 'عميل تطوير تجريبي' } }));
  }

  const leadDefs = [
    ['مجموعة اليمامة للضيافة', 'crm@yamama.sa', '0552220001', 'REFERRAL', 'QUALIFIED', 88, 6],
    ['مقهى دِلال', 'hello@dalal.cafe', '0552220002', 'WEBSITE', 'NEW', 34, 2],
    ['مطاعم زَلافة', 'ops@zalafa.sa', '0552220003', 'CAMPAIGN', 'CONTACTED', 61, 5],
    ['برجر زَمن', 'it@zamn.sa', '0552220004', 'WEBSITE', 'NEW', 42, 1],
    ['سوق نَدي للتمور', 'sales@nadi.sa', '0552220005', 'MARKETPLACE', 'QUALIFIED', 74, 9],
    ['استوديو بِكسل', 'team@pixel.studio', '0552220006', 'WEBSITE', 'LOST', 12, 15],
    ['حلويات الحَناوي', 'info@alhanawi.sa', '0552220007', 'WALK_IN', 'CONTACTED', 55, 4],
    ['تطبيقات سِير', 'biz@seerapps.sa', '0552220008', 'REFERRAL', 'NEW', 47, 3],
  ];
  const leads = [];
  for (const [name, email, phone, source, status, score, ago] of leadDefs) {
    leads.push(await prisma.lead.create({ data: { tenantId: tenant.id, name, email, phone, source, status, score, lastTouch: daysAgo(ago), notes: 'Lead seeded for development' } }));
  }

  const oppDefs = [
    ['تجهيز 6 فروع بنقاط بيع SNAD Pro', 0, 0, 'NEGOTIATION', 41400, 70, 12],
    ['اشتراك سنوي + وحدات AI Edge', 1, 1, 'PROPOSAL', 16800, 55, 20],
    ['تحديث منظومة 3 صيدليات', 2, 2, 'DISCOVERY', 12400, 40, 30],
    ['نقاط بيع لسوق التمور', 4, null, 'NEW', 9800, 30, 25],
    ['مشروع متكامل لفنادق الواحة', 0, 4, 'WON', 52200, 100, 40],
    ['عرض قهوة مختصة — 8 متاجر', 4, null, 'LOST', 15200, 0, 50],
  ];
  const opportunities = [];
  for (const [title, li, ci, stage, value, prob, ago] of oppDefs) {
    opportunities.push(await prisma.opportunity.create({
      data: { tenantId: tenant.id, leadId: leads[li]?.id, customerId: ci != null ? customers[ci].id : null, title, stage, value, probability: prob, expectedClose: daysAgo(-30), createdAt: daysAgo(ago) }
    }));
  }

  // Orders across last 45 days for reports/forecast
  const orders = [];
  const orderSpecs = [
    [0, 'DELIVERED', 44], [1, 'DELIVERED', 38], [3, 'DELIVERED', 31], [0, 'DELIVERED', 27],
    [2, 'DELIVERED', 21], [5, 'SHIPPED', 15], [8, 'CONFIRMED', 11], [9, 'SHIPPED', 8],
    [1, 'NEW', 5], [3, 'CONFIRMED', 3], [0, 'NEW', 1], [4, 'CONFIRMED', 2],
  ];
  let orderSeq = 1040;
  for (const [ci, status, ago] of orderSpecs) {
    const p1 = pick(products, ci + 1), p2 = pick(products, ci + 4);
    const q1 = 1 + (ci % 3), q2 = 1 + ((ci + 1) % 2);
    const subtotal = p1.price * q1 + p2.price * q2;
    const tax = Math.round(subtotal * 0.15 * 100) / 100;
    orders.push(await prisma.order.create({
      data: {
        tenantId: tenant.id, customerId: customers[ci].id, orderNo: `SO-${orderSeq++}`, status, channel: ci % 4 === 0 ? 'CRM' : 'STORE',
        paymentMethod: ci % 3 === 0 ? 'BANK_TRANSFER' : 'COD', subtotal, tax, total: subtotal + tax, createdAt: daysAgo(ago),
        items: { create: [
          { productId: p1.id, qty: q1, unitPrice: p1.price },
          { productId: p2.id, qty: q2, unitPrice: p2.price },
        ] }
      }
    }));
  }

  // Quotations
  let quoteSeq = 2080;
  const quotations = [];
  const quoteSpecs = [
    [0, 'SENT', 0, [0, 2]], [1, 'DRAFT', 1, [1, 4]], [2, 'ACCEPTED', 2, [3, 6]], [4, 'SENT', 4, [2, 8]],
  ];
  for (const [li, status, ci, pis] of quoteSpecs) {
    const its = pis.map(pi => ({ productId: products[pi].id, qty: 1 + (pi % 2), unitPrice: products[pi].price }));
    const subtotal = its.reduce((s, it) => s + it.qty * it.unitPrice, 0);
    const tax = Math.round(subtotal * 0.15 * 100) / 100;
    quotations.push(await prisma.quotation.create({
      data: { tenantId: tenant.id, quoteNo: `QT-${quoteSeq++}`, customerId: customers[ci].id, leadId: leads[li]?.id, status, subtotal, tax, total: subtotal + tax, validUntil: daysAgo(-14),
        items: { create: its } }
    }));
  }
  await prisma.quotation.update({ where: { id: quotations[2].id }, data: { opportunityId: opportunities[2].id } });

  // Invoices from delivered orders + standalone
  let invSeq = 3090;
  for (const o of orders.filter(o => ['DELIVERED', 'SHIPPED'].includes(o.status))) {
    await prisma.invoice.create({ data: { tenantId: tenant.id, invoiceNo: `INV-${invSeq++}`, orderId: o.id, customerId: o.customerId, status: o.status === 'DELIVERED' ? 'PAID' : 'UNPAID', total: o.total, dueDate: daysAgo(-20), createdAt: o.createdAt } });
  }
  await prisma.invoice.create({ data: { tenantId: tenant.id, invoiceNo: `INV-${invSeq++}`, customerId: customers[6].id, status: 'OVERDUE', total: 2315.5, dueDate: daysAgo(9) } });

  // Tickets (rows referencing demo support users are part of the guarded block)
  let tno = 5010;
  if (DEMO_CREDENTIALS) {
    const t1 = await prisma.ticket.create({ data: { tenantId: tenant.id, ticketNo: `TK-${tno++}`, customerId: customers[0].id, subject: 'طابعة الفواتير لا تطبع من الفرع الثاني', body: 'بعد التحديث الأخير توقفت الطابعة عن العمل في فرع العليا.', priority: 'HIGH', status: 'OPEN', assigneeId: users[3].id, createdAt: daysAgo(2) } });
    await prisma.ticketReply.create({ data: { ticketId: t1.id, authorId: users[3].id, body: 'شكرًا لتواصلكم، جارٍ فتح اتصال عن بعد اليوم لفحص الطابعة.', createdAt: daysAgo(1.8) } });
    const t2 = await prisma.ticket.create({ data: { tenantId: tenant.id, ticketNo: `TK-${tno++}`, customerId: customers[2].id, subject: 'طلب تدريب فريق الكاشير', body: 'نرغب في جلسة تدريب بعدية للفريق الجديد.', priority: 'MEDIUM', status: 'PENDING', assigneeId: users[3].id, createdAt: daysAgo(4) } });
    await prisma.ticketReply.create({ data: { ticketId: t2.id, authorId: users[2].id, body: 'تم إرسال جدول الجلسات المتاحة، بانتظار تأكيدكم.', createdAt: daysAgo(3.5) } });
    await prisma.ticket.create({ data: { tenantId: tenant.id, ticketNo: `TK-${tno++}`, customerId: customers[5].id, subject: 'استفسار عن ربط واتساب', body: 'هل يمكن ربط رقم واتساب تجاري واحد لأكثر من فرع؟', priority: 'LOW', status: 'RESOLVED', assigneeId: users[3].id, createdAt: daysAgo(8) } });
  }
  await prisma.ticket.create({ data: { tenantId: tenant.id, ticketNo: `TK-${tno++}`, customerId: customers[8].id, subject: 'فاتورة INV-3091 تحتاج تعديل العنوان', body: 'العنوان الضريبي القديم ظهر في الفاتورة.', priority: 'URGENT', status: 'OPEN', createdAt: daysAgo(0.5) } });

  // Integrations (marketplace) for tenant
  const integrationDefs = [
    ['wa_business', 'MESSAGING', 'واتساب للأعمال', 'WhatsApp Business', 'إشعارات الطلبات والتذاكر عبر واتساب', 'Order & ticket notifications over WhatsApp', false],
    ['zatca_fatoora', 'TAX', 'فاتورة — ZATCA', 'ZATCA Fatoora', 'التكامل مع منظومة الفاتورة الإلكترونية (تجريبي — بدون بيانات حقيقية)', 'E-invoicing integration (sandbox only, no real credentials)', false],
    ['shipping_spl', 'SHIPPING', 'الشحن السعودي SPL', 'Saudi Post SPL Shipping', 'إنشاء بوليصات شحن تلقائيًا للطلبات المشحونة', 'Auto-create shipping labels for shipped orders', true],
    ['analytics_ga', 'ANALYTICS', 'تحليلات المتجر', 'Store Analytics', 'تقارير زيارة المتجر وسلوك الشراء', 'Store visits & purchase behavior reports', true],
    ['webhooks_core', 'OTHER', 'خطافات الويب', 'Webhooks', 'إرسال أحداث الطلبات والعملاء إلى أنظمتكم', 'Push order & customer events to your systems', false],
  ];
  for (const [key, category, nameAr, nameEn, descAr, descEn, enabled] of integrationDefs) {
    const integ = await prisma.integration.create({ data: { tenantId: tenant.id, key, category, nameAr, nameEn, descAr, descEn, enabled } });
    if (enabled) {
      await prisma.integrationEvent.create({ data: { tenantId: tenant.id, integrationId: integ.id, direction: 'OUT', message: key === 'shipping_spl' ? 'تم إنشاء بوليصة شحن للطلب SO-1044 (تجريبي)' : 'تم إرسال تقرير زيارات الأسبوع (تجريبي)', createdAt: daysAgo(1) } });
    }
  }
  await prisma.integration.create({ data: { tenantId: tenantB.id, key: 'analytics_ga', category: 'ANALYTICS', nameAr: 'تحليلات المتجر', nameEn: 'Store Analytics', descAr: 'تقارير زيارة المتجر', descEn: 'Store visits reports', enabled: false } });

  // Notifications
  const notif = (type, titleAr, titleEn, bodyAr, bodyEn, link, ago, read = false) =>
    ({ type, titleAr, titleEn, bodyAr, bodyEn, link, read, createdAt: daysAgo(ago) });
  await prisma.notification.createMany({ data: [
    notif('ORDER', 'طلب جديد SO-1051', 'New order SO-1051', 'طلب جديد من مطاعم الشعور بقيمة قابلة للمراجعة', 'New order from مطاعم الشعور awaiting review', '/orders', 0.2),
    notif('LEAD', 'عميل محتمل جديد', 'New lead', 'مقهى دِلال سجل عبر الموقع', 'مقهى دِلال signed up via website', '/leads', 1.1),
    notif('TICKET', 'تذكرة عاجلة TK-5013', 'Urgent ticket TK-5013', 'فاتورة تحتاج تعديل العنوان', 'Invoice needs address fix', '/tickets', 0.5),
    notif('INVOICE', 'فاتورة متأخرة', 'Overdue invoice', 'فاتورة INV-3093 تجاوزت تاريخ الاستحقاق', 'Invoice INV-3093 is past due', '/invoices', 3, true),
    notif('SYSTEM', 'تم تفعيل الشحن السعودي', 'SPL shipping enabled', 'تكامل الشحن أصبح يعمل على متجركم', 'Shipping integration is now live', '/integrations', 6, true),
  ].map(n => ({ ...n, tenantId: tenant.id })) });

  // Audit baseline (references demo users — guarded with them)
  if (DEMO_CREDENTIALS) {
    await prisma.auditLog.createMany({ data: [
      { tenantId: tenant.id, userId: users[0].id, action: 'SYSTEM', entity: 'Tenant', entityId: tenant.id, meta: JSON.stringify({ event: 'seed', env: 'development' }), ip: '127.0.0.1', createdAt: daysAgo(1) },
      { tenantId: tenant.id, userId: users[0].id, action: 'UPDATE', entity: 'Integration', entityId: 'shipping_spl', meta: JSON.stringify({ enabled: true }), ip: '127.0.0.1', createdAt: daysAgo(6) },
      { tenantId: tenant.id, userId: users[1].id, action: 'CREATE', entity: 'Product', entityId: 'SNAD-AI-EDGE', meta: JSON.stringify({ price: 5900 }), ip: '127.0.0.1', createdAt: daysAgo(9) },
    ] });
  }

  // Tenant B small data for isolation tests
  await prisma.customer.create({ data: { tenantId: tenantB.id, name: 'عميل الأفق التجريبي', email: 'c1@alofok.sa', phone: '0553330001', city: 'الرياض' } });
  await prisma.product.update({ where: { id: (await prisma.product.findFirst({ where: { tenantId: tenantB.id } })).id }, data: { stock: 40 } });


  // ---------- Admin Control Center data ----------

  // Pricing plans — the platform's single price source (799 / 1150 / 2050 SAR monthly)
  const planDefs = [
    ['starter', 'البداية', 'Starter', 799, 0, false, 0, ['مستخدمان ونقطة بيع واحدة', 'المساعد الذكي والتقارير الأساسية'], ['2 users, 1 POS terminal', 'AI assistant & basic reports']],
    ['growth', 'النمو', 'Growth', 1150, 0, true, 1, ['١٠ مستخدمين و٥ نقاط بيع', 'مساعد ذكي كامل وسوق التكاملات'], ['10 users, 5 POS terminals', 'Full AI assistant & integrations marketplace']],
    ['scale', 'التوسع', 'Scale', 2050, 0, false, 2, ['مستخدمون غير محدودين', 'تكاملات مخصصة و مدير نجاح مخصص'], ['Unlimited users', 'Custom integrations & dedicated success manager']],
  ];
  for (const [key, nameAr, nameEn, basePrice, discountPct, featured, position, featuresAr, featuresEn] of planDefs) {
    const plan = await prisma.pricingPlan.create({
      data: {
        key, nameAr, nameEn, basePrice, discountPct, currency: 'SAR', period: 'MONTHLY',
        taxRate: 0.15, trialDays: 14, featured, position, status: 'PUBLISHED', visible: true,
        featuresAr: JSON.stringify(featuresAr), featuresEn: JSON.stringify(featuresEn),
        badgeAr: featured ? 'الأكثر اختيارًا' : null, badgeEn: featured ? 'Most popular' : null,
      },
    });
    await prisma.entityVersion.create({ data: { entity: 'PricingPlan', entityId: plan.id, versionNo: 1, snapshot: JSON.stringify(plan), note: 'seed' } });
  }

  // Site settings defaults (editable in Admin → Settings; contact email = admin mailbox)
  await prisma.siteSetting.createMany({ data: [
    { key: 'contact.email', value: 'snad.ai.app@gmail.com', type: 'text' },
    { key: 'contact.companyName', value: 'SNAD — منصة التجارة الذكية', type: 'text' },
    { key: 'contact.phone', value: '', type: 'text' },
    { key: 'contact.city', value: 'الرياض', type: 'text' },
    { key: 'contact.country', value: 'المملكة العربية السعودية', type: 'text' },
    { key: 'contact.workingHours', value: 'الأحد — الخميس، 9ص — 6م', type: 'text' },
    { key: 'email.senderName', value: 'SNAD Website', type: 'text' },
    { key: 'email.replyTo', value: 'snad.ai.app@gmail.com', type: 'text' },
    { key: 'seo.defaultTitle', value: 'SNAD — سند | منصة التجارة الذكية', type: 'text' },
    { key: 'seo.defaultDescription', value: 'سند: نظام التشغيل الذكي لأعمالك التجارية — استقطاب، فهم احتياج، توصية، فرص، إتمام بيع، دعم، واحتفاظ بالعملاء.', type: 'text' },
  ] });

  // Social links displayed on the public website (footer)
  await prisma.socialLink.createMany({ data: [
    { platform: 'instagram', url: 'https://instagram.com/snad.ai.app', label: 'Instagram', position: 0 },
    { platform: 'x', url: 'https://x.com/snad_ai_app', label: 'X', position: 1 },
    { platform: 'linkedin', url: 'https://linkedin.com/company/snad-ai-app', label: 'LinkedIn', position: 2 },
    { platform: 'youtube', url: 'https://youtube.com/@snad-ai-app', label: 'YouTube', position: 3 },
    { platform: 'tiktok', url: 'https://tiktok.com/@snad.ai.app', label: 'TikTok', position: 4 },
  ] });

  // Social API connectors — honest NOT_CONNECTED (official OAuth credentials not provided yet)
  await prisma.socialConnector.createMany({ data: [
    { platform: 'instagram', status: 'NOT_CONNECTED' },
    { platform: 'x', status: 'NOT_CONNECTED' },
    { platform: 'tiktok', status: 'NOT_CONNECTED' },
    { platform: 'linkedin', status: 'NOT_CONNECTED' },
    { platform: 'youtube', status: 'NOT_CONNECTED' },
  ] });

  // Email templates (defaults; editable in Admin → Email)
  await prisma.emailTemplate.createMany({ data: [
    {
      key: 'contact_admin', subjectAr: 'رسالة جديدة من موقع سند', subjectEn: 'New website message — SNAD',
      bodyHtml: '<h2>رسالة جديدة من موقع SNAD</h2><table border="0" cellpadding="6"><tr><td><strong>الاسم:</strong></td><td>{{name}}</td></tr><tr><td><strong>البريد:</strong></td><td>{{email}}</td></tr><tr><td><strong>الجوال:</strong></td><td>{{phone}}</td></tr><tr><td><strong>الموضوع:</strong></td><td>{{subject}}</td></tr><tr><td><strong>الوقت:</strong></td><td>{{time}}</td></tr></table><hr /><p>{{message}}</p>',
    },
    {
      key: 'contact_ack', subjectAr: 'تم استلام رسالتك — سند', subjectEn: 'We received your message — SNAD',
      bodyHtml: '<h2>شكرًا لتواصلك مع سند</h2><p>مرحبًا {{name}}،</p><p>لقد استلمنا رسالتك بخصوص: <strong>{{subject}}</strong> وسيتواصل معك فريق سند في أقرب وقت.</p><p>فريق سند — SNAD</p>',
    },
  ] });

  // Demo CMS page (published) — proves the Draft → Preview → Publish → Public loop
  const cmsPage = await prisma.cmsPage.create({
    data: {
      slug: 'about', titleAr: 'عن سند', titleEn: 'About SNAD', status: 'PUBLISHED', publishedAt: new Date(),
      seoTitle: 'عن سند — منصة التجارة الذكية', seoDescription: 'تعرّف على سند ودورة التجارة الذكية بالكامل.',
      sections: {
        create: [
          { type: 'hero', titleAr: 'منصة واحدة تشغّل دورة التجارة كاملة', titleEn: 'One platform running the full commerce loop', bodyAr: '<p>سند ليس موقعًا تعريفيًا — بل نظام تشغيل ذكي لأعمالك: استقطاب، فهم احتياج، توصية، فرص بيعية، إتمام البيع، دعم، واحتفاظ بالعملاء.</p>', bodyEn: '<p>SNAD is not a brochure site — it is an intelligent business operating system: acquisition, need understanding, recommendation, opportunities, closing, support and retention.</p>', data: JSON.stringify({ ctaLabel: 'ابدأ التجربة الآن', ctaHref: '/register' }), position: 0 },
          { type: 'features', titleAr: 'لماذا سند؟', titleEn: 'Why SNAD?', data: JSON.stringify({ items: [
            { titleAr: 'تكامل حقيقي', titleEn: 'Real integration', descAr: 'العميل والفرصة والفاتورة تشترك في سجل واحد.', descEn: 'Customer, opportunity and invoice share one record.' },
            { titleAr: 'عربي أولًا', titleEn: 'Arabic first', descAr: 'واجهة RTL كاملة بجانب الإنجليزية.', descEn: 'Full RTL UI alongside English.' },
            { titleAr: 'ذكاء قابل للتفسير', titleEn: 'Explainable AI', descAr: 'توصيات مبنية على قواعد واضحة على بياناتك.', descEn: 'Recommendations from clear rules on your data.' },
          ] }), position: 1 },
          { type: 'text', titleAr: 'رسالتنا', titleEn: 'Our mission', bodyAr: '<p>نمنح كل تاجر سعودي أدوات كانت حكرًا على الشركات الكبرى — بواجهة عربية بسيطة وذكاء حقيقي.</p>', bodyEn: '<p>We give every Saudi merchant tools that used to be enterprise-only — with a simple Arabic UI and real intelligence.</p>', position: 2 },
        ],
      },
    },
  });
  await prisma.entityVersion.create({ data: { entity: 'CmsPage', entityId: cmsPage.id, versionNo: 1, snapshot: JSON.stringify({ titleAr: cmsPage.titleAr, titleEn: cmsPage.titleEn, slug: cmsPage.slug }), note: 'seed' } });

  // Demo inbox message (visitor → platform inbox; SMTP off → PENDING, never lost)
  await prisma.message.create({
    data: { name: 'عبدالله السالم', email: 'abdullah@example.com', phone: '0551234567', subject: 'استفسار عن الأسعار', body: 'أرغب في معرفة تفاصيل خطة النمو وطريقة التفعيل.', locale: 'ar', delivery: 'PENDING', ip: '127.0.0.1' },
  });

  // ---------- Ultra Commerce Engine seed ----------

  // Product images (SVG demo assets generated to public/img/products) + gallery
  const { genProductImages } = await import('./seed-images.mjs');
  genProductImages();

  const bySku = Object.fromEntries(products.map((p) => [p.sku, p]));
  for (const p of products) {
    await prisma.productImage.createMany({ data: [
      { productId: p.id, url: `/img/products/${p.slug}.svg`, alt: `${p.nameAr} — صورة رئيسية`, position: 0, isMain: true },
      { productId: p.id, url: `/img/products/${p.slug}-2.svg`, alt: `${p.nameAr} — زاوية إضافية`, position: 1 },
      { productId: p.id, url: `/img/products/${p.slug}-3.svg`, alt: `${p.nameAr} — تفاصيل المنافذ`, position: 2 },
    ] });
  }
  // Promo video (URL provider, poster image, no autoplay)
  await prisma.productVideo.create({ data: { productId: bySku['SNAD-POS-PRO'].id, provider: 'URL', url: '/media/demo/pos-pro-overview.mp4', posterUrl: `/img/products/snad-pos-pro-poster.svg`, title: 'نظرة عامة على SNAD Pro', caption: 'جولة 90 ثانية على مزايا الجهاز', position: 0 } });
  await prisma.productVideo.create({ data: { productId: bySku['SNAD-AI-EDGE'].id, provider: 'URL', url: '/media/demo/ai-edge-explainer.mp4', posterUrl: `/img/products/snad-ai-edge-poster.svg`, title: 'كيف تعمل وحدة Edge؟', caption: 'شرح التنبؤ بالطلب والاقتراحات', position: 0 } });

  // Relations: related + complementary (real product IDs only)
  const rel = (a, b, kind, pos) => ({ productId: bySku[a].id, relatedId: bySku[b].id, kind, position: pos });
  await prisma.productRelation.createMany({ data: [
    rel('SNAD-POS-PRO', 'SNAD-POS-LITE', 'RELATED', 0), rel('SNAD-POS-PRO', 'SNAD-KDS', 'RELATED', 1),
    rel('SNAD-POS-PRO', 'SNAD-ROLL-50', 'COMPLEMENTARY', 0), rel('SNAD-POS-PRO', 'SNAD-SCANNER', 'COMPLEMENTARY', 1),
    rel('SNAD-POS-PRO', 'SNAD-DRAWER', 'COMPLEMENTARY', 2), rel('SNAD-POS-LITE', 'SNAD-ROLL-50', 'COMPLEMENTARY', 0),
    rel('SNAD-AI-EDGE', 'SNAD-CLOUD-Y', 'COMPLEMENTARY', 0), rel('SNAD-AI-EDGE', 'SNAD-WA-LINK', 'COMPLEMENTARY', 1),
    rel('SNAD-AI-EDGE', 'SNAD-POS-PRO', 'RELATED', 0), rel('SNAD-KDS', 'SNAD-POS-PRO', 'COMPLEMENTARY', 0),
    rel('SNAD-CLOUD-Y', 'SNAD-CLOUD-M', 'RELATED', 0), rel('SNAD-WA-LINK', 'SNAD-CLOUD-M', 'RELATED', 1),
  ] });

  // Collections
  const colRetail = await prisma.collection.create({ data: { tenantId: tenant.id, nameAr: 'أساسيات التجزئة', nameEn: 'Retail Essentials', slug: 'retail-essentials', descAr: 'كل ما يحتاجه المتجر لتشغيل نقطة بيع كاملة', descEn: 'Everything a store needs for a full POS setup', status: 'PUBLISHED', position: 0 } });
  const colAI = await prisma.collection.create({ data: { tenantId: tenant.id, nameAr: 'حلول الذكاء الاصطناعي', nameEn: 'AI Solutions', slug: 'ai-solutions', descAr: 'وحدات التحليلات والاشتراكات السحابية الذكية', descEn: 'Analytics modules and smart cloud subscriptions', status: 'PUBLISHED', position: 1 } });
  const colItems = (col, skus) => skus.map((sku, i) => ({ collectionId: col.id, productId: bySku[sku].id, position: i }));
  await prisma.collectionItem.createMany({ data: [...colItems(colRetail, ['SNAD-POS-PRO', 'SNAD-POS-LITE', 'SNAD-KDS', 'SNAD-SCANNER', 'SNAD-DRAWER', 'SNAD-ROLL-50']), ...colItems(colAI, ['SNAD-AI-EDGE', 'SNAD-CLOUD-Y', 'SNAD-WA-LINK'])] });

  // Offers — REAL windows only. offer-ai-10 = live countdown; scanner expired = honest expiry test.
  const off1 = await prisma.offer.create({ data: { tenantId: tenant.id, nameAr: 'خصم وحدة Edge ١٠٪', nameEn: 'AI Edge 10% off', descAr: 'عرض إطلاق وحدة التحليلات الفورية', descEn: 'Launch offer for the realtime analytics module', type: 'PERCENT', value: 10, scopeType: 'PRODUCT', productId: bySku['SNAD-AI-EDGE'].id, startsAt: daysAgo(2), endsAt: daysAgo(-12), termsAr: 'سار العرض حتى نفاد الكمية أو انتهاء المدة', termsEn: 'Valid until stock runs out or the window ends', usageLimit: 50, status: 'PUBLISHED' } });
  await prisma.offer.create({ data: { tenantId: tenant.id, nameAr: 'عرض منتهي — قارئ باركود', nameEn: 'Expired — scanner offer', type: 'PERCENT', value: 15, scopeType: 'PRODUCT', productId: bySku['SNAD-SCANNER'].id, startsAt: daysAgo(30), endsAt: daysAgo(3), status: 'PUBLISHED' } });
  await prisma.offer.create({ data: { tenantId: tenant.id, nameAr: 'باقة التجزئة — خصم ١٥٪', nameEn: 'Retail bundle — 15% off', descAr: 'خصم على مجموعة أساسيات التجزئة كاملة', descEn: 'Discount on the Retail Essentials collection', type: 'PERCENT', value: 15, scopeType: 'COLLECTION', collectionId: colRetail.id, startsAt: daysAgo(1), endsAt: daysAgo(-30), status: 'PUBLISHED' } });
  await prisma.offer.create({ data: { tenantId: tenant.id, nameAr: 'اشتراك سنوي — وفّر ٦٧٢ ر.س', nameEn: 'Yearly plan — save 672 SAR', type: 'FIXED', value: 672, scopeType: 'PRODUCT', productId: bySku['SNAD-CLOUD-Y'].id, startsAt: daysAgo(5), endsAt: daysAgo(-60), status: 'PUBLISHED' } });

  // Coupons
  await prisma.coupon.create({ data: { tenantId: tenant.id, code: 'SNAD10', type: 'PERCENT', value: 10, minOrderValue: 500, startsAt: daysAgo(1), endsAt: daysAgo(-60), usageLimit: 100, status: 'ACTIVE' } });
  await prisma.coupon.create({ data: { tenantId: tenant.id, code: 'WELCOME50', type: 'FIXED', value: 50, minOrderValue: 300, startsAt: daysAgo(40), endsAt: daysAgo(10), status: 'ACTIVE' } }); // expired by window

  // Currencies — MANUAL rates until a provider is actually connected (never real-time claims)
  await prisma.currency.createMany({ data: [
    { code: 'SAR', nameAr: 'ريال سعودي', nameEn: 'Saudi Riyal', symbol: 'ر.س', rateToBase: 1, isBase: true, source: 'MANUAL', position: 0 },
    { code: 'USD', nameAr: 'دولار أمريكي', nameEn: 'US Dollar', symbol: '$', rateToBase: 3.75, source: 'MANUAL', position: 1 },
    { code: 'AED', nameAr: 'درهم إماراتي', nameEn: 'UAE Dirham', symbol: 'د.إ', rateToBase: 1.02, source: 'MANUAL', position: 2 },
    { code: 'EUR', nameAr: 'يورو', nameEn: 'Euro', symbol: '€', rateToBase: 4.02, source: 'MANUAL', position: 3 },
    { code: 'GBP', nameAr: 'جنيه إسترليني', nameEn: 'British Pound', symbol: '£', rateToBase: 4.72, source: 'MANUAL', position: 4 },
  ] });

  // Taxes
  await prisma.taxRate.createMany({ data: [
    { nameAr: 'ضريبة القيمة المضافة — السعودية', nameEn: 'VAT — Saudi Arabia', country: 'SA', rate: 0.15 },
    { nameAr: 'افتراضي — بدون ضريبة', nameEn: 'Default — no tax', country: '*', rate: 0 },
  ] });

  // Shipping zones & methods
  const zKSA = await prisma.shippingZone.create({ data: { tenantId: tenant.id, nameAr: 'داخل السعودية', nameEn: 'Saudi Arabia domestic', countries: JSON.stringify(['SA']), position: 0 } });
  const zGCC = await prisma.shippingZone.create({ data: { tenantId: tenant.id, nameAr: 'دول الخليج', nameEn: 'GCC', countries: JSON.stringify(['AE', 'KW', 'QA', 'BH', 'OM']), position: 1 } });
  const zINT = await prisma.shippingZone.create({ data: { tenantId: tenant.id, nameAr: 'الدولي', nameEn: 'International', countries: JSON.stringify(['*']), position: 2 } });
  await prisma.shippingMethod.createMany({ data: [
    { zoneId: zKSA.id, nameAr: 'شحن قياسي', nameEn: 'Standard shipping', type: 'FIXED', cost: 25, etaMinDays: 2, etaMaxDays: 5, position: 0 },
    { zoneId: zKSA.id, nameAr: 'شحن سريع', nameEn: 'Express shipping', type: 'FIXED', cost: 45, etaMinDays: 1, etaMaxDays: 2, position: 1 },
    { zoneId: zKSA.id, nameAr: 'شحن مجاني للطلبات الكبيرة', nameEn: 'Free shipping over 1000 SAR', type: 'FREE', cost: 0, freeOver: 1000, etaMinDays: 3, etaMaxDays: 6, position: 2 },
    { zoneId: zKSA.id, nameAr: 'شحن بالوزن (شركات التجهيز)', nameEn: 'Weight-based (bulk fit-outs)', type: 'WEIGHT', cost: 10, costPerKg: 4, etaMinDays: 3, etaMaxDays: 7, position: 3 },
    { zoneId: zGCC.id, nameAr: 'شحن خليجي قياسي', nameEn: 'GCC standard', type: 'FIXED', cost: 60, etaMinDays: 3, etaMaxDays: 7, position: 0 },
    { zoneId: zINT.id, nameAr: 'شحن دولي', nameEn: 'International shipping', type: 'FIXED', cost: 120, etaMinDays: 5, etaMaxDays: 14, position: 0 },
  ] });

  // Delivery options (§15) — estimates only, never "guaranteed"
  await prisma.deliveryOption.createMany({ data: [
    { tenantId: tenant.id, nameAr: 'توصيل قياسي', nameEn: 'Standard delivery', type: 'STANDARD', cost: 0, etaMinDays: 2, etaMaxDays: 5, conditionsAr: 'بعد تأكيد الطلب وتجهيزه', conditionsEn: 'After order confirmation and fulfilment', position: 0 },
    { tenantId: tenant.id, nameAr: 'توصيل سريع', nameEn: 'Express delivery', type: 'EXPRESS', cost: 20, etaMinDays: 1, etaMaxDays: 2, conditionsAr: 'للمدن الرئيسية — رسوم إضافية', conditionsEn: 'Major cities only — extra fee', position: 1 },
    { tenantId: tenant.id, nameAr: 'تفعيل رقمي', nameEn: 'Digital delivery', type: 'DIGITAL', cost: 0, etaMinDays: 0, etaMaxDays: 1, conditionsAr: 'للمنتجات البرمجية والخدمات فقط', conditionsEn: 'Software and services only', position: 2 },
    { tenantId: tenant.id, nameAr: 'تركيب في الموقع', nameEn: 'On-site installation', type: 'INSTALLATION', cost: 150, etaMinDays: 1, etaMaxDays: 3, conditionsAr: 'الرياض / جدة / الدمام — بتنسيق مسبق', conditionsEn: 'Riyadh / Jeddah / Dammam — scheduled in advance', position: 3 },
    { tenantId: tenant.id, nameAr: 'استلام من المعرض', nameEn: 'Showroom pickup', type: 'PICKUP', cost: 0, etaMinDays: 1, etaMaxDays: 1, conditionsAr: 'معرض الرياض — بعد تأكيد الطلب بـ24 ساعة', conditionsEn: 'Riyadh showroom — 24h after order confirmation', position: 4 },
  ] });

  // Training options (§19)
  const tGlobal = [
    ['بدون تدريب', 'No training', 'المنتج جاهز للاستخدام المباشر', 'Ready to use as-is', 'NONE', 0, null],
    ['وثائق ودليل استخدام', 'Documentation', 'أدلة PDF وقاعدة معرفة تفاعلية', 'PDF guides and interactive knowledge base', 'DOCUMENTATION', 0, null],
    ['تدريب فيديو مسجل', 'Video training', 'سلسلة فيديو تعليمية قصيرة', 'Short recorded video series', 'VIDEO', 0, 3],
    ['تدريب عن بعد (جلسة مباشرة)', 'Remote live session', 'جلسة تفاعلية 90 دقيقة مع مدرب معتمد', '90-minute interactive session with a certified trainer', 'ONLINE', 250, 1.5],
    ['تدريب في الموقع', 'On-site training', 'يوم تدريبي كامل في مقر العميل', 'Full training day at the customer site', 'ONSITE', 950, 6],
  ];
  for (const [nameAr, nameEn, descAr, descEn, method, price, hours] of tGlobal) {
    await prisma.trainingOption.create({ data: { tenantId: tenant.id, productId: null, nameAr, nameEn, descAr, descEn, deliveryMethod: method, price, durationHours: hours, availability: 'الأحد — الخميس 9ص-6م', schedulingNote: 'تُحدد الجلسة بعد تأكيد الطلب', position: tGlobal.findIndex((t) => t[0] === nameAr) } });
  }
  await prisma.trainingOption.create({ data: { tenantId: tenant.id, productId: bySku['SNAD-POS-PRO'].id, nameAr: 'تدريب تشغيلي في الموقع + تركيب', nameEn: 'On-site setup & training', descAr: 'تركيب كامل مع يوم تدريبي للفريق', descEn: 'Full installation plus a team training day', deliveryMethod: 'ONSITE', price: 1250, durationHours: 8, availability: 'بجدولة أسبوعية مسبقة', position: 5 } });

  // Reviews — verified only render publicly; one pending shows moderation
  await prisma.review.createMany({ data: [
    { tenantId: tenant.id, productId: bySku['SNAD-POS-PRO'].id, authorName: 'مطاعم الشعور', rating: 5, body: 'ثبّتنا 6 أجهزة في فروعنا — الاستقرار والدعم ممتازان.', verified: true, status: 'PUBLISHED', createdAt: daysAgo(12) },
    { tenantId: tenant.id, productId: bySku['SNAD-POS-PRO'].id, authorName: 'سلسلة كافيهات رَوق', rating: 4, body: 'الجهاز سريع والطابعة ممتازة، نتمنى دعم طبقات أكبر من اللفات.', verified: true, status: 'PUBLISHED', createdAt: daysAgo(7) },
    { tenantId: tenant.id, productId: bySku['SNAD-SCANNER'].id, authorName: 'صيدليات الرعاية', rating: 4, body: 'قراءة سريعة للباركود حتى بالأغلفة الملتفة.', verified: true, status: 'PUBLISHED', createdAt: daysAgo(5) },
    { tenantId: tenant.id, productId: bySku['SNAD-CLOUD-Y'].id, authorName: 'سوبرماركت البقش', rating: 5, body: 'النسخ الاحتياطي اليومي أنقذ بياناتنا مرة فعليًا.', verified: true, status: 'PUBLISHED', createdAt: daysAgo(3) },
    { tenantId: tenant.id, productId: bySku['SNAD-POS-PRO'].id, authorName: 'زائر (غير موثق)', rating: 1, body: 'تعليق غير موثق بانتظار المراجعة', verified: false, status: 'PENDING', createdAt: daysAgo(1) },
  ] });

  // Store settings (appearance published+draft, store config, payment orchestration)
  const appearance = {
    tokens: {
      primary: '#0f766e', secondary: '#0e7490', background: '#f8fafc', surface: '#ffffff',
      text: '#0f172a', textMuted: '#475569', border: '#e2e8f0', button: '#0f766e', buttonText: '#ffffff',
      cardBackground: '#ffffff', cardBorder: '#e2e8f0', heroBackground: '#0f172a', heroText: '#ffffff',
      accent: '#f59e0b', offerBadge: '#dc2626',
    },
    hero: { titleAr: 'متجر سند — تجهيز أعمالك بذكاء', titleEn: 'SNAD Store — equip your business intelligently', bodyAr: 'أجهزة نقاط بيع، اشتراكات سحابية، ووحدات ذكاء اصطناعي — كل شيء من مكان واحد.', bodyEn: 'POS hardware, cloud subscriptions and AI modules — all in one place.', image: null, visible: true },
    banners: [{ id: 'launch-offer', titleAr: 'عرض إطلاق وحدة Edge — خصم ١٠٪ لفترة محدودة', titleEn: 'AI Edge launch — 10% off for a limited time', href: '/store/snad-ai-edge', visible: true, position: 0 }],
    sections: [
      { id: 'hero', label: 'الواجهة الرئيسية', visible: true, position: 0 },
      { id: 'banners', label: 'البانرات الترويجية', visible: true, position: 1 },
      { id: 'featured', label: 'منتجات مميزة', visible: true, position: 2 },
      { id: 'categories', label: 'التصنيفات', visible: true, position: 3 },
      { id: 'collections', label: 'المجموعات', visible: true, position: 4 },
      { id: 'offers', label: 'العروض الجارية', visible: true, position: 5 },
    ],
    version: 1,
  };
  await prisma.siteSetting.createMany({ data: [
    { key: 'store.appearance', value: JSON.stringify(appearance), type: 'json', updatedBy: 'seed' },
    { key: 'store.appearance.draft', value: JSON.stringify(appearance), type: 'json', updatedBy: 'seed' },
    { key: 'store.settings', value: JSON.stringify({ paymentsMode: 'OFF', customerNotesMax: 500, defaultCurrency: 'SAR', whatsappNumber: '966500000000', quoteFallbackCheckout: true, termsVersion: 1 }), type: 'json' },
    { key: 'store.paymentMethods', value: JSON.stringify([
      { id: 'COD', nameAr: 'الدفع عند الاستلام', nameEn: 'Cash on delivery', status: 'ENABLED', kind: 'OFFLINE' },
      { id: 'BANK_TRANSFER', nameAr: 'تحويل بنكي', nameEn: 'Bank transfer', status: 'ENABLED', kind: 'OFFLINE' },
      { id: 'INVOICE', nameAr: 'فاتورة آجلة', nameEn: 'Invoice on terms', status: 'ENABLED', kind: 'OFFLINE' },
      { id: 'CARD', nameAr: 'بطاقة ائتمانية', nameEn: 'Credit card', status: 'NOT_CONNECTED', kind: 'GATEWAY', blocker: 'Requires governance authorization + gateway credentials' },
      { id: 'APPLE_PAY', nameAr: 'Apple Pay', nameEn: 'Apple Pay', status: 'NOT_CONNECTED', kind: 'GATEWAY', blocker: 'Requires gateway support + credentials' },
      { id: 'MADA', nameAr: 'مدى', nameEn: 'Mada', status: 'NOT_CONNECTED', kind: 'GATEWAY', blocker: 'Requires gateway support + credentials' },
    ]), type: 'json' },
  ] });

  // Delivery-timer demo orders (§16): one executing, one window-elapsed (honest state)
  const execOrder = orders.find((o) => o.status === 'CONFIRMED');
  const elapsedOrder = orders.find((o) => o.status === 'SHIPPED');
  if (execOrder) {
    await prisma.order.update({ where: { id: execOrder.id }, data: { executionStartedAt: new Date(Date.now() - 6 * 3600000), promisedDurationHours: 24, targetDeliveryAt: new Date(Date.now() + 18 * 3600000), deliveryStatus: 'IN_EXECUTION', deliveryName: 'توصيل سريع', deliveryType: 'EXPRESS', deliveryEtaMinDays: 1, deliveryEtaMaxDays: 2 } });
  }
  if (elapsedOrder) {
    await prisma.order.update({ where: { id: elapsedOrder.id }, data: { executionStartedAt: new Date(Date.now() - 30 * 3600000), promisedDurationHours: 24, targetDeliveryAt: new Date(Date.now() - 6 * 3600000), deliveryStatus: 'WINDOW_ELAPSED', deliveryName: 'شحن قياسي', deliveryType: 'STANDARD' } });
  }

  // Quote requests from the storefront (§23)
  await prisma.quoteRequest.createMany({ data: [
    { tenantId: tenant.id, requestId: 'SN-Q-2026-000001', name: 'فيصل المطيري', company: 'مجموعة تمور نجد', email: 'faisal@najddates.sa', phone: '0559990001', city: 'الرياض', country: 'SA', source: 'PRODUCT', payload: JSON.stringify({ items: [{ productId: bySku['SNAD-AI-EDGE'].id, qty: 2 }], notes: 'نحتاج التنبؤ بالطلب لـ4 فروع مع تدريب في الموقع' }), createdAt: daysAgo(1) },
    { tenantId: tenant.id, requestId: 'SN-Q-2026-000002', name: 'منى الحربي', company: 'بوتيك ليان', email: 'mona@boutique.sa', phone: '0559990002', city: 'جدة', country: 'SA', source: 'CART', payload: JSON.stringify({ items: [{ productId: bySku['SNAD-POS-LITE'].id, qty: 3 }, { productId: bySku['SNAD-ROLL-50'].id, qty: 10 }], notes: 'تفضيل التسليم نهاية الأسبوع' }), createdAt: daysAgo(2) },
  ] });

  // Store events for analytics (30 days of realistic traffic)
  const evTypes = ['product_viewed', 'search', 'add_to_cart', 'checkout_started', 'order_created', 'offer_viewed', 'coupon_applied', 'assistant_used', 'smart_request', 'search_zero'];
  const weights = [45, 18, 14, 8, 5, 4, 2, 2, 1, 1];
  const weighted = evTypes.flatMap((t, i) => Array(weights[i]).fill(t));
  const evRows = [];
  for (let d = 29; d >= 0; d--) {
    const n = 18 + Math.round(Math.sin(d) * 6) + 12;
    for (let i = 0; i < n; i++) {
      const type = weighted[Math.floor(Math.random() * weighted.length)];
      const p = products[Math.floor(Math.random() * products.length)];
      evRows.push({ tenantId: tenant.id, type, sessionKey: `seed-sess-${d}-${i % 24}`, productId: type.includes('product') || type === 'add_to_cart' || type === 'offer_viewed' ? p.id : null, meta: type === 'search' ? JSON.stringify({ q: pick(['نقطة بيع', 'pos', 'اشتراك', 'باركود', 'ai'], i) }) : type === 'search_zero' ? JSON.stringify({ q: 'منتج غير موجود' }) : null, createdAt: new Date(Date.now() - d * 86400000 - i * 600000) });
    }
  }
  await prisma.storeEvent.createMany({ data: evRows });

  // RF-2 — DocCounter rows are NO LONGER seeded from counts. The count-based
  // seeding was the RF-1-class defect (count ≠ highest allocated number), and
  // under the ledger it would fabricate a cache value ABOVE the evidence and
  // force a false UNVERIFIED verdict. The allocator bootstraps the runtime
  // cache from ledger/state/document evidence on demand, and the idempotent
  // backfill below provisions ledger + VERIFIED scope states from the seeded
  // demo documents (the trusted evidence for a fresh demo reset).

  console.log('Seed complete:', {
    tenants: 3, users: 6, products: products.length + 2, customers: customers.length + 1,
    orders: orders.length, quotations: quotations.length, leads: leads.length, opportunities: opportunities.length,
    plans: 3, cmsPages: 1, socialLinks: 5, messages: 1,
  });

  // RF-2 — provision the number ledger from the seeded evidence (idempotent
  // backfill: live documents → NumberLedger rows + VERIFIED scope states with
  // a real High-Water Mark). Requires the RF-2 migration to be deployed.
  // Test-Administration identity (ADR D7) — backfill EXECUTE is not granted
  // to the application or seeder identities.
  const backfillClient = new PrismaClient({
    adapter: new PrismaPg({ connectionString: process.env.SANAD_BACKFILL_DATABASE_URL ?? process.env.DATABASE_URL, max: 4 }),
  });
  const backfill = await backfillClient.$queryRaw`SELECT rf2_backfill_scopes() AS report`;
  await backfillClient.$disconnect();
  const report = backfill[0]?.report ?? {};
  console.log('RF-2 number ledger backfill:', {
    verifiedScopes: report.verified ?? null,
    unverifiedScopes: report.unverified ?? null,
    anomalies: Array.isArray(report.anomalies) ? report.anomalies.length : 0,
  });
  if ((report.unverified ?? 0) > 0 || (Array.isArray(report.anomalies) && report.anomalies.length > 0)) {
    console.warn('[seed] RF-2 backfill reported UNVERIFIED scopes/anomalies:', JSON.stringify(report));
  }
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
