import { resolve } from 'node:path'
import { defineConfig } from 'vite'
import { createHandler } from './server/api.ts'
import { devLocations } from './server/dev.ts'

export default defineConfig(({ command, mode }) => {
  const root = import.meta.dirname
  let locations:Awaited<ReturnType<typeof devLocations>>
  const buildId = command === 'serve' ? 'dev-' + mode : process.env.TRAVEL_BUILD_ID ?? 'local'
  const port = mode === 'plan' ? 43240 : mode === 'map' ? 43230 : mode === 'screen' ? 43220 : 43210
  return {
    root, publicDir: false, cacheDir: resolve(process.env.LOCALAPPDATA!, 'TravelAtlas/dev',mode,'vite'),
    define: { __TRAVEL_BUILD_ID__: JSON.stringify(buildId) },
    optimizeDeps: { include:['exifr','zod'], entries: ['index.html'] },
    server: {
      host:'127.0.0.1', port, strictPort:true, cors:false,
      fs: { strict:true, deny:['.env','.env.*','**/*.{crt,pem,dpapi}', '**/{archive,keys,_design,_reference,server}/**'] },
      watch: { ignored:['**/{archive,_design,_reference,dist}/**'] }
    },
    plugins: [{
      name: 'travel-local',
      transformIndexHtml: {
        order:'pre',
        handler(html) {
          if (command !== 'build') return {html,tags:[
            {tag:'meta',attrs:{name:'travel-archive',content:locations.binding.archiveId},injectTo:'head'}
          ]}
          return {html,tags:[
            { tag:'meta',attrs:{name:'travel-build',content:buildId},injectTo:'head' },
            { tag:'script',attrs:{type:'module',src:'/src/api/lifetime.ts'},injectTo:'head' }
          ]}
        }
      },
      async configureServer(server) {
        if (!['app','screen','map','plan'].includes(mode)) throw new Error('Use --mode app, screen, map or plan')
        locations=await devLocations(root,mode)
        const handle = createHandler({port,...locations.binding,locations,buildId,shutdown:()=>{void server.close()}})
        server.middlewares.use((req,res,next) => handle(req,res,() => {
          let path: string
          try { path = decodeURIComponent(req.url!.split('?')[0]).replaceAll('\\','/') }
          catch { return res.writeHead(400).end() }
          if (/(?:^|\/)(?:archive|keys|server|_design|_reference|\.\.|\.history|\.trash)(?:\/|$)|\.dpapi$/i.test(path))
            return res.writeHead(403).end()
          next()
        }))
      }
    }],
    build: {
      outDir: 'dist/web', emptyOutDir: false,
      rolldownOptions: { input: resolve(root, 'index.html') }
    }
  }
})
