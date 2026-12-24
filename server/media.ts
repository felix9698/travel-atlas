import fs from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { crc32 } from 'node:zlib'
import type { IncomingMessage } from 'node:http'
import { join } from 'node:path'
import { inspectImage, maxImageBytes, maxImagePixels, variantEdge, type Photo, type Trip } from '../shared/model.ts'
import type { Original, Variant } from '../shared/api.ts'
import { Fault, digest, dir, directory, invalid, read, regular, retry, serial, temporary, type Roots } from './io.ts'

const formats = { 'image/jpeg':'jpg', 'image/png':'png', 'image/webp':'webp' } as const
const types = Object.keys(formats) as Photo['mime'][]
function unsupported(): never {
  throw new Fault(415,'UNSUPPORTED_MEDIA','사진 형식과 내용을 확인해 주세요. JPEG, PNG, WebP만 지원합니다.','media.unsupported')
}
function tooLarge(): never {
  throw new Fault(413,'TOO_LARGE','사진은 64MiB, 64메가픽셀 이하여야 합니다.','media.tooLarge')
}
function pending(): never { throw new Fault(409,'MEDIA_PENDING','원본 사진의 동기화를 확인해 주세요.','media.syncPending') }
function validate(data: Buffer, mime: string, variant?: Variant) {
  const image = inspectImage(data)
  if (!image || !image.width || !image.height || image.mime !== mime) unsupported()
  if (image.width * image.height > maxImagePixels) tooLarge()
  if (image.mime === 'image/png') {
    for (let p=8;p<data.length;) {
      const end = p+8+data.readUInt32BE(p)
      if (crc32(data.subarray(p+4,end)) !== data.readUInt32BE(end)) unsupported()
      p = end+4
    }
  }
  if (variant && (mime !== 'image/webp' || Math.max(image.width,image.height)>variantEdge[variant])) unsupported()
  return image.mime
}

async function original(root: string, hash: string, mime?: Photo['mime']) {
  const folder = await directory(root,['media',hash.slice(0,2)])
  if (!folder) pending()
  for (const type of mime ? [mime] : types) {
    const path = join(folder,hash+'.'+formats[type])
    const file = await regular(path)
    if (file) return {path,mime:type,bytes:file.size}
  }
  pending()
}
export async function checkPhoto(root: string, photo: Photo) {
  const file = await original(root,photo.hash,photo.mime)
  if (file.bytes !== photo.bytes || file.bytes > maxImageBytes) invalid('원본 사진의 크기가 다릅니다.','media.sizeMismatch')
  const data = await read(file.path)
  if (!data) pending()
  if (digest(data) !== photo.hash) invalid('원본 사진의 해시가 다릅니다.','media.hashMismatch')
  validate(data,photo.mime)
}
export async function checkReferences(root: string, trip: Trip, previous: Trip[] = []) {
  const known = new Set<string>()
  const signature = (p: Photo) => [p.hash,p.mime,p.bytes].join(':')
  for (const record of previous) for (const entry of record.entries)
    for (const photo of entry.photos) known.add(signature(photo))
  for (const entry of trip.entries) for (const photo of entry.photos) {
    const key = signature(photo)
    if (!known.has(key)) await checkPhoto(root,photo)
    known.add(key)
  }
}

const cached = (hash:string, variant:Variant) => hash + '-' + variant + '-v1.webp'
export async function getMedia(roots: Roots, hash: string, variant: Variant | 'original') {
  if (variant === 'original') {
    const file = await original(roots.archive,hash)
    if (file.bytes > maxImageBytes) tooLarge()
    const bytes = await read(file.path)
    if (!bytes) pending()
    if (digest(bytes) !== hash) invalid('원본 사진의 해시가 다릅니다.','media.hashMismatch')
    validate(bytes,file.mime)
    return {mime:file.mime,bytes}
  }
  const folder = await directory(roots.local,['images',hash.slice(0,2)])
  if (folder) {
    const path = join(folder,cached(hash,variant))
    const stat = await regular(path)
    if (stat && stat.size <= maxImageBytes) {
      const bytes = await read(path)
      if (bytes) {
        try { validate(bytes,'image/webp',variant); return {mime:'image/webp',bytes} }
        catch { /* Regenerate a damaged cache entry from the untouched original. */ }
      }
    }
  }
  throw new Fault(404,'DERIVATIVE_MISSING','사진 표시본을 다시 만들어 주세요.','media.derivativeMissing')
}

export async function receiveMedia(roots: Roots, req: IncomingMessage, target?: {hash:string,variant:Variant}) {
  const mime = req.headers['content-type']?.split(';')[0].trim() as Photo['mime']
  if (!types.includes(mime) || (target && mime !== 'image/webp')) unsupported()
  const length = req.headers['content-length']
  if (length && Number(length)>maxImageBytes) tooLarge()
  const root = target ? roots.local : roots.archive
  const tmp = temporary(await dir(root,target ? 'images' : 'media'))
  const sha = createHash('sha256')
  let bytes = 0
  const handle = await fs.open(tmp,'wx')
  try {
    try {
      for await (const chunk of req.iterator({destroyOnReturn:false})) {
        bytes += chunk.length
        if (bytes>maxImageBytes) tooLarge()
        sha.update(chunk)
        await handle.writeFile(chunk)
      }
      if (!bytes || (length && Number(length)!==bytes)) unsupported()
      await handle.sync()
    } finally { await handle.close() }
    const hash = target?.hash ?? sha.digest('hex')
    const uploaded=await fs.readFile(tmp)
    validate(uploaded,mime,target?.variant)
    if (!target && (uploaded.length!==bytes || digest(uploaded)!==hash)) invalid('업로드한 파일을 확인해 주세요.','media.invalidUpload')
    const folder = await dir(root,target ? 'images' : 'media',hash.slice(0,2))
    const path = join(folder,target ? cached(hash,target.variant) : hash + '.' + formats[mime])
    return await serial(path,async () => {
      const existing = await regular(path)
      if (target) {
        await original(roots.archive,hash)
        await retry(() => fs.rename(tmp,path))
        return {hash,variant:target.variant,bytes}
      }
      const reused=existing?.size===bytes && digest(await retry(()=>fs.readFile(path)))===hash
      if (!reused) await retry(async()=>{
        await regular(path)
        await fs.rename(tmp,path)
      })
      return { hash,mime,bytes,reused } satisfies Original
    })
  } finally { await fs.unlink(tmp).catch(() => {}) }
}
