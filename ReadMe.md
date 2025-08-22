# Vonix Network — React + Vite

A fast React app built with Vite, with a Node/Express API and production configs for Nginx and systemd.

This guide covers:
- Local development and build
- Production setups for Ubuntu, Windows, and Manjaro (Arch)
- Site personalization (website name, logo, favicon) via Setup and Admin
- How to change the profile picture behavior

---

## Tech Stack
- React + Vite (frontend)
- Node.js + Express (API in `server/`)
- Nginx (reverse proxy, TLS)
- systemd (Linux service)

---

## Prerequisites
- Node.js 18+ (LTS recommended)
- npm (bundled with Node)

Optional (for production):
- Nginx
- certbot (Let’s Encrypt) or other TLS solution
- systemd (Linux)

---

## Local Development

1) Install dependencies
```bash
npm install
```

2) Start dev server
```bash
npm run dev
```
Default: http://localhost:5173

3) Build for production
```bash
npm run build
```
Build output goes to `dist/`.

4) Preview the production build
```bash
npm run preview
```

---

## Environment Variables

- Copy any `.env.example` to `.env` and fill values as needed.
- The API can also read environment variables from the process (e.g., systemd `Environment=` entries).

---

## Site Personalization (Branding)

You can configure the site name, logo, and favicon either during the initial setup or later from the Admin Dashboard.

- Initial Setup (`/setup`)
  - The setup form now includes optional fields:
    - Site Name
    - Logo URL
    - Favicon URL
  - These are stored in the database settings table. If omitted, environment defaults are used.

- Admin Dashboard → Settings
  - Navigate to `Admin → Settings` and edit:
    - Site Name
    - Logo URL
    - Favicon URL
  - Click Save to persist. Changes take effect immediately on the client. The backend also attempts to write defaults to `.env` for persistence.

- Frontend behavior
  - `src/App.jsx` loads public settings from the API on start and applies:
    - Document title to the Site Name.
    - Favicon `<link rel="icon">` to the Favicon URL (creates the tag if missing).
  - `src/components/AnimatedTitle.jsx` accepts a dynamic logo URL and site name for the header branding, falling back to `src/assets/Logo.png`.

- Backend API
  - Public (no auth): `GET /api/settings/public`
    - Returns `{ siteName, siteLogoUrl, siteFaviconUrl }`.
  - Admin: `PATCH /api/admin/settings` (requires admin/owner JWT)
    - Accepts `{ site_name, site_logo_url, site_favicon_url }` and selected secret env updates.

- Environment defaults
  - Add these to `.env` or your process environment (see `deploy/.env.example`):
    - `SITE_NAME=Vonix.Network`
    - `SITE_LOGO_URL=`
    - `SITE_FAVICON_URL=`
