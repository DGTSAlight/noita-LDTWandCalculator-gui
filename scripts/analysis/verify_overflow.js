// Same calibrated cast with a plain refresh vs. inserting D2 before RESET.
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),E=require('../../src/engine');
const {spells}=require('../../data/spell_weights.json');
E.Weights.build(spells);
const guaranteed=Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1]));
async function main(){
  const vm=await require('./replay_dn_lua')(),run=vm.global.get('test_shots');
  const report={pairs:0,distinct:{},minExtra:Infinity,maxExtra:0,extraExamples:[],mismatches:[],
    mana:[1200,1500].map(limit=>({limit,plain:0,stop:0,firstIntact:0,secondIntact:0,otherPayload:0}))};
  try{
    for(const distance of [35840,32768])for(const kind of ['grab','orbit']){
      const opt={distance,tolerance:200,owned:{},guaranteed,staffMults:[1.5],calibrator:true,
        maxUpDown:100,maxSpeedMods:4,maxPerSpell:3,multiChain:true,fixedTemplates:true,
        payload:E.CFG.PAYLOADS[kind],limit:10000};
      for(const carrier of ['BLACK_HOLE','BLACK_HOLE_DEATH_TRIGGER','DELAYED_SPELL']){
        const opts={...opt,owned:{[carrier]:1}};
        const all=E.Tentacle.solve(opts).filter(s=>s.layout.duplicate);
        const single=new Map(E.Tentacle.solve({...opts,stopOverflow:true}).filter(s=>s.layout.stop)
          .map(s=>[s.layout.order.slice(0,-2).join(' '),s]));
        const label=[distance,kind,carrier].join(' ');
        let n=0;
        for(const sol of all){
          const other=single.get(sol.layout.order.slice(0,-1).join(' '));
          assert(other);
          assert.equal(other.slots,sol.slots+1);
          assert.equal(sol.need[carrier],1);
          assert.equal(other.need.DIVIDE_2,(sol.need.DIVIDE_2||0)+1);
          const cast=s=>JSON.parse(run(s.layout.order.join(' '),26,1,1,0,1.5,26))[0];
          const a=cast(sol),b=cast(other);
          try{
            assert.equal(a.implicit+b.implicit,0);
            assert.equal(a.blocks.length,5);
            assert.equal(b.blocks.length,3);
            assert.equal(a.blocks[0].shots,[b.blocks[0].shots,b.blocks[0].shots].join(','));
            for(let i=1;i<=2;i++){
              const fields=x=>[x.shots,x.fly,x.speed,x.grad,x.life,x.phase,x.caster];
              assert.deepEqual(fields(a.blocks[i]),fields(b.blocks[i]));
              assert.deepEqual(fields(a.blocks[i+2]),fields(b.blocks[i]));
            }
            assert.equal(b.blocks[1].fly,sol.nEff);
            assert(Math.abs(b.blocks[1].speed*7.92-sol.dist)<1e-4);
          }catch(e){report.mismatches.push({label,order:sol.layout.order,message:e.message});}
          const extra=a.mana-b.mana;
          for(const bin of report.mana){
            if(a.mana>bin.limit){
              bin.plain++;
              const low=JSON.parse(run(sol.layout.order.join(' '),26,1,1,0,1.5,26,bin.limit))[0];
              const eq=i=>JSON.stringify(low.blocks[i])===JSON.stringify(a.blocks[i]);
              if(eq(1)&&eq(2))bin.firstIntact++;
              if(eq(3)&&eq(4))bin.secondIntact++;
              if(low.blocks[3]?.shots.includes('tentacle') && low.blocks[3].speed!==a.blocks[1].speed &&
                low.blocks[4]?.shots==='teleport_projectile_closer'){
                bin.otherPayload++;
                if(!report.counterexample)report.counterexample={label,limit:bin.limit,order:sol.layout.order,a,low};
              }
            }
            if(b.mana>bin.limit)bin.stop++;
          }
          report.minExtra=Math.min(report.minExtra,extra);
          report.maxExtra=Math.max(report.maxExtra,extra);
          if(sol.nEff===50&&sol.need.SINEWAVE&&sol.need.EXPLOSIVE_PROJECTILE&&sol.need.PHASING_ARC)
            report.extraExamples.push({label,order:sol.layout.order,dist:sol.dist,a,b});
          n++;
        }
        report.pairs+=n;
        report.distinct[label]=n;
      }
    }
    fs.writeFileSync('data/parsed/overflow_review.json',JSON.stringify(report,null,2));
    console.log(report.pairs,report.minExtra,report.maxExtra,report.mana,report.mismatches.length,report.mismatches[0]);
    assert.equal(report.mismatches.length,0);
  }finally{vm.global.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
