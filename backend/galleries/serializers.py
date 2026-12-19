"""
Serializers for galleries, images, access groups, and print requests.
"""

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers

from .images import create_image
from .models import AccessGroup, Gallery, Image, PrintRequest, PrintRequestItem

User = get_user_model()

MAX_PRINT_ITEMS = 50
MAX_PRINT_QUANTITY = 100


def cover_url(gallery):
    """Uses the cover_id annotation from GalleryViewSet when available."""
    cover_id = getattr(gallery, 'cover_id', None)
    if cover_id is None and not hasattr(gallery, 'cover_id'):
        first = gallery.images.first()
        cover_id = first.id if first else None
    return f"/api/media/secure/{cover_id}/?size=display" if cover_id else None


def image_count(gallery):
    count = getattr(gallery, 'image_count', None)
    return count if count is not None else gallery.images.count()


class GalleryMinimalSerializer(serializers.ModelSerializer):
    name = serializers.CharField(source='title', read_only=True)

    class Meta:
        model = Gallery
        fields = ['id', 'title', 'name', 'slug']


class ImageListSerializer(serializers.ModelSerializer):
    """Lightweight serializer for images within galleries."""
    secure_url = serializers.CharField(read_only=True)
    image_url = serializers.CharField(read_only=True)
    thumbnail_url = serializers.CharField(read_only=True)

    class Meta:
        model = Image
        fields = [
            'id', 'title', 'secure_url', 'image_url', 'thumbnail_url',
            'width', 'height', 'display_order'
        ]


class ImageSerializer(serializers.ModelSerializer):
    """Detailed serializer for admin inspection, upload and metadata edits."""
    file = serializers.FileField(required=False, write_only=True)
    image = serializers.FileField(required=False, write_only=True)
    secure_url = serializers.CharField(read_only=True)
    image_url = serializers.CharField(read_only=True)
    thumbnail_url = serializers.CharField(read_only=True)
    galleries = GalleryMinimalSerializer(many=True, read_only=True)
    gallery_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        write_only=True,
        source='galleries',
        queryset=Gallery.objects.all(),
        required=False
    )

    class Meta:
        model = Image
        fields = [
            'id', 'title', 'file', 'image', 'secure_url', 'image_url', 'thumbnail_url',
            'width', 'height', 'display_order', 'uploaded_at',
            'galleries', 'gallery_ids'
        ]
        read_only_fields = ['width', 'height', 'uploaded_at']

    def validate(self, attrs):
        upload = attrs.pop('image', None) or attrs.get('file')
        if self.instance is not None:
            # The stored file is immutable: replacing it would bypass variant generation
            attrs.pop('file', None)
        elif upload is None:
            raise serializers.ValidationError({'file': 'Fichier image requis.'})
        else:
            attrs['file'] = upload
        return attrs

    def create(self, validated_data):
        galleries = validated_data.pop('galleries', [])
        try:
            image = create_image(validated_data.pop('file'), title=validated_data.get('title') or None,
                                 galleries=galleries)
        except DjangoValidationError as e:
            raise serializers.ValidationError({'file': e.messages})
        if 'display_order' in validated_data:
            image.display_order = validated_data['display_order']
            image.save(update_fields=['display_order'])
        return image


class GalleryListSerializer(serializers.ModelSerializer):
    """Serializer for gallery cards and listings."""
    name = serializers.CharField(source='title', read_only=True)
    cover_url = serializers.SerializerMethodField()
    image_count = serializers.SerializerMethodField()

    class Meta:
        model = Gallery
        fields = [
            'id', 'title', 'name', 'slug', 'description', 'gallery_type', 'visibility',
            'is_featured', 'show_in_navbar', 'display_order', 'allow_download',
            'cover_url', 'image_count', 'event_date', 'created_at'
        ]

    def get_cover_url(self, obj):
        return cover_url(obj)

    def get_image_count(self, obj):
        return image_count(obj)


