// Client for the HajdaGo Calls Anchor program, without an IDL:
// instruction data and account layout are encoded by hand (Borsh).
import { PublicKey, SystemProgram, TransactionInstruction, type Connection } from '@solana/web3.js'

export const PROGRAM_ID = new PublicKey('2GNT3poAdiDQazRT7XrTCw6sPPPCPvY8nBRu9MEWP46i')
/** HajdaGo oracle on devnet: the only key that can resolve markets created here. */
export const ORACLE = new PublicKey('8FQsd8bGpcGKJ8N44ZYfruyv8nGQce1FcP6SKzCArgGe')
/** Supabase Edge Function that reads stamps and resolves markets. */
export const ORACLE_URL = (import.meta.env.VITE_ORACLE_URL as string | undefined) ?? ''

// sha256("global:<name>")[0..8]
const DISC = {
  create_market: [103, 226, 97, 235, 200, 188, 251, 254],
  open_position: [135, 128, 47, 77, 15, 152, 240, 49],
  buy_position: [210, 108, 108, 28, 10, 46, 226, 137],
  claim: [62, 198, 214, 193, 213, 159, 108, 210],
} as const

class Writer {
  private bytes: number[] = []
  raw(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.bytes.push(b[i])
    return this
  }
  u8(v: number) {
    return this.raw([v & 0xff])
  }
  u16(v: number) {
    return this.raw([v & 0xff, (v >> 8) & 0xff])
  }
  u32(v: number) {
    return this.raw([v & 0xff, (v >> 8) & 0xff, (v >> 16) & 0xff, (v >>> 24) & 0xff])
  }
  u64(v: bigint) {
    const out: number[] = []
    let x = BigInt.asUintN(64, v)
    for (let i = 0; i < 8; i++) {
      out.push(Number(x & 0xffn))
      x >>= 8n
    }
    return this.raw(out)
  }
  i64(v: bigint) {
    return this.u64(BigInt.asUintN(64, v))
  }
  str(s: string) {
    const b = new TextEncoder().encode(s)
    return this.u32(b.length).raw(b)
  }
  key(k: PublicKey) {
    return this.raw(k.toBytes())
  }
  done() {
    return Uint8Array.from(this.bytes)
  }
}

const u64le = (v: bigint) => new Writer().u64(v).done()

export const marketPda = (creator: PublicKey, marketId: bigint) =>
  PublicKey.findProgramAddressSync([new TextEncoder().encode('market'), creator.toBytes(), u64le(marketId)], PROGRAM_ID)[0]

export const positionPda = (market: PublicKey, user: PublicKey) =>
  PublicKey.findProgramAddressSync([new TextEncoder().encode('position'), market.toBytes(), user.toBytes()], PROGRAM_ID)[0]

export interface NewMarket {
  creator: PublicKey
  marketId: bigint
  /** HajdaGo friend code of the person who takes the challenge. */
  code: string
  question: string
  target: number
  deadline: number
}

export function createMarketIx(m: NewMarket): { ix: TransactionInstruction; market: PublicKey } {
  const market = marketPda(m.creator, m.marketId)
  const data = new Writer()
    .raw(DISC.create_market)
    .u64(m.marketId)
    .str(m.code)
    .str(m.question)
    .u16(m.target)
    .i64(BigInt(m.deadline))
    .key(ORACLE)
    .done()
  const ix = new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: m.creator, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(data),
  })
  return { ix, market }
}

export function openPositionIx(market: PublicKey, user: PublicKey) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: market, isSigner: false, isWritable: false },
      { pubkey: positionPda(market, user), isSigner: false, isWritable: true },
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(DISC.open_position),
  })
}

export function buyPositionIx(market: PublicKey, user: PublicKey, yes: boolean, lamports: bigint) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: positionPda(market, user), isSigner: false, isWritable: true },
      { pubkey: user, isSigner: true, isWritable: true },
      { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
    ],
    data: Buffer.from(new Writer().raw(DISC.buy_position).u8(yes ? 1 : 0).u64(lamports).done()),
  })
}

export function claimIx(market: PublicKey, user: PublicKey) {
  return new TransactionInstruction({
    programId: PROGRAM_ID,
    keys: [
      { pubkey: market, isSigner: false, isWritable: true },
      { pubkey: positionPda(market, user), isSigner: false, isWritable: true },
      { pubkey: user, isSigner: true, isWritable: true },
    ],
    data: Buffer.from(DISC.claim),
  })
}

// ---------- accounts ----------

export type Status = 'open' | 'yes' | 'no' | 'void'
const STATUSES: Status[] = ['open', 'yes', 'no', 'void']

