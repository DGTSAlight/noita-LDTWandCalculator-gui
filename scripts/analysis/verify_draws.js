// Replays player-facing orders under the project's three non-shuffle wand presets.
'use strict';
const assert=require('node:assert/strict');
const E=require('../../src/engine');
const {spells}=require('../../data/spell_weights.json');
E.Weights.build(spells);
const guaranteed=Object.fromEntries(spells.filter(x=>x.guaranteed).map(x=>[x.id,1]));
const base={guaranteed,maxPerSpell:3,owned:{},tolerance:200,multiChain:true,
  fixedTemplates:true,limit:3000,maxSpeedMods:4,maxCorrections:6};
const counts={},failures=[],tested=new Set(),examples=[],substitutions=[];
function sum(xs){return xs.reduce((a,b)=>a+b,0);}
function near(a,b){return Math.abs(a-b)<Math.max(1,Math.abs(b))*1e-8;}
async function main(){
  const vm=await require('./replay_dn_lua')(), run=vm.global.get('test_shots');
  // Use the actual actions table so disabled definitions and commented max_uses are excluded.
  const finite=(await vm.doString(`
    local rows={}
    for _,a in ipairs(actions) do
      if (a.max_uses or 0)>0 then
        table.insert(rows,table.concat({a.id,a.type,a.max_uses,tostring(a.never_unlimited==true)},' '))
      end
    end
    return table.concat(rows,'\\n')
  `)).split('\n').map(line=>{
    const [id,type,max,limited]=line.split(' ');
    return {id,type:+type,max:+max,neverUnlimited:limited==='true',matches:0};
  });
  const heal=finite.find(a=>a.id==='HEAL_BULLET');
  assert(heal.type===0&&heal.max===20&&heal.neverUnlimited);
  function check(s){
    const {order,guard,duplicate,exhausted}=s.layout,w=s.wand;
    const seq=order.map(id=>id===exhausted?'~'+id:id).join(' ');
    const needs={};order.forEach(id=>E.Zone.add(needs,id));
    assert.deepEqual(needs,s.need);
    assert.deepEqual(E.Zone.flatten(s.zones),s.need);
    assert(s.slots===order.length&&s.slots<=w.cap&&s.staffCap===w.cap);
    assert(order.every(id=>spells.some(x=>x.id===id)));
    if(s.cnt)assert(sum(s.cnt)+Number(s.slime)<=s.opt.maxSpeedMods);
    if(s.bh){
      const speed=sum(E.BlackFlash.SPEED.map(x=>needs[x.id]||0))+(needs.SLIMEBALL||0);
      const total=speed+sum(E.BlackFlash.TIME.map(x=>needs[x.id]||0));
      assert.deepEqual(s.corrections,{speed,total});
      assert(total<=s.opt.maxCorrections&&speed<=s.opt.maxSpeedMods);
    }
    const key=w.mult+' '+seq;
    if(tested.has(key))return;
    tested.add(key);
    let group=s.share?'shared':s.classic?'templates':s.page;
    counts[group]=(counts[group]||0)+1;
    const cast=q=>JSON.parse(run(q,w.draw,1,2,0,w.mult,w.cap));
    const shots=cast(seq);
    const effects=xs=>xs.map(r=>[r.half,r.implicit,r.blocks.map(b=>[b.shots,b.fly,b.phase,b.grad,b.caster,b.speed,b.life])]);
    if(s.share){
      const limited=cast(seq.replace('BLACK_HOLE_DEATH_TRIGGER','!BLACK_HOLE_DEATH_TRIGGER'));
      assert(limited.every(r=>r.usesSpent===0&&r.reset===1));
      assert.equal(s.need.MU,1);assert.equal(s.need.ALPHA,1);
      assert.equal(s.need.ADD_DEATH_TRIGGER,1);
    }
    if(exhausted){
      assert.equal(exhausted,'HEAL_BULLET');
      const original=cast(seq.replace('~'+exhausted,'BLOOD_MAGIC'));
      assert.deepEqual(effects(shots),effects(original));
      for (let i=0;i<shots.length;i++) assert.equal(shots[i].mana-original[i].mana,s.layout.spentManaDelta);
      let modifierMatches;
      for(const card of finite){
        const alt=cast(seq.replace('~'+exhausted,'~'+card.id));
        const match=JSON.stringify(effects(alt))===JSON.stringify(effects(original));
        if(match){
          card.matches++;
          assert.deepEqual(alt,shots,card.id+' vs '+exhausted);
        }
        if(card.id==='MATTER_EATER') modifierMatches=match;
      }
      substitutions.push({name:s.classic,mult:w.mult,seq,originalMana:original[0].mana,spentMana:shots[0].mana,
        modifierMatches});
    }
    if(seq.includes('ADD_DEATH_TRIGGER BLACK_HOLE ')){
      const compact=cast(seq.replaceAll('ADD_DEATH_TRIGGER BLACK_HOLE ','BLACK_HOLE_DEATH_TRIGGER '));
      assert.deepEqual(effects(compact),effects(shots),seq);
    }
    for(const r of shots){
      let b=r.blocks;
      try{
        assert.equal(r.implicit,0);
        assert.equal(r.deck,order.length);
        if(guard)assert.equal(r.half,0);
        if(s.bh){
          assert.equal(b.length,3);
          assert.equal(b[1].arc,1);
          assert(!s.need.CASTER_CAST);
          if(s.need.TRUE_ORBIT){
            assert.equal(b[2].orbit,1);assert.equal(b[2].larpa,1);assert(near(b[2].speed,0.3));
          }else assert(b[2].damage!==0);
          if(s.share){
            assert.equal(b[0].arc,1);
            assert.equal(b[2].arc,1);
            assert(near(b[2].damage,s.need.LINE_ARC?0.2:0.3));
          }
          for(const [i,c] of [s.bh,s.lt].entries()){
            assert(b[i].shots.includes(i?'lightning':'black_hole'));
            assert(near(c.alpha,b[i].speed));
            assert.equal(c.nGrad,b[i].grad);
            assert.equal(c.T-c.carrier.baseT,b[i].life+(i&&c.cnt?c.cnt[6]:0));
          }
        }else{
          const start=s.opt.calibrator?1:0;
          assert.equal(b.length,start+(duplicate?4:2));
          for(let i=start;i<b.length;i+=2){
            if(s.page==='tentacle'){
              assert(b[i].shots.includes('tentacle'));
              assert.equal(b[i].fly,s.nEff);
              assert(near(s.dist,b[i].speed*7.92));
            }else{
              assert.equal(b[i].phase,s.pEff);
              assert(b[i].shots.length>0);
            }
            assert.equal(b[i+1].phase+b[i+1].fly,0);
          }
        }
        for(let i=s.bh?2:(s.opt.calibrator?2:1);i<b.length;i+=2){
          if(s.need.SWAPPER_PROJECTILE) assert(b[i].shots.includes('swapper')&&b[i].shots.includes('exploding_deer'));
          else assert.equal(b[i].shots,'teleport_projectile_closer');
        }
      }catch(e){
        if(failures.length<4)console.error(key,e.message,JSON.stringify(r).slice(0,680));
        failures.push({key,error:e.message});break;
      }
    }
  }
  try{
    const strict=E.Tentacle.solve({...base,distance:35840,calibrator:true,maxPerSpell:1,
      staffMults:[1.5],stopOverflow:true,payload:E.CFG.PAYLOADS.grab});
    assert(strict.some(s=>s.need.DIVIDE_4>1));
    assert(strict.every(s=>Object.entries(s.need).every(([id,n])=>id.startsWith('DIVIDE_')||n<=1)));
    const shared=E.Format.blocks({zones:[{items:{BURST_2:1}},{items:{BURST_2:1}}]},{BURST_2:1},{});
    assert.deepEqual(shared.map(z=>z.items[0].lack),[0,1]);
    assert(E.Tentacle.pool(0,true).every(p=>!p.slime));
    assert.deepEqual(E.BlackFlash.solve({...base,distance:35840,payload:E.CFG.PAYLOADS.grab,classic:true}),[]);
    const mixed=E.BlackFlash.solve({...base,distance:35840,payload:[...E.CFG.PAYLOADS.swap,'BLOODLUST'],classic:true,limit:10});
    assert.equal(mixed.filter(s=>s.classic).length,5);
    assert(mixed.every((s,i)=>!i||s.score.sum>=mixed[i-1].score.sum));
    for(const distance of [35840,32768]){
      for(const payload of [E.CFG.PAYLOADS.grab,E.CFG.PAYLOADS.orbit,[...E.CFG.PAYLOADS.swap,'BLOODLUST']]){
        const o={...base,distance,payload};
        if(!payload.includes('CASTER_CAST')){
          const out=E.BlackFlash.solve({...o,share:true,classic:'mix'});
          const templates=out.filter(s=>s.classic);
          assert.equal(templates.length,distance===35840?5:13);
          assert(!templates.some(s=>s.classic==='UBK NG ④'));
          assert.equal(out.some(s=>s.share),payload.includes('SWAPPER_PROJECTILE'));
          for(const s of templates.filter(s=>s.classic.startsWith('衍生'))){
            const mods=E.BlackFlash.SPEED.concat(E.BlackFlash.TIME).filter(x=>s.zones[0].items[x.id]);
            assert(mods.length<=3&&mods.every(x=>s.zones[0].items[x.id]===1&&
              ['ZERO_DAMAGE','ACCELERATING_SHOT','LIGHT_SHOT','SPEED','LIFETIME','LIFETIME_DOWN'].includes(x.id)));
          }
          out.forEach(check);
        }
        for(const staff of [1,1.25,1.5]){
          const opt={...o,staffMults:[staff],staffs:[staff]};
          E.BlackFlash.solve({...opt,limit:12}).forEach(check);
          for(const wrap of [true,false])for(const calibrator of [true,false]){
            const options={...opt,calibrator,wrap};
            E.Solve.phase(options).forEach(check);
            if(payload.includes('SWAPPER_PROJECTILE'))continue;
            const sols=E.Tentacle.solve(options);
            const sample=new Map();
            for(let s of sols){
              const tag=[s.dec.fixed?s.nEff:s.dec.chains.length,s.slime,!!s.cnt[0],s.dec.body].join('/');
              if(!sample.has(tag))sample.set(tag,s);
            }
            sample.forEach(check);
            if(!wrap&&calibrator&&staff===1.5){
              E.Tentacle.solve({...options,stopOverflow:true}).slice(0,15).forEach(check);
              E.Tentacle.solve({...options,owned:{DELAYED_SPELL:1}}).slice(0,15).forEach(check);
            }
          }
        }
      }
      console.log(distance,counts,'failures',failures.length);
    }
    for(let stop of [false,true]){
      let seq='NOLLA HORIZONTAL_ARC X B Q PHASING_ARC T C P SPEED 2 + 3 4 4 + H U '+(stop?'2 ':'')+'R';
      const r=JSON.parse(run(seq,26,1,2,0,1.5,26));
      for(let x of r){
        assert.deepEqual(x.blocks.filter(b=>b.shots==='tentacle').map(b=>b.fly),stop?[50]:[50,50]);
        assert.equal(x.blocks.filter(b=>b.shots==='teleport_projectile_closer').length,stop?1:2);
      }
      examples.push({stop,seq,r});
    }
    // A sees the first discarded card. Moving an extra Add Expiration Trigger
    // ahead of the arc switches A's target to an ordinary black hole.
    const am='IF_HALF MU !BLACK_HOLE_DEATH_TRIGGER ACCELERATING_SHOT ACCELERATING_SHOT LIFETIME ADD_DEATH_TRIGGER LINE_ARC LIGHTNING BURST_2 ALPHA EXPLODING_DEER SWAPPER_PROJECTILE IF_END RESET';
    for(const arc of ['LINE_ARC','HORIZONTAL_ARC']){
      const seq=am.replace('LINE_ARC',arc);
      const test=q=>JSON.parse(run(q,26,1,2,0,1.5,26));
      const good=test(seq),bad=test(seq.replace('!BLACK_HOLE_DEATH_TRIGGER','ADD_DEATH_TRIGGER !BLACK_HOLE'));
      assert(good.every(x=>x.usesSpent===0&&x.blocks.length===3&&x.blocks[2].arc===1&&x.blocks[2].damage>0));
      assert(bad.every(x=>x.usesSpent===1&&x.blocks[2].shots.includes('black_hole')&&!x.blocks[2].arc));
      examples.push({seq,good,bad});
    }
    assert(JSON.parse(run('!BLACK_HOLE_DEATH_TRIGGER LIGHTNING',1,1,1,0,1,26))[0].usesSpent===1);
    console.log('overflow comparison',examples.filter(x=>x.r).map(x=>[x.r[0].mana,x.r[0].blocks[1].speed]));
    console.log('spent alternatives',substitutions.length,'modifier matches',substitutions.filter(s=>s.modifierMatches).length);
    assert.equal(substitutions.length,14);
    assert(substitutions.every(s=>!s.modifierMatches));
    const groups={};
    for(const a of finite){
      // Add Trigger scans past modifiers, draw-many, other and passive cards.
      assert.equal(a.matches,[0,1,4,6].includes(a.type)?substitutions.length:0,a.id);
      const key=a.type+'/'+a.matches;
      groups[key]=(groups[key]||0)+1;
    }
    assert.equal(finite.length,142);
    console.log('type/matches',groups);
    require('node:fs').writeFileSync('data/parsed/draw_review.json',JSON.stringify({counts,examples,failures,substitutions,finite},null,2));
    assert.equal(failures.length,0);
  }finally{vm.global.close();}
}
main().catch(e=>{console.error(e);process.exitCode=1;});
