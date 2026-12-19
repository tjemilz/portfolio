"""
Notification service for security alerts via ntfy.
Sends notifications when users login, including IP and client metadata.
"""

import logging
import threading
from datetime import datetime
import requests
from django.conf import settings

logger = logging.getLogger(__name__)


class NtfyNotificationService:
    """Service to send security and login notifications via ntfy."""
    
    def __init__(self):
        self.enabled = getattr(settings, 'NTFY_ENABLED', False)
        self.server_url = getattr(settings, 'NTFY_SERVER_URL', 'https://ntfy.sh')
        self.topic_success = getattr(settings, 'NTFY_TOPIC_SUCCESS', 'portfolio-login-success')
        self.topic_failed = getattr(settings, 'NTFY_TOPIC_FAILED', 'portfolio-login-failed')
        self.auth_token = getattr(settings, 'NTFY_AUTH_TOKEN', None)
    
    PRIORITIES = {'min': 1, 'low': 2, 'default': 3, 'high': 4, 'urgent': 5}

    def send_notification(self, topic, title, message, priority='default', tags=None):
        """
        Publishes in the background so a slow ntfy server never blocks a login request.
        JSON publishing is used because HTTP headers cannot carry emoji/UTF-8 titles.
        """
        if not self.enabled:
            logger.debug("Ntfy disabled. Topic: %s", topic)
            return False
        payload = {
            'topic': topic,
            'title': title,
            'message': message,
            'priority': self.PRIORITIES.get(priority, 3),
            'tags': tags or [],
        }
        threading.Thread(target=self._publish, args=(payload,), daemon=True).start()
        return True

    def _publish(self, payload):
        headers = {'Authorization': f'Bearer {self.auth_token}'} if self.auth_token else {}
        try:
            response = requests.post(self.server_url.rstrip('/'), json=payload, headers=headers, timeout=5)
            if response.status_code != 200:
                logger.warning("Ntfy notification rejected: HTTP %s", response.status_code)
        except requests.RequestException as e:
            logger.warning("Ntfy notification failed: %s", e)

    def get_client_ip(self, request):
        """Client IP as resolved by Nginx (X-Real-IP); never trust raw forwarding headers."""
        if not request:
            return 'Unknown'
        from core.audit import client_ip
        return client_ip(request) or 'Unknown'

    def get_client_country(self, request):
        if not request:
            return None
        return request.META.get('HTTP_CF_IPCOUNTRY')

    def notify_login_success(self, user, request):
        ip = self.get_client_ip(request)
        country = self.get_client_country(request)
        country_str = f" ({country})" if country else ""
        title = f"🔐 Connexion: {user.username}"
        message = (
            f"✅ Connexion réussie\n\n"
            f"👤 Utilisateur: {user.username}\n"
            f"📧 Email: {user.email}\n"
            f"🎭 Rôle: {user.role}\n"
            f"🌐 IP: {ip}{country_str}\n"
            f"🕒 Heure: {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}"
        )
        self.send_notification(
            topic=self.topic_success,
            title=title,
            message=message,
            priority='default',
            tags=['lock', 'white_check_mark']
        )

    def notify_login_failed(self, username, request, reason=None):
        ip = self.get_client_ip(request)
        country = self.get_client_country(request)
        country_str = f" ({country})" if country else ""
        title = f"⚠️ Échec connexion: {username}"
        message = (
            f"❌ Tentative de connexion rejetée\n\n"
            f"👤 Identifiant: {username}\n"
            f"🌐 IP: {ip}{country_str}\n"
            f"⚠️ Raison: {reason or 'Identifiants invalides'}\n"
            f"🕒 Heure: {datetime.now().strftime('%d/%m/%Y %H:%M:%S')}"
        )
        self.send_notification(
            topic=self.topic_failed,
            title=title,
            message=message,
            priority='high',
            tags=['warning', 'no_entry']
        )


ntfy_service = NtfyNotificationService()
