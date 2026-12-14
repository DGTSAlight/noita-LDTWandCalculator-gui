# ✦ NOITA Long-Distance Travel Calculators ✦

Two single-file HTML tools. No environment needed — double-click and run, works offline.

| Tool | Question it answers | Intended users |
|---|---|---|
| **Spell Collection Calculator** (v0.2.5) | I want to travel this far — **which spells am I missing?** | General players |
| **Speed Warp Calculator** (v0.7) | I have these modifiers — **how far can I travel?** | LDT designers |

> 🔗 **Try it online**: [Spell Collection Calculator](https://dgtsalight.github.io/noita-LDTWandCalculator-gui/) · [Speed Warp Calculator](https://dgtsalight.github.io/noita-calcu/)
>
> 🌐 **Language**：[中文（默认）](README.md) · English (current)

---

## 1. Spell Collection Calculator (v0.2.5)

Tick the spells you already own. The tool searches every viable warp build, ranks them by **collection difficulty**, and highlights what is still missing.

### Features

#### 🌿 Tentacle warp page

- 🔍 **Searches the up/down-flight count** — cap 100 by default; the exponent is solved from an α pool.
- 🧩 **α pool** — 10 speed modifiers (total count ≤ 5) × 3 staff tiers × slime pellet.
- 🛠️ **Calibrator and staff multiplier are mutually exclusive** — a calibrator bypasses the wand's hidden speed multiplier, so at most one of the two is used. The calibrator itself is optional (you can aim by hand); with it on, the staff dropdown stays clickable and is merely labelled "bypassed".
- ↕️ **Up-flight and down-flight are interchangeable** — the tentacle ignores direction and turns the speed entirely into launch-direction velocity, so the tool picks whichever you own or can get more easily.

#### 🌌 Black-hole + lightning bolt page

- 💫 **Dual carrier distance** — only the black hole gets the wand speed multiplier. The top 1,000 direct builds are ranked alongside matching templates. Seven builds from [UBK's article](https://www.bilibili.com/read/cv52488230/) and two derived patterns count shared cards by physical slot. Blood Magic costs health. A spent substitute requires 100 or 200 more mana per cast.
- **Payload and trajectory** — The default uses a Swapper and Deer Decoy. Lightning Bolt always receives Linear Arc or Horizontal Path. Black Flash excludes the Inner Spell trigger. The orbiting Larpa payload uses Heavy Shot to cut the initial speed to 30%. It also adds damage.
- **Alpha and Mu** — With the swap payload, Mu copies the modifiers on a Black Hole with Death Trigger. Alpha calls the trajectory modifier discarded before Lightning Bolt. The search allows up to two extra outer modifiers, each applied twice. Like Tau, Alpha and Mu can be farmed from the High Alchemist. They occupy wand slots and add no collection cost. Keep the slot order intact so Alpha targets the correct card.
- **Charges** — Add Expiration Trigger uses a Black Hole charge. Switch to a Black Hole with Death Trigger to save one slot. A missing spent card is priced as Healing Bolt. Check that entry if you have another suitable depleted card.
- 🪄 **Staff multiplier** — none 1.0 (26 slots) / Swift Wand 1.25 (19 slots) / Multishot Wand 1.5 (26 slots) / automatic selection. The card shows the matching staff icon.
- 🚀 **Black hole must leave the loaded area** — it has to travel ≥ 2048 px or the lightning bolt hits a wall. Toggleable, on by default.
- 📐 **Error range** — also shows the distance band caused by the black hole's ±7f lifetime.
- 🗂️ **Required components split in two rows** — which modifiers go on the black hole, which on the lightning bolt.

#### 🌀 Phase warp page

- 🎯 **Carriers** — Timed Energy Orb 100f; Death-trigger Black Hole / Intense Concentrated Light + Chaotic Larpa 300f or Copy Trail 200f.
- ⏱️ **Jump count** — a jump that lands on the expiry frame is swallowed; timed carriers never swallow.
- 🔢 **Phase cap 1600** — above 90 phases the card flags "speed modifier required".
- 🦌 **Swapper restriction** — only builds whose payload rides on "Add Death Trigger" can use the swapper deer; picking it automatically rules out the timed energy orb.

#### Shared

- 🧾 **Zones** — copy chain / extra speed multipliers / required components / payload / optional components. Wrap-around gets its own badge so nobody assumes every build needs it.
- 📖 **Official Chinese names** — spells are labelled with the official wiki names, and the spell panel shows the speed multiplier (×7.5) or lifetime change (+75f) inline.
- 🔗 **Copy chains** default to one chain. Multi-chain search adds two-chain candidates. A separate option, on by default, searches seven Fly Upwards patterns for 32, 33, 36, 37, 45, 46 and 61 copies. The last requires Wand Refresh, a first pass through If Every Other and health above 25%.
- **Slot order** is available on all three tabs. Hover or tap an icon for its name. The standard, swift and multicast presets use 1/26, 1/19 and 26/26 starting draws/slots. The standard wand is a modeling assumption. Trigger blocks draw independently. Multicast cards count toward collection costs and slot limits.
- **Repeated casts** can occur with a calibrated tentacle on a 26-draw wand. A second cast may skip cards if mana or uses run out. An optional Divide By 2 before Wand Refresh suppresses the repeat. Intentional doubling uses separate layouts. Lua replay checks casting. Landing positions still need in-game verification.
- **Inventory** supports aliases. On page restoration and before solving, the calculator reads the visible form state without storing a separate copy across sessions. A checked spell with a blank quantity counts as one. Divide spells are exempt from the per-spell cap. Slimeball counts toward the default limit of four speed modifiers. Across the entire dual carrier wand, the default limit is six speed and lifetime cards combined. Shared cards count once and speed cards in the payload count toward both limits. Each listed requirement spell, Bloodlust and Kantele A has one guaranteed copy.
- **Hell shop budget** covers missing cards assigned to Hell. The breakdown lists each spell, quantity and subtotal. Only the eastern gold deposit in each parallel world is counted, at an estimated 250,000 gold each. Subtract any funds you already have. Funding trips do not affect S.
- 🏷️ **Multi-role spells** — Light Shot counts as both a speed and a damage modifier, Linear Arc / Horizontal Path as both calibrator and damage; ticking one ticks them all.
- 🟥 **Gap highlight** — missing spells are red, labelled "missing 1 (have 0 / need 1)"; the long form appears once per card.
- 📊 **Collection difficulty** — Use the unitless S score to compare builds on the same tab. Lower scores indicate easier collection. Click the main farming zone for a breakdown by spell.
- 📱 **Collapsible spell panel** — collapse with ☰ on desktop; on narrow screens it becomes a drawer so it no longer covers the calculator.
- 🛡️ **Built-in self-test** — runs the checks of the current page; switching tabs clears it.

### Usage

1. [Try it online](https://dgtsalight.github.io/noita-LDTWandCalculator-gui/), or double-click `跃迁法术收集计算器GUI_v0.2.5.html`.
2. Tick the spells you own on the left; an empty count means 1 (tap ☰ on narrow screens).
3. Set the target distance, tolerance and per-spell cap.
4. Click "开始计算". Results are sorted from easiest to hardest.

### File

- `跃迁法术收集计算器GUI_v0.2.5.html` — the whole tool in one file (~259 KiB), works offline.

---

## 2. Speed Warp Calculator (v0.7)


### Warning：
The English content on this page is largely generated by AI translation, and some technical terms may differ from those used in the English-speaking community. To avoid misunderstandings, readers are advised to refer to the Chinese version of Noita Wiki when reading this page.
[Chinese Wiki](https://noita.wiki.gg/zh/wiki/Noita_Wiki)

### Overview

**Noita LongDistanceTravel Calculator GUI** is a single-file HTML/CSS/JavaScript application **for LDT designers**. It solves the long-distance-travel (LDT) problems in the game *Noita* and bundles two solvers in one file:

- **Tentacle Warp** — the classic α_other(the accurate speed multiplier you need to compete LDT) decomposition search for speed-tentacle warps.
- **Black-Hole + Lightning Bolt Warp** (black-flash warp) — searches valid combinations of lifetime modifiers and speed modifiers applied to both a **Black Hole** and a **Lightning Bolt**.

> ⚠️ **Prerequisite**: this tool targets players who already understand LDT mechanics. It only searches numbers. **Some builds ignore practicality and feasibility** — a build may hit the target distance yet be unusable in game, or exceed the slots and mana you actually have. **You need enough knowledge to judge each build yourself.**

### Features

#### 🌿 Tentacle Warp page

- 🎯 **Distance presets** — `NG+0` (35,840 px / 1 world) and `NG+1` (32,768 px), or a fully custom distance.
- ⚡ **Exponential multipliers** — configurable up/down-flight count and arbitrary extra exponential chips (e.g. 1.3²).
- 🧩 **α_other decomposition** — combines 9 normal speed modifiers plus the optional "start ×20" step:
  | Value | Modifier                                  |
  | ----- | ----------------------------------------- |
  | 0.33  | Phasing Arc (相位)                        |
  | 0.32  | Accelerating Shot (逐渐加速)              |
  | 0.3   | Heavy Shot (沉重一击)                     |
  | 0.75  | Explosive (易爆)                          |
  | 1.2   | Fizzle (闪灭)                             |
  | 1.68  | Decelerating Shot (逐渐减速)              |
  | 7.5   | Light Shot (轻盈一击)                     |
  | 2.5   | Speed Up (加速)                           |
  | 2     | Slithering / Chaotic Path (蛇形/混沌轨迹) |
- 🪄 **Staff & slime** — staff speed bonus fixed `×1.0` or auto-choose among `1 / 1.25 / 1.5`; slime pellet `×1.1` is the only source of a 1.1 multiplier inside α_other and does not count toward the modifier count limit.
- 📐 **Tolerance & sorting** — relative percentage or absolute-pixel error mode, sort by error or by fewest modifiers, page size 10/20/30, up to 12 modifiers with a configurable cap (default 5).
- 🔁 **Copy ordinary factors (v0.6)** — each normal factor may be used once or copied `1..N` times (N ≤ 800, default 100). The search is protected by per-step clamping at `20`, saturation pruning (e.g. `7.5²` already clamps to 20), plus node/time limits (8M nodes / 8 s); a warning badge appears when deep searching may take a while.

#### 🌌 Black-flash Warp page (v0.7)

- 💫 **Dual carrier** — Black Hole (v₀ = 2/3 px/s, drag ξ = −0.2, base lifetime 120f ± 7f, speed cap 1000/60 px/f) and Luminous Drill (v₀ = 90 px/s, ξ = 0.55, lifetime 1f, cap 1024 px/f). Flight distances are summed, and the error against the target distance uses the Black Hole's **mid lifetime value** while min/max distances are shown as well.
- ⏱️ **Lifetime modifiers** — Blue Table +75f · Harmless (Black Hole / normal projectiles +280f, Luminous Drill +281f) · Red Table −42f. Effective lifetime must stay positive.
- 🧮 **Speed modifiers** — the black-flash page only uses 5 factors (Accelerating Shot ×2.5, Gradual Acceleration ×0.32, Heavy Shot ×0.3, Explosive ×0.75, Light Shot ×7.5); each Gradual Acceleration additionally lowers ξ by 3 starting from frame 2.
- 🪄 **Staff & slime** — staff multiplier affects only the Black Hole (unrestricted mode or fixed 1.25/1.5); slime `×1.1` does not consume a modifier slot.
- 🔁 **Copy modifiers** — optional, fixed to `2 / 3 / 4 / 6 / 8 / 10` copies, one group may contain several speed factors, at most two distinct copy counts; the modifier cap is `min{5, user cap}` while copying.
- 🔍 **Subset search mode** — optional (off by default): the modifiers of one carrier must be a subset of the other carrier's.
- 📐 **Error-distance range display** — results are shown as an error range like `[-100.0 ~ +100.0]` (e.g. `[-6.9 ~ +7.1]` for the Black Hole ±7f contribution).
- 🛡️ **Built-in regression self-test** — the black-flash page runs 8 checks (T1–T8): xls community-plan regression, closed-form vs per-frame (480 cases, max rel. error 7.52e-15), ±7f range, positive-lifetime enforcement, end-to-end reproduction, copy constraints, subset search, and the harmlessness classification (drill +281f) / banned factors (Phasing Body & Chaotic Path are excluded).

#### Shared

- 🖼️ **Fully self-contained** — all spell icons are embedded as base64 data URIs; no external resources, no network access, works offline. Double-click the file and it runs.
- 🎨 **Two-page SPA** — switch between the two calculators with a fade animation; the background decoration animates Black Holes, Luminous Drills, a Blue Table and a Deer.

### Usage

1. Download (or clone) `速度跃迁计算器GUI_v0.7.html`. Or experience it [online](https://dgtsalight.github.io/noita-calcu/).
2. Double-click the HTML file — it opens directly in any modern browser (Chrome / Edge / Firefox).
3. Switch page with the top tabs: **“✦ 触手跃迁 / ✦ 黑闪跃迁”**.
4. Pick a distance preset (or enter a custom one), configure the search parameters, then click **“✦ 开始计算 ✦”**.
5. Each page has a collapsible **self-test** panel (tentacle: T1–T12; black-flash: T1–T8) that runs all regression checks with one click.

### File

- `速度跃迁计算器GUI_v0.7.html` — the entire application in a single file (~150 KB).

### Acknowledgements

- Special thanks to **UBK** for technical support on the black-flash warp calculator. He is a great Chinese noita player.

### Note on AI Generation

The main content of this project was **generated with the assistance of an AI large language model** based on the Noita warp-tutorial mechanics, then reviewed and validated (via in-page self-tests against known in-game scenarios). If you find any issue, please adjust expectations accordingly and feel free to report feedback.

---

<a name="中文"></a>

---

## 3. Source Code Overview

### 3.1 Single-file layout

| Section | Content |
|---|---|
| `<style>` | Theme variables, layout, decoration layer |
| `window.SPELL_DATA` | Weights, aliases and roles for 60 spells (inlined JSON) |
| `window.ICON_DATA` | 60 spell icons + 2 staff icons as base64 |
| `window.LDT` | Algorithm engine (UMD, extractable) |
| Trailing IIFE | UI logic (panel, parameters, rendering, self-test) |

### 3.2 Engine modules

| Module | Responsibility |
|---|---|
| `CFG` | All constants: world width, phase cadence, staff tiers and capacities, payload presets, optional components, role zones |
| `DN` | Divide-N chain enumeration (position rule = iteration limit), reachable copy counts |
| `Weights` | Percentage → exact hit rate inside each tier |
| `Phase` | Jump count and distance |
| `Tentacle` | α pool construction and exponent solving |
| `BlackFlash` | Closed-form distance and two-carrier pairing |
| `Score` | Candidate filtering and exact branch-and-bound search over zone assignments |
| `Plan` | Main farming zone, assigned spells and comparison with three fixed priorities |
| `Zone` | Zone construction, merging, equivalence picking (up/down flight, Linear Arc / Horizontal Path, …) |
| `Chain` | Copy-chain helper rules (how many Add \*Trigger spells, when the refresh ring is mandatory) |
| `Format` | Zones → display items + gap labels |

### 3.3 Core algorithms

1. **Phase distance** — `d = 28 × P × J`. Timed carriers: `J = floor((T−1)/12)`. Lifetime-limited carriers: `J = floor(L/12)`, minus 1 when `L % 12 == 0`.
2. **Tentacle distance** — `d = 7.92 × 1.2^n × α`. For each α solve `n = log(D / (7.92α)) / log 1.2`, then try the floor and the ceiling.
3. **Black-flash distance** — the v0.7 closed-form formula; both carrier distances are summed and compared with the target.
4. **Collection difficulty**. Each missing spell type goes to one zone. The score weights each zone’s 3-norm of missing copies divided by expected yield. The starting world has exhausted Holy Mountains and both parts of the Overgrown Cavern available. The model compares visiting the lower cavern with switching worlds and shares travel costs across zones. Bounds filter candidates before an exact branch-and-bound search over zone assignments. Yields and search risks remain estimates.
5. **Reachable DN counts** — 116 legal chains, 37 distinct products; 46.2% of integers up to 1600 are reachable.
6. **Copy-chain helpers** — The solver first finds the copy count. It then uses the initial draw, calibrator block and remaining draws to add triggers, multicasts and Wand Refresh. Fixed templates count physical slots directly.
7. **Equivalence classes** — up/down flight, Linear Arc / Horizontal Path, death-trigger black hole / Delayed Spell, and the three Add \*Trigger spells are interchangeable; the tool picks one by "already owned → easier to obtain" so it never counts a substitute twice.

### 3.4 Reuse

- The engine has no DOM dependency. Extract `window.LDT` to build a CLI or a Node script.
- Run `python scripts/impl/build.py` with a local copy of `data/spell_weights.json` to build the single file. You can export the same data from `window.SPELL_DATA` in the bundled `index.html`. Offline analyses may also need local game scripts, replay dependencies and sample data.

---

## 4. Acknowledgements

- **The maintainers of the Chinese Noita Wiki — zb01, 一键山雏, 半导体果冻, kuroleaf**: every generation weight, phase timing rule, wrap-around detail and the Divide iteration / no-draw rules in this tool come from that wiki. The maintainers also rewrote the phase-related pages and answered our questions one by one. This tool would not exist without them.
- **机・丹尼尔・奥利瓦**: whose project inspired the tentacle-warp approach used here.
- **UBK**: technical support for the black-hole + lightning-bolt warp calculator.
- The weight evaluation borrows the classic coupon-collector argument.

---

## 5. License

Released under the [MIT License](LICENSE).

Noita is a trademark of Nolla Games. This tool is not affiliated with Nolla Games.
