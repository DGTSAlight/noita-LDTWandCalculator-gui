// Compare the streaming selector to an independent full sort. No early stop or batch pruning.
'use strict';
const E=require('../../src/engine'),B=E.BlackFlash,assert=require('node:assert/strict');
const spells=require('../../data/spell_weights.json').spells;
E.Weights.build(spells,{scheme:'pct'});
const byId=Object.fromEntries(spells.map(s=>[s.id,s]));
const guaranteed=Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1]));
const opt={distance:35840,tolerance:200,maxPerSpell:3,maxCorrections:8,maxSpeedMods:5,
  staffs:[1,1.25,1.5],bhMinDist:2048,limit:1000,owned:{},guaranteed,
  payload:[...E.CFG.PAYLOADS.swap,'BLOODLUST']};
const mods=B.SPEED.concat(B.TIME).map(s=>s.id);
const sig=x=>[x.staff,x.slime,...x.cnt].join('/');
function full(o){
  const bh=B.enumCarrier(B.CARRIERS.bh,o),lt=B.enumCarrier(B.CARRIERS.lt,{...o,staffs:[1]});
  const pool=[],cache=new Map();
  let end=lt.length;
  for(const a of bh){
    if(a.d<o.bhMinDist)continue;
    while(end && a.d+lt[end-1].d>o.distance+o.tolerance)end--;
    let start=end;
    while(start && a.d+lt[start-1].d>=o.distance-o.tolerance)start--;
    for(let j=start;j<end;j++){
      const b=lt[j],error=Math.abs(a.d+b.d-o.distance);
      if(error>o.tolerance)continue;
      const need={BLACK_HOLE:1,LIGHTNING:1,ADD_DEATH_TRIGGER:2};
      const arc=E.CFG.ARCS.slice().sort((a,b)=>E.Score.unitCost(a)-E.Score.unitCost(b))[0];
      need[arc]=1;
      for(const id of o.payload)need[id]=(need[id]||0)+1;
      const doubles=Number(o.payload.includes('SWAPPER_PROJECTILE'))+
        Number(a.slime&&a.staff!==1.5)+Number(b.slime);
      if(doubles)need.BURST_2=doubles;
      for(const c of [a,b]){
        if(c.slime)need.SLIMEBALL=(need.SLIMEBALL||0)+1;
        c.cnt.forEach((v,i)=>{if(v)need[mods[i]]=(need[mods[i]]||0)+v;});
      }
      const speed=B.SPEED.reduce((n,x)=>n+(need[x.id]||0),need.SLIMEBALL||0);
      if(speed>o.maxSpeedMods||B.TIME.reduce((n,x)=>n+(need[x.id]||0),speed)>o.maxCorrections)continue;
      if(Object.values(need).some(n=>n>o.maxPerSpell))continue;
      if(E.Zone.slots(need)>(a.staff===1.25?19:26))continue;
      const ids=Object.keys(need).sort(),key=ids.map(k=>k+need[k]).join('|');
      if(!cache.has(key)){
        const x=E.Score.missingCost(Object.fromEntries(ids.map(k=>[k,need[k]])),o.owned,guaranteed,o);
        cache.set(key,{sum:x.sum,kinds:x.kinds,pieces:x.pieces});
      }
      pool.push({a,b,error,score:cache.get(key)});
    }
  }
  return pool;
}
function check(o,limits) {
  const pool=full(o);
  for(const sortMode of ['weight','error']){
    const ordered=pool.slice().sort((a,b)=>(sortMode==='weight'?a.score.sum-b.score.sum:0)||
      a.error-b.error||a.score.kinds-b.score.kinds||a.score.pieces-b.score.pieces);
    for(const limit of limits){
      const out=B.solve({...o,limit,sortMode});
      assert.equal(out.length,Math.min(limit,pool.length));
      out.forEach((x,i)=>{
        const y=ordered[i];
        assert.equal(sig(x.bh),sig(y.a));assert.equal(sig(x.lt),sig(y.b));
        assert.equal(x.lt.staff,1);assert(o.staffs.includes(x.bh.staff));
        assert.deepEqual(x.need,E.Zone.flatten(x.zones));
        assert.equal(x.slots,E.Zone.slots(x.need));
        assert.equal(x.score.sum,y.score.sum);
        assert.equal(x.error,y.error);
      });
    }
  }
  console.log('full-sort agreement',pool.length,'pairs',limits);
  return pool;
}
const pool=check(opt,[1,1000]);
assert.equal(pool.length,655);
assert(Math.abs(Math.min(...pool.map(s=>s.score.sum))-1171.7085379398059)<1e-6);
assert.equal(check({...opt,maxCorrections:6,maxSpeedMods:4},[3,1000]).length,43);
E.CFG.setMode('expert');
check({...opt,staffs:[1.5],owned:{LIFETIME:1,LIGHT_SHOT:2},payload:['LIGHT_SHOT','EXPLODING_DEER','SWAPPER_PROJECTILE']},[13,350]);
const tight={...opt,staffs:[1.5],maxCorrections:6,maxSpeedMods:4,maxPerSpell:4};
const pair=x=>[x.bh,x.lt].every(c=>!c.slime&&c.nGrad===2&&c.cnt[5]===1&&c.corr===3);
const classic=B.solve({...tight,limit:10000}).find(pair);
assert(classic && Math.abs(classic.dist-35946.3669422)<1e-5);
assert(!B.solve({...tight,maxCorrections:5}).some(pair));
assert(!B.solve({...tight,maxSpeedMods:3}).some(pair));
const native=B.solve({...tight,owned:{BLACK_HOLE_DEATH_TRIGGER:1}});
assert(native.length&&native.every(s=>s.need.BLACK_HOLE_DEATH_TRIGGER===1&&s.need.ADD_DEATH_TRIGGER===1&&!s.need.BLACK_HOLE));
assert(B.solve({...tight,maxCorrections:2,maxSpeedMods:1,classic:'only'}).some(s=>s.classic==='UBK NG ①'));
assert(!B.solve({...tight,maxCorrections:1,classic:'only'}).some(s=>s.classic==='UBK NG ①'));
const shared={...tight,share:true,owned:{ALPHA:1,MU:1,LINE_ARC:1}};
const results=B.solve(shared);
assert(results.some(s=>s.share));
assert(results.filter(s=>s.share).every(s=>s.need.LINE_ARC===1&&s.need.MU===1&&s.need.ALPHA===1&&
  s.need.ADD_DEATH_TRIGGER===1&&s.need.BLACK_HOLE_DEATH_TRIGGER===1&&!s.need.BLACK_HOLE));
