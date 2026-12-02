import { describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { Keypair, PublicKey } from '@solana/web3.js'
import {
  PROGRAM_ID,
  bs58encode,
  buyPositionIx,
  createMarketIx,
  decodeMarket,
  decodePosition,
  encodeMarketForTest,
  marketPda,
  openPositionIx,
  payout,
  type MarketState,
} from './calls'

const disc = (name: string) => [...createHash('sha256').update(`global:${name}`).digest().subarray(0, 8)]

const sample = (): MarketState => ({
  creator: Keypair.generate().publicKey,
  oracle: Keypair.generate().publicKey,
  marketId: 1733130000000n,
  code: 'ab12cd34',
  question: 'Will ab12cd34 collect 3 new HajdaGo stamps by Sun?',
  target: 3,
  start: 1_764_000_000,
  deadline: 1_764_600_000,
  yesPool: 300_000_000n,
  noPool: 100_000_000n,
  status: 'open',
})

describe('instruction encoding', () => {
  it('uses the Anchor discriminators', () => {
    const user = Keypair.generate().publicKey
    const { ix } = createMarketIx({ creator: user, marketId: 7n, code: 'ab12cd34', question: 'q', target: 3, deadline: 100 })
    expect([...ix.data.subarray(0, 8)]).toEqual(disc('create_market'))
    expect([...openPositionIx(ix.keys[0].pubkey, user).data]).toEqual(disc('open_position'))
    const buy = buyPositionIx(ix.keys[0].pubkey, user, true, 5n)
    expect([...buy.data.subarray(0, 8)]).toEqual(disc('buy_position'))
    expect([...buy.data.subarray(8)]).toEqual([1, 5, 0, 0, 0, 0, 0, 0, 0])
  })

  it('encodes create_market args in program order', () => {
    const user = Keypair.generate().publicKey
    const { ix, market } = createMarketIx({ creator: user, marketId: 7n, code: 'abc', question: 'hi', target: 513, deadline: 1 })
    expect(market.equals(marketPda(user, 7n))).toBe(true)
    const d = ix.data
    expect([...d.subarray(8, 16)]).toEqual([7, 0, 0, 0, 0, 0, 0, 0])
    expect([...d.subarray(16, 23)]).toEqual([3, 0, 0, 0, 97, 98, 99])
    expect([...d.subarray(23, 29)]).toEqual([2, 0, 0, 0, 104, 105])
    expect([...d.subarray(29, 31)]).toEqual([1, 2])
    expect(d.length).toBe(31 + 8 + 32)
  })
})

describe('account decoding', () => {
  it('round-trips a market', () => {
    const m = sample()
    expect(decodeMarket(encodeMarketForTest(m))).toEqual(m)
  })

  it('reads a position after market and user keys', () => {
    const data = new Uint8Array(8 + 64 + 8 + 8 + 2)
    const view = new DataView(data.buffer)
    view.setBigUint64(72, 11n, true)
    view.setBigUint64(80, 22n, true)
    data[88] = 1
    expect(decodePosition(data)).toEqual({ yes: 11n, no: 22n, claimed: true })
  })
})

describe('payout', () => {
  const m = { yesPool: 300n, noPool: 100n }
  it('splits the pool among winners', () => {
    expect(payout({ ...m, status: 'yes' }, { yes: 150n, no: 0n })).toBe(200n)
    expect(payout({ ...m, status: 'no' }, { yes: 150n, no: 0n })).toBe(0n)
    expect(payout({ ...m, status: 'no' }, { yes: 0n, no: 100n })).toBe(400n)
  })
  it('refunds when void or nobody won', () => {
    expect(payout({ ...m, status: 'void' }, { yes: 5n, no: 7n })).toBe(12n)
    expect(payout({ yesPool: 0n, noPool: 100n, status: 'yes' }, { yes: 0n, no: 100n })).toBe(100n)
  })
  it('pays nothing while open', () => {
    expect(payout({ ...m, status: 'open' }, { yes: 1n, no: 1n })).toBe(0n)
  })
})

describe('base58', () => {
  it('matches web3.js', () => {
    const k = Keypair.generate().publicKey
    expect(bs58encode(k.toBytes())).toBe(k.toBase58())
    expect(bs58encode(PROGRAM_ID.toBytes())).toBe(PROGRAM_ID.toBase58())
    expect(bs58encode(new PublicKey(new Uint8Array(32)).toBytes())).toBe('11111111111111111111111111111111')
  })
})
