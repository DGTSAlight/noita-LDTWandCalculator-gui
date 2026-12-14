/* 跃迁法术收集计算器 —— 界面逻辑（依赖 window.SPELL_DATA / ICON_DATA / LDT） */
(function () {
  'use strict';

  var SPELLS = (window.SPELL_DATA || {}).spells || [];
  var byId = {};
  var guar = {};
  SPELLS.forEach(function (s) {
    byId[s.id] = s;
    if (s.guaranteed) guar[s.id] = 1;
  });

  var ROLE_CN = LDT.CFG.ROLE_CN;
  var ROLE_ORDER = LDT.CFG.ROLE_ORDER;

  // 页面专属致谢（HTML）
  var PAGE_CREDIT = {
    tentacle: '项目思路对本工具帮助显著：<b>机・丹尼尔・奥利瓦</b>',
    blackflash: '黑洞闪电弹跃迁的技术支持：<b>UBK</b>'
  };

  var owned = {}, quantities = {};
  var state = { page: 'tentacle', sols: [], pageIdx: 0, pageSize: 50 };

  /* ------------------------------------------------------------ 工具 */
  function $(sel) { return document.querySelector(sel); }
  function el(tag, cls, txt) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
  }
  function iconUrl(id) { return (window.ICON_DATA || {})[id] || ''; }

  /** 显示名：常用名覆盖表 → Wiki 官方中文名 → Wiki 页面名 → ID */
  function dispName(id) {
    var over = LDT.CFG.NAME_CN[id];
    if (over) return over;
    var s = byId[id];
    if (!s) return id;
    return (s.name_official || '').trim() || s.wiki_page || id;
  }

  /** 交换鹿需要非零伤害：优先用已有的，否则用最容易获取的 */
  function pickDamageMod() {
    var mods = LDT.CFG.DAMAGE_MODS;
    for (var i = 0; i < mods.length; i++) {
      if (owned[mods[i]] || guar[mods[i]]) return mods[i];
    }
    var best = mods[0], bc = Infinity;
    mods.forEach(function (id) {
      var c = LDT.Score.unitCost(id);
      if (c < bc) { bc = c; best = id; }
    });
    return best;
  }

  function targetDistance() {
    var v = $('#targetDist').value;
    return v === 'custom' ? Math.max(1, +$('#customDist').value || 35840) : +v;
  }

  function payloadOf(sel) {
    var mode = $(sel).value;
    if (mode === 'none') return [];
    var set = LDT.CFG.PAYLOADS[mode] || [];
    return mode === 'swap' ? set.concat([pickDamageMod()]) : set.slice();
  }

  function staffMultsOf(sel) {
    var v = $(sel).value;
    return v === 'any' ? [1, 1.25, 1.5] : [parseFloat(v)];
  }

  /* ------------------------------------------------------------ 法术面板 */
  var rowsById = {};       // id -> [row, ...]（同一法术可出现在多个分区）

  function rolesOf(s) {
    return (s.roles && s.roles.length) ? s.roles : [s.role || 'aux'];
  }

  function buildPanel() {
    var wrap = $('#spellGroups');
    wrap.innerHTML = '';
    rowsById = {};

    var groups = {};
    SPELLS.forEach(function (s) {
      rolesOf(s).forEach(function (role) {
        (groups[role] = groups[role] || []).push(s);
      });
    });

    ROLE_ORDER.forEach(function (role) {
      var list = groups[role];
      if (!list || !list.length) return;
      var g = el('div', 'sgroup');
      g.dataset.role = role;
      g.appendChild(el('h3', null, ROLE_CN[role] || role));
      list.forEach(function (s) { g.appendChild(spellRow(s, role)); });
      wrap.appendChild(g);
    });
  }

  function spellRow(s, role) {
    var row = el('label', 'sitem');
    row.dataset.id = s.id;
    row.dataset.role = role;
    row.dataset.search = (dispName(s.id) + ' ' + s.id + ' ' + (s.wiki_page || '') + ' ' + (s.name_official || '') + ' ' + (s.aliases || []).join(' ')).toLowerCase();

    var img = el('img');
    img.src = iconUrl(s.id);
    img.alt = '';
    row.appendChild(img);

    row.appendChild(el('span', 'nm', s.id === 'HEAL_BULLET' ? '治疗魔弹（0 次占位）' : dispName(s.id)));
    if (s.id === 'HEAL_BULLET') row.title = '未勾选时按治疗魔弹估算收集难度。已有其他合适的 0 次法术也可勾选，勿与载体重复计数。';
    // 只在「我的法术」栏显示速度乘数 / 时间修正
    var mult = LDT.CFG.SPEED_MULT[s.id];
    var delta = LDT.CFG.TIME_DELTA[s.id];
    if (mult != null) {
      row.appendChild(el('span', 'mul', '×' + mult));
    } else if (delta != null) {
      row.appendChild(el('span', 'mul', (delta > 0 ? '+' : '') + delta + 'f'));
    }
    if (s.guaranteed) {
      var tag = el('span', 'tag', LDT.CFG.isFixed(s.id) ? '固定' : '常备');
      if (LDT.CFG.isFixed(s.id)) tag.title = '固定来源可获取 1 张，额外份数按库存计算。';
      row.appendChild(tag);
    }

    var num = el('input');
    num.type = 'number';
    num.name = 'count-' + s.id + '-' + role;
    num.min = '1';
    num.inputMode = 'numeric';
    num.title = '已有数量（留空按 1）';
    num.addEventListener('click', function (e) { e.stopPropagation(); });
    num.addEventListener('input', function () {
      syncInventory();
    });

    var chk = el('input');
    chk.type = 'checkbox';
    chk.name = 'owned-' + s.id + '-' + role;
    chk.addEventListener('change', function () {
      syncInventory();
    });

    row.appendChild(num);
    row.appendChild(chk);
    row._chk = chk; row._num = num;
    (rowsById[s.id] = rowsById[s.id] || []).push(row);
    return row;
  }

  /** 同一法术的所有分区行保持同步 */
  function refreshAll(id) {
    (rowsById[id] || []).forEach(refreshRow);
  }

  function refreshRow(row) {
    var id = row.dataset.id;
    var on = !!owned[id];
    row.classList.toggle('on', on);
    if (row._chk) row._chk.checked = on;
    if (row._num && row._num.value !== (quantities[id] || '')) row._num.value = quantities[id] || '';
  }

  /* ------------------------------------------------------------ 参数 */
  // History restoration can change fields without firing input/change, even after pageshow.
  // If only one copy of a multi-role field changed, use that copy and mirror it.
  function syncInventory() {
    var changed = false;
    Object.keys(rowsById).forEach(function (id) {
      var rows = rowsById[id], prev = quantities[id] || '';
      var toggled = rows.find(function (r) { return r._chk.checked !== !!owned[id]; });
      var edited = rows.find(function (r) { return r._num.value !== prev; });
      if (!toggled && !edited) return;
      var on = (toggled || rows[0])._chk.checked;
      var value = edited ? edited._num.value : prev;
      quantities[id] = value;
      if (on) owned[id] = Math.max(1, Math.floor(+value || 1));
      else delete owned[id];
      refreshAll(id);
      changed = true;
    });
    return changed;
  }

  function readOpts() {
    syncInventory();
    LDT.CFG.setMode($('#playerMode').value);
    syncCalib();
    LDT.Weights.build(SPELLS, { scheme: 'pct' });

    var D = targetDistance();
    var tolRaw = Math.max(0, +$('#tolerance').value || 0);
    var tolAbs = $('#tolMode').value === 'rel'
      ? Math.min(0.5, tolRaw / 100) * D
      : tolRaw;

    var common = {
      distance: D,
      tolerance: tolAbs,
      maxPerSpell: Math.max(1, +$('#maxPerSpell').value || 3),
      owned: owned,
      guaranteed: guar,
      sortMode: $('#sortMode').value,
      ignoreOptional: !$('#countOptional').checked
    };

    if (state.page === 'tentacle') {
      common.maxUpDown = Math.max(0, +$('#ttMaxUpDown').value || 0);
      common.maxSpeedMods = Math.max(0, +$('#ttMaxMods').value || 0);
      common.calibrator = $('#ttCalibrator').checked;
      common.multiChain = $('#ttMultiChain').checked;
      common.stopOverflow = $('#ttStop').checked;
      common.fixedTemplates = $('#ttTemplates').checked && !$('#ttTemplates').disabled;
      common.wrap = $('#ttWrap').checked;
      common.payload = payloadOf('#ttPayload');
      common.staffMults = staffMultsOf('#ttStaff');
      common.limit = 3000;
    } else if (state.page === 'blackflash') {
      common.classic = $('#bfClassic').value === 'off' ? false : $('#bfClassic').value;
      common.maxCorrections = Math.max(0, +$('#bfMaxCorr').value || 0);
      common.maxSpeedMods = Math.max(0, +$('#bfMaxSpeed').value || 0);
      common.staffs = staffMultsOf('#bfStaff');
      common.payload = $('#bfPayload').value === 'orbit' ? LDT.CFG.PAYLOADS.orbit.slice()
        : LDT.CFG.PAYLOADS.swap.concat([pickDamageMod()]);
      common.share = $('#bfShare').checked && !$('#bfShare').disabled;
      common.bhMinDist = $('#bfBhFar').checked ? LDT.CFG.BH_MIN_DIST : 0;
      common.limitLtSag = $('#bfLimitSag').checked;
      common.limit = 1000;
    } else {
      common.staffMults = staffMultsOf('#phStaff');
      common.maxPhases = Math.max(1, +$('#phMaxPhases').value || 1600);
      common.calibrator = $('#phCalibrator').checked;
      common.multiChain = $('#phMultiChain').checked;
      common.wrap = $('#phWrap').checked;
      common.payload = payloadOf('#phPayload');
    }
    return common;
  }

  /* ------------------------------------------------------------ 计算 */
  function solve() {
    var opts = readOpts();
    var t0 = performance.now();
    var sols;
    if (state.page === 'tentacle') sols = LDT.Tentacle.solve(opts);
    else if (state.page === 'blackflash') sols = LDT.BlackFlash.solve(opts);
    else sols = LDT.Solve.phase(opts);
    var ms = Math.round(performance.now() - t0);

    state.sols = sols;
    state.pageIdx = 0;
    $('#resultStat').textContent = sols.length
      ? ('显示 ' + sols.length + ' 个候选方案 · 用时 ' + ms + ' ms · 按' +
         ($('#sortMode').value === 'error' ? '误差' : '相对难度（S值，越小越易凑）') + '排序')
      : ('未找到匹配方案（用时 ' + ms + ' ms）· 可尝试放宽误差容限或调整上限');
    if (state.page === 'tentacle' && opts.stopOverflow && sols.length) {
      $('#resultStat').textContent += sols.some(function (s) { return s.layout.stop; })
        ? ' · 已为余抽补入 D2' : ' · 当前槽序无需额外 D2 防重复';
    }
    renderResults();
  }

  /* ------------------------------------------------------------ 渲染 */
  function renderResults() {
    var box = $('#results');
    box.innerHTML = '';
    var sols = state.sols;
    if (!sols.length) {
      box.appendChild(el('div', 'empty', '还没有结果。勾选已拥有的法术，然后点「开始计算」。'));
      $('#pager').innerHTML = '';
      return;
    }
    var start = state.pageIdx * state.pageSize;
    sols.slice(start, start + state.pageSize).forEach(function (sol, i) {
      box.appendChild(solutionCard(sol, start + i + 1));
    });
    renderPager();
  }

  function solutionCard(sol, idx) {
    var card = el('div', 'sol' + (sol.overCapacity ? ' over' : ''));

    var head = el('div', 'sol-head');
    head.appendChild(el('div', 'sol-idx', String(idx)));

    // 误差配色与旧版一致：≤5 绿、≤100 黄、其余红
    var e = sol.error;
    var errCls = e <= 5 ? ' good' : (e <= 100 ? ' warn' : ' bad');
    var rel = sol.dist > 0 ? (e / sol.dist * 100) : 0;
    head.appendChild(metric('误差', e.toFixed(0) + ' px (' + rel.toFixed(3) + '%)', errCls));

    if (sol.page === 'blackflash' && sol.rangeLo != null) {
      var lo = Math.round(sol.rangeLo - sol.dist);
      var hi = Math.round(sol.rangeHi - sol.dist);
      head.appendChild(metric('存在时间区间',
        (lo >= 0 ? '+' : '−') + Math.abs(lo) + ' ~ ' + (hi >= 0 ? '+' : '−') + Math.abs(hi) + ' px', ''));
    }

    var stageTip = (sol.score.groups || []).map(function (g) {
      return g.label + ' ' + g.cost.toFixed(1);
    }).join(' + ');
    head.appendChild(metric('相对难度', fmtFixed(sol.score.sum, 1) + '（S值）', '',
      'S 值仅用于同页比较，越小越容易凑齐。每种法术的缺口分配到一个刷点，按组合总分择优。\n' +
      '本方案假设：主世界圣山已搜完，上下繁茂均未搜。切换平行世界后两区同时补充。\n' +
      (stageTip ? '各区分数合计为 ' + stageTip + '。' : '已集齐计分所需的法术。')));
    var plan = LDT.Plan.best(sol.score.detail, sol.score.plan);
    if (plan) head.appendChild(planChip(plan, sol.score.detail));
    var bill = LDT.Plan.hellBudget(sol.score.detail, byId);
    if (bill.pieces) {
      var gold = el('button', 'plan-chip gold-chip', '地狱购卡 ');
      gold.type = 'button';
      gold.appendChild(el('b', null, Number.isFinite(bill.gold) ? fmtInt(bill.gold) + ' 黄金' : '价格待核实'));
      gold.appendChild(el('span', 'plan-q', '?'));
      gold.title = '查看备金建议';
      gold.onclick = function () { showBudget(bill); };
      head.appendChild(gold);
    }
    if (sol.share) head.appendChild(badge('A + M 复用', 'gold'));
    if (sol.classic) head.appendChild(badge(sol.classic, 'gold'));
    if (sol.layout.exhausted) head.appendChild(badge('0 次占位 · 多耗 ' + sol.layout.spentManaDelta + ' 法力', 'warn'));
    if (sol.bh) head.appendChild(badge('修正 ' + sol.corrections.total + ' 张，含速度 ' + sol.corrections.speed + ' 张', ''));
    head.appendChild(metric('缺失', sol.score.kinds + ' 种 / ' + sol.score.pieces + ' 个', ''));
    head.appendChild(metric('槽位', sol.slots + ' / ' + (sol.staffCap || 26) + ' 格', ''));

    // ---- 页签专属徽章
    if (sol.page === 'phase') {
      head.appendChild(badge(sol.combo.label, ''));
      head.appendChild(badge('相位 ' + sol.pEff + ' 份' +
        (sol.pEff !== sol.pPhys ? '（实体 ' + sol.pPhys + '）' : ''), 'gold'));
      if (sol.pEff > LDT.CFG.PHASE.speedZeroAt) {
        head.appendChild(badge('必须配加速', 'red'));
      }
      if (sol.wrap) head.appendChild(badge('回绕', 'warn'));
    } else if (sol.page === 'tentacle') {
      head.appendChild(badge('上/下飞 ' + sol.nEff +
        (sol.nEff !== sol.nPhys ? '（实体 ' + sol.nPhys + '）' : ''), 'gold'));
      head.appendChild(badge('α = ' + sol.alpha.toFixed(4), ''));
      if (sol.dec.fixed) head.appendChild(badge(sol.layout.guard ? '固定模板 · 刷新环' : '固定模板', ''));
      if (sol.wrap) head.appendChild(badge('回绕', 'warn'));
    } else {
      head.appendChild(badge('黑洞 ' + sol.bh.d.toFixed(0) + ' + 闪电弹 ' + sol.lt.d.toFixed(0), ''));
    }

    // ---- 法杖徽章（带图标）
    head.appendChild(staffBadge(sol));

    if (sol.overCapacity) head.appendChild(badge('超容量', 'red'));
    card.appendChild(head);

    var firstMissing = true;
    LDT.Format.blocks(sol, owned, guar).forEach(function (b) {
      var row = el('div', 'row' + (b.optional ? ' opt' : ''));
      row.appendChild(el('div', 'row-label', b.label));
      var body = el('div', 'row-body');
      b.items.forEach(function (it) {
        body.appendChild(chip(it, firstMissing));
        if (it.lack > 0) firstMissing = false;
      });
      if (b.note) body.appendChild(el('span', 'chain-note', b.note));
      if (b.hint) body.appendChild(el('span', 'chain-note warn-note', '⚠ ' + b.hint));

      row.appendChild(body);
      card.appendChild(row);
    });
    if (sol.layout.order.some(function (id, i, a) { return id === 'BLACK_HOLE' && a[i-1] === 'ADD_DEATH_TRIGGER'; })) {
      card.appendChild(el('div', 'chain-note', '追加失效触发会消耗黑洞次数，建议尽快换成定时黑洞，省 1 格。'));
    }
    if (sol.layout.exhausted || sol.need.BLOOD_MAGIC) {
      card.appendChild(el('div', 'chain-note', sol.layout.exhausted
        ? '治疗魔弹次数需全部用完。建议用血魔法代替 0 次治疗魔弹。已有其他 0 次投射物、静态投射物或材料，也可勾选「0 次占位」。'
        : '血魔法可用 0 次治疗魔弹替代，仍占 1 格，每轮多耗 ' + sol.layout.spentManaDelta + ' 法力。'));
    }
    if (sol.bh && sol.need.TRUE_ORBIT) {
      card.appendChild(el('div', 'chain-note', '沉重一击将抓取初速降至 30%，也会增加伤害。'));
    }
    appendSlotOrder(card, sol);
    return card;
  }

  var bubble, bubbleTimer, pinned;
  function closeSlotTip() {
    clearTimeout(bubbleTimer);
    pinned = null;
    if (bubble) bubble.hidden = true;
  }
  function slotTip(btn, pin) {
    if (pinned && !pin) return;
    closeSlotTip();
    if (!bubble) {
      bubble = el('div', 'slot-tip');
      bubble.setAttribute('role', 'tooltip');
      document.body.appendChild(bubble);
    }
    bubble.textContent = btn.getAttribute('aria-label');
    bubble.hidden = false;
    var rect = btn.getBoundingClientRect();
    bubble.style.left = Math.max(6, Math.min(innerWidth - bubble.offsetWidth - 6,
      rect.left + rect.width / 2 - bubble.offsetWidth / 2)) + 'px';
    bubble.style.top = (rect.top > bubble.offsetHeight + 8 ?
      rect.top - bubble.offsetHeight - 6 : rect.bottom + 6) + 'px';
    if (pin) { pinned = btn; bubbleTimer = setTimeout(closeSlotTip, 3000); }
  }
  document.addEventListener('pointerdown', closeSlotTip, true);
  document.addEventListener('keydown', function (ev) { if (ev.key === 'Escape') closeSlotTip(); });
  window.addEventListener('scroll', closeSlotTip, true);
  window.addEventListener('resize', closeSlotTip);
  function appendSlotOrder(card, sol) {
    var layout = sol.layout;
    if (!layout) return;
    var d = el('details', 'chain-example ' + (sol.classic ? 'classic-order' :
      sol.dec && sol.dec.fixed ? 'fixed-order' : sol.dec && sol.dec.chains.length === 2 ? 'dual-order' : 'direct-order'));
    d.appendChild(el('summary', null, '查看整杖槽序 · 初抽 ' + sol.wand.draw +
      (layout.draws ? ' · ' + (sol.page === 'phase' ? '相位' : '触手') + '块需 ' + layout.draws + ' 抽' : '') +
      ' · ' + sol.slots + ' 格'));
    d.addEventListener('toggle', function () {
      closeSlotTip();
      if (!d.open || d.childElementCount > 1) return;
      var slots = el('div', 'chain-order');
      layout.order.forEach(function (id, i) {
        var btn = el('button', 'slot'), img = el('img');
        btn.type = 'button';
        var spent = layout.exhausted === id;
        btn.setAttribute('aria-label', (i+1) + ' · ' + dispName(id) + (spent ? '（剩余 0 次）' : ''));
        if (spent) btn.appendChild(el('b', 'slot-spent', '0次'));
        img.alt = ''; img.src = iconUrl(id);
        btn.appendChild(img);
        btn.appendChild(el('span', null, String(i + 1)));
        btn.onmouseenter = btn.onfocus = function () { slotTip(btn, false); };
        btn.onmouseleave = btn.onblur = function () { if (!pinned) closeSlotTip(); };
        btn.onclick = function () { slotTip(btn, true); };
        slots.appendChild(btn);
      });
      d.appendChild(slots);
      d.appendChild(el('p', null, (layout.exhausted ? '非乱序，占位法术必须为 0 次，其余法术可用且法力充足。' :
        '非乱序，法力与剩余次数充足。') + '点按图标查看名称。' +
        (sol.calibrator ? '校准器子块独立初抽 ' + layout.initial + '。' : '') +
        (layout.guard ? '首次条件间隔须放行。' : '') +
        (sol.need.IF_HP ? '血量须高于 25%。' : '') +
        (layout.stop ? '末尾 D2 和刷新环用于防止多余抽取引发回绕。' : '') +
        (sol.need.BLOOD_MAGIC ? '血魔法消耗生命值。' : '') +
        (sol.need.KANTELE_A ? '另需琴音符 A，按固定来源处理，未计入 S。' : '') +
        (layout.note || '')));
    });
    card.appendChild(d);
  }

  function staffBadge(sol) {
    var s = sol.wand;
    var b = el('span', 'badge staff');
    if (s.icon) {
      var img = el('img');
      img.src = iconUrl(s.icon);
      img.alt = '';
      b.appendChild(img);
    }
    b.appendChild(el('span', null, s.label + ' · 初抽 ' + s.draw +
      (sol.calibrator ? ' · 校准器隔离杖速' : '')));
    return b;
  }

  function fmtInt(n) {
    return String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  }

  /** 保留 digits 位小数，并给整数部分加千分位（如 1,234.5） */
  function fmtFixed(n, digits) {
    var parts = (Number(n) || 0).toFixed(digits == null ? 1 : digits).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
  }


  // ---------- 评分与分配明细 ----------
  var strategyNames = {
    exact: '按法术精确分配', holy_first: '优先圣山', fungi_first: '优先繁茂', hell_first: '优先地狱'
  };

  function showPlanHelp(plan, detail) {
    var mask = el('div', 'modal-mask');
    var box = el('div', 'modal-box');
    box.appendChild(el('div', 'modal-title', '刷点分配 · S 值 ' + fmtFixed(plan.total, 1)));
    var zd = el('div', 'modal-body');
    zd.appendChild(el('div', 'modal-sub', '缺少的法术与各区分数占比'));
    plan.zoneDetail.forEach(function (x) {
      var names = detail.filter(function (d) { return d.zone === x.key; })
        .map(function (d) { return dispName(d.id) + ' ×' + d.lack; });
      zd.appendChild(el('div', 'modal-row' + (x.key === plan.zone ? ' best' : ''),
        x.label + ' ' + fmtFixed(x.time, 1) + '（' + Math.round(100*x.time/plan.total) + '%）' + names.join('、')));
    });
    zd.appendChild(el('div', 'modal-row', '本方案假设：主世界圣山已搜完，上下繁茂均未搜。'));
    zd.appendChild(el('div', 'modal-row',
      (plan.lowerVisits ? '本方案考虑搜索下繁茂。' : '') +
      (plan.hops ? '预计需跨世界搜集，已计入跨世界的难度。' : '预计无需跨世界即可完成搜集。')));
    box.appendChild(zd);
    var cand = el('div', 'modal-body');
    cand.appendChild(el('div', 'modal-sub', '相对难度对照 · 越小越容易凑齐'));
    plan.all.forEach(function (c) {
      cand.appendChild(el('div', 'modal-row' + (c.key === plan.key ? ' best' : ''),
        strategyNames[c.key] + '  ' + fmtFixed(c.total, 1)));
    });
    cand.appendChild(el('div', 'modal-row',
      '每种法术的缺口只分给一个刷点。精确分配使模型总分最低。固定优先方案将能在首选区域找到的法术都分给该区。'));
    cand.appendChild(el('div', 'modal-row',
      'S 值没有单位，仅用于同页比较。分数占比最大的刷点会显示在卡片上，实际探索顺序可自行安排。'));
    box.appendChild(cand);

    finishModal(mask, box);
  }

  function showBudget(bill) {
    var mask = el('div', 'modal-mask'), box = el('div', 'modal-box');
    box.appendChild(el('div', 'modal-title', '地狱购卡预算'));
    var info = el('div', 'modal-body');
    bill.lines.forEach(function (item) {
      var row = el('div', 'budget-line');
      var img = el('img');
      img.src = iconUrl(item.id); img.alt = '';
      row.appendChild(img);
      row.appendChild(el('span', null, dispName(item.id) + ' × ' + item.count));
      row.appendChild(el('b', null, Number.isFinite(item.gold) ? fmtInt(item.gold) + ' 黄金' : '价格待核实'));
      info.appendChild(row);
    });
    info.appendChild(el('div', 'modal-row', Number.isFinite(bill.gold)
      ? '预计购买 ' + bill.pieces + ' 张法术，共需 ' + fmtInt(bill.gold) + ' 黄金。若从零筹集，建议先取 ' + bill.mines + ' 座东金库。'
      : '部分法术价格待核实，暂无法估算总额。'));
    info.appendChild(el('div', 'modal-row', '每座东金库按约 25 万黄金估算。已有黄金可抵扣，开路损耗可能影响实收。'));
    info.appendChild(el('div', 'modal-row', '每个平行世界只考虑东金库。筹资行程未计入 S 值和跨世界估计。'));
    box.appendChild(info);
    finishModal(mask, box);
  }
  function finishModal(mask, box) {
    var btn = el('button', 'modal-close', '知道了');
    btn.type = 'button';
    btn.onclick = function () { document.body.removeChild(mask); };
    box.appendChild(btn);
    mask.appendChild(box);
    mask.onclick = function (ev) { if (ev.target === mask) document.body.removeChild(mask); };
    document.body.appendChild(mask);
  }

  function planChip(plan, detail) {
    var b = el('button', 'plan-chip');
    b.type = 'button';
    b.title = '查看所缺法术的分配和各区分数';
    b.appendChild(document.createTextNode('主要刷点 '));
    b.appendChild(el('b', null, plan.zoneCN));
    b.appendChild(el('span', 'plan-q', '?'));
    b.onclick = function (ev) { ev.stopPropagation(); showPlanHelp(plan, detail); };
    return b;
  }

  function metric(label, val, cls, tip) {
    var d = el('div', 'metric' + (cls || ''));
    d.appendChild(document.createTextNode(label + ' '));
    var b = el('b', null, val);
    d.appendChild(b);
    if (tip) d.title = tip;
    return d;
  }

  function badge(text, cls) {
    return el('span', 'badge' + (cls ? ' ' + cls : ''), text);
  }

  function chip(it, full) {
    var c = el('span', 'chip' + (it.lack > 0 ? ' miss' : ' have'));
    var img = el('img');
    img.src = iconUrl(it.id);
    img.alt = '';
    c.appendChild(img);
    // 卡片内一律不写名字，只留图标（名字见 tooltip），避免臃肿
    var txt;
    if (it.lack > 0) {
      txt = (full ? '缺 ' + it.lack + '（' : '') +
            (full ? '有 ' + it.owned + ' / 需 ' + it.need + '）'
                  : it.lack + '（' + it.owned + '/' + it.need + '）');
    } else {
      txt = '×' + it.need;
    }
    c.appendChild(el('span', 'cnt', txt));
    c.title = dispName(it.id) + ' · ' + it.id +
              '｜需 ' + it.need + ' / 有 ' + it.owned;
    return c;
  }

  function renderPager() {
    var pager = $('#pager');
    pager.innerHTML = '';
    var pages = Math.ceil(state.sols.length / state.pageSize);
    if (pages <= 1) return;
    var cur = state.pageIdx;
    var from = Math.max(0, cur - 4), to = Math.min(pages, from + 10);
    if (to - from < 10) from = Math.max(0, to - 10);

    function btn(label, idx, on) {
      var b = el('button', on ? 'on' : '', label);
      b.addEventListener('click', function () {
        state.pageIdx = idx;
        renderResults();
        $('#results').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      return b;
    }
    if (cur > 0) pager.appendChild(btn('‹ 上一页', cur - 1));
    for (var i = from; i < to; i++) pager.appendChild(btn(String(i + 1), i, i === cur));
    if (cur < pages - 1) pager.appendChild(btn('下一页 ›', cur + 1));
  }

  /* ------------------------------------------------------------ 自检 */
  function runSelftest() {
    var out = [];
    var pass = 0, fail = 0;
    function ok(name, cond, extra) {
      if (cond) { pass++; out.push('  ✓ ' + name + (extra ? '  ' + extra : '')); }
      else { fail++; out.push('  ✗ ' + name + (extra ? '  ' + extra : '')); }
    }

    out.push('=== 1. 相位跳跃次数 ===');
    ok('定时 100f → 8 次', LDT.Phase.timerJumps(100) === 8);
    ok('限制 200f → 16 次', LDT.Phase.limitJumps(200) === 16);
    ok('限制 300f → 24 次', LDT.Phase.limitJumps(300) === 24);

    out.push('=== 2. Dn 链 ===');
    ok('合法链 116 条', LDT.DN.chains().length === 116, '实际 ' + LDT.DN.chains().length);
    var d80 = LDT.DN.decompose(80, { allowBody: false });
    ok('80 = D10·D4·D2', d80.length > 0,
      d80.length ? d80[0].chains.map(function (c) { return 'D' + c.digits.join(''); }).join('') : '');

    out.push('=== 3. 复制链辅助法术 ===');
    var e1 = LDT.Chain.extras([{ digits: [2], product: 2 }], 1, false);
    ok('单链数学分解不预设禁抽辅助卡', e1.triggers === 0);
    var e2 = LDT.Chain.extras([{ digits: [2], product: 2 }], 2, false);
    ok('单链 + 复制多个法术 → 1 个追加触发', e2.triggers === 1);
    var e3 = LDT.Chain.extras([{ digits: [2], product: 2 }, { digits: [4], product: 4 }], 1, false);
    ok('两条链 → 2 个追加触发', e3.triggers === 2);
    ok('两条链 → 必须带刷新环', e3.reset === true);
    ok('回绕 → 必须带刷新环', LDT.Chain.extras([], 1, true).reset === true);
    ok('单链数学分解不要求整链翻倍', LDT.Chain.extras([{ digits: [2], product: 2 }], 1, false).reset === false);

    out.push('=== 4. 经典配置 ===');
    var c200 = LDT.Phase.combos().filter(function (c) { return c.limiter && c.limiter.frames === 200; })[0];
    ok('200f + 80 相位 = 35840', LDT.Phase.distance(80, c200.jumps) === 35840);
    var ct = LDT.Phase.combos().filter(function (c) { return c.carrier.kind === 'timer'; })[0];
    ok('定时能量球 + 160 相位 = 35840', LDT.Phase.distance(160, ct.jumps) === 35840);

    out.push('=== 5. 本页求解器（' + ({ tentacle: '速度触手', blackflash: '黑洞闪电弹', phase: '相位跃迁' }[state.page]) + '） ===');
    var opts = readOpts();
    opts.owned = {}; opts.guaranteed = guar;
    var s;
    if (state.page === 'tentacle') s = LDT.Tentacle.solve(opts);
    else if (state.page === 'blackflash') s = LDT.BlackFlash.solve(opts);
    else s = LDT.Solve.phase(opts);
    ok('有可行方案', s.length > 0, s.length + ' 个');
    if (s.length) {
      ok('各方案槽序与清单一致且未超容量', s.every(function (x) {
        var items = {};
        x.layout.order.forEach(function (id) { LDT.Zone.add(items, id); });
        return x.layout.order.length === x.slots && x.slots <= x.wand.cap &&
          Object.keys(x.need).every(function (id) { return items[id] === x.need[id]; });
      }));
      ok('误差均在容限内', s.every(function (x) { return x.error <= opts.tolerance + 1e-9; }));
      ok('同种法术不超上限', s.every(function (x) {
        return Object.keys(x.need).every(function (k) { return LDT.Format.isDn(k) || x.need[k] <= opts.maxPerSpell; });
      }));

      var blocks = LDT.Format.blocks(s[0], owned, guar);
      var copyBlk = blocks.filter(function (b) { return b.key === 'copy'; })[0];
      if (copyBlk) {
        var idxDn = copyBlk.items.findIndex(function (i) { return LDT.Format.isDn(i.id); });
        ok('复制链行 Dn 在前', idxDn <= 0, 'Dn@' + idxDn);
        ok('刷新环在复制链行末尾', copyBlk.items.every(function (i, idx, arr) {
          return i.id !== 'RESET' || idx === arr.length - 1;
        }));
      }
      // 相位只在相位页属于复制链；触手页必须归入速度修正
      var inCopy = blocks.some(function (b) {
        return b.key === 'copy' && b.items.some(function (i) { return i.id === 'PHASING_ARC'; });
      });
      var inSpeed = blocks.some(function (b) {
        return b.key === 'speed' && b.items.some(function (i) { return i.id === 'PHASING_ARC'; });
      });
      if (state.page === 'phase') ok('相位页：相位在复制链里', inCopy || !inSpeed);
      if (state.page === 'tentacle') ok('触手页：相位在速度修正里（不在复制链）', !inCopy);

      if (state.page === 'blackflash') {
        ok('闪电弹含轨迹约束，抓取载荷有减速', s.every(function (x) {
          return (x.need.LINE_ARC || x.need.HORIZONTAL_ARC) && !x.need.CASTER_CAST &&
            (!x.need.TRUE_ORBIT || x.need.HEAVY_SHOT);
        }));
        ok('黑洞与闪电弹均有失效触发', s.every(function (x) {
          return (x.need.ADD_DEATH_TRIGGER || 0) >= (x.need.BLACK_HOLE_DEATH_TRIGGER ? 1 : 2);
        }));
        ok('整杖速度及总修正实卡不超上限', s.every(function (x) {
          return x.corrections.speed <= opts.maxSpeedMods && x.corrections.total <= opts.maxCorrections;
        }));
        ok('黑洞飞离加载区 ≥ 2048 px', s.every(function (x) {
          return !opts.bhMinDist || x.bh.d >= opts.bhMinDist;
        }));
      }
      if (state.page === 'tentacle') {
        ok('校准器时法杖倍率不参与', !opts.calibrator ||
          s.every(function (x) { return !x.staff; }));
        ok('上下飞只算 1 个本体', s.every(function (x) {
          var n = 0;
          LDT.CFG.FLY.forEach(function (id) { n += x.need[id] || 0; });
          return n <= 1;
        }));
      }
    }

    $('#selftestOut').textContent = out.join('\n') + '\n\n=== ' + pass + ' 通过 / ' + fail + ' 失败 ===';
  }

  /** 页面专属致谢（没有就隐藏） */
  function updateCredit(page) {
    var credit = $('#pageCredit');
    if (!credit) return;
    var txt = PAGE_CREDIT[page];
    credit.hidden = !txt;
    credit.innerHTML = txt || '';
  }

  /* ------------------------------------------------------------ 侧栏 */
  function setPanel(open) {
    document.body.classList.toggle('panel-collapsed', !open);
    // 遮罩只在「窄屏 + 面板展开」时出现
    $('#scrim').hidden = !(open && isNarrow());
  }
  function isNarrow() { return window.matchMedia('(max-width: 860px)').matches; }

  /* ------------------------------------------------------------ 事件绑定 */
  function switchPage(page) {
    state.page = page;
    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.classList.toggle('active', t.dataset.page === page);
    });
    ['tentacle', 'blackflash', 'phase'].forEach(function (p) {
      var layer = document.getElementById('deco-' + p);
      if (layer) layer.classList.toggle('active', p === page);
      $('#pp-' + p).hidden = (p !== page);
    });
    updateCredit(page);
    state.sols = [];
    state.pageIdx = 0;
    $('#resultStat').textContent = '尚未计算';
    $('#selftestOut').textContent = '';   // 切页重置自检输出
    renderResults();
  }

  function syncCalib() {
    var on = $('#ttCalibrator').checked;
    $('#ttTemplates').disabled = !on || $('#ttWrap').checked || $('#ttPayload').value !== 'grab';
    $('#ttStaffLabel').textContent = on ? '法杖' : '法杖速度倍率与初抽';
    $('#bfShare').disabled = $('#bfPayload').value === 'orbit' || $('#bfClassic').value === 'only';
  }

  function init() {
    // 装饰层图标（base64 内嵌，透明底像素图）
    Array.prototype.forEach.call(document.querySelectorAll('.deco[data-icon]'), function (img) {
      var src = iconUrl(img.dataset.icon);
      if (src) img.src = src;
    });

    buildPanel();

    Array.prototype.forEach.call(document.querySelectorAll('.tab'), function (t) {
      t.addEventListener('click', function () { switchPage(t.dataset.page); });
    });

    $('#targetDist').addEventListener('change', function () {
      $('#customDistWrap').hidden = this.value !== 'custom';
    });

    // 误差容限：px 与 % 各自记住自己的值，避免「200% 误差」这种荒谬默认值
    var tolMode = 'abs';
    var tolStore = { abs: 200, rel: 1 };
    $('#tolMode').addEventListener('change', function () {
      tolStore[tolMode] = Math.max(0, +$('#tolerance').value || 0);
      tolMode = this.value;
      $('#tolerance').value = tolStore[tolMode];
    });

    $('#spellSearch').addEventListener('input', function () {
      var q = this.value.trim().toLowerCase();
      Array.prototype.forEach.call(document.querySelectorAll('.sitem'), function (r) {
        r.style.display = (!q || r.dataset.search.indexOf(q) >= 0) ? '' : 'none';
      });
      // 搜索后隐藏空分区
      Array.prototype.forEach.call(document.querySelectorAll('.sgroup'), function (g) {
        var any = Array.prototype.some.call(g.querySelectorAll('.sitem'), function (r) {
          return r.style.display !== 'none';
        });
        g.style.display = any ? '' : 'none';
      });
    });

    $('#clearOwned').addEventListener('click', function () {
      owned = {}; quantities = {};
      Object.keys(rowsById).forEach(refreshAll);
      // 已有结果时立刻重算，否则用户会以为「清空」没生效
      if (state.sols.length) solve();
      else renderResults();
    });

    // 侧栏
    $('#panelToggle').addEventListener('click', function () {
      setPanel(document.body.classList.contains('panel-collapsed'));
    });
    $('#panelClose').addEventListener('click', function () { setPanel(false); });
    $('#scrim').addEventListener('click', function () { setPanel(false); });
    if (isNarrow()) setPanel(false);

    $('#solveBtn').addEventListener('click', solve);
    $('#pageSize').addEventListener('change', function () {
      state.pageSize = +this.value;
      state.pageIdx = 0;
      renderResults();
    });
    $('#sortMode').addEventListener('change', function () { if (state.sols.length) solve(); });
    $('#playerMode').addEventListener('change', function () {
      LDT.CFG.setMode(this.value);
      if (state.sols.length) solve();
    });
    $('#runSelftest').addEventListener('click', runSelftest);
    LDT.CFG.setMode($('#playerMode').value);

    // 「下载本地版」只在在线（http/https）环境显示：
    // file:// 双击打开时这个文件本身就已经是离线版；content://（Android）、
    // chrome-extension:// 等内嵌协议下同理，都不该再给出下载入口。
    var dlOffline = $('#dl-offline-link');
    if (dlOffline && !/^https?:$/.test(location.protocol)) {
      dlOffline.style.display = 'none';
    }

    // 校准器开启时法杖倍率不参与计算，但控件保持可选（只做标注，不禁用）
    ['#ttStaff','#bfStaff','#phStaff'].forEach(function (sel) {
      var field = $(sel);
      field.innerHTML = '';
      field.add(new Option('自动选杖', 'any'));
      LDT.CFG.STAFFS.forEach(function (s) {
        field.add(new Option(s.label + '（初抽 ' + s.draw + '，' + s.cap + ' 格）', String(s.mult)));
      });
    });
    $('#bfPayload').addEventListener('change', syncCalib);
    $('#bfClassic').addEventListener('change', syncCalib);
    function restoreControls() {
      syncCalib();
      $('#customDistWrap').hidden = $('#targetDist').value !== 'custom';
      state.pageSize = +$('#pageSize').value;
      tolMode = $('#tolMode').value;
      var changed = syncInventory();
      if (state.sols.length && (changed || LDT.CFG.MODE !== $('#playerMode').value)) solve();
      else LDT.CFG.setMode($('#playerMode').value);
    }
    function afterRestore() { setTimeout(restoreControls, 0); }
    window.addEventListener('pageshow', afterRestore);
    window.addEventListener('popstate', afterRestore);
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) afterRestore();
    });
    $('#ttCalibrator').addEventListener('change', syncCalib);
    $('#ttStaff').addEventListener('change', syncCalib);
    $('#ttWrap').addEventListener('change', syncCalib);
    $('#ttPayload').addEventListener('change', syncCalib);
    restoreControls();

    updateCredit(state.page);
    renderResults();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
