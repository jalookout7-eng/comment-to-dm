import { useCallback, useEffect, useId, useState, type FormEvent } from 'react'
import { Loader2, LogOut, Plus, Trash2, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { Header, Main } from '@/components/layout'
import { ThemeSwitch } from '@/components/theme-switch'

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
  status: 'pending' | 'sent' | 'failed'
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

const STATUS_VARIANT = { sent: 'secondary', pending: 'outline', failed: 'destructive' } as const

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
    setSends([])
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

  if (!password)
    return (
      <Login
        error={error}
        onSubmit={(p) => {
          sessionStorage.setItem(KEY, p)
          setError('')
          setPassword(p)
        }}
      />
    )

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
    <div className='@container/content'>
      <Header>
        <span className='me-auto font-semibold'>Comment to DM</span>
        <ThemeSwitch />
        <Button variant='outline' size='sm' onClick={logout}>
          <LogOut className='size-4' /> Sign out
        </Button>
      </Header>

      <Main className='flex flex-1 flex-col gap-4 sm:gap-6'>
        <div className='flex items-end justify-between gap-4'>
          <div>
            <h2 className='text-2xl font-bold tracking-tight'>DM flows</h2>
            <p className='text-muted-foreground'>
              Comment a keyword on Instagram or Facebook, get a DM automatically.
            </p>
          </div>
          <Button onClick={() => setEditing({ ...EMPTY })}>
            <Plus className='size-4' /> New flow
          </Button>
        </div>

        {error && (
          <p className='text-destructive' role='alert'>
            {error}
          </p>
        )}
        {!error && !flows && (
          <div className='flex items-center gap-2 text-muted-foreground'>
            <Loader2 className='size-4 animate-spin' /> Loading…
          </div>
        )}
        {flows?.length === 0 && <p className='text-muted-foreground'>No flows yet.</p>}

        <div className='grid gap-3'>
          {flows?.map((flow) => (
            <div key={flow.id} className='flex items-start gap-4 rounded-lg border p-4'>
              <Switch
                aria-label={`Active: ${flow.name}`}
                checked={flow.active}
                onCheckedChange={(v) => toggle(flow, v)}
              />
              <button
                type='button'
                className='min-w-0 flex-1 rounded-sm text-start outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50'
                onClick={() => setEditing(flow)}
              >
                <div className='flex flex-wrap items-center gap-2'>
                  <span className='font-medium'>{flow.name}</span>
                  <Badge variant='secondary'>{flow.platform}</Badge>
                  {flow.keywords.split(',').map((k) => (
                    <Badge key={k} variant='outline'>
                      {k.trim()}
                    </Badge>
                  ))}
                </div>
                <p className='mt-1 line-clamp-2 text-sm text-muted-foreground'>{flow.message}</p>
                {flow.buttons.length > 0 && (
                  <p className='mt-1 text-xs text-muted-foreground'>
                    Buttons: {flow.buttons.map((b) => b.label).join(' · ')}
                  </p>
                )}
              </button>
              <Button
                variant='ghost'
                size='icon'
                aria-label={`Delete ${flow.name}`}
                onClick={() => remove(flow)}
              >
                <Trash2 className='size-4' />
              </Button>
            </div>
          ))}
        </div>

        {sends.length > 0 && (
          <div>
            <h3 className='mb-2 font-semibold'>
              Recent sends{' '}
              {failed.length > 0 && <Badge variant='destructive'>{failed.length} failed</Badge>}
            </h3>
            <div className='divide-y rounded-lg border text-sm'>
              {sends.slice(0, 15).map((s) => (
                <div key={s.id} className='flex items-center gap-3 px-3 py-2'>
                  <Badge
                    variant={STATUS_VARIANT[s.status] ?? 'outline'}
                    title={s.status === 'pending' ? 'Started, not confirmed as sent' : undefined}
                  >
                    {s.status}
                  </Badge>
                  <span className='text-muted-foreground'>{s.platform}</span>
                  <span className='min-w-0 flex-1 truncate text-muted-foreground'>{s.error}</span>
                  <span className='text-xs text-muted-foreground'>
                    {new Date(s.createdAt).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </Main>

      {editing && <FlowDialog flow={editing} onClose={() => setEditing(null)} onSave={save} />}
    </div>
  )
}

function Login({ error, onSubmit }: { error: string; onSubmit: (password: string) => void }) {
  const [value, setValue] = useState('')
  const id = useId()
  return (
    <div className='flex min-h-svh flex-col'>
      <Header>
        <span className='me-auto font-semibold'>Comment to DM</span>
        <ThemeSwitch />
      </Header>
      <main className='flex flex-1 items-center justify-center px-4 pb-16'>
        <form
          className='grid w-full max-w-sm gap-4 rounded-lg border p-6'
          onSubmit={(e) => {
            e.preventDefault()
            if (value) onSubmit(value)
          }}
        >
          <div>
            <h2 className='text-2xl font-bold tracking-tight'>DM flows</h2>
            <p className='text-sm text-muted-foreground'>Enter the admin password to continue.</p>
          </div>
          <div className='grid gap-1.5'>
            <Label htmlFor={id}>Admin password</Label>
            <Input
              id={id}
              type='password'
              autoFocus
              autoComplete='current-password'
              value={value}
              onChange={(e) => setValue(e.target.value)}
            />
          </div>
          {error && (
            <p className='text-sm text-destructive' role='alert'>
              {error}
            </p>
          )}
          <Button type='submit' disabled={!value}>
            Open
          </Button>
        </form>
      </main>
    </div>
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
  const id = useId()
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
    if (!valid) return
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
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className='max-h-[90vh] overflow-y-auto sm:max-w-xl' aria-describedby={undefined}>
        <form className='grid gap-4' onSubmit={submit}>
          <DialogHeader>
            <DialogTitle>{flow.id ? 'Edit flow' : 'New flow'}</DialogTitle>
          </DialogHeader>

          <div className='grid gap-4'>
            <div className='grid gap-1.5'>
              <Label htmlFor={`${id}-name`}>Name</Label>
              <Input
                id={`${id}-name`}
                maxLength={80}
                value={f.name}
                onChange={(e) => set('name', e.target.value)}
                placeholder='Free guide'
              />
            </div>

            <div className='grid grid-cols-2 gap-3'>
              <div className='grid gap-1.5'>
                <Label htmlFor={`${id}-platform`}>Platform</Label>
                <Select value={f.platform} onValueChange={(v) => set('platform', v as Flow['platform'])}>
                  <SelectTrigger id={`${id}-platform`} className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='both'>Instagram + Facebook</SelectItem>
                    <SelectItem value='instagram'>Instagram</SelectItem>
                    <SelectItem value='facebook'>Facebook</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className='grid gap-1.5'>
                <Label htmlFor={`${id}-match`}>Match</Label>
                <Select value={f.matchMode} onValueChange={(v) => set('matchMode', v as Flow['matchMode'])}>
                  <SelectTrigger id={`${id}-match`} className='w-full'>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value='contains'>Contains the keyword</SelectItem>
                    <SelectItem value='exact'>Comment is only the keyword</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor={`${id}-keywords`}>Keywords (comma separated)</Label>
              <Input
                id={`${id}-keywords`}
                maxLength={200}
                value={f.keywords}
                onChange={(e) => set('keywords', e.target.value)}
                placeholder='GUIDE, CHECKLIST'
              />
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor={`${id}-post`}>Only on one post (optional post/media ID)</Label>
              <Input
                id={`${id}-post`}
                maxLength={100}
                value={f.postId ?? ''}
                onChange={(e) => set('postId', e.target.value)}
                placeholder='Leave empty for any post'
              />
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor={`${id}-message`}>DM message</Label>
              <Textarea
                id={`${id}-message`}
                rows={4}
                maxLength={1000}
                value={f.message}
                onChange={(e) => set('message', e.target.value)}
              />
            </div>

            <div className='grid gap-1.5'>
              <Label htmlFor={`${id}-reply`}>Public reply under the comment (optional)</Label>
              <Input
                id={`${id}-reply`}
                maxLength={300}
                value={f.publicReply ?? ''}
                onChange={(e) => set('publicReply', e.target.value)}
                placeholder='Sent you a DM'
              />
            </div>

            <div className='grid gap-2'>
              <div className='flex items-center justify-between'>
                <Label>Buttons (each sends a follow-up when tapped)</Label>
                <Button
                  type='button'
                  variant='outline'
                  size='sm'
                  disabled={f.buttons.length >= 10}
                  onClick={() => set('buttons', [...f.buttons, { label: '', text: '' }])}
                >
                  <Plus className='size-3' /> Add
                </Button>
              </div>
              {f.buttons.map((b, i) => (
                <div key={b.id ?? i} className='grid gap-2 rounded-md border p-3'>
                  <div className='flex gap-2'>
                    <Input
                      aria-label={`Button ${i + 1} label`}
                      maxLength={20}
                      value={b.label}
                      placeholder='Button label (max 20)'
                      onChange={(e) => setButton(i, { label: e.target.value })}
                    />
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      aria-label={`Remove button ${i + 1}`}
                      onClick={() => set('buttons', f.buttons.filter((_, j) => j !== i))}
                    >
                      <X className='size-4' />
                    </Button>
                  </div>
                  <Textarea
                    aria-label={`Button ${i + 1} reply`}
                    rows={2}
                    maxLength={1000}
                    value={b.text}
                    placeholder='Reply sent when tapped'
                    onChange={(e) => setButton(i, { text: e.target.value })}
                  />
                </div>
              ))}
            </div>

            <div className='flex items-center gap-2'>
              <Switch id={`${id}-active`} checked={f.active} onCheckedChange={(v) => set('active', v)} />
              <Label htmlFor={`${id}-active`}>Active</Label>
            </div>
            {err && (
              <p className='text-sm text-destructive' role='alert'>
                {err}
              </p>
            )}
          </div>

          <DialogFooter>
            <Button type='button' variant='outline' onClick={onClose}>
              Cancel
            </Button>
            <Button type='submit' disabled={!valid || saving}>
              {saving && <Loader2 className='size-4 animate-spin' />} Save
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
