import { inArray } from 'drizzle-orm'
import { settingsSchema, type Settings } from '@showroom/shared'
import { db, schema, type Executor } from '../../db/client.ts'
export async function getSettings(ex: Executor = db): Promise<Settings> {
  const rows = await ex.select().from(schema.businessSettings)
  return settingsSchema.parse(Object.fromEntries(rows.map((r) => [r.key, r.value])))
}
export async function saveSettings(patch: Partial<Settings>) {
  const next = settingsSchema.parse({ ...(await getSettings()), ...patch })
  await db.transaction(async (tx) => {
    for (const [key, value] of Object.entries(next)) {
      await tx.insert(schema.businessSettings).values({ key, value }).onConflictDoUpdate({ target: schema.businessSettings.key, set: { value, updatedAt: new Date() } })
    }
  })
  return next
}
/** Settings store image ids. The address is looked up on read, so replacing a photo in Media updates the website too. */
export async function withImages(s: Settings) {
  const { mediaAssets: m } = schema, ids = [s.site.logoId, ...s.home.sections.map((x) => x.imageId)].filter((x) => x !== null)
  const rows = ids.length ? await db.select({ id: m.id, url: m.secureUrl, alt: m.altText, width: m.width, height: m.height }).from(m).where(inArray(m.id, ids)) : []
  const find = (id: string | null) => { const r = rows.find((x) => x.id === id); return r ? { url: r.url, alt: r.alt, width: r.width, height: r.height } : null }
  return { ...s, home: { ...s.home, sections: s.home.sections.map((x) => ({ ...x, image: find(x.imageId) })) }, site: { ...s.site, logo: find(s.site.logoId) } }
}
