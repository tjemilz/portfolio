# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Photography portfolio (still24.fr): Next.js 15 frontend (App Router, React 19, Tailwind 4, plain JS) + Django 5 / DRF backend (SQLite), behind Nginx, deployed with Docker Compose via Cloudflare Tunnel. Docs and UI text are in French. Ops details live in `RUN_GUIDE.md` and `DEPLOYMENT.md`.

## Commands

Local dev (two terminals):
```bash
cd backend && source venv/bin/activate && python manage.py runserver 8000   # API on :8000
npm run dev                                                                  # Next.js on :3000 (turbopack)
```
In dev, `next.config.mjs` rewrites `/api/*` to `INTERNAL_API_URL` (default `http://127.0.0.1:8000`), so the frontend calls the API same-origin. Leave `NEXT_PUBLIC_API_URL` empty for relative calls.

- Frontend lint / build: `npm run lint`, `npm run build`
- Backend tests (Django test runner, no pytest): `cd backend && python manage.py test users galleries`
  - Single test: `python manage.py test galleries.tests.GalleryAndAccessGroupTests.test_<name>`
  - In Docker: `docker compose exec backend python manage.py test users galleries`
- Migrations: `python manage.py makemigrations && python manage.py migrate`
- Custom management commands: `create_admin` (users), `create_default_galleries`, `sync_galleries [--dry-run] [--folder X]`, `generate_thumbnails`, `fix_gallery_associations`, `migrate_v1_data [source_db]` (galleries)

Docker:
```bash
docker compose up -d --build
docker compose build frontend && docker compose up -d --no-deps frontend
docker compose build backend && docker compose up -d --no-deps backend
```
The backend container mounts `backend/{galleries,users,core}`, `media/` and `db.sqlite3` from the host, so Python code changes only need a container restart. `backend/db.sqlite3` must exist as a file on the host before the first `up`, otherwise Docker creates a directory and `entrypoint.sh` aborts. The entrypoint runs `migrate`, `collectstatic` and `create_default_galleries` on every start, then Gunicorn.

## Architecture

**Request routing (nginx/nginx.conf):** `/api/` and `/static/` go to Django, everything else to Next.js. Nginx also rate-limits `/api/auth/login/` and Django `/admin/` login paths (`login_limit`), and the rest of `/api/` (`api_limit`).

**Protected media via X-Accel-Redirect:** image files are never served directly. `Image.secure_url` / `image_url` / `thumbnail_url` all point to `/api/media/secure/<uuid>/` (`galleries.views.serve_secure_media`). That view checks access (the image is in a public gallery, or the user is admin, or the user belongs to an `AccessGroup` allowed on one of its galleries), then returns an empty response with `X-Accel-Redirect: /internal-media/<path>`, and Nginx streams the file from the `internal` location. Nginx denies `/media/galleries/` outright. With `runserver` (no Nginx), these URLs return empty bodies; only `DEBUG` static serving of `/media/` works.

**Auth:** SimpleJWT with tokens in HttpOnly cookies (`access_token`, `refresh_token`), rotation and blacklisting enabled. `users.authentication.JWTCookieAuthentication` accepts a Bearer header first, then the cookie. Login goes through django-axes (lockout by username+IP; reads `CF-Connecting-IP` first) and sends ntfy notifications (`users/notifications.py`). There is no public registration: admins invite users (`/api/auth/invite/`, `accept-invitation`).
- Frontend: `app/lib/api.js` is the single API client (`credentials: 'include'`, single-flight refresh on 401, caches only non-sensitive profile data in `localStorage`). `app/providers/AuthProvider.js` exposes the user context. `middleware.js` only checks that an auth cookie *exists* before allowing `/admin/*`. The real authorization is always enforced by the backend.

**Access model:** `CustomUser` (UUID PK) has a `role` (PUBLIC/PRIVATE/ADMIN). `is_admin_user` = ADMIN role or superuser. `Gallery.visibility` is PUBLIC/PRIVATE; private galleries are visible to members of their `allowed_groups` (`AccessGroup.members`). `Image` ↔ `Gallery` is many-to-many, so one image can appear in several galleries. Visibility filtering is duplicated between `GalleryViewSet.get_queryset`, `ImageViewSet.get_queryset` and `serve_secure_media`: keep them consistent when changing access rules.

**API layout:** `/api/auth/` → `users/urls.py`. `/api/` → `galleries/urls.py` (DRF router: `galleries`, `galleries/images`, `galleries/print-requests`, `galleries/groups` + alias `groups`). Galleries use `slug` as lookup. Write actions require `IsAdminUser`. Default pagination is `core.pagination.StandardPagination` (20/page). `PrintRequest` / `PrintRequestItem` handle print orders.

**Config:** `core/settings.py` reads env via python-decouple. docker-compose maps `BACKEND_ALLOWED_HOSTS` → `ALLOWED_HOSTS` and `DJANGO_SECRET_KEY` → `SECRET_KEY`. `NEXT_PUBLIC_*` vars are baked in at frontend build time (Docker build args). Logging goes to syslog (Wazuh format) when `/dev/log` exists, otherwise to `backend/logs/portfolio.log`.

## Security notes

- Never commit user data or secrets (`.env*`, `*.sqlite3`, backups, `backend/media/`, logs, keys). A pre-commit hook enforces it: enable it once per clone with `git config core.hooksPath .githooks`. Stage files explicitly and never push without the owner's approval.

- Insecure defaults to keep in mind: `DEBUG` defaults to `True` and `SECRET_KEY` has a hardcoded fallback in `settings.py` and `docker-compose.yml`. `create_admin` defaults to password `admin123456`, so always pass `--password`.
- `SECRET_KEY` is also the JWT signing key: rotating it invalidates all sessions.
