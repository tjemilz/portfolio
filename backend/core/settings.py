"""
Django settings for core project.
"""

import os
import platform
from pathlib import Path
from datetime import timedelta

# OS Detection
IS_WINDOWS = platform.system() == 'Windows'
IS_LINUX = platform.system() == 'Linux'
IS_MAC = platform.system() == 'Darwin'

# Decouple fallback
try:
    from decouple import config, Csv
except ImportError:
    def config(key, default=None, cast=None):
        value = os.environ.get(key, default)
        if cast and value is not None:
            if cast == bool:
                return value.lower() in ('true', '1', 'yes')
            return cast(value)
        return value
    
    class Csv:
        def __call__(self, value):
            return [x.strip() for x in value.split(',')]

BASE_DIR = Path(__file__).resolve().parent.parent

from django.core.exceptions import ImproperlyConfigured

DEBUG = config('DEBUG', default=False, cast=bool)
SECRET_KEY = config('SECRET_KEY', default='')
if not SECRET_KEY:
    if not DEBUG:
        raise ImproperlyConfigured('SECRET_KEY must be set when DEBUG is False.')
    SECRET_KEY = 'django-insecure-local-development-only'
elif not DEBUG and (SECRET_KEY.startswith('django-insecure') or len(SECRET_KEY) < 50):
    raise ImproperlyConfigured('SECRET_KEY is a placeholder or too short (50+ random characters required).')

# Fernet key encrypting admin TOTP secrets at rest
TOTP_ENCRYPTION_KEY = config('TOTP_ENCRYPTION_KEY', default='')
if not TOTP_ENCRYPTION_KEY and not DEBUG:
    raise ImproperlyConfigured('TOTP_ENCRYPTION_KEY must be set when DEBUG is False.')
MFA_ISSUER = config('MFA_ISSUER', default='Still24')

# Separate key so that rotating one does not silently reuse the other
JWT_SIGNING_KEY = config('JWT_SIGNING_KEY', default='') or SECRET_KEY

ALLOWED_HOSTS = config('ALLOWED_HOSTS', default='localhost,127.0.0.1', cast=Csv())
CSRF_TRUSTED_ORIGINS = config('CSRF_TRUSTED_ORIGINS', default='http://localhost,http://localhost:3000', cast=Csv())
DJANGO_ADMIN_ENABLED = config('DJANGO_ADMIN_ENABLED', default=False, cast=bool)

# Application definition
INSTALLED_APPS = [
    'django.contrib.admin',
    'django.contrib.auth',
    'django.contrib.contenttypes',
    'django.contrib.sessions',
    'django.contrib.messages',
    'django.contrib.staticfiles',
    
    # Third-party apps
    'rest_framework',
    'rest_framework_simplejwt',
    'rest_framework_simplejwt.token_blacklist',
    'corsheaders',
    'axes',
    
    # Local apps
    'users',
    'galleries',
]

MIDDLEWARE = [
    'corsheaders.middleware.CorsMiddleware',
    'django.middleware.security.SecurityMiddleware',
    'django.middleware.gzip.GZipMiddleware',
    'django.contrib.sessions.middleware.SessionMiddleware',
    'django.middleware.common.CommonMiddleware',
    'django.middleware.csrf.CsrfViewMiddleware',
    'django.contrib.auth.middleware.AuthenticationMiddleware',
    'django.contrib.messages.middleware.MessageMiddleware',
    'django.middleware.clickjacking.XFrameOptionsMiddleware',
    'axes.middleware.AxesMiddleware',
]

AUTHENTICATION_BACKENDS = [
    'axes.backends.AxesStandaloneBackend',
    'django.contrib.auth.backends.ModelBackend',
]

ROOT_URLCONF = 'core.urls'

TEMPLATES = [
    {
        'BACKEND': 'django.template.backends.django.DjangoTemplates',
        'DIRS': [],
        'APP_DIRS': True,
        'OPTIONS': {
            'context_processors': [
                'django.template.context_processors.debug',
                'django.template.context_processors.request',
                'django.contrib.auth.context_processors.auth',
                'django.contrib.messages.context_processors.messages',
            ],
        },
    },
]

WSGI_APPLICATION = 'core.wsgi.application'

DATABASES = {
    'default': {
        'ENGINE': 'django.db.backends.sqlite3',
        'NAME': config('SQLITE_PATH', default=str(BASE_DIR / 'db.sqlite3')),
        'OPTIONS': {
            # WAL lets readers proceed during writes; busy timeout avoids "database is locked"
            'init_command': 'PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;',
            'timeout': 20,
            'transaction_mode': 'IMMEDIATE',
        },
    }
}

