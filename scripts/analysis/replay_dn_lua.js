// Development only. No community simulator or recipe database required.
// Put the MIT Wasmoon 1.16.0 dist/index.js and dist/glue.wasm under data/parsed/wasmoon-1.16.0.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path');
const E=require('../../src/engine');
const spells=require('../../data/spell_weights.json').spells;
const {LuaFactory}=require('../../data/parsed/wasmoon-1.16.0/dist');
const base=path.resolve(__dirname,'../../data');
async function loadGun(){
  // Wasmoon's WASI environment builder assumes an ASCII executable name (including argv[1]).
  const script=process.argv[1];
  let vm;
  try{process.argv[1]='replay_dn_lua.js';vm=await new LuaFactory().createEngine();}
  finally{if(script===undefined)process.argv.splice(1,1);else process.argv[1]=script;}
  const files=['gun.lua','gun_enums.lua','gunaction_generated.lua','gun_generated.lua',
    'gunshoteffects_generated.lua','gun_actions.lua','gun_extra_modifiers.lua',
    'procedural/gun_action_utils.lua','../lib/utilities.lua'];
  const lua=new Map();
  for(const f of files){
    const name=path.posix.join('data/scripts/gun',f);
    const src=fs.readFileSync(path.join(base,name),'utf8').replace(/^\uFEFF/,'');
    assert(!src.includes(']====]'));
    lua.set(name,src);
  }
  const src=[...lua].map(([name,s])=>'files["'+name+'"]=[====['+s+']====]').join('\n');
  try {
    await vm.doString('local files={}\n'+src+'\n'+fs.readFileSync(path.join(__dirname,'replay_dn_harness.lua'),'utf8'));
    return vm;
  } catch(e){vm.global.close();throw e;}
}
async function main(){
  const vm=await loadGun();
  try {
    const run=(cards,draw,hp=1,times=1)=>JSON.parse(vm.doStringSync(
      'return test_shots("'+cards+'",'+draw+','+hp+','+times+')'));
    const lead='T C P ',two='2 + 3 4 4 + H F R';
    const out={
      index:run('+ 3 4 4 + F',26),trailing:run('+ 3 4 4 + F 2',26),
      proposed:run(lead+two,4,1,2),draw26:run(lead+two,26),lowHP:run(lead+two,4,0.25),
      simple:run(lead+'+ 3 4 4 + F',26),single:run('2 F B',1)
    };
    assert.equal(out.index[0].blocks[0].fly,50);
    assert.deepEqual(out.index[0].blocks[0].sources,{'1':1,'2':48,'6':1});
    assert.deepEqual(out.trailing[0].blocks[0].sources,out.index[0].blocks[0].sources);
    assert.equal(out.single[0].blocks[0].fly,3);
    for(const r of out.proposed){
      assert.deepEqual(r.blocks[0].sources,{'4':2,'6':48});
      assert.equal(r.blocks[0].fly,50);
      assert.equal(r.blocks[1].fly,0);
      assert.equal(r.blocked,50);
    }
    assert.equal(out.lowHP[0].blocks[0].fly,51);
    assert.equal(out.draw26[0].blocks[0].fly,100);
    E.Weights.build(spells,{scheme:'pct'});
    const opts={distance:35840,tolerance:200,maxSpeedMods:5,calibrator:true,maxPerSpell:3,maxUpDown:100,
      multiChain:true,guaranteed:Object.fromEntries(spells.filter(s=>s.guaranteed).map(s=>[s.id,1])),
      payload:['TELEPORT_PROJECTILE_CLOSER','CASTER_CAST'],limit:3000};
    const sols=E.Tentacle.solve(opts);
    const target=sols.find(s=>s.nPhys===50&&s.dec.chains[0].product===2&&s.need.SINEWAVE&&s.need.EXPLOSIVE_PROJECTILE&&s.need.PHASING_ARC);
    const actual='NOLLA HORIZONTAL_ARC ADD_DEATH_TRIGGER BLACK_HOLE BURST_4 PHASING_ARC EXPLOSIVE_PROJECTILE SINEWAVE TENTACLE_TIMER CASTER_CAST TELEPORT_PROJECTILE_CLOSER DIVIDE_2 ADD_TRIGGER DIVIDE_3 DIVIDE_4 DIVIDE_4 ADD_TRIGGER IF_HP FLY_UPWARDS RESET';
    const counts={};
    actual.split(' ').forEach(id=>{counts[id]=(counts[id]||0)+1;});
    assert.deepEqual(counts,target.need);
    assert.equal(target.slots,20);
    out.full={actual,statedSlots:target.slots,dist:target.dist,withFour:run(actual,1,1,2),
      withoutFour:run(actual.replace('BURST_4 ',''),1),draw26:run(actual,26)};
    for(const r of out.full.withFour){
      assert.deepEqual(r.blocks.map(b=>b.shots),['black_hole','tentacle','teleport_projectile_closer']);
      assert.deepEqual(r.blocks[1].sources,{'12':2,'14':48});
      assert.equal(r.blocks[1].fly,50);
      assert.equal(r.blocked,50);
      assert(Math.abs(r.blocks[1].speed*7.92-target.dist)<1e-4);
    }
    assert.equal(out.full.withoutFour[0].blocks[1].fly,0);
    out.mu={};
    for(const payload of [...E.CFG.DAMAGE_MODS.map(x=>'BURST_2 '+x+' EXPLODING_DEER SWAPPER_PROJECTILE'),'C P','TRUE_ORBIT ORBIT_LARPA P']){
      const r=run('MU BLACK_HOLE_DEATH_TRIGGER LIFETIME ACCELERATING_SHOT ACCELERATING_SHOT X LIGHTNING '+payload,1)[0];
      out.mu[payload]=r;
      const [bh,lt]=r.blocks;
      assert.equal(bh.speed,payload.includes('LIGHT_SHOT')?0.768:0.1024);
      assert.equal(bh.life,payload.includes('TRUE_ORBIT')?155:75);
      assert.equal(lt.speed,0.1024);
      assert.equal(lt.life,75);
    }
    out.order={};
    for(const [mods,expected] of [['LIGHT_SHOT LIGHT_SHOT HEAVY_SHOT',6],['HEAVY_SHOT LIGHT_SHOT LIGHT_SHOT',16.875]]){
      const r=run('MU BLACK_HOLE_DEATH_TRIGGER '+mods+' X LIGHTNING BURST_2 DAMAGE EXPLODING_DEER SWAPPER_PROJECTILE',1)[0];
      out.order[mods]=r;
      assert.equal(r.blocks[0].speed,expected);
      assert.equal(r.blocks[1].speed,expected);
    }
    // Exercise all pairs of the engine's chosen factorisations in a controlled local block.
    const products=E.DN.products();
    const digits=v=>E.DN.productMap().get(v).digits.map(d=>d===10?0:d).join(' ');
    let checked=0,phaseChecked=0;
    const failures=[];
    for(let i=0;i<products.length;i++)for(const b of products.slice(i)){
      const a=products[i];
      for(const body of [false,true]) {
        const seq=lead+digits(a)+' + '+digits(b)+' + '+(body?'':'H ')+'F R';
        for(const fly of ['F','U']){
          const r=run(seq.replace('F',fly),4)[0];
          checked++;
          if(r.blocks[0].fly!==a+b+Number(body)||r.blocked!==a+b||r.blocks[1].fly!==0||
             r.blocks[0].shots!=='tentacle'||r.blocks[1].shots!=='teleport_projectile_closer'){
            failures.push({a,b,body,fly,r});
          }
        }
        // Keep the same test carrier to isolate copying. This is NOT a phase-warp wand.
        const r=run(seq.replace('F','A'),4)[0];
        phaseChecked++;
        if(r.blocks[0].phase!==a+b+Number(body)||r.blocks[1].phase!==0)failures.push({a,b,body,r});
      }
    }
    out.sweep={checked,phaseChecked,failures};
    out.triggers=[];
    for(const left of ['+','X','Y'])for(const right of ['+','X','Y']){
      const r=run(lead+'2 '+left+' 3 4 4 '+right+' H F R',4)[0];
      assert.equal(r.blocked,50);
      assert.equal(r.blocks[0].fly,50);
      out.triggers.push(left+right);
    }
    assert.equal(failures.length,0);
    console.log(JSON.stringify(out,null,2));
  }finally{vm.global.close();}
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1;});
module.exports=loadGun;
