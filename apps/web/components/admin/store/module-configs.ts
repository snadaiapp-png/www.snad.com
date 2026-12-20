'use client';

import type { CrudModuleConfig } from './crud-module';

export const PRICING: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/products', titleAr: 'الأسعار المركزية', titleEn: 'Central pricing',
  descAr: 'السعر الأساسي هو مصدر الحقيقة الوحيد — أي إجمالي نهائي يُحسب على الخادم دائمًا (حماية التلاعب بالسعر).',
  columns: [
    { key: 'nameAr', labelAr: 'المنتج' },
    { key: 'sku', labelAr: 'SKU' },
    { key: 'price', labelAr: 'السعر الأساسي', type: 'number' },
    { key: 'offerPrice', labelAr: 'سعر العرض', type: 'number' },
    { key: 'vatRate', labelAr: 'الضريبة', type: 'number' },
    { key: 'status', labelAr: 'الحالة' },
  ],
  fields: [
    { key: 'price', labelAr: 'السعر الأساسي (ر.س)', type: 'number', required: true },
    { key: 'offerPrice', labelAr: 'سعر العرض (فارغ = بدون)', type: 'number' },
    { key: 'vatRate', labelAr: 'نسبة الضريبة (0.15)', type: 'number', required: true },
  ],
  createPermission: 'pricing.update', writePermission: 'pricing.update',
  disableCreate: true, disableDelete: true,
  transformIn: (row) => ({ ...row, offerPrice: row.offerPrice == null ? '' : String(row.offerPrice) }),
  transformOut: (data) => ({ ...data, offerPrice: data.offerPrice === '' || data.offerPrice == null ? null : Number(data.offerPrice) }),
};

export const INVENTORY: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/products', titleAr: 'المخزون', titleEn: 'Inventory',
  descAr: 'مستويات المخزون للأجهزة — البرمجيات والخدمات غير محدودة.',
  columns: [
    { key: 'nameAr', labelAr: 'المنتج' },
    { key: 'sku', labelAr: 'SKU' },
    { key: 'productType', labelAr: 'النوع' },
    { key: 'stock', labelAr: 'المخزون', type: 'number' },
    { key: 'weightKg', labelAr: 'الوزن (كجم)', type: 'number' },
    { key: 'availability', labelAr: 'التوفر' },
  ],
  fields: [
    { key: 'stock', labelAr: 'المخزون', type: 'number', required: true },
    { key: 'weightKg', labelAr: 'الوزن (كجم)', type: 'number' },
    { key: 'availability', labelAr: 'حالة التوفر', type: 'select', required: true, options: [
      { value: 'IN_STOCK', labelAr: 'متوفر' }, { value: 'OUT_OF_STOCK', labelAr: 'غير متوفر' },
      { value: 'PRE_ORDER', labelAr: 'طلب مسبق' }, { value: 'DISCONTINUED', labelAr: 'متوقف' },
    ] },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
  disableCreate: true, disableDelete: true,
};

export function resolveConfig(key: string): CrudModuleConfig | undefined {
  const registry: Record<string, CrudModuleConfig> = { CATEGORIES, COLLECTIONS, OFFERS, COUPONS, CURRENCIES, TAXES, DELIVERY, TRAINING, REVIEWS, CUSTOMERS, SEO, PRICING, INVENTORY };
  return registry[key];
}

