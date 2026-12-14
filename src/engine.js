/**
 * 跃迁法术收集计算器 —— 核心算法引擎（版本号见页面标题，由 build.py 注入）
 *
 * 设计原则：
 *   1. 不依赖 DOM，可在 Node 下直接跑自检，也可被 HTML 直接引入。
 *   2. 所有游戏参数集中在 CFG，便于后续按 Wiki 答复调整。
 *   3. 数据（法术权重）由外部注入，不硬编码在引擎里。
 *   4. 求解器输出「分区」（zones），展示与评分都从 zones 派生，避免两套口径。
 *
 * 模块：
 *   DN          一分为多链枚举（位置约束 = 迭代极限）
 *   Weights     生成概率（按等级出现频率归一）
 *   Phase       相位跳跃次数与距离
 *   Score       收集难度（k-范数）
 *   Solve       相位跃迁求解器
 *   Tentacle    速度触手跃迁求解器
 *   BlackFlash  黑洞闪电弹跃迁求解器
 */
(function (global, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else global.LDT = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------------------------------------------- 配置
  var CFG = {
    // 世界宽度
    WORLD: { ng: 35840, ngPlus: 32768 },
    // 相位
    PHASE: {
      jumpEvery: 12,      // 每 12 帧跳一次
      jumpDist: 28,       // 每次 28 像素
      speedZeroAt: 90,    // > 90 份时提示「必须配加速」（Wiki 实测约 93）
      maxPhases: 1600     // 搜索上限
    },
    // Dn 链：位置约束 = 迭代极限（D10=2 / D4,D3=3 / D2=4）
    DN_POSITIONS: [[2, 3, 4, 10], [2, 3, 4, 10], [2, 3, 4], [2]],
    DN_MAX_CHAINS: 2,     // 最多两条链相加
    /**
     * 地狱的搜索面积（chunk）。两种模式产出一样（62.5 张/轮），区别只在「要走多少路」：
     *   默认 = 2 chunk 宽 × 43 高，扫整轮循环 = 86 chunk 混合
     *   熟练 = 10 chunk 混合（密集区随机分布在地狱两侧，即使知道大概位置也搜不准）
     *          + 14 chunk 空隙（7000 px，两侧来回穿行）
     * 重刷成本 43 两种模式都不变（用户 2026-10-31：补货难度不变）。
     */
    HELL_CHUNKS: { default: 86, expert: 10 },
    HELL_TRAVERSE: { default: 0, expert: 14 },   // 两侧穿行 7000 px ≈ 14 chunk 空隙
    HELL_CHUNK_COST: 2 * 2.0,     // 搜 1 chunk 法术 = 跑 2 chunk × 混合地形 2.0
    HELL_REFILL: 43,              // 走 22000 px 空隙重刷一轮
    // 主世界圣山已搜完，上下繁茂均可搜。圣山和繁茂共享平行世界库存。
    ZONES: [
      { key: 'holy',  label: '圣山', cost: 76.7,  needsWorld: true },
      { key: 'fungi', label: '繁茂', cost: 685.7, needsWorld: true },
      { key: 'hell',  label: '地狱', cost: 387.0, needsWorld: false }
    ],
    WORLD_RESET: 113.2,          // 跨平行世界：上升 25.6 空隙 + 64.1 空隙 + 5.86×固体4
    MODE: 'default',             // 'default' 默认 / 'expert' 熟练玩家
    // 下区按相同卡片密度折算，穿过 11 区块固体的附加权重为 44。
    LOWER_CAPACITY: 11 / 42,
    LOWER_ACCESS: 11 * 4,
    FUNGI_BASE: 42 * 4 * 2.0,
    FUNGI_ENTRY: 4000 / 512 + 1500 / 512 * 2,
    DANGER_FUNGI: { default: 2.0, expert: 1.5 },
    /**
     * 玩家水平影响繁茂与地狱的权重。
     */
    setMode: function (mode) {
      if (!(mode in CFG.DANGER_FUNGI)) mode = 'default';
      CFG.MODE = mode;
      CFG.ZONES.forEach(function (z) {
        if (z.key === 'fungi') {
          z.cost = CFG.FUNGI_BASE * CFG.DANGER_FUNGI[mode] + CFG.FUNGI_ENTRY;
        } else if (z.key === 'hell') {
          z.cost = CFG.HELL_CHUNKS[mode] * CFG.HELL_CHUNK_COST
                 + CFG.HELL_TRAVERSE[mode] * 1.0      // 空隙地形系数 1.0
                 + CFG.HELL_REFILL;
        }
      });
      return CFG.MODE;
    },

    // 法杖倍率 → 容量（迅捷之杖 1.25 固定 19 格，多重之杖 1.5 固定 26 格）
    STAFFS: [
      { key: '1', mult: 1, draw: 1, cap: 26, label: '一般法杖 ×1.0', icon: '' },
      { key: '1.25', mult: 1.25, draw: 1, cap: 19, label: '迅捷之杖 ×1.25', icon: 'STAFF_125' },
      { key: '1.5', mult: 1.5, draw: 26, cap: 26, label: '多重之杖 ×1.5', icon: 'STAFF_15' }
    ],
    STAFF_CAP: { '1': 26, '1.25': 19, '1.5': 26 },
    // 「追加*触发」系列：三者可互换，用于把被复制的多个法术打成一个组
    TRIGGERS: ['ADD_TRIGGER', 'ADD_TIMER', 'ADD_DEATH_TRIGGER'],
    // 载体必须搭配的触发（Wiki：黑洞 / 闪电弹 / 强烈汇聚之光 都要追加失效触发）
    CARRIER_TRIGGER: 'ADD_DEATH_TRIGGER',
    // 交换鹿需要非零伤害，以下修正可互换（红拳 / 蓝拳 / 线性弧 / 水平弧）
    DAMAGE_MODS: ['DAMAGE', 'BLOODLUST', 'LIGHT_SHOT', 'LINE_ARC', 'HORIZONTAL_ARC'],
    isFixed: function (id) { return /^IF_/.test(id) || id === 'BLOODLUST' || id === 'KANTELE_A'; },
    // 上/下飞对触手完全等价（触手不受方向影响，只把速度转成发射方向上的速度）
    FLY: ['FLY_UPWARDS', 'FLY_DOWNWARDS'],
    // 校准器用的瞄准修正
    ARCS: ['LINE_ARC', 'HORIZONTAL_ARC'],
    // 触手校准器用的失效触发投射物（必须能无视地形 / 从玩家身上发出）
    CALIB_CARRIERS: ['BLACK_HOLE_DEATH_TRIGGER', 'DELAYED_SPELL'],
    // 可选组件（不计入难度时会被忽略）
    OPTIONAL_IDS: { NOLLA: 1 },
    // 载荷预设（三者等价或可选）
    PAYLOADS: {
      none: [],
      grab: ['TELEPORT_PROJECTILE_CLOSER', 'CASTER_CAST'],
      orbit: ['TELEPORT_PROJECTILE_CLOSER', 'TRUE_ORBIT', 'ORBIT_LARPA'],
      swap: ['SWAPPER_PROJECTILE', 'EXPLODING_DEER']
    },
    // 相位载体（帧数来自 Wiki）
    PHASE_CARRIERS: [
      { id: 'SLOW_BULLET_TIMER', name: '定时能量球', kind: 'timer', frames: 100 },
      { id: 'BLACK_HOLE_DEATH_TRIGGER', name: '失效触发黑洞', kind: 'trigger', frames: 0 },
      { id: 'MEGALASER', name: '强烈汇聚之光', kind: 'trigger', frames: 0, needTrigger: true }
    ],
    PHASE_LIMITERS: [
      { id: 'LARPA_CHAOS', name: '混沌拉帕', frames: 300 },
      { id: 'LARPA_CHAOS_2', name: '复制轨迹', frames: 200 }
    ],
    // 黑洞必须飞出加载区（4 个区块 = 2048 px），否则闪电弹会撞墙
    BH_MIN_DIST: 2048,
    // 闪电弹存在时间修正上限：超过 +75f 会因重力严重下垂（+75 = 一个蓝表）
    LT_MAX_TIME_UP: 75,
    /**
     * 显示名覆盖：Wiki 官方名不太常用时改用社区更热门的叫法。
     * 未列出的法术仍用 name_official（缺省退回 Wiki 页面名）。
     */
    NAME_CN: {
      CASTER_CAST: '内在施法',
      TRUE_ORBIT: '行星环绕',
      BLACK_HOLE_DEATH_TRIGGER: '定时黑洞',
      EXPLOSIVE_PROJECTILE: '易爆',
      LIGHT_SHOT: '轻盈一击',
      ACCELERATING_SHOT: '逐渐加速',
      DECELERATING_SHOT: '逐渐减速',
      TENTACLE_TIMER: '定时触手',
      SLOW_BULLET_TIMER: '定时能量球',
      IF_HP: '条件-血量',
      IF_HALF: '条件-间隔',
      IF_END: '条件-结束',
      ALPHA: '阿尔法（A）', MU: '缪（M）', GAMMA: '伽马'
    },
    // 「我的法术」栏里显示的速度乘数 / 时间修正（其余位置不显示）
    SPEED_MULT: {
      PHASING_ARC: 0.33, ACCELERATING_SHOT: 0.32, HEAVY_SHOT: 0.3,
      EXPLOSIVE_PROJECTILE: 0.75, FIZZLE: 1.2, DECELERATING_SHOT: 1.68,
      LIGHT_SHOT: 7.5, SPEED: 2.5, SINEWAVE: 2, CHAOTIC_ARC: 2,
      SLIMEBALL: 1.1, FLY_UPWARDS: 1.2, FLY_DOWNWARDS: 1.2
    },
    TIME_DELTA: { LIFETIME: 75, ZERO_DAMAGE: 280, LIFETIME_DOWN: -42 },
    // 面板分区
    ROLE_CN: {
      speed: '速度修正', damage: '伤害修正', calibrator: '校准器',
      carrier: '跃迁载体', limit: '存在时间限制器', time: '存在时间修正',
      payload: '载荷与返回', trigger: '追加触发', dn: '一分为多',
      copy: '复制对象（被 Dn 复制）', aux: '其他辅助'
    },
    ROLE_ORDER: ['speed', 'damage', 'calibrator', 'carrier', 'limit', 'time',
                 'payload', 'trigger', 'dn', 'copy', 'aux']
  };
  // 用同一套公式归一化繁茂成本（避免手写常数与公式差最后几位）
  CFG.setMode('default');

  // ---------------------------------------------------------------- Dn 链
  var DN = (function () {
    var _chains = null;      // [{digits:[...], product, len}]
    var _products = null;    // Map product -> 最短链

    /** 枚举所有合法的 Dn 链（长度 1~4，逐位置受 DN_POSITIONS 约束） */
    function chains() {
      if (_chains) return _chains;
      var out = [];
      (function walk(prefix) {
        if (prefix.length) {
          var p = 1;
          for (var i = 0; i < prefix.length; i++) p *= prefix[i];
          out.push({ digits: prefix.slice(), product: p, len: prefix.length });
        }
        if (prefix.length >= CFG.DN_POSITIONS.length) return;
        var allowed = CFG.DN_POSITIONS[prefix.length];
        for (var k = 0; k < allowed.length; k++) {
          prefix.push(allowed[k]);
          walk(prefix);
          prefix.pop();
        }
      })([]);
      _chains = out;
      return out;
    }

    /** product -> 最短（同等长度取字典序最小）的链 */
    function productMap() {
      if (_products) return _products;
      var m = new Map();
      chains().forEach(function (c) {
        var cur = m.get(c.product);
        if (!cur || c.len < cur.len ||
            (c.len === cur.len && c.digits.join(',') < cur.digits.join(','))) {
          m.set(c.product, c);
        }
      });
      _products = m;
      return m;
    }

    function products() {
      return Array.from(productMap().keys()).sort(function (a, b) { return a - b; });
    }

    /**
     * 把「需要的复制份数」拆成 ≤maxChains 条链（可选 +1 本体）。
     * @param {number} n 目标份数（未含回绕）
     * @param {object} opt {allowBody:true, maxChains:2, limit:6}
     * @returns {Array<{chains:Array, body:boolean, total:number}>}
     */
    function decompose(n, opt) {
      opt = opt || {};
      var allowBody = opt.allowBody !== false;
      var maxChains = opt.maxChains || CFG.DN_MAX_CHAINS;
      var limit = opt.limit || 6;
      var ps = products();
      var res = [];
      var seen = new Set();

      function push(chainArr, body) {
        var total = body ? 1 : 0;
        chainArr.forEach(function (p) { total += p; });
        if (total !== n) return;
        var key = chainArr.join('|') + (body ? '+1' : '');
        if (seen.has(key)) return;
        seen.add(key);
        res.push({
          chains: chainArr.map(function (p) { return productMap().get(p); }),
          body: body,
          total: total
        });
      }

      // 0 条链
      if (allowBody && n === 1) push([], true);
      // 1 条链
      if (maxChains >= 1) {
        ps.forEach(function (p) {
          if (p === n) push([p], false);
          if (allowBody && p + 1 === n) push([p], true);
        });
      }
      // 2 条链
      if (maxChains >= 2) {
        for (var i = 0; i < ps.length; i++) {
          for (var j = i; j < ps.length; j++) {
            var sum = ps[i] + ps[j];
            if (sum > n) break;
            if (sum === n) push([ps[i], ps[j]], false);
            if (allowBody && sum + 1 === n) push([ps[i], ps[j]], true);
          }
        }
      }
      res.sort(function (a, b) {
        if (a.chains.length !== b.chains.length) return a.chains.length - b.chains.length;
        return b.chains.reduce(function (s, c) { return s + c.len; }, 0) -
               a.chains.reduce(function (s, c) { return s + c.len; }, 0);
      });
      return res.slice(0, limit);
    }

    /** 可达份数集合（≤max，含可选回绕 ×2） */
    function reachable(max, opt) {
      opt = opt || {};
      var allowBody = opt.allowBody !== false;
      var maxChains = opt.maxChains || CFG.DN_MAX_CHAINS;
      var wrap = opt.wrap !== false;
      var ps = products();
      var set = new Set();
      function add(v) {
        if (v <= 0) return;
        if (v <= max) set.add(v);
        if (wrap && v * 2 <= max) set.add(v * 2);
      }
      add(1); add(0);                                        // 仅本体 / 无
      ps.forEach(function (p) { add(p); if (allowBody) add(p + 1); });
      if (maxChains >= 2) {
        for (var i = 0; i < ps.length; i++) {
          for (var j = i; j < ps.length; j++) {
            var s = ps[i] + ps[j];
            if (s > max) break;
            add(s);
            if (allowBody) add(s + 1);
          }
        }
      }
      return set;
    }

    return { chains: chains, products: products, productMap: productMap,
             decompose: decompose, reachable: reachable };
  })();

  // ---------------------------------------------------------------- 权重
  var Weights = (function () {
    var _cache = null, _tier = null;

    /**
     * @param {Array} spells data/spell_weights.json 的 spells 数组
     * @param {object} opt {scheme:'pct'|'raw'}
     *
     * 注：v0.2.2 起**不再有「等级倍率」**。旧版的「繁茂 2/3/4 级 ×2.0、地狱 10 级 ×3.0」
     * 是 v3 口径的经验补偿，用来把「模式内等级均匀」的偏差拉回来；v7.2 改成按精确等级
     * 算真实命中率之后，这两个倍率既不参与 S 值也不参与策略建议，是死参数，已删除
     * （见 docs/权重口径评估.md §15）。
     */
    function build(spells, opt) {
      opt = opt || {};
      var scheme = opt.scheme || 'pct';

      var map = {}, tierP = {};
      spells.forEach(function (s) {
        if (s.status !== 'ok') { map[s.id] = 0; tierP[s.id] = {}; return; }
        var tiers = scheme === 'raw' ? (s.tiers_raw || {}) : (s.tiers_pct || {});
        var wsum = 0, per = {};
        Object.keys(tiers).forEach(function (t) {
          var v = tiers[t];
          if (!(v > 0)) return;
          // pct 以百分比存储 → 除以 100 得到「该等级内命中该法术的概率」
          per[t] = scheme === 'raw' ? v : v / 100;
          wsum += v;
        });
        map[s.id] = wsum;        // 权重 = Σ 各等级百分比（不再乘倍率）
        tierP[s.id] = per;
      });
      _cache = map;
      _tier = tierP;
      return map;
    }

    function get(id) {
      if (!_cache) throw new Error('Weights.build() 未调用');
      return _cache[id] || 0;
    }

    /** 某法术在某等级「等级内命中概率」（0~1） */
    function tierProb(id, t) {
      if (!_tier) throw new Error('Weights.build() 未调用');
      var m = _tier[id];
      return (m && m[t]) || 0;
    }

    return { build: build, get: get, tierProb: tierProb };
  })();

  // ---------------------------------------------------------------- 相位
  var Phase = (function () {
    /**
     * 通用跳跃次数（含「重叠吞跳」处理）
     *   X = 计时时长；相位第 1 帧不倒计时 → 首次跳跃在第 13 帧
     *   若最后一跳恰好落在失效帧 → 该跳被吞（额外 −1 跳）
     */
    function jumps(x) {
      if (!(x > 1)) return 0;
      var n = Math.floor((x - 1) / CFG.PHASE.jumpEvery);
      if ((x - 1) % CFG.PHASE.jumpEvery === 0) n -= 1;
      return Math.max(0, n);
    }

    /** 定时载体：定时帧释放载荷但本体不失效，不会吞跳 */
    function timerJumps(frames) {
      if (!(frames > 1)) return 0;
      return Math.max(0, Math.floor((frames - 1) / CFG.PHASE.jumpEvery));
    }

    /** 最大存在时间限制：帧数 +1（限制从第 1 帧起算），重叠吞跳 */
    function limitJumps(frames) { return jumps(frames + 1); }

    function distance(phases, jumpCount) {
      return CFG.PHASE.jumpDist * phases * jumpCount;
    }

    /** 枚举「载体 × 限制器」组合 */
    function combos() {
      var out = [];
      CFG.PHASE_CARRIERS.forEach(function (c) {
        if (c.kind === 'timer') {
          out.push({ carrier: c, limiter: null, x: c.frames,
                     jumps: timerJumps(c.frames),
                     label: c.name + '（定时 ' + c.frames + 'f）' });
        } else {
          CFG.PHASE_LIMITERS.forEach(function (l) {
            out.push({ carrier: c, limiter: l, x: l.frames + 1,
                       jumps: limitJumps(l.frames),
                       label: c.name + ' + ' + l.name + '（限制 ' + l.frames + 'f）' });
          });
        }
      });
      return out;
    }

    return { jumps: jumps, timerJumps: timerJumps, limitJumps: limitJumps,
             distance: distance, combos: combos };
  })();

  // ---------------------------------------------------------------- 评分
  // S 为同页相对难度。各法术缺口只派给一个区域，区内聚合后再合计。
  var Score = (function () {
    function cube(x) { return x * x * x; }

    // 搜完上繁茂相当于 1 轮。以同密度折算，下繁茂另有 11/42 轮，
    // 每次下行多穿 11 个固体区块，沿用上区入口，不重复计入入口代价。
    function zoneTimes(ks) {
      var h = ks[0] || 0, f = ks[1] || 0, l = ks[2] || 0, Z = CFG.ZONES;
      var holyWorlds = Math.ceil(h);
      var hops = Math.max(holyWorlds, Math.ceil(f) - 1);
      var lower = 0, extra = 0, visits = 0;
      // 固定世界数时，优先使用上区。尝试少跨一个世界，用已开世界的下区补足。
      // 再减少一整个世界至少要额外下行 3 次，3×44−13.67 > 113.2。
      if (hops > holyWorlds) {
        var overflow = f - hops;
        var count = Math.max(1, Math.ceil(overflow / CFG.LOWER_CAPACITY - 1e-12));
        var penalty = count * CFG.LOWER_ACCESS - overflow * CFG.FUNGI_ENTRY;
        if (count > 0 && count <= hops && penalty < CFG.WORLD_RESET) {
          hops--;
          lower = overflow;
          visits = count;
          extra = penalty;
        }
      }
      return { total: h * Z[0].cost + f * Z[1].cost + extra + l * Z[2].cost + hops * CFG.WORLD_RESET,
               hops: hops, lower: lower, visits: visits, extra: extra,
               worldK: holyWorlds + Math.max(0, Math.ceil(f - lower) - 1) };
    }

    function stageSplit(ks, info) {
      info = info || zoneTimes(ks);
      // 仅在确实需要跨界的两区间分摊，不向主世界已有的库存收费。
      var demand = [Math.ceil(ks[0]), Math.max(0, Math.ceil(ks[1] - info.lower) - 1), 0];
      var sum = info.worldK;
      return CFG.ZONES.map(function (z, g) {
        var share = sum ? info.hops * CFG.WORLD_RESET * demand[g] / sum : 0;
        return { rounds: ks[g], time: ks[g] * z.cost + share + (g === 1 ? info.extra : 0) };
      });
    }

    function firstRoundCost(z) {
      return z.cost + (z.key === 'holy' ? CFG.WORLD_RESET : 0);
    }

    function single(g, k) {
      var ks = [0, 0, 0];
      ks[g] = k;
      return zoneTimes(ks).total;
    }

    function bestZone(id) {
      var y = Plan.yields(id), best = null, low = Infinity;
      CFG.ZONES.forEach(function (z, g) {
        if (y[z.key] <= 0) return;
        var value = single(g, 1 / y[z.key]);
        if (value < low) { low = value; best = z; }
      });
      return best;
    }

    function unitCost(id) {
      var z = bestZone(id);
      return z ? single(CFG.ZONES.indexOf(z), 1 / Plan.yields(id)[z.key]) : Infinity;
    }

    // 快筛：各自选择单独收集分数最低的区域，得到可行上界。
    // 任一分配的各区基础分之和 ≥ 其三范数 ≥ 各法术最小基础分的三范数。
    function prepare(items) {
      var initial = [], sums = [0,0,0], lower = 0, base = 0;
      var rows = items.map(function (it, i) {
        var y = Plan.yields(it.id), order = [], bestBase = Infinity, alone = [];
        var cost = CFG.ZONES.map(function (z, g) {
          if (!(y[z.key] > 0)) return Infinity;
          var k = it.lack / y[z.key];
          order.push(g);
          alone[g] = single(g, k);
          bestBase = Math.min(bestBase, k * z.cost);
          return k;
        });
        order.sort(function (a,b) { return alone[a] - alone[b]; });
        var g = order[0];
        if (g === undefined) throw new Error('缺少法术来源 ' + it.id);
        initial[i] = g;
        sums[g] += cube(cost[g]);
        base += cube(bestBase);
        lower = Math.max(lower, alone[g]);
        return { i: i, order: order, cost: cost, priority: alone[g] };
      });
      return { rows: rows, initial: initial, lower: Math.max(lower, Math.cbrt(base)),
               upper: zoneTimes(sums.map(Math.cbrt)).total };
    }

    // 分支限界。每区需求增大时任何原有路线只会更贵或不可行，
    // 因而部分分配的最低分是整条分支的下界。恢复旧值避免立方和相减残差。
    function assignZones(items, prepared) {
      var p = prepared || prepare(items), pick = p.initial.slice(), best = p.upper;
      var seq = p.rows.slice().sort(function (a,b) { return b.priority - a.priority; });
      var sums = [0,0,0], trial = [];
      function visit(d) {
        var row = seq[d];
        for (var j = 0; j < row.order.length; j++) {
          var g = row.order[j], old = sums[g];
          trial[row.i] = g;
          sums[g] = old + cube(row.cost[g]);
          var bound = zoneTimes(sums.map(Math.cbrt)).total;
          if (bound < best) {
            if (d + 1 === seq.length) { best = bound; pick = trial.slice(); }
            else visit(d + 1);
          }
          sums[g] = old;
        }
      }
      if (seq.length && p.lower < best) visit(0);
      pick.forEach(function (g, i) { sums[g] += cube(p.rows[i].cost[g]); });
      var ks = sums.map(Math.cbrt), info = zoneTimes(ks);
      var split = stageSplit(ks, info);
      return { assign: pick, cost: p.rows.map(function (r) { return r.cost; }),
               stages: split.map(function (s) { return s.time; }), rounds: ks,
               total: info.total, hops: info.hops, lowerVisits: info.visits };
    }

    function gaps(need, owned, guar, opt) {
      var items = [];
      Object.keys(need).forEach(function (id) {
        if (opt && opt.ignoreOptional && CFG.OPTIONAL_IDS[id]) return;
        var n = need[id], o = available(id, owned, guar);
        if (o === Infinity) return;
        if (n > o) items.push({ id: id, lack: n-o, need: n, owned: o });
      });
      return items;
    }

    function describe(items, plan) {
      var missingKinds = items.length;
      var missingPieces = items.reduce(function (a,x) { return a+x.lack; }, 0);
      var Z = CFG.ZONES;
      var detail = [], groups = [], acc = {};
      items.forEach(function (it, i) {
        var g = plan.assign[i];
        var z = Z[g];
        var c = plan.cost[i][g];
        detail.push({ id: it.id, need: it.need, owned: it.owned, lack: it.lack,
                      cost: c, zone: z.key, zoneLabel: z.label });
        (acc[z.key] = acc[z.key] || []).push(c);
      });

      Z.forEach(function (z, g) {
        var cs = acc[z.key];
        if (!cs) return;
        groups.push({ key: z.key, label: z.label, cost: plan.stages[g],
                      rounds: plan.rounds[g], pieces: cs.length });
      });
      groups.sort(function (a, b) { return b.cost - a.cost; });
      detail.sort(function (a, b) { return b.cost - a.cost; });

      return { sum: plan.total, kinds: missingKinds, pieces: missingPieces,
               detail: detail, groups: groups, plan: plan };
    }

    function missingCost(need, owned, guar, opt) {
      var items = gaps(need, owned, guar, opt);
      return describe(items, assignZones(items));
    }

    // 黑闪流式筛选。缺口相同的候选复用数值，详情仅在最终入选后展开。
    function rankKey(need, opt, cutoff) {
      var items = gaps(need, opt.owned || {}, opt.guaranteed || {}, opt);
      var key = { kinds:items.length, pieces:items.reduce(function (n,x) { return n+x.lack; },0) };
      if (opt.sortMode !== 'error') {
        items.sort(function (a,b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
        var p = prepare(items);
        if (p.lower > cutoff + 1e-8) return null;
        key.sum = assignZones(items, p).total;
      }
      return key;
    }

    // 同缺口共享计算。仅当下界严格高于第 K 个可行上界时才淘汰，平局保留。
    function rank(list, opt, limit) {
      var byGap = new Map(), cap = Math.min(limit, list.length);
      if (!cap) return [];
      list.forEach(function (s) {
        var items = gaps(s.need, s.owned, s.guar, opt);
        items.sort(function (a,b) { return a.id < b.id ? -1 : a.id > b.id ? 1 : 0; });
        var key = items.map(function (it) { return it.id + '*' + it.lack; }).join('|');
        if (!byGap.has(key)) byGap.set(key, { prepared: prepare(items) });
        var batch = byGap.get(key);
        s.score = { kinds: items.length, pieces: items.reduce(function (n,x) { return n+x.lack; },0),
                    batch: batch, items: items };
      });
      if (opt.sortMode === 'error') {
        list.sort(byError);
        list = list.slice(0, cap);
      } else if (list.length > cap) {
        var bounds = list.map(function (s) { return s.score.batch.prepared.upper; });
        var threshold = bounds.sort(function (a,b) { return a-b; })[cap-1];
        list = list.filter(function (s) { return s.score.batch.prepared.lower <= threshold + 1e-8; });
      }
      list.forEach(function (s) {
        var batch = s.score.batch, items = s.score.items;
        if (!batch.plan) batch.plan = assignZones(items, batch.prepared);
        s.score = describe(items, batch.plan);
      });
      if (opt.sortMode !== 'error') list.sort(byWeight);
      return list.slice(0, cap);
    }

    /** 并列时的次级排序：误差 → 缺失种类数 → 总份数 */
    function tieBreak(a, b) {
      if (a.error !== b.error) return a.error - b.error;
      if (a.score.kinds !== b.score.kinds) return a.score.kinds - b.score.kinds;
      return a.score.pieces - b.score.pieces;
    }

    /** 默认排序：相对难度升序，并列时按 tieBreak */
    function byWeight(a, b) {
      if (a.score.sum !== b.score.sum) return a.score.sum - b.score.sum;
      return tieBreak(a, b);
    }

    /** 备选排序：误差优先 */
    function byError(a, b) { return tieBreak(a, b); }

    return { rank: rank, rankKey: rankKey, missingCost: missingCost, missingWeight: missingCost, unitCost: unitCost,
             assignZones: assignZones,
             bestZone: bestZone, zoneTimes: zoneTimes, stageSplit: stageSplit,
             firstRoundCost: firstRoundCost,
             tieBreak: tieBreak, byWeight: byWeight, byError: byError };
  })();

  // A player's inventory may already include the one fixed pickup.
  function available(id, owned, guar) {
    var count = (owned && owned[id]) || 0;
    if (!guar || !guar[id]) return count;
    return CFG.isFixed(id) ? Math.max(1, count) : Infinity;
  }

  // ---------------------------------------------------------------- 分区工具
  var Zone = (function () {
    function make(key, label, items, opt) {
      opt = opt || {};
      return {
        key: key, label: label, items: items || {},
        optional: !!opt.optional,
        note: opt.note || '',
        hint: opt.hint || '',
        staff: opt.staff || null
      };
    }

    function add(items, id, n) {
      items[id] = (items[id] || 0) + (n == null ? 1 : n);
      return items;
    }

    /** 合并所有分区的法术需求 */
    function flatten(zones) {
      var need = {};
      zones.forEach(function (z) {
        Object.keys(z.items).forEach(function (id) {
          need[id] = (need[id] || 0) + z.items[id];
        });
      });
      return need;
    }

    /** 槽位总数（含可选组件，因为物理上都要占格） */
    function slots(need) {
      var n = 0;
      Object.keys(need).forEach(function (k) { n += need[k]; });
      return n;
    }

    /** 从等价候选中挑一个：优先已拥有，其次最容易获取 */
    function pickAlt(ids, owned, guar) {
      var best = ids[0], bestOwn = -1, bestCost = Infinity;
      ids.forEach(function (id) {
        var o = available(id, owned, guar);
        var c = Score.unitCost(id);
        if (o > bestOwn || (o === bestOwn && c < bestCost)) {
          best = id; bestOwn = o; bestCost = c;
        }
      });
      return best;
    }

    /**
     * 在若干「整组方案」中挑最省的一组。每个方案是 {spellId: 份数}。
     * 用于「失效触发黑洞 ≡ 追加失效触发 + 普通黑洞」这类多卡对单卡的等价关系。
     */
    function pickCheapest(options, owned, guar) {
      var best = options[0], bestCost = Infinity, bestSlots = Infinity;
      options.forEach(function (opt) {
        var c = 0, n = 0;
        Object.keys(opt).forEach(function (id) {
          var need = opt[id];
          n += need;
          var lack = Math.max(0, need - available(id, owned, guar));
          if (lack > 0) c += Score.unitCost(id) * lack;
        });
        if (c < bestCost - 1e-9 || (Math.abs(c - bestCost) < 1e-9 && n < bestSlots)) {
          best = opt; bestCost = c; bestSlots = n;
        }
      });
      return best;
    }

    /**
     * 加「一个失效触发的黑洞」。
     * Wiki：失效触发黑洞在效果上完全等同于「追加失效触发 + 普通黑洞」，两者按获取难度择优。
     */
    function addDeathTrigger(items, owned, guar) {
      var opt = pickCheapest([
        { BLACK_HOLE_DEATH_TRIGGER: 1 },
        { ADD_DEATH_TRIGGER: 1, BLACK_HOLE: 1 }
      ], owned, guar);
      Object.keys(opt).forEach(function (id) { add(items, id, opt[id]); });
      return opt;
    }

    /** 加「一个可作为校准器的失效触发投射物」 */
    function addCalibCarrier(items, owned, guar) {
      var opt = pickCheapest([
        { BLACK_HOLE_DEATH_TRIGGER: 1 },
        { ADD_DEATH_TRIGGER: 1, BLACK_HOLE: 1 },
        { DELAYED_SPELL: 1 }
      ], owned, guar);
      Object.keys(opt).forEach(function (id) { add(items, id, opt[id]); });
      return opt;
    }

    return { make: make, add: add, flatten: flatten, slots: slots, pickAlt: pickAlt,
             pickCheapest: pickCheapest, addDeathTrigger: addDeathTrigger,
             addCalibCarrier: addCalibCarrier };
  })();

  // ---------------------------------------------------------------- 复制链
  var Chain = (function () {
    /**
     * 复制链的辅助法术需求
     *   「追加*触发」的作用：把被复制的多个法术打成一个组（Dn 只复制紧跟其后的一个法术）。
     *   - 单链 + 只复制 1 个法术 → Dn 直接复制该法术，不需要追加触发
     *   - 单链 + 复制多个法术   → 需要 1 个追加触发把它们归组
     *   - 两条链               → 每条链各需要 1 个追加触发
     *   刷新环：需要两条链时必须；需要回绕时必须。
     */
    function extras(chains, copiedSpells, wrap) {
      var n = chains.length;
      var triggers = 0;
      if (n >= 2) triggers = 2;
      else if (n === 1 && copiedSpells >= 2) triggers = 1;
      return {
        triggers: triggers,
        reset: (n >= 2) || !!wrap,
        resetReason: (n >= 2 && wrap) ? '两条链 + 回绕'
                   : (n >= 2 ? '需要两条复制链' : (wrap ? '需要回绕' : ''))
      };
    }

    // 以该条候选实际用到的链数为准。打开多链开关后仍可能搜到单链。
    function hint(dec, ex) {
      if (dec && dec.chains.length > 1) {
        return '双链需核对施法块抽数、禁抽和刷新顺序。若需额外多重施法，清单和槽位尚未计入。';
      }
      return ex && ex.reset ? '含刷新环：' + ex.resetReason : '';
    }

    /** Dn 链文本：D3 → D3 → D2 ⇒ 共 18 份 */
    function note(dec, unit) {
      if (!dec) return '';
      var chains = dec.chains.map(function (c) { return 'D' + c.digits.join('→D'); });
      var body = dec.body ? ' + 本体' : '';
      var txt = (chains.length ? chains.join(' ＋ ') : '无链') + body +
                ' ⇒ 共 ' + dec.total + ' ' + unit;
      if (dec.chains.length && !dec.body) txt += '（不含本体）';
      if (dec.chains.length === 1) txt += ' · 禁抽摆法未列出';
      return txt;
    }

    return { extras: extras, note: note, hint: hint };
  })();

  // ---------------------------------------------------------------- 求解器
  var Solve = (function () {
    var _decCache = new Map();

    function decomposeCached(n, opt) {
      var key = n + '|' + (opt.allowBody !== false ? 1 : 0) + '|' + (opt.maxChains || 2);
      if (!_decCache.has(key)) {
        _decCache.set(key, DN.decompose(n, {
          allowBody: opt.allowBody !== false,
          maxChains: opt.maxChains || 2,
          limit: 4
        }));
      }
      return _decCache.get(key);
    }

    /** 一条或多条链实际要占用的 Dn 法术（同种可重复，如两条链各要一个 D4） */
    function dnNeed(chains) {
      var need = {};
      chains.forEach(function (c) {
        c.digits.forEach(function (d) {
          var id = 'DIVIDE_' + d;
          need[id] = (need[id] || 0) + 1;
        });
      });
      return need;
    }

    /**
     * 相位页求解
     * 注意：Dn 链复制的是「效果」，不是实体。
     *   需要的相位弧度实体恒为 1 个（本体），DN 法术按链上位置各 1 个。
     * @param {object} opt {distance, tolerance, wrap, multiChain, allowBody, maxPhases,
     *                      owned, guaranteed, payload, calibrator, ignoreOptional}
     */
    function phase(opt) {
      opt = opt || {};
      var D = opt.distance;
      var tol = opt.tolerance || 0;
      var wrap = !!opt.wrap;
      var allowBody = opt.allowBody !== false;
      var maxChains = opt.multiChain ? 2 : 1;
      var maxP = opt.maxPhases || CFG.PHASE.maxPhases;
      var owned = opt.owned || {};
      var guar = opt.guaranteed || {};
      var payload = opt.payload || [];
      var swap = payload.indexOf('SWAPPER_PROJECTILE') >= 0;
      var out = [];

      var combos = Phase.combos();
      var reach = Array.from(DN.reachable(maxP, { allowBody: allowBody, maxChains: maxChains, wrap: false }))
        .sort(function (a, b) { return a - b; });

      // 交换鹿只能配「追加失效触发」类载体（定时载体是追加定时触发，不行）
      var usable = combos.filter(function (cb) {
        if (!swap) return true;
        return cb.carrier.kind === 'trigger';
      });

      usable.forEach(function (cb) {
        reach.forEach(function (pPhys) {
          var pEff = wrap ? pPhys * 2 : pPhys;
          var dist = Phase.distance(pEff, cb.jumps);
          var err = Math.abs(dist - D);
          if (err > tol) return;
          var decs = decomposeCached(pPhys, { allowBody: allowBody, maxChains: maxChains });
          if (!decs.length) return;

          decs.forEach(function (dec) {
            var zones = [];
            var optItems = {};
            var arc = Zone.pickAlt(CFG.ARCS, owned, guar);
            if (opt.calibrator) {
              Zone.addCalibCarrier(optItems, owned, guar);
              Zone.add(optItems, arc);
              Zone.add(optItems, 'NOLLA');
            }

            // ---- 额外速度乘数（相位堆太多会把速度乘数压到 0）
            var speedItems = {};
            if (pEff > CFG.PHASE.speedZeroAt) Zone.add(speedItems, 'SPEED', 1);
            if (Object.keys(speedItems).length) {
              zones.push(Zone.make('speed', '额外速度乘数', speedItems, {
                note: pEff > CFG.PHASE.speedZeroAt
                  ? '相位 ' + pEff + ' 份会把速度乘数压到接近 0，必须配加速平衡' : ''
              }));
            }

            // ---- 必需组件（载体 + 限制器）
            var reqItems = {};
            if (cb.carrier.id === 'BLACK_HOLE_DEATH_TRIGGER') {
              Zone.addDeathTrigger(reqItems, owned, guar);
            } else {
              Zone.add(reqItems, cb.carrier.id, 1);
              if (cb.carrier.needTrigger) Zone.add(reqItems, CFG.CARRIER_TRIGGER, 1);
            }
            if (cb.limiter) Zone.add(reqItems, cb.limiter.id, 1);
            var placed = copyLayout(dec, null, 'PHASING_ARC', Zone.pickAlt(CFG.TRIGGERS, owned, guar),
              arc, optItems, opt, cb, reqItems, pEff);
            if (!placed) return;
            zones.unshift(Zone.make('copy', '复制链', placed.items, {
              note: Chain.note(dec, '份相位').replace(' · 禁抽摆法未列出', ''), hint: layoutHint(placed)
            }));
            zones.push(Zone.make('req', '必需组件', reqItems));

            // ---- 载荷（必需：用户可选类型，但选哪种都必需）
            if (payload.length) {
              var payItems = {};
              payload.forEach(function (id) { Zone.add(payItems, id, 1); });
              zones.push(Zone.make('payload', '载荷', payItems));
            }

            // ---- 可选组件（校准器 + 零时）
            if (opt.calibrator) {
              zones.push(Zone.make('optional', '可选组件', optItems, {
                optional: true, note: '校准器（瞄准用，可手动瞄准省掉）'
              }));
            }

            pushSolution(out, {
              page: 'phase', combo: cb, wand: placed.wand, layout: placed, calibrator: !!opt.calibrator, pPhys: pPhys, pEff: pEff,
              dist: dist, error: err, dec: dec, zones: zones,
              wrap: wrap, opt: opt, owned: owned, guar: guar
            });
          });
        });
      });

      // 去重（同一 combo + 同一份数 + 同一链结构）
      var seen = new Set(), uniq = [];
      out.forEach(function (s) {
        var key = s.combo.label + '|' + s.pPhys + '|' +
                  s.dec.chains.map(function (c) { return c.digits.join(''); }).join('+') +
                  (s.dec.body ? '+1' : '');
        if (seen.has(key)) return;
        seen.add(key); uniq.push(s);
      });
      return Score.rank(uniq, opt, uniq.length);
    }

    return { phase: phase, dnNeed: dnNeed, decomposeCached: decomposeCached };
  })();

  function payloadOrder(payload) {
    payload = payload || [];
    if (payload.includes('SWAPPER_PROJECTILE')) {
      return ['BURST_2'].concat(payload.filter(function (id) {
        return id !== 'SWAPPER_PROJECTILE' && id !== 'EXPLODING_DEER';
      }), 'EXPLODING_DEER', 'SWAPPER_PROJECTILE');
    }
    if (payload.includes('CASTER_CAST')) return ['CASTER_CAST', 'TELEPORT_PROJECTILE_CLOSER'];
    if (payload.includes('TRUE_ORBIT')) return ['TRUE_ORBIT', 'ORBIT_LARPA', 'TELEPORT_PROJECTILE_CLOSER'];
    return payload.slice();
  }

  function countsOf(order) {
    var items = {};
    order.forEach(function (id) { Zone.add(items, id); });
    return items;
  }

  // Each multicast spends one draw. Prefer short, already stocked sequences.
  function topUp(extra, opt, reserved) {
    if (extra <= 0) return [];
    var choices = [];
    for (var q = Math.floor(extra / 3); q >= 0; q--) {
      var left = extra - q * 3;
      for (var t = Math.floor(left / 2); t >= 0; t--) {
        var d = left - t * 2;
        var ids = Array(q).fill('BURST_4').concat(Array(t).fill('BURST_3'), Array(d).fill('BURST_2'));
        var items = countsOf(ids), missing = 0;
        if (reserved) Zone.add(items, 'BURST_2');
        if (overMaxPerSpell(items, opt.maxPerSpell)) continue;
        Object.keys(items).forEach(function (id) {
          missing += Math.max(0, items[id] - ((opt.owned || {})[id] || 0));
        });
        choices.push({ids:ids, missing:missing, doubles:d});
      }
    }
    choices.sort(function (a,b) {
      return a.missing-b.missing || a.ids.length-b.ids.length || a.doubles-b.doubles;
    });
    return choices.length ? choices[0].ids : null;
  }

  function copyLayout(dec, p, target, trigger, arc, calib, opt, combo, req, effective) {
    var calibrated = !!opt.calibrator;
    var mult = p && !calibrated ? p.staff : (opt.staffMults || [1])[0];
    var wand = Tentacle.staffOf(mult);
    var spec = dec.fixed, wrap = !!opt.wrap, guard = wrap || !!(spec && dec.total === 61);
    var slime = !!(p && p.slime), chains = dec.chains.length;
    // The carrier takes one draw. Each pass takes one per chain and one for the original.
    var draws = (spec ? spec[0] : 1 + (chains + Number(dec.total > 0)) * (wrap ? 2 : 1)) + Number(slime);
    var initial = calibrated ? (calib.DELAYED_SPELL ? 3 : 1) : wand.draw;
    var payload = payloadOrder(opt.payload), swap = payload[0] === 'BURST_2';
    var bursts = topUp(draws - initial, opt, swap);
    if (!bursts || (calibrated && draws < initial)) return null;
    var tail = [];
    if (spec) tail = spec[1].split(' ');
    else if (dec.total) {
      if (guard) tail.push('IF_END');
      dec.chains.forEach(function (chain) {
        chain.digits.forEach(function (n) { tail.push('DIVIDE_' + n); });
        tail.push(trigger);
      });
      if (!dec.body) tail.push('IF_HP');
      tail.push(target, 'RESET');
    }
    // Excess root draws can repeat a calibrated pair, or apply corrections twice to the same root.
    var overflow = wand.draw > 1 && !guard && tail.includes('RESET');
    var duplicate = overflow && calibrated && p && !opt.stopOverflow;
    var stop = overflow && !duplicate;
    if (stop) tail.splice(tail.length-1, 0, 'DIVIDE_2');
    var prefix = guard ? ['IF_HALF'] : [];
    var order = prefix.slice();
    if (calibrated) {
      order.push('NOLLA', arc);
      order = order.concat(calib.DELAYED_SPELL ? ['DELAYED_SPELL'] :
        calib.BLACK_HOLE ? ['ADD_DEATH_TRIGGER','BLACK_HOLE'] : ['BLACK_HOLE_DEATH_TRIGGER']);
    }
    order = order.concat(bursts);
    if (p) {
      var head = ['TENTACLE_TIMER'].concat(payload);
      // PHASING_ARC multiplies on return. End its recursion before high-speed modifiers.
      for (var h = 0; h < p.cnt[0]; h++) order.push('PHASING_ARC');
      if (slime) order.push('SLIMEBALL');
      else if (p.cnt[0]) order = order.concat(head);
      Tentacle.SPEED.forEach(function (s, i) {
        if (i === 0) return;
        for (var j = 0; j < p.cnt[i]; j++) order.push(s.id);
      });
      if (slime || !p.cnt[0]) order = order.concat(head);
    } else {
      if (effective > CFG.PHASE.speedZeroAt) order.push('SPEED');
      if (combo.limiter) order.push(combo.limiter.id);
      if (req.ADD_DEATH_TRIGGER) order.push('ADD_DEATH_TRIGGER');
      order.push(req.BLACK_HOLE ? 'BLACK_HOLE' : combo.carrier.id);
      order = order.concat(payload);
    }
    var items = countsOf(prefix.concat(bursts,tail));
    if (swap) Zone.add(items, 'BURST_2');
    return {wand:wand, draws:draws, initial:initial, items:items, guard:guard, stop:stop,
      duplicate:!!duplicate, order:order.concat(tail), note:duplicate ?
        '余抽会再施放一组触手与载荷。两组独立计算，法力和次数充足时理论距离相同。第二组缺蓝跳牌可能产生不同落点，可勾选「防止重复施放」。' : ''};
  }

  function layoutHint(layout) {
    return [layout.guard ? '首次条件间隔须放行。' : '', layout.items.IF_HP ? '血量须高于 25%。' : '',
      layout.duplicate ? '余抽会重复施放，请核对法力和次数。' : ''].join('');
  }

  /** 统一收尾：合并 need、评分、槽位、超容 */
  function pushSolution(out, s) {
    var need = Zone.flatten(s.zones);
    if (overMaxPerSpell(need, s.opt.maxPerSpell)) return;
    var slots = Zone.slots(need);
    var cap = s.wand.cap;
    if (slots > cap) return;
    s.need = need;
    s.slots = slots;
    s.staffCap = cap;
    s.overCapacity = slots > cap;
    out.push(s);
  }

  // ---------------------------------------------------------------- 触手页
  var Tentacle = (function () {
    var V1 = 7.92;
    var FLY_V = 1.2;
    // 顺序与 v0.7 一致（clamp 链依赖顺序）
    var SPEED = [
      { id: 'PHASING_ARC', v: 0.33, name: '相位弧度' },
      { id: 'ACCELERATING_SHOT', v: 0.32, name: '逐渐加速' },
      { id: 'HEAVY_SHOT', v: 0.3, name: '沉重一击' },
      { id: 'EXPLOSIVE_PROJECTILE', v: 0.75, name: '易爆的投射物' },
      { id: 'FIZZLE', v: 1.2, name: '闪灭' },
      { id: 'DECELERATING_SHOT', v: 1.68, name: '逐渐减速' },
      { id: 'LIGHT_SHOT', v: 7.5, name: '轻盈一击' },
      { id: 'SPEED', v: 2.5, name: '加速' },
      { id: 'SINEWAVE', v: 2, name: '蛇行' },
      { id: 'CHAOTIC_ARC', v: 2, name: '混乱之路' }
    ];
    var _poolCache = {};

    function clampStep(x, f) {
      var v = x * f;
      if (v < 0) return 0;
      if (v > 20) return 20;
      return v;
    }

    /**
     * α 链
     * @param {number} staffMult 法杖速度倍率；用校准器时传 1（校准器会规避法杖的隐藏倍率）
     */
    function alphaChain(staffMult, slime, cnt) {
      var x = 1;
      if (staffMult && staffMult !== 1) x = clampStep(x, staffMult);
      if (slime) x = clampStep(x, 1.1);
      for (var i = 0; i < SPEED.length; i++) {
        for (var r = 0; r < (cnt[i] || 0); r++) x = clampStep(x, SPEED[i].v);
      }
      return x;
    }

    /**
     * 预计算所有速度修正组合（总个数 ≤ maxMods），按 α 升序
     * @param {number} maxMods
     * @param {boolean} calibrator 用校准器时法杖倍率不参与（两者至多一个）
     * @param {Array<number>} staffMults 允许的法杖倍率
     */
    function pool(maxMods, calibrator, staffMults) {
      var mults = calibrator ? [1] : (staffMults || [1, 1.25, 1.5]);
      var ck = maxMods + '|' + calibrator + '|' + mults.join(',');
      if (_poolCache[ck]) return _poolCache[ck];
      var list = [];
      var cnt = new Array(SPEED.length).fill(0);
      (function walk(idx, left) {
        if (idx === SPEED.length) {
          mults.forEach(function (st) {
            [false, true].forEach(function (sl) {
              if (st === 1 && !sl && cnt.every(function (c) { return c === 0; })) {
                list.push({ alpha: 1, cnt: cnt.slice(), staff: 1, slime: false, mods: 0 });
                return;
              }
              var used = cnt.reduce(function (s, c) { return s + c; }, Number(sl));
              if (used > maxMods) return;
              list.push({ alpha: alphaChain(st, sl, cnt), cnt: cnt.slice(),
                          staff: st, slime: sl, mods: used });
            });
          });
          return;
        }
        for (var c = 0; c <= left; c++) {
          cnt[idx] = c;
          walk(idx + 1, left - c);
        }
        cnt[idx] = 0;
      })(0, maxMods);
      list.sort(function (a, b) { return a.alpha - b.alpha; });
      _poolCache[ck] = list;
      return list;
    }

    function staffOf(mult) {
      for (var i = 0; i < CFG.STAFFS.length; i++) {
        if (CFG.STAFFS[i].mult === mult) return CFG.STAFFS[i];
      }
      return CFG.STAFFS[0];
    }

    // 每行给出不含黏液球的触手块抽数及载荷之后的槽序。61 的条件起点在整杖首格。
    // 详见 scripts/analysis/verify_dn_templates.js。多重卡自己也占一抽。
    var fixed = {
      32: [4, 'DIVIDE_10 DIVIDE_3 ADD_TRIGGER ADD_TRIGGER FLY_UPWARDS ADD_TRIGGER'],
      33: [5, 'TAU ADD_TRIGGER DIVIDE_10 TAU ADD_TRIGGER FLY_UPWARDS ADD_TRIGGER'],
      36: [6, 'TAU TAU ADD_TRIGGER DIVIDE_10 TAU ADD_TRIGGER FLY_UPWARDS ADD_TRIGGER'],
      37: [3, 'TAU TAU DIVIDE_3 DIVIDE_4 ADD_TRIGGER FLY_UPWARDS ADD_TRIGGER'],
      45: [5, 'DIVIDE_10 DIVIDE_4 ADD_TRIGGER ADD_TRIGGER TAU ADD_TRIGGER FLY_UPWARDS TAU'],
      46: [4, 'TAU ADD_TRIGGER DIVIDE_4 DIVIDE_10 ADD_TRIGGER FLY_UPWARDS ADD_TRIGGER'],
      61: [6, 'ADD_TRIGGER IF_END DIVIDE_10 DIVIDE_3 ADD_TRIGGER IF_HP FLY_UPWARDS RESET']
    };
    /**
     * 触手页求解
     *   d = 7.92 × 1.2^n × α
     *   上/下飞对触手完全等价（触手不受方向影响）
     */
    function solve(opt) {
      opt = opt || {};
      var D = opt.distance;
      var tol = opt.tolerance || 0;
      var Nmax = opt.maxUpDown != null ? opt.maxUpDown : 100;
      var maxMods = opt.maxSpeedMods != null ? opt.maxSpeedMods : 4;
      var wrap = !!opt.wrap;
      var calibrator = !!opt.calibrator;
      var owned = opt.owned || {};
      var guar = opt.guaranteed || {};
      var payload = opt.payload || [];
      var maxChains = opt.multiChain ? 2 : 1;
      var flyId = Zone.pickAlt(CFG.FLY, owned, guar);
      var canPlace = calibrator && !wrap && payload.length === 2 &&
        CFG.PAYLOADS.grab.every(function (id) { return payload.indexOf(id) >= 0; });
      var arc = Zone.pickAlt(CFG.ARCS, owned, guar);
      var trigger = Zone.pickAlt(CFG.TRIGGERS, owned, guar);
      var out = [];

      var list = pool(maxMods, calibrator, opt.staffMults);
      var LN12 = Math.log(FLY_V);

      // 以 α 为主轴：对每个 α 反解 n，避免「n 取整数导致 α 无解」
      for (var pi = 0; pi < list.length; pi++) {
        var p = list[pi];
        var ideal = Math.log(D / (V1 * p.alpha)) / LN12;
        if (!isFinite(ideal) || ideal < -0.5) continue;

        var cands;
        if (wrap) {
          var half = ideal / 2;
          cands = [Math.floor(half), Math.ceil(half)];
        } else {
          cands = [Math.floor(ideal), Math.ceil(ideal)];
        }
        var seenN = {};
        for (var ci = 0; ci < cands.length; ci++) {
          var nPhys = cands[ci];
          if (nPhys < 0 || nPhys > Nmax) continue;
          var nEff = wrap ? nPhys * 2 : nPhys;
          if (nEff > 1601) continue;
          if (seenN[nPhys]) continue;
          seenN[nPhys] = 1;

          var base = V1 * Math.pow(FLY_V, nEff);
          var d = base * p.alpha;
          var err = Math.abs(d - D);
          if (err > tol) continue;

          var decs = (nPhys > 0)
            ? Solve.decomposeCached(nPhys, { allowBody: opt.allowBody !== false, maxChains: maxChains })
            : [{ chains: [], body: false, total: 0 }];
          if (canPlace && opt.fixedTemplates && opt.allowBody !== false && fixed[nPhys]) {
            // 不修改数学分解缓存。模板本体及禁抽方式由具体槽序决定。
            decs = decs.concat({ chains: [], total: nPhys, fixed: fixed[nPhys] });
          }
          if (!decs.length) continue;

          for (var di = 0; di < decs.length; di++) {
            var dec = decs[di];
            var zones = [];
            var optItems = {};
            if (calibrator) {
              if (dec.fixed) Zone.addDeathTrigger(optItems, owned, guar);
              else Zone.addCalibCarrier(optItems, owned, guar);
              Zone.add(optItems, arc);
              Zone.add(optItems, 'NOLLA');
            }
            var placed = copyLayout(dec, p, flyId, trigger, arc, optItems, opt);
            if (!placed) continue;
            zones.push(Zone.make('copy', '复制链', placed.items, {
              note: dec.fixed ? '固定模板 · ' + nPhys + ' 份上飞' :
                Chain.note(dec, '份上/下飞').replace(' · 禁抽摆法未列出', ''),
              hint: layoutHint(placed)
            }));

            // ---- 额外速度乘数
            var speedItems = {};
            for (var si = 0; si < SPEED.length; si++) {
              if (p.cnt[si]) Zone.add(speedItems, SPEED[si].id, p.cnt[si]);
            }
            if (p.slime) Zone.add(speedItems, 'SLIMEBALL', 1);
            if (Object.keys(speedItems).length) {
              zones.push(Zone.make('speed', '额外速度乘数', speedItems));
            }

            // ---- 必需组件（载体 + 回绕用的条件法术）
            var reqItems = {};
            Zone.add(reqItems, 'TENTACLE_TIMER', 1);
            zones.push(Zone.make('req', '必需组件', reqItems));

            // ---- 载荷（必需：用户可选类型，但选哪种都必需）
            if (payload.length) {
              var payItems = {};
              payload.forEach(function (id) { Zone.add(payItems, id, 1); });
              zones.push(Zone.make('payload', '载荷', payItems));
            }

            // ---- 可选组件（校准器 + 零时）
            if (Object.keys(optItems).length) {
              zones.push(Zone.make('optional', '可选组件', optItems, {
                optional: true,
                note: '校准器：失效触发投射物 + 瞄准修正（让触手继承方向，并规避法杖隐藏倍率）'
              }));
            }

            var sol = {
              page: 'tentacle', nPhys: nPhys, nEff: nEff, alpha: p.alpha,
              staffMult: p.staff, staff: calibrator ? null : staffOf(p.staff),
              slime: p.slime, cnt: p.cnt.slice(),
              dist: d, error: err, dec: dec, zones: zones,
              calibrator: calibrator, wrap: wrap, opt: opt, layout: placed, wand: placed.wand,
              owned: owned, guar: guar
            };
            pushSolution(out, sol);
          }
        }
      }

      var uniq = dedupe(out);
      return Score.rank(uniq, opt, opt.limit || 2000);
    }

    return { solve: solve, pool: pool, alphaChain: alphaChain,
             SPEED: SPEED, V1: V1, staffOf: staffOf };
  })();

  // ---------------------------------------------------------------- 黑闪页
  var BlackFlash = (function () {
    var SPEED = [
      { id: 'HEAVY_SHOT', v: 0.3, name: '沉重一击' },
      { id: 'ACCELERATING_SHOT', v: 0.32, name: '逐渐加速', grad: true },
      { id: 'EXPLOSIVE_PROJECTILE', v: 0.75, name: '易爆的投射物' },
      { id: 'SPEED', v: 2.5, name: '加速' },
      { id: 'LIGHT_SHOT', v: 7.5, name: '轻盈一击' }
    ];
    var TIME = [
      { id: 'LIFETIME', delta: 75, name: '延长存在时间' },
      { id: 'ZERO_DAMAGE', delta: 280, name: '无害化' },
      { id: 'LIFETIME_DOWN', delta: -42, name: '缩减存在时间' }
    ];
    var CARRIERS = {
      bh: { key: 'bh', id: 'BLACK_HOLE', name: '黑洞', v0: 2 / 3, xi: -0.2,
            baseT: 120, tvar: 7, vmax: 1000 / 60 },
      lt: { key: 'lt', id: 'LIGHTNING', name: '闪电弹', v0: 90, xi: 0.55,
            baseT: 1, tvar: 0, vmax: 1024 }
    };

    function clampStep(x, f) {
      var v = x * f;
      if (v < 0) return 0;
      if (v > 20) return 20;
      return v;
    }

    function alphaChain(staff, slime, cnt) {
      var x = 1;
      if (staff && staff !== 1) x = clampStep(x, staff);
      if (slime) x = clampStep(x, 1.1);
      for (var i = 0; i < SPEED.length; i++) {
        for (var r = 0; r < (cnt[i] || 0); r++) x = clampStep(x, SPEED[i].v);
      }
      return x;
    }

    /** v0.7 bfDist 的闭式距离（含 q>1 满速分段） */
    function dist(car, v0eff, nGrad, T) {
      if (T <= 0) return 0;
      var q0 = 1 - car.xi / 60;
      var v1 = Math.min(v0eff * q0, car.vmax);
      if (T === 1) return v1;
      var q = 1 - (car.xi - 3 * nGrad) / 60;
      if (q === 1) return v1 * T;
      if (q < 1) return v1 + v1 * q * (1 - Math.pow(q, T - 1)) / (1 - q);
      if (v1 >= car.vmax) return v1 + (T - 1) * car.vmax;
      var A = Math.ceil(Math.log(car.vmax / v1) / Math.log(q));
      if (A <= 1) return v1 + (T - 1) * car.vmax;
      if (T >= A + 1) {
        return v1 + v1 * q * (1 - Math.pow(q, A - 1)) / (1 - q) + (T - A) * car.vmax;
      }
      return v1 + v1 * q * (1 - Math.pow(q, T - 1)) / (1 - q);
    }

    /** 枚举单个载体的修正组合 */
    function enumCarrier(car, opt) {
      var plans = [];
      var cnt = new Array(SPEED.length + TIME.length).fill(0);
      var maxSpeed = opt.maxSpeedMods != null ? opt.maxSpeedMods : 4;
      var maxTotal = opt.maxCorrections != null ? opt.maxCorrections : 6;
      // 闪电弹在黑洞的失效触发块内，杖速只作用于外层黑洞。
      var staffs = car.key === 'lt' ? [1] : Array.from(new Set(opt.staffs || [1, 1.25, 1.5]));
      var slimes = [false, true];

      (function walk(idx, left, usedSpeed) {
        if (idx === SPEED.length + TIME.length) {
          staffs.forEach(function (st) {
            slimes.forEach(function (sl) {
              var corr = cnt.reduce(function (s, c) { return s + c; }, Number(sl));
              if (sl && (usedSpeed >= maxSpeed || corr > maxTotal)) return;
              var harmIdx = SPEED.length + 1;
              var T = car.baseT + 75 * cnt[SPEED.length] +
                      (car.key === 'lt' ? 281 : 280) * cnt[harmIdx] - 42 * cnt[SPEED.length + 2];
              if (T < 1) return;
              // 闪电弹飞行时间过长会因重力严重下垂 → 只保留时间修正 ≤ +75f（最多一个蓝表）
              if (car.key === 'lt' && opt.limitLtSag !== false &&
                  (T - car.baseT) > CFG.LT_MAX_TIME_UP) return;
              var alpha = alphaChain(st, sl, cnt);
              var v0eff = car.v0 * alpha;
              var nGrad = cnt[1];
              var d = dist(car, v0eff, nGrad, T);

              var p = { carrier: car, cnt: cnt.slice(), staff: st, slime: sl, speedCards: usedSpeed + Number(sl),
                        T: T, alpha: alpha, v0eff: v0eff, d: d, corr: corr,
                        nGrad: nGrad, tvar: car.tvar };
              if (car.tvar > 0) {
                p.dLo = dist(car, v0eff, nGrad, T - car.tvar);
                p.dHi = dist(car, v0eff, nGrad, T + car.tvar);
              }
              plans.push(p);
            });
          });
          return;
        }
        var isSpeed = idx < SPEED.length;
        for (var c = 0; c <= left; c++) {
          if (isSpeed && usedSpeed + c > maxSpeed) break;
          cnt[idx] = c;
          walk(idx + 1, left - c, usedSpeed + (isSpeed ? c : 0));
        }
        cnt[idx] = 0;
      })(0, maxTotal, 0);
      plans.sort(function (a, b) { return a.d - b.d; });
      return plans;
    }

    // Seven illustrated UBK configurations and two separately labelled variants.
    // Per block: speed before staff, accelerating shots and lifetime delta.
    // Optional sixth field is the extra mana per cast measured with a zero-use placeholder.
    var templates = [
      ['UBK NG ①', 1.5, 'IF_HALF BLACK_HOLE_DEATH_TRIGGER BURST_3 ADD_DEATH_TRIGGER LIGHTNING PAY IF_END LIFETIME ADD_TRIGGER ACCELERATING_SHOT LINE_ARC RESET',
        [0.1024,2,75,0.1024,2,75], 'BURST_2 BLOODLUST EXPLODING_DEER SWAPPER_PROJECTILE'],
      ['UBK NG ②', 1.5, 'ADD_TRIGGER SPEED KANTELE_A ADD_TIMER IF_HALF LIFETIME LINE_ARC BLOOD_MAGIC BLACK_HOLE_DEATH_TRIGGER BURST_4 ADD_DEATH_TRIGGER LIGHTNING PAY IF_END RESET',
        [6.25,0,300,6.25,0,75], 'BURST_2 BLOODLUST SWAPPER_PROJECTILE EXPLODING_DEER', 100],
      ['UBK NG ③', 1.5, 'IF_HALF BLACK_HOLE_DEATH_TRIGGER BURST_2 ADD_DEATH_TRIGGER LIGHTNING PAY ADD_TRIGGER LIFETIME ACCELERATING_SHOT IF_END LINE_ARC SPEED RESET',
        [2,1,75,0.8,1,75], 'BURST_2 BLOODLUST EXPLODING_DEER SWAPPER_PROJECTILE'],
      ['UBK NG+ ①', 1.25, 'BURST_2 ADD_TIMER SPEED LINE_ARC IF_HALF LIFETIME BLOOD_MAGIC BLACK_HOLE_DEATH_TRIGGER BURST_4 ADD_DEATH_TRIGGER LIGHTNING PAY IF_END RESET',
        [6.25,0,150,6.25,0,75], 'BLOODLUST BURST_2 EXPLODING_DEER SWAPPER_PROJECTILE', 100],
      ['UBK NG+ ②', 1.5, 'IF_HALF ACCELERATING_SHOT BLACK_HOLE_DEATH_TRIGGER BURST_3 ADD_DEATH_TRIGGER LIGHTNING PAY ADD_TRIGGER SPEED IF_END BLOOD_MAGIC LINE_ARC LIFETIME RESET',
        [0.32,1,75,6.25,0,75], 'BURST_2 BLOODLUST EXPLODING_DEER SWAPPER_PROJECTILE', 200],
      ['UBK NG+ ③', 1.5, 'IF_HALF BLACK_HOLE_DEATH_TRIGGER BURST_3 ADD_DEATH_TRIGGER LIGHTNING PAY EXPLOSIVE_PROJECTILE IF_END LINE_ARC LIFETIME ADD_TRIGGER ACCELERATING_SHOT RESET',
        [0.1024,2,75,0.0768,2,75], 'BLOODLUST BURST_2 SWAPPER_PROJECTILE EXPLODING_DEER'],
      ['UBK NG+ ④', 1.5, 'IF_HALF BLACK_HOLE_DEATH_TRIGGER BURST_4 HEAVY_SHOT ADD_DEATH_TRIGGER LIGHTNING PAY ADD_TRIGGER IF_END ADD_TIMER ACCELERATING_SHOT HORIZONTAL_ARC BLOOD_MAGIC LIFETIME RESET',
        [0.1024,2,75,0.0098304,3,75], 'BLOODLUST BURST_2 EXPLODING_DEER SWAPPER_PROJECTILE', 200],
      ['衍生 NG · 双渐', 1.5, 'IF_HALF BLACK_HOLE_DEATH_TRIGGER BURST_2 ADD_DEATH_TRIGGER LIGHTNING PAY ADD_TRIGGER LIFETIME SPEED IF_END LINE_ARC ACCELERATING_SHOT RESET',
        [0.256,2,75,0.8,1,75], 'BURST_2 BLOODLUST EXPLODING_DEER SWAPPER_PROJECTILE'],
      ['衍生 NG+ · 蓝拳', 1.5, 'IF_HALF LIGHT_SHOT BLACK_HOLE_DEATH_TRIGGER BURST_3 ADD_DEATH_TRIGGER LIGHTNING PAY ADD_TRIGGER SPEED IF_END BLOOD_MAGIC LINE_ARC LIFETIME RESET',
        [7.5,0,75,6.25,0,75], 'BURST_2 BLOODLUST EXPLODING_DEER SWAPPER_PROJECTILE', 200]
    ];

    // The article also lists both one-draw wands for NG+ ②. Supply a second root draw for the refresh.
    [1, 1.25].forEach(function (mult) {
      var source = templates[4];
      templates.push([source[0] + ' · 补抽', mult, 'BURST_2 ' + source[2], source[3], source[4], source[5]]);
    });

    function effect(car, staff, tuple, i) {
      var T = car.baseT + tuple[i+2], v = car.v0 * staff * tuple[i], grad = tuple[i+1];
      return {carrier:car, staff:staff, T:T, nGrad:grad, alpha:staff*tuple[i], v0eff:v,
        d:dist(car,v,grad,T), dLo:dist(car,v,grad,T-car.tvar), dHi:dist(car,v,grad,T+car.tvar)};
    }

    // Limits count physical speed and lifetime cards in the entire wand, including payloads.
    function correctionCounts(items) {
      var speed = SPEED.reduce(function (n,x) { return n+(items[x.id]||0); },items.SLIMEBALL||0);
      return {speed:speed, total:TIME.reduce(function (n,x) { return n+(items[x.id]||0); },speed)};
    }

    function fitsCorrections(opt, speed, total) {
      return speed <= (opt.maxSpeedMods == null ? 4 : opt.maxSpeedMods) &&
             total <= (opt.maxCorrections == null ? 6 : opt.maxCorrections);
    }

    // MU reads all modifier cards in deck order. Extra outer cards are then drawn
    // once more. ALPHA must see the arc first in discarded, before LIGHTNING.
    function addShared(best, opt, bhMin, inner, arc) {
      var mods = SPEED.concat(TIME), owned = opt.owned || {}, guar = opt.guaranteed || {};
      var pay = ['BURST_2','ALPHA','EXPLODING_DEER','SWAPPER_PROJECTILE'];
      var staffs = Array.from(new Set(opt.staffs || [1,1.25,1.5])).map(Tentacle.staffOf);
      var extra = [], counts = new Array(mods.length).fill(0);
      var target = opt.distance, tol = opt.tolerance || 0;
      inner.forEach(function (b) {
        if (b.slime || !b.corr || b.d + bhMin > target + tol) return;
        if (opt.maxPerSpell && b.cnt.some(function (n) { return n > opt.maxPerSpell; })) return;
        function tryOuter(start, extraSpeed, extraTime, extraGrad) {
          var T = CARRIERS.bh.baseT + b.T - 1 - b.cnt[6] + 2*extraTime;
          var grad = b.nGrad + 2*extraGrad;
          if (T > 0) staffs.forEach(function (staff) {
            if (!staff || (staff.draw === 1 && opt.maxPerSpell === 1)) return;
            var v = staff.mult;
            // Do not reorder multipliers across the speed cap.
            for (var j = 0; j < extraSpeed; j++) v = clampStep(v, mods[extra[j]].v);
            for (var k = 0; k < SPEED.length; k++) {
              for (var n = 0; n < b.cnt[k]; n++) v = clampStep(v, SPEED[k].v);
            }
            for (j = 0; j < extraSpeed; j++) v = clampStep(v, mods[extra[j]].v);
            var car = CARRIERS.bh, speed = car.v0*v, d = dist(car,speed,grad,T);
            var error = Math.abs(d+b.d-target);
            if (d < bhMin || error > tol) return;
            var mult = staff.draw > 1;
            var outer = [mult ? 'IF_HALF' : 'BURST_2','MU'].concat(
              extra.map(function (i) { return mods[i].id; }), 'BLACK_HOLE_DEATH_TRIGGER');
            var ltOrder = [];
            mods.forEach(function (m,i) {
              for (var n = 0; n < b.cnt[i]; n++) ltOrder.push(m.id);
            });
            ltOrder.push('ADD_DEATH_TRIGGER',arc,'LIGHTNING');
            var tail = mult ? ['IF_END','RESET'] : ['RESET'];
            var order = outer.concat(ltOrder,pay,tail), need = countsOf(order);
            if (order.length > staff.cap || overMaxPerSpell(need,opt.maxPerSpell)) return;
            var a = {carrier:car,staff:staff.mult,T:T,nGrad:grad,alpha:v,v0eff:speed,d:d,
              cnt:b.cnt.map(function (n,i) { return n+2*counts[i]; }),
              dLo:dist(car,speed,grad,T-car.tvar),dHi:dist(car,speed,grad,T+car.tvar)};
            best.push({share:true,bh:a,lt:b,dist:d+b.d,error:error,owned:owned,guar:guar,need:need,
              zones:[Zone.make('bh','黑洞与复用',countsOf(outer),{note:'M 复制全部修正。' +
                (extra.length ? 'M 与定时黑洞之间的修正生效两次。' : '')}),
                Zone.make('lt','闪电弹修正',countsOf(ltOrder),{note:'追加失效与闪电弹之间只放轨迹修正，供 A 调用。'}),
                Zone.make('payload','交换鹿',countsOf(pay),{note:'A 提供伤害修正。A、M 与陶同源，均按常备计。'}),
                Zone.make('guard','结束预载',countsOf(tail))],
              layout:{order:order,guard:mult,note:'必须用定时黑洞。不要在前面加入其他追加触发或会提前弃牌的法术。'}});
          });
          // Search the shared family plus up to two physical outer-only modifiers.
          if (extra.length === 2) return;
          for (var i=start; i<mods.length; i++) {
            if (opt.maxPerSpell && counts[i]+b.cnt[i] >= opt.maxPerSpell) continue;
            var ns = extraSpeed + Number(i<SPEED.length);
            if (!fitsCorrections(opt,b.speedCards+ns,b.corr+extra.length+1)) continue;
            extra.push(i); counts[i]++;
            tryOuter(i,ns,extraTime+(mods[i].delta||0),extraGrad+Number(!!mods[i].grad));
            counts[i]--; extra.pop();
          }
        }
        tryOuter(0,0,0,0);
      });
    }

    function blackFlashPayload(payload) {
      if (payload.includes('TRUE_ORBIT')) {
        return ['TRUE_ORBIT','ORBIT_LARPA','HEAVY_SHOT','TELEPORT_PROJECTILE_CLOSER'];
      }
      return payloadOrder(payload);
    }

    function addTemplates(best, opt, bhMin, payload) {
      if (!opt.classic || !payload.length) return;
      templates.forEach(function (row) {
        var staff = Tentacle.staffOf(row[1]);
        if (opt.staffs && !opt.staffs.includes(staff.mult)) return;
        var a = effect(CARRIERS.bh, staff.mult, row[3], 0), b = effect(CARRIERS.lt, 1, row[3], 3);
        var distance = a.d+b.d, error = Math.abs(distance-opt.distance);
        if (error > (opt.tolerance||0) || a.d < bhMin ||
            (opt.limitLtSag !== false && b.T-b.carrier.baseT > CFG.LT_MAX_TIME_UP)) return;
        var swap = payload.includes('SWAPPER_PROJECTILE');
        var pay = swap ? row[4].split(' ') : blackFlashPayload(payload);
        var pattern = row[2];
        if (row[0].startsWith('衍生')) {
          pattern = pattern.replace('LINE_ARC', Zone.pickAlt(CFG.ARCS,opt.owned||{},opt.guaranteed||{}));
          if (opt.maxPerSpell !== 1 && Zone.addDeathTrigger({},opt.owned||{},opt.guaranteed||{}).BLACK_HOLE)
            pattern = pattern.replace('BLACK_HOLE_DEATH_TRIGGER','ADD_DEATH_TRIGGER BLACK_HOLE');
        }
        function addPattern(text, exhausted) {
          var parts = text.split(' PAY '), before = parts[0].split(' '), after = parts[1].split(' ');
          var order = before.concat(pay, after), items = countsOf(before.concat(after));
          var need = countsOf(order), corrections = correctionCounts(need);
          if (!fitsCorrections(opt, corrections.speed, corrections.total)) return;
          if (order.length > staff.cap || overMaxPerSpell(need,opt.maxPerSpell)) return;
          best.push({classic:row[0],bh:a,lt:b,dist:distance,error:error,owned:opt.owned||{},guar:opt.guaranteed||{},
            need:need, zones:[Zone.make('template','模板实卡',items),
              Zone.make('payload','载荷',countsOf(pay))],
            layout:{order:order,exhausted:exhausted,spentManaDelta:row[5],guard:true,note:'黑洞寿命波动下，模型总距离约 ' +
              Math.round(a.dLo+b.d) + '–' + Math.round(a.dHi+b.d) + ' px。'}});
        }
        addPattern(pattern, null);
        if (pattern.includes('BLOOD_MAGIC')) addPattern(pattern.replace('BLOOD_MAGIC','HEAL_BULLET'), 'HEAL_BULLET');
      });
    }

    /**
     * 黑闪页求解：黑洞 + 闪电弹 双载体，距离之和逼近目标
     *   闪电弹必须带轨迹约束，黑洞也可使用原生失效触发。
     */
    function solve(opt) {
      opt = opt || {};
      var D = opt.distance;
      var tol = opt.tolerance || 0;
      var owned = opt.owned || {};
      var guar = opt.guaranteed || {};
      var payload = opt.payload || CFG.PAYLOADS.swap.concat('BLOODLUST');
      if (payload.includes('CASTER_CAST') ||
          (payload.includes('TELEPORT_PROJECTILE_CLOSER') && !payload.includes('TRUE_ORBIT'))) return [];
      if (payload.includes('SWAPPER_PROJECTILE') && !payload.some(function (id) { return CFG.DAMAGE_MODS.includes(id); }))
        payload = payload.concat('BLOODLUST');
      var bhMin = opt.bhMinDist != null ? opt.bhMinDist : CFG.BH_MIN_DIST;
      var bh = opt.classic === 'only' ? [] : enumCarrier(CARRIERS.bh, opt);
      var lt = enumCarrier(CARRIERS.lt, opt);
      var ltD = lt.map(function (p) { return p.d; });

      var cap = opt.limit || 3000;
      var best = [], cache = new Map(), last = null;
      var compare = opt.sortMode === 'error' ? Score.byError : Score.byWeight;
      var mods = SPEED.concat(TIME);
      var fixed = { LIGHTNING: 1, ADD_DEATH_TRIGGER: 1 };
      var nativeHole = opt.maxPerSpell === 1 || !!owned.BLACK_HOLE_DEATH_TRIGGER;
      if (nativeHole) Zone.add(fixed, 'BLACK_HOLE_DEATH_TRIGGER');
      else { Zone.add(fixed, 'BLACK_HOLE'); Zone.add(fixed, CFG.CARRIER_TRIGGER); }
      var payOrder = blackFlashPayload(payload);
      var arc = Zone.pickAlt(CFG.ARCS.filter(function (id) { return !payOrder.includes(id); }), owned, guar);
      Zone.add(fixed, arc);
      payOrder.forEach(function (id) { Zone.add(fixed, id, 1); });
      var fixedCorr = correctionCounts(fixed), fixedSlots = Zone.slots(fixed);
      if (overMaxPerSpell(fixed, opt.maxPerSpell)) bh = [];

      // 每批与已有前 K 合并，稳定排序保持同分候选的遍历顺序。
      function flush() {
        best.sort(compare);
        if (best.length >= cap) {
          best.length = cap;
          last = best[cap-1];
        }
      }

      function addPair(a, b, total, err) {
        if (last && opt.sortMode === 'error' && err > last.error) return;
        if (!fitsCorrections(opt, a.speedCards + b.speedCards + fixedCorr.speed,
            a.corr + b.corr + fixedCorr.total)) return;
        var slime = Number(a.slime) + Number(b.slime);
        var counts = [], key;
        for (var k = 0; k < mods.length; k++) {
          var n = a.cnt[k] + b.cnt[k];
          if (opt.maxPerSpell && n + (fixed[mods[k].id] || 0) > opt.maxPerSpell) return;
          counts.push(n);
        }
        if (opt.maxPerSpell && slime + (fixed.SLIMEBALL || 0) > opt.maxPerSpell) return;
        var doubles = Number(a.slime && a.staff !== 1.5) + Number(b.slime);
        if (opt.maxPerSpell && doubles + (fixed.BURST_2 || 0) > opt.maxPerSpell) return;
        if (fixedSlots + a.corr + b.corr + doubles > CFG.STAFF_CAP[a.staff]) return;
        key = counts.join(',') + '|' + slime + '|' + doubles;
        var entry = cache.get(key);
        if (entry === undefined) {
          var need = Object.assign({}, fixed);
          for (k = 0; k < mods.length; k++) if (counts[k]) Zone.add(need, mods[k].id, counts[k]);
          if (slime) Zone.add(need, 'SLIMEBALL', slime);
          if (doubles) Zone.add(need, 'BURST_2', doubles);
          var score = Score.rankKey(need, opt, last ? last.score.sum : Infinity);
          // 第 K 名的分数只会变好，按下界排除的清单无需重新评估。
          entry = score ? { need:need, score:score } : null;
          if (cache.size >= 32768) cache.clear();
          cache.set(key, entry);
        }
        if (!entry) return;
        var s = { bh:a, lt:b, dist:total, error:err, need:entry.need, score:entry.score, owned:owned, guar:guar };
        if (last && compare(s, last) >= 0) return;
        best.push(s);
        if (best.length >= (last ? cap + 1024 : cap)) flush();
      }

      for (var i = 0; i < bh.length; i++) {
        var a = bh[i];
        if (bhMin && a.d < bhMin) continue;          // 黑洞必须飞出加载区
        var need = D - a.d;
        if (need < -tol) break;
        var lo = lowerBound(ltD, need - tol);
        for (var j = lo; j < lt.length && ltD[j] <= need + tol; j++) {
          var b = lt[j];
          var total = a.d + b.d;
          var err = Math.abs(total - D);
          if (err > tol) continue;

          addPair(a, b, total, err);
        }
      }
      flush();
      addTemplates(best, opt, bhMin, payload);
      if (opt.share && opt.classic !== 'only' && payload.includes('SWAPPER_PROJECTILE')) {
        addShared(best, opt, bhMin, lt, arc);
      }
      function carrierOrder(x) {
        var ids = [];
        if (x.slime) {
          if (x.staff !== 1.5) ids.push('BURST_2');
          ids.push('SLIMEBALL');
        }
        mods.forEach(function (f,i) {
          for (var j = 0; j < x.cnt[i]; j++) ids.push(f.id);
        });
        if (nativeHole && x.carrier.key === 'bh') return ids.concat('BLACK_HOLE_DEATH_TRIGGER');
        if (x.carrier.key === 'lt') return ids.concat(CFG.CARRIER_TRIGGER, arc, x.carrier.id);
        return ids.concat(CFG.CARRIER_TRIGGER, x.carrier.id);
      }
      best.forEach(function (s) {
        s.page = 'blackflash';
        s.corrections = correctionCounts(s.need);
        s.opt = opt;
        s.rangeLo = s.bh.dLo + s.lt.d;
        s.rangeHi = s.bh.dHi + s.lt.d;
        s.staffMult = s.bh.staff;
        s.staff = Tentacle.staffOf(s.staffMult);
        s.wand = s.staff;
        s.slots = Zone.slots(s.need);
        s.staffCap = s.staff ? s.staff.cap : 26;
        s.overCapacity = s.slots > s.staffCap;
        if (s.classic || s.share) return;
        var outer = carrierOrder(s.bh), inner = carrierOrder(s.lt);
        s.layout = {order:outer.concat(inner, payOrder)};
        s.zones = [
          Zone.make('bh', '必需 · 黑洞修正', countsOf(outer),
            { note: bhMin ? '黑洞先把载荷送出加载区（≥ ' + bhMin + ' px）' : '' }),
          Zone.make('lt', '必需 · 闪电弹修正', countsOf(inner),
            { note: '用线性弧或水平轨迹抑制闪电弹下垂。内层不受杖速影响。' })
        ];
        if (payload.length) {
          var pItems = countsOf(payOrder);
          s.zones.push(Zone.make('payload', '载荷', pItems));
        }
      });
      // The top-K cap applies to direct enumeration. Keep every matching template in its actual score order.
      return Score.rank(best, opt, best.length);
    }

    return { solve: solve, dist: dist, alphaChain: alphaChain,
             enumCarrier: enumCarrier, SPEED: SPEED, TIME: TIME, CARRIERS: CARRIERS };
  })();

  // ---------------------------------------------------------------- 结果格式化
  var Format = (function () {
    function isDn(id) { return /^DIVIDE_\d+$/.test(id); }

    /** 分区 → 带缺口信息的条目 */
    function blocks(sol, owned, guar) {
      owned = owned || {}; guar = guar || {};
      var remaining = Object.assign({}, owned);
      Object.keys(guar).forEach(function (id) { remaining[id] = available(id, owned, guar); });
      return (sol.zones || []).map(function (z) {
        var items = Object.keys(z.items).map(function (id) {
          var n = z.items[id];
          var o = Math.min(n, remaining[id] || 0);
          remaining[id] = (remaining[id] || 0) - o;
          var lack = Math.max(0, n - o);
          return {
            id: id, need: n, owned: o, lack: lack, noName: true,
            optional: !!z.optional || !!CFG.OPTIONAL_IDS[id],
            label: lack > 0 ? ('缺 ' + lack + '（有 ' + o + ' / 需 ' + n + '）')
                            : ('有 ' + o + ' / ' + n)
          };
        });
        // 只把 Dn 提到最前，其余保持求解器给的顺序（载体 → 触发 → 限制器 → 修正）
        items.sort(function (a, b) {
          if (isDn(a.id) !== isDn(b.id)) return isDn(a.id) ? -1 : 1;
          return 0;
        });
        return { key: z.key, label: z.label, items: items,
                 note: z.note, hint: z.hint, optional: z.optional,
                 staff: z.staff };
      });
    }

    return { blocks: blocks, isDn: isDn };
  })();

  // ---------------------------------------------------------------- 工具
  function lowerBound(arr, x) {
    var lo = 0, hi = arr.length;
    while (lo < hi) {
      var mid = (lo + hi) >> 1;
      if (arr[mid] < x) lo = mid + 1; else hi = mid;
    }
    return lo;
  }

  /** 单个法术的所需数量是否超过上限 */
  function overMaxPerSpell(need, maxPerSpell) {
    if (!maxPerSpell) return false;
    for (var k in need) {
      if (Object.prototype.hasOwnProperty.call(need, k) && !/^DIVIDE_/.test(k) && need[k] > maxPerSpell) return true;
    }
    return false;
  }


  /* ==========================================================================
   * Plan —— 用相同的区域产出与库存规则对照三种固定优先顺序和精确分配。
   * 圣山含眼睛房间。繁茂以上区为基准，下区可补足缺口。地狱无需跨界。
   * ========================================================================== */
  var Plan = (function () {
    var ZONES = ['holy', 'fungi', 'hell'];
    var ZONE_CN = { holy: '圣山', fungi: '繁茂', hell: '地狱' };
    var ZONE_EN = { holy: 'holy', fungi: 'fungi', hell: 'hell' };

    // 单轮权重直接从 CFG.ZONES 取（随玩家模式变化）
    function sess(z) {
      var found = null;
      CFG.ZONES.forEach(function (x) { if (x.key === z) found = x; });
      return found;
    }

    // 每轮抽取数
    var HOLY_SPELL_LEVELS = [0, 1, 2, 2, 3, 4];   // 法术店 max_level
    var HOLY_WAND_LEVELS  = [0, 0, 1, 1, 2, 3];   // 法杖店 max_level
    var P_SPELL_SHOP = 51 / 101;
    var HOLY_CARDS = 10;                          // 法术店 5 摊 × 2 排
    var HOLY_WAND_CARDS = 5 * 4.5;                // 法杖店 5 根 × 4.5 张
    var EYE_CARDS = 8, EYE_POOL = 465;
    var FUNGI_DRAWS = 324;                        // 42 chunk × 7.71 张/chunk
    var HELL_DRAWS = 62;                          // 86 chunk × 0.73 张/chunk

    // 等级 × 类型的权重和（来自 gun_actions.lua，见 data/parsed/actions_full.json）
    var TIER_W_ALL = { 0: 44.6, 1: 84.0, 2: 138.8, 3: 131.9, 4: 145.0, 5: 127.9, 6: 84.9, 7: 0.7, 10: 61.2 };
    var TIER_W_TYPE = {
      0: { 0: 27.4, 1: 40.7, 2: 66.0, 3: 55.8, 4: 59.8, 5: 48.5, 6: 33.8, 10: 6.9 },
      1: { 0: 5.6, 1: 9.3, 2: 13.9, 3: 12.2, 4: 12.8, 5: 14.0, 6: 10.1, 10: 7.3 },
      2: { 0: 3.1, 1: 20.4, 2: 40.7, 3: 46.9, 4: 53.6, 5: 42.7, 6: 24.4, 10: 6.8 },
      3: { 0: 3.0, 1: 5.3, 2: 6.3, 3: 5.4, 4: 4.2, 5: 3.8, 6: 3.5, 10: 1.0 }
    };
    // 法术类型索引（0 投射物 / 1 静态 / 2 修正 / 3 多重施法 / 4 材料 / 5 其他 / 6 功能 / 7 被动）
    var TYPE_OF = {
      HEAL_BULLET: 0, BURST_2: 3, BURST_3: 3, BURST_4: 3, BLOODLUST: 2, BLOOD_MAGIC: 6, KANTELE_A: 5,
      LIGHT_SHOT: 2, SPEED: 2, ACCELERATING_SHOT: 2, DECELERATING_SHOT: 2, EXPLOSIVE_PROJECTILE: 2, HEAVY_SHOT: 2,
      FIZZLE: 2, PHASING_ARC: 2, SINEWAVE: 2, CHAOTIC_ARC: 2, LIFETIME: 2, LIFETIME_DOWN: 2,
      ZERO_DAMAGE: 2, FLY_UPWARDS: 2, FLY_DOWNWARDS: 2, TENTACLE_TIMER: 0, BLACK_HOLE: 0, BLACK_HOLE_DEATH_TRIGGER: 0,
      LIGHTNING: 0, SLOW_BULLET_TIMER: 0, LARPA_CHAOS: 2, LARPA_CHAOS_2: 2, ENERGY_SHIELD_SHOT: 2, TELEPORT_PROJECTILE_CLOSER: 0,
      CASTER_CAST: 6, SWAPPER_PROJECTILE: 0, EXPLODING_DEER: 0, DAMAGE: 2, LINE_ARC: 2, NOLLA: 2,
      RESET: 6, ADD_TRIGGER: 5, ADD_TIMER: 5, ADD_DEATH_TRIGGER: 5, DELAYED_SPELL: 1, IF_HP: 5,
      TAU: 5, DIVIDE_2: 5, DIVIDE_3: 5, DIVIDE_4: 5, DIVIDE_10: 5, SLIMEBALL: 0,
      ALPHA: 5, MU: 5, GAMMA: 5, MEGALASER: 0, QUANTUM_SPLIT: 2, X_RAY: 6, IF_HALF: 5, IF_END: 5,
      TRUE_ORBIT: 2, ORBIT_LARPA: 2, HORIZONTAL_ARC: 2
    };

    /** 商店渠道：精确等级 m 的单次命中率（Wiki pct 就是等级内条件概率） */
    function pShop(id, m) { return Weights.tierProb(id, m); }

    /** 法杖渠道：先按类型过滤，再按等级权重 */
    function pWand(id, m) {
      var ty = TYPE_OF[id];
      // 所建模的圣山与繁茂通用生成器只把静态投射物放进永久施放槽。
      // 矿场 level_1_wand.lua 的普通槽特例不属于这些来源。
      if (ty === undefined || ty === 1 || ty > 3) return 0;
      var den = TIER_W_TYPE[ty] && TIER_W_TYPE[ty][m];
      if (!den) return 0;
      return pShop(id, m) * TIER_W_ALL[m] / den;
    }

    var cache = {};
    /** 每个 session 的期望获得份数 */
    function yields(id) {
      if (cache[id]) return cache[id];
      var holy = 0;
      for (var i = 0; i < 6; i++) {
        holy += P_SPELL_SHOP * HOLY_CARDS * pShop(id, HOLY_SPELL_LEVELS[i]);
        holy += (1 - P_SPELL_SHOP) * HOLY_WAND_CARDS * pWand(id, HOLY_WAND_LEVELS[i]);
      }
      holy += EYE_CARDS / EYE_POOL;
      var fungi = FUNGI_DRAWS * (pWand(id, 2) + pWand(id, 3) + pWand(id, 4)) / 3;
      var hell = HELL_DRAWS * pShop(id, 10);
      return (cache[id] = { holy: holy, fungi: fungi, hell: hell });
    }

    /**
     * 固定优先顺序：每个法术交给「顺序里第一个能出它」的刷点。
     * 这是玩家「这次只去 X」的极端版本，用来当对照基线。
     */
    function planByOrder(items, order) {
      var n = items.length;
      var rem = items.map(function (x) { return x.lack; });
      var acc = { holy: 0, fungi: 0, hell: 0 };
      order.forEach(function (z) {
        for (var i = 0; i < n; i++) {
          if (rem[i] <= 0) continue;
          var y = yields(items[i].id)[z];
          if (y > 0) { acc[z] += Math.pow(rem[i] / y, 3); rem[i] = 0; }
        }
      });
      var ks = CFG.ZONES.map(function (z) { return Math.cbrt(acc[z.key]); });
      var done = rem.every(function (r) { return r <= 0; });
      return { total: Score.zoneTimes(ks).total, done: done, ks: ks };
    }

    var ORDERS = {
      holy_first:  ['holy', 'fungi', 'hell'],
      fungi_first: ['fungi', 'holy', 'hell'],
      hell_first:  ['hell', 'holy', 'fungi']
    };

    function best(items, allocation) {
      if (!items || !items.length) return null;
      var cand = [];
      Object.keys(ORDERS).forEach(function (k) {
        var r = planByOrder(items, ORDERS[k]);
        cand.push({ key: k, label: k, total: r.total, done: r.done });
      });

      var g = allocation || Score.assignZones(items);
      var dom = null, domT = -1, first = null;
      CFG.ZONES.forEach(function (z, gi) {
        if (g.stages[gi] > domT) { domT = g.stages[gi]; dom = z.key; }
        if (first === null && g.rounds[gi] > 1e-9) first = z.key;
      });
      cand.push({ key: 'exact', label: 'exact' + (dom ? ':' + ZONE_EN[dom] : ''),
                  total: g.total, done: true, zone: dom, first: first,
                  stages: g.stages, rounds: g.rounds, hops: g.hops, lowerVisits: g.lowerVisits });

      // 平手时保留带刷点明细的精确解。
      cand.sort(function (a, b) {
        var d = a.total - b.total;
        if (Math.abs(d) > 1e-9) return d;
        if (a.key === 'exact') return -1;
        if (b.key === 'exact') return 1;
        return 0;
      });
      var top = cand[0];
      top.all = cand;
      top.zoneCN = top.zone ? ZONE_CN[top.zone] : null;
      top.firstCN = top.first ? ZONE_CN[top.first] : null;
      // 区域明细（弹窗用）：按分数降序
      if (top.stages) {
        top.zoneDetail = CFG.ZONES.map(function (z, gi) {
          return { key: z.key, label: z.label, time: top.stages[gi], rounds: top.rounds[gi] };
        }).filter(function (x) { return x.time > 1e-9; })
          .sort(function (a, b) { return b.time - a.time; });
      }
      return top;
    }

    // 地狱正常标价。只统计当前分配中实际缺少、计划购买的份数。
    function hellBudget(detail, byId) {
      var gold = 0, pieces = 0, lines = [];
      detail.forEach(function (d) {
        if (d.zone !== 'hell' || !(d.lack > 0)) return;
        var raw = byId[d.id] && byId[d.id].price;
        var price = raw == null || raw === '' || !Number.isFinite(Number(raw)) ? NaN :
          50 * Math.floor((70000 + 3 * Number(raw)) / 100);
        lines.push({id:d.id, count:d.lack, gold:d.lack * price});
        gold += d.lack * price;
        pieces += d.lack;
      });
      return { pieces: pieces, gold: gold, mines: Math.ceil(gold / 250000), lines: lines };
    }

    return { best: best, yields: yields, sess: sess, hellBudget: hellBudget, ZONE_CN: ZONE_CN };
  })();

  function dedupe(list, keyFn) {
    var seen = new Set(), out = [];
    list.forEach(function (s) {
      var key = keyFn ? keyFn(s) : JSON.stringify(s.need) + '|' + s.error;
      if (seen.has(key)) return;
      seen.add(key); out.push(s);
    });
    return out;
  }

  return { CFG: CFG, DN: DN, Weights: Weights, Phase: Phase, Score: Score, Plan: Plan,
           Zone: Zone, Chain: Chain, Solve: Solve, Tentacle: Tentacle,
           BlackFlash: BlackFlash, Format: Format };
});
