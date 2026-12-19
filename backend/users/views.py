"""
API endpoints for authentication, session management and user provisioning.
"""

import hashlib
import logging
import secrets
from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.utils import timezone
from django.utils.decorators import method_decorator
from django.views.decorators.csrf import ensure_csrf_cookie
from rest_framework import generics, status
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError
from rest_framework_simplejwt.serializers import TokenRefreshSerializer
from rest_framework_simplejwt.tokens import RefreshToken
from django.contrib.auth.models import update_last_login
from rest_framework_simplejwt.serializers import TokenObtainSerializer

from core.audit import audit, clean, client_ip
from .authentication import enforce_csrf
from .permissions import IsAdminUser
from .serializers import (
    AcceptInvitationSerializer,
    AdminUserCreateSerializer,
    AdminUserUpdateSerializer,
    ChangePasswordSerializer,
    CustomTokenObtainPairSerializer,
    InviteUserSerializer,
    ProfileSerializer,
    UserSerializer,
)
from .tokens import blacklist_user_tokens
from . import mfa
from .notifications import ntfy_service

User = get_user_model()
logger = logging.getLogger(__name__)

INVITATION_TTL = timedelta(days=7)
# Non-sensitive cookie readable on every path: lets the Next proxy know a session may
# exist even after the short-lived access cookie expired (refresh cookie is path-scoped)
SESSION_HINT_COOKIE = 'session_hint'


def hash_token(token):
    return hashlib.sha256(token.encode()).hexdigest()


def set_jwt_cookies(response, access_token, refresh_token=None):
    """
    HttpOnly cookies; access on '/', refresh limited to '/api/auth/'.
    SameSite=Strict: the API is same-origin behind Nginx, cross-site requests never need them.
    """
    secure = settings.JWT_COOKIE_SECURE
    samesite = settings.JWT_AUTH_SAMESITE
    access_age = int(settings.SIMPLE_JWT['ACCESS_TOKEN_LIFETIME'].total_seconds())
    response.set_cookie(settings.JWT_AUTH_COOKIE, str(access_token), max_age=access_age,
                        httponly=True, secure=secure, samesite=samesite, path='/')
    if refresh_token:
        refresh_age = int(settings.SIMPLE_JWT['REFRESH_TOKEN_LIFETIME'].total_seconds())
        response.set_cookie(settings.JWT_AUTH_REFRESH_COOKIE, str(refresh_token), max_age=refresh_age,
                            httponly=True, secure=secure, samesite=samesite, path='/api/auth/')
        response.set_cookie(SESSION_HINT_COOKIE, '1', max_age=refresh_age,
                            httponly=True, secure=secure, samesite=samesite, path='/')


def clear_jwt_cookies(response):
    response.delete_cookie(settings.JWT_AUTH_COOKIE, path='/')
    response.delete_cookie(settings.JWT_AUTH_REFRESH_COOKIE, path='/api/auth/')
    response.delete_cookie(SESSION_HINT_COOKIE, path='/')


def login_response(user, payload=None, mfa_verified=False):
    """
    Issues a token pair for `user` and returns a response carrying the cookies.
    The `mfa` claim lives in the refresh token, so refreshed access tokens inherit it.
    """
    refresh = RefreshToken.for_user(user)
    CustomTokenObtainPairSerializer.add_claims(refresh, user)
    refresh['mfa'] = bool(mfa_verified)
    update_last_login(None, user)
    response = Response(payload or {'user': UserSerializer(user).data}, status=status.HTTP_200_OK)
    set_jwt_cookies(response, refresh.access_token, refresh)
    return response


def mfa_challenge(user):
    """Admins never get cookies from a password alone: they must pass the second factor."""
    if user.totp_enabled:
        return Response({'mfa_required': True, 'mfa_token': mfa.make_ticket(user, 'verify')})
    return Response({'mfa_setup_required': True, 'mfa_token': mfa.make_ticket(user, 'setup')})


def mfa_error(exc):
    return Response({'detail': str(exc), 'error': str(exc)}, status=status.HTTP_400_BAD_REQUEST)


