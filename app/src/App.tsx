import { useCallback, useEffect, useMemo, useState } from 'react'
import { PublicKey, Transaction, type TransactionInstruction } from '@solana/web3.js'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui'
import {

  ORACLE_URL,
  buyPositionIx,
  claimIx,
  createMarketIx,
  fetchAllMarkets,
  fetchMarket,
  fetchPosition,
  openPositionIx,
  payout,
  sol,
  type MarketState,
  type PositionState,
} from './calls'

const EXPLORER = (path: string) => `https://explorer.solana.com/${path}?cluster=devnet`

function useHashRoute() {
  const [hash, setHash] = useState(() => window.location.hash)
  useEffect(() => {
    const on = () => setHash(window.location.hash)
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])
  const m = hash.match(/^#\/m\/([1-9A-HJ-NP-Za-km-z]{32,44})$/)
  if (m) return { page: 'market' as const, market: m[1] }
  if (hash === '#/new') return { page: 'new' as const }
  return { page: 'home' as const }
}

/** Signs and sends instructions with the connected wallet, returns the signature. */
function useSend() {
  const { connection } = useConnection()
  const { publicKey, sendTransaction } = useWallet()
  return useCallback(
    async (ixs: TransactionInstruction[]) => {
      if (!publicKey) throw new Error('Connect a wallet first')
      const tx = new Transaction().add(...ixs)
      const sig = await sendTransaction(tx, connection)
      const bh = await connection.getLatestBlockhash()
      await connection.confirmTransaction({ signature: sig, ...bh }, 'confirmed')
      return sig
    },
    [connection, publicKey, sendTransaction],
  )
}

const errText = (e: unknown) => {
  const msg = e instanceof Error ? e.message : String(e)
  if (/0x1/.test(msg) && /insufficient/i.test(msg)) return 'Not enough devnet SOL. Get some at faucet.solana.com.'
  return msg
}

export function App() {
  const route = useHashRoute()
  return (
    <div className="wrap">
      <header>
        <a href="#/" className="logo">
          HajdaGo <b>Calls</b>
        </a>
        <WalletMultiButton />
      </header>
      <p className="banner">Hackathon experiment on Solana devnet. Test SOL only, no real money.</p>
      {route.page === 'home' && <Home />}
      {route.page === 'new' && <NewMarket />}
      {route.page === 'market' && <Market address={route.market} />}
      <footer>
        Stamps are checked by the HajdaGo oracle. <a href="https://github.com/mishka1989201-code/hajdago-calls">Source</a>
      </footer>
    </div>
  )
}

function Home() {
  const { connection } = useConnection()
  const [markets, setMarkets] = useState<{ address: PublicKey; state: MarketState }[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    fetchAllMarkets(connection).then(setMarkets, (e) => setError(errText(e)))
  }, [connection])
  return (
    <main>
      <section className="hero">
        <h1>Will your friend finish the city challenge?</h1>
        <p>
          A HajdaGo user sets a goal, like 3 new stamps by Sunday. Friends call YES or NO with test SOL. When time is up,
          the HajdaGo oracle counts the verified stamps and the winners split the pool.
        </p>
        <a className="btn primary" href="#/new">
          Create a call
        </a>
      </section>
      <h2>Calls</h2>
      {error && <p className="error">{error}</p>}
      {!markets && !error && <p className="muted">Loading…</p>}
      {markets?.length === 0 && <p className="muted">No calls yet. Create the first one.</p>}
      <ul className="list">
        {markets?.map(({ address, state }) => (
          <li key={address.toBase58()}>
            <a href={`#/m/${address.toBase58()}`}>
              <span>{state.question}</span>
              <small>
                {statusLabel(state)} · pool {sol(state.yesPool + state.noPool)} SOL
              </small>
            </a>
          </li>
        ))}
      </ul>
    </main>
  )
}

const DURATIONS = [
  { label: '10 minutes (demo)', seconds: 600 },
  { label: '1 day', seconds: 86_400 },
  { label: '3 days', seconds: 3 * 86_400 },
  { label: '7 days', seconds: 7 * 86_400 },
]

