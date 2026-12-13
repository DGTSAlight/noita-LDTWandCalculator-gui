// Local analysis only. Requires the pinned reference buckets described in the study.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const E=require('../../src/engine'),spells=require('../../data/spell_weights.json').spells;
const loadGun=require('./replay_dn_lua');
const read=f=>fs.readFileSync(path.join(__dirname,'../../data/parsed/dn_ref_'+f),'utf8').trim();
const targets=[32,33,36,37,45,46,60,61];
const guaranteed=Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1]));
const dict={...JSON.parse(read('data13__manifest.json')).spell_codes,I:'IF_HALF',V:'BLOOD_MAGIC',
  J:'BURST_2',L:'BURST_3',Q:'BURST_4'};
const code=Object.fromEntries(Object.entries(dict).map(([k,v])=>[v,k]));
const contrib=['20260926','20261004'].map(dt=>{
  const dir='data-contrib_koobey-'+dt+'_';
  return {dt,map:JSON.parse(read(dir+'_manifest.json')).spell_codes,bucket:JSON.parse(read(dir+'0.json'))};
});
const modes=['default','expert'];
E.Weights.build(spells,{scheme:'pct'});
function reference(n){
  const rows=new Map(),raw={};
  function add(src,seq,draw,half){
    assert(/^[0234TFB+ERHNIKV]+$/.test(seq),seq);
    const key=seq+'_'+draw+'_'+half;
    if(!rows.has(key))rows.set(key,{seq,draw,half,src});
    raw[src]=(raw[src]||0)+1;
  }
  for(const src of ['data13','data']){
    for(const line of read(src+'_'+n+'.txt').split(/\r?\n/))
      add(src,line.split(',').map(id=>code[id]||'!').join(''),26,0);
  }
  for(const {dt,map,bucket} of contrib)for(const [text,draw,half] of bucket[n]||[])
    add(dt,Array.from(text,c=>c==='m'?'F':code[map[c]]||'!').join(''),draw,half);
  return {raw,rows:[...rows.values()]};
}
function need(seq){
  const r={};
  for(const k of seq){const id=k==='F'?'FLY_UPWARDS':dict[k];assert(id,k);r[id]=(r[id]||0)+1;}
  return r;
}
function baseline(n,wrap,full=false){
  if(wrap&&n%2)return [];
  const opt={maxChains:2,allowBody:true,limit:full?100:4};
  return E.DN.decompose(wrap?n/2:n,opt).map(d=>{
    const items=E.Solve.dnNeed(d.chains);
    items.FLY_UPWARDS=1;
    if(!d.body)items.IF_HP=1;
    if(d.chains.length===2)items.ADD_TRIGGER=2;
    if(wrap||d.chains.length===2)items.RESET=1;
    if(wrap)Object.assign(items,{IF_HALF:1,IF_END:1});
    return {desc:E.Chain.note(d,'')+(wrap?' ×2':''),items};
  }).filter(r=>Math.max(...Object.values(r.items))<=3);
}
function best(rows,mode){
  E.CFG.setMode(mode);
  return rows.map(r=>({...r,score:E.Score.missingCost(r.items,{},guaranteed,{}).sum})).sort((a,b)=>a.score-b.score)[0];
}
const chars=s=>[...s].map(k=>({T:'Z',B:'W'})[k]||k).join(' ');
const round=x=>+x.toFixed(4);
async function main(){
  const vm=await loadGun();
  const run=vm.global.get('test_shots');
  const report={};
  try{
    for(const n of targets){
      const {rows,raw}=reference(n);
      const normal=baseline(n,false),wrap=baseline(n,true);
      const bases=modes.map(m=>best(normal,m));
      const c=report[n]={raw,unique:rows.length,bases,wrapped:modes.map(m=>best(wrap,m)),
        uncappedMath:modes.map(m=>best(baseline(n,false,true),m)),counts:{},pool:[]};
      const count=k=>c.counts[k]=(c.counts[k]||0)+1;
      const cache=new Map();
      for(const row of rows){
        const {seq,draw,half}=row;
        const key=[...seq].sort().join('');
        if(!cache.has(key)){
          const req=need(seq);
          if(Math.max(...Object.values(req))>3)cache.set(key,{skip:'aboveCap'});
          else{
            // Optimistic bound: unpaid auxiliary spells can only raise this minimum.
            const items=need(seq.replace(/[^0234F]/g,''));
            const scores=modes.map(m=>best([{items}],m).score);
            cache.set(key,scores.some((v,i)=>v<bases[i].score-1e-7)?{scores:scores.map(round)}:{skip:'noGain'});
          }
        }
        const {skip,scores}=cache.get(key);
        if(skip){count(skip);continue;}
        if(/[KV]/.test(seq)){count('specialState');continue;}
        const r=JSON.parse(run(chars(seq).replaceAll('F','U'),draw,1,1,half))[0];
        if(r.blocks[0].fly!==n){count('mismatch');continue;}
        if(r.implicit){count('implicit');continue;}
        if(r.empty){count('empty');continue;}
        count('passed');
        c.pool.push({...row,scores,reset:r.reset,blocked:r.blocked});
      }
      c.pool.sort((a,b)=>a.scores[0]-b.scores[0]||a.seq.length-b.seq.length);
      console.error(n,c.unique,c.counts,c.pool.slice(0,8).map(x=>x.seq+'@'+x.draw).join(' '));
    }
    fs.writeFileSync(path.join(__dirname,'../../data/parsed/dn_scan.json'),JSON.stringify(report,null,2));
  }finally{vm.global.close();}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports={targets,guaranteed,dict,need,baseline,best,chars,reference};
