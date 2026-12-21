/**
 * SNAD — Checkout request schema (§22). Shared between the route handler and
 * the test suite so the notes/currency caps stay contract-tested. The browser
 * can only CHOOSE here: every price/cost/total is recomputed server-side.
 */
import { z } from 'zod';

export const checkoutSchema = z.object({
  slug: z.string().min(1),
  customer: z.object({
    name: z.string().min(2).max(120),
    phone: z.string().min(7).max(30),
    email: z.string().email().max(190).optional().or(z.literal('')),
    city: z.string().min(2).max(60),
    country: z.string().length(2),
    address: z.string().max(300).optional().or(z.literal('')),
  }),
  shippingMethodId: z.string().min(1),
  deliveryOptionId: z.string().optional().nullable(),
  paymentMethod: z.enum(['COD', 'BANK_TRANSFER', 'INVOICE']),
  notes: z.string().max(500).optional().or(z.literal('')),
  termsAccepted: z.literal(true),
  displayCurrency: z.string().length(3).optional(),
});

export type CheckoutRequest = z.infer<typeof checkoutSchema>;
