"""
Disables two-factor authentication of a user (lost device). The next login
goes through enrolment again; existing sessions are revoked.
"""

from django.contrib.auth import get_user_model
from django.core.management.base import BaseCommand, CommandError

from users.mfa import reset_mfa
from users.tokens import blacklist_user_tokens


class Command(BaseCommand):
    help = 'Reset TOTP two-factor authentication for a user'

    def add_arguments(self, parser):
        parser.add_argument('username')

    def handle(self, *args, **options):
        user = get_user_model().objects.filter(username=options['username']).first()
        if user is None:
            raise CommandError('Utilisateur introuvable.')
        reset_mfa(user)
        blacklist_user_tokens(user)
        self.stdout.write(self.style.SUCCESS(f"Double authentification réinitialisée pour '{user.username}'."))
