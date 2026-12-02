// HajdaGo Calls oracle (Supabase Edge Function, Deno).
//
// GET  ?market=<pubkey>  -> market state + how many new verified stamps the
//                           challenged user has so far (count only, no places).
// POST {"market": "<pubkey>"} -> after the deadline, counts the stamps and
//                           sends `resolve(1 | 0)` signed by the oracle key.
//
// Read-only on HajdaGo data: it reads profiles.code -> user_id and
// user_data.passport.stamps. It never writes to the HajdaGo database.
//
// Secrets (Supabase -> Edge Functions -> Secrets):
//   ORACLE_SECRET_KEY  JSON array of the oracle keypair (devnet only)
//   SOLANA_RPC_URL     optional, defaults to devnet
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided by Supabase.

import { createClient } from 'npm:@supabase/supabase-js@2.49.4'
import {
  Connection,
  Keypair,
  PublicKey,
  Transaction,
  TransactionInstruction,
} from 'npm:@solana/web3.js@1.98.0'
import { countNewStamps, decodeMarket, RESOLVE_DISCRIMINATOR } from './market.ts'

const PROGRAM_ID = new PublicKey('2GNT3poAdiDQazRT7XrTCw6sPPPCPvY8nBRu9MEWP46i')

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors })
  try {
    const url = new URL(req.url)
    const marketArg =
      req.method === 'POST' ? ((await req.json()) as { market?: string }).market : url.searchParams.get('market')
    if (!marketArg) return json({ error: 'market is required' }, 400)

    let marketKey: PublicKey
    try {
      marketKey = new PublicKey(marketArg)
    } catch {
      return json({ error: 'bad market address' }, 400)
    }

    const conn = new Connection(Deno.env.get('SOLANA_RPC_URL') ?? 'https://api.devnet.solana.com', 'confirmed')
    const info = await conn.getAccountInfo(marketKey)
    if (!info || !info.owner.equals(PROGRAM_ID)) return json({ error: 'not a HajdaGo Calls market' }, 404)
    const market = decodeMarket(new Uint8Array(info.data))

    const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false },
    })
    const { data: profile } = await db
      .from('profiles')
      .select('user_id')
      .eq('code', market.challengeId.toLowerCase())
      .maybeSingle()
    if (!profile) return json({ error: 'unknown HajdaGo friend code' }, 404)
    const { data: row } = await db.from('user_data').select('passport').eq('user_id', profile.user_id).maybeSingle()
    const count = countNewStamps(row?.passport, market.start, market.deadline)

    const now = Math.floor(Date.now() / 1000)
    const state = {
      market: marketKey.toBase58(),
      question: market.question,
      target: market.target,
      stamps: count,
      deadline: market.deadline,
      yesPool: market.yesPool.toString(),
      noPool: market.noPool.toString(),
      status: market.status,
    }
    if (req.method !== 'POST') return json(state)

    if (market.status !== 'open') return json({ ...state, note: 'already resolved' })
    if (now < market.deadline) return json({ ...state, error: 'deadline has not passed' }, 409)

    const oracle = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(Deno.env.get('ORACLE_SECRET_KEY')!)))
    if (!oracle.publicKey.equals(market.oracle)) return json({ error: 'this market uses another oracle' }, 403)

    const outcome = count >= market.target ? 1 : 0
    const ix = new TransactionInstruction({
      programId: PROGRAM_ID,
      keys: [
        { pubkey: marketKey, isSigner: false, isWritable: true },
        { pubkey: oracle.publicKey, isSigner: true, isWritable: false },
      ],
      data: new Uint8Array([...RESOLVE_DISCRIMINATOR, outcome]),
    })
    const tx = new Transaction().add(ix)
    tx.feePayer = oracle.publicKey
    tx.recentBlockhash = (await conn.getLatestBlockhash()).blockhash
    tx.sign(oracle)
    const sig = await conn.sendRawTransaction(tx.serialize())
    await conn.confirmTransaction(sig, 'confirmed')
    return json({ ...state, status: outcome === 1 ? 'yes' : 'no', signature: sig })
  } catch (e) {
    return json({ error: String((e as Error).message ?? e) }, 500)
  }
})