AUTH_PASSWORD_VALIDATORS = [
    {
        'NAME': 'django.contrib.auth.password_validation.UserAttributeSimilarityValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.MinimumLengthValidator',
        'OPTIONS': {
            'min_length': 8,
        }
    },
    {
        'NAME': 'django.contrib.auth.password_validation.CommonPasswordValidator',
    },
    {
        'NAME': 'django.contrib.auth.password_validation.NumericPasswordValidator',
    },
]

LANGUAGE_CODE = 'fr-fr'
TIME_ZONE = 'Europe/Paris'
USE_I18N = True
USE_TZ = True

STATIC_URL = 'static/'
STATIC_ROOT = BASE_DIR / 'staticfiles'

MEDIA_URL = config('MEDIA_URL', default='/media/')
MEDIA_ROOT = BASE_DIR / config('MEDIA_ROOT', default='media')

DEFAULT_AUTO_FIELD = 'django.db.models.BigAutoField'

AUTH_USER_MODEL = 'users.CustomUser'

# REST Framework Configuration
REST_FRAMEWORK = {
    'DEFAULT_AUTHENTICATION_CLASSES': [
        'users.authentication.JWTCookieAuthentication',
    ],
    'DEFAULT_PERMISSION_CLASSES': [
        'rest_framework.permissions.IsAuthenticatedOrReadOnly',
    ],
    'DEFAULT_PAGINATION_CLASS': 'core.pagination.StandardPagination',
    'PAGE_SIZE': 20,
    'DEFAULT_RENDERER_CLASSES': ['rest_framework.renderers.JSONRenderer']
    + (['rest_framework.renderers.BrowsableAPIRenderer'] if DEBUG else []),
}

# JWT Configuration
SIMPLE_JWT = {
    'ACCESS_TOKEN_LIFETIME': timedelta(minutes=config('JWT_ACCESS_TOKEN_LIFETIME', default=15, cast=int)),
    'REFRESH_TOKEN_LIFETIME': timedelta(minutes=config('JWT_REFRESH_TOKEN_LIFETIME', default=1440, cast=int)),
    'ROTATE_REFRESH_TOKENS': True,
    'BLACKLIST_AFTER_ROTATION': True,
    'UPDATE_LAST_LOGIN': True,
    
    'ALGORITHM': 'HS256',
    'SIGNING_KEY': JWT_SIGNING_KEY,
    
    'AUTH_HEADER_TYPES': ('Bearer',),
    'AUTH_HEADER_NAME': 'HTTP_AUTHORIZATION',
    'USER_ID_FIELD': 'id',
    'USER_ID_CLAIM': 'user_id',
}

# JWT Cookie Configuration
JWT_AUTH_COOKIE = 'access_token'
JWT_AUTH_REFRESH_COOKIE = 'refresh_token'
JWT_AUTH_SAMESITE = 'Strict'
JWT_COOKIE_SECURE = config('JWT_COOKIE_SECURE', default=not DEBUG, cast=bool)

# CORS Configuration
CORS_ALLOWED_ORIGINS = config('CORS_ALLOWED_ORIGINS', default='http://localhost:3000,http://127.0.0.1:3000', cast=Csv())
CORS_ALLOW_CREDENTIALS = True

# Security Settings
# TLS ends at Cloudflare, which redirects to HTTPS; Django only sees the tunnel's HTTP
SECURE_SSL_REDIRECT = config('SECURE_SSL_REDIRECT', default=False, cast=bool)
SILENCED_SYSTEM_CHECKS = ['security.W008']
SECURE_PROXY_SSL_HEADER = ('HTTP_X_FORWARDED_PROTO', 'https')

SESSION_COOKIE_SECURE = config('SESSION_COOKIE_SECURE', default=not DEBUG, cast=bool)
CSRF_COOKIE_SECURE = config('CSRF_COOKIE_SECURE', default=not DEBUG, cast=bool)
SESSION_COOKIE_HTTPONLY = True
CSRF_COOKIE_HTTPONLY = False  # Double-submit: the frontend reads it and echoes X-CSRFToken
SESSION_COOKIE_SAMESITE = 'Strict'
CSRF_COOKIE_SAMESITE = 'Strict'

SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_CROSS_ORIGIN_OPENER_POLICY = 'same-origin'
X_FRAME_OPTIONS = 'DENY'
SECURE_REFERRER_POLICY = 'strict-origin-when-cross-origin'

SECURE_HSTS_SECONDS = config('SECURE_HSTS_SECONDS', default=0 if DEBUG else 31536000, cast=int)
SECURE_HSTS_INCLUDE_SUBDOMAINS = config('SECURE_HSTS_INCLUDE_SUBDOMAINS', default=False, cast=bool)
SECURE_HSTS_PRELOAD = config('SECURE_HSTS_PRELOAD', default=False, cast=bool)

# Next.js on-demand revalidation of cached public pages
FRONTEND_REVALIDATE_URL = config('FRONTEND_REVALIDATE_URL', default='')
REVALIDATE_SECRET = config('REVALIDATE_SECRET', default='')