- Profile picture (user avatars)
  - File: `src/components/social/SocialProfile.jsx`
  - Current behavior pulls Minecraft avatars:
    ```js
    const avatarUrl = (name, size = 120) => `https://mc-heads.net/avatar/${encodeURIComponent(name)}/${size}`
    ```
  - To use a single default avatar for everyone:
    ```js
    const avatarUrl = (_name, size = 120) => `/avatars/default.png` // place in public/avatars/
    ```
  - To support user-uploaded avatars, add an `avatar` URL to user profiles in the API and prefer that when present.

---

## Production Setup — Ubuntu (22.04+)

Deploys:
- Static frontend at `/var/www/vonix` served by Nginx
- Node API on port 5175 (via `server/index.js`) managed by systemd, proxied by Nginx

1) Install packages
```bash
sudo apt update
sudo apt install -y nginx nodejs npm rsync
```
(Optional) Install Node LTS with nvm for better control.

2) Build frontend
```bash
npm ci
npm run build
```

3) Copy build to web root
```bash
sudo mkdir -p /var/www/vonix
sudo rsync -a dist/ /var/www/vonix/
```

4) Run the API via systemd
- Use `deploy/vonix.service` as a template. Adjust paths if needed.
  - `WorkingDirectory=/var/www/vonix` (or your repo path)
  - `ExecStart=/usr/bin/node server/index.js`
  - `Environment=PORT=5175 NODE_ENV=production`
```bash
sudo cp deploy/vonix.service /etc/systemd/system/vonix.service
sudo systemctl daemon-reload
sudo systemctl enable --now vonix
sudo systemctl status vonix
```

5) Nginx configuration
- Use `deploy/nginx.conf` as reference. Update:
  - `server_name` to your domain(s)
  - `ssl_certificate` paths if using certbot-managed files
  - `root /var/www/vonix;`
```bash
sudo tee /etc/nginx/sites-available/vonix <<'EOF'
# paste adjusted deploy/nginx.conf contents here
EOF
sudo ln -s /etc/nginx/sites-available/vonix /etc/nginx/sites-enabled/vonix
sudo nginx -t
sudo systemctl reload nginx
```

6) TLS with Let’s Encrypt
```bash
sudo apt install -y certbot python3-certbot-nginx
sudo certbot --nginx -d yourdomain.com -d api.yourdomain.com
```

7) Zero-downtime updates
```bash
npm run build
sudo rsync -a dist/ /var/www/vonix/
sudo systemctl restart vonix
sudo systemctl reload nginx
```

---

## Production Setup — Manjaro (Arch)

1) Install packages
```bash
sudo pacman -Syu --noconfirm
sudo pacman -S --noconfirm nginx nodejs npm rsync
```

2) Build and deploy frontend
```bash
npm ci
npm run build
sudo mkdir -p /var/www/vonix
sudo rsync -a dist/ /var/www/vonix/
```

3) systemd service for API
- Use `deploy/vonix.service` as template; adjust `WorkingDirectory` and `ExecStart`.
```bash
sudo cp deploy/vonix.service /etc/systemd/system/vonix.service
sudo systemctl daemon-reload
sudo systemctl enable --now vonix
sudo systemctl status vonix
```

4) Nginx config and TLS
- Create a server block similar to `deploy/nginx.conf` (note Arch uses a single `nginx.conf` by default; you may include `sites-enabled` yourself or inline the server blocks).
```bash
sudo nginx -t
sudo systemctl enable --now nginx
sudo systemctl reload nginx
```
- TLS: install certbot (`sudo pacman -S --noconfirm certbot`) and use webroot or a reverse proxy to obtain certs. Update `ssl_certificate` paths accordingly.

---

## Production Setup — Windows Server

Option A — IIS + ARR reverse proxy:
- Install Node.js LTS.
- Build frontend: `npm ci && npm run build`.
- Serve `dist/` via IIS site root.
- Install IIS URL Rewrite + ARR; reverse proxy `/` (or `/api`) to `http://127.0.0.1:5175`.
- Run Node API as a Windows service with NSSM:
  - Command: `nssm install Vonix "C:\\Program Files\\nodejs\\node.exe" "C:\\path\\to\\repo\\server\\index.js"`
  - Set environment: `PORT=5175`, `NODE_ENV=production`.

Option B — Nginx for Windows:
- Install Nginx (Windows build).
- Use a config similar to `deploy/nginx.conf` (adjust Windows paths).
- Serve `dist/` and proxy to `127.0.0.1:5175`.
- Keep Nginx and Node running via NSSM.

TLS on Windows:
- Use a cert from your provider, or a Windows-native ACME client. Alternatively, terminate TLS on a Linux reverse proxy.

---

## File Map (key paths)

- `index.html` — site title and favicon link.
- `public/` — static assets at site root (add `favicon.ico/svg/png` here).
- `src/assets/Logo.png` and `public/*.svg` — logos, replace as needed.
- `src/components/social/SocialProfile.jsx` — avatar logic (`avatarUrl()`).
- `deploy/nginx.conf` — Nginx sample for frontend + API.
- `deploy/vonix.service` — systemd unit for API.
- `server/index.js` — API entrypoint.

