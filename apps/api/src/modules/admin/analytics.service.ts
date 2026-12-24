import { sql } from 'drizzle-orm'
import { db } from '../../db/client.ts'
import { ACCOUNT_NET, duesReport } from '../dues/dues.service.ts'
import { gstByHsn, gstInvoices } from '../sales/gst.service.ts'
import { warehouseSummary } from '../inventory/inventory.service.ts'
const TZ = 'Asia/Kolkata'
/** Online orders and counter sales as one list. Cancelled ones are left out and `returned` is what came back. */
const DOCS = sql`(select id, (created_at at time zone ${sql.raw(`'${TZ}'`)})::date as day, subtotal, discount, tax, delivery, total, 0::numeric as returned from orders where status <> 'cancelled'
  union all select id, sold_on, subtotal, discount, tax, delivery, total, returned_total from sales where status <> 'cancelled')`
const LINES = sql`(select order_id as doc_id, variant_id, sku, stock_unit, quantity, line_total, tax_rate from order_items
  union all select sale_id, variant_id, sku, stock_unit, quantity - returned_qty, line_total * (quantity - returned_qty) / quantity, tax_rate from sale_items)`
/** Sales are orders and counter sales that were not cancelled, less returns. Every number is computed from live rows. */
export async function dashboard() {
  const one = async <T extends Record<string, unknown>>(q: ReturnType<typeof sql>) => (await db.execute<T>(q)).rows
  const stock = sql`(select v.id, p.id as product_id, p.name as product, v.name as variant, v.sku, v.stock_unit, v.min_stock::float8 as min_stock,
    coalesce((select sum(i.on_hand - i.reserved) from inventory i where i.variant_id = v.id), 0)::float8 as available
    from product_variants v join products p on p.id = v.product_id where v.is_active and p.deleted_at is null and p.status = 'active')`
  const [totals, inv, levels, low, recent, best, monthly, purchases, recentSales, godowns] = await Promise.all([
    one(sql`select (select coalesce(sum(total - returned), 0)::numeric(16,2) from ${DOCS} d) as "totalSales",
      (select coalesce(sum(total - returned), 0)::numeric(16,2) from ${DOCS} d where day = (now() at time zone ${TZ})::date) as "salesToday",
      (select coalesce(sum(total - returned), 0)::numeric(16,2) from ${DOCS} d where day >= date_trunc('month', now() at time zone ${TZ})) as "salesMonth",
      (select coalesce(sum(net), 0)::numeric(16,2) from ${ACCOUNT_NET} n where net > 0) as "customerDue",
      (select coalesce(sum(b), 0)::numeric(16,2) from (select sum(case when type = 'receipt' then amount else -amount end) as b from supplier_ledger group by supplier_id) l where b > 0) as "supplierDue",
      (select count(*)::int from sales where status = 'completed') as "counterSales", count(*)::int as "totalOrders",
      count(*) filter (where status in ('pending','confirmed','processing'))::int as "pendingOrders", count(*) filter (where status = 'delivered')::int as "completedOrders",
      (select count(*)::int from users where role_id is null) as "totalCustomers", (select count(*)::int from quotations where status in ('requested','in_review')) as "pendingQuotations",
      (select count(*)::int from returns where status in ('requested','approved')) as "openReturns", (select count(*)::int from contact_enquiries where not is_handled) as "openEnquiries" from orders`),
    one(sql`select coalesce(sum(on_hand * avg_cost), 0)::numeric(16,2) as value from inventory`),
    one(sql`select count(*) filter (where available <= 0)::int as "outOfStock", count(*) filter (where available > 0 and available <= min_stock)::int as "lowStock" from ${stock} s`),
    one(sql`select id as "variantId", product_id as "productId", product, variant, sku, stock_unit as "stockUnit", min_stock as "minStock", available from ${stock} s where available <= min_stock order by available, product limit 8`),
    one(sql`select id, number, customer_name as "customerName", total, status, payment_status as "paymentStatus", created_at as "createdAt" from orders order by created_at desc limit 8`),
    one(sql`select p.id, p.name, sum(oi.line_total)::numeric(16,2) as revenue, count(distinct oi.doc_id)::int as orders from ${LINES} oi join ${DOCS} o on o.id = oi.doc_id join product_variants v on v.id = oi.variant_id join products p on p.id = v.product_id group by p.id having sum(oi.line_total) > 0 order by sum(oi.line_total) desc limit 6`),
    one(sql`select to_char(m, 'YYYY-MM') as month, coalesce(sum(o.total - o.returned), 0)::float8 as sales, count(o.id)::int as orders from generate_series(date_trunc('month', now() at time zone ${TZ}) - interval '11 months', date_trunc('month', now() at time zone ${TZ}), '1 month') m left join ${DOCS} o on date_trunc('month', o.day::timestamp) = m group by m order by m`),
    one(sql`select to_char(m, 'YYYY-MM') as month, coalesce(sum(l.amount), 0)::float8 as purchases from generate_series(date_trunc('month', now() at time zone ${TZ}) - interval '11 months', date_trunc('month', now() at time zone ${TZ}), '1 month') m left join (select l.amount, coalesce(g.bill_date, (l.created_at at time zone ${TZ})::date) as day from supplier_ledger l left join goods_receipts g on g.id = l.reference_id where l.type = 'receipt') l on date_trunc('month', l.day::timestamp) = m group by m order by m`),
    one(sql`select id, number, customer_name as "customerName", (total - returned_total)::numeric(16,2) as total, (total - returned_total - paid_total - written_off)::numeric(16,2) as due, sold_on as "soldOn" from sales where status = 'completed' order by sold_on desc, created_at desc limit 6`),
    warehouseSummary(),
  ])
  return { ...totals[0], inventoryValue: inv[0]!.value, ...levels[0], lowStockItems: low, recentOrders: recent, bestSellers: best, recentSales, godowns, monthly: monthly.map((m, i) => ({ ...m, purchases: purchases[i]!.purchases })) }
}
export const REPORTS = ['sales', 'sale-register', 'gst-invoices', 'gst-hsn', 'collections', 'dues', 'purchase-register', 'profit', 'products', 'categories', 'tax', 'godown-stock', 'valuation', 'views', 'searches'] as const
export async function report(kind: (typeof REPORTS)[number], from: string, to: string) {
  const range = sql`o.day between ${from}::date and ${to}::date`, local = sql`(m.created_at at time zone ${TZ})::date`
  const sold = sql`from ${LINES} oi join ${DOCS} o on o.id = oi.doc_id join product_variants v on v.id = oi.variant_id join products p on p.id = v.product_id`
  if (kind === 'dues') return duesReport()
  if (kind === 'gst-invoices') return gstInvoices(from, to)
  if (kind === 'gst-hsn') return gstByHsn(from, to)
  const q = {
    collections: sql`select to_char(r.received_on, 'YYYY-MM-DD') as "Date", r.number as "Receipt", a.name as "Customer", a.phone as "Phone", r.method as "Paid by", r.reference as "Reference", r.amount as "Received", r.waived as "Written off", (case when r.voided_at is null then '' else 'Cancelled: ' || r.void_reason end) as "Status" from due_receipts r join customer_accounts a on a.id = r.account_id where r.received_on between ${from}::date and ${to}::date order by r.received_on, r.created_at`,
    sales: sql`select to_char(o.day, 'YYYY-MM-DD') as "Date", count(*)::int as "Sales", sum(o.subtotal)::numeric(16,2) as "Goods", sum(o.discount)::numeric(16,2) as "Discount", sum(o.tax)::numeric(16,2) as "Tax", sum(o.delivery)::numeric(16,2) as "Delivery", sum(o.returned)::numeric(16,2) as "Returned", sum(o.total - o.returned)::numeric(16,2) as "Total" from ${DOCS} o where ${range} group by 1 order by 1`,
    'sale-register': sql`select to_char(s.sold_on, 'YYYY-MM-DD') as "Date", s.number as "Bill", s.customer_name as "Customer", s.customer_phone as "Phone", s.customer_gstin as "GSTIN", (select string_agg(distinct w.name, ', ') from sale_items i join warehouses w on w.id = i.warehouse_id where i.sale_id = s.id) as "Godown", s.subtotal as "Goods", s.discount as "Discount", s.tax as "Tax", s.delivery as "Delivery", s.total as "Total", s.returned_total as "Returned", s.paid_total as "Paid", s.written_off as "Written off", (case when s.status = 'cancelled' then 0 else s.total - s.returned_total end - s.paid_total - s.written_off)::numeric(16,2) as "Due", s.status as "Status" from sales s where s.sold_on between ${from}::date and ${to}::date order by s.sold_on, s.number`,
    'purchase-register': sql`select to_char(t.day, 'YYYY-MM-DD') as "Date", t.number as "Receipt", o.number as "Purchase", s.business_name as "Supplier", s.gstin as "GSTIN", t.supplier_invoice as "Supplier bill", w.name as "Godown", t.goods::numeric(16,2) as "Goods", (l.amount - t.goods)::numeric(16,2) as "Tax", l.amount as "Total"
      from (select g.id, g.number, g.purchase_order_id, g.supplier_invoice, coalesce(g.bill_date, (g.created_at at time zone ${TZ})::date) as day, sum(round((i.accepted_qty + i.damaged_qty) * p.unit_cost, 2)) as goods from goods_receipts g join goods_receipt_items i on i.goods_receipt_id = g.id join purchase_order_items p on p.id = i.purchase_order_item_id group by g.id) t
      join purchase_orders o on o.id = t.purchase_order_id join suppliers s on s.id = o.supplier_id join warehouses w on w.id = o.warehouse_id join supplier_ledger l on l.reference_id = t.id and l.type = 'receipt' where t.day between ${from}::date and ${to}::date order by t.day, t.number`,
    profit: sql`select "Product", "SKU", "Quantity", "Unit", "Sold for before tax", "Cost", ("Sold for before tax" - "Cost")::numeric(16,2) as "Profit" from (select i.product_name as "Product", i.sku as "SKU", sum(i.quantity - i.returned_qty)::float8 as "Quantity", i.stock_unit as "Unit", sum((i.net_total - i.tax) * (i.quantity - i.returned_qty) / i.quantity)::numeric(16,2) as "Sold for before tax", sum(i.unit_cost * (i.quantity - i.returned_qty))::numeric(16,2) as "Cost" from sale_items i join sales s on s.id = i.sale_id where s.status = 'completed' and s.sold_on between ${from}::date and ${to}::date group by 1, 2, 4) t order by "Sold for before tax" - "Cost" desc`,
    products: sql`select p.name as "Product", oi.sku as "SKU", sum(oi.quantity)::float8 as "Quantity", oi.stock_unit as "Unit", sum(oi.line_total)::numeric(16,2) as "Revenue" ${sold} where ${range} group by 1, 2, 4 order by sum(oi.line_total) desc`,
    categories: sql`select c.name as "Category", count(distinct o.id)::int as "Sales", sum(oi.line_total)::numeric(16,2) as "Revenue" ${sold} join categories c on c.id = p.category_id where ${range} group by 1 order by sum(oi.line_total) desc`,
    tax: sql`select oi.tax_rate::float8 as "GST rate %", count(distinct o.id)::int as "Sales", sum(oi.line_total)::numeric(16,2) as "Line value before discount" from ${LINES} oi join ${DOCS} o on o.id = oi.doc_id where ${range} group by 1 order by 1`,
    'godown-stock': sql`select w.name as "Godown", p.name as "Product", v.sku as "SKU", v.stock_unit as "Unit", t.opening as "Opening", t.came_in as "In", t.went_out as "Out", (t.opening + t.came_in - t.went_out) as "Closing" from (select m.warehouse_id, m.variant_id, coalesce(sum(m.on_hand_delta) filter (where ${local} < ${from}::date), 0)::float8 as opening,
      coalesce(sum(m.on_hand_delta) filter (where m.on_hand_delta > 0 and ${local} between ${from}::date and ${to}::date), 0)::float8 as came_in, coalesce(-sum(m.on_hand_delta) filter (where m.on_hand_delta < 0 and ${local} between ${from}::date and ${to}::date), 0)::float8 as went_out from stock_movements m group by 1, 2) t
      join warehouses w on w.id = t.warehouse_id join product_variants v on v.id = t.variant_id join products p on p.id = v.product_id where t.opening <> 0 or t.came_in <> 0 or t.went_out <> 0 order by w.name, p.name, v.sku`,
    views: sql`select p.name as "Product", c.name as "Category", sum(v.views)::int as "Views" from product_views v join products p on p.id = v.product_id join categories c on c.id = p.category_id where v.day between ${from}::date and ${to}::date group by p.id, c.name order by sum(v.views) desc, p.name`,
    searches: sql`select term as "Search", sum(searches)::int as "Times searched", (array_agg(results order by day desc))[1] as "Products found" from search_terms where day between ${from}::date and ${to}::date group by term order by sum(searches) desc, term`,
    valuation: sql`select w.name as "Godown", p.name as "Product", v.sku as "SKU", i.on_hand::float8 as "On hand", i.reserved::float8 as "Reserved", i.damaged::float8 as "Damaged", v.stock_unit as "Unit", i.avg_cost as "Average cost", (i.on_hand * i.avg_cost)::numeric(16,2) as "Value" from inventory i join product_variants v on v.id = i.variant_id join products p on p.id = v.product_id join warehouses w on w.id = i.warehouse_id where i.on_hand > 0 or i.damaged > 0 order by i.on_hand * i.avg_cost desc`,
  }[kind]
  return (await db.execute(q)).rows
}
