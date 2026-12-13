// Offline only. Run with node scripts/analysis/audit_a2_b2.js. Never edit production parameters.
'use strict';
const assert = require('node:assert/strict');
const E = require('../../data/parsed/engine_before_b3.cjs'); // Frozen first-round sample.
const spells = require('../../data/spell_weights.json').spells;
const fs = require('node:fs'), path = require('node:path');
const lua = fs.readFileSync(path.join(__dirname,'../../data/data/scripts/gun/gun_actions.lua'),'utf8');
const guaranteed = {}, price = {};
E.Weights.build(spells,{scheme:'pct'});
for (const s of spells) {
  if (s.guaranteed) guaranteed[s.id]=1;
  if (!E.Plan.yields(s.id).hell) continue;
  const block=lua.split(/\bid\s*=\s*"/).find(x=>x.startsWith(s.id+'"'));
  const raw=Number(block.match(/\bprice\s*=\s*(\d+)/)[1]);
  assert.equal(raw,Number(s.price),s.id);
  price[s.id]=50*Math.floor((70000+3*raw)/100);
}
const opt={distance:35840,tolerance:200,maxPerSpell:3,owned:{},guaranteed,sortMode:'weight',
  ignoreOptional:false,payload:['TELEPORT_PROJECTILE_CLOSER','CASTER_CAST'],
  maxUpDown:100,maxSpeedMods:5,calibrator:true,multiChain:false,wrap:false,staffMults:[1],
  maxCorrections:8,staffs:[1,1.25,1.5],bhMinDist:2048,limitLtSag:true,maxPhases:1600};
const pages={tentacle:E.Tentacle.solve,blackflash:E.BlackFlash.solve,phase:E.Solve.phase};
const round=n=>+n.toFixed(3), sum=xs=>xs.reduce((a,b)=>a+b,0);
const gap=s=>Object.fromEntries(s.detail.map(d=>[d.id,d.lack]).sort(([a],[b])=>a.localeCompare(b)));
const key=s=>JSON.stringify(gap(s));
const bill=s=>sum(s.detail.filter(d=>d.zone==='hell').map(d=>d.lack*price[d.id]));
const cost=(need,have={})=>E.Score.missingCost(need,have,guaranteed,opt);
const brief=x=>[x.score.pieces,round(x.score.sum),x.slots,round(x.error),bill(x.score)];
// Exhaust all assignments per spell under a fixed cash ceiling. No conversion of gold to S.
function budget(s,wallet) {
  if (bill(s)<=wallet) return s.sum;
  let best=Infinity;
  const cubes=[0,0,0];
  function visit(i,spent) {
    if(i===s.detail.length){best=Math.min(best,E.Score.zoneTimes(cubes.map(Math.cbrt)).total);return;}
    const {id,lack}=s.detail[i],y=E.Plan.yields(id);
    E.CFG.ZONES.forEach(({key},j)=>{
      if(!y[key]) return;
      const next=spent+(j===2?price[id]*lack:0);
      if(next>wallet)return;
      const old=cubes[j];
      cubes[j]+=(lack/y[key])**3;
      if(E.Score.zoneTimes(cubes.map(Math.cbrt)).total<best)visit(i+1,next);
      cubes[j]=old;
    });
  }
  visit(0,0);
  assert(best>=s.sum-1e-7);
  return best;
}
function run(page,solve,mode) {
  E.CFG.setMode(mode);
  const all=solve({...opt,limit:page==='blackflash'?1000:3000});
  const rows=all.filter(x=>!x.overCapacity).sort(E.Score.byWeight);
  const unique=[...new Map(rows.map(x=>[key(x.score),x]).reverse()).values()].sort(E.Score.byWeight);
  assert(unique.length);
  const top=unique[0], out={returned:all.length,fit:rows.length,unique:unique.length,first:brief(top)};
  out.sensitivity={};
  for(const [f,l] of [[1.5,1],[2,1],[1,1.5],[1,2],[2,2]]){
    E.CFG.setMode(mode);
    const C=E.CFG, zones=C.ZONES;
    zones[1].cost+=(f-1)*C.FUNGI_BASE*C.DANGER_FUNGI[mode];
    zones[2].cost+=(l-1)*C.HELL_CHUNKS[mode]*C.HELL_CHUNK_COST;
    let changed=0, moved=0;
    const alt=unique.map(x=>{
      const score=cost(x.need);
      assert(score.sum>=x.score.sum-1e-6);
      changed+=score.sum>x.score.sum+1e-6;
      const dest=s=>s.detail.map(d=>d.id+d.zone).sort().join();
      moved+=dest(x.score)!==dest(score);
      return {...x,score};
    }).sort(E.Score.byWeight);
    out.sensitivity[[f,l]]={changed,moved,sameFirst:key(alt[0].score)===key(top.score),first:brief(alt[0])};
  }
  E.CFG.setMode(mode);
  out.cash={};
  for(const gold of [0,35000,35600,250000]){
    const scores=unique.map(x=>budget(x.score,gold));
    out.cash[gold]={over:unique.filter(x=>bill(x.score)>gold).length,raised:scores.filter((v,i)=>v>unique[i].score.sum+1e-6).length,
      best:round(Math.min(...scores)),formerFirst:round(scores[0]),winnerIndex:scores.indexOf(Math.min(...scores))};
  }
  out.maxBill=Math.max(...unique.map(x=>bill(x.score)));
  let least=Infinity;
  const front=unique.filter(x=>{if(x.score.pieces>=least)return false;least=x.score.pieces;return true;});
  out.front=front.map(brief);
  out.frontGaps=front.map(x=>gap(x.score));
  // Count one vote per distinct deficit. Compare all rows with the nondominated choices.
  const overlap=xs=>{
    const count={};
    for(const x of xs)for(const d of x.score.detail)count[d.id]=(count[d.id]||0)+1;
    return Object.entries(count).sort((a,b)=>b[1]-a[1]).slice(0,8);
  };
  out.common=overlap(unique);out.commonFront=overlap(front);
  // Example switch. Start with every gap of first except one copy of the named spell.
  if(front.length>1){
    const target=front.at(-1), owned=gap(top.score);
    const missing=Object.keys(owned).find(id=>!gap(target.score)[id])||Object.keys(owned)[0];
    owned[missing]--;
    const next=cost(target.need,owned);
    out.switch={missing,stillNeed:gap(next),newScore:round(next.sum),finishOld:round(cost(top.need,owned).sum)};
  }
  out.hold={};
  for(const id of ['DIVIDE_2','DIVIDE_3','DIVIDE_4','DIVIDE_10','SLIMEBALL']){
    const scores=unique.map(x=>cost(x.need,{[id]:1}).sum);
    out.hold[id]=[scores.filter((v,i)=>v<unique[i].score.sum-1e-6).length,round(Math.min(...scores))];
  }
  return out;
}
const data={price};
assert.equal(price.DIVIDE_10,35600);
assert.equal(price.CASTER_CAST,35100);
const prices=Object.values(price);
data.boundary={max7:7*Math.max(...prices),min8:8*Math.min(...prices)};
assert(data.boundary.max7<=250000 && data.boundary.min8>259999);
// Split only this one type. Compare with the single-source restriction in budget().
function splitD10(gold,qty){
  const y=E.Plan.yields('DIVIDE_10');
  assert.equal(y.fungi,0);
  const whole=budget(cost({DIVIDE_10:qty}),gold);
  let best=Infinity,count=0;
  for(let n=0;n<=qty && n*price.DIVIDE_10<=gold;n++){
    const score=E.Score.zoneTimes([(qty-n)/y.holy,0,n/y.hell]).total;
    if(score<best){count=n;best=score;}
  }
  assert(best<=whole+1e-6);
  return {gold,qty,whole:round(whole),split:round(best),bought:count};
}
for(const mode of ['default','expert']){
  E.CFG.setMode(mode);
  const m=data[mode]={};
  m.budgetEdges=[35599,35600,71199,71200].map(g=>splitD10(g,2));
  assert.deepEqual(m.budgetEdges.map(x=>x.bought),[0,1,1,2]);
  m.single={};
  for(const id of ['DIVIDE_2','DIVIDE_3','DIVIDE_4','DIVIDE_10','SLIMEBALL','BLACK_HOLE','LIGHTNING']){
    const s=cost({[id]:1});
    m.single[id]=[round(s.sum),s.detail[0].zone,round(budget(s,0)),E.Plan.yields(id)];
    assert.equal(cost({[id]:1},{[id]:1}).sum,0);
  }
  for(const [page,fn] of Object.entries(pages))m[page]=run(page,fn,mode);
}
console.log(JSON.stringify(data,null,2));