@method_decorator(ensure_csrf_cookie, name='get')
class CSRFTokenView(APIView):
    """Sets the csrftoken cookie that the frontend echoes in X-CSRFToken."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({'detail': 'CSRF cookie set.'})


class CustomTokenObtainPairView(APIView):
    """
    Password login. Regular users get HttpOnly JWT cookies; admins get an MFA ticket
    to exchange at /mfa/verify/ (or /mfa/setup/ + /mfa/confirm/ the first time).
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def get_authenticate_header(self, request):
        # Bad credentials answer 401 (DRF falls back to 403 without this header)
        return 'Bearer realm="api"'

    def post(self, request):
        enforce_csrf(request)
        username = clean(request.data.get('username', 'unknown'))[:150]
        # Base serializer: authenticates (through django-axes) without minting tokens
        serializer = TokenObtainSerializer(data=request.data, context={'request': request})
        serializer.is_valid(raise_exception=True)
        user = serializer.user
        logger.warning("AUTH_PASSWORD_OK: User '%s' | IP: %s", username, client_ip(request))

        if user.is_admin_user:
            return mfa_challenge(user)

        ntfy_service.notify_login_success(user, request)
        return login_response(user, {'user': UserSerializer(user).data})


class MFAVerifyView(APIView):
    """Second step of an admin login: TOTP or recovery code."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        enforce_csrf(request)
        try:
            user = mfa.read_ticket(request.data.get('mfa_token'), 'verify')
            mfa.verify_second_factor(user, request.data.get('code'))
        except mfa.MFAError as exc:
            logger.warning("AUTH_MFA_FAILED: %s | IP: %s", clean(exc), client_ip(request))
            return mfa_error(exc)
        logger.warning("AUTH_SUCCESS: Admin '%s' (MFA) | IP: %s", clean(user.username), client_ip(request))
        ntfy_service.notify_login_success(user, request)
        return login_response(user, {'user': UserSerializer(user).data,
                                     'recovery_codes_remaining': mfa.remaining_recovery_codes(user)},
                              mfa_verified=True)


class MFASetupView(APIView):
    """First admin login: returns a new TOTP secret as a QR code (secret is shown once)."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        enforce_csrf(request)
        try:
            user = mfa.read_ticket(request.data.get('mfa_token'), 'setup')
        except mfa.MFAError as exc:
            return mfa_error(exc)
        if user.totp_enabled:
            return mfa_error(mfa.MFAError('La double authentification est déjà active.'))
        uri, qr = mfa.start_enrolment(user)
        return Response({'otpauth_uri': uri, 'qr_code': qr})


