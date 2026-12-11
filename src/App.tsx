import { useCallback, useEffect, useState, type FormEvent } from 'react'

type FlowButton = { id?: string | null; label: string; text: string }
type Flow = {
  id?: string
  name: string
  platform: 'instagram' | 'facebook' | 'both'
  keywords: string
  matchMode: 'contains' | 'exact'
  postId: string | null
  publicReply: string | null
  active: boolean
  message: string
  buttons: FlowButton[]
}
type Send = {
  id: string
  flowId: string
  platform: string
  status: string
  error: string | null
  createdAt: string
}

const EMPTY: Flow = {
  name: '',
  platform: 'both',
  keywords: '',
  matchMode: 'contains',
  postId: null,
  publicReply: null,
  active: true,
  message: '',
  buttons: [],
}

const KEY = 'admin-password'

class Unauthorized extends Error {}

export function App() {
  const [password, setPassword] = useState(() => sessionStorage.getItem(KEY) ?? '')
  const [flows, setFlows] = useState<Flow[] | null>(null)
  const [sends, setSends] = useState<Send[]>([])
  const [editing, setEditing] = useState<Flow | null>(null)
  const [error, setError] = useState('')

  const logout = useCallback(() => {
    sessionStorage.removeItem(KEY)
    setPassword('')
    setFlows(null)
  }, [])

  const api = useCallback(
    async (path: string, init?: RequestInit) => {
      const res = await fetch(path, {
        ...init,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${password}` },
      })
      if (res.status === 401) throw new Unauthorized()
      if (!res.ok) throw new Error(`${res.status}`)
      return res.json()
    },
    [password]
  )

  const load = useCallback(async () => {
    try {
      const [f, s] = await Promise.all([api('/api/dm/flows'), api('/api/dm/sends')])
      setFlows(f)
      setSends(s)
      setError('')
    } catch (err) {
      if (err instanceof Unauthorized) {
        logout()
        setError('Wrong password.')
      } else {
        setError('Could not load flows.')
      }
    }
  }, [api, logout])

  useEffect(() => {
    if (password) void load()
  }, [password, load])

  if (!password) return <Login error={error} onSubmit={(p) => { sessionStorage.setItem(KEY, p); setPassword(p) }} />

  async function save(flow: Flow) {
    await api(flow.id ? `/api/dm/flows/${flow.id}` : '/api/dm/flows', {
      method: flow.id ? 'PUT' : 'POST',
      body: JSON.stringify(flow),
    })
    setEditing(null)
    await load()
  }

  async function toggle(flow: Flow, active: boolean) {
    setFlows((prev) => prev?.map((f) => (f.id === flow.id ? { ...f, active } : f)) ?? null)
    try {
      await api(`/api/dm/flows/${flow.id}`, { method: 'PUT', body: JSON.stringify({ ...flow, active }) })
    } catch {
      await load()
    }
  }

  async function remove(flow: Flow) {
    if (!window.confirm(`Delete "${flow.name}"?`)) return
    try {
      await api(`/api/dm/flows/${flow.id}`, { method: 'DELETE' })
    } catch {
      setError('Could not delete the flow.')
    }
    await load()
  }

  const failed = sends.filter((s) => s.status === 'failed')

  return (
    <main>
      <header>
        <div>
          <h1>DM flows</h1>
          <p className='muted'>Comment a keyword on Instagram or Facebook, get a DM automatically.</p>
        </div>
        <div className='actions'>
          <button onClick={logout}>Log out</button>
          <button className='primary' onClick={() => setEditing({ ...EMPTY })}>New flow</button>
        </div>
      </header>

      {error && <p className='error' role='alert'>{error}</p>}
      {!error && !flows && <p className='muted'>Loading...</p>}
      {flows?.length === 0 && <p className='muted'>No flows yet.</p>}

      {flows?.map((flow) => (
        <div key={flow.id} className='card'>
          <input
            type='checkbox'
            aria-label={`Active: ${flow.name}`}
            checked={flow.active}
            onChange={(e) => toggle(flow, e.target.checked)}
          />
          <button type='button' className='body' onClick={() => setEditing(flow)}>
            <strong>{flow.name}</strong> <span className='tag'>{flow.platform}</span>
            {flow.keywords.split(',').map((k) => (
              <span key={k} className='tag'>{k.trim()}</span>
            ))}
            <div className='muted'>{flow.message}</div>
            {flow.buttons.length > 0 && (
              <small className='muted'>Buttons: {flow.buttons.map((b) => b.label).join(', ')}</small>
            )}
          </button>
          <button aria-label={`Delete ${flow.name}`} onClick={() => remove(flow)}>Delete</button>
        </div>
      ))}

      {sends.length > 0 && (
        <section>
          <h2>
            Recent sends {failed.length > 0 && <span className='tag bad'>{failed.length} failed</span>}
          </h2>
          <table>
            <tbody>
              {sends.slice(0, 15).map((s) => (
                <tr key={s.id}>
                  <td><span className={s.status === 'sent' ? 'tag' : 'tag bad'}>{s.status}</span></td>
                  <td>{s.platform}</td>
                  <td>{s.error}</td>
                  <td>{new Date(s.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {editing && <FlowDialog flow={editing} onClose={() => setEditing(null)} onSave={save} />}
    </main>
  )
}

function Login({ error, onSubmit }: { error: string; onSubmit: (password: string) => void }) {
  const [value, setValue] = useState('')
  return (
    <main>
      <h1>DM flows</h1>
      <form
        className='login'
        onSubmit={(e) => {
          e.preventDefault()
          if (value) onSubmit(value)
        }}
      >
        <label>
          Admin password
          <input type='password' autoFocus value={value} onChange={(e) => setValue(e.target.value)} />
        </label>
        {error && <p className='error' role='alert'>{error}</p>}
        <div className='actions'>
          <button className='primary' type='submit' disabled={!value}>Open</button>
        </div>
      </form>
    </main>
  )
}

function FlowDialog({
  flow,
  onClose,
  onSave,
}: {
  flow: Flow
  onClose: () => void
  onSave: (f: Flow) => Promise<void>
}) {
  const [f, setF] = useState<Flow>(flow)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState('')
  const set = <K extends keyof Flow>(k: K, v: Flow[K]) => setF((p) => ({ ...p, [k]: v }))
  const setButton = (i: number, patch: Partial<FlowButton>) =>
    set('buttons', f.buttons.map((x, j) => (j === i ? { ...x, ...patch } : x)))

  const valid =
    f.name.trim() &&
    f.keywords.trim() &&
    f.message.trim() &&
    f.buttons.every((b) => b.label.trim() && b.text.trim())

  async function submit(e: FormEvent) {
    e.preventDefault()
    setSaving(true)
    setErr('')
    try {
      await onSave({ ...f, postId: f.postId?.trim() || null, publicReply: f.publicReply?.trim() || null })
    } catch {
      setErr('Could not save. Check the fields and try again.')
      setSaving(false)
    }
  }

  return (
    <dialog open aria-label={flow.id ? 'Edit flow' : 'New flow'}>
      <form className='flow' onSubmit={submit}>
        <h2>{flow.id ? 'Edit flow' : 'New flow'}</h2>
        <label>
          Name
          <input value={f.name} maxLength={80} onChange={(e) => set('name', e.target.value)} placeholder='Free guide' />
        </label>
        <div className='row'>
          <label>
            Platform
            <select value={f.platform} onChange={(e) => set('platform', e.target.value as Flow['platform'])}>
              <option value='both'>Instagram + Facebook</option>
              <option value='instagram'>Instagram</option>
              <option value='facebook'>Facebook</option>
            </select>
          </label>
          <label>
            Match
            <select value={f.matchMode} onChange={(e) => set('matchMode', e.target.value as Flow['matchMode'])}>
              <option value='contains'>Contains the keyword</option>
              <option value='exact'>Comment is only the keyword</option>
            </select>
          </label>
        </div>
        <label>
          Keywords (comma separated)
          <input value={f.keywords} maxLength={200} onChange={(e) => set('keywords', e.target.value)} placeholder='GUIDE, CHECKLIST' />
        </label>
        <label>
          Only on one post (optional post or media ID)
          <input value={f.postId ?? ''} maxLength={100} onChange={(e) => set('postId', e.target.value)} placeholder='Leave empty for any post' />
        </label>
        <label>
          DM message
          <textarea rows={4} maxLength={1000} value={f.message} onChange={(e) => set('message', e.target.value)} />
        </label>
        <label>
          Public reply under the comment (optional)
          <input value={f.publicReply ?? ''} maxLength={300} onChange={(e) => set('publicReply', e.target.value)} placeholder='Sent you a DM' />
        </label>

        <div className='box'>
          <div className='actions' style={{ justifyContent: 'space-between' }}>
            <span>Buttons (each sends a follow-up when tapped)</span>
            <button
              type='button'
              disabled={f.buttons.length >= 10}
              onClick={() => set('buttons', [...f.buttons, { label: '', text: '' }])}
            >
              Add
            </button>
          </div>
          {f.buttons.map((b, i) => (
            <div key={b.id ?? i} className='box'>
              <div className='actions'>
                <input
                  style={{ flex: 1 }}
                  aria-label='Button label'
                  maxLength={20}
                  value={b.label}
                  placeholder='Button label (max 20)'
                  onChange={(e) => setButton(i, { label: e.target.value })}
                />
                <button type='button' onClick={() => set('buttons', f.buttons.filter((_, j) => j !== i))}>
                  Remove
                </button>
              </div>
              <textarea
                rows={2}
                aria-label='Reply sent when tapped'
                maxLength={1000}
                value={b.text}
                placeholder='Reply sent when tapped'
                onChange={(e) => setButton(i, { text: e.target.value })}
              />
            </div>
          ))}
        </div>

        <label className='inline'>
          <input type='checkbox' checked={f.active} onChange={(e) => set('active', e.target.checked)} />
          Active
        </label>
        {err && <p className='error' role='alert'>{err}</p>}
        <div className='actions'>
          <button type='button' onClick={onClose}>Cancel</button>
          <button className='primary' type='submit' disabled={!valid || saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </dialog>
  )
}
