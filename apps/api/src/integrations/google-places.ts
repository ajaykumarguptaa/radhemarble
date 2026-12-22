/**
 * Live rating and reviews of the shop's own Google listing.
 * Google does not allow this content to be stored, so it is asked for each time and never cached.
 * The daily limit keeps a busy or abusive day from running up a bill; past it the website shows only the link.
 */
import { z } from 'zod'
import { env } from '../config/env.ts'
import { AppError } from '../utils/errors.ts'
import { today } from '../utils/misc.ts'
import { logger } from '../utils/logger.ts'

const https = z.string().refine((u) => u.startsWith('https://')).optional().catch(undefined)
const place = z.object({
  rating: z.number().optional(), userRatingCount: z.number().optional(), googleMapsUri: https, googleMapsLinks: z.object({ writeAReviewUri: https, reviewsUri: https }).optional(),
  reviews: z.array(z.object({ rating: z.number(), relativePublishTimeDescription: z.string().default(''), text: z.object({ text: z.string() }).optional(), originalText: z.object({ text: z.string() }).optional(), googleMapsUri: https, authorAttribution: z.object({ displayName: z.string(), uri: https, photoUri: https }) })).default([]),
})
export const googleReady = () => !!env.GOOGLE_PLACES_API_KEY
async function ask(path: string, fields: string, body?: object) {
  const r = await fetch(`https://places.googleapis.com/v1/${path}`, { method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(6000), headers: { 'X-Goog-Api-Key': env.GOOGLE_PLACES_API_KEY!, 'X-Goog-FieldMask': fields, 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  if (!r.ok) { const e = (await r.json().catch(() => null)) as { error?: { message?: string } } | null; logger.warn({ status: r.status, message: e?.error?.message }, 'Google Places refused the request'); throw new AppError(502, 'google_failed', e?.error?.message ? `Google said: ${e.error.message.slice(0, 300)}` : 'Google did not answer') }
  return r.json()
}
let used = { day: '', n: 0 }, pending: Promise<LiveReviews | null> | null = null
export type LiveReviews = { rating: number; count: number; url?: string; writeUrl?: string; reviews: { author: string; authorUrl?: string; avatar?: string; rating: number; when: string; text: string; url?: string }[] }
/** Null when there is nothing live to show. Visitors arriving together share one request. */
export function googleReviews(placeId: string): Promise<LiveReviews | null> {
  if (!googleReady() || !placeId) return Promise.resolve(null)
  if (pending) return pending
  if (used.day !== today()) used = { day: today(), n: 0 }
  if (used.n >= env.GOOGLE_DAILY_LIMIT) return Promise.resolve(null)
  used.n++
  return (pending = ask(`places/${encodeURIComponent(placeId)}`, 'rating,userRatingCount,googleMapsUri,googleMapsLinks,reviews').then((x) => {
    const p = place.parse(x); if (!p.rating || !p.userRatingCount) return null
    return { rating: p.rating, count: p.userRatingCount, url: p.googleMapsLinks?.reviewsUri ?? p.googleMapsUri, writeUrl: p.googleMapsLinks?.writeAReviewUri, reviews: p.reviews.map((r) => ({ author: r.authorAttribution.displayName, authorUrl: r.authorAttribution.uri, avatar: r.authorAttribution.photoUri, rating: r.rating, when: r.relativePublishTimeDescription, text: (r.originalText ?? r.text)?.text ?? '', url: r.googleMapsUri })) }
  }).catch((e) => { logger.warn({ message: (e as Error).message }, 'Google reviews are not available'); return null }).finally(() => { pending = null }))
}
/** Finds the shop's place ID, the one value Google allows to be kept. */
export async function findPlaces(query: string) {
  if (!googleReady()) throw new AppError(409, 'no_key', 'Add GOOGLE_PLACES_API_KEY to the API first')
  const r = z.object({ places: z.array(z.object({ id: z.string(), displayName: z.object({ text: z.string() }), formattedAddress: z.string().default('') })).default([]) }).parse(await ask('places:searchText', 'places.id,places.displayName,places.formattedAddress', { textQuery: query, regionCode: 'IN', pageSize: 5 }))
  return r.places.map((p) => ({ id: p.id, name: p.displayName.text, address: p.formattedAddress }))
}
