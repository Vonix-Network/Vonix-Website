import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

export default function Register({ onAuthed }) {
  const [username, setUsername] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const navigate = useNavigate()

  const submit = async (e) => {
    e.preventDefault()
    setError('')
    if (!username || !email || !password || !confirm) { setError('Fill out all required fields'); return }
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)
    if (!emailOk) { setError('Enter a valid email'); return }
    if (password !== confirm) { setError('Passwords do not match'); return }
    setLoading(true)
    try {
      const res = await fetch('/api/auth/register', { method:'POST', headers:{ 'Content-Type':'application/json' }, body: JSON.stringify({ username, email, password, display_name: displayName }) })
      const body = await res.json()
      if (!res.ok) { setError(body?.error || 'Register failed'); return }
      onAuthed?.(body.user, body.token)
      navigate('/')
    } catch {
      setError('Network error')
    } finally { setLoading(false) }
  }

  return (
    <section className="auth-page" aria-labelledby="register-title">
      <h1 id="register-title" className="auth-title">Create account</h1>
      <form onSubmit={submit} className="auth-form">
        <label className="auth-field">
          <span className="auth-label">Minecraft Username</span>
          <input className="auth-input" value={username} onChange={e=>setUsername(e.target.value)} placeholder="Steve" autoFocus required />
        </label>
        <label className="auth-field">
          <span className="auth-label">Email</span>
          <input className="auth-input" type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="steve@example.com" required />
        </label>
        <label className="auth-field">
          <span className="auth-label">Display Name (optional)</span>
          <input className="auth-input" value={displayName} onChange={e=>setDisplayName(e.target.value)} placeholder="Steven" />
        </label>
        <div className="auth-grid">
          <label className="auth-field">
            <span className="auth-label">Password</span>
            <input className="auth-input" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" required />
          </label>
          <label className="auth-field">
            <span className="auth-label">Confirm</span>
            <input className="auth-input" type="password" value={confirm} onChange={e=>setConfirm(e.target.value)} placeholder="••••••••" required />
          </label>
        </div>
        {error && <div role="alert" className="auth-error">{error}</div>}
        <button className="nav-btn auth-submit" disabled={loading} type="submit">{loading?'Creating…':'Create account'}</button>
      </form>
      <p className="auth-foot">Already have an account? <Link to="/login">Login</Link></p>
    </section>
  )
}
