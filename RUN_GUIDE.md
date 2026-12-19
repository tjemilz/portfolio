# Guide d'exploitation : Still24 Portfolio (v3)

Mise en service, exploitation courante, mises à jour et sauvegardes.

---

## 1. Architecture

```mermaid
flowchart LR
    Browser["Navigateur"]
    CF["Cloudflare Tunnel (cloudflared sur l'hôte)"]
    Nginx["Nginx (127.0.0.1:80)"]
    Next["Next.js 16 (:3000)"]
    Django["Django 6 / Gunicorn (:8000)"]
    Storage[("backend/data (SQLite), backend/media, logs")]

    Browser --> CF --> Nginx
    Nginx -->|/ et pages| Next
    Nginx -->|/api/ /static/| Django
    Next -->|données publiques, en interne| Django
    Django -->|X-Accel-Redirect /internal-media/| Nginx
    Django -->|revalidation| Next
    Django <--> Storage
```

- **Nginx** : seul point d'entrée, écoute uniquement sur `127.0.0.1:80`, derrière cloudflared. Il assure :
  - les en-têtes de sécurité (CSP, HSTS) ;
  - le rate-limit sur la connexion, le MFA, l'API et le rendu des galeries ;
  - le service des photos via `X-Accel-Redirect`.

  `/media/galleries/` et `/internal/` sont inaccessibles depuis l'extérieur.
- **Next.js** :
  - Accueil et galeries publiques : rendus côté serveur et mis en cache (5 min). Le backend déclenche une régénération immédiate dès qu'une galerie ou une image change.
  - Galeries privées et admin : rendus dans le navigateur.
  - `proxy.js` redirige vers `/login` sans cookie de session. C'est une aide d'ergonomie : l'autorisation réelle est faite par l'API.
- **Django** : API REST, JWT en cookies HttpOnly, CSRF, TOTP obligatoire pour les administrateurs, journal d'audit. L'admin Django n'est plus exposé.
- **Photos** : chaque image existe en trois versions :
  - miniature WebP 480 px (`?size=thumb`) ;
  - affichage WebP 1600 px (`?size=display`) ;
  - original, servi seulement si la galerie autorise le téléchargement.

  Les variantes ne contiennent pas d'EXIF (pas de GPS).

---

## 2. Premier lancement

### 2.1 Fichier `.env`

```bash
cp .env.example .env
chmod 600 .env
```

Remplacez chaque `change-me`. Ces variables sont obligatoires : sans elles, `docker compose` refuse de démarrer.

| Variable | Génération |
| :--- | :--- |
| `SECRET_KEY` | `python3 -c "import secrets; print(secrets.token_urlsafe(64))"` |
| `JWT_SIGNING_KEY` | idem (clé distincte) |
| `TOTP_ENCRYPTION_KEY` | `python3 -c "from cryptography.fernet import Fernet; print(Fernet.generate_key().decode())"` |
| `REVALIDATE_SECRET` | `python3 -c "import secrets; print(secrets.token_urlsafe(48))"` |

> [!WARNING]
> Ne perdez pas `TOTP_ENCRYPTION_KEY`. Elle chiffre les secrets TOTP : sans elle, chaque admin doit être réinitialisé avec `reset_mfa`.
> Changer `JWT_SIGNING_KEY` déconnecte tout le monde.
> `.env` ne doit jamais être commité (le hook pre-commit le bloque).

À adapter aussi : `BACKEND_ALLOWED_HOSTS`, `CSRF_TRUSTED_ORIGINS` et `CORS_ALLOWED_ORIGINS` (`https://still24.fr`). Variables `NEXT_PUBLIC_*` : elles sont intégrées au build, donc tout changement impose de reconstruire le frontend.

### 2.2 Dossiers

Les conteneurs tournent en utilisateur non root, uid 1000.

```bash
mkdir -p backend/data backend/media logs/nginx logs/backend
sudo chown -R 1000:1000 backend/data backend/media logs/backend
```

### 2.3 Construction et démarrage

```bash
docker compose up -d --build
docker compose ps          # backend « healthy », frontend et nginx « Up »
```

Au démarrage, `entrypoint.sh` lance successivement `migrate`, `collectstatic` et `create_default_galleries`, puis Gunicorn.

### 2.4 Premier administrateur

```bash
docker compose exec backend python manage.py create_admin --username <nom> --email <email>
```

Le mot de passe est demandé de façon interactive. Il ne passe donc jamais par la ligne de commande ni par l'historique du shell.

À la première connexion sur `/login`, le site impose l'enrôlement TOTP :
1. Scanner le QR code avec une application d'authentification.
2. Saisir le code affiché.
3. Télécharger les 10 codes de secours et les conserver hors ligne.

---

## 3. Migration depuis la v2

À faire une seule fois, sur le serveur.

