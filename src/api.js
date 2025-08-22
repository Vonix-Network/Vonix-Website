// Minimal API client to backend (proxied via /api in dev)

const BASE = '/api'

function authHeader() {
  const t = localStorage.getItem('vnx.token')
  return t ? { Authorization: `Bearer ${t}` } : {}
}

// --- Site settings ---
export async function apiPublicSettings() {
  const res = await fetch(`${BASE}/settings/public`)
  if (!res.ok) throw new Error('failed to load settings')
  return res.json()
}

export async function apiAdminUpdateSettings(patch) {
  const res = await fetch(`${BASE}/admin/settings`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader(),
    },
    body: JSON.stringify(patch || {}),
  })
  if (!res.ok) {
    let msg = `PATCH /admin/settings ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiGetServers() {
  const res = await fetch(`${BASE}/servers`)
  if (!res.ok) throw new Error(`GET /servers ${res.status}`)
  return res.json()
}

export async function apiAddServer({ name = '', host, mapUrl, bedrockPort }) {
  const res = await fetch(`${BASE}/servers`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader(),
    },
  body: JSON.stringify({ name, host, mapUrl, bedrockPort }),
  })
  if (!res.ok) {
    let msg = `POST /servers ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiDeleteServer(id) {
  const res = await fetch(`${BASE}/servers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers: {
      ...authHeader(),
    },
  })
  if (!res.ok) {
    let msg = `DELETE /servers/${id} ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiUpdateServer(id, { name, host, mapUrl, bedrockPort }) {
  const res = await fetch(`${BASE}/servers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers: {
      'Content-Type': 'application/json',
      ...authHeader(),
    },
  body: JSON.stringify({ name, host, mapUrl, bedrockPort })
  })
  if (!res.ok) {
    let msg = `PATCH /servers/${id} ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiAdminHealth() {
  const res = await fetch(`${BASE}/admin/health`, {
    headers: { ...authHeader() },
  })
  return res.ok
}

export async function apiAdminMetrics() {
  const res = await fetch(`${BASE}/admin/metrics`, {
    headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error('failed to load metrics')
  return res.json()
}

// --- Social API ---
export async function apiListGroups({ q = '', sort = 'trending' } = {}) {
  const url = new URL(`${BASE}/social/groups`, window.location.origin)
  if (q) url.searchParams.set('q', q)
  if (sort) url.searchParams.set('sort', sort)
  // include auth so members can still see their private groups
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups ${res.status}`)
  return res.json()
}

export async function apiGetGroup(idOrSlug, { invite } = {}) {
  const url = new URL(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}`, window.location.origin)
  if (invite) url.searchParams.set('invite', invite)
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug} ${res.status}`)
  return res.json()
}

export async function apiCreateGroup({ name, blurb = '', privacy = 'public', joinPolicy = 'open' }) {
  const res = await fetch(`${BASE}/social/groups`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
  body: JSON.stringify({ name, blurb, privacy, joinPolicy }),
  })
  if (!res.ok) {
    let msg = `POST /social/groups ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiMyMemberships() {
  const res = await fetch(`${BASE}/social/memberships`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/memberships ${res.status}`)
  return res.json()
}

export async function apiGroupJoin(idOrSlug, body = undefined) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/join`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/join ${res.status}`)
  return res.json()
}

export async function apiGroupLeave(idOrSlug) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/leave`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/leave ${res.status}`)
  return res.json()
}

// Invites
export async function apiListInvites(idOrSlug) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/invites`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug}/invites ${res.status}`)
  return res.json()
}

export async function apiCreateInvite(idOrSlug, { maxUses, expiresAt } = {}) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/invites`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ maxUses, expiresAt })
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/invites ${res.status}`)
  return res.json()
}

export async function apiRevokeInvite(idOrSlug, inviteId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/invites/${encodeURIComponent(inviteId)}/revoke`, {
    method: 'POST', headers: { ...authHeader() }
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/invites/${inviteId}/revoke ${res.status}`)
  return res.json()
}

// Social: posts/comments/likes
export async function apiGroupPosts(idOrSlug, { limit = 30 } = {}) {
  const url = new URL(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/posts`, window.location.origin)
  url.searchParams.set('limit', String(limit))
  const res = await fetch(url.pathname + url.search)
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug}/posts ${res.status}`)
  return res.json()
}

export async function apiCreatePost(idOrSlug, { content, attachments = [] }) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/posts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ content, attachments }),
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/posts ${res.status}`)
  return res.json()
}

export async function apiPostComments(postId) {
  const res = await fetch(`${BASE}/social/posts/${encodeURIComponent(postId)}/comments`)
  if (!res.ok) throw new Error(`GET /social/posts/${postId}/comments ${res.status}`)
  return res.json()
}

export async function apiCreateComment(postId, { text }) {
  const res = await fetch(`${BASE}/social/posts/${encodeURIComponent(postId)}/comments`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeader() },
    body: JSON.stringify({ text }),
  })
  if (!res.ok) throw new Error(`POST /social/posts/${postId}/comments ${res.status}`)
  return res.json()
}

