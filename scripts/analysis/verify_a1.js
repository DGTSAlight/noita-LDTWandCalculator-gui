// Run with node scripts/analysis/verify_a1.js. No files are written.
'use strict';
const assert = require('node:assert/strict');
const E = require('../../src/engine.js');
const {spells} = require('../../data/spell_weights.json');
const archive = require('../../data/parsed/recipes.json');
const s = E.Score, z = E.CFG.ZONES;
E.Weights.build(spells);
const pool = spells.filter(x=>!x.guaranteed).map(x=>({id:x.id,lack:1}));
const guaranteed = Object.fromEntries(spells.filter(x=>x.guaranteed).map(x=>[x.id,1]));
const near = (a,b) => assert(Math.abs(a-b)<1e-6, a+' vs '+b);

// Independent enumeration of how many new worlds to open and lower areas to use.
function price(h,f,l) {
  let best = Infinity;
  for(let w=Math.ceil(h); w<=Math.max(Math.ceil(h),Math.ceil(f)); ++w) {
    const upper = Math.min(f,w+1), rest = f-upper;
    const lower = Math.ceil(rest*42/11-1e-12);
    if(lower>w+1) continue;
    const a = upper*z[1].cost + rest*(z[1].cost-E.CFG.FUNGI_ENTRY) + 44*lower;
    best = Math.min(best, 76.7*h+a+z[2].cost*l+113.2*w);
  }
  return best;
}
let visits=0, checked=0;
// Iterate the full mixed-radix product. No pruning, no engine cost helpers.
function brute(items) {
  const choices=items.map(x=>z.flatMap((zone,j)=>{
    const y=E.Plan.yields(x.id)[zone.key];
    return y>0 ? [[j,(x.lack/y)**3]] : [];
  }));
  const count=choices.reduce((a,x)=>a*x.length,1);
  let low=Infinity;
  for(let i=0;i<count;i++){
    const acc=[0,0,0];
    let idx=i;
    for(const options of choices) {
      const [j,c]=options[idx%options.length];
      acc[j]+=c;
      idx=Math.floor(idx/options.length);
    }
    low=Math.min(low,price(Math.cbrt(acc[0]),Math.cbrt(acc[1]),Math.cbrt(acc[2])));
  }
  visits+=count;
  return low;
}
function check(items) {
  const plan=s.assignZones(items);
  near(plan.total,brute(items));
  near(plan.stages.reduce((a,b)=>a+b,0),plan.total);
  if(items.length) {
    const chip=E.Plan.best(items,plan);
    near(chip.total,plan.total);
    assert.equal(chip.key,'exact');
    assert(chip.all.every(x=>x.total+1e-6>=plan.total));
  }
  checked++;
  return plan.total;
}
const rank=s.rank;
let ranked=0;
// Compare the shortlist with an unfiltered exact sort of the very same candidates.
s.rank=function(list,opt,cap){
  const full=rank(list.map(x=>({...x})),opt,list.length).slice(0,cap);
  const kept=rank(list,opt,cap);
  assert.equal(kept.length,full.length);
  kept.forEach((x,i)=>{
    assert.equal(x.need,full[i].need);
    near(x.score.sum,full[i].score.sum);
  });
  ranked+=list.length;
  return kept;
};
for(const mode of ['default','expert']) {
  E.CFG.setMode(mode);
  checked=visits=ranked=0;
  assert.equal(E.Plan.yields('DELAYED_SPELL').fungi,0);
  near(E.Plan.yields('DELAYED_SPELL').holy,0.25453103374853614);
  assert.equal(s.zoneTimes([0,1,0]).hops,0);
  assert.equal(s.zoneTimes([0,53/42,0]).hops,0);
  assert.equal(s.zoneTimes([0,53/42,0]).visits,1);
  assert.equal(s.zoneTimes([0,53/42+1e-6,0]).hops,1);
  assert.equal(s.zoneTimes([0.01,1.9,0]).hops,1);
  assert.equal(s.zoneTimes([1,2.1,0]).hops,1);
  for(const h of [0,0.05,1,1.1,4]) {
    let prev=0;
    for(let n=0;n<1300;n++){
      const f=n/42;
      const score=s.zoneTimes([h,f,0.4]).total;
      near(score,price(h,f,0.4));
      assert(score>=prev-1e-7); prev=score;
    }
  }
  check([]);
  for (const x of pool) check([x]);
  pool.forEach((a,i)=>pool.slice(0,i).forEach(b=>check([a,b])));
  for (const r of archive) check(r.need);
  const common={distance:35840,tolerance:200,maxPerSpell:3,owned:{},guaranteed,
    sortMode:'weight',ignoreOptional:false,payload:['TELEPORT_PROJECTILE_CLOSER','CASTER_CAST']};
  const single={...common,calibrator:true,multiChain:false,wrap:false};
  const sols=[
    E.Tentacle.solve({...single,maxUpDown:100,maxSpeedMods:5,staffMults:[1,1.25,1.5],limit:3000}),
    E.BlackFlash.solve({...common,payload:[...E.CFG.PAYLOADS.swap,'BLOODLUST'],maxCorrections:8,maxSpeedMods:5,staffs:[1,1.25,1.5],bhMinDist:2048,limit:1000}),
    E.Solve.phase({...single,maxPhases:1600})
  ];
  const seen=new Set(), reduced=new Map();
  const key=items=>items.map(x=>x.id+'*'+x.lack).sort().join('|');
  let inventory=0;
  for(const sol of sols.flat()){
    const items=sol.score.detail;
    if(seen.has(key(items)))continue;
    seen.add(key(items));
    const total=check(items);
    near(total,sol.score.sum);
    items.forEach((_,i)=>{
      const less=items.map((x,j)=>({id:x.id,lack:x.lack-Number(i===j)})).filter(x=>x.lack);
      const k=key(less);
      if(!reduced.has(k)) reduced.set(k,check(less));
      assert(reduced.get(k)<=total+1e-6);
      inventory++;
    });
  }
  for(const sortMode of ['error','weight']) {
    E.Tentacle.solve({...single,owned:{SPEED:1},ignoreOptional:true,sortMode,maxUpDown:100,maxSpeedMods:5,limit:5});
  }
  console.log({mode,returned:sols.map(x=>x.length),checked,visits,inventory,ranked});
}
