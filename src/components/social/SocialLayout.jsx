import React from 'react'
import { Outlet } from 'react-router-dom'
import './social.css'

export default function SocialLayout() {
  return (
    <section className="social social-shell">
      <div className="social-inner">
        <main className="social-main social-fullwidth">
          <Outlet />
        </main>
      </div>
      {/* Optional theme toggle keyboard shortcut could live here in future if needed */}
    </section>
  )
}
