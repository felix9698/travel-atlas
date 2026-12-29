import { spawn } from 'node:child_process'
import fs from 'node:fs/promises'
import { join } from 'node:path'
import { documentSchema, settingsSchema, type Locale, type Save, type Settings } from '../shared/model.ts'
import type { KeyInput, KeyState, Provider, Runtime } from '../shared/api.ts'
import { dataVersion } from '../shared/version.ts'
import { atomic, checkBase, digest, dir, directory, invalid, parseJson, read, regular, retry, serial } from './io.ts'

const settingsFile = documentSchema(settingsSchema)
const defaults: Omit<Settings,'locale'|'reduceMotion'> = {
  homeAirport:'ICN',currency:'KRW',passportCountry:'KR',glassTransparency:80,projection:'mercator',
  offline:false,autoHistoryWeather:false,rememberKeys:true,theme:'dark'
}
async function readSettings(local:string) {
  const raw = await read(join(local,'settings.json'))
  if (!raw) return null
  const parsed = settingsFile.safeParse(parseJson(raw))
  if (!parsed.success) invalid('설정 파일을 확인해 주세요.','settings.invalidFile')
  return {...parsed.data,hash:digest(raw)}
}
// Settings and key registration share the same queue so an older window cannot
// persist a key between unlinking the ciphertext and committing rememberKeys=false.
export function settings(keys:Keys,reduceMotion?:boolean,input?:Save<Settings>,locale:Locale='en-US') {
  return serial(keys.local,async () => {
    const current = await readSettings(keys.local)
    if (input) checkBase(current,input.base)
    const session=keys.storage==='session'
    if (!input && current) return session ? {...current,data:{...current.data,rememberKeys:false}} : current
    const now = new Date().toISOString()
    const doc = settingsFile.parse({
      schemaVersion:dataVersion,rev:(current?.rev ?? 0)+1,createdAt:current?.createdAt ?? now,updatedAt:now,
      data:{...(input?.data ?? {...defaults,locale,reduceMotion:reduceMotion??false}),...(session?{rememberKeys:false}:{})}
    })
    const bytes = JSON.stringify(doc,null,2)
    // A settings GET always passes a boolean. Internal reads omit it and never initialize the file.
    if (input || reduceMotion!==undefined) await atomic(join(keys.local,'settings.json'),bytes,
      doc.data.rememberKeys ? undefined : ()=>keys.forgetSaved())
    return {...doc,hash:digest(bytes)}
  })
}

// Only bytes on stdin/stdout carry secrets. Arguments, error messages and logs do not.
async function dpapi(method:'Protect'|'Unprotect',bytes:Buffer) {
  const script = [
    "$ErrorActionPreference='Stop'",
    'Add-Type -AssemblyName System.Security',
    '$data=[Convert]::FromBase64String([Console]::In.ReadToEnd())',
    '$result=[Security.Cryptography.ProtectedData]::'+method+'($data,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)',
    '[Console]::Out.Write([Convert]::ToBase64String($result))'
  ].join(';')
  const exe = join(process.env.SystemRoot!,'System32','WindowsPowerShell','v1.0','powershell.exe')
  await fs.access(exe)
  return new Promise<Buffer>((accept,reject) => {
    const child = spawn(exe,['-NoProfile','-NonInteractive','-Command',script],{
      windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:15000
    })
    let result = ''
    child.stdin.on('error',reject)
    child.on('error',reject)
    child.stdout.on('data',chunk=>{result+=chunk})
    child.on('close',code=>{
      if (code !== 0 || !result) reject(new Error('DPAPI'))
      else accept(Buffer.from(result,'base64'))
    })
    child.stdin.end(bytes.toString('base64'))
  })
}

export class Keys {
  local:string
  private memory = new Map<Provider,{key:string,state:KeyState}>()
  readonly storage:Runtime['keyStorage']
  constructor(local:string,storage:Runtime['keyStorage']=process.platform==='win32'?'dpapi':'session') {
    this.local=local
    this.storage=storage
  }
  private path(provider:Provider) { return join(this.local,'keys',provider+'.dpapi') }
  private async load(provider:Provider) {
    const saved = this.memory.get(provider)
    if (saved) return saved
    const empty:KeyState = {registered:false,validation:'unchecked',storage:'none'}
    if(this.storage==='session') return {key:undefined,state:empty}
    const encrypted = await directory(this.local,['keys']) && await read(this.path(provider))
    if (!encrypted) return {key:undefined,state:empty}
    try {
      const key = (await dpapi('Unprotect',encrypted)).toString('utf8')
      if (!key) throw new Error('DPAPI')
      const state:KeyState = {registered:true,validation:'unchecked',storage:'dpapi'}
      this.memory.set(provider,{key,state})
      return {key,state}
    } catch {
      empty.warning = '이 PC에서 저장된 키를 열 수 없습니다. 다시 등록해 주세요.'
      empty.warningDetail = {messageId:'key.decryptFailed'}
      return {key:undefined,state:empty}
    }
  }
  // Called with the settings queue held. A failed unlink must stop the settings commit.
  async forgetSaved() {
    if(this.storage==='session') return
    if (!await directory(this.local,['keys'])) return
    for (const provider of ['serpapi','travelAlarm'] as const) {
      const path=this.path(provider)
      if (await regular(path)) {
        await this.load(provider)
        await fs.unlink(path)
      }
      const entry=this.memory.get(provider)
      if (entry) entry.state.storage='memory'
    }
  }
  list() {
    return serial(this.local,async()=>({
      serpapi:(await this.load('serpapi')).state,travelAlarm:(await this.load('travelAlarm')).state
    }))
  }
  // Server-only. The HTTP layer exposes list/update, never the value.
  value(provider:Provider) {
    return serial(this.local,async()=>(await this.load(provider)).key)
  }
  mark(provider:Provider,key:string,valid:boolean) {
    const entry=this.memory.get(provider)
    if (entry?.key===key) entry.state.validation=valid?'valid':'invalid'
  }
  update(provider:Provider,input?:KeyInput) {
    const path = this.path(provider)
    return serial(this.local,async () => {
      const state:KeyState = {registered:!!input,validation:'unchecked',storage:input?'memory':'none'}
      if(this.storage==='session') {
        if(input) this.memory.set(provider,{key:input.key,state})
        else this.memory.delete(provider)
        return state
      }
      const remember=input?.remember && (await readSettings(this.local))?.data.rememberKeys!==false
      const cache = await directory(this.local,['api',provider])
      if (cache) {
        for (const file of await fs.readdir(cache)) {
          const entry = join(cache,file)
          if (await regular(entry)) await retry(()=>fs.unlink(entry))
        }
      }
      if (await directory(this.local,['keys']) && await regular(path)) await retry(()=>fs.unlink(path))
      this.memory.delete(provider)
      if (input) {
        if (remember) {
          try {
            const encoded = await dpapi('Protect',Buffer.from(input.key,'utf8'))
            await dir(this.local,'keys')
            await atomic(path,encoded)
            state.storage = 'dpapi'
          } catch {
            state.warning = '키를 보호해 저장하지 못해 이번 실행 동안만 기억합니다.'
            state.warningDetail = {messageId:'key.memoryOnly'}
          }
        }
        this.memory.set(provider,{key:input.key,state})
      }
      return state
    })
  }
}
