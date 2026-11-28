# Token Radar — radar-3 (model radar-4)

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qyhchy999-jpg/token-radar-03/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qyhchy999-jpg/token-radar-03/reward.svg)](https://make.fun/bounty/token-radar-01)

A radar for token launches, built from a sealed snapshot of every
protocol DefiLlama tracks. It picks out the protocols whose record
shows no token, orders them by an implied launch value that is fitted
from the traded protocols in that same snapshot, and gives the reader
a dashboard with the board, a detail view per protocol, the odds a
token ever launches, the uncertainty range, the rank range, the
expected value, and a farm verdict with its costs worked out.

This is a rebuild of the radar-2 entry (model radar-3, 10 wins 2
draws 0 losses, rank 10,465 of 21,545, score 863,170 — out of the
money). The model itself changes by one number, the category
shrinkage K from 5 to 10, and the dashboard now shows the checks the
build already runs instead of leaving them in a log file.

## How the value is fitted (radar-4)

The fit learns from the 119 traded protocols in the snapshot (market
cap and TVL both positive, exchanges left out):

```
log(mcap / TVL) = category offset + 7.7877 - 0.5263 x log(TVL)
implied value   = TVL x exp(category offset + 7.7877 - 0.5263 x log(TVL))
expected value  = implied value x launch odds x 5% farmer share
```

Each protocol's category offset is its own category's median
market-cap-to-TVL ratio, pulled toward the global median (0.246x)
with K=10 when the category holds few traded protocols. Categories
with five or more traded protocols get a multiple of their own:

| Category | Traded | Median ratio | Multiple used |
| --- | --- | --- | --- |
| Canonical Bridge | 8 | 0.746x | 1.638x |
| Basis Trading | 7 | 0.654x | 1.496x |
| Bridge | 6 | 0.557x | 1.358x |
| Dexs | 11 | 0.342x | 1.189x |
| RWA | 9 | 0.275x | 1.054x |
| Yield | 9 | 0.191x | 0.888x |
| Lending | 15 | 0.132x | 0.690x |
| Liquid Staking | 9 | 0.041x | 0.426x |

The size slope says a bigger protocol trades at a lower multiple of
its TVL: implied value rises as TVL^0.474, not in proportion. No
protocol name is ever special-cased; one function scores every row.

## What the held-out tests say

A candidate term is kept only when adding it cuts BOTH the
walk-forward error (fit on protocols listed before 2024-02-28, test
on the newer half) and the five-fold error (folds by index) by at
least 1% against the model without it. Mean absolute log error:

| Model | Walk-forward MAE | Five-fold MAE | Leave-one-out MAE |
| --- | --- | --- | --- |
| Flat 0.25x multiple | 1.8213 | 1.7559 | 1.7559 |
| Fitted model (radar-4) | 1.5228 | 1.5467 | 1.5643 |
| Error ratio vs flat | **x1.20** | **x1.14** | **x1.12** |

The same model seen through other held-out lenses: median absolute
log error walk-forward x1.74, five-fold x1.37; launch-odds AUC 0.694
with the protocol kept out of its own peer pool (0.749 when it stays
in). Relative-error MAE on the price scale, kept as a secondary view
at four walk-forward splits: x3.05 / x3.82 / x5.68 / x6.02 — the
ratio moves with the split, which is why it is never the headline.

Terms, in the order they were tried:

| Term | Call | Walk-forward MAE with it | Five-fold MAE with it |
| --- | --- | --- | --- |
| log TVL | kept | 1.5228 | 1.5467 |
| 7-day growth | dropped | 1.5401 | 1.5774 |
| log age | dropped | 1.5180 | 1.5611 |
| chain count | dropped | 1.5204 | 1.5412 |

Growth, age and chain count were fitted and then dropped: none of
them cleared the 1% bar on both tests, so the model does not claim
they predict value. Chain count improves both errors by less than
1% and was dropped as well. The program refits and re-selects on
whatever snapshot it is handed, so these numbers belong to this
snapshot, not to another day.

## Against the previous generation

`scripts/head-to-head.mjs` runs radar-4 against radar-2 (the radar-2
entry, K=5) on the same snapshot, the same splits, the same metric:

| Test (log-MAE) | radar-2 (K=5) | radar-3 (K=10) | Call |
| --- | --- | --- | --- |
| Walk-forward | 1.5093 (x1.21) | 1.5228 (x1.20) | LOSE (+0.0135) |
| Five-fold | 1.5601 (x1.13) | 1.5467 (x1.14) | WIN (−0.0134) |
| Leave-one-out | 1.5865 (x1.11) | 1.5643 (x1.12) | WIN (−0.0222) |

The gate was "no loss on any test, and a win on at least one":
**it is not met** — walk-forward gets worse by 0.9% while five-fold
and leave-one-out get better. The walk-forward move sits inside
noise (paired standard error 0.0106 across the 44 test protocols,
against a mean difference of 0.0135), and both tests that use all
119 protocols improve, but the strict gate fails and is stated as
failed here, not smoothed over. The dashboard work below is the
bigger part of this rebuild in any case.

## Odds, ranges and rank ranges

Launch odds come from the peers' record: among protocols in the
same category at least as old as this one, the share that still
show no token. A protocol that has outlived its peers' launch
window scores low; a young one in a category whose peers do launch
scores high. Thin peer sets fall back to every category at that
age, with add-one smoothing, clamped to 0.02–0.95.

The range around each implied value is the 50% range: the middle
half of the model's own five-fold out-of-fold log errors on traded
protocols, per category where the category has enough errors,
shrunk toward the global range otherwise. A wide range means the
market's own multiples vary that much — the model says so instead
of hiding it. Every row also carries a rank range: its p10–p90 rank
over 200 bootstrap refits of the model on resamples of the traded
protocols (fixed seed, so the build stays deterministic).

## Expected value

A row's expected value is its implied value × launch odds × the 5%
farmer share, and the board can be sorted on it. It reorders the
top: Steakhouse Financial ($3.06M) moves past Sentora Curator
($2.94M), with Gauntlet third ($2.35M). By implied value alone the
top is Sentora Curator ($71.5M), Steakhouse Financial ($71.4M),
Gauntlet ($54.9M), Veda ($54.6M), USDD ($45.4M).

## Accounting, and the priced set-aside

All 758 protocols land in exactly one lane:

| Lane | Count | Meaning |
| --- | --- | --- |
| watchlist-ranked | 40 | On the house watchlist and ranked |
| pre-token-ranked | 158 | Pre-token and rankable below the floor |
| traded | 416 | Already has a token: set aside, never ranked |
| excluded-wrapped | 91 | A wrapped, staked or bridged product of a traded token |
| excluded-versioned | 11 | A versioned pool (V2, 2.0 and the like) |
| excluded-exchange | 0 | Named for a centralised exchange |
| excluded-cex | 42 | A centralised exchange |

The board ranks the 198 rankable pre-token rows: 40 watchlist, 138
early (below the $50M floor), 20 extended. The 144 excluded
pre-token protocols are priced by the same model in a reference
table on the dashboard — $3.43B together at their implied values —
rather than disappearing from the accounting.

## Farm verdicts, with costs

Every row carries a farm verdict worked out from its own numbers,
under assumptions printed on the dashboard: a launch is assumed to
pay 5% of its implied value to farmers, shared among one farmer per
$5,000 of TVL; a farm verdict needs expected net of at least $5 per
active hour and launch odds of at least 0.30. Gas is priced per
chain from the protocol's own first chain; minimum viable capital is
sized from its TVL ($50–$250); active hours count the work, not the
waiting. 72 of the 198 rows earn a FARM verdict. The density is a
stated assumption, so the dashboard shows the sensitivity: 18 FARM
at one farmer per $1,000 of TVL, 36 at $2,000, 72 at $5,000, 114 at
$10,000. One per $1,000 implies millions of farmers for the largest
protocols, which no airdrop has had; one per $5,000 still implies
about half a million for the largest, high but within the range of
large airdrops.

Each row also carries its break-even launch odds — where its
expected net is exactly zero — and three deposit tiers ($50 / $250 /
$1,000), each with its own net per hour and verdict. A tier's share
of the farmer allocation scales with the capital it deploys,
relative to the typical farmer's capital for that protocol. 331 of
the 594 tier-plans clear the bar.

## The dashboard

The cover carries a self-check panel: the nine checks the build runs
on its own output (board rows, ranks, intervals, page recompute,
lanes, watchlist, farm steps, dossier size, screenshots), all
passing. A model sandbox lets a reader move the size slope, the
farmer allocation share and the farmer density and watch the board
re-rank — what-if only, board.json never moves.

`main.ts` (Node 22, standard library only) reads the sealed
snapshot, fits the model, writes the ranked board to
`/output/board.json`, writes the dashboard's data into
`/output/data.js`, copies `dashboard/` and `screenshots/` to
`/output`, and writes `/output/dossier.json` with `buildDossier`
from `vendor/makefun-board.ts`. Two runs write identical bytes:
nothing reads the clock, the network or a random source.

Run it locally:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <snapshot.json>
```

Then open `out/dashboard/index.html` in a browser: the board is
sortable and filterable, clicking a row opens its detail view with
the model's working, its odds, its range, its rank range, its
expected value, its deposit tiers and its costed farm plan.

## License

MIT — see [LICENSE](LICENSE).