---

## Troubleshooting

- SPA 404s:
  - Ensure Nginx fallback: `try_files $uri $uri/ /index.html;`
- API unreachable:
  - Check service logs: `journalctl -u vonix -e`
  - Confirm `PORT=5175` and Nginx upstream target.
- Stale assets:
  - Nginx config uses long caching for static files. Hard refresh or bump asset names on updates.
- TLS:
  - Verify cert/key paths and matching domains. Renew with certbot as needed.

---

## Appendix: Environment Variables

The API reads env via `dotenv` (`server/index.js`). Copy `deploy/.env.example` to `.env` and set at least `JWT_SECRET`.

- `NODE_ENV` — `production` or `development`
- `PORT` — API port (default `5175`)
- `CORS_ORIGINS` — comma-separated list of allowed origins for CORS
- `JWT_SECRET` — required; secret for signing auth tokens
- `SITE_NAME` — default site name if DB settings are not set
- `SITE_LOGO_URL` — default logo URL
- `SITE_FAVICON_URL` — default favicon URL
- `DISCORD_BOT_TOKEN` — optional; enables live bridge when combined with channel id
- `DISCORD_CHANNEL_ID` — optional; Discord text channel id for the bridge
- `DISCORD_WEBHOOK_URL` — optional; if set, sending to Discord works even without bot login (webhook-only)
- `DISCORD_WEBHOOK_AVATAR` — optional; default avatar when sending via webhook without a user-specific image

Notes:
- Public site settings endpoint uses DB values when present, falling back to env defaults.
- Admin Settings writes to the DB; you can still manage secrets via env and not expose them in the UI.

## Data and Backups

- SQLite location: `server/data/vonix.sqlite` (created on first run; see `server/db.js`).
- Backup (Linux):
  ```bash
  systemctl stop vonix # if using systemd
  cp server/data/vonix.sqlite server/data/vonix-$(date +%Y%m%d%H%M).sqlite.bak
  systemctl start vonix
  ```
- Backup (Windows, PowerShell):
  ```powershell
  Copy-Item .\server\data\vonix.sqlite .\server\data\vonix.$(Get-Date -Format yyyyMMddHHmm).sqlite.bak
  ```

## API Map (selected)

- `GET /api/health` — status including DB/setup and Discord readiness
- `GET /api/settings/public` — public branding and flags
- Setup: `GET /api/setup`, `POST /api/setup`
- Admin:
  - `GET /api/admin/health`
  - `PATCH /api/admin/settings`
  - `GET /api/admin/metrics`
  - `GET /api/admin/logs` (SSE)
- Auth helpers (JWT in `Authorization: Bearer <token>`): `requireAuth`, `requireAdminAccess`
- Servers: `GET /api/servers`, `POST /api/servers`, `PATCH /api/servers/:id`, `DELETE /api/servers/:id`
- Users: `GET /api/users`, `GET /api/users/:id`, `POST /api/users`, `PATCH /api/users/:id`, `DELETE /api/users/:id`
- Social — Groups:
  - `GET /api/social/groups`
  - `GET /api/social/groups/:slug`
  - `POST /api/social/groups` (auth)
  - Group posts/comments/likes/invites exist in DB; see `server/index.js` for routes as they evolve
- Discord bridge:
  - `GET /api/discord/stream` (SSE)
  - `GET /api/discord/messages`
  - `POST /api/discord/messages` (auth; uses webhook when available)
- Presence: `POST /api/presence/heartbeat` (auth)

## Dev/Windows Tips

- `npm run dev` runs Vite (5173) and the API (5175) concurrently.
- Change API port via `PORT` env; update proxies accordingly (Nginx/IIS/ARR).
- CORS: set `CORS_ORIGINS` to a comma-separated list of your domains.
- If serving behind a proxy, ensure SPA fallback (e.g., Nginx `try_files ... /index.html`).

---

## License

Proprietary unless otherwise specified.
