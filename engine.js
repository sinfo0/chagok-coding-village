/* Restricted Python-shaped interpreter shared by browser and server. No eval. */
(function(root){
const fixtures={
 supply:{title:'물류망을 가동하라',brief:'본부의 자재를 학교·공원·주거 구역에 공급하세요. 차량 적재량은 3개입니다. 이동 경로와 왕복 횟수에 따라 운영 비용이 달라집니다.',demands:{school:2,park:2,shelter:3},stock:9,budget:64,limit:26,weather:'맑음'},
 water:{title:'한정된 물, 모든 구역에 배분',brief:'필요량이 서로 다른 구역에 물을 공급하세요. 이미 충분한 구역에는 보내지 마세요. 차량은 한 번에 3개까지 적재할 수 있습니다.',demands:{school:0,park:4,shelter:2},stock:6,budget:58,limit:20,weather:'건조'},
 adaptive:{title:'수요가 바뀌어도 작동하는 계획',brief:'이번 상황뿐 아니라 다른 수요에서도 작동하는 계획을 만드세요. 현재 수요를 확인하고 반복·선택 구조로 설계하세요. 성공 후 새로운 수요로 한 번 더 검증합니다.',demands:{school:1,park:3,shelter:2},stock:9,budget:66,limit:16,weather:'흐림'}
};
const names={hq:'본부',school:'학교',park:'공원',shelter:'주거 구역'};
const edges={hq:{school:3,park:4,shelter:5},school:{hq:3,park:2,shelter:4},park:{hq:4,school:2,shelter:2},shelter:{hq:5,school:4,park:2}};
class Fault extends Error{constructor(message,line){super(message);this.line=line}}
function tokenize(s){let out=[];while(s.trim()){s=s.trimStart();const m=s.match(/^(\d+|'[^'\n]*'|"[^"\n]*"|>=|<=|==|!=|[><(),+\-]|[A-Za-z_][A-Za-z_0-9]*)/);if(!m)throw new Fault('알 수 없는 기호: '+s.slice(0,8));out.push(m[0]);s=s.slice(m[0].length)}return out}
function expression(source,env,state){const ts=tokenize(source);let k=0;const take=()=>ts[k++];
 function atom(){const t=take();if(t===undefined)throw new Fault('조건이나 값이 비어 있어요.');if(t==='('){const v=or();if(take()!==')')throw new Fault('닫는 괄호가 필요해요.');return v}if(/^\d+$/.test(t))return Number(t);if(/^['"]/.test(t))return t.slice(1,-1);if(t==='True')return true;if(t==='False')return false;
 if(ts[k]==='('){take();let args=[];if(ts[k]!==')'){do{args.push(or());if(ts[k]!==',')break;take()}while(true)}if(take()!==')')throw new Fault('함수 괄호를 확인하세요.');const funcs={...(env.__queries||{}),need:p=>state.need[validPlace(p)]||0,load:()=>state.load,stock:()=>state.stock,sites:()=>['school','park','shelter'],range:n=>{if(!Number.isInteger(n)||n<0||n>40)throw new Fault('range는 0~40의 정수만 사용하세요.');return Array.from({length:n},(_,i)=>i)},location:()=>state.at};if(!Object.hasOwn(funcs,t))throw new Fault('사용할 수 없는 조회 함수: '+t);return funcs[t](...args)}if(Object.hasOwn(env,t))return env[t];throw new Fault('정의하지 않은 이름: '+t)}
 function math(){let v=atom();while(['+','-'].includes(ts[k])){const op=take(),b=atom();if(typeof v!=='number'||typeof b!=='number')throw new Fault('숫자끼리 계산하세요.');v=op==='+'?v+b:v-b}return v}
 function cmp(){let a=math();if(['>','<','>=','<=','==','!='].includes(ts[k])){const op=take(),b=math();a=op==='>'?a>b:op==='<'?a<b:op==='>='?a>=b:op==='<='?a<=b:op==='=='?a===b:a!==b}return a}
 function negate(){if(ts[k]==='not'){take();return !negate()}return cmp()}function and(){let v=negate();while(ts[k]==='and'){take();const b=negate();v=!!v&&!!b}return v}function or(){let v=and();while(ts[k]==='or'){take();const b=and();v=!!v||!!b}return v}const v=or();if(k!==ts.length)throw new Fault('식의 끝을 확인하세요: '+ts[k]);return v}
function validPlace(p){if(!Object.hasOwn(names,p))throw new Fault('장소는 hq, school, park, shelter 중 하나예요.');return p}
function parse(code){if(code.length>6000)throw new Fault('프로그램은 6,000자 이내로 작성하세요.');let rows=code.split('\n').map((raw,i)=>{if(raw.includes('\t'))throw new Fault('탭 대신 공백 4칸을 사용하세요.',i+1);return {text:raw.trim(),indent:raw.length-raw.trimStart().length,line:i+1}}).filter(x=>x.text&&!x.text.startsWith('#'));let p=0,count=0;
 function block(indent){let out=[];while(p<rows.length&&rows[p].indent>=indent){const r=rows[p];if(r.indent!==indent)throw new Fault('들여쓰기는 4칸씩 맞춰주세요.',r.line);if(/^(elif |else:)/.test(r.text))break;p++;count++;let m;
 if(m=r.text.match(/^(if|while) (.+):$/)){const n={type:m[1],expr:m[2],line:r.line};n.body=child(r);if(n.type==='if'){n.branches=[{expr:n.expr,body:n.body}];while(p<rows.length&&rows[p].indent===indent&&/^(elif |else:)/.test(rows[p].text)){const e=rows[p++];count++;const q=e.text.match(/^elif (.+):$/);if(!q&&e.text!=='else:')throw new Fault('elif 조건: 또는 else: 형태를 확인하세요.',e.line);n.branches.push({expr:q?q[1]:null,body:child(e)});if(!q)break}}out.push(n)}
 else if(m=r.text.match(/^for ([a-zA-Z_][a-zA-Z_0-9]*) in (.+):$/)){out.push({type:'for',name:m[1],expr:m[2],body:child(r),line:r.line})}
 else if(m=r.text.match(/^(travel|pickup|deliver|advance|plant|water|inspect|repair|gather|build|swap)\((.*)\)$/)){out.push({type:'cmd',name:m[1],expr:m[2],line:r.line})}
 else throw new Fault('travel(), pickup(), deliver(), if/elif/else, for, while를 사용하세요.',r.line)
 }return out}
 function child(r){if(p>=rows.length||rows[p].indent!==r.indent+4)throw new Fault('이 줄 아래에 공백 4칸으로 명령을 작성하세요.',r.line);return block(r.indent+4)}
 const tree=block(0);if(p!==rows.length)throw new Fault('연결되지 않은 else 또는 들여쓰기를 확인하세요.',rows[p].line);if(!count)throw new Fault('출동 계획을 먼저 작성하세요.');return {tree,count}}
function simulate(id,code,overrides={}){const f=fixtures[id];if(!f)throw new Fault('없는 의뢰입니다.');const state={at:'hq',load:0,stock:f.stock,need:{...f.demands,...overrides},cost:0,delivered:0};const snapshots=[];let ticks=0;const program=parse(code);const record=(line,msg)=>snapshots.push({line,msg,state:JSON.parse(JSON.stringify(state))});record(0,'출동 준비');
 function run(nodes,env){for(const n of nodes){try{if(++ticks>400)throw new Fault('실행 한도를 넘었어요. while 조건이 바뀌는지 확인하세요.');if(n.type==='cmd'){const arg=n.expr?expression(n.expr,env,state):undefined;if(n.name==='travel'){const target=validPlace(arg);if(target===state.at)throw new Fault('이미 '+names[target]+'에 있어요. 불필요한 이동을 줄여보세요.');state.cost+=edges[state.at][target];state.at=target;record(n.line,names[target]+' 이동')}
 if(n.name==='pickup'){if(state.at!=='hq')throw new Fault('물자는 본부(hq)에서만 적재할 수 있어요.');const amount=arg===undefined?Math.min(3-state.load,state.stock):arg;if(!Number.isInteger(amount)||amount<1||state.load+amount>3||amount>state.stock)throw new Fault('적재량·재고를 확인하세요. 차량 정원은 3개예요.');state.load+=amount;state.stock-=amount;state.cost++;record(n.line,amount+'개 적재')}
 if(n.name==='deliver'){if(state.at==='hq')throw new Fault('본부에서는 공급할 수 없어요.');if(state.load<1)throw new Fault('차량에 물자가 없어요. 본부에서 적재하세요.');if(state.need[state.at]<1)throw new Fault('이 구역은 공급이 완료됐어요. 조건으로 확인해보세요.');state.load--;state.need[state.at]--;state.delivered++;state.cost++;record(n.line,names[state.at]+'에 1개 공급')}
 if(state.cost>f.budget)throw new Fault('운영 예산을 초과했어요. 이동 순서와 왕복 횟수를 줄여보세요.');}
 else if(n.type==='if'){for(const br of n.branches)if(br.expr===null||expression(br.expr,env,state)){run(br.body,{...env});break}}
 else if(n.type==='for'){const vals=expression(n.expr,env,state);if(!Array.isArray(vals)||vals.length>40)throw new Fault('for에는 range(횟수) 또는 sites()를 사용하세요.');for(const v of vals)run(n.body,{...env,[n.name]:v})}
 else if(n.type==='while'){let loops=0;while(expression(n.expr,env,state)){if(++loops>60)throw new Fault('같은 반복이 계속돼요. 조건을 바꾸는 명령을 확인하세요.');run(n.body,{...env})}}
 }catch(e){if(!e.line)e.line=n.line;throw e}}}
 let error=null;try{run(program.tree,{})}catch(e){error={message:e.message,line:e.line}}const remaining=Object.values(state.need).reduce((a,b)=>a+b,0);const success=!error&&remaining===0;return {success,state,snapshots,error,remaining,count:program.count,efficient:success&&program.count<=f.limit}}
const api={fixtures,names,parse,simulate,expression};if(typeof module!=='undefined')module.exports=api;else root.VillageEngine=api;
})(typeof window!=='undefined'?window:globalThis);