# NTFY Notifications
NTFY_ENABLED = config('NTFY_ENABLED', default=False, cast=bool)
NTFY_SERVER_URL = config('NTFY_SERVER_URL', default='https://ntfy.sh')
NTFY_TOPIC_SUCCESS = config('NTFY_TOPIC_SUCCESS', default='portfolio-login-success')
NTFY_TOPIC_FAILED = config('NTFY_TOPIC_FAILED', default='portfolio-login-failed')
NTFY_AUTH_TOKEN = config('NTFY_AUTH_TOKEN', default=None)

# Axes Configuration (Anti-Brute Force Protection)
AXES_FAILURE_LIMIT = config('AXES_FAILURE_LIMIT', default=5, cast=int)
AXES_COOLOFF_TIME = timedelta(minutes=config('AXES_COOLOFF_MINUTES', default=15, cast=int))
AXES_RESET_ON_SUCCESS = True
AXES_LOCKOUT_PARAMETERS = ["username", "ip_address"]
AXES_ENABLE_ACCESS_FAILURE_LOG = True
# X-Real-IP is overwritten by Nginx with the resolved client address; client-sent
# CF-Connecting-IP / X-Forwarded-For values could be spoofed to dodge the lockout
AXES_IPWARE_META_PRECEDENCE_ORDER = (
    'HTTP_X_REAL_IP',
    'REMOTE_ADDR',
)

# Upload limits (Nginx also caps the body at client_max_body_size)
DATA_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
FILE_UPLOAD_MAX_MEMORY_SIZE = 5 * 1024 * 1024
DATA_UPLOAD_MAX_NUMBER_FILES = 50
IMAGE_MAX_UPLOAD_BYTES = config('IMAGE_MAX_UPLOAD_BYTES', default=25 * 1024 * 1024, cast=int)
IMAGE_MAX_PIXELS = config('IMAGE_MAX_PIXELS', default=100_000_000, cast=int)

# Logging Configuration
def get_logging_handlers():
    handlers = {
        'console': {
            'level': 'DEBUG',
            'class': 'logging.StreamHandler',
            'formatter': 'simple',
        },
    }
    
    if IS_LINUX and os.path.exists('/dev/log'):
        handlers['syslog'] = {
            'level': 'INFO',
            'class': 'logging.handlers.SysLogHandler',
            'address': '/dev/log',
            'formatter': 'wazuh',
            'facility': 'local0',
        }
    elif IS_MAC and os.path.exists('/var/run/syslog'):
        handlers['syslog'] = {
            'level': 'INFO',
            'class': 'logging.handlers.SysLogHandler',
            'address': '/var/run/syslog',
            'formatter': 'wazuh',
            'facility': 'local0',
        }
    
    # File logging only if syslog is absent and directory is actually writable
    log_dir = BASE_DIR / 'logs'
    log_file = log_dir / 'portfolio.log'
    can_write_log = False
    try:
        log_dir.mkdir(exist_ok=True)
        with open(log_file, 'a') as f:
            pass
        can_write_log = True
    except Exception:
        can_write_log = False

    if can_write_log:
        handlers['file'] = {
            'level': 'INFO',
            'class': 'logging.handlers.RotatingFileHandler',
            'filename': str(log_file),
            'maxBytes': 10 * 1024 * 1024,
            'backupCount': 5,
            'formatter': 'simple',
        }
    
    return handlers

def get_logger_handlers():
    h = ['console']
    if (IS_LINUX and os.path.exists('/dev/log')) or (IS_MAC and os.path.exists('/var/run/syslog')):
        h.append('syslog')
    elif os.access(BASE_DIR / 'logs', os.W_OK):
        h.append('file')
    return h

LOGGING = {
    'version': 1,
    'disable_existing_loggers': False,
    'formatters': {
        'verbose': {
            'format': '{levelname} {asctime} {module} {process:d} {thread:d} {message}',
            'style': '{',
        },
        'simple': {
            'format': '[{levelname}] {asctime} {name}: {message}',
            'style': '{',
        },
        'wazuh': {
            'format': 'portfolio[%(process)d]: %(levelname)s %(name)s - %(message)s',
            'style': '%',
        },
    },
    'handlers': get_logging_handlers(),
    'loggers': {
        'django': {
            'handlers': get_logger_handlers(),
            'level': 'INFO',
            'propagate': True,
        },
        'users': {
            'handlers': get_logger_handlers(),
            'level': 'INFO',
            'propagate': False,
        },
        'galleries': {
            'handlers': get_logger_handlers(),
            'level': 'INFO',
            'propagate': False,
        },
        'audit': {
            'handlers': get_logger_handlers(),
            'level': 'INFO',
            'propagate': False,
        },
    },
}