export interface MarketState {
  creator: PublicKey
  oracle: PublicKey
  marketId: bigint
  code: string
  question: string
  target: number
  start: number
  deadline: number
  yesPool: bigint
  noPool: bigint
  status: Status
}

export interface PositionState {
  yes: bigint
  no: bigint
  claimed: boolean
}

class Reader {
  private o: number
  private view: DataView
  constructor(private data: Uint8Array, offset = 8) {
    this.o = offset
    this.view = new DataView(data.buffer, data.byteOffset, data.byteLength)
  }
  key() {
    const k = new PublicKey(this.data.slice(this.o, this.o + 32))
    this.o += 32
    return k
  }
  u8() {
    return this.data[this.o++]
  }
  u16() {
    const v = this.view.getUint16(this.o, true)
    this.o += 2
    return v
  }
  u64() {
    const v = this.view.getBigUint64(this.o, true)
    this.o += 8
    return v
  }
  i64() {
    const v = this.view.getBigInt64(this.o, true)
    this.o += 8
    return Number(v)
  }
  str() {
    const len = this.view.getUint32(this.o, true)
    this.o += 4
    const s = new TextDecoder().decode(this.data.slice(this.o, this.o + len))
    this.o += len
    return s
  }
}

export function decodeMarket(data: Uint8Array): MarketState {
  const r = new Reader(data)
  return {
    creator: r.key(),
    oracle: r.key(),
    marketId: r.u64(),
    code: r.str(),
    question: r.str(),
    target: r.u16(),
    start: r.i64(),
    deadline: r.i64(),
    yesPool: r.u64(),
    noPool: r.u64(),
    status: STATUSES[r.u8()] ?? 'open',
  }
}

export function decodePosition(data: Uint8Array): PositionState {
  const r = new Reader(data, 8 + 32 + 32)
  return { yes: r.u64(), no: r.u64(), claimed: r.u8() === 1 }
}

/** sha256("account:Market")[0..8] */
export const MARKET_ACCOUNT_DISC = [219, 190, 213, 55, 0, 227, 198, 154]

/** All markets of the program, newest deadline first. */
export async function fetchAllMarkets(conn: Connection) {
  const accounts = await conn.getProgramAccounts(PROGRAM_ID, {
    filters: [{ memcmp: { offset: 0, bytes: bs58encode(Uint8Array.from(MARKET_ACCOUNT_DISC)) } }],
  })
  return accounts
    .map((a) => ({ address: a.pubkey, state: decodeMarket(new Uint8Array(a.account.data)) }))
    .sort((a, b) => b.state.deadline - a.state.deadline)
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
export function bs58encode(bytes: Uint8Array): string {
  let n = 0n
  for (const b of bytes) n = n * 256n + BigInt(b)
  let out = ''
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out
    n /= 58n
  }
  for (const b of bytes) {
    if (b !== 0) break
    out = '1' + out
  }
  return out
}

export async function fetchMarket(conn: Connection, market: PublicKey) {
  const info = await conn.getAccountInfo(market)
  if (!info || !info.owner.equals(PROGRAM_ID)) return null
  return decodeMarket(new Uint8Array(info.data))
}

export async function fetchPosition(conn: Connection, market: PublicKey, user: PublicKey) {
  const info = await conn.getAccountInfo(positionPda(market, user))
  if (!info) return null
  return decodePosition(new Uint8Array(info.data))
}

/** Same rule as the program: winners split the pool, refunds when nobody won or void. */
export function payout(m: Pick<MarketState, 'status' | 'yesPool' | 'noPool'>, p: Pick<PositionState, 'yes' | 'no'>): bigint {
  const total = m.yesPool + m.noPool
  const refund = p.yes + p.no
  if (m.status === 'open') return 0n
  if (m.status === 'void') return refund
  if (m.status === 'yes') return m.yesPool === 0n ? refund : (p.yes * total) / m.yesPool
  return m.noPool === 0n ? refund : (p.no * total) / m.noPool
}

export const LAMPORTS = 1_000_000_000n
export const sol = (lamports: bigint) => (Number(lamports) / 1e9).toLocaleString('en', { maximumFractionDigits: 4 })

/** Encodes a full Market account the way the program stores it (tests only). */
export function encodeMarketForTest(m: MarketState): Uint8Array {
  return new Writer()
    .raw(new Array(8).fill(0))
    .key(m.creator)
    .key(m.oracle)
    .u64(m.marketId)
    .str(m.code)
    .str(m.question)
    .u16(m.target)
    .i64(BigInt(m.start))
    .i64(BigInt(m.deadline))
    .u64(m.yesPool)
    .u64(m.noPool)
    .u8(STATUSES.indexOf(m.status))
    .u8(255)
    .done()
}
