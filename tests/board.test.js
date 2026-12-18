const assert=require('node:assert/strict'),E=require('../board-engine');
const programs={garden:`while not at_end():
    if empty():
        plant()
    if dry():
        water()
    advance()`,inspect:`while not at_end():
    inspect()
    if broken():
        repair()
    advance()`,sort:`for i in range(length()):
    for j in range(length() - 1):
        if value(j) > value(j + 1):
            swap(j, j + 1)`};
for(const[id,f]of Object.entries(E.extra)){let code;if(f.kind==='build')code=`for i in range(${f.plan.reduce((n,p)=>n+p[1],0)}):\n    gather()\n`+f.plan.map(p=>`build('${p[0]}')`).join('\n');else code=programs[f.kind];if(f.direction==='desc')code=code.replace(' > ',' < ');const r=E.simulate(id,code);assert.equal(r.success,true,id+': '+JSON.stringify(r.error));assert.equal(r.remaining,0)}
assert.match(E.simulate('inspect','repair()').error.message,/점검/);
assert.match(E.simulate('flower','water()').error.message,/먼저 꽃/);
assert.match(E.simulate('build',"build('roof')").error.message,/선행/);
assert.equal(E.simulate('sort',"swap(0, 3)").success,false);
assert.match(E.simulate('flower','while True:\n    if False:\n        advance()').error.message,/반복/);
console.log('10 additional missions passed: gardening, inspection, dependency construction, ascending/descending/duplicate sorting, and invalid actions.');
