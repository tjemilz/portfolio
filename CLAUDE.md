# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Photography portfolio (still24.fr): Next.js 16 frontend (App Router, React 19, Tailwind 4, plain JS) + Django 6 / DRF backend (SQLite), behind Nginx, deployed with Docker Compose behind a Cloudflare Tunnel (cloudflared runs on the host). Docs and UI text are in French. Ops procedures live in `RUN_GUIDE.md`.

## Commands

Local dev (two terminals, Node >= 22.18):
```bash
cd backend && source venv/bin/activate && DEBUG=True python manage.py runserver 8000   # API on :8000
npm run dev                                                                             # Next.js on :3000
```
`DEBUG` defaults to False and then requires real `SECRET_KEY` / `TOTP_ENCRYPTION_KEY`; `DEBUG=True` supplies dev fallbacks. In dev, `next.config.mjs` rewrites `/api/*` to `INTERNAL_API_URL` (default `http://127.0.0.1:8000`). Leave `NEXT_PUBLIC_API_URL` empty for same-origin calls.

- Frontend: `npm run lint` (ESLint flat config), `npm run build`
- Backend tests (Django runner, no pytest): `cd backend && DEBUG=True venv/bin/python manage.py test users galleries`
  - Single test: `... manage.py test galleries.test_security.<Class>.test_<name>`
  - Tests are excluded from the Docker image (`.dockerignore`): run them locally.
- Management commands: `create_admin --username --email` (password prompted or `DJANGO_ADMIN_PASSWORD`), `reset_mfa <username>`, `create_default_galleries`, `generate_thumbnails [--force] [--image-id]`, `sync_galleries [--dry-run] [--folder X]`, `migrate_v1_data`

Docker: `docker compose up -d --build`. Backend code is baked into the image (no source mounts): rebuild after Python changes. Persistent data: `backend/data/db.sqlite3` (`SQLITE_PATH`, WAL mode), `backend/media/`, `logs/`. Containers run as uid 1000; backend is `read_only` with a tmpfs `/tmp`. The entrypoint runs `migrate`, `collectstatic`, `create_default_galleries`, then Gunicorn.

## Architecture

**Routing (`nginx/nginx.conf`, snippets in `nginx/snippets/`):** `/api/` and `/static/` go to Django, everything else to Next.js. Security headers live in `snippets/security_headers.conf` and must be included in every `location` that sets its own `add_header` (nginx drops inherited headers otherwise). Rate limits: `login_limit` (login, MFA), `api_limit`, `page_limit` (`/gallery/`). `/internal/` and `/media/galleries/` are blocked from outside. The client IP comes from `CF-Connecting-IP` (trusted from local ranges only) and is forwarded as `X-Real-IP`, which is the only header Django trusts (`core.audit.client_ip`, axes).

**Protected media:** files are never served directly. `/api/media/secure/<uuid>/?size=thumb|display` serves WebP variants (480/1600 px, no EXIF) under `media/variants/`; without `size`, the original is served only if `Image.objects.downloadable_by(user)` allows it, else the display variant. `serve_secure_media` returns `X-Accel-Redirect: /internal-media/<path>`; with `runserver` the body is empty. All uploads go through `galleries/images.py` (`validate_image_file`, `create_image`, `generate_variants`): Pillow-verified JPEG/PNG/WebP only, size and pixel limits.

**Access model:** `CustomUser` (UUID PK) has `role` PUBLIC/PRIVATE/ADMIN; `is_admin_user` = ADMIN role or superuser. Private galleries are visible to members of their `allowed_groups`. `Image` ↔ `Gallery` is many-to-many. Visibility rules live only in `Gallery.objects.visible_to(user)`, `Image.objects.visible_to(user)` and `Image.objects.downloadable_by(user)` (`galleries/models.py`): use them, never re-implement filtering in views.

**Auth (`users/`):**
- SimpleJWT in HttpOnly SameSite=Strict cookies: `access_token` (path `/`), `refresh_token` (path `/api/auth/`), plus a non-sensitive `session_hint` read by `proxy.js`.
- Signing key: `JWT_SIGNING_KEY`. Refresh rotation and blacklisting are on.
- `JWTCookieAuthentication` enforces CSRF (`X-CSRFToken`, cookie from `GET /api/auth/csrf/`) when the token comes from the cookie.
- Login goes through django-axes and ntfy notifications.
- No public registration: invitations via `/api/auth/invite/`. The token is stored as a SHA-256 hash, expires after 7 days and is passed in the URL fragment.

**Admin MFA (`users/mfa.py`):**
- Admins never get cookies from login. They receive a signed `mfa_token` and must complete `/api/auth/mfa/verify/` or `setup/` + `confirm/`.
- TOTP secrets are Fernet-encrypted (`TOTP_ENCRYPTION_KEY`), with replay protection (`totp_last_step`), a lockout, and 10 single-use recovery codes.
- `users.permissions.IsAdminUser` also requires the `mfa` claim in the token. All write endpoints use it.
- The Django admin is mounted (at `django-admin/`) only if `DJANGO_ADMIN_ENABLED`.

**API layout:** `/api/auth/` → `users/urls.py`. `/api/` → `galleries/urls.py` (DRF router: `galleries`, `galleries/images`, `galleries/print-requests`, `galleries/groups`). Galleries use `slug` lookup. Pagination is `core.pagination.StandardPagination` (20, max 100). The frontend uses `fetchAll` to follow `next`. Admin actions are logged through `core.audit.audit()` (logger `audit`).

**Frontend:**
- `app/lib/api.js` is the single client: `credentials: 'include'`, CSRF header, single-flight refresh on 401. Use `apiFetch` / `fetchAll` / `errorMessage`, never raw `fetch`.
- `app/lib/images.js` builds image URLs: `thumbUrl`, `displayUrl`, `originalUrl` (downloads only), `srcSet`.
- Public pages (`app/page.js`, `app/gallery/[slug]/page.js`) are cached Server Components (`revalidate = 300`) reading anonymously from `INTERNAL_API_URL` via `app/lib/server-api.js`. They must never use visitor cookies, since the HTML is shared.
- Private galleries fall back to client rendering (`PrivateGallery.jsx`).
- Django signals (`galleries/revalidation.py`, debounced) POST to `FRONTEND_REVALIDATE_URL` (`app/internal/revalidate/route.js`, secret `REVALIDATE_SECRET`).

**Config:** `core/settings.py` reads env via python-decouple. Required in prod: `SECRET_KEY` (50+ chars), `JWT_SIGNING_KEY`, `TOTP_ENCRYPTION_KEY`, `REVALIDATE_SECRET` (compose fails fast with `${VAR:?}`). `NEXT_PUBLIC_*` vars are baked in at frontend build time. Logging goes to syslog (Wazuh format) when `/dev/log` exists, otherwise to `backend/logs/`.

## Security notes

- Never commit user data or secrets (`.env*`, `*.sqlite3`, backups, `backend/data/`, `backend/media/`, logs, keys). A pre-commit hook enforces it: enable it once per clone with `git config core.hooksPath .githooks`. Stage files explicitly and never push without the owner's approval.
- History was rewritten on 2026-12-19 to purge `backend/db.sqlite3` and `backend/static/images_data.json` (all branches and tags force-pushed). Never reintroduce them. Any further history rewrite or force-push needs explicit owner approval.
- Losing `TOTP_ENCRYPTION_KEY` forces `reset_mfa` for every admin. Rotating `JWT_SIGNING_KEY` logs everyone out.
