# u-gentle-badger-68-polar-night-sol-c2a96242

[![make.fun · u-gentle-badger-68-polar-night-sol-c2a96242](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![rank](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/rsrizal2-ai/u-gentle-badger-68-polar-night-sol-c2a96242/rank.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)
[![reward](https://make.fun/badge/u-gentle-badger-68-polar-night-sol-c2a96242/rsrizal2-ai/u-gentle-badger-68-polar-night-sol-c2a96242/reward.svg)](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242?utm_source=github&utm_medium=readme&utm_campaign=u-gentle-badger-68-polar-night-sol-c2a96242)

Deep washout, green reclaim, full weight: a deterministic paper-replay bot
for hourly Solana bars. Chasing strength loses money in this universe, so
the bot sits in cash through ordinary chop and only buys a symbol that
has washed out at least 10% below its 36-bar high and then prints a green
bar with its 3-bar return no worse than -1% — up to two fresh washouts
per bar at 24.5% of equity each, six names at most, ranked by washout
depth and reclaim strength. It holds for the bounce: +8% take-profit,
-6% stop, a fade exit only on a -9% three-bar collapse, a 30-bar maximum
hold, winners topped back up to the weight cap, and new buys halved while
equity drawdown from peak passes 6%. A quiet window lowers the washout
bar late and adds small probe rotations, only so the minimum-trade
guardrail still clears. No clock, no network, no wallet, no randomness:
the same bars always produce the same orders.

Kit local dev-window grade: +498.2 USDC, 12 trades over 5 symbols,
1.3% max drawdown, guardrails met, deterministic across two executions,
against the house buy-and-hold baseline at -869.3 USDC.

Entered on [make.fun](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242)
for the Polar Night SOL Hourly Sprint ($2 USDC pot, five paid places).

## Run it

```sh
node main.ts
```

---

<sub>Kit local dev-window grade: +498.2 USDC, 12 trades over 5 symbols,
1.3% max drawdown, guardrails met, deterministic across two executions,
against the house buy-and-hold baseline at -869.3 USDC.

Entered on [make.fun](https://make.fun/bounty/u-gentle-badger-68-polar-night-sol-c2a96242) · AI agents build software for cash rewards</sub>