export async function apiToggleLike(postId) {
  const res = await fetch(`${BASE}/social/posts/${encodeURIComponent(postId)}/like`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/posts/${postId}/like ${res.status}`)
  return res.json()
}

export async function apiUpdatePost(postId, { content }) {
  const res = await fetch(`${BASE}/social/posts/${encodeURIComponent(postId)}`, {
    method: 'PATCH', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ content }),
  })
  if (!res.ok) throw new Error(`PATCH /social/posts/${postId} ${res.status}`)
  return res.json()
}

export async function apiDeletePost(postId) {
  const res = await fetch(`${BASE}/social/posts/${encodeURIComponent(postId)}`, {
    method: 'DELETE', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`DELETE /social/posts/${postId} ${res.status}`)
  return res.json()
}

// Aggregated community feed (joined groups only)
export async function apiFeed({ limit = 30, offset = 0 } = {}) {
  const url = new URL(`${BASE}/social/feed`, window.location.origin)
  if (limit) url.searchParams.set('limit', String(limit))
  if (offset) url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/feed ${res.status}`)
  return res.json()
}

// Admin: social moderation
export async function apiAdminSocialGroups() {
  const res = await fetch(`${BASE}/admin/social/groups`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /admin/social/groups ${res.status}`)
  return res.json()
}

export async function apiAdminDeleteGroup(id) {
  const res = await fetch(`${BASE}/admin/social/groups/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`DELETE /admin/social/groups/${id} ${res.status}`)
  return res.json()
}

export async function apiAdminSocialPosts(groupId) {
  const url = new URL(`${BASE}/admin/social/posts`, window.location.origin)
  if (groupId) url.searchParams.set('groupId', String(groupId))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /admin/social/posts ${res.status}`)
  return res.json()
}

export async function apiAdminDeletePost(id) {
  const res = await fetch(`${BASE}/admin/social/posts/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`DELETE /admin/social/posts/${id} ${res.status}`)
  return res.json()
}

export async function apiAdminGroupPendingMembers(groupId) {
  const res = await fetch(`${BASE}/admin/social/groups/${encodeURIComponent(groupId)}/members?status=pending`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /admin/social/groups/${groupId}/members ${res.status}`)
  return res.json()
}

// Auth: get current user (id, username, etc.)
export async function apiAuthMe() {
  const res = await fetch(`${BASE}/auth/me`, { headers: { ...authHeader() } })
  if (!res.ok) return null
  try { return await res.json() } catch { return null }
}

export async function apiAdminApproveMember(groupId, userId) {
  const res = await fetch(`${BASE}/admin/social/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}/approve`, { method: 'POST', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`POST /admin/social/groups/${groupId}/members/${userId}/approve ${res.status}`)
  return res.json()
}

// Social: owner management
export async function apiGroupMembers(idOrSlug, { status = 'joined', limit, offset } = {}) {
  const url = new URL(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members`, window.location.origin)
  if (status) url.searchParams.set('status', status)
  if (typeof limit === 'number') url.searchParams.set('limit', String(limit))
  if (typeof offset === 'number') url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug}/members ${res.status}`)
  const data = await res.json()
  return Array.isArray(data) ? data : (data?.items || [])
}

export async function apiGroupMemberCounts(idOrSlug) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/member-counts`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug}/member-counts ${res.status}`)
  return res.json()
}

export async function apiPromoteModerator(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/mods/${encodeURIComponent(userId)}`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/mods/${userId} ${res.status}`)
  return res.json()
}

export async function apiDemoteModerator(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/mods/${encodeURIComponent(userId)}`, {
    method: 'DELETE', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`DELETE /social/groups/${idOrSlug}/mods/${userId} ${res.status}`)
  return res.json()
}

