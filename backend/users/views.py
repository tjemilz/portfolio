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
from rest_framework_simplejwt.views import TokenObtainPairView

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


def login_response(user, payload=None):
    """Issues a token pair for `user` and returns a response carrying the cookies."""
    refresh = RefreshToken.for_user(user)
    CustomTokenObtainPairSerializer.add_claims(refresh, user)
    response = Response(payload or {'user': UserSerializer(user).data}, status=status.HTTP_200_OK)
    set_jwt_cookies(response, refresh.access_token, refresh)
    return response


@method_decorator(ensure_csrf_cookie, name='get')
class CSRFTokenView(APIView):
    """Sets the csrftoken cookie that the frontend echoes in X-CSRFToken."""
    permission_classes = [AllowAny]
    authentication_classes = []

    def get(self, request):
        return Response({'detail': 'CSRF cookie set.'})


class CustomTokenObtainPairView(TokenObtainPairView):
    """Authenticates the user and sets HttpOnly JWT cookies (tokens are not returned in the body)."""
    serializer_class = CustomTokenObtainPairSerializer

    def post(self, request, *args, **kwargs):
        enforce_csrf(request)
        username = clean(request.data.get('username', 'unknown'))[:150]
        response = super().post(request, *args, **kwargs)
        if response.status_code == 200:
            set_jwt_cookies(response, response.data.pop('access'), response.data.pop('refresh'))
            logger.warning("AUTH_SUCCESS: User '%s' | IP: %s", username, client_ip(request))
        return response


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
        return login_response(user, {'message': 'Password updated successfully.'})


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
