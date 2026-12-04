// BTC Ledger trend bot: drawdown-guarded momentum keeper.
//
// One decision per 15-minute candle line, for ETH, SOL and RAY quoted in BTC.
// It buys half of total holdings when an asset's 12-hour return clears +1.5%
// with its 2-hour return also positive, and sells everything when the trend
// breaks (2-hour return below -2%, 12-hour return below -3%) or the position
// falls 5% under its entry price. Between signals it holds: in backtests on
// the practice window this trades 3-6 times per 288 steps, so the 0.3% fee
// per trade stays small next to the trend it rides.
//
// The bot keeps its own mirror of the ledger (BTC balance, quantities, pending
// orders, latest closes) so its position sizing uses total holdings E exactly
// as the rules define it, and so it never issues an order the replay would
// reject for insufficient BTC. Fills are applied when the asset's next line
// arrives, at that candle's open, exactly as the engine fills them.
//
// Determinism: no clock, no randomness, no floats in any decision (prices and
// amounts are BigInt; returns are integer basis points). The same lines always
// produce the same answers, byte for byte.
//
// The protocol (agent-fun/btc-ledger/v1), one JSON object per line each way:
//   In:  {"asset":"ETH","t":<close ms>,"open":"…","high":"…","low":"…","close":"…","volume":"0"}
//        Prices are decimal integer strings in pBTC per whole unit.
//   Out: {"action":"hold"} | {"action":"buy","pct":N} | {"action":"sell","pct":N}
//        N a whole number 20 to 100. Anything else counts as a hold.
// Read lines until end of input, then exit. Nothing else is written to stdout.

const STEP_MS = 15 * 60_000;
const QTY_PER_UNIT = 10n ** 12n;
const START_PBTC = 10n ** 12n;

// Strategy constants (basis points unless noted).
const FAST_N = 8; // 2 hours of candles, the confirmation window.
const SLOW_N = 48; // 12 hours of candles, the trend window.
const BUY_SLOW_BPS = 150; // enter when the 12h return clears +1.5%.
const BUY_FAST_BPS = 50; // ...and the 2h return is above +0.5%.
const SELL_FAST_BPS = -200; // exit when the 2h return falls below -2%.
const SELL_SLOW_BPS = -300; // ...or the 12h return below -3%.
const STOP_BPS = 500; // exit when the position is 5% under its entry price.
const BUY_PCT = 50; // each entry spends 50% of total holdings.
const WARMUP_STEPS = 32; // no entries before the trend windows have data.
const NO_BUY_STEPS_LEFT = 4; // no entries in the last 4 steps (no time to exit).
const COOLDOWN_STEPS = 4; // after a sell, wait 4 steps before re-entering.
const MAX_CLOSES = 96; // closes kept per asset (12h window plus slack).

const HOLD_LINE = '{"action":"hold"}\n';

/** One asset's state. */
interface AssetState {
  closes: bigint[];
  qty: bigint;
  entry: bigint; // volume-weighted entry price in pBTC, 0 when flat.
  latest: bigint;
  pending: { side: 'buy' | 'sell'; t: number; amount: bigint } | null;
  coolUntil: number;
}

const assets = new Map<string, AssetState>();
for (const a of ['ETH', 'SOL', 'RAY']) {
  assets.set(a, { closes: [], qty: 0n, entry: 0n, latest: 0n, pending: null, coolUntil: -1 });
}

let btc = START_PBTC;
let step = -1;
let lastT = 0;

const value = (q: bigint, p: bigint): bigint => (q * p) / QTY_PER_UNIT;
const afterFee = (x: bigint): bigint => (x * 9970n) / 10000n;

/** Total holdings E: BTC balance plus every position at its latest close. */
function equity(): bigint {
  let e = btc;
  for (const s of assets.values()) if (s.qty > 0n) e += value(s.qty, s.latest);
  return e;
}

/** Return of the asset's close over the last n candles, in integer basis points. */
function retBps(s: AssetState, n: number): number {
  const arr = s.closes;
  if (arr.length < 2) return 0;
  const k = Math.min(n, arr.length - 1);
  const now = arr[arr.length - 1]!;
  const then = arr[arr.length - 1 - k]!;
  return Number(((now - then) * 10000n) / then);
}

/**
 * Settle the asset's pending order, if any, against this line: it filled at
 * this candle's open only when this is the very next step after the decision;
 * otherwise the replay rejected it (no candle at the next step) and nothing
 * changed. Mirrors the engine's fill exactly.
 */
