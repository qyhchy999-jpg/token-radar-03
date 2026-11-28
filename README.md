# Token Radar — the radar-3 rebuild (model radar-4)

[![make.fun](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/qyhchy999-jpg/token-radar-03/rank.svg)](https://make.fun/bounty/token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/qyhchy999-jpg/token-radar-03/reward.svg)](https://make.fun/bounty/token-radar-01)

A token launch radar built from a sealed snapshot of every protocol
DefiLlama tracks. It finds the protocols whose record carries no token,
ranks them by an implied launch value fitted from the traded protocols
in the same snapshot, and hands a reader a dashboard with the board, a
detail view for each protocol, the launch odds, the uncertainty range,
the rank range, the expected value and a costed farm verdict.

This rebuilds the radar-2 entry (model radar-3, 10-2-0, rank 10,465 of
21,545, score 863,170 — out of the money). The model change is one
number, category shrinkage K 5 → 10, plus a dashboard that shows the
checks the build already runs instead of burying them in a log.

## The model (radar-4)

Implied value is learned from the 119 traded protocols in the
snapshot (market cap and TVL both positive, exchanges excluded):

```
log(mcap / TVL) = category offset + 7.7877 - 0.5263 x log(TVL)
implied value   = TVL x exp(category offset + 7.7877 - 0.5263 x log(TVL))
expected value  = implied value x launch odds x 5% farmer share
```

The category offset is the protocol's own category's median
market-cap-to-TVL ratio, shrunk toward the global median (0.246x)
with K=10 when the category has few traded protocols. Categories with
at least five traded protocols get their own multiple:

| Category | Traded | Median ratio | Multiple applied |
| --- | --- | --- | --- |
| Canonical Bridge | 8 | 0.746x | 1.638x |
| Basis Trading | 7 | 0.654x | 1.496x |
| Bridge | 6 | 0.557x | 1.358x |
| Dexs | 11 | 0.342x | 1.189x |
| RWA | 9 | 0.275x | 1.054x |
| Yield | 9 | 0.191x | 0.888x |
| Lending | 15 | 0.132x | 0.690x |
| Liquid Staking | 9 | 0.041x | 0.426x |

The size slope says bigger protocols trade at a lower multiple of
TVL: implied value grows as TVL^0.474, not linearly. No protocol
name is special-cased; one function scores every row.

## Held-out validation

A term stays only if adding it improves BOTH the walk-forward error
(train on protocols listed before 2024-02-28, test on the newer half)
and the five-fold error (by index) by at least 1% over the model
without it. Mean absolute log error:

| Model | Walk-forward MAE | Five-fold MAE | Leave-one-out MAE |
| --- | --- | --- | --- |
| Flat 0.25x multiple | 1.8213 | 1.7559 | 1.7559 |
| Fitted model (radar-4) | 1.5228 | 1.5467 | 1.5643 |
| Error ratio vs flat | **x1.20** | **x1.14** | **x1.12** |

Other held-out views of the same model: median absolute log error
walk-forward x1.74, five-fold x1.37; launch-odds AUC 0.694
self-excluded (0.749 with the protocol left in its own peer pool).
Relative-error MAE on the price scale, shown as a secondary view at
four walk-forward splits: x3.05 / x3.82 / x5.68 / x6.02 — the ratio
moves with the split, which is why it is never the headline.

Term selection, in the order tried:

| Term | Decision | Walk-forward MAE with term | Five-fold MAE with term |
| --- | --- | --- | --- |
| log TVL | kept | 1.5228 | 1.5467 |
| 7-day growth | dropped | 1.5401 | 1.5774 |
| log age | dropped | 1.5180 | 1.5611 |
| chain count | dropped | 1.5204 | 1.5412 |

Growth, age and chain count were fitted and dropped: neither
improved held-out error on both tests by the 1% bar, so the model
does not pretend they predict value. Chain count improves both
errors by under 1% and was dropped too. The program refits and
re-selects on the snapshot it is given, so these numbers are the
snapshot's own, not carried over from another day.

## Head-to-head against the previous generation

`scripts/head-to-head.mjs` runs radar-4 against radar-2 (the radar-2
entry, K=5) on the same snapshot, same splits, same metric:

| Test (log-MAE) | radar-2 (K=5) | radar-3 (K=10) | Verdict |
| --- | --- | --- | --- |
| Walk-forward | 1.5093 (x1.21) | 1.5228 (x1.20) | LOSE (+0.0135) |
| Five-fold | 1.5601 (x1.13) | 1.5467 (x1.14) | WIN (−0.0134) |
| Leave-one-out | 1.5865 (x1.11) | 1.5643 (x1.12) | WIN (−0.0222) |

The gate was "no loss on any test, win on at least one": **it is not
met** — the walk-forward test worsens by 0.9% while five-fold and
leave-one-out improve. The walk-forward move is within noise (paired
standard error 0.0106 over the 44 test protocols, against a mean
difference of 0.0135), and the two tests that use all 119 protocols
both improve, but the strict gate fails and is reported as failed,
not massaged. The dashboard improvements below are the larger part
of this rebuild either way.

## Launch odds, ranges and rank ranges

Launch odds are the peers' record: among protocols of the same
category at least as old as this one, the share that still record
no token. A protocol that has outlived its peers' launch window
scores low; a young one in a category where peers launch scores
high. Small peer sets fall back to every category at that age, with
add-one smoothing, clamped to 0.02–0.95.

The range around each implied value is the 50% range: the middle
half of the model's own five-fold out-of-fold log errors on traded
protocols, per category where the category has enough errors,
shrunk toward the global range otherwise. Wide ranges mean the
market's own multiples vary that much — the model says so instead
of hiding it. Each row also carries its rank range: its p10–p90
rank over 200 bootstrap refits of the model on resamples of the
traded protocols (fixed seed, so the build stays deterministic).

## Expected value

Each row's expected value is its implied value × launch odds × the
5% farmer share, sortable on the board. It reorders the top:
Steakhouse Financial ($3.06M) passes Sentora Curator ($2.94M),
with Gauntlet third ($2.35M). By implied value the top is Sentora
Curator ($71.5M), Steakhouse Financial ($71.4M), Gauntlet ($54.9M),
Veda ($54.6M), USDD ($45.4M).

## Full accounting and the priced set-aside

Every one of the 758 protocols sits in exactly one lane:

| Lane | Count | What it means |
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
table on the dashboard — together $3.43B at their implied values —
instead of vanishing from the accounting.

## Costed farm verdicts

Each row carries a farm verdict computed from its own numbers, under
assumptions printed on the dashboard: a launch is assumed to pay 5%
of its implied value to farmers, shared among one farmer per $5,000
of TVL; a farm verdict needs expected net of at least $5 per active
hour and launch odds of at least 0.30. Gas is priced per chain from
the protocol's own first chain; minimum viable capital is sized from
its TVL ($50–$250); active hours count the work, not the waiting.
72 of the 198 rows earn a FARM verdict. The density is a stated
assumption, so the dashboard shows the sensitivity: 18 FARM at one
farmer per $1,000 of TVL, 36 at $2,000, 72 at $5,000, 114 at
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

The cover carries a self-check panel: the nine checks the build
runs on its own output (board rows, ranks, intervals, page
recompute, lanes, watchlist, farm steps, dossier size,
screenshots), all passing. A model sandbox lets a reader move the
size slope, the farmer allocation share and the farmer density and
watch the board re-rank — what-if only, board.json never moves.

`main.ts` (Node 22, standard library only) reads the sealed snapshot,
fits the model, writes the ranked board to `/output/board.json`,
writes the dashboard's data into `/output/data.js`, copies
`dashboard/` and `screenshots/` to `/output`, and writes
`/output/dossier.json` with `buildDossier` from
`vendor/makefun-board.ts`. Two runs write identical bytes: nothing
reads the clock, the network or a random source.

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
