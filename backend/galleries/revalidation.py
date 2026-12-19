"""
Tells the Next.js frontend to rebuild its cached public pages after a change.

Debounced: a bulk operation (100 images) triggers a single call a few seconds later.
"""

import logging
import threading

import requests
from django.conf import settings

logger = logging.getLogger(__name__)

DEBOUNCE_SECONDS = 3
_timer = None
_lock = threading.Lock()


def _send():
    url = getattr(settings, 'FRONTEND_REVALIDATE_URL', '')
    secret = getattr(settings, 'REVALIDATE_SECRET', '')
    if not url or not secret:
        return
    try:
        response = requests.post(url, headers={'X-Revalidate-Secret': secret}, timeout=5)
        if response.status_code != 200:
            logger.warning("Frontend revalidation rejected: HTTP %s", response.status_code)
    except requests.RequestException as exc:
        logger.warning("Frontend revalidation failed: %s", exc)


def schedule_revalidation():
    global _timer
    if not getattr(settings, 'FRONTEND_REVALIDATE_URL', ''):
        return
    with _lock:
        if _timer is not None:
            _timer.cancel()
        _timer = threading.Timer(DEBOUNCE_SECONDS, _send)
        _timer.daemon = True
        _timer.start()
