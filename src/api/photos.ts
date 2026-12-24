import exifr from 'exifr'
import {
  inspectImage, localWhenSchema, maxImageBytes, maxImagePixels, positionSchema, variantEdge,
  type Hash, type ImageInfo, type LocalWhen, type Photo, type Position
} from '../../shared/model.ts'
import type { ErrorCode, Result, Variant } from '../../shared/api.ts'
import { api } from './index.ts'

export type Suggestion = { when?:LocalWhen, position?:Position }
type Failure = Extract<Result<never>,{ok:false}>
export type ImportedPhoto = {
  photo:Photo, suggestion:Suggestion, reused:boolean, warnings:Partial<Record<Variant,Failure['error']>>
}
export type ImportProgress = {
  index:number, count:number, file:File, stage:'inspect'|'upload'|'resize'|'done'|'failed'
  result?:Result<ImportedPhoto>
}
type Progress = (progress:ImportProgress)=>void
// Local inspection happens before the server can attach a photo-specific detail.
const photoDetails = {
  BAD_REQUEST:'media.invalidUpload', TOO_LARGE:'media.tooLarge',
  UNSUPPORTED_MEDIA:'media.unsupported', WRITE_FAILED:'media.derivativeMissing'
} as const satisfies Partial<Record<ErrorCode,string>>
const failure = (code:keyof typeof photoDetails,message:string):Failure =>
  ({ok:false,status:'error',error:{code,message,detail:{messageId:photoDetails[code]}}})
const ok = <T>(data:T):Result<T> => ({ok:true,status:'ok',data})
const variants:Variant[] = ['view','thumb']

async function inspect(blob:Blob):Promise<Result<ImageInfo>> {
  if (blob.size > maxImageBytes) return failure('TOO_LARGE','사진 한 장의 크기는 최대 64MiB입니다.')
  const info = inspectImage(new Uint8Array(await blob.arrayBuffer()))
  if (!info || !info.width || !info.height || (blob.type && blob.type !== info.mime))
    return failure('UNSUPPORTED_MEDIA','파일을 확인하거나 JPEG, PNG, WebP로 변환해 추가해 주세요.')
  if (info.width*info.height > maxImagePixels) return failure('TOO_LARGE','사진 한 장은 최대 64메가픽셀입니다.')
  return ok(info)
}

async function metadata(blob:Blob) {
  const suggestion:Suggestion = {}
  const tags = await exifr.parse(blob,{
    reviveValues:false,translateValues:false,
    pick:['Orientation','DateTimeOriginal','OffsetTimeOriginal','GPSLatitudeRef','GPSLatitude','GPSLongitudeRef','GPSLongitude']
  }).catch(()=>undefined)
  const match = /^(\d{4}):(\d\d):(\d\d) (\d\d:\d\d):\d\d/.exec(tags?.DateTimeOriginal)
  if (match) {
    const offset = /^([+-])(\d\d):([0-5]\d)$/.exec(tags?.OffsetTimeOriginal)
    const minutes = offset && (offset[1] === '-' ? -1 : 1)*(Number(offset[2])*60+Number(offset[3]))
    const when = localWhenSchema.safeParse({
      date:{precision:'day',value:[match[1],match[2],match[3]].join('-')}, time:match[4],
      ...(minutes !== null && minutes>=-720 && minutes<=840 ? {offsetMinutes:minutes} : {})
    })
    if (when.success) suggestion.when = when.data
  }
  const position = positionSchema.safeParse({lng:tags?.longitude,lat:tags?.latitude,precision:'exact',source:'exif'})
  if (position.success) suggestion.position=position.data
  return {suggestion,swapped:[5,6,7,8].includes(tags?.Orientation)}
}

// Never overlap image decodes. Visible cache misses jump ahead of queued preloads.
const waiting: {run:()=>Promise<void>,priority:number}[] = []
let running = false
async function drain() {
  if (running) return
  running = true
  try {
    while (waiting.length) await waiting.shift()!.run()
  } finally { running = false }
}
function schedule<T>(priority:number,task:()=>Promise<T>) {
  return new Promise<T>((accept,reject)=>{
    waiting.push({priority,run:async()=>{try { accept(await task()) } catch(e) { reject(e) }}})
    waiting.sort((a,b)=>a.priority-b.priority)
    void drain()
  })
}

