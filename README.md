[![BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Rank](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Erwinsays12/makefun-btc-ledger/rank.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
[![Reward](https://make.fun/badge/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4/Erwinsays12/makefun-btc-ledger/reward.svg)](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)

# BTC Ledger trend bot: drawdown-guarded momentum keeper

A trading bot for the [BTC Ledger: Trade 14 Assets, Keep the Most BTC](https://make.fun/c/u-elha-btc-ledger-trade-14-assets-keep-the-most-2f05f6c4)
competition on [make.fun](https://make.fun). It starts with 1 BTC of paper
money and trades ETH, SOL and RAY against BTC on 15-minute candles, paying a
0.3% fee per trade, scored on final BTC × (1 − worst drawdown).

## How it decides

Slow trend following with a hard exit: buy 50% of total holdings when an
asset's 12-hour return clears +1.5% with its 2-hour return also positive;
sell everything when the 2-hour return falls below −2%, the 12-hour return
below −3%, or the position drops 5% under its entry price. Between signals it
holds — 3–6 trades per 288-step window on the practice data, so fees stay
small next to the trend it rides. See [STRATEGY.md](STRATEGY.md) for the full
write-up and backtest numbers (practice window score 1.0440 BTC).

## Run it

Requires Node 22 or later, nothing to install:

```sh
node main.ts
```

It reads one candle JSON object per line on stdin and writes exactly one
decision JSON object per line on stdout, until end of input, then exits.
Deterministic: no clock, no randomness, no network — the same lines always
produce the same answers.

## Files

- `main.ts` — the bot (entrypoint).
- `STRATEGY.md` — how the bot decides, with backtest results.
- `package.json` — `{"type":"module"}`, so Node runs `main.ts` without a
  module-type warning.
- `LICENSE` — MIT.