class GalleryDetailSerializer(serializers.ModelSerializer):
    """Single gallery view and admin create/update."""
    name = serializers.CharField(source='title', read_only=True)
    images = ImageListSerializer(many=True, read_only=True)
    cover_url = serializers.SerializerMethodField()
    image_count = serializers.SerializerMethodField()
    allowed_groups = serializers.PrimaryKeyRelatedField(many=True, read_only=True)
    allowed_group_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        write_only=True,
        source='allowed_groups',
        queryset=AccessGroup.objects.all(),
        required=False
    )

    class Meta:
        model = Gallery
        fields = [
            'id', 'title', 'name', 'slug', 'description', 'gallery_type', 'visibility',
            'is_featured', 'show_in_navbar', 'display_order', 'allow_download',
            'event_date', 'cover_url', 'image_count', 'allowed_groups', 'allowed_group_ids',
            'images', 'created_at'
        ]
        extra_kwargs = {'slug': {'required': False}}

    def get_cover_url(self, obj):
        return cover_url(obj)

    def get_image_count(self, obj):
        return image_count(obj)

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Group names reveal who has access: only admins get them
        request = self.context.get('request')
        if not (request and request.user.is_authenticated and request.user.is_admin_user):
            data.pop('allowed_groups', None)
        return data


class AccessGroupMemberSerializer(serializers.ModelSerializer):
    class Meta:
        model = User
        fields = ['id', 'username', 'email', 'first_name', 'last_name']


class AccessGroupSerializer(serializers.ModelSerializer):
    member_count = serializers.SerializerMethodField()
    members = AccessGroupMemberSerializer(many=True, read_only=True)
    member_ids = serializers.PrimaryKeyRelatedField(
        many=True,
        write_only=True,
        source='members',
        queryset=User.objects.all(),
        required=False
    )

    class Meta:
        model = AccessGroup
        fields = ['id', 'name', 'description', 'members', 'member_ids', 'member_count']

    def get_member_count(self, obj):
        total = getattr(obj, 'member_total', None)
        return total if total is not None else obj.members.count()


class PrintRequestItemSerializer(serializers.ModelSerializer):
    image_title = serializers.CharField(source='image.title', read_only=True)
    image_url = serializers.CharField(source='image.thumbnail_url', read_only=True)
    unit_price = serializers.DecimalField(max_digits=6, decimal_places=2, read_only=True)
    estimated_price = serializers.DecimalField(max_digits=8, decimal_places=2, read_only=True)

    class Meta:
        model = PrintRequestItem
        fields = [
            'id', 'image', 'image_title', 'image_url', 'print_size',
            'quantity', 'custom_size', 'unit_price', 'estimated_price'
        ]


class PrintRequestItemCreateSerializer(serializers.ModelSerializer):
    quantity = serializers.IntegerField(min_value=1, max_value=MAX_PRINT_QUANTITY, default=1)

    class Meta:
        model = PrintRequestItem
        fields = ['image', 'print_size', 'quantity', 'custom_size']

    def validate_image(self, image):
        # Only images the requester can see: prevents ordering (and learning about) private photos
        request = self.context.get('request')
        user = request.user if request else None
        if not Image.objects.visible_to(user).filter(pk=image.pk).exists():
            raise serializers.ValidationError('Image introuvable.')
        return image


class PrintRequestSerializer(serializers.ModelSerializer):
    items = PrintRequestItemSerializer(many=True, read_only=True)
    user_email = serializers.EmailField(source='user.email', read_only=True)
    user_name = serializers.CharField(source='user.full_name', read_only=True)
    total_items = serializers.IntegerField(read_only=True)
    estimated_total = serializers.DecimalField(max_digits=10, decimal_places=2, read_only=True)

    class Meta:
        model = PrintRequest
        fields = [
            'id', 'user', 'user_email', 'user_name', 'status',
            'notes', 'admin_notes', 'items', 'total_items',
            'estimated_total', 'created_at', 'updated_at'
        ]
        read_only_fields = ['id', 'user', 'created_at', 'updated_at']


class PrintRequestCreateSerializer(serializers.ModelSerializer):
    items = PrintRequestItemCreateSerializer(many=True)
    notes = serializers.CharField(max_length=2000, required=False, allow_blank=True)

    class Meta:
        model = PrintRequest
        fields = ['id', 'status', 'notes', 'items', 'created_at']
        read_only_fields = ['id', 'status', 'created_at']

    def validate_items(self, items):
        if not items:
            raise serializers.ValidationError('Au moins une image est requise.')
        if len(items) > MAX_PRINT_ITEMS:
            raise serializers.ValidationError(f'{MAX_PRINT_ITEMS} articles maximum.')
        return items

    def create(self, validated_data):
        items_data = validated_data.pop('items')
        user = self.context['request'].user
        request_obj = PrintRequest.objects.create(user=user, **validated_data)
        PrintRequestItem.objects.bulk_create(
            PrintRequestItem(request=request_obj, **item) for item in items_data
        )
        return request_obj
