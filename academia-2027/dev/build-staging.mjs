// Empaqueta la aplicación; --live elimina los avisos del entorno ficticio.
import {readFileSync} from 'node:fs'
const root=new URL('../',import.meta.url)
const sourceNames=['worker.mjs','api.mjs','auth.mjs','admin-agenda.mjs','admin-dashboard.mjs','student-read.mjs','d1-operations.mjs','finance-store.mjs','renewal-store.mjs','sport-store.mjs','sport-controls.mjs','membership-store.mjs','admin-student-profile.mjs','notifications-store.mjs','location-resources.mjs','weekly-schedules.mjs']
const assetNames={'web/index.html':'/web/','web/app.mjs':'/web/app.mjs','web/progress-cache.mjs':'/web/progress-cache.mjs','web/app.css':'/web/app.css','src/theme.css':'/src/theme.css','preview/preview.css':'/preview/preview.css'}
const modules=Object.fromEntries(sourceNames.map(name=>[name,readFileSync(new URL(`src/${name}`,root),'utf8')]))
for(const [name,body] of Object.entries(modules))for(const match of body.matchAll(/from\s+['"]\.\/([^'"]+)['"]/g))if(!Object.hasOwn(modules,match[1]))throw new Error(`Falta el módulo ${match[1]} requerido por ${name}`)
const assets=Object.fromEntries(Object.entries(assetNames).map(([file,url])=>[url,readFileSync(new URL(file,root),'utf8')]))
if(process.argv.includes('--live')){
 assets['/web/']=assets['/web/'].replace(' · Entorno de pruebas','').replace('<div class="demo-bar">Entorno de pruebas · datos ficticios</div>','')
 assets['/web/app.mjs']=assets['/web/app.mjs'].replace('Entorno aislado de pruebas. No utilices credenciales reales.','Acceso reservado a la academia.').replace('Datos del entorno de pruebas','Actividad de la academia').replace('Administración · entorno de pruebas','Administración')
}
modules['staging.mjs']=`import app from './worker.mjs';\nconst files=${JSON.stringify(assets)};\nexport default {async fetch(req,env,ctx){const u=new URL(req.url);if(u.pathname==='/')return Response.redirect(new URL('/web/',u),302);if(Object.hasOwn(files,u.pathname)){const type=u.pathname.endsWith('.css')?'text/css':u.pathname.endsWith('.mjs')?'text/javascript':'text/html';return new Response(files[u.pathname],{headers:{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Robots-Tag':'noindex'}})}return app.fetch(req,env,ctx)},async scheduled(c,e,x){return app.scheduled(c,e,x)}};`
process.stdout.write(JSON.stringify(modules))
