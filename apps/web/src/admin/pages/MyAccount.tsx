import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button, Field, Input, Modal } from '@/components/ui'
import { api } from '@/lib/api'
import { formatDate, toast, useMe } from '@/lib/hooks'
import { Head, Panel, useSave } from '../kit'
const auth = <T,>(path: string, body: object) => api<T>(`/auth/${path}`, { method: 'POST', body })
export default function MyAccount() {
  const { user } = useMe()
  return <><Head title="My account" /><p className="mb-6 text-muted">{user!.name}, {user!.role!.name}. You sign in with {user!.email}.</p><div className="grid items-start gap-5 lg:grid-cols-2"><Password email={user!.email} />{user!.role!.key === 'super_admin' && <Recovery />}</div></>
}
function Password({ email }: { email: string }) {
  const empty = { current: '', next: '', again: '' }, [f, setF] = useState(empty), on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) }), differs = !!f.again && f.next !== f.again
  const save = useSave(() => auth('password', { current: f.current, next: f.next }), 'Password changed. Your other devices are signed out.', () => setF(empty))
  return <Panel title="Change password"><form className="grid gap-4" onSubmit={(e) => { e.preventDefault(); if (f.next === f.again) save.mutate() }}><input type="email" autoComplete="username" value={email} readOnly hidden /><Field label="Current password"><Input type="password" required autoComplete="current-password" {...on('current')} /></Field><Field label="New password" hint="At least 10 characters"><Input type="password" required minLength={10} autoComplete="new-password" {...on('next')} /></Field><Field label="New password again" error={differs ? 'The two passwords are different' : undefined}><Input type="password" required autoComplete="new-password" {...on('again')} /></Field><div><Button type="submit" busy={save.isPending}>Change password</Button></div></form></Panel>
}
function Recovery() {
  const q = useQuery({ queryKey: ['admin', 'recovery'], queryFn: () => api<{ madeAt: string | null; gstin: boolean }>('/auth/recovery-code') }).data, [open, setOpen] = useState(false), [password, setPassword] = useState(''), [code, setCode] = useState<string | null>(null)
  const make = useSave(() => auth<{ code: string }>('recovery-code', { password }), 'Recovery code made', (r) => { setPassword(''); setCode(r.code) }), close = () => { setOpen(false); setCode(null); setPassword('') }
  return <Panel title="If you lose your password"><p>Keep a recovery code on paper, somewhere safe. With it and your GST number you can set a new password from the sign in page. The GST number alone is not enough, because it is printed on every bill.</p>{q && <p className={`mt-3 font-semibold ${q.madeAt ? '' : 'text-bad-deep'}`}>{q.madeAt ? `Code made ${formatDate(q.madeAt, true)}` : 'You have no recovery code yet.'}</p>}{q && !q.gstin && <p className="mt-2 text-bad-deep">Add your GST number in Settings, or the code will not work.</p>}<Button className="mt-4" variant="secondary" onClick={() => setOpen(true)}>{q?.madeAt ? 'Make a new code' : 'Make a recovery code'}</Button>
    <Modal open={open} onClose={close} title={code ? 'Write this down now' : 'Make a recovery code'} footer={code ? <><Button variant="quiet" onClick={() => void navigator.clipboard.writeText(code).then(() => toast.ok('Copied'), toast.bad)}>Copy</Button><Button onClick={close}>I have saved it</Button></> : <Button type="submit" form="recovery" busy={make.isPending}>Make code</Button>}>{code ? <div className="grid gap-4"><p className="rounded-md border border-line-strong bg-card p-4 text-center font-mono text-lg font-semibold break-words">{code}</p><p>It is shown only this once and works one time. Do not send it to anyone or keep it on WhatsApp: whoever has it can take over your admin.</p></div> : <form id="recovery" className="grid gap-4" onSubmit={(e) => { e.preventDefault(); make.mutate() }}>{q?.madeAt && <p>Your earlier code will stop working.</p>}<Field label="Current password"><Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field></form>}</Modal></Panel>
}
