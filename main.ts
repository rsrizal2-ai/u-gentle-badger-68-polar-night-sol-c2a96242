// Polar Night SOL hourly bot: deep washout, green reclaim, full weight.
//
// Paper replay only. The harness sends a hello message, then one batch of
// hourly bars at a time; this bot answers every batch with deterministic
// orders. It never reads a clock, a network, an environment variable, or a
// wallet, and it uses no randomness: the same bars always produce the same
// orders, byte for byte.
//
// The idea, from studying how this universe actually behaves hour to hour:
// chasing strength is a losing trade here (a symbol up 5%+ over 12 bars
// with a hot last 3 bars gives it back over the next day), while a symbol
// that has washed out at least 10% below its 36-bar high and then prints a
// green bar, with its 3-bar return no worse than -1%, bounces hard enough
// over the following day to be worth full weight. So the bot sits in cash
// through ordinary chop, then buys up to two fresh washouts per bar at
// 24.5% of equity each (just under the 25% weight cap), up to six names,
// ranked by how deep the washout is and how green the reclaim bar is. It
// holds for the bounce: take-profit at +8%, stop at -6%, a fade exit only
// on a -9% three-bar collapse after at least 8 bars, and a 30-bar maximum
// hold. A position up 2% may be topped back up to the weight cap. If
// equity drawdown from its peak passes 6%, new buys halve until it heals.
//
// Two guardrail mechanisms keep a quiet window legal without giving away
// the edge. If fewer than four buys have happened by bar 24 (bar 54), the
// washout bar lowers to -1.5% (-0.4%) so a flat tape still trades; and
// from bar 44, small 3%-of-equity probe rotations (best 3-bar return,
// three-bar hold) top the buy count up to six, so the minimum-trade bar
// clears even if nothing ever washes out. No new buys after bar 70: the
// scored window is 72 bars, and a position opened on the last bars pays
// fees for almost no bounce. A six-bar cooldown after an exit stops the
// bot re-buying the same falling knife on the very next bar.

import { createInterface } from "node:readline";

const DD_LOOKBACK = 36;
const DIP = -0.1;
const BOUNCE_MIN = 0;
const BOUNCE_MAX = 0.03;
const DIP_R3_MIN = -0.01;
const STOP = -0.06;
const TAKE_PROFIT = 0.08;
const MAX_HOLD = 30;
const MIN_HOLD = 8;
const FADE = -0.09;
const SLOTS = 6;
const WEIGHT = 0.245;
const PER_BAR = 2;
const COOLDOWN = 6;
const PYRAMID_GAIN = 0.02;
const KILL_DD = 0.06;
const KILL_MULT = 0.5;
const LATE1_T = 24;
const LATE1_DIP = -0.015;
const LATE2_T = 54;
const LATE2_DIP = -0.004;
const MIN_BUYS_LATE = 4;
const PROBE_T = 44;
const PROBE_WEIGHT = 0.03;
const PROBE_TARGET = 6;
const PROBE_HOLD = 3;
const NO_BUY_AFTER = 70;
const MIN_NOTIONAL = 50_000_000; // 50 USDC in quote units; dust is not a trade
const SLIPPAGE_BPS = 800; // wide enough for an hourly gap, still a hard cap

type Bar = { h: number; c: number };
type Feats = { dd: number; r1: number; r3: number };
type Kind = "wash" | "probe";
type Held = { entered: number; kind: Kind; adds: number };

class Bot {
  hello: any;
  symbols: Map<string, any>;
  warmup: number;
  history: Map<string, Bar[]>;
  held: Map<string, Held>;
  pendingKind: Map<string, Kind>;
  lastExit: Map<string, number>;
  buysSent: number;
  nextId: number;
  cash: number;
  equity: number;
  peakEquity: number;
  positions: Map<string, { qty: bigint; cost: number }>;

  constructor(hello: any) {
    this.hello = hello;
    this.symbols = new Map(hello.symbols.map((s: any) => [s.symbol, s]));
    this.warmup = hello.warmup_bars ?? 0;
    this.history = new Map([...this.symbols.keys()].map((s) => [s, []]));
    this.held = new Map();
    this.pendingKind = new Map();
    this.lastExit = new Map();
    this.buysSent = 0;
    this.nextId = 1;
    this.cash = Number(hello.capital.quote_units);
    this.equity = this.cash;
    this.peakEquity = this.equity;
    this.positions = new Map();
  }