const OPT = {
  offerType: [{ value: 'PERCENT', labelAr: 'نسبة مئوية' }, { value: 'FIXED', labelAr: 'مبلغ ثابت' }, { value: 'BUNDLE', labelAr: 'باقة' }],
  scope: [{ value: 'ALL', labelAr: 'كل المنتجات' }, { value: 'PRODUCT', labelAr: 'منتج محدد' }, { value: 'CATEGORY', labelAr: 'تصنيف' }, { value: 'COLLECTION', labelAr: 'مجموعة' }],
  offerStatus: [{ value: 'DRAFT', labelAr: 'مسودة' }, { value: 'PUBLISHED', labelAr: 'منشور' }, { value: 'PAUSED', labelAr: 'موقوف' }, { value: 'ARCHIVED', labelAr: 'مؤرشف' }],
  couponType: [{ value: 'PERCENT', labelAr: 'نسبة مئوية' }, { value: 'FIXED', labelAr: 'مبلغ ثابت' }],
  couponStatus: [{ value: 'ACTIVE', labelAr: 'نشط' }, { value: 'PAUSED', labelAr: 'موقوف' }, { value: 'ARCHIVED', labelAr: 'مؤرشف' }],
  productType: [{ value: 'SOFTWARE', labelAr: 'برمجيات' }, { value: 'HARDWARE', labelAr: 'أجهزة' }, { value: 'SERVICE', labelAr: 'خدمات' }, { value: 'BUNDLE', labelAr: 'باقة' }],
  collectionStatus: [{ value: 'DRAFT', labelAr: 'مسودة' }, { value: 'PUBLISHED', labelAr: 'منشور' }, { value: 'ARCHIVED', labelAr: 'مؤرشف' }],
  deliveryType: [{ value: 'STANDARD', labelAr: 'قياسي' }, { value: 'EXPRESS', labelAr: 'سريع' }, { value: 'DIGITAL', labelAr: 'رقمي' }, { value: 'INSTALLATION', labelAr: 'تركيب في الموقع' }, { value: 'PICKUP', labelAr: 'استلام' }],
  trainingMethod: [{ value: 'NONE', labelAr: 'بدون' }, { value: 'DOCUMENTATION', labelAr: 'وثائق' }, { value: 'VIDEO', labelAr: 'فيديو' }, { value: 'ONLINE', labelAr: 'عن بعد' }, { value: 'ONSITE', labelAr: 'في الموقع' }, { value: 'CUSTOM', labelAr: 'مخصص' }],
  reviewStatus: [{ value: 'PENDING', labelAr: 'بانتظار المراجعة' }, { value: 'PUBLISHED', labelAr: 'منشور' }, { value: 'REJECTED', labelAr: 'مرفوض' }],
};

const dateF = { type: 'date' as const };

export const CATEGORIES: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/categories', titleAr: 'التصنيفات', titleEn: 'Categories',
  descAr: 'تصنيفات كتالوج المتجر — تظهر في المتجر وفلترة البحث.',
  columns: [{ key: 'nameAr', labelAr: 'الاسم (عربي)' }, { key: 'nameEn', labelAr: 'Name' }, { key: '_count.products', labelAr: 'المنتجات', type: 'number' }, { key: 'position', labelAr: 'الترتيب', type: 'number' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true },
    { key: 'position', labelAr: 'الترتيب', type: 'number' },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
};

export const COLLECTIONS: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/collections', titleAr: 'المجموعات', titleEn: 'Collections',
  descAr: 'مجموعات منسقة تُعرض في المتجر (مسودة → منشور).',
  columns: [{ key: 'nameAr', labelAr: 'الاسم' }, { key: 'slug', labelAr: 'المعرف' }, { key: 'status', labelAr: 'الحالة' }, { key: '_count.items', labelAr: 'العناصر', type: 'number' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true },
    { key: 'slug', labelAr: 'المعرف (slug)', type: 'text', required: true },
    { key: 'descAr', labelAr: 'الوصف (عربي)', type: 'textarea' },
    { key: 'descEn', labelAr: 'الوصف (إنجليزي)', type: 'textarea' },
    { key: 'status', labelAr: 'الحالة', type: 'select', options: OPT.collectionStatus },
    { key: 'position', labelAr: 'الترتيب', type: 'number' },
    { key: 'productIds', labelAr: 'معرفات المنتجات (JSON)', type: 'json', placeholder: '["id1","id2"]' },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
  transformIn: (row) => ({ ...row, productIds: JSON.stringify(((row.items as { productId: string }[] | undefined) ?? []).map((i) => i.productId)) }),
  transformOut: (data) => {
    let ids: string[] = [];
    try { ids = JSON.parse(String(data.productIds ?? '[]')); } catch { ids = []; }
    const { productIds, ...rest } = data;
    void productIds;
    return { ...rest, ...(ids.length ? { productIds: ids } : {}) };
  },
};

