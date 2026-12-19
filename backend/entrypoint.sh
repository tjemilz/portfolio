#!/bin/sh
set -eu

if [ ! -w /app/data ]; then
    echo "ERROR: /app/data is not writable by uid $(id -u)." >&2
    echo "On the host: mkdir -p backend/data && chown -R $(id -u):$(id -g) backend/data backend/media" >&2
    exit 1
fi

echo "Running database migrations..."
python manage.py migrate --noinput

echo "Collecting static files..."
python manage.py collectstatic --noinput --clear

echo "Creating default galleries if needed..."
python manage.py create_default_galleries || true

# Small server: 2 workers x 4 threads keeps RAM low while serving concurrent requests
echo "Starting Gunicorn..."
exec gunicorn core.wsgi:application \
    --bind 0.0.0.0:8000 \
    --workers "${GUNICORN_WORKERS:-2}" \
    --threads "${GUNICORN_THREADS:-4}" \
    --worker-tmp-dir /tmp \
    --max-requests 1000 --max-requests-jitter 100 \
    --timeout 60 \
    --access-logfile -
