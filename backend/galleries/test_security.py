"""
Regression tests for the v3 security fixes on galleries, images and print requests.
"""

import io
import shutil
import tempfile
import zipfile

from django.contrib.auth import get_user_model
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import TestCase, override_settings
from PIL import Image as PILImage
from rest_framework import status
from rest_framework.test import APIClient

from galleries.images import create_image, generate_variants
from galleries.models import AccessGroup, Gallery, Image

User = get_user_model()
MEDIA = tempfile.mkdtemp(prefix='test-media-')


def jpeg_upload(name='photo.jpg', size=(800, 600), fmt='JPEG'):
    buf = io.BytesIO()
    PILImage.new('RGB', size, (120, 30, 60)).save(buf, fmt)
    return SimpleUploadedFile(name, buf.getvalue(), content_type='image/jpeg')


@override_settings(MEDIA_ROOT=MEDIA)
class GallerySecurityTests(TestCase):
    @classmethod
    def tearDownClass(cls):
        super().tearDownClass()
        shutil.rmtree(MEDIA, ignore_errors=True)

    def setUp(self):
        self.admin = User.objects.create_superuser(username='root', email='r@example.com',
                                                   password='x', role=User.UserRole.ADMIN)
        self.member = User.objects.create_user(username='member', email='m@example.com',
                                               password='x', role=User.UserRole.PRIVATE)
        self.stranger = User.objects.create_user(username='stranger', email='s@example.com',
                                                 password='x', role=User.UserRole.PRIVATE)
        group = AccessGroup.objects.create(name='Family')
        group.members.add(self.member)

        self.public = Gallery.objects.create(title='Public', visibility=Gallery.Visibility.PUBLIC)
        self.no_download = Gallery.objects.create(title='No download', visibility=Gallery.Visibility.PUBLIC,
                                                  allow_download=False)
        self.private = Gallery.objects.create(title='Private', visibility=Gallery.Visibility.PRIVATE)
        self.private.allowed_groups.add(group)

        self.public_img = create_image(jpeg_upload(), galleries=[self.public])
        self.locked_img = create_image(jpeg_upload(), galleries=[self.no_download])
        self.private_img = create_image(jpeg_upload(), galleries=[self.private])

    def client_for(self, user):
        client = APIClient()
        client.force_authenticate(user=user)
        return client

    # B6
    def test_upload_rejects_non_images_and_spoofed_extensions(self):
        client = self.client_for(self.admin)
        html = SimpleUploadedFile('evil.jpg', b'<html><script>alert(1)</script></html>', content_type='image/jpeg')
        res = client.post(f'/api/galleries/{self.public.slug}/upload/', {'images': [html]}, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

        gif = io.BytesIO()
        PILImage.new('RGB', (10, 10)).save(gif, 'GIF')
        res = client.post(f'/api/galleries/{self.public.slug}/upload/',
                          {'images': [SimpleUploadedFile('a.gif', gif.getvalue())]}, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_upload_derives_extension_from_content_and_builds_variants(self):
        png = jpeg_upload('photo.html', fmt='PNG')
        res = self.client_for(self.admin).post(f'/api/galleries/{self.public.slug}/upload/',
                                               {'images': [png]}, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)
        image = Image.objects.get(id=res.data['images'][0])
        self.assertTrue(image.file.name.endswith('.png'))
        self.assertEqual((image.width, image.height), (800, 600))
        for size in ('thumb', 'display'):
            self.assertTrue(default_storage.exists(image.variant_name(size)))

    def test_image_endpoint_upload_is_validated(self):
        bad = SimpleUploadedFile('x.png', b'not an image')
        res = self.client_for(self.admin).post('/api/galleries/images/', {'file': bad}, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_deleting_image_removes_files(self):
        names = [self.public_img.file.name, self.public_img.variant_name('thumb')]
        with self.captureOnCommitCallbacks(execute=True):
            self.client_for(self.admin).delete(f'/api/galleries/images/{self.public_img.id}/')
        for name in names:
            self.assertFalse(default_storage.exists(name))

    # B7
    def test_zip_respects_allow_download_and_visibility(self):
        client = self.client_for(self.stranger)
        ids = [str(self.public_img.id), str(self.locked_img.id), str(self.private_img.id)]
        res = client.post('/api/galleries/images/download_multiple/', {'image_ids': ids}, format='json')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        archive = zipfile.ZipFile(io.BytesIO(b''.join(res.streaming_content)))
        self.assertEqual(len(archive.namelist()), 1)

        too_many = {'image_ids': [str(self.public_img.id)] * 51}
        self.assertEqual(client.post('/api/galleries/images/download_multiple/', too_many,
                                     format='json').status_code, status.HTTP_400_BAD_REQUEST)

    def test_invalid_uuid_is_a_400_not_a_500(self):
        res = self.client_for(self.admin).post('/api/galleries/images/bulk_delete/',
                                               {'image_ids': ['nope']}, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_original_hidden_when_download_disabled(self):
        anon = APIClient()
        res = anon.get(f'/api/media/secure/{self.locked_img.id}/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertIn('/variants/', res['X-Accel-Redirect'])

        res = anon.get(f'/api/media/secure/{self.public_img.id}/')
        self.assertIn('/galleries/images/', res['X-Accel-Redirect'])
        self.assertTrue(res['Cache-Control'].startswith('private'))

        res = anon.get(f'/api/media/secure/{self.public_img.id}/?size=thumb')
        self.assertTrue(res['Cache-Control'].startswith('public'))
        self.assertEqual(anon.get(f'/api/media/secure/{self.public_img.id}/?size=huge').status_code,
                         status.HTTP_404_NOT_FOUND)

    def test_private_image_access(self):
        url = f'/api/media/secure/{self.private_img.id}/?size=thumb'
        self.assertEqual(APIClient().get(url).status_code, status.HTTP_404_NOT_FOUND)
        self.assertEqual(self.client_for(self.stranger).get(url).status_code, status.HTTP_404_NOT_FOUND)
        res = self.client_for(self.member).get(url)
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertTrue(res['Cache-Control'].startswith('private'))

    def test_private_gallery_hides_group_ids_from_members(self):
        res = self.client_for(self.member).get(f'/api/galleries/{self.private.slug}/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        self.assertNotIn('allowed_groups', res.data)
        self.assertEqual(self.client_for(self.stranger).get(f'/api/galleries/{self.private.slug}/').status_code,
                         status.HTTP_404_NOT_FOUND)

    # B5
    def test_cannot_order_prints_of_private_images(self):
        payload = {'items': [{'image': str(self.private_img.id), 'print_size': '10x15', 'quantity': 1}]}
        res = self.client_for(self.stranger).post('/api/galleries/print-requests/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)
        res = self.client_for(self.member).post('/api/galleries/print-requests/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED)

    def test_print_quantity_is_bounded(self):
        payload = {'items': [{'image': str(self.public_img.id), 'print_size': '10x15', 'quantity': 100000}]}
        res = self.client_for(self.member).post('/api/galleries/print-requests/', payload, format='json')
        self.assertEqual(res.status_code, status.HTTP_400_BAD_REQUEST)

    def test_gallery_list_counts_and_unique_slugs(self):
        dup = self.client_for(self.admin).post('/api/galleries/', {'title': 'Public', 'visibility': 'PUBLIC'},
                                               format='json')
        self.assertEqual(dup.status_code, status.HTTP_201_CREATED)
        self.assertEqual(dup.data['slug'], 'public-2')
        res = APIClient().get('/api/galleries/')
        counts = {g['slug']: g['image_count'] for g in res.data['results']}
        self.assertEqual(counts['public'], 1)
        self.assertNotIn('private', counts)

    def test_admin_form_creates_private_gallery(self):
        # Same multipart fields as app/admin/galleries/new/page.js
        group = AccessGroup.objects.get(name='Family')
        form = {
            'title': 'Mariage Dupont', 'slug': 'mariage-dupont', 'description': '',
            'gallery_type': 'MARIAGE', 'visibility': 'PRIVATE', 'is_featured': 'false',
            'show_in_navbar': 'true', 'allow_download': 'true', 'display_order': '0',
            'event_date': '2026-06-20', 'allowed_group_ids': [str(group.id)],
        }
        res = self.client_for(self.admin).post('/api/galleries/', form, format='multipart')
        self.assertEqual(res.status_code, status.HTTP_201_CREATED, res.data)
        gallery = Gallery.objects.get(slug='mariage-dupont')
        self.assertEqual(gallery.title, 'Mariage Dupont')
        self.assertEqual(list(gallery.allowed_groups.all()), [group])

        res = self.client_for(self.member).get('/api/galleries/mariage-dupont/')
        self.assertEqual(res.status_code, status.HTTP_200_OK)
        res = self.client_for(self.stranger).get('/api/galleries/mariage-dupont/')
        self.assertEqual(res.status_code, status.HTTP_404_NOT_FOUND)

    def test_variants_fix_dimensions_swapped_by_exif(self):
        # Portrait photo stored as landscape pixels + EXIF orientation 6 (rotate 90°)
        buf = io.BytesIO()
        exif = PILImage.Exif()
        exif[0x0112] = 6
        PILImage.new('RGB', (800, 600)).save(buf, 'JPEG', exif=exif)
        image = create_image(SimpleUploadedFile('p.jpg', buf.getvalue(), content_type='image/jpeg'),
                             galleries=[self.public])
        self.assertEqual((image.width, image.height), (600, 800))

        # Simulate a v2 record whose dimensions ignored the EXIF rotation
        Image.objects.filter(pk=image.pk).update(width=800, height=600)
        image.refresh_from_db()
        generate_variants(image)
        image.refresh_from_db()
        self.assertEqual((image.width, image.height), (600, 800))
