// Offline comparison only. No template data is imported by the calculator.
'use strict';
const E=require('../../src/engine'),B=E.BlackFlash,assert=require('node:assert/strict');
const spells=require('../../data/spell_weights.json').spells;
E.Weights.build(spells,{scheme:'pct'});
const guar=Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1]));
// Estimate missing shop/wand rates from the unpacked Lua. Tiers 0..4 only for holy/forest.
const gun=require('node:fs').readFileSync(require('node:path').join(__dirname,'../../data/data/scripts/gun/gun_actions.lua'),'utf8');
const all=[44.6,84,138.8,131.9,145];
const type={DRAW_MANY:[3,5.3,6.3,5.4,4.2],MODIFIER:[3.1,20.4,40.7,46.9,53.6]};
const extra={};
for(const id of ['BURST_2','BURST_3','BLOODLUST','BLOOD_MAGIC']){
  const block=gun.split(/\bid\s*=\s*"/).find(s=>s.startsWith(id+'"'));
  const weights=block.match(/spawn_probability\s*=\s*"([^"]+)/)[1].split(',').map(Number);
  const levels=block.match(/spawn_level\s*=\s*"([^"]+)/)[1].split(',').map(Number);
  const w=Object.fromEntries(levels.map((v,i)=>[v,weights[i]]));
  const den=type[block.match(/\btype\s*=\s*ACTION_TYPE_(\w+)/)[1]];
  const wand=i=>den?(w[i]||0)/den[i]:0;
  extra[id]={
    holy:8/465+[0,1,2,2,3,4].reduce((a,i)=>a+51/101*10*(w[i]||0)/all[i],0)
      +[0,0,1,1,2,3].reduce((a,i)=>a+50/101*22.5*wand(i),0),
    fungi:108*(wand(2)+wand(3)+wand(4)),hell:62*(w[10]||0)/61.2
  };
}
const old=E.Plan.yields;
E.Plan.yields=id=>extra[id]||old(id);
const common={BLACK_HOLE_DEATH_TRIGGER:1,ADD_DEATH_TRIGGER:1,LIGHTNING:1,BURST_2:1,
  EXPLODING_DEER:1,SWAPPER_PROJECTILE:1,BLOODLUST:1};
const helpers={IF_HALF:1,BURST_3:1,IF_END:1,RESET:1,LINE_ARC:1,ADD_TRIGGER:1};
const classic=[
  {...common,...helpers,LIFETIME:1,ACCELERATING_SHOT:1},
  {...common,...helpers,LIFETIME:1,SPEED:1,ADD_TIMER:1,BLOOD_MAGIC:1,KANTELE_A:1},
  {...common,...helpers,LIFETIME:1,ACCELERATING_SHOT:1,SPEED:1}
];
// Treat the second image's note as an explicit nonrandom prerequisite, replace fish with deer
// as allowed in the article. No bill is modeled for obtaining the note.
const directBase={...common,LINE_ARC:2};
const same=[
  {...directBase,LIFETIME:2,ACCELERATING_SHOT:4},
  {...directBase,LIFETIME:5,SPEED:4},
  {...directBase,LIFETIME:2,ACCELERATING_SHOT:2,SPEED:3}
];
const o={distance:35840,tolerance:200,maxPerSpell:3,maxCorrections:8,maxSpeedMods:5,
  staffs:[1.5],bhMinDist:2048,limitLtSag:true};
const bh=B.enumCarrier(B.CARRIERS.bh,o),lt=B.enumCarrier(B.CARRIERS.lt,o);
const mods=B.SPEED.concat(B.TIME).map(m=>m.id);
const needs=new Map();
let pairs=0;
for(const a of bh){
  if(a.d<o.bhMinDist||a.slime)continue;
  for(const b of lt){
    const e=a.d+b.d-o.distance;
    if(e>o.tolerance)break;
    if(e < -o.tolerance||b.slime)continue;
    const counts=a.cnt.map((v,i)=>v+b.cnt[i]);
    if(counts.some(n=>n>3))continue;
    const need={...directBase};
    counts.forEach((n,i)=>{if(n)need[mods[i]]=n;});
    if(E.Zone.slots(need)>26)continue;
    pairs++;
    const key=counts.join(',');
    if(!needs.has(key)||Math.abs(e)<needs.get(key).error)needs.set(key,{need,error:Math.abs(e)});
  }
}
const output={extra,classic,same,pairs,distinct:needs.size,tests:[]};
const inventories={start:{},native:{BLACK_HOLE_DEATH_TRIGGER:1},normal:{BLACK_HOLE:1},
  helpers:{BURST_3:1,BLOOD_MAGIC:1},speed:{SPEED:3,ACCELERATING_SHOT:2,LIFETIME:2},
  almost:{...same[2],SPEED:2},
  // A physically stocked direct recipe with no BURST_3. A template should not outrank it.
  directReady:{...directBase,HEAVY_SHOT:1,ACCELERATING_SHOT:2,EXPLOSIVE_PROJECTILE:2,
    LIGHT_SHOT:1,LIFETIME:1,ZERO_DAMAGE:1}};
for(const mode of ['default','expert']){
  E.CFG.setMode(mode);
  for(const [label,inventory] of Object.entries(inventories)){
    const owned={KANTELE_A:1,...inventory};
    function value(need){
      const s=E.Score.missingCost(need,owned,guar,{});
      return {s:+s.sum.toFixed(4),missing:s.pieces,slots:E.Zone.slots(need)};
    }
    const templates=classic.map(value);
    let best=null,bestWithNormal=null,favorable=null,horizontal=null;
    const swapArc=n=>{
      const changed={...n,HORIZONTAL_ARC:n.LINE_ARC};
      delete changed.LINE_ARC;
      return changed;
    };
    const better=[0,0,0];
    for(const {need,error} of needs.values()){
      const v=value(need);
      if(!best||v.s<best.s)best={...v,need,error};
      templates.forEach((t,i)=>{if(v.s<t.s)better[i]++;});
      const normal={...need,BLACK_HOLE:1,ADD_DEATH_TRIGGER:2};
      delete normal.BLACK_HOLE_DEATH_TRIGGER;
      if(E.Zone.slots(normal)>26)continue;
      const w=value(normal);
      if(!bestWithNormal||w.s<bestWithNormal.s)bestWithNormal={...w,need:normal,error};
      // Optimistic sensitivity check. Waive BOTH trajectory modifiers on the direct side only.
      if(label==='start'){
        const relaxed={...normal};
        delete relaxed.LINE_ARC;
        const q=value(relaxed);
        if(!favorable||q.s<favorable.s)favorable={...q,need:relaxed,error};
        for(const candidate of [need,normal]){
          const h=value(swapArc(candidate));
          if(!horizontal||h.s<horizontal.s)horizontal={...h,need:swapArc(candidate),error};
        }
      }
    }
    if(label==='directReady')assert.equal(best.s,0);
    output.tests.push({mode,label,templates,same:same.map(value),better,best,bestWithNormal,favorable,
      horizontal,classicHorizontal:classic.map(x=>value(swapArc(x)))});
  }
}
assert.deepEqual(classic.map(E.Zone.slots),[15,18,16]);
assert(needs.size>0);
console.log(JSON.stringify(output,null,2));
