import os
from rest_framework import serializers
from .models import *
from django.conf import settings
from django.db.models import Avg, Q

def _normalize_order_status(value):
    if value is None:
        return None
    s = str(value).strip()
    if not s:
        return s
    key = s.lower()
    mapping = {
        'pending': 'Pending',
        'placed': 'Pending',
        'processing': 'Pending',
        'hold': 'Hold',
        'shipped': 'Shipped',
        'delivered': 'Delivered',
        'cancelled': 'Cancelled',
        'canceled': 'Cancelled',
        'cancelledbycustomer': 'Cancelled',
        'canceledbycustomer': 'Cancelled',
        'cancelled_by_customer': 'Cancelled',
        'canceled_by_customer': 'Cancelled',
        'cancelledbyvendor': 'Cancelled',
        'canceledbyvendor': 'Cancelled',
        'cancelled_by_vendor': 'Cancelled',
        'canceled_by_vendor': 'Cancelled',
        'refunded': 'Refunded',
        'refund': 'Refunded',
    }
    return mapping.get(key, s)


def _order_status_key(value):
    normalized = _normalize_order_status(value)
    if normalized is None:
        return None
    key_map = {
        'Pending': 'pending',
        'Hold': 'hold',
        'Shipped': 'shipped',
        'Delivered': 'delivered',
        'Cancelled': 'cancelled',
        'Refunded': 'refunded',
    }
    return key_map.get(normalized, str(normalized).strip().lower())


def _allowed_next_order_statuses(current_status):
    current = _normalize_order_status(current_status)
    allowed = {
        'Pending': {'Hold', 'Shipped', 'Cancelled'},
        'Hold': {'Shipped', 'Cancelled'},
        'Shipped': {'Delivered'},
        'Delivered': {'Refunded'},
        'Cancelled': set(),
        'Refunded': set(),
    }
    return allowed.get(current, set())


def _available_order_status_keys(current_status):
    current = _normalize_order_status(current_status)
    current_key = _order_status_key(current)
    if not current_key:
        return []
    nxt = sorted({_order_status_key(s) for s in _allowed_next_order_statuses(current)} - {None})
    return [current_key] + [s for s in nxt if s != current_key]


class ReviewSerializer(serializers.ModelSerializer):
    customer_name = serializers.ReadOnlyField(source='customer.full_name')
    created_date = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(read_only=True)
    parent_review_id = serializers.IntegerField(read_only=True)
    class Meta:
        model = Review
        fields = ['id', 'product', 'rating', 'comment', 'customer_name', 'is_approved', 'is_followup', 'parent_review_id', 'followup_note', 'created_at', 'created_date']
        read_only_fields = ['product', 'customer_name', 'is_approved', 'is_followup', 'parent_review_id', 'followup_note', 'created_at', 'created_date']

    def to_representation(self, instance):
        data = super().to_representation(instance)
        try:
            if int(getattr(instance, 'is_followup', 0) or 0) == 1 and getattr(instance, 'parent_review_id', None):
                data['rating'] = None
        except Exception:
            pass
        return data

    def get_created_date(self, obj):
        try:
            dt = obj.created_at
            return dt.strftime('%Y-%m-%d')
        except Exception:
            return None

