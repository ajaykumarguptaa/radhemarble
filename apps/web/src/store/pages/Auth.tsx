import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate } from 'react-router'
import { z } from 'zod'
import { phone } from '@/components/AddressFields'
import { Seo } from '@/components/Seo'
import { Button, Field, Input } from '@/components/ui'
import { api, errorText } from '@/lib/api'
import { useMe, useViewOnly } from '@/lib/hooks'
import type { User } from '@/lib/types'
const login = z.object({ name: z.string().optional(), phone: z.string().optional(), email: z.email('Enter a valid email address'), password: z.string().min(1, 'Enter your password') })
const register = login.extend({ name: z.string().trim().min(2, 'Enter your name'), phone: phone.or(z.literal('')), password: z.string().min(10, 'Use at least 10 characters') })
export default function Auth({ mode }: { mode: 'login' | 'register' }) {
  const isNew = mode === 'register', view = useViewOnly(), home = view ? '/' : '/account', nav = useNavigate(), loc = useLocation(), qc = useQueryClient(), { user } = useMe(), from = (loc.state as { from?: string } | null)?.from
  const f = useForm<z.infer<typeof login>>({ resolver: zodResolver(isNew ? register : login) as never, defaultValues: { name: '', phone: '', email: '', password: '' } }), e = f.formState.errors
  const go = useMutation({ mutationFn: (v: object) => api<{ user: User }>(`/auth/${mode}`, { method: 'POST', body: v }), onSuccess: ({ user: u }) => { qc.clear(); qc.setQueryData(['me'], u); void nav(from ?? (u.role ? '/admin' : home), { replace: true }) } })
  if (user && !go.isPending && !go.isSuccess) return <Navigate to={from ?? (user.role ? '/admin' : home)} replace />
  return <div className="wrap max-w-lg py-12 md:py-20"><Seo title={isNew ? 'Create an account' : 'Sign in'} noindex /><h1 className="title">{isNew ? 'Create an account' : 'Sign in'}</h1><p className="mt-3 text-muted">{isNew ? 'Track orders and quotations, and keep a wishlist.' : view ? 'For showroom staff.' : 'Your cart comes with you.'}</p>
    <form noValidate className="mt-8 grid gap-4" onSubmit={f.handleSubmit((v) => go.mutate(isNew ? v : { email: v.email, password: v.password }))}>{go.error && <p role="alert" className="rounded-r-md border-l-2 border-bad bg-card p-4 text-bad-deep">{errorText(go.error)}</p>}{isNew && <><Field label="Full name" error={e.name?.message}><Input autoComplete="name" {...f.register('name')} /></Field><Field label="Phone" optional error={e.phone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" {...f.register('phone')} /></Field></>}<Field label="Email" error={e.email?.message}><Input type="email" inputMode="email" autoCapitalize="none" autoComplete="email" {...f.register('email')} /></Field><Field label="Password" error={e.password?.message} hint={isNew ? 'At least 10 characters' : undefined}><Input type="password" autoComplete={isNew ? 'new-password' : 'current-password'} {...f.register('password')} /></Field><Button type="submit" size="lg" block busy={go.isPending}>{isNew ? 'Create account' : 'Sign in'}</Button></form>{!isNew && <p className="mt-4"><Link className="link inline-flex min-h-11 items-center" to="/recover">Forgot your password?</Link></p>}
    {!view && <p className="mt-6">{isNew ? 'Already registered?' : 'New here?'} <Link className="link inline-flex min-h-11 items-center font-semibold" to={isNew ? '/login' : '/register'} state={loc.state} replace>{isNew ? 'Sign in' : 'Create an account'}</Link></p>}</div>
}