export const OFFERS: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/offers', titleAr: 'العروض', titleEn: 'Offers',
  descAr: 'عروض بجداول زمنية حقيقية — لا عدّادات وهمية. النافذة المنتهية تُرفض تلقائيًا على الخادم.',
  columns: [{ key: 'nameAr', labelAr: 'الاسم' }, { key: 'type', labelAr: 'النوع' }, { key: 'value', labelAr: 'القيمة', type: 'number' }, { key: 'scopeType', labelAr: 'النطاق' }, { key: 'status', labelAr: 'الحالة' }, { key: 'startsAt', labelAr: 'البداية', type: 'date' }, { key: 'endsAt', labelAr: 'النهاية', type: 'date' }, { key: 'usedCount', labelAr: 'مرات الاستخدام', type: 'number' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true },
    { key: 'descAr', labelAr: 'الوصف', type: 'textarea' },
    { key: 'type', labelAr: 'النوع', type: 'select', options: OPT.offerType, required: true },
    { key: 'value', labelAr: 'القيمة (٪ أو مبلغ)', type: 'number', required: true, half: true },
    { key: 'scopeType', labelAr: 'النطاق', type: 'select', options: OPT.scope, required: true, half: true },
    { key: 'productId', labelAr: 'معرف المنتج (للنطاق المحدد)', type: 'text', half: true },
    { key: 'categoryId', labelAr: 'معرف التصنيف', type: 'text', half: true },
    { key: 'collectionId', labelAr: 'معرف المجموعة', type: 'text', half: true },
    { key: 'startsAt', labelAr: 'بداية النافذة', type: 'date', half: true },
    { key: 'endsAt', labelAr: 'نهاية النافذة', type: 'date', half: true },
    { key: 'usageLimit', labelAr: 'حد الاستخدام', type: 'number', half: true },
    { key: 'status', labelAr: 'الحالة', type: 'select', options: OPT.offerStatus, half: true },
    { key: 'termsAr', labelAr: 'شروط العرض', type: 'textarea' },
  ],
  createPermission: 'offer.create', writePermission: 'offer.update',
};

export const COUPONS: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/coupons', titleAr: 'الكوبونات', titleEn: 'Coupons',
  descAr: 'كوبونات تُدقق على الخادم فقط (نافذة زمنية + حد أدنى + حد استخدام).',
  columns: [{ key: 'code', labelAr: 'الكود' }, { key: 'type', labelAr: 'النوع' }, { key: 'value', labelAr: 'القيمة', type: 'number' }, { key: 'minOrderValue', labelAr: 'حد أدنى', type: 'number' }, { key: 'status', labelAr: 'الحالة' }, { key: 'endsAt', labelAr: 'النهاية', type: 'date' }, { key: 'usedCount', labelAr: 'الاستخدام', type: 'number' }],
  fields: [
    { key: 'code', labelAr: 'الكود', type: 'text', required: true, half: true },
    { key: 'type', labelAr: 'النوع', type: 'select', options: OPT.couponType, required: true, half: true },
    { key: 'value', labelAr: 'القيمة', type: 'number', required: true, half: true },
    { key: 'minOrderValue', labelAr: 'الحد الأدنى للطلب', type: 'number', half: true },
    { key: 'startsAt', labelAr: 'البداية', type: 'date', half: true },
    { key: 'endsAt', labelAr: 'النهاية', type: 'date', half: true },
    { key: 'usageLimit', labelAr: 'حد الاستخدام', type: 'number', half: true },
    { key: 'status', labelAr: 'الحالة', type: 'select', options: OPT.couponStatus, half: true },
  ],
  createPermission: 'offer.create', writePermission: 'offer.update',
};

