/**
 * SNAD — Orders Engine. Checkout totals are recomputed SERVER-SIDE from the
 * pricing/shipping/offer engines (the browser can never impose a price, coupon,
 * shipping cost or payment method). PAYMENTS=OFF: only offline methods, no
 * gateway call, no fake paid state. Delivery timer is server-authoritative.
 */
import { prisma } from '@/lib/db';
import { computeTotals, evaluateCoupon, resolveProductPrice, round2 } from './pricing-engine';
import { validateShippingMethod, validateDeliveryOption, estimateWindow } from './shipping-engine';
import { nextDocNumber } from '@/lib/numbering';
import { getStoreSettings } from './appearance';
import { stripTags } from '@/lib/rich-text';

/** Customer free-text notes: strip markup, collapse whitespace, cap length (§17). */
function cleanNotes(raw: string | undefined | null, max: number): string | null {
  if (!raw) return null;
  const t = stripTags(raw).replace(/[\u200b\u200e\u200f]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  return t || null;
}

export type CheckoutInput = {
  tenantId: string;
  cartKey: string;
  customer: { name: string; phone: string; email?: string; city: string; country: string; address?: string };
  customerId?: string | null;
  shippingMethodId: string;
  deliveryOptionId?: string | null;
  paymentMethod: 'COD' | 'BANK_TRANSFER' | 'INVOICE';
  notes?: string;
  couponCode?: string | null;
  termsAccepted: boolean;
  displayCurrency?: string;
};

export class CheckoutError extends Error {
  constructor(public code: string, public details?: unknown) { super(code); }
}

export async function createOrderFromCart(input: CheckoutInput) {
  const settings = await getStoreSettings(input.tenantId);
  if (settings.paymentsMode !== 'OFF') {
    // Governance switch is authoritative — never drift from it silently.
    throw new CheckoutError('PAYMENTS_MODE_UNEXPECTED');
  }
  const methodCfg = (settings.paymentMethods as { id: string; status: string; kind: string }[] | null)?.find((m) => m.id === input.paymentMethod);
  if (!methodCfg || methodCfg.status !== 'ENABLED' || methodCfg.kind !== 'OFFLINE') {
    throw new CheckoutError('PAYMENTS_DISABLED', { method: input.paymentMethod });
  }
  if (!input.termsAccepted) throw new CheckoutError('TERMS_NOT_ACCEPTED');

  const cart = await prisma.cart.findUnique({ where: { cartKey: input.cartKey }, include: { items: { include: { product: { include: { category: { select: { nameAr: true } } } }, trainingOption: true } } } });
  if (!cart || cart.items.length === 0) throw new CheckoutError('EMPTY_OR_INVALID_CART');

  const items = cart.items.filter((i) => i.product.status === 'ACTIVE');
  if (items.length === 0) throw new CheckoutError('EMPTY_OR_INVALID_CART');
  for (const i of items) {
    if (i.product.availability === 'DISCONTINUED') throw new CheckoutError('PRODUCT_UNAVAILABLE', { sku: i.product.sku });
    if (i.product.productType !== 'SOFTWARE' && i.product.productType !== 'SERVICE' && i.product.stock < i.qty) {
      throw new CheckoutError('STOCK_INSUFFICIENT', { sku: i.product.sku, available: i.product.stock });
    }
  }

  // Resolve authoritative prices (tamper defense)
  const lines: { unitPrice: number; qty: number; vatRate: number; trainingPrice: number; product: typeof items[number]['product']; trainingName: string | null }[] = [];
  for (const i of items) {
    const resolved = await resolveProductPrice(i.product);
    lines.push({
      unitPrice: resolved.effectivePrice, qty: i.qty, vatRate: i.product.vatRate,
      trainingPrice: i.trainingOption?.price ?? 0,
      product: i.product, trainingName: i.trainingOption?.nameAr ?? null,
    });
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.unitPrice * l.qty, 0));

  // Coupon — validated server-side only
  const code = input.couponCode ?? cart.couponCode;
  const couponEval = code ? await evaluateCoupon(input.tenantId, code, subtotal) : null;
  const discount = couponEval?.ok ? couponEval.discount : 0;

  // Weight for weight-based shipping
  const weightKg = lines.reduce((s, l) => s + (l.product.weightKg ?? 0) * l.qty, 0);
  const shipping = await validateShippingMethod(input.tenantId, input.shippingMethodId, input.customer.country, weightKg, subtotal);
  if (!shipping) throw new CheckoutError('SHIPPING_METHOD_INVALID');

  const digitalOnly = lines.every((l) => l.product.productType === 'SOFTWARE' || l.product.productType === 'SERVICE');
  const delivery = input.deliveryOptionId ? await validateDeliveryOption(input.tenantId, input.deliveryOptionId, input.customer.country, digitalOnly) : null;
  const deliveryExtra = delivery?.cost ?? 0;

  const totals = computeTotals(
    lines.map((l) => ({ unitPrice: l.unitPrice, qty: l.qty, vatRate: l.vatRate, trainingPrice: l.trainingPrice })),
    discount,
    shipping.cost + deliveryExtra,
  );

  // Currency display snapshot (settlement remains SAR)
  let displayCurrency = 'SAR'; let exchangeRate = 1;
  if (input.displayCurrency && input.displayCurrency !== 'SAR') {
    const cur = await prisma.currency.findUnique({ where: { code: input.displayCurrency } });
    if (cur && cur.active) { displayCurrency = cur.code; exchangeRate = cur.rateToBase; }
  }

  const window = estimateWindow(shipping.etaMinDays, shipping.etaMaxDays);
  const orderNo = await nextDocNumber(input.tenantId, 'order');
  const notesMax = settings.customerNotesMax ?? 500;

  const order = await prisma.order.create({
    data: {
      tenantId: input.tenantId,
      customerId: input.customerId ?? cart.customerId ?? null,
      orderNo, status: 'NEW', channel: 'STORE',
      paymentMethod: input.paymentMethod,
      paymentStatus: 'AWAITING_OFFLINE', paymentsMode: 'OFF',
      subtotal: totals.subtotal, discount: totals.discount, couponCode: couponEval?.ok ? couponEval.code : null,
      shippingCost: totals.shippingCost, trainingCost: totals.trainingCost,
      tax: totals.vat, total: totals.total,
      currency: 'SAR', displayCurrency, exchangeRate,
      shippingName: shipping.nameAr,
      deliveryType: delivery?.type ?? 'STANDARD', deliveryName: delivery?.nameAr ?? null,
      deliveryEtaMinDays: shipping.etaMinDays, deliveryEtaMaxDays: shipping.etaMaxDays,
      deliveryEarliest: new Date(window.earliest), deliveryLatest: new Date(window.latest),
      note: cleanNotes(input.notes, notesMax),
      customerNotes: cleanNotes(input.notes, notesMax),
      contactName: input.customer.name.slice(0, 120),
      contactPhone: input.customer.phone.slice(0, 30),
      addressCity: input.customer.city.slice(0, 60),
      addressCountry: input.customer.country.toUpperCase().slice(0, 2),
      termsVersion: settings.termsVersion ?? 1,
      termsAcceptedAt: new Date(),
      items: {
        create: lines.map((l) => ({
          productId: l.product.id, qty: l.qty, unitPrice: l.unitPrice,
          nameAr: l.product.nameAr, nameEn: l.product.nameEn, sku: l.product.sku,
          vatRate: l.product.vatRate,
          trainingName: l.trainingName, trainingPrice: l.trainingPrice,
          options: null,
        })),
      },
    },
  });

  // Side effects: stock, cart, counters
  for (const l of lines) {
    if (l.product.productType === 'HARDWARE') {
      await prisma.product.update({ where: { id: l.product.id }, data: { stock: { decrement: l.qty } } });
    }
  }
  await prisma.cart.update({ where: { id: cart.id }, data: { status: 'CONVERTED', note: null } });
  await prisma.cartItem.deleteMany({ where: { cartKey: input.cartKey } });
  if (couponEval?.ok) await prisma.coupon.update({ where: { id: couponEval.couponId }, data: { usedCount: { increment: 1 } } });

  return { order, totals, shipping, delivery, estimate: window };
}

