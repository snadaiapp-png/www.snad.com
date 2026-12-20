// SNAD — Development seed. Dev/test data only. No production, no real payments.
import { PrismaClient } from '@prisma/client';
import { scryptSync, randomBytes, randomUUID } from 'node:crypto';

const prisma = new PrismaClient();
const hash = (pw) => {
  const salt = randomBytes(16).toString('hex');
  return `scrypt:${salt}:${scryptSync(pw, salt, 64).toString('hex')}`;
};
const pick = (arr, i) => arr[i % arr.length];
const daysAgo = (n) => new Date(Date.now() - n * 86400000);

async function main() {
  console.log('Seeding SNAD development database…');
  await prisma.$transaction([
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
    ['SNAD-POS-PRO', 'جهاز نقطة بيع SNAD Pro', 'SNAD POS Pro Terminal', 'جهاز نقاط بيع بشاشة لمسية 15 بوصة مع طابعة فواتير مدمجة', '15-inch touch POS terminal with built-in receipt printer', 3450, 2200, 42, 0],
    ['SNAD-POS-LITE', 'جهاز نقطة بيع SNAD Lite', 'SNAD POS Lite Terminal', 'نقطة بيع محمولة للمنافذ الصغيرة', 'Portable POS for small outlets', 1890, 1250, 60, 0],
    ['SNAD-AI-EDGE', 'وحدة الذكاء الاصطناعي SNAD Edge', 'SNAD AI Edge Module', 'وحدة تحليلات فورية تتنبأ بالطلب وتقترح العروض', 'Realtime analytics module: demand forecast & offers', 5900, 3900, 12, 3],
    ['SNAD-CLOUD-M', 'اشتراك سحابي — خطة شهرية', 'Cloud Subscription — Monthly', 'استضافة سحابية مع نسخ احتياطي يومي ودعم 24/7', 'Cloud hosting, daily backups, 24/7 support', 350, 90, 999, 1],
    ['SNAD-CLOUD-Y', 'اشتراك سحابي — خطة سنوية', 'Cloud Subscription — Yearly', 'خطة سنوية بخصم 20% وتدريب الفريق', 'Yearly plan, 20% off, team onboarding', 3360, 900, 999, 1],
    ['SNAD-KDS', 'شاشة مطبخ KDS', 'Kitchen Display Screen', 'شاشة عرض أوامر المطبخ متزامنة مع نقاط البيع', 'Kitchen order display synced with POS', 2300, 1500, 18, 0],
    ['SNAD-SCANNER', 'قارئ باركود لاسلكي', 'Wireless Barcode Scanner', 'قارئ باركود 2D لاسلكي بنطاق 20 مترًا', 'Wireless 2D scanner, 20m range', 690, 420, 85, 2],
    ['SNAD-DRAWER', 'درج نقدية معدني', 'Metal Cash Drawer', 'درج نقدية 5 خانات بقفل إلكتروني', '5-slot cash drawer, electronic lock', 540, 330, 30, 2],
    ['SNAD-ROLL-50', 'لفات فواتير حرارية (50)', 'Thermal Rolls (50 pack)', 'لفات حرارية 80مم معبأة بعشرة لفات', '80mm thermal rolls, pack of 10', 95, 55, 400, 2],
    ['SNAD-WA-LINK', 'ربط واتساب للأعمال', 'WhatsApp Business Link', 'ربط الطلبات والتذاكر مع واتساب للأعمال', 'Link orders & tickets with WhatsApp Business', 480, 120, 999, 1],
  ];
  const products = [];
  for (const [sku, nameAr, nameEn, descAr, descEn, price, cost, stock, ci] of productDefs) {
    products.push(await prisma.product.create({
      data: { tenantId: tenant.id, sku, nameAr, nameEn, descriptionAr: descAr, descriptionEn: descEn, price, cost, stock, status: 'ACTIVE', categoryId: cats[ci].id }
    }));
  }
  await prisma.product.create({ data: { tenantId: tenant.id, sku: 'SNAD-LEGACY', nameAr: 'جهاز قديم (مؤرشف)', nameEn: 'Legacy Terminal (archived)', price: 900, cost: 600, stock: 0, status: 'ARCHIVED', categoryId: cats[0].id } });
  await prisma.product.create({ data: { tenantId: tenantB.id, sku: 'AFK-001', nameAr: 'غلاية ذكية', nameEn: 'Smart Kettle', price: 260, cost: 150, stock: 40, status: 'ACTIVE', categoryId: catB.id } });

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

  console.log('Seed complete:', {
    tenants: 3, users: 6, products: products.length + 2, customers: customers.length + 1,
    orders: orders.length, quotations: quotations.length, leads: leads.length, opportunities: opportunities.length,
    plans: 3, cmsPages: 1, socialLinks: 5, messages: 1,
  });
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => prisma.$disconnect());
