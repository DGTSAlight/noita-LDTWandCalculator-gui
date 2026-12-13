// Compare complete wands, including the old math solver's cheaper, helper-free estimate.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const E=require('../../src/engine');
const {targets,guaranteed,best,baseline,need}=require('./scan_dn_refs');
const loadGun=require('./replay_dn_lua');
const opts={tolerance:200,maxSpeedMods:5,calibrator:true,maxPerSpell:3,maxUpDown:100,
  multiChain:true,fixedTemplates:true,guaranteed,owned:{},payload:E.CFG.PAYLOADS.grab,limit:100000};
const min=xs=>xs.length?Math.min(...xs):null;
const round=x=>x==null?null:+x.toFixed(3);
const score=items=>E.Score.missingCost(items,{},guaranteed,{}).sum;
const previous=s=>{
  const items={...s.need};
  delete items.BURST_3;
  delete items.BURST_4;
  return score(items);
};
async function main(){
  const vm=await loadGun(),run=vm.global.get('test_shots');
  const tested=new Set(),stats={fixed:0,dual:0,control60:0},report=[];
  function verify(s){
    const {order,guard}=s.layout;
    const seq=order.join(' ');
    const counts={};
    for(const id of order) counts[id]=(counts[id]||0)+1;
    assert.deepEqual(counts,s.need);
    assert.equal(order.length,s.slots);
    assert(order.length<=26);
    if(tested.has(seq))return;
    tested.add(seq);
    stats[s.control?'control60':s.dec.fixed?'fixed':'dual']++;
    for(const shot of JSON.parse(run(seq,1,1,2,0))){
      const b=shot.blocks,desc=seq+' '+JSON.stringify(shot);
      assert.deepEqual(b.map(x=>x.shots),['black_hole',s.slime?'slime,tentacle':'tentacle','teleport_projectile_closer'],desc);
      assert.deepEqual(b.map(x=>x.fly),[0,s.nEff,0],desc);
      assert.equal(shot.implicit+shot.empty,0,desc);
      assert.equal(shot.half,0,desc);
      assert.equal(shot.deck,order.length,desc);
      assert.equal(shot.reset,Number(guard||!s.dec.fixed),desc);
      assert(Math.abs(b[1].speed*E.Tentacle.V1-s.dist)<1e-4,desc);
    }
  }
  // Control only. Replay the protected 30 x 2 spelling with a single draw in the black-hole trigger.
  function control60(s){
    const speed=[];
    E.Tentacle.SPEED.forEach(({id},i)=>{for(let j=0;j<s.cnt[i];j++)speed.push(id);});
    const head=['TENTACLE_TIMER','CASTER_CAST','TELEPORT_PROJECTILE_CLOSER'];
    const phase=speed.filter(id=>id==='PHASING_ARC');
    const rest=speed.filter(id=>id!=='PHASING_ARC');
    const order=['IF_HALF','NOLLA','HORIZONTAL_ARC','ADD_DEATH_TRIGGER','BLACK_HOLE',
      s.slime?'BURST_4':'BURST_3','BURST_3',...phase,...(s.slime?['SLIMEBALL']:head),...rest,
      ...(s.slime?head:[]),'IF_END','DIVIDE_10','DIVIDE_3','ADD_TRIGGER','IF_HP','FLY_UPWARDS','RESET'];
    const items={...s.need,BURST_3:s.slime?1:2,ADD_TRIGGER:1};
    if(s.slime)items.BURST_4=1;
    verify({...s,control:true,layout:{order,guard:true},need:items,slots:order.length});
    return score(items);
  }
  try{
    // Negative controls for two deceptively short first-cast results.
    assert.deepEqual(JSON.parse(run('0 3 + U R',3,1,2,0)).map(r=>r.blocks[0].fly),[61,32]);
    assert.deepEqual(JSON.parse(run('I NOLLA HORIZONTAL_ARC X B L T C P N + Z 0 U R',1,1,2,0))
      .map(r=>r.blocks[1]?.fly||0),[46,0]);
    const probe={...opts,distance:7.92*1.2**33,tolerance:1e-6,maxSpeedMods:0};
    for(const patch of [{fixedTemplates:false},{calibrator:false},{maxPerSpell:2},{maxUpDown:32},
        {payload:E.CFG.PAYLOADS.orbit},{wrap:true},{allowBody:false}]){
      assert(!E.Tentacle.solve({...probe,...patch}).some(s=>s.dec.fixed));
    }
    const alt=E.Tentacle.solve({...probe,multiChain:false,owned:{BLACK_HOLE_DEATH_TRIGGER:1,LINE_ARC:1}}).find(s=>s.dec.fixed);
    assert(alt.need.BLACK_HOLE_DEATH_TRIGGER&&alt.need.LINE_ARC);
    verify(alt);
    for(const mode of ['default','expert']){
      E.CFG.setMode(mode);
      for(const n of targets){
        const math=[...baseline(n,false),...baseline(n,true)];
        const old=best(math,mode).score;
        const uncapped=best([...baseline(n,false,true),...baseline(n,true,true)],mode).score;
        const candidate=E.Tentacle.solve({...opts,distance:7.92*1.2**n,tolerance:1e-6,maxSpeedMods:0}).find(s=>s.dec.fixed);
        assert.equal(!!candidate,n!==60);
        if(candidate)verify(candidate);
        if(n===61){
          const seq=candidate.layout.order.join(' ');
          assert.equal(JSON.parse(run(seq,1,0.25,1,0))[0].blocks[1].fly,63);
          assert.notEqual(JSON.parse(run(seq,1,1,1,1))[0].blocks[1]?.fly,61);
        }
        const items=candidate?candidate.layout.items:need('IN03+HFRLL');
        const next=score(items);
        assert.equal(next<uncapped,n!==60);
        report.push({mode,n,old:round(old),uncapped:round(uncapped),candidate:round(next)});
      }
      for(const distance of [35840,32768]){
        const all=[false,true].flatMap(wrap=>E.Tentacle.solve({...opts,distance,wrap}));
        for(const s of all)if(s.layout)verify(s);
        for(const n of targets){
          const group=all.filter(s=>s.nEff===n);
          const normal=group.filter(s=>!s.dec.fixed),fixed=group.filter(s=>s.dec.fixed);
          const old=min(normal.map(previous));
          const next=n===60?min(normal.filter(s=>s.wrap&&s.dec.chains.length===1).map(control60)):
            min(fixed.map(s=>s.score.sum));
          const current=min(normal.map(s=>s.score.sum));
          const won=fixed.filter(s=>s.score.sum<min(normal.filter(r=>r.alpha===s.alpha&&r.slime===s.slime&&
            String(r.cnt)===String(s.cnt)).map(previous))-1e-7).length;
          report.push({mode,distance,n,old:round(old),current:round(current),candidate:round(next),won,count:fixed.length});
          assert.equal(won,fixed.length);
          if(old!==null)assert(next!==null&&((next<old)===(n!==60)),JSON.stringify(report.at(-1)));
        }
        console.log(mode,distance,stats);
      }
    }
    console.table(report);
    fs.writeFileSync(path.resolve(__dirname,'../../data/parsed/dn_templates.json'),JSON.stringify({stats,report},null,2));
  }finally{vm.global.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
