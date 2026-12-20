// SANAD — Role & permission matrix. Enforced server-side on every API route.

export type Role = 'OWNER' | 'MANAGER' | 'SALES' | 'SUPPORT' | 'PLATFORM_ADMIN';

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
] as const;

export type Permission = (typeof PERMISSIONS)[number];

const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  OWNER: PERMISSIONS.filter((p) => p !== 'admin.platform'),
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
  PLATFORM_ADMIN: [
    'admin.platform', 'dashboard.view', 'notifications.view', 'audit.view', 'profile.view', 'profile.manage',
  ],
};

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
  PLATFORM_ADMIN: { ar: 'مدير المنصة', en: 'Platform Admin' },
};
