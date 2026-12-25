// Windows build host. All compiler/build outputs live outside the synced project.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { createHash,randomUUID } from 'node:crypto'
import { join,resolve,dirname,basename } from 'node:path'
import * as fs from 'node:fs'
import { release } from '../shared/version.ts'
import { runtimes,sha,version } from './packaging/node.mjs'

const root=resolve(import.meta.dirname,'..')
const read=file=>fs.readFileSync(file,'utf8')
const json=file=>JSON.parse(read(file))
const check=file=>{const s=fs.lstatSync(file);assert(s.isFile()&&!s.isSymbolicLink(),file)}
function copyFile(src,dest){
  check(src)
  fs.mkdirSync(dirname(dest),{recursive:true})
  fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL)
}
function walk(path,action) {
  const stat=fs.lstatSync(path)
  assert(!stat.isSymbolicLink(),'Unexpected link '+path)
  if(stat.isFile()) return action(path)
  assert(stat.isDirectory())
  for(const name of fs.readdirSync(path).sort()) walk(join(path,name),action)
}

const flag=process.argv[2]
assert(process.argv.length<=3 && (!flag || ['--trial','--trial-update'].includes(flag)))
assert(process.platform==='win32' && /^\d+\.\d+\.\d+$/.test(release))
assert(Number(process.versions.node.split('.')[0])>=24)
process.chdir(root)
const python='python.exe'
const csc=join(process.env.SystemRoot,'Microsoft.NET/Framework64/v4.0.30319/csc.exe')
check(csc)
const local=join(process.env.LOCALAPPDATA,'TravelAtlas/dev/app')
fs.mkdirSync(local,{recursive:true})
const stage=fs.mkdtempSync(join(local,flag?'trial-':'package-'))
const target=flag?stage:root
const destination=join(target,'release',release)
if(fs.existsSync(destination)) throw Error('Release already exists. Use a new version.')
const input=join(stage,'input')
const out=join(stage,'out')
console.log('STAGE',stage)
const env={...process.env,LOCALAPPDATA:join(stage,'pc'),USERPROFILE:join(stage,'home'),HOME:join(stage,'home'),
  TEMP:join(stage,'temp'),TMP:join(stage,'temp'),PYTHONUTF8:'1'}
