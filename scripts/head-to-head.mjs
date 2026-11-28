// Head-to-head gate: radar-3 (token-radar-03, model "radar-4") vs radar-2
// (token-radar-02, model "radar-3") on the same snapshot, same splits,
// same metric: log-MAE walk-forward, five-fold, leave-one-out.
//
// The gate is the user's standing rule: radar-3 counts as stronger only
// if it does not lose on any of the three tests and wins on at least
// one. The verdict is printed and the process exits 1 when the gate
// fails, so a failed gate cannot be mistaken for a pass.
//
// How each number is produced:
//   - Walk-forward and five-fold come from each model's own fitModel
//     (its own code, its own greedy term selection, its own shrinkK).
//   - LOO comes from two independent computations that must agree:
//     (a) radar-4's own exported looMae, and (b) this script's shared
//     harness, parameterised by (shrinkK, kept terms). The shared
//     harness is verified first: at K=5 it must reproduce radar-2's
//     published walk-forward 1.5093 and five-fold 1.5601 to 4 decimals,
//     or the run aborts before any verdict.
//   - The paired standard error of the walk-forward difference is
//     reported so a 0.01 MAE move can be judged against its noise:
//     the walk-forward test set is one split of 59 protocols.
//
// Usage: node scripts/head-to-head.mjs
//   (run from the token-radar-03 repository root; it reads the frozen
//   snapshot from the kit path below and radar-2's model from the
//   sibling token-radar-02 directory.)
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fitModel as fit2, CATEGORY_SHRINK as K2 } from '../../token-radar-02/lib/model.ts';
import { fitModel as fit4, CATEGORY_SHRINK as K4, looMae as loo4, parseSnapshot } from '../lib/model.ts';

const here = dirname(fileURLToPath(import.meta.url));
const KIT = '/home/hatch/workspace/goals/make-fun-100/hidden_files/kit/token-radar-01-kit-v45/token-radar-01-kit';
const snapshot = parseSnapshot(readFileSync(join(KIT, 'input/snapshot.json'), 'utf8'));

const AS_OF = snapshot.as_of;
const DAY_MS = 86400000;
const isPreToken = (p) => p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
const comps = snapshot.protocols.filter((p) => !isPreToken(p) && p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0 && p.category !== 'CEX');
const logRatio = (p) => Math.log(p.mcap_usd / p.tvl_usd);
const ratio = (p) => p.mcap_usd / p.tvl_usd;
function median(vals) {
  const s = [...vals].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}
