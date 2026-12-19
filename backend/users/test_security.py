"""
Regression tests for the v3 security fixes on accounts and sessions.
"""

from datetime import timedelta

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

User = get_user_model()
PASSWORD = 'Sup3r-Secret-Passw0rd!'


class AccountSecurityTests(TestCase):
    def setUp(self):
        self.superuser = User.objects.create_superuser(
            username='root', email='root@example.com', password=PASSWORD, role=User.UserRole.ADMIN)
        self.admin = User.objects.create_user(
            username='admin', email='admin@example.com', password=PASSWORD, role=User.UserRole.ADMIN)
        self.user = User.objects.create_user(
            username='member', email='member@example.com', password=PASSWORD, role=User.UserRole.PRIVATE)

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    # B1
    def test_user_cannot_promote_self_via_profile(self):
        res = self.client_for(self.user).patch('/api/auth/me/', {'role': 'ADMIN', 'is_superuser': True,
                                                                  'first_name': 'Jo'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, User.UserRole.PRIVATE)
        self.assertFalse(self.user.is_superuser)
        self.assertEqual(self.user.first_name, 'Jo')

    # B2
    def test_non_superuser_admin_cannot_create_admin(self):
        res = self.client_for(self.admin).post('/api/auth/users/create/', {
            'username': 'evil', 'email': 'evil@example.com', 'password': PASSWORD, 'role': 'ADMIN'})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(User.objects.filter(username='evil').exists())

    # B3
    def test_non_superuser_admin_cannot_manage_superuser_or_admins(self):
        client = self.client_for(self.admin)
        self.assertEqual(client.patch(f'/api/auth/users/{self.superuser.id}/', {'email': 'x@example.com'},
                                      format='json').status_code, status.HTTP_403_FORBIDDEN)
        self.assertEqual(client.delete(f'/api/auth/users/{self.superuser.id}/').status_code,
                         status.HTTP_403_FORBIDDEN)
        self.assertEqual(client.patch(f'/api/auth/users/{self.user.id}/', {'role': 'ADMIN'},
                                      format='json').status_code, status.HTTP_400_BAD_REQUEST)
        self.user.refresh_from_db()
        self.assertEqual(self.user.role, User.UserRole.PRIVATE)

    def test_admin_cannot_edit_self_through_admin_endpoint(self):
        res = self.client_for(self.superuser).patch(f'/api/auth/users/{self.superuser.id}/',
                                                    {'is_active': False}, format='json')
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_superuser_can_update_user(self):
        res = self.client_for(self.superuser).patch(f'/api/auth/users/{self.user.id}/',
                                                    {'first_name': 'Ana'}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertEqual(res.data['first_name'], 'Ana')

    # B4
    def test_rotated_refresh_token_cannot_be_reused(self):
        login = APIClient().post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
        old_refresh = login.cookies['refresh_token'].value
        self.assertNotIn('refresh', login.data)  # tokens only travel in HttpOnly cookies

        client = APIClient()
        client.cookies['refresh_token'] = old_refresh
        first = client.post('/api/auth/refresh/')
        self.assertEqual(first.status_code, status.HTTP_200_OK)
        self.assertNotEqual(first.cookies['refresh_token'].value, old_refresh)

        replay = APIClient()
        replay.cookies['refresh_token'] = old_refresh
        self.assertEqual(replay.post('/api/auth/refresh/').status_code, status.HTTP_401_UNAUTHORIZED)

    def test_refresh_rejected_for_deactivated_user(self):
        login = APIClient().post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
        self.user.is_active = False
        self.user.save()
        client = APIClient()
        client.cookies['refresh_token'] = login.cookies['refresh_token'].value
        self.assertEqual(client.post('/api/auth/refresh/').status_code, status.HTTP_401_UNAUTHORIZED)

    def test_role_change_revokes_sessions(self):
        login = APIClient().post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
        self.client_for(self.superuser).patch(f'/api/auth/users/{self.user.id}/', {'role': 'PUBLIC'},
                                              format='json')
        client = APIClient()
        client.cookies['refresh_token'] = login.cookies['refresh_token'].value
        self.assertEqual(client.post('/api/auth/refresh/').status_code, status.HTTP_401_UNAUTHORIZED)

    # B11
    def test_cookie_auth_requires_csrf_on_unsafe_methods(self):
        login = APIClient().post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
        client = APIClient(enforce_csrf_checks=True)
        client.cookies['access_token'] = login.cookies['access_token'].value
        self.assertEqual(client.get('/api/auth/me/').status_code, status.HTTP_200_OK)
        self.assertEqual(client.patch('/api/auth/me/', {'bio': 'x'}, format='json').status_code,
                         status.HTTP_403_FORBIDDEN)

        csrf = client.get('/api/auth/csrf/').cookies['csrftoken'].value
        res = client.patch('/api/auth/me/', {'bio': 'x'}, format='json', HTTP_X_CSRFTOKEN=csrf)
        self.assertEqual(res.status_code, status.HTTP_200_OK)

    def test_login_requires_csrf(self):
        client = APIClient(enforce_csrf_checks=True)
        res = client.post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
        self.assertEqual(res.status_code, status.HTTP_403_FORBIDDEN)

    def test_stale_access_cookie_does_not_break_public_endpoints(self):
        client = APIClient()
        client.cookies['access_token'] = 'not-a-jwt'
        self.assertEqual(client.get('/api/galleries/').status_code, status.HTTP_200_OK)
        self.assertEqual(client.get('/api/auth/me/').status_code, status.HTTP_401_UNAUTHORIZED)

    # B12
    def test_invitation_token_is_hashed_and_expires(self):
        res = self.client_for(self.superuser).post('/api/auth/invite/', {'email': 'new@example.com',
                                                                         'role': 'PRIVATE'})
        token = res.data['invitation_token']
        invited = User.objects.get(email='new@example.com')
        self.assertNotEqual(invited.invitation_token, token)

        invited.invitation_sent_at = timezone.now() - timedelta(days=8)
        invited.save()
        accept = APIClient().post('/api/auth/accept-invitation/', {
            'invitation_token': token, 'password': PASSWORD, 'password_confirm': PASSWORD})
        self.assertEqual(accept.status_code, status.HTTP_400_BAD_REQUEST)

    def test_logout_all_revokes_every_session(self):
        logins = [APIClient().post('/api/auth/login/', {'username': 'member', 'password': PASSWORD})
                  for _ in range(2)]
        self.client_for(self.user).post('/api/auth/logout-all/')
        for login in logins:
            client = APIClient()
            client.cookies['refresh_token'] = login.cookies['refresh_token'].value
            self.assertEqual(client.post('/api/auth/refresh/').status_code, status.HTTP_401_UNAUTHORIZED)