function NewMarket() {
  const { publicKey } = useWallet()
  const send = useSend()
  const [code, setCode] = useState('')
  const [target, setTarget] = useState(3)
  const [duration, setDuration] = useState(DURATIONS[3].seconds)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const deadline = useMemo(() => Math.floor(Date.now() / 1000) + duration, [duration])
  const question = `Will ${code || 'your friend'} collect ${target} new HajdaGo stamp${target === 1 ? '' : 's'} by ${new Date(
    deadline * 1000,
  ).toLocaleString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}?`
  const codeOk = /^[a-z0-9]{8}$/.test(code)

  const submit = async () => {
    if (!publicKey) return
    setBusy(true)
    setError('')
    try {
      const { ix, market } = createMarketIx({
        creator: publicKey,
        marketId: BigInt(Date.now()),
        code,
        question,
        target,
        deadline: Math.floor(Date.now() / 1000) + duration,
      })
      await send([ix])
      window.location.hash = `#/m/${market.toBase58()}`
    } catch (e) {
      setError(errText(e))
    } finally {
      setBusy(false)
    }
  }

  return (
    <main className="card">
      <h1>New call</h1>
      <label>
        HajdaGo friend code of the person taking the challenge
        <input
          value={code}
          maxLength={8}
          placeholder="8 letters or digits"
          onChange={(e) => setCode(e.target.value.toLowerCase().trim())}
        />
        <small className="muted">In HajdaGo: Friends → your code.</small>
      </label>
      <label>
        New stamps needed
        <input type="number" min={1} max={50} value={target} onChange={(e) => setTarget(Math.max(1, Number(e.target.value) || 1))} />
      </label>
      <label>
        Time to do it
        <select value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
          {DURATIONS.map((d) => (
            <option key={d.seconds} value={d.seconds}>
              {d.label}
            </option>
          ))}
        </select>
      </label>
      <p className="question">{question}</p>
      {!publicKey && <p className="muted">Connect a devnet wallet to create the call.</p>}
      {error && <p className="error">{error}</p>}
      <button className="btn primary" disabled={!publicKey || !codeOk || busy} onClick={submit}>
        {busy ? 'Creating…' : 'Create call'}
      </button>
    </main>
  )
}

function statusLabel(m: MarketState) {
  if (m.status === 'yes') return 'Done: YES won'
  if (m.status === 'no') return 'Not done: NO won'
  if (m.status === 'void') return 'Cancelled, refunds'
  return Date.now() / 1000 < m.deadline ? 'Open' : 'Waiting for the oracle'
}

interface OracleState {
  stamps?: number
  error?: string
  signature?: string
}

