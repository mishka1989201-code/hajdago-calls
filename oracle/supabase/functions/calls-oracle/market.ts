// Decoding of the on-chain Market account and the stamp count.
// Kept free of network code so it can be unit-tested.

import { PublicKey } from 'npm:@solana/web3.js@1.98.0'

/** sha256("global:resolve")[0..8], Anchor's instruction discriminator. */
export const RESOLVE_DISCRIMINATOR = [246, 150, 236, 206, 108, 63, 58, 10]

export type MarketStatus = 'open' | 'yes' | 'no' | 'void'

export interface Market {
  creator: PublicKey
  oracle: PublicKey
  marketId: bigint
  challengeId: string
  question: string
  target: number
  start: number
  deadline: number
  yesPool: bigint
  noPool: bigint
  status: MarketStatus
}

const STATUSES: MarketStatus[] = ['open', 'yes', 'no', 'void']

export function decodeMarket(data: Uint8Array): Market {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  let o = 8 // account discriminator
  const key = () => {
    const k = new PublicKey(data.slice(o, o + 32))
    o += 32
    return k
  }
  const u64 = () => {
    const v = view.getBigUint64(o, true)
    o += 8
    return v
  }
  const i64 = () => {
    const v = Number(view.getBigInt64(o, true))
    o += 8
    return v
  }
  const str = () => {
    const len = view.getUint32(o, true)
    o += 4
    const s = new TextDecoder().decode(data.slice(o, o + len))
    o += len
    return s
  }
  const creator = key()
  const oracle = key()
  const marketId = u64()
  const challengeId = str()
  const question = str()
  const target = view.getUint16(o, true)
  o += 2
  const start = i64()
  const deadline = i64()
  const yesPool = u64()
  const noPool = u64()
  const status = STATUSES[data[o]] ?? 'open'
  return { creator, oracle, marketId, challengeId, question, target, start, deadline, yesPool, noPool, status }
}

/** Distinct stamps with a check-in time between start and deadline (unix seconds). */
export function countNewStamps(passport: unknown, start: number, deadline: number): number {
  const stamps = (passport as { stamps?: unknown })?.stamps
  if (!Array.isArray(stamps)) return 0
  const ids = new Set<string>()
  for (const s of stamps) {
    if (!s || typeof s !== 'object') continue
    const { id, at } = s as { id?: unknown; at?: unknown }
    if (typeof id !== 'string' || typeof at !== 'string') continue
    const t = Date.parse(at) / 1000
    if (Number.isFinite(t) && t >= start && t <= deadline) ids.add(id)
  }
  return ids.size
}
