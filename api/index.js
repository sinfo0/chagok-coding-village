'use strict';
const crypto=require('node:crypto'),E=require('../board-engine'),validate=require('../lib/mission-validation');
function timing(a,b){const x=Buffer.from(a||''),y=Buffer.from(b||'');return x.length===y.length&&crypto.timingSafeEqual(x,y)}
function env(){return {url:process.env.SUPABASE_URL,key:process.env.SUPABASE_SERVICE_ROLE_KEY,secret:process.env.SESSION_SECRET,teacher:process.env.TEACHER_TOKEN}}
async function database(table,method='GET',params={},body,prefer){const c=env();const url=new URL(c.url.replace(/\/$/,'')+'/rest/v1/'+table);for(const[k,v]of Object.entries(params))url.searchParams.set(k,String(v));const res=await fetch(url,{method,headers:{apikey:c.key,Authorization:'Bearer '+c.key,'Content-Type':'application/json',...(prefer?{Prefer:prefer}:{})},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(7000)});const raw=await res.text();let data;try{data=raw?JSON.parse(raw):null}catch(e){data=null}if(!res.ok){const error=Error(data?.message||'데이터베이스 연결을 확인하세요.');error.status=res.status===401||res.status===403?503:400;throw error}return data}
const rpc=(name,args)=>database('rpc/'+name,'POST',{},args);
async function allRows(table,params={}){const out=[];for(let offset=0;;offset+=500){const batch=await database(table,'GET',{...params,limit:500,offset});out.push(...batch);if(batch.length<500)return out;}}
const sign=s=>crypto.createHmac('sha256',env().secret).update(s).digest('base64url');
function sessionId(req){const cookie=(req.headers.cookie||'').split(';').map(x=>x.trim()).find(x=>x.startsWith('village_session='));if(!cookie)return null;const value=decodeURIComponent(cookie.slice(16));const i=value.lastIndexOf('.');if(i<0)return null;const id=value.slice(0,i);return /^[a-zA-Z0-9_-]{20,100}$/.test(id)&&timing(sign(id),value.slice(i+1))?id:null}
function setSession(res,sid,req){const secure=process.env.VERCEL||req.headers['x-forwarded-proto']==='https';res.setHeader('Set-Cookie',`village_session=${sid}.${sign(sid)}; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000${secure?'; Secure':''}`)}
async function createSession(res,req,sid){sid=sid||crypto.randomBytes(32).toString('base64url');await database('vm_sessions','POST',{on_conflict:'id'},{id:sid},'resolution=ignore-duplicates,return=minimal');setSession(res,sid,req);return sid}
const validMission=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{1,80}$/.test(s);
async function completed(sid){return (await database('vm_completions','GET',{session:'eq.'+sid,select:'mission'})).map(r=>r.mission)}
module.exports=async function handler(req,res){
 const send=(status,data)=>{res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(data))};
 try{
  const c=env();if(!c.url||!c.key||!c.secret||c.secret.length<32)return send(503,{error:'서버 DB 설정이 필요합니다. Vercel 환경변수를 확인하세요.',configured:false});
  const u=new URL(req.url,'http://localhost'),route=String(req.query?.route||u.searchParams.get('route')||u.pathname.replace(/^\/api\//,''));
  if(req.method==='POST'&&req.headers.origin){const origin=new URL(req.headers.origin);if(origin.host!==req.headers.host&&origin.host!==req.headers['x-forwarded-host'])return send(403,{error:'다른 사이트에서 요청할 수 없습니다.'})}
  let sid=sessionId(req);let data=req.body;if(typeof data==='string'){if(data.length>64000)return send(413,{error:'요청이 너무 큽니다.'});data=JSON.parse(data)}data=data||{};if(Buffer.byteLength(JSON.stringify(data))>64000)return send(413,{error:'요청이 너무 큽니다.'});
  const teacher=Boolean(c.teacher)&&timing(req.headers.authorization,'Bearer '+c.teacher);
  if(route.startsWith('teacher/')&&!teacher)return send(401,{error:'교사 인증이 필요합니다.'});
  if(req.method==='GET'){
   if(route==='session'){sid=await createSession(res,req,sid);return send(200,{completed:await completed(sid),identified:sid.startsWith('student_'),storage:'supabase',teacherAvailable:Boolean(c.teacher)})}
   if(route==='catalog'){const rows=await allRows('vm_missions',{enabled:'eq.true',select:'id,fixture',order:'ordinal.asc'});return send(200,Object.fromEntries(rows.map(r=>[r.id,r.fixture])))}
   if(route==='faqs'){const mid=u.searchParams.get('mission')||'all';if(!validMission(mid))return send(400,{error:'의뢰를 확인하세요.'});return send(200,await database('vm_faqs','GET',{or:`(mission.eq.all,mission.eq.${mid})`,select:'*',order:'id.asc'}))}
   if(route==='progress'){if(!sid)return send(401,{error:'학번으로 접속하세요.'});const rows=await database('vm_progress','GET',{session:'eq.'+sid,select:'body'});return send(200,{drafts:rows[0]?.body||{},completed:await completed(sid)})}
   if(route==='wallet'){if(!sid)return send(401,{error:'페이지를 다시 열어주세요.'});return send(200,await rpc('vm_wallet',{p_session:sid}))}
   if(route==='notes'){const mid=u.searchParams.get('mission')||'supply';if(!validMission(mid))return send(400,{error:'의뢰를 확인하세요.'});const notes=await database('vm_notes','GET',{mission:'eq.'+mid,status:'eq.approved',select:'id,mission,body,status,created',order:'created.desc',limit:50});const own=sid?await database('vm_notes','GET',{session:'eq.'+sid,mission:'eq.'+mid,select:'id,body,status',order:'created.desc'}):[];const reactions=sid?await database('vm_reactions','GET',{session:'eq.'+sid,select:'note,kind'}):[];let counts=[];if(notes.length)counts=await database('vm_reactions','GET',{note:'in.('+notes.map(n=>n.id).join(',')+')',kind:'eq.helpful',select:'note'});return send(200,{notes:notes.map(n=>({...n,helpful:counts.filter(r=>r.note===n.id).length})),own,reactions:reactions.map(r=>[r.note,r.kind])})}
   if(route==='teacher/missions'){const rows=await allRows('vm_missions',{select:'*',order:'ordinal.asc'});return send(200,rows)}
   if(route==='teacher/notes'){const rows=await database('vm_notes','GET',{select:'id,mission,body,status,created',order:'created.desc',limit:200}),reports=await database('vm_reactions','GET',{kind:'eq.report',select:'note'});rows.sort((a,b)=>(a.status==='pending'?0:1)-(b.status==='pending'?0:1)||b.created-a.created);return send(200,rows.map(r=>({...r,reports:reports.filter(x=>x.note===r.id).length})))}
   return send(404,{error:'없는 경로입니다.'});
  }
  if(req.method!=='POST')return send(405,{error:'허용되지 않은 요청입니다.'});
  if(route==='login'){const n=String(data.student_no||'').trim();if(!/^\d{3,12}$/.test(n))return send(400,{error:'학번은 숫자 3~12자리입니다.'});await createSession(res,req,'student_'+crypto.createHmac('sha256',c.secret).update('student:'+n).digest('hex'));return send(200,{ok:true})}
  if(route==='logout'){await createSession(res,req);return send(200,{ok:true})}
  if(route==='teacher/missions'){
   if(Object.hasOwn(data,'enabled')){if(typeof data.enabled!=='boolean'||!validMission(data.id))return send(400,{error:'출제 상태를 확인하세요.'});await database('vm_missions','PATCH',{id:'eq.'+data.id},{enabled:data.enabled},'return=minimal');return send(200,{ok:true})}
   let f;try{f=validate(data.fixture)}catch(e){return send(400,{error:e.message})}const id=data.id||'custom_'+crypto.randomBytes(6).toString('hex');if(!validMission(id))return send(400,{error:'문제 식별값을 확인하세요.'});if(data.id){const done=await database('vm_completions','GET',{mission:'eq.'+id,select:'mission',limit:1});if(done.length)return send(409,{error:'완료 기록이 있는 문제는 복사해서 새 문제로 추가하세요.'});await database('vm_missions','PATCH',{id:'eq.'+id},{fixture:f},'return=minimal')}else await database('vm_missions','POST',{}, {id,fixture:f,enabled:true},'return=minimal');return send(200,{ok:true,id})
  }
  if(route==='teacher/notes'){if(!['approved','rejected'].includes(data.status)||!Number.isSafeInteger(data.id))return send(400,{error:'쪽지와 검토 상태를 확인하세요.'});await database('vm_notes','PATCH',{id:'eq.'+data.id},{status:data.status},'return=minimal');return send(200,{ok:true})}
  if(!sid)return send(401,{error:'페이지를 새로 열어주세요.'});
  if(route==='progress'){if(!sid.startsWith('student_'))return send(401,{error:'학번으로 접속하면 다른 기기에서 이어 할 수 있어요.'});if(!data.drafts||typeof data.drafts!=='object'||Array.isArray(data.drafts)||JSON.stringify(data.drafts).length>50000)return send(400,{error:'편집 기록을 확인하세요.'});await database('vm_progress','POST',{on_conflict:'session'},{session:sid,body:data.drafts},'resolution=merge-duplicates,return=minimal');return send(200,{ok:true})}
  if(route==='completions'){if(!validMission(data.mission)||typeof data.code!=='string'||data.code.length>6000)return send(400,{error:'의뢰와 계획을 확인하세요.'});const rows=await database('vm_missions','GET',{id:'eq.'+data.mission,enabled:'eq.true',select:'fixture',limit:1});if(!rows.length)return send(400,{error:'현재 출제 중인 문제가 아닙니다.'});E.fixtures[data.mission]=rows[0].fixture;let result;try{result=E.simulate(data.mission,data.code);if(result.success&&data.mission==='adaptive')result=E.simulate('adaptive',data.code,{school:3,park:0,shelter:4})}catch(e){return send(400,{error:'계획이 아직 검증을 통과하지 못했습니다.'})}if(!result.success)return send(400,{error:'계획이 아직 검증을 통과하지 못했습니다.'});await database('vm_completions','POST',{on_conflict:'session,mission'},{session:sid,mission:data.mission},'resolution=ignore-duplicates,return=minimal');return send(200,{ok:true})}
  if(route==='notes'){if(!validMission(data.mission)||typeof data.body!=='string')return send(400,{error:'쪽지 내용을 확인하세요.'});return send(201,await rpc('vm_submit_note',{p_session:sid,p_mission:data.mission,p_body:data.body}))}
  if(route==='reactions'){if(!['helpful','report'].includes(data.kind)||!Number.isSafeInteger(data.id))return send(400,{error:'쪽지를 선택하세요.'});const n=await database('vm_notes','GET',{id:'eq.'+data.id,status:'eq.approved',select:'id',limit:1});if(!n.length)return send(400,{error:'공개된 쪽지만 선택할 수 있습니다.'});await database('vm_reactions','POST',{on_conflict:'session,note,kind'},{session:sid,note:data.id,kind:data.kind},'resolution=ignore-duplicates,return=minimal');return send(200,{ok:true})}
  if(route==='purchase')return send(200,await rpc('vm_purchase',{p_session:sid,p_item:String(data.item||''),p_target:String(data.target||'')}));
  if(route==='equip')return send(200,await rpc('vm_equip',{p_session:sid,p_resident:String(data.resident||''),p_slot:String(data.slot||''),p_item:String(data.item||'')}));
  return send(404,{error:'없는 경로입니다.'});
 }catch(e){return send(e.status||500,{error:e.status?e.message:'서버 연결에 문제가 생겼습니다. 잠시 후 다시 시도하세요.'})}
};
module.exports.database=database;