export const CURRENCIES: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/currencies', titleAr: 'العملات', titleEn: 'Currencies',
  descAr: 'أسعار يدويّة (MANUAL) حتى اتصال مزود صرف فعلي — لا نزعم أسعارًا لحظية.',
  columns: [{ key: 'code', labelAr: 'العملة' }, { key: 'nameAr', labelAr: 'الاسم' }, { key: 'symbol', labelAr: 'الرمز' }, { key: 'rateToBase', labelAr: 'السعر مقابل SAR', type: 'number' }, { key: 'source', labelAr: 'المصدر' }, { key: 'active', labelAr: 'مفعلة', type: 'bool' }, { key: 'updatedAt', labelAr: 'آخر تحديث', type: 'date' }],
  fields: [
    { key: 'code', labelAr: 'الرمز الدولي', type: 'text', required: true, half: true },
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true, half: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true, half: true },
    { key: 'symbol', labelAr: 'الرمز', type: 'text', required: true, half: true },
    { key: 'rateToBase', labelAr: 'السعر مقابل الريال (1 وحدة = ? ر.س)', type: 'number', required: true },
    { key: 'position', labelAr: 'الترتيب', type: 'number', half: true },
    { key: 'active', labelAr: 'مفعلة', type: 'checkbox', half: true },
  ],
  createPermission: 'currency.update', writePermission: 'currency.update',
  idKey: 'code',
  deleteIdParam: 'code',
};

export const TAXES: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/taxes', titleAr: 'الضرائب', titleEn: 'Taxes',
  descAr: 'نسبة الضريبة لكل دولة (* = الافتراضي).',
  columns: [{ key: 'nameAr', labelAr: 'الاسم' }, { key: 'country', labelAr: 'الدولة' }, { key: 'rate', labelAr: 'النسبة', type: 'number' }, { key: 'active', labelAr: 'مفعلة', type: 'bool' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true },
    { key: 'country', labelAr: 'رمز الدولة (SA أو *)', type: 'text', required: true, half: true },
    { key: 'rate', labelAr: 'النسبة (0.15 = 15٪)', type: 'number', required: true, half: true },
    { key: 'active', labelAr: 'مفعلة', type: 'checkbox', half: true },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
};

export const DELIVERY: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/delivery', titleAr: 'خيارات التسليم', titleEn: 'Delivery options',
  descAr: 'تُعرض قبل تأكيد الطلب — كل المواعيد تقديرات لا مواعيد مضمونة.',
  columns: [{ key: 'nameAr', labelAr: 'الاسم' }, { key: 'type', labelAr: 'النوع' }, { key: 'cost', labelAr: 'الرسوم', type: 'number' }, { key: 'etaMinDays', labelAr: 'أدنى أيام', type: 'number' }, { key: 'etaMaxDays', labelAr: 'أقصى أيام', type: 'number' }, { key: 'active', labelAr: 'مفعلة', type: 'bool' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true, half: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true, half: true },
    { key: 'type', labelAr: 'النوع', type: 'select', options: OPT.deliveryType, required: true, half: true },
    { key: 'cost', labelAr: 'الرسوم', type: 'number', half: true },
    { key: 'etaMinDays', labelAr: 'أدنى أيام', type: 'number', half: true },
    { key: 'etaMaxDays', labelAr: 'أقصى أيام', type: 'number', half: true },
    { key: 'conditionsAr', labelAr: 'الشروط (عربي)', type: 'textarea' },
    { key: 'conditionsEn', labelAr: 'الشروط (إنجليزي)', type: 'textarea' },
    { key: 'active', labelAr: 'مفعلة', type: 'checkbox', half: true },
    { key: 'position', labelAr: 'الترتيب', type: 'number', half: true },
  ],
  createPermission: 'shipping.update', writePermission: 'shipping.update',
};

