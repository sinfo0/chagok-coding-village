(function(root){
const E=typeof module!=='undefined'?require('./engine.js'):root.VillageEngine;
const extra={
 flower:{kind:'garden',title:'빈 화단에 생기를',brief:'화단을 순회하며 빈 곳에는 심고, 마른 꽃에만 물을 주세요. 이미 핀 꽃은 건드리지 마세요.',cells:[0,1,2,0,1,2],stock:4,budget:30,limit:10,weather:'맑음'},
 garden:{kind:'garden',title:'비 온 뒤의 정원',brief:'꽃이 있는지와 흙이 마른지를 따로 확인하세요. 심은 뒤에는 흙이 말라 있어요.',cells:[2,0,2,1,0,2,1],stock:3,budget:28,limit:10,weather:'비 갠 뒤'},
 garden_debug:{kind:'garden',title:'중복 작업을 줄여라',brief:'이미 관리가 끝난 화단이 많아요. 상태를 검사해 필요한 작업만 수행하세요.',cells:[2,2,1,2,0,2],stock:2,budget:14,limit:10,weather:'맑음'},
 inspect:{kind:'inspect',title:'가게 설비 점검',brief:'설비를 먼저 점검하고, 고장 난 설비만 수리하세요. 정상 설비를 수리하면 오히려 운영을 방해해요.',cells:[0,1,0,1,1],budget:22,limit:10,weather:'맑음'},
 inspect_night:{kind:'inspect',title:'가로등 순회 점검',brief:'가로등을 빠짐없이 점검하고 고장 난 것만 고쳐주세요. 마지막 설비까지 확인해야 완료입니다.',cells:[1,0,0,0,1,0,1],budget:30,limit:10,weather:'해 질 무렵'},
 build:{kind:'build',title:'작은 도서관 개관',brief:'자재를 모아 기초→벽→지붕 순으로 건설하세요. 각 공정의 필요 자재를 확인하고, 부족하면 먼저 확보해야 합니다.',plan:[['foundation',2],['walls',2],['roof',1]],budget:18,limit:9,weather:'맑음'},
 build_stage:{kind:'build',title:'축제 무대 설치',brief:'기반→전기→무대 순으로 설치하세요. 모을 수 있는 자재는 총 6개이며, 불필요한 수집도 비용이 듭니다.',plan:[['base',2],['power',1],['stage',3]],budget:20,limit:10,weather:'맑음'},
 sort:{kind:'sort',title:'배송 우선순위 정리',brief:'주문 번호가 작은 것부터 처리하도록 순서를 정렬하세요. 이웃한 주문만 서로 바꿀 수 있습니다.',values:[4,1,5,2,3],direction:'asc',budget:30,limit:10,weather:'맑음'},
 sort_urgent:{kind:'sort',title:'긴급도 높은 요청부터',brief:'긴급도 숫자가 큰 요청부터 오도록 정렬하세요. 이웃한 요청만 교환할 수 있어요.',values:[2,5,1,4,3],direction:'desc',budget:30,limit:10,weather:'흐림'},
 sort_duplicates:{kind:'sort',title:'같은 우선순위가 있다면',brief:'같은 값이 여러 개 있어요. 숫자가 작은 순으로 정렬하되, 같은 값끼리는 바꾸지 않아도 됩니다.',values:[3,1,3,2,1,2],direction:'asc',budget:45,limit:10,weather:'맑음'}
};
Object.assign(E.fixtures,extra);const basic=E.simulate;
function args(source,env,state){if(!source.trim())return [];let depth=0,quote='',start=0,parts=[];for(let i=0;i<source.length;i++){const c=source[i];if(quote){if(c===quote)quote='';continue}if(c==="'"||c==='"'){quote=c;continue}if(c==='(')depth++;if(c===')')depth--;if(c===','&&depth===0){parts.push(source.slice(start,i));start=i+1}}parts.push(source.slice(start));return parts.map(x=>E.expression(x,env,state))}
function simulate(id,code,override){const f=E.fixtures[id];if(!f||!f.kind)return basic(id,code,override);const p=E.parse(code),s={kind:f.kind,at:f.kind==='garden'?'park':f.kind==='build'?'school':'shelter',load:0,stock:f.stock||0,need:{school:0,park:0,shelter:0},cost:0,delivered:0,cursor:0,cells:(f.cells||[]).map(n=>({plant:n>0,dry:n===1,broken:n===1,checked:false})),values:[...(f.values||[])],materials:0,stage:0};let ticks=0,error=null;const snapshots=[];
const current=()=>{if(s.cursor>=s.cells.length)throw Error('마지막 위치를 지났어요. at_end()를 확인하세요.');return s.cells[s.cursor]};
function remaining(){if(f.kind==='garden')return s.cells.filter(c=>!c.plant||c.dry).length;if(f.kind==='inspect')return s.cells.filter(c=>!c.checked||c.broken).length;if(f.kind==='build')return f.plan.length-s.stage;return s.values.slice(1).filter((v,i)=>f.direction==='desc'?s.values[i]<v:s.values[i]>v).length}
function snap(line,msg){s.need[s.at]=remaining();snapshots.push({line,msg,state:JSON.parse(JSON.stringify(s))})}snap(0,'작업 준비');
const queries={empty:()=>!current().plant,dry:()=>current().dry,broken:()=>{if(!current().checked)throw Error('inspect()로 먼저 점검하세요.');return current().broken},at_end:()=>s.cursor>=s.cells.length,materials:()=>s.materials,stage:()=>s.stage,length:()=>s.values.length,value:i=>{if(!Number.isInteger(i)||i<0||i>=s.values.length)throw Error('주문 번호의 범위를 확인하세요.');return s.values[i]}};
function run(nodes,env){env={...env,__queries:queries};for(const n of nodes){try{if(++ticks>1000)throw Error('실행 한도를 넘었어요. 반복 조건과 범위를 확인하세요.');if(n.type==='cmd'){let a=args(n.expr,env,s),msg='';if(n.name==='advance'){if(!['garden','inspect'].includes(f.kind)||s.cursor>=s.cells.length)throw Error('다음 위치가 없어요.');s.cursor++;msg='다음 위치로 이동'}
else if(n.name==='plant'&&f.kind==='garden'){const c=current();if(c.plant)throw Error('이미 꽃이 있어요. empty()로 빈 곳을 확인하세요.');if(s.stock<1)throw Error('씨앗이 부족해요.');c.plant=true;c.dry=true;s.stock--;msg='꽃 심기'}
else if(n.name==='water'&&f.kind==='garden'){const c=current();if(!c.plant)throw Error('먼저 꽃을 심어야 해요.');if(!c.dry)throw Error('이미 촉촉한 화단이에요. dry()를 확인하세요.');c.dry=false;msg='물 주기'}
else if(n.name==='inspect'&&f.kind==='inspect'){current().checked=true;msg='설비 점검'}
else if(n.name==='repair'&&f.kind==='inspect'){const c=current();if(!c.checked)throw Error('점검부터 해야 고장 여부를 알 수 있어요.');if(!c.broken)throw Error('정상 설비는 수리할 필요가 없어요.');c.broken=false;msg='고장 수리'}
else if(n.name==='gather'&&f.kind==='build'){const total=f.plan.reduce((x,p)=>x+p[1],0);if(s.materials+s.delivered>=total)throw Error('필요한 자재는 이미 모두 모았어요.');s.materials++;msg='자재 1개 확보'}
else if(n.name==='build'&&f.kind==='build'){const target=f.plan[s.stage];if(!target||a[0]!==target[0])throw Error('다음 공정은 '+(target?target[0]:'없음')+'입니다. 선행 공정을 확인하세요.');if(s.materials<target[1])throw Error('자재가 부족해요. 이 공정에는 '+target[1]+'개가 필요해요.');s.materials-=target[1];s.delivered+=target[1];s.stage++;msg=target[0]+' 완성'}
else if(n.name==='swap'&&f.kind==='sort'){const[i,j]=a;if(!Number.isInteger(i)||!Number.isInteger(j)||Math.abs(i-j)!==1||Math.min(i,j)<0||Math.max(i,j)>=s.values.length)throw Error('범위 안에서 이웃한 두 주문만 교환하세요.');[s.values[i],s.values[j]]=[s.values[j],s.values[i]];msg=i+'번 ↔ '+j+'번 교환'}else throw Error('이 의뢰에서는 '+n.name+'()를 사용할 수 없어요. 명령 사전을 확인하세요.');s.cost++;if(s.cost>f.budget)throw Error('작업 예산을 넘었어요. 불필요한 행동을 줄여보세요.');snap(n.line,msg)}
else if(n.type==='if'){for(const b of n.branches)if(b.expr===null||E.expression(b.expr,env,s)){run(b.body,{...env});break}}
else if(n.type==='for'){const vs=E.expression(n.expr,env,s);if(!Array.isArray(vs)||vs.length>40)throw Error('range() 또는 sites()를 사용하세요.');for(const v of vs)run(n.body,{...env,[n.name]:v})}
else if(n.type==='while'){let k=0;while(E.expression(n.expr,env,s)){if(++k>80)throw Error('같은 반복이 계속돼요. advance()나 상태를 바꾸는 명령을 확인하세요.');run(n.body,{...env})}}
}catch(e){if(!e.line)e.line=n.line;throw e}}}
try{run(p.tree,{})}catch(e){error={message:e.message,line:e.line}}return {success:!error&&remaining()===0,state:s,snapshots,error,remaining:remaining(),count:p.count,efficient:!error&&remaining()===0&&p.count<=f.limit}}
E.simulate=simulate;E.extra=extra;if(typeof module!=='undefined')module.exports=E;
})(typeof window!=='undefined'?window:globalThis);