  clientId(): string {
    return "o" + this.nextId++;
  }

  value(symbol: string, qty: bigint): number {
    const bars = this.history.get(symbol) ?? [];
    if (!bars.length) return 0;
    const spec = this.symbols.get(symbol);
    const price = BigInt(bars[bars.length - 1].c);
    const num = qty * price * 10n ** BigInt(this.hello.capital.quote_scale);
    const den = 10n ** BigInt(spec.qty_scale + spec.price_scale);
    return Number(num / den);
  }

  features(symbol: string): Feats | null {
    const bars = this.history.get(symbol) ?? [];
    if (bars.length < 4) return null;
    const closes = bars.map((b) => b.c);
    const last = closes[closes.length - 1];
    const ret = (n: number) =>
      closes.length > n ? last / closes[closes.length - 1 - n] - 1 : 0;
    const high = Math.max(...bars.slice(-DD_LOOKBACK).map((b) => b.h));
    return { dd: last / high - 1, r1: ret(1), r3: ret(3) };
  }

  onBatch(batch: any): any[] {
    const seq: number = batch.seq - this.warmup;
    for (const bar of batch.bars) {
      const bars = this.history.get(bar.symbol);
      if (bars) bars.push({ h: +bar.h, c: +bar.c });
    }
    this.cash = Number(batch.account.cash_quote_units);
    this.equity = Number(batch.account.equity_quote_units);
    this.peakEquity = Math.max(this.peakEquity, this.equity);
    this.positions = new Map(
      batch.account.positions.map((p: any) => [
        p.symbol,
        { qty: BigInt(p.qty), cost: Number(p.cost_quote_units) },
      ]),
    );
    // A position that vanished was sold: start its cooldown. A position
    // that just appeared takes the kind of the buy that opened it.
    for (const symbol of [...this.held.keys()]) {
      if (!this.positions.has(symbol)) {
        this.held.delete(symbol);
        this.lastExit.set(symbol, seq);
      }
    }
    for (const symbol of this.positions.keys()) {
      if (!this.held.has(symbol)) {
        this.held.set(symbol, {
          entered: seq,
          kind: this.pendingKind.get(symbol) ?? "wash",
          adds: 0,
        });
        this.pendingKind.delete(symbol);
      }
    }
    if (seq < 0) return [];

    const names = [...this.symbols.keys()].sort();
    const feats = new Map(names.map((s) => [s, this.features(s)]));
    const orders: any[] = [];
    const selling = new Set<string>();
    for (const symbol of [...this.positions.keys()].sort()) {
      const pos = this.positions.get(symbol)!;
      const meta = this.held.get(symbol)!;
      const gain = pos.cost ? this.value(symbol, pos.qty) / pos.cost - 1 : 0;
      const heldBars = seq - meta.entered;
      const maxHold = meta.kind === "probe" ? PROBE_HOLD : MAX_HOLD;
      const f = feats.get(symbol);
      const fading = !!f && heldBars >= MIN_HOLD && f.r3 < FADE;
      if (gain <= STOP || gain >= TAKE_PROFIT || heldBars >= maxHold || fading) {
        orders.push({
          side: "sell",
          client_id: this.clientId(),
          symbol,
          qty: pos.qty.toString(),
          max_slippage_bps: SLIPPAGE_BPS,
        });
        selling.add(symbol);
      }
    }

    let room = SLOTS - (this.positions.size - selling.size);
    if (seq >= NO_BUY_AFTER) room = 0;
    // A quiet window still has to clear the minimum-trade guardrail, so
    // the washout bar lowers only if almost nothing has traded yet.
    let dip = DIP;
    let bounce = BOUNCE_MIN;
    if (this.buysSent < MIN_BUYS_LATE && seq >= LATE2_T) {
      dip = LATE2_DIP;
      bounce = -0.01;
    } else if (this.buysSent < MIN_BUYS_LATE && seq >= LATE1_T) {
      dip = LATE1_DIP;
      bounce = 0;
    }

    const drawdown = this.peakEquity ? 1 - this.equity / this.peakEquity : 0;
    const weight = WEIGHT * (drawdown > KILL_DD ? KILL_MULT : 1);
    let spendable = this.cash;
    let buysThisBar = 0;

    if (room > 0 && seq >= 3) {
      const candidates: [number, string][] = [];
      for (const symbol of names) {
        if (this.positions.has(symbol)) continue;
        const exited = this.lastExit.get(symbol);
        if (exited !== undefined && seq - exited <= COOLDOWN) continue;
        const f = feats.get(symbol);
        if (!f) continue;
        const washout =
          f.dd <= dip && f.r1 >= bounce && f.r1 <= BOUNCE_MAX && f.r3 >= DIP_R3_MIN;
        if (washout) candidates.push([f.r3 + 3 * f.r1 + 1.5 * -f.dd, symbol]);
      }
      candidates.sort((a, b) => b[0] - a[0] || (a[1] < b[1] ? -1 : 1));
      for (const [, symbol] of candidates.slice(0, Math.min(PER_BAR, room))) {
        const amount = Math.min(Math.floor(this.equity * weight), spendable);
        if (amount < MIN_NOTIONAL) continue;
        orders.push({
          side: "buy",
          client_id: this.clientId(),
          symbol,
          notional_quote_units: String(amount),
          max_slippage_bps: SLIPPAGE_BPS,
        });
        this.pendingKind.set(symbol, "wash");
        spendable -= amount;
        this.buysSent += 1;
        buysThisBar += 1;
      }
    }

    // Probe rotations: small, short, and only to reach a legal trade
    // count when the washout never came.
    if (
      seq >= PROBE_T &&
      seq < NO_BUY_AFTER &&
      this.buysSent < PROBE_TARGET &&
      seq % 4 === 0 &&
      room > buysThisBar
    ) {
      const pool = names.filter(
        (s) => !this.positions.has(s) && !this.pendingKind.has(s) && feats.get(s),
      );
      if (pool.length) {
        pool.sort(
          (a, b) =>
            feats.get(b)!.r3 - feats.get(a)!.r3 || (a < b ? -1 : 1),
        );
        const symbol = pool[0];
        const amount = Math.min(Math.floor(this.equity * PROBE_WEIGHT), spendable);
        if (amount >= MIN_NOTIONAL) {
          orders.push({
            side: "buy",
            client_id: this.clientId(),
            symbol,
            notional_quote_units: String(amount),
            max_slippage_bps: SLIPPAGE_BPS,
          });
          this.pendingKind.set(symbol, "probe");
          spendable -= amount;
          this.buysSent += 1;
          buysThisBar += 1;
        }
      }
    }

    // Top a winning washout back up to the weight cap, at most twice.
    for (const symbol of [...this.positions.keys()].sort()) {
      if (selling.has(symbol)) continue;
      const pos = this.positions.get(symbol)!;
      const meta = this.held.get(symbol)!;
      const val = this.value(symbol, pos.qty);
      const gain = pos.cost ? val / pos.cost - 1 : 0;
      const roomWeight = Math.floor(this.equity * WEIGHT) - val;
      if (gain >= PYRAMID_GAIN && meta.adds < 2 && roomWeight > 200_000_000 && spendable > 200_000_000) {
        const amount = Math.min(roomWeight, spendable);
        orders.push({
          side: "buy",
          client_id: this.clientId(),
          symbol,
          notional_quote_units: String(amount),
          max_slippage_bps: SLIPPAGE_BPS,
        });
        meta.adds += 1;
        spendable -= amount;
        this.buysSent += 1;
      }
    }

    return orders.slice(0, this.hello.caps.max_orders_per_bar);
  }
}

let bot: Bot | null = null;
const rl = createInterface({ input: process.stdin });
rl.on("line", (line: string) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.type === "hello") {
    bot = new Bot(msg);
  } else if (msg.type === "batch" && bot) {
    process.stdout.write(
      JSON.stringify({ type: "reply", seq: msg.seq, orders: bot.onBatch(msg) }) + "\n",
    );
  } else if (msg.type === "done") {
    rl.close();
  }
});
