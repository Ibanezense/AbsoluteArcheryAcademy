const prefix='academy-progress-v1:'
export function loadProgressCache(store,key,revision){
 try{const parsed=JSON.parse(store.getItem(prefix+key)||'null');return parsed&&parsed.cacheKey===key&&parsed.revision===revision&&Array.isArray(parsed.controls)&&Array.isArray(parsed.summaries)?parsed:null}catch{return null}
}
export function saveProgressCache(store,data){
 try{const safe={cacheKey:data.cacheKey,revision:data.revision,summaries:data.summaries,controls:data.controls.map(c=>({...c,notes:null}))};store.setItem(prefix+data.cacheKey,JSON.stringify(safe))}catch{}
}