class MFAConfirmView(APIView):
    """Validates the first code, activates TOTP, returns recovery codes and logs in."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        enforce_csrf(request)
        try:
            user = mfa.read_ticket(request.data.get('mfa_token'), 'setup')
            if user.totp_enabled:
                raise mfa.MFAError('La double authentification est déjà active.')
            mfa.check_not_locked(user)
            if not mfa.verify_totp(user, request.data.get('code')):
                mfa.register_failure(user)
                raise mfa.MFAError('Code invalide.')
        except mfa.MFAError as exc:
            return mfa_error(exc)
        mfa.register_success(user)
        user.totp_enabled = True
        user.save(update_fields=['totp_enabled'])
        codes = mfa.generate_recovery_codes(user)
        audit(request, 'auth.mfa_enabled', user.username)
        return login_response(user, {'user': UserSerializer(user).data, 'recovery_codes': codes},
                              mfa_verified=True)


class MFARecoveryCodesView(APIView):
    """Regenerates recovery codes; requires a fresh TOTP code."""
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get(self, request):
        return Response({'remaining': mfa.remaining_recovery_codes(request.user)})

    def post(self, request):
        user = request.user
        try:
            mfa.check_not_locked(user)
            if not mfa.verify_totp(user, request.data.get('code')):
                mfa.register_failure(user)
                raise mfa.MFAError('Code invalide.')
        except mfa.MFAError as exc:
            return mfa_error(exc)
        mfa.register_success(user)
        audit(request, 'auth.recovery_codes_regenerated', user.username)
        return Response({'recovery_codes': mfa.generate_recovery_codes(user)})


class CookieTokenRefreshView(APIView):
    """
    Rotates the refresh token from the HttpOnly cookie. simplejwt's serializer
    blacklists the previous token, so a stolen refresh token cannot be replayed.
    """
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        enforce_csrf(request)
        refresh_token = request.COOKIES.get(settings.JWT_AUTH_REFRESH_COOKIE)
        if not refresh_token:
            return Response({'detail': 'Refresh token not found.'}, status=status.HTTP_401_UNAUTHORIZED)

        serializer = TokenRefreshSerializer(data={'refresh': refresh_token})
        try:
            serializer.is_valid(raise_exception=True)
        except (InvalidToken, TokenError, AuthenticationFailed) as exc:
            logger.info("AUTH_REFRESH_REJECTED: %s | IP: %s", clean(exc), client_ip(request))
            response = Response({'detail': 'Session expirée.'}, status=status.HTTP_401_UNAUTHORIZED)
            clear_jwt_cookies(response)
            return response

        data = serializer.validated_data
        response = Response({'detail': 'Token successfully refreshed.'}, status=status.HTTP_200_OK)
        set_jwt_cookies(response, data['access'], data.get('refresh'))
        return response


class LogoutView(APIView):
    """Blacklists the refresh token and clears the cookies."""
    permission_classes = [AllowAny]

    def post(self, request):
        enforce_csrf(request)
        refresh_token = request.COOKIES.get(settings.JWT_AUTH_REFRESH_COOKIE)
        if refresh_token:
            try:
                RefreshToken(refresh_token).blacklist()
            except TokenError:
                pass

        user_name = request.user.username if request.user.is_authenticated else 'Anonymous'
        logger.warning("AUTH_LOGOUT: User '%s' | IP: %s", clean(user_name), client_ip(request))
        response = Response({'message': 'Logged out successfully.'}, status=status.HTTP_200_OK)
        clear_jwt_cookies(response)
        return response


class LogoutAllView(APIView):
    """Revokes every refresh token of the current user (all devices)."""
    permission_classes = [IsAuthenticated]

    def post(self, request):
        count = blacklist_user_tokens(request.user)
        audit(request, 'auth.logout_all', request.user.username, revoked=count)
        response = Response({'message': 'Toutes les sessions ont été fermées.', 'revoked': count})
        clear_jwt_cookies(response)
        return response


class MeView(generics.RetrieveUpdateAPIView):
    """Profile of the current user; privileges are read-only here."""
    serializer_class = ProfileSerializer
    permission_classes = [IsAuthenticated]

    def get_object(self):
        return self.request.user


class InviteUserView(APIView):
    """Creates an inactive account and returns a one-time invitation token (admin only)."""
    permission_classes = [IsAuthenticated, IsAdminUser]

    def post(self, request):
        serializer = InviteUserSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        email = serializer.validated_data['email']
        role = serializer.validated_data['role']

        if role == User.UserRole.ADMIN and not request.user.is_superuser:
            return Response({'error': 'Only superusers can invite administrator accounts.'},
                            status=status.HTTP_403_FORBIDDEN)

        username = base_username = email.split('@')[0][:140]
        counter = 1
        while User.objects.filter(username=username).exists():
            username = f"{base_username}_{counter}"
            counter += 1

        # Only the hash is stored: a database leak does not expose usable invitation links
        invitation_token = secrets.token_urlsafe(32)
        user = User(
            email=email,
            username=username,
            role=role,
            invitation_token=hash_token(invitation_token),
            invitation_sent_at=timezone.now(),
            invited_by=request.user,
            is_active=False,
        )
        user.set_unusable_password()
        user.save()
        audit(request, 'user.invite', username, role=role)

        return Response({
            'message': f'Invitation staged for {email}',
            'invitation_token': invitation_token,
            'expires_in_days': INVITATION_TTL.days,
            'email': email,
            'role': role
        }, status=status.HTTP_201_CREATED)


class AcceptInvitationView(APIView):
    """Activates an invited account and logs the user in."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def post(self, request):
        enforce_csrf(request)
        serializer = AcceptInvitationSerializer(data=request.data)
        if not serializer.is_valid():
            first_err = next(iter(serializer.errors.values()))
            err_msg = first_err[0] if isinstance(first_err, list) and first_err else str(first_err)
            return Response({'error': err_msg, 'detail': err_msg, 'errors': serializer.errors},
                            status=status.HTTP_400_BAD_REQUEST)

        invalid = Response({'error': 'Lien d\'invitation invalide, expiré ou déjà utilisé.',
                            'detail': 'Lien d\'invitation invalide, expiré ou déjà utilisé.'},
                           status=status.HTTP_400_BAD_REQUEST)
        token = serializer.validated_data['invitation_token']
        user = User.objects.filter(invitation_token=hash_token(token), is_active=False).first()
        if user is None:
            logger.warning("ACCEPT_INVITATION_FAILED: unknown token | IP: %s", client_ip(request))
            return invalid
        if not user.invitation_sent_at or timezone.now() - user.invitation_sent_at > INVITATION_TTL:
            logger.warning("ACCEPT_INVITATION_FAILED: expired token for '%s'", clean(user.username))
            return invalid

        user.set_password(serializer.validated_data['password'])
        user.is_active = True
        user.invitation_token = None
        for field in ('first_name', 'last_name'):
            if serializer.validated_data.get(field):
                setattr(user, field, serializer.validated_data[field])
        user.save()
        logger.warning("ACCEPT_INVITATION_SUCCESS: '%s' | IP: %s", clean(user.username), client_ip(request))

        if user.is_admin_user:
            return mfa_challenge(user)
        return login_response(user, {'message': 'Account successfully activated.',
                                     'user': UserSerializer(user).data})


