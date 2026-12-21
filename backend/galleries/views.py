"""
Views for galleries, images, access groups, print requests and secure media serving.
"""

import logging
import mimetypes
import os
import tempfile
import uuid
import zipfile

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.files.storage import default_storage
from django.db.models import Count, OuterRef, Prefetch, Subquery
from django.http import FileResponse, Http404, HttpResponse
from django.shortcuts import get_object_or_404
from rest_framework import status, viewsets
from rest_framework.decorators import action, api_view, permission_classes
from rest_framework.exceptions import ValidationError
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from core.audit import audit
from users.permissions import IsAdminUser
from .images import VARIANT_WIDTHS, create_image
from .models import AccessGroup, Gallery, Image, PrintRequest, PrintRequestStatus
from .serializers import (
    AccessGroupSerializer,
    GalleryDetailSerializer,
    GalleryListSerializer,
    ImageListSerializer,
    ImageSerializer,
    PrintRequestCreateSerializer,
    PrintRequestSerializer,
)

logger = logging.getLogger(__name__)

MAX_ZIP_IMAGES = 50
MAX_BULK_IDS = 500


def parse_uuid_list(data, key, required=True):
    """Validate a list of UUIDs from the request body (invalid UUIDs would raise a 500 in the ORM)."""
    values = data.get(key, [])
    if not isinstance(values, list) or (required and not values):
        raise ValidationError({key: 'Liste d\'identifiants requise.'})
    if len(values) > MAX_BULK_IDS:
        raise ValidationError({key: f'{MAX_BULK_IDS} éléments maximum.'})
    try:
        return [uuid.UUID(str(v)) for v in values]
    except (ValueError, TypeError):
        raise ValidationError({key: 'Identifiant invalide.'})


def existing_galleries(ids):
    galleries = list(Gallery.objects.filter(id__in=ids))
    if len(galleries) != len(set(ids)):
        raise ValidationError({'galleries': 'Galerie inconnue.'})
    return galleries


class GalleryViewSet(viewsets.ModelViewSet):
    """
    Read actions are filtered by Gallery.objects.visible_to; writes require an admin.
    """
    lookup_field = 'slug'

    def get_permissions(self):
        if self.action in ['create', 'update', 'partial_update', 'destroy']:
            return [IsAuthenticated(), IsAdminUser()]
        return [AllowAny()]

    def get_queryset(self):
        first_image = Image.objects.filter(galleries=OuterRef('pk')).order_by('display_order', '-uploaded_at')
        queryset = Gallery.objects.visible_to(self.request.user).annotate(
            image_count=Count('images', distinct=True),
            cover_id=Subquery(first_image.values('id')[:1]),
        ).prefetch_related('allowed_groups').order_by('display_order', '-created_at')
        if self.action == 'retrieve':
            queryset = queryset.prefetch_related('images')
        return queryset

    def get_serializer_class(self):
        if self.action in ['retrieve', 'create', 'update', 'partial_update']:
            return GalleryDetailSerializer
        return GalleryListSerializer

    def perform_create(self, serializer):
        gallery = serializer.save()
        audit(self.request, 'gallery.create', gallery.slug, visibility=gallery.visibility)

    def perform_update(self, serializer):
        gallery = serializer.save()
        audit(self.request, 'gallery.update', gallery.slug, visibility=gallery.visibility)

    def perform_destroy(self, instance):
        audit(self.request, 'gallery.delete', instance.slug)
        instance.delete()

    @action(detail=False, methods=['get'])
    def navbar(self, request):
        """Lightweight payload for the top navigation bar."""
        galleries = Gallery.objects.filter(
            visibility=Gallery.Visibility.PUBLIC,
            show_in_navbar=True
        ).exclude(slug__in=['bestof', 'best-of']).order_by('display_order', '-created_at')
        data = [{
            'id': str(g.id),
            'title': g.title,
            'name': g.title,
            'slug': g.slug,
            'display_order': g.display_order,
        } for g in galleries.only('id', 'title', 'slug', 'display_order')]
        return Response(data)

    @action(detail=False, methods=['get'])
    def featured(self, request):
        galleries = self.get_queryset().filter(
            visibility=Gallery.Visibility.PUBLIC,
            is_featured=True
        ).exclude(slug__in=['bestof', 'best-of']).order_by('display_order', '-created_at')
        return Response(GalleryListSerializer(galleries, many=True).data)

    def _toggle(self, request, field):
        gallery = self.get_object()
        setattr(gallery, field, not getattr(gallery, field))
        gallery.save(update_fields=[field])
        audit(request, f'gallery.toggle_{field}', gallery.slug, value=getattr(gallery, field))
        return Response({'status': 'success', 'id': str(gallery.id), 'slug': gallery.slug, field: getattr(gallery, field)})

    @action(detail=True, methods=['post'], permission_classes=[IsAuthenticated, IsAdminUser])
    def toggle_featured(self, request, slug=None):
        return self._toggle(request, 'is_featured')

    @action(detail=True, methods=['post'], permission_classes=[IsAuthenticated, IsAdminUser])
    def toggle_navbar(self, request, slug=None):
        return self._toggle(request, 'show_in_navbar')

    @action(detail=False, methods=['get'])
    def public(self, request):
        """Public galleries grouped by gallery_type."""
        result = {}
        for gallery in self.get_queryset().filter(visibility=Gallery.Visibility.PUBLIC):
            result.setdefault(gallery.gallery_type.lower(), []).append(GalleryListSerializer(gallery).data)
        return Response(result)

    @action(detail=True, methods=['get'])
    def images(self, request, slug=None):
        gallery = self.get_object()
        serializer = ImageListSerializer(gallery.images.all(), many=True)
        return Response(serializer.data)

    @action(detail=True, methods=['post'], parser_classes=[MultiPartParser, FormParser],
            permission_classes=[IsAuthenticated, IsAdminUser])
    def upload(self, request, slug=None):
        """Admin upload of one or more photos into this gallery."""
        gallery = self.get_object()
        uploaded_files = request.FILES.getlist('images') or request.FILES.getlist('image')
        if not uploaded_files:
            return Response({'error': 'No image files provided.'}, status=status.HTTP_400_BAD_REQUEST)

        uploaded, errors = [], []
        for file in uploaded_files:
            original_name = file.name
            try:
                img = create_image(file, galleries=[gallery])
                uploaded.append(str(img.id))
            except DjangoValidationError as e:
                errors.append(f"{original_name}: {' '.join(e.messages)}")
        audit(request, 'image.upload', gallery.slug, count=len(uploaded), rejected=len(errors))

        if not uploaded:
            code = status.HTTP_400_BAD_REQUEST
        else:
            code = status.HTTP_201_CREATED if not errors else status.HTTP_207_MULTI_STATUS
        return Response({
            'uploaded': len(uploaded),
            'errors': len(errors),
            'images': uploaded,
            'error_details': errors
        }, status=code)


