import { randomUUID, createHash } from 'node:crypto'
import { existsSync, readdirSync, realpathSync, unlinkSync, readFileSync, writeFileSync, copyFileSync, mkdirSync } from 'node:fs'
import { resolve } from 'node:path'
process.env.TRAVEL_BUILD_ID = randomUUID()
const { build } = await import('vite')
const web = await build()
await build({
  configFile:false,
  define: { __TRAVEL_BUILD_ID__: JSON.stringify(process.env.TRAVEL_BUILD_ID) },
  ssr: { noExternal:true },
  build: {
    ssr:'server/index.ts', target:'node24', outDir:'dist', emptyOutDir:false,
    rolldownOptions:{ output:{ entryFileNames: 'server.mjs' } }
  }
})

// Only retire generated files after both builds succeed.
const emitted = new Set([web].flat().flatMap(result => result.output.map(file => file.fileName)))
// Keep the existing data URLs. The other notices share a name, so give each its own directory.
for (const [source,folder] of [['data','legal'],['geo','legal/geo'],['ui','legal/ui']]) {
  mkdirSync('dist/web/'+folder,{recursive:true})
  for (const file of readdirSync('assets/'+source,{withFileTypes:true})) {
    if (!file.isFile() || !/(?:^|[-_.])(?:NOTICE|LICENSE|OFL)\.(?:md|txt)$/i.test(file.name)) continue
    const name = folder+'/'+file.name
    copyFileSync('assets/'+source+'/'+file.name,'dist/web/'+name)
    emitted.add(name)
  }
}
copyFileSync('assets/data/countries.json','dist/web/legal/countries.json')
emitted.add('legal/countries.json')
const entry = 'index.html'
const files = Object.fromEntries([...emitted].map(path=>[path,createHash('sha256').update(readFileSync('dist/web/'+path)).digest('hex')]))
writeFileSync('dist/manifest.json',JSON.stringify({buildId:process.env.TRAVEL_BUILD_ID,entry,files},null,2))
for (const dir of ['assets', 'tools']) {
  const path = resolve('dist/web',dir)
  if (!existsSync(path) || realpathSync.native(path) !== path) continue
  for (const entry of readdirSync(path,{withFileTypes:true})) {
    const file = dir + '/' + entry.name
    if (!entry.isFile() || emitted.has(file)) continue
    if (file === 'tools/map.html' || /^assets\/.+-[\w-]{8}\.\w+$/.test(file)) unlinkSync(resolve(path,entry.name))
  }
}
