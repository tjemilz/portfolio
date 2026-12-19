"""
JWT authentication from the Authorization header or the HttpOnly access cookie.
"""

from django.conf import settings
from django.middleware.csrf import CsrfViewMiddleware
from rest_framework import exceptions
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import AuthenticationFailed, InvalidToken


class _CSRFCheck(CsrfViewMiddleware):
    def _reject(self, request, reason):
        return reason


class JWTCookieAuthentication(JWTAuthentication):
    """
    Header tokens are not sent automatically by browsers, so they need no CSRF check.
    Cookie tokens are, so unsafe methods must carry a valid X-CSRFToken (double submit).
    """

    def authenticate(self, request):
        header = self.get_header(request)
        from_cookie = header is None
        if from_cookie:
            raw_token = request.COOKIES.get(getattr(settings, 'JWT_AUTH_COOKIE', 'access_token'))
        else:
            raw_token = self.get_raw_token(header)

        if raw_token is None:
            return None

        try:
            validated_token = self.get_validated_token(raw_token)
            user = self.get_user(validated_token)
        except (InvalidToken, AuthenticationFailed):
            if not from_cookie:
                raise
            # A stale cookie must not break public endpoints: treat as anonymous,
            # protected endpoints still answer 401 and the client refreshes
            return None
        if from_cookie:
            enforce_csrf(request)
        return user, validated_token


def enforce_csrf(request):
    """Same logic as DRF's SessionAuthentication.enforce_csrf; also used by cookie-only auth views."""
    def dummy_get_response(request):
        return None

    check = _CSRFCheck(dummy_get_response)
    check.process_request(request)
    reason = check.process_view(request, None, (), {})
    if reason:
        raise exceptions.PermissionDenied(f'CSRF Failed: {reason}')