type Derived = Record<Variant,Result<Blob>>
const failedBoth = (err:Failure):Derived => ({view:err,thumb:err})
async function derive(hash:Hash,blob:Blob,info:ImageInfo,swapped:boolean):Promise<Derived> {
  const width = swapped ? info.height : info.width, height = swapped ? info.width : info.height
  const scale = Math.min(1,variantEdge.view / Math.max(width,height))
  let bitmap:ImageBitmap
  try {
    bitmap = await createImageBitmap(blob,{
      imageOrientation:'from-image',resizeQuality:'high',
      resizeWidth:Math.max(1,Math.round(width*scale)),resizeHeight:Math.max(1,Math.round(height*scale))
    })
  } catch { return failedBoth(failure('UNSUPPORTED_MEDIA','사진을 디코드하지 못했습니다. 원본을 확인해 주세요.')) }
  try {
    const out = {} as Derived
    for (const variant of variants) {
      const factor = Math.min(1,variantEdge[variant]/Math.max(bitmap.width,bitmap.height))
      const canvas = new OffscreenCanvas(Math.max(1,Math.round(bitmap.width*factor)),Math.max(1,Math.round(bitmap.height*factor)))
      try {
        const ctx = canvas.getContext('2d')!
        ctx.imageSmoothingQuality='high'
        ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
        const image = await canvas.convertToBlob({type:'image/webp',quality:variant==='view'?0.88:0.8})
        const saved = await api.media.put(hash,variant,image)
        out[variant] = saved.ok ? ok(image) : saved
      } catch { out[variant]=failure('WRITE_FAILED','사진 표시본 생성에 실패했습니다. 다시 시도해 주세요.') }
      finally { canvas.width = canvas.height = 1 }
    }
    return out
  } finally { bitmap.close() }
}

async function processFile(file:File,stage:(value:ImportProgress['stage'])=>void):Promise<Result<ImportedPhoto>> {
  stage('inspect')
  const checked = await inspect(file)
  if (!checked.ok) return checked
  const info = checked.data
  const extension = /\.(jpe?g|webp|png)$/i.exec(file.name)?.[1]?.toLowerCase().replace('jpg','jpeg')
  if (extension && 'image/'+extension !== info.mime)
    return failure('UNSUPPORTED_MEDIA','파일 확장자와 실제 사진 형식이 다릅니다.')
  const {suggestion,swapped} = await metadata(file)
  stage('upload')
  const uploaded = await api.media.upload(file.type ? file : file.slice(0,file.size,info.mime))
  if (!uploaded.ok) return uploaded
  const {reused,...original} = uploaded.data
  const photo = {...original,originalName:file.name}
  stage('resize')
  const warnings:ImportedPhoto['warnings'] = {}
  const results = await derive(photo.hash,file,info,swapped).catch(()=>
    failedBoth(failure('WRITE_FAILED','표시본을 다시 만들어 주세요.')))
  for (const variant of variants) {
    const result=results[variant]
    if (!result.ok) warnings[variant]=result.error
  }
  return ok({photo,suggestion,reused,warnings})
}

export async function importPhotos(files:Iterable<File>,onProgress?:Progress) {
  const batch = [...files]
  const results:Result<ImportedPhoto>[] = []
  for (const [index,file] of batch.entries()) {
    const report = (stage:ImportProgress['stage'],result?:Result<ImportedPhoto>) =>
      onProgress?.({index,count:batch.length,file,stage,result})
    const result = await schedule(1,()=>processFile(file,report)).catch(()=>
      failure('BAD_REQUEST','사진을 읽지 못했습니다. 이 파일만 다시 시도해 주세요.'))
    results.push(result)
    report(result.ok?'done':'failed',result)
  }
  return results
}
export async function importPhoto(file:File,onProgress?:Progress) {
  return (await importPhotos([file],onProgress))[0]
}

const requests = new Map<string,Promise<Result<Blob>>>()
const rebuilding = new Map<Hash,Promise<Derived>>()
export function getPhoto(hash:Hash,variant:Variant|'original',visible=true):Promise<Result<Blob>> {
  const key=hash+':'+variant
  const existing = requests.get(key)
  if (existing) return existing
  const request = api.media.get(hash,variant).then(async result=>{
    if (result.ok || variant === 'original' || result.error.code !== 'DERIVATIVE_MISSING') return result
    let build = rebuilding.get(hash)
    if (!build) {
      build = schedule(visible?0:2,async()=>{
        const original = await getPhoto(hash,'original')
        if (!original.ok) return failedBoth(original)
        const checked=await inspect(original.data)
        if (!checked.ok) return failedBoth(checked)
        const {swapped}=await metadata(original.data)
        return derive(hash,original.data,checked.data,swapped)
      }).catch(()=>failedBoth(failure('WRITE_FAILED','사진 표시본을 복구할 수 없습니다.')))
        .finally(()=>{rebuilding.delete(hash)})
      rebuilding.set(hash,build)
    }
    return (await build)[variant]
  }).finally(()=>{requests.delete(key)})
  requests.set(key,request)
  return request
}
