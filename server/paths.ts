import fs from 'node:fs/promises'
import { posix, sep } from 'node:path'

// Keep the actual filesystem spelling for I/O. Only comparisons and IDs use this key.
export function pathKey(value:string,os=process.platform) {
  return os==='win32'?value.toLowerCase():value.normalize('NFC')
}
export const samePath=(a:string,b:string)=>pathKey(a)===pathKey(b)
export function containsPath(base:string,path:string) {
  const key=pathKey(base)
  return samePath(base,path) || pathKey(path).startsWith(key.endsWith(sep)?key:key+sep)
}

export function macPath(input:string) {
  if(!input.startsWith('/') || input.startsWith('//') || /[\x00-\x1f\x7f]/.test(input) ||
    input.split('/').some(p=>p==='.' || p==='..' || /\.app$/i.test(p))) return
  const path=posix.resolve(input)
  if(path!=='/') return path
}

// A ._ prefix by itself is not evidence. Check the AppleDouble magic, version,
// directory length and entry ranges. Never follow a link or ignore a directory.
export async function finderMetadata(file:string,name:string) {
  if(name!=='.DS_Store' && !name.startsWith('._')) return false
  const stat=await fs.lstat(file)
  if(!stat.isFile() || stat.isSymbolicLink()) return false
  if(name==='.DS_Store') return true
  if(stat.size<38) return false
  const handle=await fs.open(file,'r')
  try {
    const header=Buffer.alloc(26)
    if((await handle.read(header)).bytesRead!==26 || header.readUInt32BE()!==0x00051607 ||
      header.readUInt32BE(4)!==0x00020000) return false
    const count=header.readUInt16BE(24)
    if(!count || count>128 || stat.size<26+count*12) return false
    const entries=Buffer.alloc(count*12)
    if((await handle.read(entries)).bytesRead!==entries.length) return false
    for(let i=0;i<entries.length;i+=12){
      const offset=entries.readUInt32BE(i+4),size=entries.readUInt32BE(i+8)
      if(offset<26+entries.length || offset+size>stat.size) return false
      // A non-empty resource fork can carry user data. Include that sidecar
      // in the verified copy instead of treating it as disposable Finder state.
      if(entries.readUInt32BE(i)===2 && size!==0) return false
    }
    return true
  } finally {await handle.close()}
}
