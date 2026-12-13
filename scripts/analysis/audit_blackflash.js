// node scripts/analysis/audit_blackflash.js
// Reproduce the v0.2.4 intermediate build's pair filters without materializing millions of objects.
'use strict';
const E=require('../../data/parsed/engine_before_b3.cjs'), B=E.BlackFlash, assert=require('node:assert/strict');
const spells=require('../../data/spell_weights.json').spells;
E.Weights.build(spells,{scheme:'pct'});
const opts={distance:35840,tolerance:200,maxPerSpell:3,maxSpeedMods:5,maxCorrections:8,
  staffs:[1,1.25,1.5],bhMinDist:2048,limitLtSag:true,limit:1000,owned:{},
  payload:['TELEPORT_PROJECTILE_CLOSER','CASTER_CAST'],
  guaranteed:Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1]))};
const bh=B.enumCarrier(B.CARRIERS.bh,opts),lt=B.enumCarrier(B.CARRIERS.lt,opts);
const classic=x=>x.corr===3 && x.nGrad===2 && x.cnt[5]===1 && !x.slime;
const a=bh.find(x=>classic(x)&&x.staff===1.5), b=lt.find(x=>classic(x)&&x.staff===1);
const isPair=s=>classic(s.bh)&&classic(s.lt)&&s.bh.staff===1.5&&s.lt.staff===1;
const eligible=(a,b,k)=>a.cnt.every((n,i)=>n+b.cnt[i]<=k);
const subset=(a,b)=>a.every((v,i)=>v<=b[i]);
const relation=(a,b)=>subset(a,b)?(subset(b,a)?'equal':'bhInLt'):(subset(b,a)?'ltInBh':'neither');
assert.equal(relation([1,2],[1,1]),'ltInBh');
assert.equal(relation([2,0],[1,1]),'neither');
assert.equal(relation(a.cnt,b.cnt),'equal');
function lower(x) {
  let l=0,r=lt.length;
  while(l<r){const i=(l+r)>>1;if(lt[i].d<x)l=i+1;else r=i;}
  return l;
}
function scan(limit) {
  const groups=new Map();
  let raw=0,valid=0,wrongStaff=0,afterCap=0,kept=0,missed=0,classicIndex=null;
  let strict={equal:0,bhInLt:0,ltInBh:0,neither:0},extraByTolerance=0;
  for(const x of bh){
    if(x.d<opts.bhMinDist)continue;
    const need=opts.distance-x.d;
    if(need < -opts.tolerance) break;
    let stopped=false;
    for(let j=lower(need-opts.tolerance);j<lt.length && lt[j].d<=need+opts.tolerance;j++){
      const y=lt[j];
      if(Math.abs(x.d+y.d-opts.distance)>opts.tolerance)continue;
      if(need<0){if(eligible(x,y,limit))extraByTolerance++;continue;}
      raw++;
      const ok=eligible(x,y,limit);
      if(x===a && y===b)classicIndex={ok,stopped,validBefore:valid,keptBefore:kept,indexInWindow:j-lower(need-opts.tolerance)};
      if(ok){
        valid++;
        if(limit===3){
          const counts=x.cnt.map((n,i)=>n+y.cnt[i]).concat(Number(x.slime)+Number(y.slime));
          const key=counts.join(',');
          if(!groups.has(key))groups.set(key,{counts,kept:0,all:0,fixed:0});
          const row=groups.get(key);
          row.all++;
          if(!stopped)row.kept++;
          if(y.staff===1)row.fixed++;
        }
        if(y.staff!==1)wrongStaff++;
        if(y.staff===1&&!x.slime&&!y.slime)strict[relation(x.cnt,y.cnt)]++;
        if(stopped)missed++;
        else {if(kept>=4*opts.limit)afterCap++;kept++;}
      }
      // The current inner break is checked even after pushSolution rejects the pair.
      if(kept>=opts.limit*4)stopped=true;
    }
  }
  assert.equal(valid,kept+missed);
  // Hold the old material assumptions fixed to isolate the effects of the two filters.
  const scores={};
  if(groups.size){
    const ids=B.SPEED.concat(B.TIME).map(s=>s.id).concat('SLIMEBALL');
    const list=[...groups.values()];
    for(const r of list){
      const need={BLACK_HOLE:1,LIGHTNING:1,ADD_DEATH_TRIGGER:2,TELEPORT_PROJECTILE_CLOSER:1,CASTER_CAST:1};
      r.counts.forEach((n,i)=>{if(n)need[ids[i]]=n;});
      r.val=E.Score.missingCost(need,{},opts.guaranteed,opts).sum;
    }
    for(const name of ['kept','all','fixed']){
      const pool=list.filter(r=>r[name]>0);
      const min=pool.reduce((a,b)=>a.val<=b.val?a:b);
      scores[name]={distinct:pool.length,min:min.val,counts:min.counts};
    }
  }
  return {limit,raw,valid,wrongStaff,kept,afterCap,missed,classicIndex,strict,extraByTolerance,scores};
}
// Article examples, count order Heavy / Gradual / Explosive / Speed / Light / Lifetime.
const recipes=[
  ['NG0-1',35840,1.5,[0,2,0,0,0,1],[0,2,0,0,0,1]],
  ['NG0-2',35840,1.5,[0,0,0,2,0,4],[0,0,0,2,0,1]],
  ['NG0-3',35840,1.5,[0,1,0,2,0,1],[0,1,0,1,0,1]],
  ['NG0-4',35840,1.5,[0,0,0,2,0,2],[0,1,0,1,0,1]],
  ['NG+-1',32768,1.25,[0,0,0,2,0,2],[0,0,0,2,0,1]],
  ['NG+-2',32768,1.5,[0,1,0,0,0,1],[0,0,0,2,0,1]],
  ['NG+-3',32768,1.5,[0,2,0,0,0,1],[0,2,1,0,0,1]],
  ['NG+-4',32768,1.5,[0,2,0,0,0,1],[1,3,0,0,0,1]]
];
function match(xs,counts,staff){
  return xs.find(x=>x.staff===staff&&!x.slime&&x.cnt.every((n,i)=>n===(counts[i]||0)));
}
function frames(x,t){
  const c=x.carrier;
  let v=x.v0eff,d=0;
  for(let i=0;i<t;i++){
    v=Math.min(c.vmax,v*(1-(c.xi-(i?3*x.nGrad:0))/60));
    d+=v;
  }
  return d;
}
const examples=recipes.map(([id,D,staff,A,L])=>{
  const x=match(bh,A,staff),y=match(lt,L,1);
  const errors=[x.dLo,x.d,x.dHi].map((d,i)=>{
    assert(Math.abs(d+y.d-frames(x,x.T+(i-1)*x.tvar)-frames(y,y.T))<1e-6);
    return +(d+y.d-D).toFixed(2);
  });
  return {id,errors,relation:relation(x.cnt,y.cnt),bhPass:x.d>=2048,limitPass:eligible(x,y,3)};
});
const actual=[3,4].map(maxPerSpell=>{
  const list=B.solve({...opts,maxPerSpell});
  return {maxPerSpell,found:list.some(isPair),ltMultNotOne:list.filter(x=>x.lt.staff!==1).length,
    first:list[0].score.sum,firstLtMult:list[0].lt.staff};
});
const isolated=B.solve({...opts,maxPerSpell:4,maxCorrections:3,distance:a.d+b.d,tolerance:0.0001}).find(isPair);
assert(isolated && isolated.need.ACCELERATING_SHOT===4 && isolated.need.LIFETIME===2);
assert(!actual[0].found);
const scans=[scan(3),scan(4)];
assert(Math.abs(scans[0].scores.kept.min-actual[0].first)<1e-6);
console.log(JSON.stringify({bh:a.d,lt:b.d,examples,actual,isolated:isolated.need,scans},null,2));
