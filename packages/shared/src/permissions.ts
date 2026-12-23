export const PERMISSIONS = {
  'dashboard.view': 'View dashboard',
  'catalog.view': 'View catalogue', 'catalog.manage': 'Manage products, categories and brands',
  'inventory.view': 'View inventory and stock history', 'inventory.manage': 'Record stock in, out, damage and transfers',
  'inventory.adjust': 'Adjust and reconcile stock', 'warehouses.manage': 'Manage godowns',
  'purchases.view': 'View suppliers and purchases', 'purchases.manage': 'Manage suppliers and purchase orders',
  'purchases.approve': 'Approve purchase orders', 'purchases.receive': 'Record goods receipts',
  'orders.view': 'View orders and sales', 'orders.manage': 'Record sales, manage orders and returns', 'payments.confirm': 'Confirm payments',
  'quotations.view': 'View quotations', 'quotations.manage': 'Manage quotations',
  'customers.view': 'View customers and mistri contacts', 'customers.manage': 'Manage customers, notes and mistri contacts',
  'content.manage': 'Manage homepage, banners, collections and media', 'reviews.manage': 'Moderate reviews',
  'reports.view': 'View reports', 'users.manage': 'Manage staff accounts', 'roles.manage': 'Manage roles and permissions',
  'settings.manage': 'Manage business settings', 'audit.view': 'View audit logs',
} as const
export type Permission = keyof typeof PERMISSIONS
export const ALL_PERMISSIONS = Object.keys(PERMISSIONS) as Permission[]

const without = (...p: Permission[]) => ALL_PERMISSIONS.filter((x) => !p.includes(x))
export const SUPER_ADMIN = 'super_admin'
export const DEFAULT_ROLES: Record<string, { name: string; permissions: Permission[] }> = {
  [SUPER_ADMIN]: { name: 'Super Admin', permissions: ALL_PERMISSIONS },
  admin: { name: 'Admin', permissions: without('roles.manage') },
  inventory_manager: { name: 'Inventory Manager', permissions: ['dashboard.view', 'catalog.view', 'inventory.view', 'inventory.manage', 'inventory.adjust', 'warehouses.manage', 'purchases.view', 'purchases.receive'] },
  sales_manager: { name: 'Sales Manager', permissions: ['dashboard.view', 'catalog.view', 'inventory.view', 'orders.view', 'orders.manage', 'payments.confirm', 'quotations.view', 'quotations.manage', 'customers.view', 'customers.manage', 'reviews.manage', 'reports.view'] },
  purchase_manager: { name: 'Purchase Manager', permissions: ['dashboard.view', 'catalog.view', 'inventory.view', 'purchases.view', 'purchases.manage', 'purchases.approve', 'purchases.receive'] },
  store_manager: { name: 'Store Manager', permissions: ['dashboard.view', 'catalog.view', 'catalog.manage', 'inventory.view', 'inventory.manage', 'orders.view', 'orders.manage', 'payments.confirm', 'quotations.view', 'quotations.manage', 'customers.view', 'content.manage', 'reviews.manage', 'reports.view'] },
}
