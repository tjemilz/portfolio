"""
Mandatory TOTP for administrators.
"""

import time

import pyotp
from django.contrib.auth import get_user_model
from django.core.management import call_command
from django.test import TestCase
from rest_framework import status
from rest_framework.test import APIClient

from users import mfa

User = get_user_model()
PASSWORD = 'Sup3r-Secret-Passw0rd!'


def current_code(user, offset_steps=0):
    user.refresh_from_db()
    totp = pyotp.TOTP(mfa.decrypt_secret(user.totp_secret))
    return totp.at(int(time.time()) + offset_steps * totp.interval)


class MFATests(TestCase):
    def setUp(self):
        self.admin = User.objects.create_superuser(username='root', email='root@example.com',
                                                   password=PASSWORD, role=User.UserRole.ADMIN)
        self.user = User.objects.create_user(username='member', email='m@example.com',
                                             password=PASSWORD, role=User.UserRole.PRIVATE)

    def login(self, username='root'):
        return APIClient().post('/api/auth/login/', {'username': username, 'password': PASSWORD})

    def enrol(self):
        ticket = self.login().data['mfa_token']
        client = APIClient()
        setup = client.post('/api/auth/mfa/setup/', {'mfa_token': ticket})
        self.assertTrue(setup.data['qr_code'].startswith('data:image/svg+xml'))
        res = client.post('/api/auth/mfa/confirm/', {'mfa_token': ticket, 'code': current_code(self.admin)})
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        return res

    def test_admin_password_login_sets_no_cookie(self):
        res = self.login()
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res.data['mfa_setup_required'])
        self.assertNotIn('access_token', res.cookies)

    def test_regular_user_is_not_asked_for_mfa(self):
        res = self.login('member')
        self.assertIn('access_token', res.cookies)
        self.assertNotIn('mfa_token', res.data)

    def test_enrolment_then_login_with_code(self):
        res = self.enrol()
        self.assertEqual(len(res.data['recovery_codes']), 10)
        self.assertIn('access_token', res.cookies)

        login = self.login()
        self.assertTrue(login.data['mfa_required'])
        verify = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': login.data['mfa_token'],
                                                            'code': current_code(self.admin, 1)})
        self.assertEqual(verify.status_code, status.HTTP_200_OK)

        admin = APIClient()
        admin.cookies['access_token'] = verify.cookies['access_token'].value
        self.assertEqual(admin.get('/api/auth/users/').status_code, status.HTTP_200_OK)

    def test_totp_code_cannot_be_replayed(self):
        self.enrol()  # consumed the current step
        ticket = self.login().data['mfa_token']
        res = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': ticket, 'code': current_code(self.admin)})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_recovery_code_is_single_use(self):
        code = self.enrol().data['recovery_codes'][0]
        for expected in (status.HTTP_200_OK, status.HTTP_400_BAD_REQUEST):
            ticket = self.login().data['mfa_token']
            res = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': ticket, 'code': code})
            self.assertEqual(res.status_code, expected)

    def test_lockout_after_repeated_failures(self):
        self.enrol()
        ticket = self.login().data['mfa_token']
        for _ in range(mfa.MAX_FAILURES):
            APIClient().post('/api/auth/mfa/verify/', {'mfa_token': ticket, 'code': '000000'})
        good = current_code(self.admin, 1)
        res = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': ticket, 'code': good})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_ticket_cannot_be_forged_or_reused_for_another_step(self):
        res = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': 'forged', 'code': '123456'})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        setup_ticket = self.login().data['mfa_token']
        res = APIClient().post('/api/auth/mfa/verify/', {'mfa_token': setup_ticket, 'code': '123456'})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_enrolled_admin_cannot_restart_setup(self):
        self.enrol()
        setup_ticket = mfa.make_ticket(self.admin, 'setup')
        res = APIClient().post('/api/auth/mfa/setup/', {'mfa_token': setup_ticket})
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_admin_token_without_mfa_claim_is_refused(self):
        # e.g. a user promoted to admin while holding an old session
        self.user.role = User.UserRole.ADMIN
        self.user.save()
        from rest_framework_simplejwt.tokens import RefreshToken
        client = APIClient()
        client.cookies['access_token'] = str(RefreshToken.for_user(self.user).access_token)
        self.assertEqual(client.get('/api/auth/users/').status_code, status.HTTP_403_FORBIDDEN)

    def test_secret_is_encrypted_at_rest(self):
        self.enrol()
        self.admin.refresh_from_db()
        self.assertNotIn(mfa.decrypt_secret(self.admin.totp_secret), self.admin.totp_secret)

    def test_admin_invitation_requires_enrolment(self):
        client = APIClient()
        client.force_authenticate(user=self.admin)
        token = client.post('/api/auth/invite/', {'email': 'a2@example.com', 'role': 'ADMIN'}).data['invitation_token']
        res = APIClient().post('/api/auth/accept-invitation/', {
            'invitation_token': token, 'password': PASSWORD, 'password_confirm': PASSWORD})
        self.assertTrue(res.data['mfa_setup_required'])
        self.assertNotIn('access_token', res.cookies)

    def test_reset_mfa_command(self):
        self.enrol()
        call_command('reset_mfa', 'root', stdout=open('/dev/null', 'w'))
        self.assertTrue(self.login().data['mfa_setup_required'])

    def test_regenerate_recovery_codes_requires_code(self):
        verify = self.enrol()
        client = APIClient()
        client.cookies['access_token'] = verify.cookies['access_token'].value
        self.assertEqual(client.post('/api/auth/mfa/recovery-codes/', {'code': '000000'}).status_code,
                         status.HTTP_400_BAD_REQUEST)
        res = client.post('/api/auth/mfa/recovery-codes/', {'code': current_code(self.admin, 1)})
        self.assertEqual(len(res.data['recovery_codes']), 10)