for(const key of Object.keys(env)) if(/^(NODE_|VITE_|TRAVEL_)/i.test(key)) delete env[key]
for(const folder of [input,env.TEMP,env.LOCALAPPDATA,env.HOME]) fs.mkdirSync(folder)
function run(exe,args) {
  const child=spawnSync(exe,args,{cwd:input,env,stdio:'inherit',windowsHide:true})
  if(child.error) throw child.error
  assert.equal(child.status,0,basename(exe)+' failed')
}
const pyArgs=['-I','-X','utf8','-B']
run(python,[...pyArgs,'-c','import sys; print(sys.version); assert sys.version_info >= (3,12)'])
const compiler=spawnSync(csc,['/utf8output','/help'],{cwd:input,env,encoding:'utf8',windowsHide:true})
assert.equal(compiler.status,0,'csc.exe unavailable')
console.log(compiler.stdout.split('\n')[0].trim())
console.log('Node',process.version,'Vite',json('node_modules/vite/package.json').version)
const pkg=json('package.json'),lock=json('package-lock.json').packages
for(const group of ['dependencies','devDependencies']) assert.deepEqual(pkg[group],lock[''][group])
for(const [path,entry] of Object.entries(lock)){
  if(!path) continue
  assert(/^node_modules\//.test(path) && !path.includes('..'))
  const name=join(path,'package.json')
  if(!entry.optional || fs.existsSync(name)) assert.equal(json(name).version,entry.version,path)
}
const sources=['src','shared','server','assets','index.html','tsconfig.json','vite.config.ts','package.json',
  'package-lock.json','tools/build.mjs','tools/package.mjs','tools/launcher','tools/packaging']
function snapshot(copy) {
  const hash=createHash('sha256')
  for(const name of sources) walk(name,file=>{
    const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex')
    const sum=digest(file)
    if(copy) {
      copyFile(file,join(input,file))
      assert.equal(digest(join(input,file)),sum)
    }
    hash.update(JSON.stringify([file,sum]))
  })
  return hash.digest('hex')
}
const source=snapshot(true)
console.log('Source',source)
const cache=await runtimes()
// No junctions to user data, Vite environment files, generated caches or .bin scripts.
const modules=join(input,'node_modules')
fs.mkdirSync(modules)
for(const name of fs.readdirSync('node_modules').filter(n=>!n.startsWith('.'))) {
  walk(join('node_modules',name),file=>copyFile(file,join(input,file)))
}
const pre=join(input,'tools/launcher')
if(flag) {
  // Only private test ZIPs receive the isolated port list and offline Edge switches.
  // Neither of these replacements can be published through this command.
  function replace(file,from,to){
    const path=join(input,file),source=read(path)
    assert.equal(source.split(from).length,2)
    fs.writeFileSync(path,source.replace(from,to))
  }
  replace('server/index.ts','[43170,43171,43172,43173,43174]','[45440,45441]')
  replace('server/edge.ts',"const common=[","const common=['--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1','--remote-debugging-port=0',")
  if(flag==='--trial-update') replace('index.html','<head>','<head>\n  <meta name="trial-update" content="2">')
}
run(process.execPath,['tools/build.mjs'])
const id=json(join(input,'dist/manifest.json')).buildId
assert.match(id,/^[0-9a-f-]{36}$/)
console.log('BUILD',id)
const cs=join(stage,'launcher.cs')
fs.writeFileSync(cs,read(join(pre,'Windows.cs')).replaceAll('@RELEASE@',release).replaceAll('@BUILD@',id))
run(csc,['/nologo','/codepage:65001','/optimize+','/target:winexe','/platform:x64','/reference:System.Windows.Forms.dll',
  '/win32icon:assets/icon/app.ico','/out:'+join(stage,'launcher.exe'),cs])
run(python,[...pyArgs,'tools/packaging/archives.py',stage,cache,version,release,id])
const zipNames=['macos-test','windows-x64'].map(os=>'TravelAtlas-'+release+'-'+os+'.zip')
const sums=[]
for(const file of zipNames) sums.push(await sha(join(out,file))+'  '+file)
fs.writeFileSync(join(out,'SHA256SUMS.txt'),sums.join('\n')+'\n',{flag:'wx'})
console.log(sums.join('\n'))
const allow=[...zipNames,'Windows Guide.md','Windows Guide.ko.md','Mac First Run.md','Mac First Run.ko.md','SHA256SUMS.txt'].sort()
assert.deepEqual(fs.readdirSync(out).sort(),allow)
if(!flag){
  assert.equal(snapshot(false),source,'Product or packaging source changed. Recheck and rerun.')
  assert(!/Nager/i.test(read('assets/data/DEMO-NOTICE.md')))
  assert(!/^\s*(?!\/\/).*holidays\s*:/mi.test(read('assets/demo/plan.ts')))
}
// Only remove the disposable, symlink-free input copy owned by this run.
assert.equal(dirname(stage),local)
assert.equal(fs.realpathSync.native(input),input)
fs.rmSync(input,{recursive:true})
function publish() {
  // A same-volume rename publishes all files together. Never replace a release.
  const parent=dirname(destination)
  fs.mkdirSync(parent,{recursive:true})
  assert.equal(fs.realpathSync.native(parent),parent)
  const temp=join(target,'.new-release-'+randomUUID())
  fs.mkdirSync(temp)
  try {
    for(const file of allow) {
      const staged=join(out,file),dest=join(temp,file)
      copyFile(staged,dest)
      assert.equal(fs.statSync(staged).size,fs.statSync(dest).size)
      assert(fs.readFileSync(staged).equals(fs.readFileSync(dest)))
    }
    assert(!fs.existsSync(destination))
    fs.renameSync(temp,destination)
  } catch(error) {
    for(const file of allow) if(fs.existsSync(join(temp,file))) fs.unlinkSync(join(temp,file))
    fs.rmdirSync(temp)
    throw error
  }
}
publish()
console.log(flag?'TRIAL ONLY':'PUBLISHED',destination,id)
