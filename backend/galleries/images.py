"""
Upload validation and resized variants for gallery images.

Every image entering the system goes through `create_image` so that the stored
file is a real JPEG/PNG/WebP whose extension matches its content (an uploaded
.html or polyglot would otherwise be served from our own origin).
"""

import io
import logging
import uuid

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.core.files.storage import default_storage
from PIL import Image as PILImage, ImageOps, UnidentifiedImageError

logger = logging.getLogger(__name__)

ALLOWED_FORMATS = {'JPEG': 'jpg', 'PNG': 'png', 'WEBP': 'webp'}
MAX_UPLOAD_BYTES = getattr(settings, 'IMAGE_MAX_UPLOAD_BYTES', 25 * 1024 * 1024)
MAX_PIXELS = getattr(settings, 'IMAGE_MAX_PIXELS', 100_000_000)
# 'large' feeds full-screen photos on wide or high-density screens
VARIANT_WIDTHS = {'thumb': 480, 'display': 1600, 'large': 2560}

# Pillow raises DecompressionBombError above twice this value
PILImage.MAX_IMAGE_PIXELS = MAX_PIXELS


def validate_image_file(uploaded):
    """Return (format, width, height) or raise ValidationError."""
    if uploaded.size > MAX_UPLOAD_BYTES:
        raise ValidationError(f"Fichier trop volumineux (max {MAX_UPLOAD_BYTES // (1024 * 1024)} Mo).")
    try:
        uploaded.seek(0)
        with PILImage.open(uploaded, formats=list(ALLOWED_FORMATS)) as img:
            fmt = img.format
            # Reject other formats before decoding them: fewer parsers exposed
            if fmt not in ALLOWED_FORMATS:
                raise ValidationError("Format non supporté (JPEG, PNG ou WebP uniquement).")
            width, height = img.size
            if width * height > MAX_PIXELS:
                raise ValidationError("Image trop grande (nombre de pixels).")
            img.verify()
        # verify() leaves the image unusable; reopen and decode fully to catch truncated data
        uploaded.seek(0)
        with PILImage.open(uploaded, formats=list(ALLOWED_FORMATS)) as img:
            img.load()
            # Orientations 5-8 rotate by 90°: report displayed dimensions
            if img.getexif().get(0x0112) in (5, 6, 7, 8):
                width, height = height, width
    except (UnidentifiedImageError, OSError, SyntaxError, PILImage.DecompressionBombError) as exc:
        raise ValidationError("Fichier image invalide ou corrompu.") from exc
    finally:
        uploaded.seek(0)
    return fmt, width, height


def generate_variants(image):
    """Write WebP variants without metadata (EXIF/GPS) next to the original."""
    with default_storage.open(image.file.name, 'rb') as fh, PILImage.open(fh) as src:
        src = ImageOps.exif_transpose(src)
        # Images imported before v3 may have width/height swapped (EXIF rotation ignored):
        # the grid layout relies on them, so keep them in sync with the displayed orientation
        if image.pk and (image.width, image.height) != src.size:
            type(image).objects.filter(pk=image.pk).update(width=src.size[0], height=src.size[1])
            image.width, image.height = src.size
        if src.mode not in ('RGB', 'RGBA'):
            src = src.convert('RGBA' if 'A' in src.getbands() else 'RGB')
        for size, width in VARIANT_WIDTHS.items():
            variant = src.copy()
            variant.thumbnail((width, width * 4), PILImage.Resampling.LANCZOS)
            buf = io.BytesIO()
            variant.save(buf, 'WEBP', quality=86 if size == 'large' else 82, method=4)
            name = image.variant_name(size)
            if default_storage.exists(name):
                default_storage.delete(name)
            default_storage.save(name, ContentFile(buf.getvalue()))


def media_names(image):
    """Original and variant paths of an image (compute before deletion: pk becomes None)."""
    return [image.file.name] + [image.variant_name(s) for s in VARIANT_WIDTHS]


def delete_files(names):
    for name in names:
        try:
            if name and default_storage.exists(name):
                default_storage.delete(name)
        except OSError:
            logger.warning("Could not delete media file %s", name)


def create_image(uploaded, title=None, galleries=None):
    """Validate, store and post-process an uploaded image. Raises ValidationError."""
    from .models import Image

    fmt, width, height = validate_image_file(uploaded)
    base_title = (title if title is not None else uploaded.name.rsplit('.', 1)[0])[:200]
    uploaded.name = f"{uuid.uuid4().hex}.{ALLOWED_FORMATS[fmt]}"
    image = Image.objects.create(title=base_title, file=uploaded, width=width, height=height)
    if galleries:
        image.galleries.add(*galleries)
    try:
        generate_variants(image)
    except Exception:
        # Originals stay usable; variants can be rebuilt with generate_thumbnails
        logger.exception("Variant generation failed for image %s", image.id)
    return image
