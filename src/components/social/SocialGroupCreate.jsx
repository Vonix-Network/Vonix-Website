import React, { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { apiCreateGroup } from '../../api'
import './social.css'

export default function SocialGroupCreate() {
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const BLURB_MAX = 300
  const [blurb, setBlurb] = useState('')
  const [privacy, setPrivacy] = useState('public') // public | private
  const [joinPolicy, setJoinPolicy] = useState('open') // open | approval (for public only)
  const [imageUrl, setImageUrl] = useState('') // optional image URL + preview
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  // IDs are canonical; no custom slug required

  async function onSubmit(e) {
    e.preventDefault()
    setError('')
  const finalName = name.trim()
    if (!finalName) return setError('Please enter a group name.')

  try {
    setBusy(true)
  const g = await apiCreateGroup({ name: finalName, blurb: blurb.trim(), privacy, joinPolicy, imageUrl: imageUrl.trim() })
  navigate(`/social/groups/${g.id}`, { replace: false })
  } catch (err) {
    setError(err?.message || 'Unable to create group.')
  } finally { setBusy(false) }
  }

  return (
    <section className="social-card">
      <div className="card-header">
        <h2>Create a Group</h2>
        <div className="groups-toolbar" aria-label="Create tools">
          <Link to="/social/groups" className="btn-ghost">Back to Groups</Link>
        </div>
      </div>

      <p className="form-help">Spin up a new community space. You can change details later.</p>

      <div className="create-layout">
        <div className="create-main">
          {/* Optional image URL + preview at the left of input */}
          <div className="image-input-row">
            <div aria-hidden className="create-image-preview">
              {imageUrl?.trim() ? (
                <img className="group-avatar" src={imageUrl} alt="preview" />
              ) : (
                <div className="group-avatar" />
              )}
            </div>
            <div>
              <label htmlFor="group-image-url">Group Image (optional)</label>
              <input
                id="group-image-url"
                className="text-input"
                placeholder="https://…"
                value={imageUrl}
                onChange={(e)=>setImageUrl(e.target.value)}
                aria-describedby="img-help"
                inputMode="url"
              />
              <div id="img-help" className="field-help">Square works best (120×120+). You can change this later.</div>
            </div>
          </div>

  <form className="form-grid" onSubmit={onSubmit} noValidate>
        <label htmlFor="group-name">Group name</label>
        <input id="group-name" className="text-input" value={name} onChange={(e)=>setName(e.target.value)} placeholder="e.g., Redstone Engineers" aria-describedby="name-help" />
        <div className="field-help" id="name-help">Pick something clear and concise. You can rename later.</div>

  {/* No custom URL preview; routes use group IDs so names are reusable */}

        <label htmlFor="group-blurb">Description</label>
        <div>
          <textarea
            id="group-blurb"
            className="text-area"
            value={blurb}
            onChange={(e)=>setBlurb(e.target.value.slice(0, BLURB_MAX))}
            placeholder="What’s this group about?"
            aria-describedby="blurb-help"
          />
          <div className="field-help" id="blurb-help">{blurb.length}/{BLURB_MAX} characters</div>
        </div>

        <label>Privacy</label>
  <div className="option-stack full">
          <label className="option-row">
            <input type="radio" name="privacy" value="public" checked={privacy==='public'} onChange={()=>setPrivacy('public')} />
            <div>
              <div className="opt-title">Public</div>
              <div className="opt-sub">Visible to everyone. Posts are discoverable.</div>
            </div>
          </label>
          <label className="option-row">
            <input type="radio" name="privacy" value="private" checked={privacy==='private'} onChange={()=>setPrivacy('private')} />
            <div>
              <div className="opt-title">Private</div>
              <div className="opt-sub">Only members can view and post. Not discoverable.</div>
            </div>
          </label>
        </div>

        {privacy === 'public' && (
          <>
            <label>Join policy</label>
            <div className="option-stack full">
              <label className="option-row">
                <input type="radio" name="join" value="open" checked={joinPolicy==='open'} onChange={()=>setJoinPolicy('open')} />
                <div>
                  <div className="opt-title">Open to join</div>
                  <div className="opt-sub">Anyone can join instantly.</div>
                </div>
              </label>
              <label className="option-row">
                <input type="radio" name="join" value="approval" checked={joinPolicy==='approval'} onChange={()=>setJoinPolicy('approval')} />
                <div>
                  <div className="opt-title">Require approval</div>
                  <div className="opt-sub">Join requests must be approved by a group admin.</div>
                </div>
              </label>
            </div>
          </>
        )}

        {error && <div className="form-error" role="alert">{error}</div>}

        {/* Preview above actions, full-width */}
        <div className="form-full">
          <div className="group-preview-card" aria-label="Preview">
            <div className="row">
              <span className="avatar-sq lg">
                {imageUrl?.trim() ? (
                  <img src={imageUrl} alt="preview" className="avatar-sq lg" />
                ) : (
                  (name.trim().slice(0,2) || 'GN').toUpperCase()
                )}
              </span>
              <div className="titlecol">
                <h3 className="name">{name || 'Group name'}</h3>
                <div className="subline">
                  <span className="pill">{privacy === 'private' ? 'Private' : 'Public'}</span>
                  {privacy === 'public' && (
                    <span className="pill">{joinPolicy === 'open' ? 'Open to join' : 'Approval required'}</span>
                  )}
                </div>
              </div>
            </div>
            <p className="blurb">{blurb || 'A short description will appear here.'}</p>
          </div>
        </div>

  <div className="profile-actions">
          <button className="gold-btn" type="submit" disabled={busy}>{busy ? 'Creating…' : 'Create group'}</button>
          <Link to="/social/groups" className="btn-ghost">Cancel</Link>
        </div>
      </form>
        </div>
      </div>
    </section>
  )
}
