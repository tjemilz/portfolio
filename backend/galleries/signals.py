"""
Signal handlers keeping image metadata and media files in sync with the database.
"""

from django.db import transaction
from django.db.models.signals import post_save, post_delete
from django.dispatch import receiver
from django.core.files.images import get_image_dimensions
from .models import Image


@receiver(post_save, sender=Image)
def compute_image_dimensions(sender, instance, created, **kwargs):
    """Fills width and height for images created outside galleries.images."""
    if instance.file and (not instance.width or not instance.height):
        try:
            width, height = get_image_dimensions(instance.file)
            if width and height:
                Image.objects.filter(pk=instance.pk).update(width=width, height=height)
        except Exception:
            pass


@receiver(post_delete, sender=Image)
def delete_image_files(sender, instance, **kwargs):
    """Removes the original and its variants once the deletion is committed."""
    from .images import delete_files, media_names
    names = media_names(instance)
    transaction.on_commit(lambda: delete_files(names))
