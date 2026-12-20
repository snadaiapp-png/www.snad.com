// SNAD — Role & permission matrix. Enforced server-side on every API route.
// Site-management permissions (content/media/branding/pricing/…) are separate
// from tenant business permissions: owning an admin role does NOT automatically
// grant every Super Admin power (least privilege).

export type Role =
  | 'OWNER' | 'MANAGER' | 'SALES' | 'SUPPORT' | 'PLATFORM_ADMIN' | 'SITE_EDITOR' | 'STORE_MANAGER';

export const PERMISSIONS = [
  'dashboard.view',
  'products.view', 'products.manage',
  'categories.view', 'categories.manage',
  'orders.view', 'orders.manage',
  'customers.view', 'customers.manage',
  'crm.view', 'leads.view', 'leads.manage', 'opportunities.view', 'opportunities.manage',
  'quotations.view', 'quotations.manage',
  'invoices.view', 'invoices.manage',
  'tickets.view', 'tickets.manage',
  'reports.view',
  'ai.use',
  'marketplace.view', 'marketplace.manage',
  'integrations.view', 'integrations.manage',
  'notifications.view',
  'audit.view',
  'users.view', 'users.manage',
  'roles.view',
  'settings.view', 'settings.manage',
  'profile.view', 'profile.manage',
  'admin.platform',
  'storefront.buy',
  // ---- Admin Control Center (site management) ----
  'content.view', 'content.manage',
  'media.view', 'media.manage',
  'branding.view', 'branding.manage',
  'pricing.view', 'pricing.manage',
  'contacts.view', 'contacts.manage',
  'email.view', 'email.manage',
  'social.view', 'social.manage',
  'seo.view', 'seo.manage',
  // ---- Store Control Center granular permissions (§35) — never auto-granted
  // to every Content Editor; separate from site-management permissions.
  'store.read',
  'product.create', 'product.update', 'product.archive',
  'pricing.update', 'pricing.publish',
  'offer.create', 'offer.update', 'offer.publish',
  'order.read', 'order.update',
  'quote.create', 'quote.approve',
  'shipping.update',
  'currency.update',
  'store.appearance.update',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const SUPER: readonly Permission[] = PERMISSIONS.filter((p) => p !== 'storefront.buy');

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: PERMISSIONS.filter((p) => p !== 'admin.platform' && !isSitePerm(p) && !isStorePerm(p)),
  MANAGER: [
    'dashboard.view', 'products.view', 'products.manage', 'categories.view', 'categories.manage',
    'orders.view', 'orders.manage', 'customers.view', 'customers.manage',
    'crm.view', 'leads.view', 'leads.manage', 'opportunities.view', 'opportunities.manage',
    'quotations.view', 'quotations.manage', 'invoices.view', 'invoices.manage',
    'tickets.view', 'tickets.manage', 'reports.view', 'ai.use',
    'marketplace.view', 'marketplace.manage', 'integrations.view', 'integrations.manage',
    'notifications.view', 'audit.view', 'users.view', 'roles.view',
    'settings.view', 'settings.manage', 'profile.view', 'profile.manage', 'storefront.buy',
  ],
  SALES: [
    'dashboard.view', 'products.view', 'categories.view', 'orders.view', 'orders.manage',
    'customers.view', 'customers.manage', 'crm.view', 'leads.view', 'leads.manage',
    'opportunities.view', 'opportunities.manage', 'quotations.view', 'quotations.manage',
    'invoices.view', 'ai.use', 'notifications.view',
    'profile.view', 'profile.manage', 'storefront.buy',
  ],
  SUPPORT: [
    'dashboard.view', 'tickets.view', 'tickets.manage', 'customers.view',
    'products.view', 'orders.view', 'notifications.view', 'ai.use',
    'profile.view', 'profile.manage',
  ],
  PLATFORM_ADMIN: SUPER,
  // Store manager: full store operations — NO site content, NO platform admin,
  // NO pricing-plan (site) permissions. Least privilege per §35.
  STORE_MANAGER: [
    'dashboard.view', 'profile.view', 'profile.manage', 'notifications.view', 'audit.view',
    'store.read',
    'product.create', 'product.update', 'product.archive',
    'pricing.update', 'pricing.publish',
    'offer.create', 'offer.update', 'offer.publish',
    'order.read', 'order.update',
    'quote.create', 'quote.approve',
    'shipping.update',
    'currency.update',
    'store.appearance.update',
  ],
  // Site editor: manages website content & media & SEO — but CANNOT touch
  // pricing, users, roles, platform admin or tenant settings.
  SITE_EDITOR: [
    'dashboard.view', 'profile.view', 'profile.manage',
    'content.view', 'content.manage',
    'media.view', 'media.manage',
    'seo.view', 'seo.manage',
    'branding.view',
    'contacts.view',
    'social.view',
    'email.view',
  ],
};

function isSitePerm(p: string): boolean {
  return ['content.', 'media.', 'branding.', 'pricing.', 'contacts.', 'email.', 'social.', 'seo.']
    .some((prefix) => p.startsWith(prefix));
}

function isStorePerm(p: string): boolean {
  return ['store.', 'product.', 'offer.', 'order.', 'quote.', 'shipping.', 'currency.', 'store.appearance.']
    .some((prefix) => p.startsWith(prefix));
}

export function permissionsFor(role: string): readonly Permission[] {
  return ROLE_PERMISSIONS[role as Role] ?? [];
}

export function hasPermission(role: string, permission: Permission): boolean {
  return permissionsFor(role).includes(permission);
}

export const ROLE_LABELS: Record<Role, { ar: string; en: string }> = {
  OWNER: { ar: 'المالك', en: 'Owner' },
  MANAGER: { ar: 'مدير', en: 'Manager' },
  SALES: { ar: 'مبيعات', en: 'Sales' },
  SUPPORT: { ar: 'دعم فني', en: 'Support' },
  PLATFORM_ADMIN: { ar: 'مدير المنصة الأعلى', en: 'Super Admin' },
  SITE_EDITOR: { ar: 'محرر الموقع', en: 'Site Editor' },
  STORE_MANAGER: { ar: 'مدير المتجر', en: 'Store Manager' },
};

/** Roles allowed to open the Admin Control Center at all (still permission-gated per page). */
export const ADMIN_CENTER_ROLES: readonly Role[] = ['PLATFORM_ADMIN', 'SITE_EDITOR', 'STORE_MANAGER'];
