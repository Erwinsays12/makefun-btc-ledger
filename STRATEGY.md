# STRATEGY.md — BTC Ledger trend bot: drawdown-guarded momentum keeper

## How the bot decides

The bot answers each 15-minute candle line (ETH, SOL, RAY quoted in BTC) with
one of `hold`, `buy 50`, or `sell 100`, using only that asset's own close
history and its own ledger mirror. It is a slow trend follower, not a
high-frequency trader: on the practice window it trades 3–6 times per 288
steps, so the 0.3% fee per trade stays small next to the trend it rides.

### Entry

Buy 50% of total holdings when **both** hold for that asset:

- the 12-hour return (close now vs close 48 candles ago) is above **+1.5%**, and
- the 2-hour return (close now vs close 8 candles ago) is above **+0.5%**.

Plus the guards: at least 32 steps have passed (so the windows have data),
more than 4 steps remain in the window, at least 4 steps have passed since
this asset's last sell, the bot holds none of the asset, no order for it is
waiting to fill, and the BTC balance (less the spend of buys already waiting)
covers the spend. A buy fills at the asset's next candle open with the 0.3%
fee, exactly as the rules state.

### Exit

Sell 100% of the position when **any** holds:

- the 2-hour return falls below **−2%**, or
- the 12-hour return falls below **−3%**, or
- the position's mark falls 5% under its volume-weighted entry price
  (stop-loss).

The last line of the window is always a hold: an order decided there can
never fill, and the replay closes every position at its latest close anyway.

### Why these numbers

Backtested on the kit's practice window (1–4 Dec 2026, all three assets up
7–10% vs BTC, most of it in the last 24 hours) with the house ledger engine,
replayed exactly as the grader does:

| regime | score (BTC) | final BTC | worst drawdown | trades |
| --- | --- | --- | --- | --- |
| practice window | 1.0440 | 1.0664 | 2.10% | 6 |
| time-reversed (bear) | 0.9751 | 0.9930 | 1.81% | 3 |
| return-shuffled (chop) | 1.0021 / 1.0090 | 1.0217 / 1.0470 | 1.92% / 3.64% | 3 / 3 |
| rally then crash | 0.9610 | 0.9857 | 2.51% | 3 |
| crash then rally | 1.0260 | 1.0570 | 2.93% | 4 |

For comparison on the same window: the house momentum baseline scores
0.6209 (440 trades — fee churn), and buy-and-hold scores 1.0544 in the bull
window but 0.8263 in the reversed bear window. This bot gives up a little of
the bull upside to keep the bear case near 0.98 instead of 0.83, because the
score multiplies the final BTC by one minus the worst drawdown: a deep
drawdown costs twice (lower final *and* a smaller keep factor).

Variants tested and rejected: a global equity drawdown guard (it fired on
normal pullbacks and cut the bull score to ~0.97), pyramiding/add-on buys
(worse bear case), tighter stops (no gain), and buying on the 2-hour return
alone (false breakouts in flat markets).

### State the bot keeps

- Per asset: the last 96 closes, quantity held, volume-weighted entry price,
  latest close, any pending order, and the step until which re-entry is
  cooled down.
- Its own BTC balance, updated only when a fill lands, mirroring the engine:
  a buy's spend leaves the balance at the fill, a sell's proceeds arrive at
  the fill, and pending orders settle at the next candle's open — or are
  dropped when the asset has no candle at the next step.
- Total holdings E = BTC balance + positions at their latest closes, used
  for the 50% sizing, so a buy's spend is `floor(E × 50 / 100)` as the rules
  define it.

### Determinism

No clock, no randomness, no network, no floats in any decision: prices and
amounts are `BigInt`, returns are integer basis points. The same lines always
produce the same answers, byte for byte (verified by running the bot twice
over the practice window and diffing the outputs). The bot reads lines until
end of input, then exits; it writes exactly one JSON line per input line and
nothing else to stdout.
