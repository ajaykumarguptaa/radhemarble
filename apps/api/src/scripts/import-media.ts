/** Moves demo and other external images into Cloudinary. Safe to run again. */
import { readFile } from 'node:fs/promises'
import { eq } from 'drizzle-orm'
import { db, pool, schema } from '../db/client.ts'
import { imageStore } from '../integrations/cloudinary.ts'
if (!imageStore().configured()) throw new Error('Add the three CLOUDINARY_ values to apps/api/.env first')
const rows = await db.select().from(schema.mediaAssets).where(eq(schema.mediaAssets.provider, 'external'))
let done = 0
for (const a of rows) {
  try {
    const source = a.secureUrl.startsWith('/demo/') ? await readFile(new URL(`../../../web/public${a.secureUrl}`, import.meta.url)) : `${a.secureUrl}?w=2400&q=85&fm=jpg`
    const img = await imageStore().upload(source, a.folder)
    await db.update(schema.mediaAssets).set({ ...img, provider: 'cloudinary' }).where(eq(schema.mediaAssets.id, a.id)); done++
    console.log(`${done}/${rows.length} ${img.publicId}`)
  } catch (e) { console.error(`Failed: ${a.publicId}`, e instanceof Error ? e.message : e) }
}
console.log(`Imported ${done} of ${rows.length} images`)
await pool.end(); if (done < rows.length) process.exitCode = 1