function Market({ address }: { address: string }) {
  const { connection } = useConnection()
  const { publicKey } = useWallet()
  const send = useSend()
  const market = useMemo(() => new PublicKey(address), [address])
  const [m, setM] = useState<MarketState | null | undefined>(undefined)
  const [pos, setPos] = useState<PositionState | null>(null)
  const [oracle, setOracle] = useState<OracleState | null>(null)
  const [amount, setAmount] = useState('0.1')
  const [busy, setBusy] = useState('')
  const [msg, setMsg] = useState<{ text: string; sig?: string; error?: boolean } | null>(null)
  const [now, setNow] = useState(() => Date.now() / 1000)

  const load = useCallback(async () => {
    setM(await fetchMarket(connection, market))
    setPos(publicKey ? await fetchPosition(connection, market, publicKey) : null)
    if (ORACLE_URL) {
      fetch(`${ORACLE_URL}?market=${address}`)
        .then((r) => r.json())
        .then(setOracle, () => setOracle({ error: 'Oracle is not reachable' }))
    }
  }, [connection, market, publicKey, address])

  useEffect(() => {
    load().catch((e) => setMsg({ text: errText(e), error: true }))
    const t = setInterval(() => setNow(Date.now() / 1000), 1000)
    return () => clearInterval(t)
  }, [load])

  if (m === undefined) return <p className="muted">Loading…</p>
  if (m === null) return <p className="error">This call does not exist on devnet.</p>

  const total = m.yesPool + m.noPool
  const yesShare = total === 0n ? 50 : Number((m.yesPool * 100n) / total)
  const open = m.status === 'open' && now < m.deadline
  const due = pos ? payout(m, pos) : 0n

  const run = async (label: string, fn: () => Promise<string | undefined>, done: string) => {
    setBusy(label)
    setMsg(null)
    try {
      const sig = await fn()
      setMsg({ text: done, sig })
      await load()
    } catch (e) {
      setMsg({ text: errText(e), error: true })
    } finally {
      setBusy('')
    }
  }

  const buy = (yes: boolean) =>
    run(
      yes ? 'yes' : 'no',
      () => {
        const lamports = BigInt(Math.round(Number(amount) * 1e9))
        if (!publicKey || lamports <= 0n) throw new Error('Enter an amount')
        const ixs = pos ? [] : [openPositionIx(market, publicKey)]
        return send([...ixs, buyPositionIx(market, publicKey, yes, lamports)])
      },
      `You called ${yes ? 'YES' : 'NO'} with ${amount} SOL.`,
    )

  const claim = () => run('claim', () => send([claimIx(market, publicKey!)]), `Claimed ${sol(due)} SOL.`)

  const resolve = () =>
    run(
      'resolve',
      async () => {
        const r = await fetch(ORACLE_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ market: address }),
        })
        const body = (await r.json()) as OracleState
        if (!r.ok || body.error) throw new Error(body.error ?? `Oracle error ${r.status}`)
        return body.signature
      },
      'The oracle checked the stamps and resolved the call.',
    )

  const share = async () => {
    const url = window.location.href
    if (navigator.share) await navigator.share({ title: 'HajdaGo Calls', text: m.question, url }).catch(() => {})
    else {
      await navigator.clipboard.writeText(url)
      setMsg({ text: 'Link copied.' })
    }
  }

  return (
    <main className="card">
      <p className="muted">
        {statusLabel(m)} · {open ? `ends in ${left(m.deadline - now)}` : `ended ${new Date(m.deadline * 1000).toLocaleString('en-GB')}`}
      </p>
      <h1>{m.question}</h1>

      <div className="progress">
        <div>
          <b>{oracle?.stamps ?? '?'}</b> / {m.target} new stamps
        </div>
        {!ORACLE_URL && <small className="muted">Oracle URL is not set, progress unknown.</small>}
        {oracle?.error && <small className="muted">{oracle.error}</small>}
      </div>

      <div className="pool">
        <div className="bar">
          <span style={{ width: `${yesShare}%` }} />
        </div>
        <div className="pool-row">
          <span>YES {sol(m.yesPool)} SOL</span>
          <span>NO {sol(m.noPool)} SOL</span>
        </div>
      </div>

      {pos && (
        <p>
          Your call: {pos.yes > 0n && <>YES {sol(pos.yes)} SOL </>}
          {pos.no > 0n && <>NO {sol(pos.no)} SOL</>}
          {pos.claimed && ' · claimed'}
        </p>
      )}

      {open && (
        <div className="buy">
          <label>
            Stake (devnet SOL)
            <input type="number" min="0.01" step="0.01" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </label>
          <div className="buttons">
            <button className="btn yes" disabled={!publicKey || !!busy} onClick={() => buy(true)}>
              {busy === 'yes' ? '…' : 'Call YES'}
            </button>
            <button className="btn no" disabled={!publicKey || !!busy} onClick={() => buy(false)}>
              {busy === 'no' ? '…' : 'Call NO'}
            </button>
          </div>
          {!publicKey && <p className="muted">Connect a devnet wallet to make a call.</p>}
        </div>
      )}

      {m.status === 'open' && !open && (
        <button className="btn primary" disabled={!ORACLE_URL || !!busy} onClick={resolve}>
          {busy === 'resolve' ? 'Checking stamps…' : 'Ask the oracle to settle'}
        </button>
      )}

      {m.status !== 'open' && pos && !pos.claimed && due > 0n && (
        <button className="btn primary" disabled={!!busy} onClick={claim}>
          {busy === 'claim' ? '…' : `Claim ${sol(due)} SOL`}
        </button>
      )}

      {msg && (
        <p className={msg.error ? 'error' : 'ok'}>
          {msg.text} {msg.sig && <a href={EXPLORER(`tx/${msg.sig}`)}>View transaction</a>}
        </p>
      )}

      <div className="links">
        <button className="btn ghost" onClick={share}>
          Share with friends
        </button>
        <a href={EXPLORER(`address/${address}`)}>Market on Explorer</a>
      </div>
    </main>
  )
}

function left(s: number) {
  const d = Math.floor(s / 86_400)
  const h = Math.floor((s % 86_400) / 3600)
  const mm = Math.floor((s % 3600) / 60)
  const ss = Math.floor(s % 60)
  if (d) return `${d}d ${h}h`
  if (h) return `${h}h ${mm}m`
  return `${mm}m ${ss}s`
}