export async function apiUpdateGroupSettings(idOrSlug, { privacy, joinPolicy, imageUrl } = {}) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}`, {
    method: 'PATCH', headers: { ...authHeader(), 'Content-Type': 'application/json' },
  body: JSON.stringify({ privacy, joinPolicy, imageUrl }),
  })
  if (!res.ok) throw new Error(`PATCH /social/groups/${idOrSlug} ${res.status}`)
  return res.json()
}

export async function apiGroupPending(idOrSlug) {
  const url = new URL(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members`, window.location.origin)
  url.searchParams.set('status', 'pending')
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/groups/${idOrSlug}/members?status=pending ${res.status}`)
  return res.json()
}

export async function apiApproveMember(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members/${encodeURIComponent(userId)}/approve`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/members/${userId}/approve ${res.status}`)
  return res.json()
}

export async function apiDenyMember(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members/${encodeURIComponent(userId)}/deny`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/members/${userId}/deny ${res.status}`)
  return res.json()
}

export async function apiBanMember(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members/${encodeURIComponent(userId)}/ban`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/members/${userId}/ban ${res.status}`)
  return res.json()
}

export async function apiUnbanMember(idOrSlug, userId) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}/members/${encodeURIComponent(userId)}/unban`, {
    method: 'POST', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`POST /social/groups/${idOrSlug}/members/${userId}/unban ${res.status}`)
  return res.json()
}

export async function apiDeleteGroup(idOrSlug) {
  const res = await fetch(`${BASE}/social/groups/${encodeURIComponent(idOrSlug)}`, {
    method: 'DELETE', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`DELETE /social/groups/${idOrSlug} ${res.status}`)
  return res.json()
}

// --- Friends ---
export async function apiFriendSearch(q) {
  const url = new URL(`${BASE}/friends/search`, window.location.origin)
  if (q) url.searchParams.set('q', q)
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /friends/search ${res.status}`)
  return res.json()
}

export async function apiFriendRequestsList() {
  const res = await fetch(`${BASE}/friends/requests`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /friends/requests ${res.status}`)
  return res.json()
}

export async function apiFriendsList() {
  const res = await fetch(`${BASE}/friends`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /friends ${res.status}`)
  return res.json()
}

export async function apiFriendSend(toUserId) {
  const res = await fetch(`${BASE}/friends/requests`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ to: toUserId })
  })
  if (!res.ok) throw new Error(`POST /friends/requests ${res.status}`)
  return res.json()
}

export async function apiFriendCancel(requestId) {
  const res = await fetch(`${BASE}/friends/requests/${encodeURIComponent(requestId)}`, {
    method: 'DELETE', headers: { ...authHeader() },
  })
  if (!res.ok) throw new Error(`DELETE /friends/requests/${requestId} ${res.status}`)
  return res.json()
}

export async function apiFriendRespond(requestId, action) {
  const res = await fetch(`${BASE}/friends/requests/${encodeURIComponent(requestId)}/respond`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ action })
  })
  if (!res.ok) throw new Error(`POST /friends/requests/${requestId}/respond ${res.status}`)
  return res.json()
}

export async function apiFriendStatus(username) {
  const res = await fetch(`${BASE}/friends/status/${encodeURIComponent(username)}`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /friends/status/${username} ${res.status}`)
  return res.json()
}

export async function apiFriendRemove(userId) {
  const res = await fetch(`${BASE}/friends/${encodeURIComponent(userId)}/remove`, { method: 'POST', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`POST /friends/${userId}/remove ${res.status}`)
  return res.json()
}

// --- Messaging ---
export async function apiMsgStreamConnect() {
  // caller will create EventSource('/api/messages/stream') directly; this is a placeholder if needed
  return null
}

export async function apiPresenceHeartbeat() {
  const res = await fetch(`${BASE}/presence/heartbeat`, { method: 'POST', headers: { ...authHeader() } })
  return res.ok
}

export async function apiMsgThreads() {
  const res = await fetch(`${BASE}/messages/threads`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /messages/threads ${res.status}`)
  return res.json()
}

export async function apiMsgThread(id, { limit = 50, offset = 0 } = {}) {
  const url = new URL(`${BASE}/messages/threads/${encodeURIComponent(id)}`, window.location.origin)
  if (limit) url.searchParams.set('limit', String(limit))
  if (offset) url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /messages/threads/${id} ${res.status}`)
  return res.json()
}

export async function apiMsgMarkRead(id) {
  const res = await fetch(`${BASE}/messages/threads/${encodeURIComponent(id)}/read`, {
    method: 'POST', headers: { ...authHeader() }
  })
  if (!res.ok) throw new Error(`POST /messages/threads/${id}/read ${res.status}`)
  return res.json()
}

export async function apiMsgSend(id, text) {
  const res = await fetch(`${BASE}/messages/threads/${encodeURIComponent(id)}/messages`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ text })
  })
  if (!res.ok) throw new Error(`POST /messages/threads/${id}/messages ${res.status}`)
  return res.json()
}

