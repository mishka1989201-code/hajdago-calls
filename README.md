# HajdaGo Calls

Friends predict each other's city challenges in [HajdaGo](https://hajdago.app), a live city-walk app. YES/NO markets on Solana, settled by the app's own verified check-in data.

Built for the Solana **Perps and Prediction Markets** hackathon (Dec 2-8, 2026). **Devnet only, test tokens, no real money.**

## How it works

1. A HajdaGo user sets a weekly challenge, e.g. "3 new stamps by Sunday".
2. A YES/NO market is created on Solana devnet.
3. Friends connect a wallet (Solflare, Phantom) and take YES or NO.
4. HajdaGo already verifies stamps by location. At the deadline the HajdaGo oracle reads the verified stamps and resolves the market on-chain.
5. Winners claim their share of the pool.

## Program

| | |
| --- | --- |
| Cluster | devnet |
| Program ID | [`2GNT3poAdiDQazRT7XrTCw6sPPPCPvY8nBRu9MEWP46i`](https://explorer.solana.com/address/2GNT3poAdiDQazRT7XrTCw6sPPPCPvY8nBRu9MEWP46i?cluster=devnet) |
| Framework | Anchor 1.x |
| Source | [`programs/hajdago_calls/src/lib.rs`](programs/hajdago_calls/src/lib.rs) |

Instructions:

- `create_market(market_id, challenge_id, question, deadline, oracle)`: PDA `["market", creator, market_id]`
- `open_position`: PDA `["position", market, user]`, sent with the first stake
- `buy_position(side, amount)`: stake lamports on YES (`true`) or NO (`false`) before the deadline
- `resolve(outcome)`: only the market's oracle key; `1` YES, `0` NO after the deadline, `2` VOID at any time
- `claim`: parimutuel payout, winners split the whole pool pro rata; if nobody backed the winning side, or the market is void, stakes are refunded

## Why Solana

Stakes are a few cents, so fees and confirmation time have to be close to zero. Wallets like Solflare are already on our users' phones, and a market link can be opened straight from a group chat.

## What was built during the hackathon

Everything in this repository. HajdaGo itself (walks, city passport with stamps, friends, chat; web + App Store) existed before and had no Solana integration. HajdaGo Calls runs as a separate web deploy and is not part of the store apps.

## Run the tests

```
cargo test
```

## Limits

Devnet and test tokens only. Real-money markets need a licence in Poland, so the next step is points-based markets and a legal check before any mainnet version.
