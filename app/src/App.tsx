import { useCallback, useEffect, useMemo, useState } from 'react'
import { PublicKey, Transaction, type TransactionInstruction } from '@solana/web3.js'
import { useConnection, useWallet } from '@solana/wallet-adapter-react'
import { WalletMultiButton } from '@solana/wallet-adapter-react-ui'
import { A11yPanel } from './ui/A11yPanel'
import { ThemeToggle } from './ui/ThemeToggle'
import { CheckIcon, PinIcon } from './ui/icons'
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
    <div className="ck">
      <a className="ds-skip" href="#main">
        Skip to content
      </a>
      <div className="ck__wrap">
        <header className="ck__top">
          <a href="#/" className="ck__brand">
            <span className="ck__mark">
              <PinIcon width={16} height={16} />
            </span>
            <span>
              HajdaGo <b>Calls</b>
            </span>
          </a>
          <span className="ck__tag">Solana devnet</span>
          <ThemeToggle />
          <WalletMultiButton />
        </header>
        <p className="ck__banner">Hackathon experiment on Solana devnet. Test SOL only, no real money.</p>
        <main id="main" tabIndex={-1}>
          {route.page === 'home' && <Home />}
          {route.page === 'new' && <NewMarket />}
          {route.page === 'market' && <Market address={route.market} />}
        </main>
        <footer className="ck__foot">
          Stamps are checked by the HajdaGo oracle. <a href="https://github.com/mishka1989201-code/hajdago-calls">Source</a>
        </footer>
      </div>
      <A11yPanel />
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
    <div className="ck__main" style={{ maxWidth: 'none' }}>
      <section className="ck__stage" data-read="section">
        <h1 className="ck__title">Will your friend finish the city challenge?</h1>
        <p className="ck__lead">
          A HajdaGo user sets a goal, like 3 new stamps by Sunday. Friends call YES or NO with test SOL. When time is up, the
          HajdaGo oracle counts the verified stamps and the winners split the pool.
        </p>
        <div className="ds-actions">
          <a className="ds-btn ds-btn--primary" href="#/new">
            Create a call
          </a>
        </div>
      </section>
      <section className="ck__sec" data-read="section">
        <h2 className="ck__h">
          <span className="ck__n">01</span> Calls
        </h2>
        {error && <p className="ds-msg ds-msg--error">{error}</p>}
        {!markets && !error && <p className="ds-muted">Loading…</p>}
        {markets?.length === 0 && <p className="ds-muted">No calls yet. Create the first one.</p>}
        <ul className="ds-calls">
          {markets?.map(({ address, state }) => (
            <li key={address.toBase58()}>
              <a className="ds-call" href={`#/m/${address.toBase58()}`}>
                <span className="ds-call__text">
                  <span className="ds-call__q">{state.question}</span>
                  <span className="ds-call__meta">
                    {statusLabel(state)} · pool {sol(state.yesPool + state.noPool)} SOL
                  </span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </div>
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
    <div className="ck__split">
      <aside className="ck__aside" aria-label="Call preview">
        <div className="ds-sum" data-read="summary">
          <div className="ds-sum__eyebrow">
            <span>Call preview</span>
            <i>Draft</i>
          </div>
          <p className="ds-sum__q">{question}</p>
          <div className="ds-sum__rows">
            <div className="ds-sum__row">
              <span>Target</span>
              <span>
                {target} stamp{target === 1 ? '' : 's'}
              </span>
            </div>
            <div className="ds-sum__row">
              <span>Deadline</span>
              <span>{DURATIONS.find((d) => d.seconds === duration)?.label}</span>
            </div>
            <div className="ds-sum__row">
              <span>Settled by</span>
              <span>HajdaGo oracle</span>
            </div>
          </div>
          <p className="ds-sum__trust">Test SOL only</p>
        </div>
      </aside>
      <div className="ck__main">
        <section className="ck__stage" data-read="section">
          <h1 className="ck__h">
            <span className="ck__n">01</span> New call
          </h1>
          <label className={`ds-field${code && !codeOk ? ' ds-field--error' : codeOk ? ' ds-field--valid' : ''}`}>
            <span className="ds-field__label">HajdaGo friend code</span>
            <span className="ds-field__box">
              <input
                className="ds-field__input ds-mono"
                value={code}
                maxLength={8}
                placeholder="8 letters or digits"
                autoComplete="off"
                aria-describedby="code-hint"
                onChange={(e) => setCode(e.target.value.toLowerCase().trim())}
              />
              {codeOk && (
                <span className="ds-field__valid">
                  <CheckIcon width={18} height={18} />
                </span>
              )}
            </span>
            <span className="ds-field__hint" id="code-hint">
              The person taking the challenge. In HajdaGo: Friends, then your code.
            </span>
            {code && !codeOk && <span className="ds-field__msg">The code is 8 letters or digits.</span>}
          </label>
          <label className="ds-field">
            <span className="ds-field__label">New stamps needed</span>
            <span className="ds-field__box">
              <input
                className="ds-field__input ds-mono"
                type="number"
                min={1}
                max={50}
                value={target}
                onChange={(e) => setTarget(Math.max(1, Number(e.target.value) || 1))}
              />
            </span>
          </label>
          <label className="ds-field">
            <span className="ds-field__label">Time to do it</span>
            <span className="ds-field__box">
              <select className="ds-field__input ds-select" value={duration} onChange={(e) => setDuration(Number(e.target.value))}>
                {DURATIONS.map((d) => (
                  <option key={d.seconds} value={d.seconds}>
                    {d.label}
                  </option>
                ))}
              </select>
              <span className="ds-field__chev" aria-hidden="true">
                ▾
              </span>
            </span>
          </label>
          {!publicKey && <p className="ds-muted">Connect a devnet wallet to create the call.</p>}
          {error && (
            <p className="ds-msg ds-msg--error" role="alert">
              {error}
            </p>
          )}
          <button className="ds-btn ds-btn--primary ds-btn--block" disabled={!publicKey || !codeOk || busy} onClick={submit}>
            {busy ? 'Creating…' : 'Create call'}
          </button>
        </section>
      </div>
    </div>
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

  if (m === undefined) return <p className="ds-muted">Loading…</p>
  if (m === null) return <p className="ds-msg ds-msg--error">This call does not exist on devnet.</p>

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

  const step = (n: number) => String(n).padStart(2, '0')
  let n = 0
  return (
    <div className="ck__split">
      <aside className="ck__aside" aria-label="Call summary">
        <div className="ds-sum" data-read="summary">
          <div className="ds-sum__eyebrow">
            <span>{statusLabel(m)}</span>
            <i>{open ? `ends in ${left(m.deadline - now)}` : 'ended'}</i>
          </div>
          <h1 className="ds-sum__q">{m.question}</h1>
          <div className="ds-sum__total ds-mono">
            {oracle?.stamps ?? '?'} <small>/ {m.target} new stamps</small>
          </div>
          {!ORACLE_URL && <p className="ds-sum__note">Oracle URL is not set, progress unknown.</p>}
          {oracle?.error && <p className="ds-sum__note">{oracle.error}</p>}
          <div className="ds-pool">
            <div className="ds-pool__bar" role="img" aria-label={`YES ${yesShare} percent of the pool, NO ${100 - yesShare} percent`}>
              <span style={{ width: `${yesShare}%` }} />
            </div>
            <div className="ds-pool__row">
              <span>YES {sol(m.yesPool)} SOL</span>
              <span>NO {sol(m.noPool)} SOL</span>
            </div>
          </div>
          <div className="ds-sum__rows">
            <div className="ds-sum__row ds-sum__row--total">
              <span>Pool</span>
              <span>{sol(total)} SOL</span>
            </div>
            <div className="ds-sum__row">
              <span>Deadline</span>
              <span>{new Date(m.deadline * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span>
            </div>
          </div>
          <p className="ds-sum__trust">Settled by the HajdaGo oracle</p>
        </div>
      </aside>

      <div className="ck__main">
        {pos && (
          <section className="ck__sec" data-read="section">
            <h2 className="ck__h">
              <span className="ck__n">{step(++n)}</span> Your call
            </h2>
            <p>
              {pos.yes > 0n && <span className="ds-badge ds-badge--yes">YES {sol(pos.yes)} SOL</span>}{' '}
              {pos.no > 0n && <span className="ds-badge ds-badge--no">NO {sol(pos.no)} SOL</span>}
              {pos.claimed && ' · claimed'}
            </p>
          </section>
        )}

        {open && (
          <section className="ck__stage" data-read="section">
            <h2 className="ck__h">
              <span className="ck__n">{step(++n)}</span> Make a call
            </h2>
            <label className="ds-field">
              <span className="ds-field__label">Stake (devnet SOL)</span>
              <span className="ds-field__box">
                <input
                  className="ds-field__input ds-mono"
                  type="number"
                  min="0.01"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                />
              </span>
            </label>
            <div className="ds-actions">
              <button className="ds-btn ds-btn--yes" disabled={!publicKey || !!busy} onClick={() => buy(true)}>
                {busy === 'yes' ? '…' : 'Call YES'}
              </button>
              <button className="ds-btn ds-btn--no" disabled={!publicKey || !!busy} onClick={() => buy(false)}>
                {busy === 'no' ? '…' : 'Call NO'}
              </button>
            </div>
            {!publicKey && <p className="ds-muted">Connect a devnet wallet to make a call.</p>}
          </section>
        )}

        {m.status === 'open' && !open && (
          <section className="ck__stage" data-read="section">
            <h2 className="ck__h">
              <span className="ck__n">{step(++n)}</span> Settle
            </h2>
            <button className="ds-btn ds-btn--primary ds-btn--block" disabled={!ORACLE_URL || !!busy} onClick={resolve}>
              {busy === 'resolve' ? 'Checking stamps…' : 'Ask the oracle to settle'}
            </button>
          </section>
        )}

        {m.status !== 'open' && pos && !pos.claimed && due > 0n && (
          <section className="ck__stage" data-read="section">
            <h2 className="ck__h">
              <span className="ck__n">{step(++n)}</span> Claim
            </h2>
            <button className="ds-btn ds-btn--primary ds-btn--block" disabled={!!busy} onClick={claim}>
              {busy === 'claim' ? '…' : `Claim ${sol(due)} SOL`}
            </button>
          </section>
        )}

        {msg && (
          <p className={`ds-msg ${msg.error ? 'ds-msg--error' : 'ds-msg--ok'}`} role={msg.error ? 'alert' : 'status'}>
            {msg.text} {msg.sig && <a href={EXPLORER(`tx/${msg.sig}`)}>View transaction</a>}
          </p>
        )}

        <div className="ds-actions">
          <button className="ds-btn ds-btn--secondary ds-btn--sm" onClick={share}>
            Share with friends
          </button>
          <a href={EXPLORER(`address/${address}`)}>Market on Explorer</a>
        </div>
      </div>
    </div>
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

