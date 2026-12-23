import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { Link } from 'react-router'
import { Seo } from '@/components/Seo'
import { Button, Field, Input, LinkButton } from '@/components/ui'
import { api, errorText } from '@/lib/api'
/** For a Super Admin who lost the password. The recovery code is the secret; the GST number only confirms the shop. */
export default function Recover() {
  const [f, setF] = useState({ email: '', gstin: '', code: '', next: '', again: '' }), on = (k: keyof typeof f) => ({ value: f[k], onChange: (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value }) }), differs = !!f.again && f.next !== f.again
  const go = useMutation({ mutationFn: () => { const { again: _, ...body } = f; return api('/auth/recover', { method: 'POST', body }) } })
  return <div className="wrap max-w-lg py-12 md:py-20"><Seo title="Set a new password" noindex /><h1 className="title">{go.isSuccess ? 'Password changed' : 'Set a new password'}</h1>
    {go.isSuccess ? <div className="mt-4 grid justify-items-start gap-6"><p className="text-muted">Every device was signed out and your recovery code is used up. Sign in, then make a new code under My account.</p><LinkButton to="/login">Sign in</LinkButton></div> : <><p className="mt-3 text-muted">For the Super Admin, with the recovery code you saved. Other staff can ask the Super Admin for a new password.</p>
      <form className="mt-8 grid gap-4" onSubmit={(e) => { e.preventDefault(); if (f.next === f.again && !go.isPending) go.mutate() }}>{go.error && <p role="alert" className="rounded-r-md border-l-2 border-bad bg-card p-4 text-bad-deep">{errorText(go.error)}</p>}<Field label="Email"><Input type="email" required autoCapitalize="none" autoComplete="username" {...on('email')} /></Field><Field label="Shop GST number"><Input required autoComplete="off" autoCapitalize="characters" {...on('gstin')} /></Field><Field label="Recovery code"><Input required autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="XXXXX-XXXXX-XXXXX-XXXXX-XXXXX" {...on('code')} /></Field><Field label="New password" hint="At least 10 characters"><Input type="password" required minLength={10} autoComplete="new-password" {...on('next')} /></Field><Field label="New password again" error={differs ? 'The two passwords are different' : undefined}><Input type="password" required autoComplete="new-password" {...on('again')} /></Field><Button type="submit" size="lg" block busy={go.isPending}>Change password</Button></form>
      <p className="mt-4"><Link className="link inline-flex min-h-11 items-center" to="/login">Back to sign in</Link></p></>}</div>
}