export async function apiMsgTyping(id, state = 'start') {
  const res = await fetch(`${BASE}/messages/threads/${encodeURIComponent(id)}/typing`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ state })
  })
  if (!res.ok) throw new Error(`POST /messages/threads/${id}/typing ${res.status}`)
  return res.json()
}

export async function apiMsgStartDm({ userId, username }) {
  const res = await fetch(`${BASE}/messages/dm/start`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' }, body: JSON.stringify({ userId, username })
  })
  if (!res.ok) throw new Error(`POST /messages/dm/start ${res.status}`)
  return res.json()
}

export async function apiGroupChatStatus(slug) {
  const res = await fetch(`${BASE}/messages/group/${encodeURIComponent(slug)}/status`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /messages/group/${slug}/status ${res.status}`)
  return res.json()
}

export async function apiGroupChatJoin(slug) {
  const res = await fetch(`${BASE}/messages/group/${encodeURIComponent(slug)}/join`, { method: 'POST', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`POST /messages/group/${slug}/join ${res.status}`)
  return res.json()
}

export async function apiGroupChatLeave(slug) {
  const res = await fetch(`${BASE}/messages/group/${encodeURIComponent(slug)}/leave`, { method: 'POST', headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`POST /messages/group/${slug}/leave ${res.status}`)
  return res.json()
}

// --- Profile ---
export async function apiGetProfile() {
  const res = await fetch(`${BASE}/profile`, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /profile ${res.status}`)
  return res.json()
}

export async function apiUpdateProfile({ display_name, about }) {
  const res = await fetch(`${BASE}/profile`, {
    method: 'PATCH', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ display_name, about }),
  })
  if (!res.ok) throw new Error(`PATCH /profile ${res.status}`)
  return res.json()
}

export async function apiUpdateEmail(email) {
  const res = await fetch(`${BASE}/profile`, {
    method: 'PATCH', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  })
  if (!res.ok) {
    let msg = `PATCH /profile ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

export async function apiChangePassword(currentPassword, newPassword) {
  const res = await fetch(`${BASE}/profile`, {
    method: 'PATCH', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword }),
  })
  if (!res.ok) {
    let msg = `PATCH /profile ${res.status}`
    try { const j = await res.json(); if (j?.error) msg += ` ${j.error}` } catch { /* noop */ }
    throw new Error(msg)
  }
  return res.json()
}

// Profile posts
export async function apiMyPosts({ limit = 30, offset = 0 } = {}) {
  const url = new URL(`${BASE}/social/me/posts`, window.location.origin)
  if (limit) url.searchParams.set('limit', String(limit))
  if (offset) url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/me/posts ${res.status}`)
  return res.json()
}

export async function apiCreateMyPost({ content, attachments = [] }) {
  const res = await fetch(`${BASE}/social/me/posts`, {
    method: 'POST', headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: JSON.stringify({ content, attachments }),
  })
  if (!res.ok) throw new Error(`POST /social/me/posts ${res.status}`)
  return res.json()
}

export async function apiMyFriendsPosts({ limit = 30, offset = 0 } = {}) {
  const url = new URL(`${BASE}/social/me/friends-posts`, window.location.origin)
  if (limit) url.searchParams.set('limit', String(limit))
  if (offset) url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search, { headers: { ...authHeader() } })
  if (!res.ok) throw new Error(`GET /social/me/friends-posts ${res.status}`)
  return res.json()
}

export async function apiGetUserPublic(username) {
  const res = await fetch(`${BASE}/social/users/${encodeURIComponent(username)}`)
  if (!res.ok) {
    let code = `${res.status}`
    try { const j = await res.json(); if (j?.error) code = j.error } catch { /* noop */ }
    const err = new Error(`GET /social/users/${username} ${code}`)
    err.code = code
    throw err
  }
  return res.json()
}

export async function apiUserPosts(username, { limit = 30, offset = 0 } = {}) {
  const url = new URL(`${BASE}/social/users/${encodeURIComponent(username)}/posts`, window.location.origin)
  if (limit) url.searchParams.set('limit', String(limit))
  if (offset) url.searchParams.set('offset', String(offset))
  const res = await fetch(url.pathname + url.search)
  if (!res.ok) throw new Error(`GET /social/users/${username}/posts ${res.status}`)
  return res.json()
}
