// node scripts/impl/sync_spell_aliases.js path/to/aliases_spells.csv
// Local copy of the user's KuroLeaf CSV. Only import aliases of spells the calculator uses.
'use strict';
const fs=require('node:fs'),E=require('../../src/engine');
const file='data/spell_weights.json', data=JSON.parse(fs.readFileSync(file,'utf8'));
const aliases=new Map();
for(const row of fs.readFileSync(process.argv[2],'utf8').split(/\r?\n/)){
  const [name,alias]=row.split(/,法术,/)[0].split(/,(.*)/s);
  if(!alias)continue;
  if(!aliases.has(name))aliases.set(name,[]);
  aliases.get(name).push(alias);
}
const names={
  ALPHA:'阿尔法',MU:'缪',FLY_UPWARDS:'延时上冲',FLY_DOWNWARDS:'延时下坠',BLACK_HOLE_DEATH_TRIGGER:'失效触发黑洞',
  IF_HP:'条件 - 低生命值',IF_HALF:'条件 - 间隔',IF_END:'条件 - 结束',
  ADD_TIMER:'追加定时',ADD_DEATH_TRIGGER:'追加失效触发',ADD_TRIGGER:'追加触发',
  DIVIDE_2:'一分为二',DIVIDE_3:'一分为三',DIVIDE_4:'一分为四',DIVIDE_10:'一分为十',
  SLIMEBALL:'黏液球',EXPLODING_DEER:'召唤诱饵鹿',SWAPPER_PROJECTILE:'移形换位',MEGALASER:'高能激光',
  LIGHTNING:'闪电',PHASING_ARC:'相位',SINEWAVE:'蛇形路径',CHAOTIC_ARC:'混沌路径',
  LINE_ARC:'线性路径',LARPA_CHAOS_2:'轨迹拉帕',BLOOD_MAGIC:'血魔法',KANTELE_A:'康特勒琴 - 音符A',
  BURST_2:'二重施法',BURST_3:'三重施法',BURST_4:'四重施法',NOLLA:'归零',QUANTUM_SPLIT:'量子纠缠'
};
for(const s of data.spells){
  const key=names[s.id]||E.CFG.NAME_CN[s.id]||s.wiki_page;
  s.aliases=[...new Set([key,...(aliases.get(key)||[])])];
  if(s.id==='HEAL_BULLET')s.aliases.push('0次','0 次','耗尽','占位');
}
console.log(data.spells.length,'spells',data.spells.reduce((n,s)=>n+s.aliases.length-1,0),'aliases');
fs.writeFileSync(file,JSON.stringify(data,null,1)+'\n');
