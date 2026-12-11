import {handleRequest} from './api.mjs'
import {limaDate} from './d1-operations.mjs'
import {materializeWeeklySessions} from './weekly-schedules.mjs'
export default {
 async fetch(request,env){
  if(new URL(request.url).pathname.startsWith('/api/'))return handleRequest(request,env)
  return env.ASSETS?env.ASSETS.fetch(request):new Response('No encontrado',{status:404})
 },
 async scheduled(controller,env){
  const date=limaDate(new Date(controller.scheduledTime))
  await env.DB.batch([
   env.DB.prepare("UPDATE bookings SET status='cancelled' WHERE status='reserved' AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=bookings.session_id AND s.session_date<?)").bind(date),
   env.DB.prepare("UPDATE trial_classes SET status='cancelled' WHERE status='reserved' AND EXISTS (SELECT 1 FROM class_sessions s WHERE s.id=trial_classes.session_id AND s.session_date<?)").bind(date)
  ])
  await materializeWeeklySessions(env.DB,new Date(controller.scheduledTime))
 }
}