// ---------- Delivery timer (§16) — server-authoritative ----------

export async function startExecution(orderId: string, tenantId: string, promisedHours: number, actor: { id: string; name: string }) {
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId } });
  if (!order) throw new CheckoutError('ORDER_NOT_FOUND');
  if (!['CONFIRMED', 'NEW'].includes(order.status)) throw new CheckoutError('INVALID_STATE', { status: order.status });
  const now = new Date();
  const target = new Date(now.getTime() + promisedHours * 3600000);
  const updated = await prisma.order.update({
    where: { id: orderId },
    data: {
      executionStartedAt: now,
      promisedDurationHours: promisedHours,
      targetDeliveryAt: target,
      deliveryStatus: 'IN_EXECUTION',
    },
  });
  return { order: updated, old: { executionStartedAt: order.executionStartedAt, promisedDurationHours: order.promisedDurationHours, targetDeliveryAt: order.targetDeliveryAt, deliveryStatus: order.deliveryStatus }, new: { executionStartedAt: now, promisedDurationHours: promisedHours, targetDeliveryAt: target, deliveryStatus: 'IN_EXECUTION' } };
}

export async function updateDeliveryEstimate(orderId: string, tenantId: string, promisedHours: number, reason: string, actor: { id: string; name: string }) {
  const order = await prisma.order.findFirst({ where: { id: orderId, tenantId } });
  if (!order) throw new CheckoutError('ORDER_NOT_FOUND');
  if (!order.executionStartedAt) throw new CheckoutError('EXECUTION_NOT_STARTED');
  const target = new Date(order.executionStartedAt.getTime() + promisedHours * 3600000);
  const updated = await prisma.order.update({ where: { id: orderId }, data: { promisedDurationHours: promisedHours, targetDeliveryAt: target } });
  return { order: updated, old: { promisedDurationHours: order.promisedDurationHours, targetDeliveryAt: order.targetDeliveryAt }, new: { promisedDurationHours: promisedHours, targetDeliveryAt: target, reason: reason.slice(0, 200) } };
}

/** Read-model for the customer timer. Never auto-completes the order. */
export function deliveryTimerPayload(order: {
  executionStartedAt: Date | null; promisedDurationHours: number | null;
  targetDeliveryAt: Date | null; deliveryStatus: string; status: string;
}, now = Date.now()) {
  const target = order.targetDeliveryAt;
  const elapsed = target ? target.getTime() < now : false;
  const displayStatus = order.deliveryStatus === 'DELIVERED' ? 'DELIVERED'
    : order.deliveryStatus === 'IN_EXECUTION' && elapsed ? 'WINDOW_ELAPSED'
    : order.deliveryStatus;
  return {
    executionStartedAt: order.executionStartedAt?.toISOString() ?? null,
    promisedDurationHours: order.promisedDurationHours,
    targetDeliveryAt: target?.toISOString() ?? null,
    serverTime: new Date(now).toISOString(),
    displayStatus, // NOT_STARTED | IN_EXECUTION | WINDOW_ELAPSED | DELIVERED
    workflowStatus: order.status, // the real status stays workflow-driven
  };
}
