"""
Builds the WebP variants (thumb/display/large) of existing images.
"""

from django.core.files.storage import default_storage
from django.core.management.base import BaseCommand

from galleries.images import VARIANT_WIDTHS, generate_variants
from galleries.models import Image


class Command(BaseCommand):
    help = 'Generate missing WebP variants for existing images (--force to rebuild all)'

    def add_arguments(self, parser):
        parser.add_argument('--force', action='store_true', help='Rebuild variants that already exist')
        parser.add_argument('--image-id', help='Only process this image (UUID)')

    def handle(self, *args, **options):
        images = Image.objects.all()
        if options['image_id']:
            images = images.filter(id=options['image_id'])

        done = skipped = failed = 0
        for image in images.iterator():
            if not image.file or not default_storage.exists(image.file.name):
                self.stdout.write(self.style.WARNING(f"Missing original for {image.id}"))
                failed += 1
                continue
            complete = all(default_storage.exists(image.variant_name(s)) for s in VARIANT_WIDTHS)
            if complete and not options['force']:
                skipped += 1
                continue
            try:
                generate_variants(image)
                done += 1
            except Exception as exc:
                self.stdout.write(self.style.ERROR(f"{image.id}: {exc}"))
                failed += 1

        self.stdout.write(self.style.SUCCESS(f"Generated: {done}, skipped: {skipped}, failed: {failed}"))