class ProductSerializer(serializers.ModelSerializer):
    ID = serializers.CharField(source='id')
    photos = serializers.SerializerMethodField()
    category_name = serializers.ReadOnlyField(source='category.category_name')
    brand = serializers.ReadOnlyField(source='vendor.shop_name')
    reviews = ReviewSerializer(many=True, read_only=True)
    avg_rating = serializers.SerializerMethodField()
    review_count = serializers.SerializerMethodField()
    thumbnail_url = serializers.SerializerMethodField()

    class Meta:
        model = Product
        fields = [
            'ID', 'id', 'product_name', 'description', 'price', 'brand',
            'thumbnail_url', 'category_id', 'category_name', 'photos', 'reviews',
            'avg_rating', 'review_count', 'tags', 'stock',
            'weight', 'dimensions', 'warranty'
        ]

    def _find_image_in_folder(self, product_id, prefix):
        import re
        folder_path = os.path.join(settings.MEDIA_ROOT, str(product_id))
        if os.path.exists(folder_path):
            for file in sorted(os.listdir(folder_path)):
                if re.match(rf'^{re.escape(str(prefix))}\.', file):
                    return f"{settings.MEDIA_URL}{product_id}/{file}"
        return None

    def get_thumbnail_url(self, obj):
        request = self.context.get('request')
        path = self._find_image_in_folder(obj.id, "1")
        if path and request:
            return request.build_absolute_uri(path)
        return path

    def get_photos(self, obj):
        import os, re
        request = self.context.get('request')
        photo_urls = []
        folder_path = os.path.join(settings.MEDIA_ROOT, str(obj.id))

        if os.path.exists(folder_path):
            for file in sorted(os.listdir(folder_path)):
                match = re.match(r'^(\d+)\.', file)
                if match and int(match.group(1)) >= 2:
                    path = f"{settings.MEDIA_URL}{obj.id}/{file}"
                    photo_urls.append(request.build_absolute_uri(path) if request else path)
        return photo_urls

    def get_avg_rating(self, obj):
        avg = obj.reviews.filter(is_approved=True).filter(
            Q(is_followup=0) | Q(is_followup=1, parent_review__isnull=True)
        ).aggregate(Avg('rating'))['rating__avg']
        return round(avg, 1) if avg is not None else 0

    def get_review_count(self, obj):
        return obj.reviews.filter(is_approved=True).count()

class OrderItemSerializer(serializers.ModelSerializer):
    subtotal = serializers.SerializerMethodField() 
    product_name = serializers.SerializerMethodField()

    class Meta:
        model = OrderItem
        fields = ['product', 'product_name', 'quantity', 'unit_price', 'subtotal']

    def get_subtotal(self, obj):
        return obj.quantity * obj.unit_price

    def get_product_name(self, obj):
        return obj.product_name or (obj.product.product_name if obj.product else f"Product #{obj.product_id}")

class OrderSerializer(serializers.ModelSerializer):
    items = OrderItemSerializer(many=True)
    status = serializers.SerializerMethodField()
    available_statuses = serializers.SerializerMethodField()
    status_history = serializers.SerializerMethodField()

    class Meta:
        model = Order
        fields = ['po_number', 'user', 'purchase_date', 'shipping_address', 'total_amount', 'status', 'available_statuses', 'status_updated_at', 'shipped_date', 'cancelled_date', 'refunded_date', 'status_history', 'items']
        read_only_fields = ['user', 'po_number']

    def get_status(self, obj):
        return _order_status_key(obj.status)

    def get_available_statuses(self, obj):
        return _available_order_status_keys(obj.status)

    def get_status_history(self, obj):
        events = []
        try:
            qs = obj.status_events.all()
            for ev in qs:
                events.append({
                    'status': _order_status_key(ev.status),
                    'date': ev.changed_at.isoformat() if ev.changed_at else None
                })
        except Exception:
            pass
        return events

    def get_subtotal(self, obj):
        return obj.quantity * obj.unit_price

    def create(self, validated_data):
        items_data = validated_data.pop('items')
        order = Order.objects.create(**validated_data)
        for item_data in items_data:
            product = item_data.get('product')
            if product:
                item_data['product_name'] = product.product_name
            OrderItem.objects.create(order=order, **item_data)
        return order

class CustomerSerializer(serializers.ModelSerializer):
    class Meta:
        model = Customer
        fields = ['full_name', 'address']

class CartItemSerializer(serializers.ModelSerializer):
    product_details = ProductSerializer(source='product', read_only=True)
    class Meta:
        model = CartItem
        fields = ['id', 'product', 'product_details', 'quantity']