class ImageViewSet(viewsets.ModelViewSet):
    """Image management, upload and batch download."""
    serializer_class = ImageSerializer
    parser_classes = [MultiPartParser, FormParser, JSONParser]

    def get_permissions(self):
        if self.action in ['list', 'retrieve', 'download_multiple']:
            return [IsAuthenticated()]
        return [IsAuthenticated(), IsAdminUser()]

    def get_queryset(self):
        return Image.objects.visible_to(self.request.user).prefetch_related(
            Prefetch('galleries', queryset=Gallery.objects.only('id', 'title', 'slug'))
        )

    def perform_create(self, serializer):
        image = serializer.save()
        audit(self.request, 'image.create', str(image.id))

    def perform_destroy(self, instance):
        audit(self.request, 'image.delete', str(instance.id))
        instance.delete()

    @action(detail=False, methods=['post'])
    def download_multiple(self, request):
        """ZIP of selected originals, restricted to galleries that allow downloads."""
        image_ids = parse_uuid_list(request.data, 'image_ids')
        if len(image_ids) > MAX_ZIP_IMAGES:
            return Response({'error': f'{MAX_ZIP_IMAGES} images maximum par archive.'},
                            status=status.HTTP_400_BAD_REQUEST)

        images = list(Image.objects.downloadable_by(request.user).filter(id__in=image_ids))
        if not images:
            return Response({'error': 'No downloadable images found.'}, status=status.HTTP_404_NOT_FOUND)

        # Spooled to disk instead of RAM; JPEGs are already compressed, so ZIP_STORED saves CPU
        tmp = tempfile.TemporaryFile()
        used_names = set()
        with zipfile.ZipFile(tmp, 'w', zipfile.ZIP_STORED) as zf:
            for img in images:
                ext = os.path.splitext(img.file.name)[1] or '.jpg'
                base = ''.join(c for c in (img.title or str(img.id)) if c.isalnum() or c in ' -_')[:80] or str(img.id)
                name, n = f"{base}{ext}", 1
                while name in used_names:
                    n += 1
                    name = f"{base}_{n}{ext}"
                used_names.add(name)
                try:
                    zf.write(img.file.path, arcname=name)
                except OSError:
                    logger.warning("Could not pack image %s into zip", img.id)
        tmp.seek(0)
        return FileResponse(tmp, as_attachment=True, filename='portfolio_photos.zip',
                            content_type='application/zip')

    @action(detail=False, methods=['post'])
    def bulk_delete(self, request):
        image_ids = parse_uuid_list(request.data, 'image_ids')
        # Delete one by one so post_delete removes files from disk
        images = list(Image.objects.filter(id__in=image_ids))
        for img in images:
            img.delete()
        audit(request, 'image.bulk_delete', None, count=len(images))
        return Response({'message': f'{len(images)} images deleted successfully.'})

    @action(detail=True, methods=['post'])
    def update_galleries(self, request, pk=None):
        image = self.get_object()
        galleries = existing_galleries(parse_uuid_list(request.data, 'gallery_ids', required=False))
        image.galleries.set(galleries)
        audit(request, 'image.update_galleries', str(image.id), galleries=len(galleries))
        return Response(self.get_serializer(image).data)

    @action(detail=False, methods=['post'])
    def bulk_update_galleries(self, request):
        image_ids = parse_uuid_list(request.data, 'image_ids')
        images = Image.objects.filter(id__in=image_ids)
        for key in ('set_galleries', 'add_galleries', 'remove_galleries'):
            if key in request.data:
                galleries = existing_galleries(parse_uuid_list(request.data, key, required=False))
                break
        else:
            return Response({'error': 'set_galleries, add_galleries or remove_galleries required.'},
                            status=status.HTTP_400_BAD_REQUEST)
        for img in images:
            if key == 'set_galleries':
                img.galleries.set(galleries)
            elif key == 'add_galleries':
                img.galleries.add(*galleries)
            else:
                img.galleries.remove(*galleries)
        audit(request, f'image.bulk_{key}', None, images=len(image_ids), galleries=len(galleries))
        return Response({'message': 'Galleries updated successfully.'})


