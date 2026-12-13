"""A1 model diagnostics. Run audit_a1.js first. Writes only audit_a1_model.json."""
from pathlib import Path
import json
from math import comb, log, sqrt

import numpy as np
import sim_v7 as sim
import compare_v7 as old

DATA = Path(__file__).resolve().parents[2] / "data"
PARSED = DATA / "parsed"
audit = json.loads((PARSED / "audit_a1.json").read_text(encoding="utf-8"))
recipes = json.loads((PARSED / "recipes.json").read_text(encoding="utf-8"))
weights = json.loads((DATA / "spell_weights.json").read_text(encoding="utf-8"))["spells"]
rates = audit["yields"]
rng_old = np.random.default_rng(20261031)
rng = np.random.default_rng(20261212)
N = 100000
out = {"seed": 20261212, "draws": N, "numpy": np.__version__, "modes": {}}
actions, total, by_type, project = sim.load()
v, idx = sim.build_vectors(actions, total, by_type, project)
assert all(it['id'] in idx for r in recipes for it in r['need'])
out["conditional_mass"] = [sum(sim.p_wand(a, by_type, level) for a in actions.values())
                           for level in range(5)]
out["holy_d10"] = {"sim_decision": float(v["holy"][idx["DIVIDE_10"]] * sim.HOLY_DRAWS),
                   "expected_in_session": sim.EYE_CARDS / sim.EYE_POOL}
pct = next(s["tiers_pct"] for s in weights if s["id"] == "DELAYED_SPELL")
out["delay_shop_eye"] = (sum(pct[str(k)] / 100 for k in sim.HOLY_SPELL_LEVELS)
                         * 10 * sim.P_SPELL_SHOP + sim.EYE_CARDS / sim.EYE_POOL)

# Closed forms: n distinct equally likely targets, independent draws, one copy each.
# Geometric inclusion-exclusion for complete rounds of L draws.
p = rates["DIVIDE_10"]["hell"] / 62
out["equal_p"] = []
for n in (1, 2, 3, 4):
    h = sum(1 / j for j in range(1, n + 1))
    full = sum((-1)**(j+1) * comb(n,j) / (1-(1-j*p)**62) for j in range(1,n+1))
    out["equal_p"].append(dict(n=n, p=p, norm=n**(1/3)/(62*p), stop=h/(62*p), full=full))

def stats(x):
    return dict(mean=float(np.mean(x)), median=float(np.median(x)),
                se=float(np.std(x, ddof=1)/sqrt(len(x))))

def fixed(recipe, row, costs):
    # Deliberately idealized comparison. Independent Poisson streams, constant
    # yields, only the assigned zone counts. Pair holy and fungi visits optimally.
    t = np.zeros((3, N))
    base = [[], [], []]
    for it, z in zip(recipe["need"], row["assign"]):
        y = rates[it["id"]][old.ZONES[z]]
        base[z].append(it["lack"] / y)
        wait = rng.gamma(it["lack"], 1/y, N)
        t[z] = np.maximum(t[z], wait)
    ks = np.array([sum(c**3 for c in lst)**(1/3) for lst in base])
    assert np.allclose(ks, row["rounds"], atol=1e-4)
    transit = audit["reset"]
    world = np.maximum(t[0], t[1])
    linear = np.sum(t * np.array(costs)[:, None], axis=0)
    smooth = linear + transit * world
    discrete = linear + transit * np.ceil(world)
    whole = np.sum(np.ceil(t) * np.array(costs)[:, None], axis=0) + transit * np.ceil(world)
    norm_only = linear + transit * max(ks[:2])
    return {"norm_only": stats(norm_only), "continuous": stats(smooth),
            "integer_hops": stats(discrete), "full_sessions": stats(whole),
            "mean_rounds": t.mean(axis=1).tolist(), "mean_hops": float(np.ceil(world).mean())}

for mode, m in audit["modes"].items():
    report = out["modes"][mode] = {}
    rows = report["recipes"] = []
    for recipe, r in zip(recipes, m["archive"]):
        # Replay exact historical simulation and expose censoring at the session limit.
        legacy = [sim.simulate(recipe,v,idx,None,rng_old,"greedy",run_mode=mode) for _ in range(2000)]
        legacy_median = float(np.median([x[0] for x in legacy]))
        rows.append({"name": r["name"], "s": r["s"], "legacy_s": r["legacyS"],
                     "legacy_median": legacy_median, "legacy_delta": legacy_median-r["legacyMedian"],
                     "unfinished": sum(x[2]>0 for x in legacy),
                     **fixed(recipe, r, m["cost"])})
    s = np.array([r["s"] for r in rows])
    legacy_s = np.array([r["legacy_s"] for r in rows])
    ref = [r["legacy_median"] for r in rows]
    report["legacy_rho"] = old.spearman(legacy_s,ref)
    report["js_vs_legacy_rho"] = old.spearman(s,ref)
    report["max_legacy_s_deviation"] = float(np.max(np.abs(legacy_s/s-1)))
    for method in ("norm_only", "continuous", "integer_hops", "full_sessions"):
        means = np.array([r[method]["mean"] for r in rows])
        report[method] = {"mean_over_s": np.quantile(means/s,[0,.5,1]).tolist(),
                          "median_over_s": float(np.median([r[method]["median"]/r["s"] for r in rows])),
                          "max_se": max(r[method]["se"] for r in rows)}
    print(mode, {k:v for k,v in report.items() if k!="recipes"})
    print("unfinished",sum(r["unfinished"] for r in rows),
          "max median delta",max(abs(r["legacy_delta"]) for r in rows))

(PARSED / "audit_a1_model.json").write_text(json.dumps(out,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
print(out["equal_p"],out["holy_d10"],out["delay_shop_eye"])