function settle(s: AssetState, line: { t: number; open: string }): void {
  const pd = s.pending;
  if (pd === null) return;
  if (line.t === pd.t + STEP_MS) {
    if (pd.side === 'buy') {
      const q = (afterFee(pd.amount) * QTY_PER_UNIT) / BigInt(line.open);
      if (q > 0n) {
        const oldQ = s.qty;
        s.entry = oldQ > 0n ? (oldQ * s.entry + q * BigInt(line.open)) / (oldQ + q) : BigInt(line.open);
        s.qty = oldQ + q;
        btc -= pd.amount;
      }
    } else {
      btc += afterFee(value(pd.amount, BigInt(line.open)));
      s.qty -= pd.amount;
      if (s.qty === 0n) s.entry = 0n;
    }
  }
  s.pending = null;
}

/** The decision for one candle line. */
function decide(line: string): string {
  let c: { asset?: unknown; t?: unknown; open?: unknown; close?: unknown };
  try {
    c = JSON.parse(line);
  } catch {
    return HOLD_LINE;
  }
  if (c === null || typeof c !== 'object') return HOLD_LINE;
  const { asset, t, open, close } = c;
  if (
    typeof asset !== 'string' ||
    !assets.has(asset) ||
    !Number.isSafeInteger(t) ||
    typeof open !== 'string' ||
    typeof close !== 'string' ||
    !/^[0-9]{1,20}$/.test(open) ||
    !/^[0-9]{1,20}$/.test(close) ||
    BigInt(open) === 0n ||
    BigInt(close) === 0n
  ) {
    return HOLD_LINE;
  }
  const s = assets.get(asset)!;
  if ((t as number) !== lastT) {
    step += 1;
    lastT = t as number;
  }
  settle(s, { t: t as number, open });
  s.closes.push(BigInt(close));
  if (s.closes.length > MAX_CLOSES) s.closes.shift();
  s.latest = BigInt(close);

  const stepsLeft = 287 - step;
  // The last line can never fill an order (after_end), and the replay closes
  // every position at its latest close anyway: hold.
  if (stepsLeft <= 0) return HOLD_LINE;

  const holding = s.qty > 0n;
  const rFast = retBps(s, FAST_N);
  const rSlow = retBps(s, SLOW_N);

  // Exit: the trend broke, or the stop-loss hit. Sell the whole position.
  if (holding && s.pending === null) {
    const stopHit = s.entry > 0n && s.latest * 10000n < s.entry * BigInt(10000 - STOP_BPS);
    if (rFast < SELL_FAST_BPS || rSlow < SELL_SLOW_BPS || stopHit) {
      s.pending = { side: 'sell', t: t as number, amount: s.qty };
      s.coolUntil = step + COOLDOWN_STEPS;
      return '{"action":"sell","pct":100}\n';
    }
  }

  // Entry: a confirmed 12-hour uptrend, only when flat, warmed up, cooled
  // down, with enough steps left to exit, and with BTC to spend.
  if (!holding && s.pending === null && step >= WARMUP_STEPS && stepsLeft > NO_BUY_STEPS_LEFT && step >= s.coolUntil) {
    if (rSlow > BUY_SLOW_BPS && rFast > BUY_FAST_BPS) {
      const spend = (equity() * BigInt(BUY_PCT)) / 100n;
      const reserved = [...assets.values()].reduce((sum, a) => (a.pending !== null && a.pending.side === 'buy' ? sum + a.pending.amount : sum), 0n);
      if (spend > 0n && spend <= btc - reserved) {
        s.pending = { side: 'buy', t: t as number, amount: spend };
        return '{"action":"buy","pct":50}\n';
      }
    }
  }

  return HOLD_LINE;
}

/**
 * Every line of stdin, split on "\n" alone and decoded as UTF-8: a "\r" stays
 * inside its line (the replay never sends one), an empty line is a line, and
 * a last line with no newline is yielded too. Each is answered before the
 * next is read on.
 */
async function* stdinLines(): AsyncGenerator<string> {
  let rest: Buffer = Buffer.alloc(0);
  for await (const chunk of process.stdin as AsyncIterable<Buffer>) {
    rest = rest.length === 0 ? chunk : Buffer.concat([rest, chunk]);
    for (let nl = rest.indexOf(0x0a); nl !== -1; nl = rest.indexOf(0x0a)) {
      yield rest.subarray(0, nl).toString('utf8');
      rest = rest.subarray(nl + 1);
    }
  }
  if (rest.length > 0) yield rest.toString('utf8');
}

for await (const line of stdinLines()) {
  // Wait for the pipe to take the answer before reading on: one line out per
  // line in, in lockstep.
  if (!process.stdout.write(decide(line))) await new Promise<void>((resolve) => process.stdout.once('drain', resolve));
}
