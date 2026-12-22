import { sql } from 'drizzle-orm'
import { db } from '../../db/client.ts'
import { findProducts, imageJson } from '../catalog/catalog.repository.ts'

const TODAY = sql`(now() at time zone 'Asia/Kolkata')::date`
export async function trackView(slug: string) {
  await db.execute(sql`insert into product_views (product_id, day, views) select id, ${TODAY}, 1 from products where slug = ${slug} and status = 'active' and deleted_at is null
    on conflict (day, product_id) do update set views = product_views.views + 1`)
}
export async function trackSearch(raw: string) {
  const term = raw.toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60)
  // People paste emails and phone numbers into search boxes. Those are never stored.
  if (term.length < 2 || term.includes('@') || term.replace(/\D/g, '').length >= 7) return
  const { total } = await findProducts({ page: 1, pageSize: 1, q: term })
  await db.execute(sql`insert into search_terms (day, term, searches, results) values (${TODAY}, ${term}, 1, ${total})
    on conflict (day, term) do update set searches = search_terms.searches + 1, results = excluded.results`)
}
export async function insights(days: number) {
  const since = sql`${TODAY} - ${days - 1}::int`, rows = async (q: ReturnType<typeof sql>) => (await db.execute(q)).rows
  const live = sql`from products p where p.deleted_at is null and p.status = 'active'`
  const [daily, products, searches, health] = await Promise.all([
    rows(sql`select to_char(d, 'YYYY-MM-DD') as day, coalesce(sum(v.views), 0)::int as views from generate_series((${since})::timestamp, ${TODAY}::timestamp, '1 day') d left join product_views v on v.day = d::date group by d order by d`),
    rows(sql`select p.id, p.name, t.views, ${imageJson('m')} as image from (select product_id, sum(views)::int as views from product_views where day >= ${since} group by 1) t join products p on p.id = t.product_id and p.deleted_at is null
      left join lateral (select a.* from product_images pi join media_assets a on a.id = pi.asset_id where pi.product_id = p.id order by pi.sort_order limit 1) m on true order by t.views desc, p.name limit 8`),
    rows(sql`select term, sum(searches)::int as searches, (array_agg(results order by day desc))[1] as results from search_terms where day >= ${since} group by term order by (array_agg(results order by day desc))[1] = 0 desc, sum(searches) desc, term limit 10`),
    rows(sql`select (select count(*)::int ${live} and not exists (select 1 from product_images i where i.product_id = p.id)) as "noPhoto",
      (select count(*)::int ${live} and p.description = '' and p.short_description = '') as "noDescription",
      (select count(*)::int from products p where p.deleted_at is null and p.status = 'draft') as drafts,
      (select count(*)::int from inventory_slabs where status = 'available' and image_id is null) as "slabsNoPhoto"`),
  ])
  return { daily, products, searches, health: health[0]! }
}
