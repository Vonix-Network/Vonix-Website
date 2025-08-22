import React, { useEffect, useState } from 'react'
import { Navigate } from 'react-router-dom'
import { apiAdminHealth } from '../api'

export default function ProtectedRoute({ children }) {
  const [ok, setOk] = useState(null)
  useEffect(() => {
    (async () => {
      const healthy = await apiAdminHealth()
      setOk(healthy)
    })()
  }, [])

  if (ok === null) return null
  if (!ok) return <Navigate to="/" replace />
  return children
}
