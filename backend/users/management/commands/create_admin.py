"""
Management command to create or update an administrator account.

The password is prompted (or read from DJANGO_ADMIN_PASSWORD for automation):
a --password argument would leak into shell history and the process list.
"""

import getpass
import os

from django.contrib.auth import get_user_model
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from users.tokens import blacklist_user_tokens

User = get_user_model()


class Command(BaseCommand):
    help = 'Create or update an administrator account (password prompted)'

    def add_arguments(self, parser):
        parser.add_argument('--username', required=True, help='Admin username')
        parser.add_argument('--email', required=True, help='Admin email')

    def handle(self, *args, **options):
        username = options['username']
        email = options['email']

        password = os.environ.get('DJANGO_ADMIN_PASSWORD')
        if not password:
            password = getpass.getpass('Mot de passe : ')
            if password != getpass.getpass('Confirmation : '):
                raise CommandError('Les mots de passe ne correspondent pas.')

        user = User.objects.filter(username=username).first()
        created = user is None
        if created:
            user = User(username=username)
        user.email = email
        user.role = User.UserRole.ADMIN
        user.is_staff = True
        user.is_superuser = True
        user.is_active = True
        try:
            validate_password(password, user=user)
        except ValidationError as e:
            raise CommandError(' '.join(e.messages))
        user.set_password(password)
        user.save()
        if not created:
            blacklist_user_tokens(user)

        action = "créé" if created else "mis à jour"
        self.stdout.write(self.style.SUCCESS(f"Administrateur '{username}' {action}."))
