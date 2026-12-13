// v0.4.8 A1. Run from the project root: node scripts/analysis/audit_a1.js
// Fixed v0.2.3 model, no new game parameters. No changes to engine or recipes.
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
// Historical calibration must keep using the engine that produced its data.
const filename = '跃迁法术收集计算器GUI_v0.2.3.html';
const html = ['', 'historical_version'].map(dir => path.resolve(__dirname,'../..',dir,filename))
  .find(p => fs.existsSync(p));
const original = fs.readFileSync(html,'utf8');
const engine = [...original.matchAll(/<script>([\s\S]*?)<\/script>/g)]
  .find(block => block[1].includes('核心算法引擎'))[1];
const module023 = {exports:{}};
require('node:vm').runInNewContext(engine,{module:module023});
const E = module023.exports;
const {spells} = require('../../data/spell_weights.json');
const recipes = require('../../data/parsed/recipes.json');
const archive = require('../../data/parsed/scheme_compare.json');
const zones = E.CFG.ZONES, keys = Array.from(zones, z => z.key);
assert.deepEqual(keys, ['holy','fungi','hell']);
E.Weights.build(spells, {scheme:'pct'});
const pool = spells.filter(s => !s.guaranteed).map(s => ({id:s.id,lack:1}));
const yields = Object.fromEntries(spells.map(s => [s.id,E.Plan.yields(s.id)]));
const out = {node:process.version, yields, reset:E.CFG.WORLD_RESET, modes:{}};
const worse = (x,y) => x > y + 1e-6 * Math.max(1,y);
const orders = [[0,1,2],[1,0,2],[2,0,1]];
function makeRows(items) {
  return items.map(({id,lack}) => keys.map(k => (lack/yields[id][k])**3));
}
function value(sums) {
  const a=Math.cbrt(sums[0]), b=Math.cbrt(sums[1]), c=Math.cbrt(sums[2]);
  return zones[0].cost*a + zones[1].cost*b + zones[2].cost*c + E.CFG.WORLD_RESET*Math.max(a,b);
}
function evaluate(rows, picks) {
  const sums=[0,0,0];
  for(let i=0;i<rows.length;i++) sums[picks[i]]+=rows[i][picks[i]];
  return value(sums);
}
// Same one-spell neighborhood, with the original and three priority assignments as starts.
// Rebuild sums to avoid subtracting similar large cubes.
function multi(rows, initial) {
  let low=Infinity;
  for (const pick of [initial.slice(), ...orders.map(o=>rows.map(r=>o.find(j=>isFinite(r[j]))))]) {
    let prev=evaluate(rows,pick);
    for (;;) {
      let b=prev, move=-1, to;
      for (let i=0;i<rows.length;i++) {
        const old=pick[i];
        for(let j=0;j<3;j++) if(j!==old && isFinite(rows[i][j])) {
          pick[i]=j;
          const t=evaluate(rows,pick);
          if(t<b-1e-9) { b=t; move=i; to=j; }
        }
        pick[i]=old;
      }
      if(move<0) break;
      pick[move]=to; prev=b;
    }
    low=Math.min(prev,low);
  }
  return low;
}
// A partial assignment is a lower bound: every remaining contribution is nonnegative.
// Sort by minimum individual cost, visit the best standalone zone first.
function exact(rows, initial, full=false) {
  let best=full ? Infinity : evaluate(rows,initial);
  const seq=rows.map((r,i)=>{
    const costs=r.map((x,j)=>Math.cbrt(x)*E.Score.firstRoundCost(zones[j]));
    const order=[0,1,2].filter(j=>isFinite(r[j])).sort((a,b)=>costs[a]-costs[b]);
    return {i,order,priority:costs[order[0]]};
  }).sort((a,b)=>b.priority-a.priority);
  const sums=[0,0,0];
  function visit(d) {
    if (d===seq.length) {best=Math.min(best,value(sums)); return;}
    const {i,order}=seq[d];
    for(const j of order) {
      const old=sums[j];
      sums[j]+=rows[i][j];
      if(full || value(sums)<best) visit(d+1);
      sums[j]=old;
    }
  }
  visit(0);
  return best;
}
function inspect(items,full=false) {
  const g=E.Score.assignZones(items), rows=makeRows(items);
  const initial=rows.map(r=>r.indexOf(Math.min(...r)));
  const opt=exact(rows,initial), multiS=multi(rows,initial);
  const chip=E.Plan.best(items).total;
  if (full) assert(Math.abs(exact(rows,initial,true)-opt)<1e-6);
  assert(!worse(opt,multiS) && !worse(opt,chip) && !worse(opt,g.total));
  return {s:g.total,chip,multi:multiS,opt,assign:g.assign,rounds:g.rounds,
          drift:Math.abs(g.total-evaluate(rows,g.assign))};
}
function summarize(values) {
  return {n:values.length,
    suboptimal:values.filter(v=>worse(v.s,v.opt)).length,
    chipLower:values.filter(v=>worse(v.s,v.chip)).length,
    chipMiss:values.filter(v=>worse(v.chip,v.opt)).length,
    multiMiss:values.filter(v=>worse(v.multi,v.opt)).length,
    maxRatio:Math.max(...values.map(v=>v.s/v.opt)),
    maxMultiRatio:Math.max(...values.map(v=>v.multi/v.opt)),
    drift:Math.max(...values.map(v=>v.drift))};
}
function fixtures() {
  // Parameters match tests/_dump_recipes.js. The returned lists are capped.
  const base={distance:35840,tolerance:200,maxPerSpell:3,owned:{},
    guaranteed:Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1])),
    sortMode:'weight',ignoreOptional:false,payload:['TELEPORT_PROJECTILE_CLOSER','CASTER_CAST']};
  const common={...base,calibrator:true,multiChain:false,wrap:false};
  return {
    tentacle:E.Tentacle.solve({...common,maxUpDown:100,maxSpeedMods:5,staffMults:[1,1.25,1.5],limit:3000}),
    blackflash:E.BlackFlash.solve({...base,maxCorrections:8,maxSpeedMods:5,staffs:[1,1.25,1.5],bhMinDist:2048,limit:1000}),
    phase:E.Solve.phase({...common,maxPhases:1600})
  };
}
function profile(work) {
  function prepare(items,f) {
    const rows=makeRows(items);
    return f(rows,rows.map(r=>r.indexOf(Math.min(...r))));
  }
  const jobs={
    current:x=>E.Score.assignZones(x).total,
    multi:x=>prepare(x,multi),
    exact:x=>prepare(x,exact)
  };
  const times={};
  for(const [name,f] of Object.entries(jobs)) {
    const t=[];
    for(let k=0;k<8;k++){
      const start=performance.now();
      let sum=0;
      for(const x of work) sum+=f(x);
      assert(isFinite(sum));
      if(k>0)t.push(performance.now()-start);
    }
    times[name]=+t.sort((a,b)=>a-b)[3].toFixed(3);
  }
  return times;
}
for(const mode of ['default','expert']) {
  E.CFG.setMode(mode);
  const m=out.modes[mode]={cost:zones.map(z=>z.cost),pages:{}};
  const pairs=[];
  for(let i=0;i<pool.length;i++)for(let j=0;j<i;j++)pairs.push(inspect([pool[i],pool[j]],true));
  m.pairs=summarize(pairs);
  const old=mode==='default'?archive.schemes.S4:archive.expert;
  m.archive=recipes.map((r,i)=>{
    const name=r.page+'/'+r.level;
    assert.equal(name,archive.names[i]);
    return {name,...inspect(r.need,true),legacyS:old.S[i],legacyMedian:archive.truth[mode][i]};
  });
  const work=[];
  const unique=new Map(), reduced=new Map();
  let violations=0, checked=0, largest=0;
  for(const [page,sols] of Object.entries(fixtures())) {
    const rows=sols.map(sol=>{
      const items=sol.score.detail.map(({id,lack})=>({id,lack}));
      const key=items.map(x=>x.id+'*'+x.lack).sort().join('|');
      work.push(items);
      if(!unique.has(key)) {
        const v=inspect(items,true);
        unique.set(key,v);
        for(let i=0;i<items.length;i++){
          const smaller=items.map((t,k)=>({...t,lack:t.lack-Number(i===k)})).filter(x=>x.lack);
          const g=E.Score.assignZones(smaller);
          const a=makeRows(smaller), opt=exact(a,g.assign);
          assert(!worse(opt,v.opt));
          if(worse(g.total,v.s)){
            violations++;
            if(g.total/v.s>largest){
              largest=g.total/v.s;
              m.example={page,key,acquired:items[i].id,before:v.s,after:g.total,exactBefore:v.opt,exactAfter:opt};
            }
          }
          checked++;
          reduced.set(smaller.map(x=>x.id+'*'+x.lack).sort().join('|'),smaller);
        }
      }
      const v=unique.get(key);
      assert(!worse(sol.score.sum,v.s)&&!worse(v.s,sol.score.sum));
      return v;
    });
    const minimum=Math.min(...rows.map(v=>v.opt));
    m.pages[page]={...summarize(rows),firstS:rows[0].s,firstExact:rows[0].opt,minimum,
      firstBestAt:rows.findIndex(v=>!worse(v.opt,minimum))+1};
  }
  m.unique=summarize([...unique.values()]);
  m.oneLess=summarize([...reduced.values()].filter(x=>x.length).map(x=>inspect(x)));
  m.inventory={checked,violations};
  m.medianMs=profile(work);
  console.log(mode,JSON.stringify({pairs:m.pairs,pages:m.pages,unique:m.unique,reduced:m.oneLess,inventory:m.inventory,example:m.example,timing:m.medianMs}));
}
fs.writeFileSync(path.resolve(__dirname,'../../data/parsed/audit_a1.json'),JSON.stringify(out,null,2)+'\n');
