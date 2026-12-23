import { v2 as cloudinary, type UploadApiResponse } from 'cloudinary'
import { env } from '../config/env.ts'
import { AppError } from '../utils/errors.ts'
import { logger } from '../utils/logger.ts'

export type StoredImage = { publicId: string; secureUrl: string; format: string; width: number; height: number; bytes: number; resourceType: string }
export interface ImageStore {
  configured(): boolean
  upload(source: Buffer | string, folder: string): Promise<StoredImage>
  destroy(publicId: string): Promise<void>
}
const ready = Boolean(env.CLOUDINARY_CLOUD_NAME && env.CLOUDINARY_API_KEY && env.CLOUDINARY_API_SECRET)
if (ready) cloudinary.config({ cloud_name: env.CLOUDINARY_CLOUD_NAME, api_key: env.CLOUDINARY_API_KEY, api_secret: env.CLOUDINARY_API_SECRET, secure: true })

const map = (r: UploadApiResponse): StoredImage => ({ publicId: r.public_id, secureUrl: r.secure_url, format: r.format, width: r.width, height: r.height, bytes: r.bytes, resourceType: r.resource_type })
const live: ImageStore = {
  configured: () => ready,
  async upload(source, folder) {
    if (!ready) throw new AppError(503, 'cloudinary_not_configured', 'Image storage is not connected yet. Add the Cloudinary keys to the API environment.')
    // Cap the stored original: phone photos are far larger than any size we serve.
    const options = { folder, resource_type: 'image' as const, transformation: [{ width: 3000, height: 3000, crop: 'limit' }], timeout: 60_000 }
    try {
      if (typeof source === 'string') return map(await cloudinary.uploader.upload(source, options))
      return await new Promise<StoredImage>((ok, no) => {
        cloudinary.uploader.upload_stream(options, (e, r) => (r ? ok(map(r)) : no(e))).end(source)
      })
    } catch (err) {
      logger.error({ err }, 'Cloudinary upload failed')
      throw new AppError(502, 'upload_failed', 'The image could not be uploaded. Please try again.')
    }
  },
  async destroy(publicId) {
    const r = await cloudinary.uploader.destroy(publicId, { invalidate: true })
    if (r.result !== 'ok' && r.result !== 'not found') throw new AppError(502, 'delete_failed', 'Cloudinary could not delete the image')
  },
}
let store: ImageStore = live
export const imageStore = () => store
/** Test seam. */
export const setImageStore = (s: ImageStore | null) => { store = s ?? live }