class ChangePasswordView(APIView):
    permission_classes = [IsAuthenticated]

    def post(self, request):
        serializer = ChangePasswordSerializer(data=request.data, context={'user': request.user})
        serializer.is_valid(raise_exception=True)
        user = request.user
        if not user.check_password(serializer.validated_data['old_password']):
            return Response({'old_password': 'Mot de passe actuel incorrect.'},
                            status=status.HTTP_400_BAD_REQUEST)
        user.set_password(serializer.validated_data['new_password'])
        user.save()
        # Other devices keep no valid session after a password change
        blacklist_user_tokens(user)
        audit(request, 'auth.change_password', user.username)
        mfa_verified = bool(request.auth and request.auth.get('mfa'))
        return login_response(user, {'message': 'Password updated successfully.'}, mfa_verified=mfa_verified)


class UserListView(generics.ListAPIView):
    queryset = User.objects.prefetch_related('access_groups').order_by('-date_joined')
    serializer_class = UserSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]


class UserDetailView(generics.RetrieveUpdateDestroyAPIView):
    """Admin management of other accounts, with privilege boundaries."""
    queryset = User.objects.prefetch_related('access_groups')
    permission_classes = [IsAuthenticated, IsAdminUser]

    def get_serializer_class(self):
        if self.request.method in ('PUT', 'PATCH'):
            return AdminUserUpdateSerializer
        return UserSerializer

    def check_target(self, target):
        actor = self.request.user
        if target == actor:
            raise PermissionDenied('Modifiez votre propre compte depuis votre profil.')
        if target.is_superuser and not actor.is_superuser:
            raise PermissionDenied('Seul un superutilisateur peut gérer ce compte.')
        if target.is_admin_user and not actor.is_superuser:
            raise PermissionDenied('Seul un superutilisateur peut gérer un administrateur.')

    def perform_update(self, serializer):
        target = serializer.instance
        self.check_target(target)
        old_role, old_active = target.role, target.is_active
        user = serializer.save()
        if user.role != old_role or (old_active and not user.is_active):
            # Privilege change or deactivation: existing sessions must not keep old rights
            blacklist_user_tokens(user)
        audit(self.request, 'user.update', user.username, role=user.role, is_active=user.is_active,
              previous_role=old_role)

    def update(self, request, *args, **kwargs):
        response = super().update(request, *args, **kwargs)
        response.data = UserSerializer(self.get_object()).data
        return response

    def perform_destroy(self, instance):
        self.check_target(instance)
        audit(self.request, 'user.delete', instance.username)
        instance.delete()


class CreateUserView(generics.CreateAPIView):
    queryset = User.objects.all()
    serializer_class = AdminUserCreateSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]

    def perform_create(self, serializer):
        user = serializer.save()
        audit(self.request, 'user.create', user.username, role=user.role)