assert(!B.solve({...shared,classic:'only'}).some(s=>s.share));
assert(!B.solve({...shared,payload:E.CFG.PAYLOADS.orbit}).some(s=>s.share));
assert(!B.solve({...shared,payload:E.CFG.PAYLOADS.grab}).length);
assert(B.solve({...shared,limitLtSag:false}).every(s=>s.need.LINE_ARC));
for(const distance of [35840,32768]){
  const opts={...opt,distance,share:true,classic:'mix',maxCorrections:6,maxSpeedMods:4};
  const sharedOnly=owned=>B.solve({...opts,owned}).filter(s=>s.share);
  const empty=sharedOnly({}),stocked=sharedOnly({ALPHA:1,MU:1});
  assert.equal(empty.length,distance===35840?56:42);
  assert(guaranteed.ALPHA&&guaranteed.MU&&guaranteed.TAU);
  assert.deepEqual(empty.map(s=>s.score.sum),stocked.map(s=>s.score.sum));
  for(const s of empty){
    assert(s.need.ALPHA===1&&s.need.MU===1&&s.slots===s.layout.order.length);
    assert(!s.score.detail.some(x=>x.id==='ALPHA'||x.id==='MU'));
    assert(!E.Plan.hellBudget(s.score.detail,byId).lines.some(x=>x.id==='ALPHA'||x.id==='MU'));
  }
}
const bill=(n)=>E.Plan.hellBudget([{id:'DIVIDE_10',zone:'hell',lack:n},{id:'CASTER_CAST',zone:'holy',lack:4}],byId);
assert.deepEqual(bill(7),{gold:249200,mines:1,pieces:7,lines:[{id:'DIVIDE_10',count:7,gold:249200}]});
assert.deepEqual(bill(8),{gold:284800,mines:2,pieces:8,lines:[{id:'DIVIDE_10',count:8,gold:284800}]});
assert.deepEqual(bill(0),{gold:0,mines:0,pieces:0,lines:[]});
assert(Number.isNaN(E.Plan.hellBudget([{id:'MISSING',zone:'hell',lack:1}],byId).gold));
console.log('classic pair, physical limits and gold OK');
