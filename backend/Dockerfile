FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .
RUN chmod +x /app/entrypoint.sh

# Non-root user; only media/ and logs/ must be writable at runtime
RUN adduser --disabled-password --gecos '' --uid 1000 appuser && \
    mkdir -p /app/data /app/media/galleries/images /app/media/variants /app/logs /app/staticfiles && \
    chown -R appuser:appuser /app/data /app/media /app/logs /app/staticfiles

USER appuser

EXPOSE 8000

ENTRYPOINT ["/app/entrypoint.sh"]