export const TRAINING: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/training', titleAr: 'خيارات التدريب', titleEn: 'Training options',
  descAr: 'خيارات عامة أو مرتبطة بمنتج — تظهر في صفحة المنتج والسلة.',
  columns: [{ key: 'nameAr', labelAr: 'الاسم' }, { key: 'deliveryMethod', labelAr: 'الأسلوب' }, { key: 'durationHours', labelAr: 'المدة (س)', type: 'number' }, { key: 'price', labelAr: 'السعر', type: 'number' }, { key: 'product.nameAr', labelAr: 'المنتج' }, { key: 'active', labelAr: 'مفعلة', type: 'bool' }],
  fields: [
    { key: 'nameAr', labelAr: 'الاسم (عربي)', type: 'text', required: true, half: true },
    { key: 'nameEn', labelAr: 'الاسم (إنجليزي)', type: 'text', required: true, half: true },
    { key: 'descAr', labelAr: 'الوصف', type: 'textarea' },
    { key: 'deliveryMethod', labelAr: 'أسلوب التسليم', type: 'select', options: OPT.trainingMethod, required: true, half: true },
    { key: 'price', labelAr: 'السعر', type: 'number', half: true },
    { key: 'durationHours', labelAr: 'المدة (ساعات)', type: 'number', half: true },
    { key: 'productId', labelAr: 'معرف المنتج (اختياري — فارغ = عام)', type: 'text', half: true },
    { key: 'availability', labelAr: 'التوفر', type: 'text', half: true },
    { key: 'schedulingNote', labelAr: 'ملاحظة الجدولة', type: 'text' },
    { key: 'active', labelAr: 'مفعلة', type: 'checkbox', half: true },
    { key: 'position', labelAr: 'الترتيب', type: 'number', half: true },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
};

export const REVIEWS: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/reviews', titleAr: 'إدارة التقييمات', titleEn: 'Reviews moderation',
  descAr: 'تقييمات موثقة فقط تظهر للعملاء — نشر/رفض/تمييز موثوقية.',
  columns: [{ key: 'product.nameAr', labelAr: 'المنتج' }, { key: 'authorName', labelAr: 'المُقيّم' }, { key: 'rating', labelAr: 'التقييم', type: 'number' }, { key: 'body', labelAr: 'النص' }, { key: 'verified', labelAr: 'موثق', type: 'bool' }, { key: 'status', labelAr: 'الحالة' }],
  fields: [
    { key: 'status', labelAr: 'الحالة', type: 'select', options: OPT.reviewStatus, required: true, half: true },
    { key: 'verified', labelAr: 'شراء موثق', type: 'checkbox', half: true },
  ],
  createPermission: 'product.update', writePermission: 'product.update',
  disableCreate: true,
};



export const CUSTOMERS: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/customers', titleAr: 'العملاء', titleEn: 'Customers',
  descAr: 'عرض 360: الطلبات وعروض السعر والتذاكر لكل عميل.',
  columns: [{ key: 'name', labelAr: 'العميل' }, { key: 'email', labelAr: 'البريد' }, { key: 'phone', labelAr: 'الجوال' }, { key: 'city', labelAr: 'المدينة' }, { key: 'status', labelAr: 'الحالة' }, { key: '_count.orders', labelAr: 'الطلبات', type: 'number' }, { key: '_count.quotations', labelAr: 'العروض', type: 'number' }, { key: '_count.tickets', labelAr: 'التذاكر', type: 'number' }],
  fields: [
    { key: 'status', labelAr: 'الحالة', type: 'select', required: true, options: [{ value: 'ACTIVE', labelAr: 'نشط' }, { value: 'VIP', labelAr: 'مميز' }, { value: 'INACTIVE', labelAr: 'غير نشط' }], half: true },
    { key: 'notes', labelAr: 'ملاحظات', type: 'textarea' },
  ],
  createPermission: 'order.read', writePermission: 'order.read',
  disableCreate: true,
  disableDelete: true,
};

export const SEO: CrudModuleConfig = {
  endpoint: '/api/v1/admin/store/seo', titleAr: 'تحسين محركات البحث للمنتجات', titleEn: 'Product SEO',
  columns: [{ key: 'nameAr', labelAr: 'المنتج' }, { key: 'sku', labelAr: 'SKU' }, { key: 'seoTitle', labelAr: 'عنوان SEO' }, { key: 'seoDescription', labelAr: 'وصف SEO' }, { key: 'featured', labelAr: 'مميز', type: 'bool' }],
  fields: [
    { key: 'seoTitle', labelAr: 'عنوان SEO', type: 'text', half: true },
    { key: 'seoDescription', labelAr: 'وصف SEO', type: 'textarea' },
    { key: 'featured', labelAr: 'منتج مميز', type: 'checkbox', half: true },
  ],
  createPermission: 'seo.manage', writePermission: 'seo.manage',
  disableCreate: true,
  disableDelete: true,
};