class AccessGroupViewSet(viewsets.ModelViewSet):
    """Access groups, admin only."""
    queryset = AccessGroup.objects.prefetch_related('members').annotate(member_total=Count('members'))
    serializer_class = AccessGroupSerializer
    permission_classes = [IsAuthenticated, IsAdminUser]

    def perform_create(self, serializer):
        group = serializer.save()
        audit(self.request, 'group.create', group.name)

    def perform_update(self, serializer):
        group = serializer.save()
        audit(self.request, 'group.update', group.name, members=group.members.count())

    def perform_destroy(self, instance):
        audit(self.request, 'group.delete', instance.name)
        instance.delete()


class PrintRequestViewSet(viewsets.ModelViewSet):
    """
    Users create and list their own print requests; admins manage all of them.
    """
    permission_classes = [IsAuthenticated]
    http_method_names = ['get', 'post', 'patch', 'put', 'delete', 'head', 'options']

    def get_queryset(self):
        user = self.request.user
        qs = PrintRequest.objects.select_related('user').prefetch_related('items__image')
        if user.is_admin_user:
            return qs.order_by('-created_at')
        return qs.filter(user=user).order_by('-created_at')

    def get_serializer_class(self):
        if self.action == 'create':
            return PrintRequestCreateSerializer
        return PrintRequestSerializer

    def update(self, request, *args, **kwargs):
        if not request.user.is_admin_user:
            return Response({'error': 'Only administrators can update print requests.'},
                            status=status.HTTP_403_FORBIDDEN)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        if not request.user.is_admin_user and instance.status != PrintRequestStatus.PENDING:
            return Response({'error': 'Only pending requests can be cancelled.'},
                            status=status.HTTP_400_BAD_REQUEST)
        return super().destroy(request, *args, **kwargs)

    @action(detail=False, methods=['get'])
    def pending(self, request):
        qs = self.get_queryset().filter(status=PrintRequestStatus.PENDING)
        return Response(self.get_serializer(qs, many=True).data)


# ==============================================================================
# SECURE MEDIA SERVING (X-Accel-Redirect)
# ==============================================================================

@api_view(['GET', 'HEAD'])
@permission_classes([AllowAny])
def serve_secure_media(request, image_id):
    """
    Checks access, then lets Nginx stream the file through its internal location.
    ?size=thumb|display|large serves a WebP variant; no size means the original, which is
    only exposed when downloads are allowed (otherwise the display variant is served).
    """
    user = request.user
    image = get_object_or_404(Image.objects.visible_to(user), id=image_id)

    size = request.query_params.get('size')
    if size is not None and size not in VARIANT_WIDTHS:
        raise Http404()
    downloadable = Image.objects.downloadable_by(user).filter(id=image.id).exists()
    if size is None and not downloadable:
        size = 'display'

    path = image.file.name
    if size:
        variant = image.variant_name(size)
        if default_storage.exists(variant):
            path = variant
        elif downloadable:
            logger.warning("Missing %s variant for image %s, serving original", size, image.id)
        else:
            # The original (full size, EXIF/GPS) must never stand in for a missing variant
            logger.warning("Missing %s variant for image %s", size, image.id)
            raise Http404()

    # Shared caches (Cloudflare) may only keep variants of public images: their bytes
    # are the same for every visitor, unlike a size-less URL that depends on the user
    explicit_variant = request.query_params.get('size') is not None
    is_public = explicit_variant and image.galleries.filter(visibility=Gallery.Visibility.PUBLIC).exists()
    content_type, _ = mimetypes.guess_type(path)
    response = HttpResponse(content_type=content_type or 'application/octet-stream')
    response['X-Accel-Redirect'] = f'/internal-media/{path}'
    response['Cache-Control'] = 'public, max-age=86400' if is_public else 'private, max-age=86400'
    return response
