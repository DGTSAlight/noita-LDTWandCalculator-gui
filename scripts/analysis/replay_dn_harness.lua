-- The JS launcher supplies an allowlist of local vanilla scripts as "files".
local done={}
function dofile(name)
    local src=assert(files[name],name)
    assert(load(src,'@'..name,'t'))()
end
function dofile_once(name)
    if not done[name] then done[name]=true;dofile(name) end
end
dofile('data/scripts/gun/gun.lua')
local hp,stats,stack,origin,blocked,usesSpent
function ActionUsesRemainingChanged(slot,remaining)
    usesSpent=usesSpent+1
    return true
end
local implicit,empty,refreshed,half
local vanillaDraw=draw_action
function draw_action(reload)
    if reload and not force_stop_draws and #deck==0 then
        if #discarded>0 then implicit=implicit+1 else empty=empty+1 end
    end
    return vanillaDraw(reload)
end
function GlobalsGetValue(key,default)
    assert(key=='GUN_ACTION_IF_HALF_STATUS',key)
    return tostring(half)
end
function GlobalsSetValue(key,v)
    assert(key=='GUN_ACTION_IF_HALF_STATUS',key)
    half=tonumber(v)
end
local function noop() end
OnActionPlayed=noop
ActionUsed=noop
SetProjectileConfigs=noop
StartReload=noop
BeginTriggerTimer=noop
BeginTriggerDeath=noop
BeginTriggerHitWorld=noop
EndTrigger=noop
EndProjectile=noop
RegisterGunShotEffects=noop
local skipped
function OnNotEnoughManaForAction()
    if not skipped then error('insufficient mana') end
    skipped=skipped+1
    assert(skipped<100,'unexpected mana loop')
end
function GetUpdatedEntityID() return 1 end
function EntityGetComponent(_,kind) assert(kind=='DamageModelComponent');return {1} end
function ComponentSetValue2(_,k,v) assert(k=='hp');hp=v end
function EntityGetFirstComponent(_,kind) assert(kind=='DamageModelComponent');return 1 end
function ComponentGetValue2(_,k)
    if k=='hp' then return hp end
    assert(k=='max_hp');return 1
end
function BeginProjectile(file)
    table.insert(stats[c].projectiles,file:match('([^/]+)%.xml$'))
end
local newShot=create_shot
function create_shot(n)
    local shot=newShot(n)
    local row={state=shot.state,projectiles={},sources={}}
    stats[shot.state]=row
    table.insert(stats,row)
    return shot
end
-- Only intercept the handoff to the engine. All draw/trigger/condition logic comes from gun.lua.
function ConfigGunActionInfo_PassToGame(s)
    stats[s].saved=true
end
local ids={['2']='DIVIDE_2',['3']='DIVIDE_3',['4']='DIVIDE_4',['0']='DIVIDE_10',
    Z='TAU',N='IF_END',E='IF_ELSE',I='IF_HALF',K='BLACK_HOLE',V='BLOOD_MAGIC',
    J='BURST_2',L='BURST_3',W='BURST_8',
    ['+']='ADD_TRIGGER',H='IF_HP',F='FLY_DOWNWARDS',U='FLY_UPWARDS',R='RESET',
    T='TENTACLE_TIMER',P='TELEPORT_PROJECTILE_CLOSER',C='CASTER_CAST',B='BLACK_HOLE',
    Q='BURST_4',A='PHASING_ARC',X='ADD_DEATH_TRIGGER',Y='ADD_TIMER'}
local function instrument(card)
    local action=card.action
    local slot=card.deck_index+1
    card.action=function(...)
        local old=origin
        if #stack==0 or (card.id:match('^DIVIDE_') and select(2,...)==nil) then origin=slot end
        stack[#stack+1]=slot
        if card.id=='RESET' and not force_stop_draws then refreshed=refreshed+1 end
        if card.id=='FLY_DOWNWARDS' or card.id=='FLY_UPWARDS' then
            local counts=stats[c].sources
            counts[origin]=(counts[origin] or 0)+1
            if dont_draw_actions then blocked=blocked+1 end
        end
        local nextIndex=action(...)
        stack[#stack]=nil
        origin=old
        return nextIndex
    end
end
local function quote(s) return '"'..s..'"' end
function test_shots(seq,draw,health,times,half0,staff,capacity,budget)
    _clear_deck(false)
    hp=health;half=half0 or 0
    state_from_game={}
    ConfigGunActionInfo_Init(state_from_game)
    state_from_game.speed_multiplier=staff or 1
    gun.shuffle_deck_when_empty=false
    gun.actions_per_round=draw
    gun.deck_capacity=capacity or 26
    start_reload=false
    local i=0
    for word in seq:gmatch('%S+') do
        i=i+1
        local exhausted = word:match('^~(.+)$')
        local limited = word:match('^!(.+)$')
        _add_card_to_deck(exhausted or limited or ids[word] or word,i,limited and 3 or (exhausted or word=='K') and 0 or -1,true)
        assert(#deck==i,word)
        instrument(deck[i])
    end
    local result={}
    for n=1,times do
        usesSpent=0;stats={};stack={};origin=0;blocked=0;implicit=0;empty=0;refreshed=0
        skipped=budget and 0 or nil
        _start_shot(budget or 100000)
        _draw_actions_for_shot(true)
        -- Optional boundary between fully reloaded casts. Never reload a partially consumed deck.
        if capacity and #deck==0 then _handle_reload() end
        local rows={}
        for _,row in ipairs(stats) do
            local s=row.state
            assert(row.saved)
            local _,fly=s.extra_entities:gsub('fly_[a-z]+%.xml','')
            local _,phase=s.extra_entities:gsub('phasing_arc%.xml','')
            local _,grad=s.extra_entities:gsub('accelerating_shot%.xml','')
            local _,caster=s.extra_entities:gsub('caster_cast%.xml','')
            local counts={}
            for k,v in pairs(row.sources) do counts[#counts+1]=quote(k)..':'..v end
            table.sort(counts)
            rows[#rows+1]=string.format('{"arc":%d,"damage":%.8g,"orbit":%d,"larpa":%d,"fly":%d,"phase":%d,"grad":%d,"caster":%d,"sources":{%s},"speed":%.10g,"life":%d,"shots":"%s"}',
                (s.extra_entities:find('line_arc.xml',1,true) or s.extra_entities:find('horizontal_arc.xml',1,true)) and 1 or 0,
                s.damage_projectile_add,s.extra_entities:find('true_orbit.xml',1,true) and 1 or 0,
                s.extra_entities:find('orbit_larpa.xml',1,true) and 1 or 0,
                fly,phase,grad,caster,table.concat(counts,','),s.speed_multiplier,s.lifetime_add,table.concat(row.projectiles,','))
        end
        result[#result+1]=string.format('{"usesSpent":%d,"blocks":[%s],"blocked":%d,"mana":%d,"deck":%d,"implicit":%d,"empty":%d,"reset":%d,"half":%d,"skipped":%d}',
            usesSpent,table.concat(rows,','),blocked,(budget or 100000)-mana,#deck,implicit,empty,refreshed,half,skipped or 0)
    end
    return '['..table.concat(result,',')..']'
end