function ageDays(listedAt) {
  if (listedAt === null) return null;
  const a = Date.parse(`${AS_OF}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}
function solveLS(rows, y) {
  const k = rows[0].length;
  const a = Array.from({ length: k }, () => Array(k).fill(0));
  const b = Array(k).fill(0);
  for (let i = 0; i < rows.length; i++) {
    for (let r = 0; r < k; r++) {
      b[r] += rows[i][r] * y[i];
      for (let c = 0; c < k; c++) a[r][c] += rows[i][r] * rows[i][c];
    }
  }
  const m = a.map((row, i) => [...row, b[i]]);
  for (let col = 0; col < k; col++) {
    let piv = col;
    for (let r = col + 1; r < k; r++) if (Math.abs(m[r][col]) > Math.abs(m[piv][col])) piv = r;
    [m[col], m[piv]] = [m[piv], m[col]];
    const d = m[col][col];
    if (Math.abs(d) < 1e-12) return null;
    for (let r = 0; r < k; r++) {
      if (r === col) continue;
      const f = m[r][col] / d;
      for (let c = col; c <= k; c++) m[r][c] -= f * m[col][c];
    }
  }
  return m.map((row, i) => row[k] / row[i]);
}
const TERM_NAMES = ['log_tvl', 'growth', 'log_age', 'chains'];
function termValues(p) {
  const growth = Math.min(150, Math.max(-50, typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : 0)) / 100;
  const age = ageDays(p.listed_at);
  return [Math.log(p.tvl_usd), growth, Math.log1p((age ?? 365) / 365), Math.min(p.chains.length, 5)];
}
function fitOnShared(train, kept, shrinkK) {
  const globalMedian = median(train.map((p) => ratio(p)));
  const byCat = new Map();
  for (const p of train) {
    const key = p.category ?? '(none)';
    const list = byCat.get(key) ?? [];
    list.push(ratio(p));
    byCat.set(key, list);
  }
  const offsets = new Map();
  for (const [cat, vals] of byCat) {
    if (vals.length < 5) continue;
    offsets.set(cat, Math.log(median(vals) / globalMedian) * (vals.length / (vals.length + shrinkK)));
  }
  const off = (p) => offsets.get(p.category ?? '(none)') ?? 0;
  const cols = kept.map((t) => TERM_NAMES.indexOf(t));
  const rows = train.map((p) => { const v = termValues(p); return [1, ...cols.map((c) => v[c])]; });
  const y = train.map((p) => logRatio(p) - off(p));
  const beta = solveLS(rows, y);
  if (!beta) return null;
  return (p) => {
    const v = termValues(p);
    return off(p) + beta[0] + kept.reduce((s, _t, i) => s + beta[i + 1] * v[TERM_NAMES.indexOf(kept[i])], 0);
  };
}
const dated = comps.filter((p) => p.listed_at !== null).sort((a, b) => (a.listed_at < b.listed_at ? -1 : 1));
const split = Math.floor(dated.length / 2);
const wfTrain = dated.slice(0, split), wfTest = dated.slice(split);
const maeOf = (pred, test) => test.reduce((s, p) => s + Math.abs(logRatio(p) - pred(p)), 0) / test.length;
const baseMae = (test) => test.reduce((s, p) => s + Math.abs(logRatio(p) - Math.log(0.25)), 0) / test.length;
function looShared(kept, shrinkK) {
  let tot = 0;
  for (let i = 0; i < comps.length; i++) {
    const pred = fitOnShared(comps.filter((_, j) => j !== i), kept, shrinkK);
    if (!pred) return NaN;
    tot += Math.abs(logRatio(comps[i]) - pred(comps[i]));
  }
  return tot / comps.length;
}
function wfErrorsShared(kept, shrinkK) {
  const pred = fitOnShared(wfTrain, kept, shrinkK);
  if (!pred) return null;
  return wfTest.map((p) => Math.abs(logRatio(p) - pred(p)));
}

// ---- Each model's own fit (walk-forward + five-fold + kept terms) ----
const r2 = fit2(snapshot);
const r4 = fit4(snapshot);
const v2 = r2.validation;
const v4 = r4.validation;

// ---- Verify the shared harness reproduces radar-2's own numbers ----
const harnessWf = maeOf(fitOnShared(wfTrain, v2.terms.filter((t) => t.kept).map((t) => t.term), K2), wfTest);
let cvTot = 0;
for (let f = 0; f < 5; f++) {
  const test = comps.filter((_, i) => i % 5 === f);
  cvTot += maeOf(fitOnShared(comps.filter((_, i) => i % 5 !== f), v2.terms.filter((t) => t.kept).map((t) => t.term), K2), test) * test.length;
}
const harnessCv = cvTot / comps.length;
if (Math.abs(harnessWf - v2.model_walk_forward_mae) > 0.0001 || Math.abs(harnessCv - v2.model_five_fold_mae) > 0.0001) {
  console.error(`HARNESS MISMATCH: shared harness WF ${harnessWf.toFixed(4)} / 5-fold ${harnessCv.toFixed(4)} vs radar-2's own ${v2.model_walk_forward_mae} / ${v2.model_five_fold_mae}. Aborting: the LOO numbers would not be trustworthy.`);
  process.exit(2);
}
console.log(`harness verified: shared code reproduces radar-2's own WF ${v2.model_walk_forward_mae} and five-fold ${v2.model_five_fold_mae} to 4 decimals.`);

// ---- LOO, two independent computations that must agree ----
const kept2 = v2.terms.filter((t) => t.kept).map((t) => t.term);
const kept4 = v4.terms.filter((t) => t.kept).map((t) => t.term);
const loo2Shared = looShared(kept2, K2);
const loo4Shared = looShared(kept4, K4);
const loo4Own = loo4(snapshot, kept4);
if (Math.abs(loo4Shared - loo4Own) > 0.0001) {
  console.error(`LOO MISMATCH: radar-4's own looMae ${loo4Own.toFixed(4)} vs shared harness ${loo4Shared.toFixed(4)}. Aborting.`);
  process.exit(2);
}
console.log(`LOO cross-check: radar-4's own looMae ${loo4Own.toFixed(4)} agrees with the shared harness ${loo4Shared.toFixed(4)}.`);

// ---- Paired noise on the walk-forward difference ----
const e2 = wfErrorsShared(kept2, K2);
const e4 = wfErrorsShared(kept4, K4);
const diffs = e2.map((e, i) => e4[i] - e);
const meanDiff = diffs.reduce((s, d) => s + d, 0) / diffs.length;
const sdDiff = Math.sqrt(diffs.reduce((s, d) => s + (d - meanDiff) ** 2, 0) / (diffs.length - 1));
const seDiff = sdDiff / Math.sqrt(diffs.length);

const baseWf = baseMae(wfTest);
const baseCv = (() => { let t = 0; for (let f = 0; f < 5; f++) t += baseMae(comps.filter((_, i) => i % 5 === f)) * comps.filter((_, i) => i % 5 === f).length; return t / comps.length; })();
const baseLoo = baseMae(comps);
const rows = [
  { name: 'walk-forward', m2: v2.model_walk_forward_mae, m4: v4.model_walk_forward_mae, b: baseWf },
  { name: 'five-fold', m2: v2.model_five_fold_mae, m4: v4.model_five_fold_mae, b: baseCv },
  { name: 'leave-one-out', m2: loo2Shared, m4: loo4Own, b: baseLoo },
];
console.log('\n=== HEAD-TO-HEAD: radar-2 (K=5) vs radar-3 (K=10) — log-MAE, 119 comps, flat 0.25x baseline ===');
console.log(`radar-2 kept terms: [${kept2.join(', ')}] | radar-3 kept terms: [${kept4.join(', ')}]`);
for (const r of rows) {
  const verdict = r.m4 < r.m2 - 1e-9 ? 'WIN ' : r.m4 > r.m2 + 1e-9 ? 'LOSE' : 'tie ';
  console.log(`${r.name.padEnd(15)} radar-2 ${r.m2.toFixed(4)} (x${(r.b / r.m2).toFixed(2)}) | radar-3 ${r.m4.toFixed(4)} (x${(r.b / r.m4).toFixed(2)}) | ${verdict} (delta ${(r.m4 - r.m2).toFixed(4)})`);
}
console.log(`walk-forward paired difference (radar-3 minus radar-2): mean ${meanDiff.toFixed(4)} log-MAE, SE ${seDiff.toFixed(4)} over ${diffs.length} test protocols — |mean| < 2xSE means the move is within noise.`);
const wins = rows.filter((r) => r.m4 < r.m2 - 1e-9).length;
const losses = rows.filter((r) => r.m4 > r.m2 + 1e-9).length;
console.log(`\nsecondary (not part of the gate): median-AE WF x${v4.walk_forward_median_ratio} / 5-fold x${v4.five_fold_median_ratio}; odds AUC self-excluded ${v4.odds_auc_self_excluded} (self-included ${v4.odds_auc_self_included}).`);
if (losses === 0 && wins >= 1) {
  console.log(`\nGATE: PASS — radar-3 does not lose on any of the three tests and wins on ${wins}.`);
  process.exit(0);
}
console.log(`\nGATE: FAIL — radar-3 wins ${wins} test(s) and loses ${losses}. It does not satisfy "no loss on any test, win on at least one". Do not submit on this evidence.`);
process.exit(1);
