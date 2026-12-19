"""
TOTP two-factor authentication for administrators.

Flow: password login -> short-lived signed "MFA ticket" (no cookies yet) ->
code verification (or first-time enrolment) -> JWT cookies with an `mfa` claim.
"""

import base64
import hashlib
import secrets
import time
from datetime import timedelta

import pyotp
import segno
from cryptography.fernet import Fernet, InvalidToken as FernetInvalidToken
from django.conf import settings
from django.core import signing
from django.utils import timezone

from .models import CustomUser, RecoveryCode

TICKET_MAX_AGE = 300  # seconds
TICKET_SALT = 'users.mfa.ticket'
MAX_FAILURES = 5
LOCK_DURATION = timedelta(minutes=15)
RECOVERY_CODE_COUNT = 10


class MFAError(Exception):
    pass


def _fernet():
    key = settings.TOTP_ENCRYPTION_KEY
    if not key:
        # DEBUG only (settings refuse an empty key in production)
        key = base64.urlsafe_b64encode(hashlib.sha256(settings.SECRET_KEY.encode()).digest())
    return Fernet(key)


def encrypt_secret(secret):
    return _fernet().encrypt(secret.encode()).decode()


def decrypt_secret(token):
    try:
        return _fernet().decrypt(token.encode()).decode()
    except FernetInvalidToken as exc:
        raise MFAError('TOTP secret cannot be decrypted (wrong TOTP_ENCRYPTION_KEY?).') from exc


# --- Tickets -------------------------------------------------------------------

def _password_marker(user):
    # Ticket dies if the password changes between the two steps
    return hashlib.sha256(user.password.encode()).hexdigest()[:16]


def make_ticket(user, purpose):
    return signing.dumps({'uid': str(user.id), 'p': purpose, 'pw': _password_marker(user)}, salt=TICKET_SALT)


def read_ticket(ticket, purpose):
    """Returns the user of a valid, unexpired ticket for `purpose`."""
    try:
        data = signing.loads(ticket or '', salt=TICKET_SALT, max_age=TICKET_MAX_AGE)
    except signing.BadSignature as exc:
        raise MFAError('Session de vérification expirée, reconnectez-vous.') from exc
    if data.get('p') != purpose:
        raise MFAError('Session de vérification invalide.')
    user = CustomUser.objects.filter(id=data.get('uid'), is_active=True).first()
    if user is None or data.get('pw') != _password_marker(user):
        raise MFAError('Session de vérification invalide.')
    return user


# --- Lockout -------------------------------------------------------------------

def check_not_locked(user):
    if user.mfa_locked_until and user.mfa_locked_until > timezone.now():
        raise MFAError('Trop de codes invalides. Réessayez plus tard.')


def register_failure(user):
    user.mfa_failures += 1
    if user.mfa_failures >= MAX_FAILURES:
        user.mfa_locked_until = timezone.now() + LOCK_DURATION
        user.mfa_failures = 0
    user.save(update_fields=['mfa_failures', 'mfa_locked_until'])


def register_success(user):
    if user.mfa_failures or user.mfa_locked_until:
        user.mfa_failures = 0
        user.mfa_locked_until = None
        user.save(update_fields=['mfa_failures', 'mfa_locked_until'])


# --- TOTP ----------------------------------------------------------------------

def start_enrolment(user):
    """Creates a new pending secret and returns (otpauth_uri, qr_data_uri)."""
    secret = pyotp.random_base32()
    user.totp_secret = encrypt_secret(secret)
    user.totp_enabled = False
    user.totp_last_step = None
    user.save(update_fields=['totp_secret', 'totp_enabled', 'totp_last_step'])
    uri = pyotp.TOTP(secret).provisioning_uri(name=user.email or user.username, issuer_name=settings.MFA_ISSUER)
    return uri, segno.make(uri, error='m').svg_data_uri(scale=6, border=2)


def verify_totp(user, code):
    """
    Accepts the current code (±1 step for clock drift) only once: the matched time
    step must be newer than the last accepted one, so an intercepted code cannot be replayed.
    """
    code = (code or '').strip().replace(' ', '')
    if not (code.isdigit() and len(code) == 6) or not user.totp_secret:
        return False
    totp = pyotp.TOTP(decrypt_secret(user.totp_secret))
    now_step = int(time.time()) // totp.interval
    for step in (now_step - 1, now_step, now_step + 1):
        if secrets.compare_digest(totp.at(step * totp.interval), code):
            # Conditional update = atomic check-and-set against concurrent replays
            updated = CustomUser.objects.filter(pk=user.pk).exclude(totp_last_step__gte=step) \
                .update(totp_last_step=step)
            if updated:
                user.totp_last_step = step
                return True
            return False
    return False


# --- Recovery codes ------------------------------------------------------------

def _hash_code(code):
    return hashlib.sha256(code.replace('-', '').upper().encode()).hexdigest()


def generate_recovery_codes(user):
    """Replaces all recovery codes; the plain codes are only returned here."""
    alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
    codes = []
    for _ in range(RECOVERY_CODE_COUNT):
        raw = ''.join(secrets.choice(alphabet) for _ in range(16))  # 80 bits
        codes.append('-'.join(raw[i:i + 4] for i in range(0, 16, 4)))
    RecoveryCode.objects.filter(user=user).delete()
    RecoveryCode.objects.bulk_create(RecoveryCode(user=user, code_hash=_hash_code(c)) for c in codes)
    return codes


def use_recovery_code(user, code):
    code = (code or '').strip()
    if len(code.replace('-', '')) != 16:
        return False
    updated = RecoveryCode.objects.filter(user=user, code_hash=_hash_code(code), used_at__isnull=True) \
        .update(used_at=timezone.now())
    return updated == 1


def remaining_recovery_codes(user):
    return RecoveryCode.objects.filter(user=user, used_at__isnull=True).count()


def verify_second_factor(user, code):
    """TOTP code or recovery code, with lockout. Raises MFAError on failure."""
    check_not_locked(user)
    if verify_totp(user, code) or use_recovery_code(user, code):
        register_success(user)
        return True
    register_failure(user)
    raise MFAError('Code invalide.')


def reset_mfa(user):
    user.totp_secret = ''
    user.totp_enabled = False
    user.totp_last_step = None
    user.mfa_failures = 0
    user.mfa_locked_until = None
    user.save(update_fields=['totp_secret', 'totp_enabled', 'totp_last_step', 'mfa_failures', 'mfa_locked_until'])
    RecoveryCode.objects.filter(user=user).delete()
