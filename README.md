# HajdaGo Calls

Friends predict each other's city challenges in [HajdaGo](https://hajdago.app), a live city-walk app. YES/NO markets on Solana, settled by the app's own verified check-in data.

Built for the Solana **Perps and Prediction Markets** hackathon (Dec 2-8, 2026). **Devnet only, test tokens, no real money.**

- Live app (devnet): https://hajdago-calls.vercel.app
- Demo video: https://youtu.be/srPUOZTxY4U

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

- `create_market(market_id, challenge_id, question, target, deadline, oracle)`: PDA `["market", creator, market_id]`. `challenge_id` is the HajdaGo friend code of the person taking the challenge; `target` is how many new stamps they need between creation (`start`) and `deadline`
- `open_position`: PDA `["position", market, user]`, sent with the first stake
- `buy_position(side, amount)`: stake lamports on YES (`true`) or NO (`false`) before the deadline
- `resolve(outcome)`: only the market's oracle key; `1` YES, `0` NO after the deadline, `2` VOID at any time
- `claim`: parimutuel payout, winners split the whole pool pro rata; if nobody backed the winning side, or the market is void, stakes are refunded

## Oracle

[`oracle/supabase/functions/calls-oracle`](oracle/supabase/functions/calls-oracle) is a Supabase Edge Function next to the HajdaGo database.

- `GET ?market=<address>` returns the market and how many new verified stamps the user has so far (a count, never places).
- `POST {"market": "<address>"}` after the deadline counts the stamps and sends `resolve(1)` if `count >= target`, else `resolve(0)`, signed by the oracle key.
- Read-only on HajdaGo data: `profiles.code` to `user_id`, then `user_data.passport.stamps`. Stamps count when their time falls between `start` and `deadline`.
- Secrets: `ORACLE_SECRET_KEY` (devnet keypair as a JSON array, never in git), optional `SOLANA_RPC_URL`. Oracle public key: `8FQsd8bGpcGKJ8N44ZYfruyv8nGQce1FcP6SKzCArgGe`.

## Web app

[`app/`](app) is a Vite + React page with Solana wallet-adapter (Solflare, Phantom and other Wallet Standard wallets on devnet). Create a call, share the link, call YES or NO, ask the oracle to settle, claim.

```
cd app
npm ci
cp .env.example .env.local   # set VITE_ORACLE_URL
npm run dev
npm test
```

## Why Solana

Stakes are a few cents, so fees and confirmation time have to be close to zero. Wallets like Solflare are already on our users' phones, and a market link can be opened straight from a group chat.

## What was built during the hackathon

Everything in this repository. HajdaGo itself (walks, city passport with stamps, friends, chat; web + App Store) existed before and had no Solana integration. HajdaGo Calls runs as a separate web deploy and is not part of the store apps.

## Run the tests

```
cargo test              # program (payout logic)
cd app && npm test      # client encoding, decoding, payout
```

## Limits

Anyone who knows a friend code can create a call on it; friend codes are only shared between friends, which is fine for a devnet experiment. A production version would let the challenged user approve the call from the app.


Devnet and test tokens only. Real-money markets need a licence in Poland, so the next step is points-based markets and a legal check before any mainnet version.