```bash
docker compose down

# 1. Sauvegarde complète (voir section 6)

# 2. La base quitte backend/db.sqlite3 pour backend/data/
mkdir -p backend/data
mv backend/db.sqlite3 backend/data/db.sqlite3
sudo chown -R 1000:1000 backend/data backend/media logs/backend

# 3. Compléter .env avec les nouvelles variables
#    (JWT_SIGNING_KEY, TOTP_ENCRYPTION_KEY, REVALIDATE_SECRET), et renommer
#    DJANGO_SECRET_KEY en SECRET_KEY avec une nouvelle valeur (voir 2.1)

# 4. Construire et démarrer (applique les migrations MFA)
docker compose up -d --build

# 5. Générer les variantes WebP des photos existantes (--force corrige aussi les
#    dimensions des photos tournées par EXIF, utilisées par la grille)
docker compose exec backend python manage.py generate_thumbnails --force
```

Les nouvelles clés de signature invalident toutes les sessions v2 : chacun devra se reconnecter, et chaque administrateur passera par l'enrôlement TOTP. Les liens d'invitation v2 encore en attente ne fonctionnent plus : renvoyez-les depuis l'admin.

Les anciens conteneurs `portfolio-*` sont remplacés automatiquement par `docker compose up`.

---

## 4. Exploitation courante

```bash
docker compose up -d                 # démarrer
docker compose restart               # redémarrer
docker compose down                  # arrêter (données préservées)
docker compose logs -f backend       # logs (backend, frontend, nginx)
```

Le code Python est intégré à l'image : toute modification du backend impose de la reconstruire.

### Mode développement (sans Docker)

```bash
# Terminal 1
cd backend && source venv/bin/activate
DEBUG=True python manage.py runserver 8000

# Terminal 2 (Node >= 22.18)
npm run dev
```

Avec `DEBUG=True`, les clés `SECRET_KEY` et `TOTP_ENCRYPTION_KEY` ont des valeurs de développement. Sans Nginx, les photos protégées renvoient un corps vide (X-Accel-Redirect).

### Tests et contrôles

Les tests ne sont pas inclus dans l'image : lancez-les en local.

```bash
cd backend && DEBUG=True venv/bin/python manage.py test users galleries
npm run lint && npm run build
```

---

## 5. Mises à jour

```bash
# Frontend seul
docker compose build frontend && docker compose up -d --no-deps frontend

# Backend seul (les migrations s'appliquent au démarrage)
docker compose build backend && docker compose up -d --no-deps backend

# Tout (après un git pull) : sauvegarder d'abord
docker compose up -d --build && docker image prune -f
```

Les dépendances sont épinglées dans `backend/requirements.txt` et `package-lock.json`. Après modification, reconstruisez l'image concernée et relancez les tests.

---

## 6. Sauvegarde et restauration

La base est en mode WAL : un simple `cp` pendant que le site tourne peut produire une copie incohérente. Utilisez l'API de sauvegarde SQLite :

```bash
BACKUP_DIR="backups/$(date +%Y%m%d_%H%M%S)"
mkdir -p "$BACKUP_DIR" && chmod 700 "$BACKUP_DIR"

docker compose exec -T backend python -c "
import sqlite3
src = sqlite3.connect('/app/data/db.sqlite3')
dst = sqlite3.connect('/app/data/backup.sqlite3')
src.backup(dst); dst.close(); src.close()"
mv backend/data/backup.sqlite3 "$BACKUP_DIR/db.sqlite3"

tar -czf "$BACKUP_DIR/media.tar.gz" backend/media/
cp .env "$BACKUP_DIR/.env"
```

> [!CAUTION]
> Une sauvegarde contient des données personnelles (emails, hashes de mots de passe) et les secrets du `.env`. Stockez-la chiffrée et hors du dépôt git : `backups/` est ignoré, ne forcez jamais son ajout.

Restauration :

```bash
docker compose down
cp backups/<date>/db.sqlite3 backend/data/db.sqlite3
rm -f backend/data/db.sqlite3-wal backend/data/db.sqlite3-shm
tar -xzf backups/<date>/media.tar.gz -C .
sudo chown -R 1000:1000 backend/data backend/media
docker compose up -d
```

---

## 7. Aide-mémoire

| Action | Commande |
| :--- | :--- |
| Créer un administrateur | `docker compose exec backend python manage.py create_admin --username <nom> --email <email>` |
| Téléphone TOTP perdu | `docker compose exec backend python manage.py reset_mfa <nom>` (réenrôlement à la connexion suivante) |
| Générer les variantes manquantes | `docker compose exec backend python manage.py generate_thumbnails` (`--force` pour tout régénérer) |
| Importer des photos déposées sur disque | `docker compose exec backend python manage.py sync_galleries --dry-run` |
| Débloquer un compte (django-axes) | `docker compose exec backend python manage.py axes_reset_username <nom>` |
| Shell Django | `docker compose exec backend python manage.py shell` |
| Recharger Nginx | `docker compose exec nginx nginx -s reload` |
| Activer le hook anti-secrets (une fois par clone) | `git config core.hooksPath .githooks` |
