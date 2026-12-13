// B4/B5: deliberately small model of card order, not a Lua interpreter or a projectile simulator.
// No shuffle, permanent casts, mana shortage, used-up cards, nested conditions or unsupported actions.
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const lua=fs.readFileSync(path.join(__dirname,'../../data/data/scripts/gun/gun_actions.lua'),'utf8');
const blocks=lua.split(/\bid\s*=\s*"/);
const template=['IF_HALF','BLACK_HOLE_DEATH_TRIGGER','BURST_3','ADD_DEATH_TRIGGER','LIGHTNING',
  'BURST_2','BLOODLUST','EXPLODING_DEER','SWAPPER_PROJECTILE','IF_END','LIFETIME','ADD_TRIGGER',
  'ACCELERATING_SHOT','LINE_ARC','RESET'];
const cards={};
for(const id of [...template,'MU','LIGHT_SHOT']){
  const src=blocks.find(s=>s.startsWith(id+'"')).replace(/--[^\n]*/g,'');
  const type=src.match(/\btype\s*=\s*ACTION_TYPE_(\w+)/)[1];
  cards[id]={id,type,draw:Number(src.match(/\bdraw_actions\(\s*(\d+)/)?.[1]||0),
    related:/\brelated_projectiles\s*=/.test(src)};
}
// Only the specific trigger paths exercised below are modeled. Fail closed on other paths.
function run(ids,initial,draws=26){
  let deck=ids.map((id,i)=>{assert(cards[id]);return {...cards[id],slot:i+1};});
  let hand=[],discard=[],stop=false,skip=initial,steps=0,flips=0,resets=0;
  const trace=[],shots=[];
  function shot(label,n){
    const s={label,projectiles:[],effects:{}};
    shots.push(s);
    function apply(c,why){
      assert.equal(c.type,'MODIFIER');
      s.effects[c.id]=(s.effects[c.id]||0)+1;
      trace.push([label,c.slot,c.id,why]);
    }
    function draw(count){
      for(let i=0;i<count;i++){
        if(!deck.length){
          if(!stop)throw Error('unsupported implicit reload');
          return;
        }
        if(++steps>100)throw Error('draw limit');
        const c=deck.shift();
        hand.push(c);
        if(c.type==='MODIFIER'){apply(c,'direct');draw(c.draw);continue;}
        trace.push([label,c.slot,c.id,'draw']);
        switch(c.id){
          case 'IF_HALF':{
            const end=deck.findIndex(x=>x.id==='IF_END');
            assert(end>=0);
            if(skip)discard.push(...deck.splice(0,end+1));
            skip=!skip;flips++;draw(1);break;
          }
          case 'IF_END':case 'BURST_2':case 'BURST_3':draw(c.draw);break;
          case 'BLACK_HOLE_DEATH_TRIGGER':
            s.projectiles.push('BH');shot('LT',1);break;
          case 'ADD_DEATH_TRIGGER':{
            const target=deck.shift();
            assert(target.id==='LIGHTNING'&&target.related&&deck.some(x=>x.type==='PROJECTILE'));
            discard.push(target);s.projectiles.push('LT');shot('payload',1);break;
          }
          case 'EXPLODING_DEER':case 'SWAPPER_PROJECTILE':s.projectiles.push(c.id);break;
          case 'ADD_TRIGGER':{
            // Scan through modifiers with draw suppressed. RESET has no related_projectiles.
            let k=0;
            while(deck[k]?.type==='MODIFIER')apply(deck[k++],'scan');
            assert(deck[k]?.id==='RESET'&&!deck[k].related);
            break;
          }
          case 'MU':
            for(const x of [...discard,...hand,...deck])if(x.type==='MODIFIER')apply(x,'MU');
            draw(1);break;
          case 'RESET':
            resets++;discard.push(...hand,...deck);hand=[];deck=[];
            if(!stop){stop=true;deck=discard.sort((x,y)=>x.slot-y.slot);discard=[];}
            break;
          default:throw Error('unsupported '+c.id);
        }
      }
    }
    draw(n);
  }
  shot('BH',draws);
  return {initial,skip,flips,resets,steps,remaining:deck.length,shots,trace};
}
function good(r){
  const [bh,lt,pay]=r.shots;
  return r.skip===r.initial&&r.flips===2&&r.resets===2&&!r.remaining&&r.shots.length===3&&
    bh.projectiles.join()==='BH'&&lt.projectiles.join()==='LT'&&
    pay.projectiles.join()==='EXPLODING_DEER,SWAPPER_PROJECTILE'&&pay.effects.BLOODLUST===1&&
    [bh,lt].every(x=>x.effects.LIFETIME===1&&x.effects.ACCELERATING_SHOT===2&&x.effects.LINE_ARC>=1);
}
const both=[false,true].map(skip=>run(template,skip));
assert(both.every(good));
const withoutScan=template.filter(id=>id!=='ADD_TRIGGER');
const negative=[false,true].map(skip=>run(withoutScan,skip));
for(const r of negative){
  assert(!good(r));
  // Without the failed trigger, BURST_3 can spend its last draw on the reloaded deck.
  assert.deepEqual(r.shots.slice(0,2).map(s=>s.effects.ACCELERATING_SHOT||0),r.initial?[1,1]:[0,2]);
}
// Evaluate only this 4-slot family. Matching counts do not prove trajectories.
let tried=0;const matches=[];
function permute(prefix,left){
  if(!left.length){
    tried++;
    const deck=[...template.slice(0,10),...prefix,'RESET'];
    if([false,true].every(s=>good(run(deck,s))))matches.push(prefix);
    return;
  }
  left.forEach((x,i)=>permute([...prefix,x],left.filter((_,j)=>i!==j)));
}
permute([],template.slice(10,14));
assert.equal(tried,24);
assert(matches.some(x=>x.join()===template.slice(10,14).join()));
// Identical speed/time vectors. A payload modifier is still visible to MU.
const mu=['MU','BLACK_HOLE_DEATH_TRIGGER','LIFETIME','ACCELERATING_SHOT','ADD_DEATH_TRIGGER',
  'LIGHTNING','BURST_2','BLOODLUST','EXPLODING_DEER','SWAPPER_PROJECTILE'];
const extra=run(mu,false,1);
assert.equal(extra.shots[0].effects.BLOODLUST,1);
assert.equal(extra.shots[1].effects.BLOODLUST,undefined);
// A real calculator payload option. Equal carrier vectors still pick up the payload's speed modifier.
const lightDeck=mu.map(id=>id==='BLOODLUST'?'LIGHT_SHOT':id);
lightDeck.splice(4,0,'ACCELERATING_SHOT');
const light=run(lightDeck,false,1);
assert(light.shots.slice(0,2).every(s=>s.effects.ACCELERATING_SHOT===2&&s.effects.LIFETIME===1));
assert.equal(light.shots[0].effects.LIGHT_SHOT,1);
assert.equal(light.shots[1].effects.LIGHT_SHOT,undefined);
assert.equal(light.shots[2].effects.LIGHT_SHOT,1);
const B=require('../../src/engine').BlackFlash;
const outer=[false,true].map(hasLight=>B.dist(B.CARRIERS.bh,(2/3)*0.32**2*(hasLight?7.5:1),2,195));
const inner=B.dist(B.CARRIERS.lt,90*0.32**2,2,76);
assert(Math.abs(outer[0]+inner-35840)<200 && Math.abs(outer[1]+inner-35840)>200);
console.log(JSON.stringify({template,both,negative,tried,matches,mu,extra,lightDeck,light,outer,inner},null,2));
