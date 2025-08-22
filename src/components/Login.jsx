import { useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'

export default function Login({ onAuthed }) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const next = params.get('next') || '/'

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!username || !password) { setError('Enter identifier and password'); return }
    setLoading(true)
    try {
      // Send identifier which can be email, MC Username, or display name
      const res = await fetch('/api/auth/login', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ identifier: username, password }) })
      const body = await res.json()
      if (!res.ok) {
        const code = body?.error
        if (code === 'ambiguous_display_name') {
          setError('That display name matches multiple users. Please use your email or username.')
        } else if (code === 'identifier and password required') {
          setError('Enter identifier and password')
        } else if (code === 'invalid credentials') {
          setError('Invalid credentials')
        } else {
          setError(code || 'Login failed')
        }
        return
      }
      onAuthed?.(body.user, body.token)
      navigate(next)
    } catch {
      setError('Network error')
    } finally { setLoading(false) }
  }

  return (
    <section className="auth-page" aria-labelledby="login-title">
      <h1 id="login-title" className="auth-title">Login</h1>
    <form onSubmit={submit} className="auth-form">
        <label className="auth-field">
      <span className="auth-label">Email, MC Username, or Display Name</span>
      <input className="auth-input" value={username} onChange={e=>setUsername(e.target.value)} placeholder="e.g. steve@example.com or Steve" autoFocus required />
        </label>
        <label className="auth-field">
          <span className="auth-label">Password</span>
          <input className="auth-input" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" required />
        </label>
        {error && <div role="alert" className="auth-error">{error}</div>}
        <button className="nav-btn auth-submit" disabled={loading} type="submit">{loading?'Logging in…':'Login'}</button>
      </form>
  <p className="auth-foot">No account? <Link to="/register">Create one</Link></p>
    </section>
  )
}
