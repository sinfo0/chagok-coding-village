const assert=require('node:assert/strict'),E=require('../engine');
const general=`for site in sites():
    while need(site) > 0:
        if load() == 0:
            if location() != 'hq':
                travel('hq')
            pickup()
        if location() != site:
            travel(site)
        deliver()`;
for(const id of Object.keys(E.fixtures)){const r=E.simulate(id,general);assert.equal(r.success,true,id);assert.equal(Object.values(r.state.need).reduce((a,b)=>a+b),0);assert(r.state.cost<=E.fixtures[id].budget)}
assert(E.simulate('adaptive',general,{school:3,park:0,shelter:4}).success);
assert.equal(E.simulate('supply',"pickup(4)").error.line,1);
assert.match(E.simulate('supply',"travel('school')\ndeliver()").error.message,/물자가 없/);
assert.match(E.simulate('supply','while True:\n    if False:\n        pickup()').error.message,/반복|한도/);
assert.equal(E.simulate('supply',"pickup()\ntravel('school')\nfor i in range(2):\n    deliver()").remaining,5);
assert.equal(E.simulate('water',"if not need('school') > 0:\n    pickup(1)\nelif True:\n    pickup(2)\nelse:\n    pickup(3)").state.load,1);
assert.throws(()=>E.parse("for i in range(2):\n  pickup()"),/4칸/);
assert.throws(()=>E.parse("fetch('https://example.com')"),/사용/);
assert.throws(()=>E.parse("while True:\n    process.exit()"),/사용/);
console.log('Engine tests passed: iteration, nested choice, variants, state, error lines and bounded execution.');
