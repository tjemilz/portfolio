"""
Audit trail for administrative actions, routed to the 'audit' logger (syslog/Wazuh).
"""

import json
import logging

logger = logging.getLogger('audit')


def clean(value):
    """Strip CR/LF so user-controlled values cannot forge extra log lines."""
    return str(value).replace('\r', '\\r').replace('\n', '\\n')


def client_ip(request):
    """Nginx overwrites X-Real-IP with the address it resolved (Cloudflare-aware), so it is trusted."""
    meta = request.META
    return clean(meta.get('HTTP_X_REAL_IP') or meta.get('REMOTE_ADDR', ''))[:64]


def audit(request, action, target=None, **details):
    user = getattr(request, 'user', None)
    actor = user.username if user is not None and user.is_authenticated else 'anonymous'
    logger.info(
        'AUDIT action=%s actor=%s target=%s ip=%s details=%s',
        clean(action), clean(actor), clean(target), client_ip(request),
        clean(json.dumps(details, default=str, ensure_ascii=False)),
    )
