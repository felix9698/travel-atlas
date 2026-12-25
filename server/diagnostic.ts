import { appendFileSync, lstatSync, mkdirSync, renameSync, type Stats } from 'node:fs'
import { dirname } from 'node:path'
import type { Browser } from './edge.ts'
import type { Runtime } from '../shared/api.ts'

const stages=['launcher','runtime','manifest','profile','bind','browser','lifecycle','storage','exit'] as const
type Stage=typeof stages[number]
type Detail={port?:number,browser?:Browser,error?:unknown,exit?:number,executable?:boolean}
const limit=256*1024
function stat(file:string):Stats|undefined {
  return lstatSync(file,{throwIfNoEntry:false})
}
// Never serialize an exception, a URL, argv, the environment or a caller-supplied object.
export function diagnostics(file:string,runtime:Runtime) {
  return (stage:Stage,detail:Detail={})=>{
    try {
      if(!stages.includes(stage)) return
      const code=(detail.error as NodeJS.ErrnoException|undefined)?.code
      const row=JSON.stringify({time:new Date().toISOString(),release:runtime.release,
        build:/^[0-9a-f-]{36}$/i.test(runtime.buildId)?runtime.buildId:undefined,
        os:runtime.platform,cpu:process.arch,stage,
        executable:typeof detail.executable==='boolean'?detail.executable:undefined,
        port:Number.isInteger(detail.port)?detail.port:undefined,
        browser:['chrome','edge','default'].includes(detail.browser??'')?detail.browser:undefined,
        error:detail.error===undefined?undefined:code && ['ENOENT','EACCES','EPERM','EIO','EROFS','ENOSPC','EADDRINUSE',
          'LOCATION_BUSY','LOCATION_CHANGED','ARCHIVE_UNAVAILABLE','ARCHIVE_MISSING','BUILD_MISMATCH',
          'HISTORY_FAILED','WRITE_FAILED','LOCATION_COPY_FAILED','LOCATION_COMMIT_FAILED','PICKER_FAILED'].includes(code)?code:'FAILED',
        exit:Number.isInteger(detail.exit)?detail.exit:undefined})+'\n'
      const dir=dirname(file)
      mkdirSync(dir,{recursive:true,mode:0o700})
      if(!stat(dir)?.isDirectory()) return
      const current=stat(file)
      if(current && (!current.isFile() || current.nlink!==1)) return
      if(current && current.size+Buffer.byteLength(row)>limit) renameSync(file,file+'.1')
      appendFileSync(file,row,{mode:0o600})
    } catch { /* Diagnostics must never prevent a launch or a save. */ }
  }
}
