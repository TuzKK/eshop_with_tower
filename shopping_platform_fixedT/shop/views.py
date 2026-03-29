from rest_framework import viewsets, permissions, status
from rest_framework.views import APIView
from rest_framework.response import Response
from rest_framework.decorators import action
from rest_framework.authtoken.models import Token
from django.contrib.auth import authenticate, get_user_model
from django.db.models import Q, Sum, Avg, F, Count, Max
from django.shortcuts import get_object_or_404, render
from django.utils import timezone
import os
import re
from django.conf import settings

from .models import *
from .serializers import *
from .permissions import IsVendor

User = get_user_model()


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


def _available_order_status_keys(current_status):
    current = _normalize_order_status(current_status)
    current_key = _order_status_key(current)
    if not current_key:
        return []
    nxt = sorted({_order_status_key(s) for s in _allowed_next_order_statuses(current)} - {None})
    return [current_key] + [s for s in nxt if s != current_key]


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


def _can_transition_order_status(current_status, new_status):
    current = _normalize_order_status(current_status)
    target = _normalize_order_status(new_status)
    if current == target:
        return True
    return target in _allowed_next_order_statuses(current)

def _record_order_status_event(order, status_value, when=None):
    normalized = _normalize_order_status(status_value)
    if not normalized:
        return
    try:
        last = order.status_events.order_by('-changed_at', '-id').first()
        if last and _normalize_order_status(last.status) == normalized:
            return
    except Exception:
        last = None
    try:
        OrderStatusEvent.objects.create(
            order=order,
            status=normalized,
            changed_at=when or timezone.now()
        )
    except Exception:
        pass


def index(request):
    return render(request, 'index.html')

class RegisterAPIView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        d = request.data
        username = d.get('username')
        password = d.get('password')
        if not username or not password:
            return Response({'error': 'Username and password are required.'}, status=status.HTTP_400_BAD_REQUEST)
        if User.objects.filter(username=username).exists():
            return Response({'error': 'A user with this username already exists.'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            user = User.objects.create_user(username=username, password=password, email=d.get('email', ''))
        except Exception as e:
            return Response({'error': f'Could not create user: {str(e)}'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            if d.get('is_vendor', False):
                Vendor.objects.get_or_create(user=user, defaults={'shop_name': d.get('shop_name', f"{username}'s Shop")})
            Customer.objects.update_or_create(user=user, defaults={'full_name': d.get('full_name', username), 'address': d.get('address', '')})
        except Exception:
            pass
        token, _ = Token.objects.get_or_create(user=user)
        name = user.username
        if hasattr(user, 'customer'):
             name = user.customer.full_name
        elif hasattr(user, 'vendor'):
             name = user.vendor.shop_name
        return Response({'token': token.key, 'user_id': user.id, 'username': user.username, 'name': name,
                         'is_customer': hasattr(user, 'customer'), 'is_vendor': hasattr(user, 'vendor')}, status=status.HTTP_201_CREATED)

class AIRankView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        user = request.user
        try:
            customer = user.customer
        except Customer.DoesNotExist:
            return Response({"error": "User is not a customer"}, status=400)

        # Get hist_asin from latest order
        latest_order = Order.objects.filter(user=user).order_by('-purchase_date').first()
        hist_asin = []
        if latest_order:
            hist_asin = list(OrderItem.objects.filter(order=latest_order).values_list('product__asin', flat=True))
            hist_asin = [a for a in hist_asin if a] # filter None

        features = {
            "reviewerID": customer.user_asin or "unknown",
            "hist_asin": hist_asin
        }
        
        # MANDATORY LOG: Both terminal AND file (debug_sync.log)
        import json
        import sys
        import os
        import requests
        log_msg = f"\n{'='*50}\n[DJANGO] SYNCING FEATURES TO AI\nUSER: {user.username}\nPAYLOAD: {json.dumps(features, indent=4)}\n{'='*50}\n"
        
        # 1. Print to Terminal
        sys.stderr.write(log_msg)
        sys.stderr.flush()
        
        # 2. Write to File (Base directory)
        try:
            with open(os.path.join(settings.BASE_DIR, '..', 'debug_sync.log'), 'a') as f:
                f.write(log_msg)
        except: pass

        try:
            # Call AI Flask server
            # Increased timeout to 5s to avoid 500 on slower CPU inference
            ai_response = requests.post(
                "http://127.0.0.1:5005/rank",
                json={"user_id": user.id, "features": features},
                timeout=5
            )
            if ai_response.status_code == 200:
                ai_json = ai_response.json()
                ranked_ids = ai_json.get("item_ids", [])
                asin_list = ai_json.get("asin_list", [])
                asin_sim_list = ai_json.get("asin_sim_list", [])
                raw_asin_list = ai_json.get("raw_asin_list", [])
                rank_log = f"\n{'-'*50}\n[DJANGO] RECEIVED RANKING FOR USER {user.id}\nITEM_IDS: {ranked_ids}\nASIN_LIST: {asin_list}\nASIN_SIM_LIST: {asin_sim_list}\nRAW_ASIN_LIST: {raw_asin_list}\n{'-'*50}\n"
                sys.stderr.write(rank_log)
                sys.stderr.flush()
                try:
                    with open(os.path.join(settings.BASE_DIR, '..', 'debug_sync.log'), 'a') as f:
                        f.write(rank_log)
                except:
                    pass
                return Response(ai_json)
            else:
                # MANDATORY: Log the actual error content from AI server
                err_body = ai_response.text
                print("\n" + "!"*50, file=sys.stderr)
                print(f"CRITICAL: AI SERVER RETURNED ERROR {ai_response.status_code}", file=sys.stderr)
                print(f"ERROR BODY: {err_body[:1000]}...", file=sys.stderr) # First 1000 chars
                print("!"*50 + "\n", file=sys.stderr)
                sys.stderr.flush()
                return Response({"error": f"AI server error: {err_body[:200]}"}, status=500)
        except Exception as e:
            import traceback
            import sys
            print(f"\n[SYNC-ERROR] Exception during AI rank call:", file=sys.stderr)
            traceback.print_exc(file=sys.stderr)
            sys.stderr.flush()
            return Response({"error": str(e)}, status=500)

class TestLogView(APIView):
    permission_classes = [permissions.AllowAny]
    def get(self, request):
        import sys
        print("\n" + "#"*50, file=sys.stderr)
        print("TEST LOG CHANNEL IS WORKING!", file=sys.stderr)
        print("#"*50 + "\n", file=sys.stderr)
        sys.stderr.flush()
        return Response({"message": "Log printed to terminal"})


class LoginAPIView(APIView):
    permission_classes = [permissions.AllowAny]

    def post(self, request):
        username = request.data.get('username')
        password = request.data.get('password')
        user = authenticate(username=username, password=password)
        if not user:
            return Response({'error': 'Invalid username or password'}, status=status.HTTP_401_UNAUTHORIZED)
        token, _ = Token.objects.get_or_create(user=user)
        is_vendor = hasattr(user, 'vendor')
        is_customer = hasattr(user, 'customer')
        address = ""
        name = user.username
        try:
            if is_customer:
                address = user.customer.address
                name = user.customer.full_name
            elif is_vendor:
                name = user.vendor.shop_name
        except Exception:
            pass
        return Response({'token': token.key, 'user_id': user.id, 'username': user.username, 'name': name,
                         'is_customer': is_customer, 'is_vendor': is_vendor, 'address': address})


class ProductViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Product.objects.filter(is_active=True)
    serializer_class = ProductSerializer
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get_serializer_context(self):
        context = super().get_serializer_context()
        context['request'] = self.request
        return context

    def get_queryset(self):
        qs = Product.objects.filter(is_active=1)
        q = self.request.query_params.get('q')
        category = self.request.query_params.get('category')
        min_price = self.request.query_params.get('min_price')
        max_price = self.request.query_params.get('max_price')
        if q:
            qs = qs.filter(Q(product_name__icontains=q) | Q(tags__icontains=q) | Q(description__icontains=q))
        if category:
            qs = qs.filter(category__category_name=category)
        if min_price:
            qs = qs.filter(price__gte=min_price)
        if max_price:
            qs = qs.filter(price__lte=max_price)
        return qs

    @action(detail=True, methods=['get'])
    def recommendations(self, request, pk=None):
        product = self.get_object()
        recs = Product.objects.filter(category=product.category, is_active=True).exclude(id=product.id)[:4]
        return Response(ProductSerializer(recs, many=True).data)


class ReviewViewSet(viewsets.ModelViewSet):
    serializer_class = ReviewSerializer
    permission_classes = [permissions.IsAuthenticatedOrReadOnly]
    pagination_class = None

    def get_queryset(self):
        return Review.objects.filter(product_id=self.kwargs['product_pk']).order_by('-created_at', '-id')

    def perform_create(self, serializer):
        from rest_framework.exceptions import ValidationError
        from datetime import timedelta
        from django.db.models import Max
        customer = get_object_or_404(Customer, user=self.request.user)
        product_id = self.kwargs['product_pk']
        product = get_object_or_404(Product, id=product_id)

        delivered_orders = Order.objects.filter(
            user=self.request.user,
            status__iexact='Delivered',
            items__product_id=product_id,
        ).distinct()

        if not delivered_orders.exists():
            raise ValidationError({"detail": "You can only review products from orders that are Delivered."})

        delivered_at = (
            OrderStatusEvent.objects.filter(order__in=delivered_orders, status__iexact='Delivered')
            .aggregate(mx=Max('changed_at'))
            .get('mx')
        )
        if delivered_at is None:
            delivered_at = (
                delivered_orders.aggregate(mx=Max('status_updated_at')).get('mx')
                or delivered_orders.aggregate(mx=Max('purchase_date')).get('mx')
            )
        if delivered_at is None:
            raise ValidationError({"detail": "Delivery time is unavailable for this order."})

        now = timezone.now()
        delivered_day = timezone.localtime(delivered_at).date()
        today = timezone.localdate()

        existing_count = Review.objects.filter(customer=customer, product=product).count()

        followup_after = timedelta(days=7)
        followup_until = timedelta(days=30)

        has_initial = Review.objects.filter(customer=customer, product=product, is_followup=0).exists()
        has_followup = Review.objects.filter(customer=customer, product=product, is_followup=1).exists()

        can_initial = (today == delivered_day) and (now < delivered_at + followup_after) and (not has_initial)
        can_followup = (now >= delivered_at + followup_after) and (now <= delivered_at + followup_until) and (not has_followup)

        if can_initial:
            serializer.save(customer=customer, product=product, is_approved=True, is_followup=0, parent_review=None, followup_note=None)
            return

        if can_followup:
            parent = Review.objects.filter(customer=customer, product=product, created_at__date=delivered_day, is_followup=0).order_by('created_at').first()
            followup_text = f"Delivered on {delivered_day.strftime('%Y-%m-%d')}, follow-up on {today.strftime('%Y-%m-%d')}"
            followup = serializer.save(customer=customer, product=product, is_approved=True, is_followup=1, parent_review=parent, followup_note=followup_text)
            if parent is not None:
                try:
                    parent.rating = followup.rating
                    parent.save(update_fields=['rating'])
                except Exception:
                    pass
            return

        if has_initial and has_followup:
            raise ValidationError({"detail": "You have already submitted both initial and follow-up reviews."})
        if not has_initial and not has_followup and now < delivered_at + followup_after and today != delivered_day:
            raise ValidationError({"detail": "You can only leave the first review on the delivery day."})
        if not has_initial and not has_followup and now < delivered_at + followup_after and today == delivered_day:
            raise ValidationError({"detail": "You can leave the follow-up review 7 days after delivery."})
        if has_initial and not has_followup and now < delivered_at + followup_after:
            raise ValidationError({"detail": "You can leave the follow-up review 7 days after delivery."})
        if has_initial and not has_followup and now > delivered_at + followup_until:
            raise ValidationError({"detail": "Follow-up review window has expired."})
        if has_followup and not can_initial:
            raise ValidationError({"detail": "You have already submitted a follow-up review."})
        raise ValidationError({"detail": "Review is not allowed at this time."})

        return


class CustomerOrderViewSet(viewsets.ModelViewSet):
    serializer_class = OrderSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        qs = Order.objects.filter(user=self.request.user).order_by('-purchase_date')
        status_param = self.request.query_params.get('status')
        if status_param:
            qs = qs.filter(status=status_param)
        return qs

    def create(self, request, *args, **kwargs):
        data = request.data
        addr = str(data.get('shipping_address', '')).strip()
        if not addr:
            try:
                addr = request.user.customer.address or ''
            except Exception:
                addr = ''

        last_po = None
        # Try to find a valid PO number sequence start from PO5...
        # We can just check the max string for PO5... which is lexicographically correct for equal length
        
        # Simpler approach: find the highest number
        existing_pos = Order.objects.filter(po_number__startswith='PO').values_list('po_number', flat=True)
        max_num = 5000000
        
        for po in existing_pos:
            try:
                # Extract digits
                match = re.search(r'PO(\d+)', po)
                if match:
                    num = int(match.group(1))
                    # Avoid the huge random timestamps (which are usually > 10 digits)
                    # PO5 + timestamp (13 digits) -> huge number
                    # We want to stick to PO5000xxx range if possible, or reset if messy
                    if 5000000 < num < 6000000: # Reasonable range for sequential
                         if num > max_num:
                             max_num = num
            except:
                pass
        
        new_num = max_num + 1
        po_number = f"PO{new_num}"
        
        # Ensure uniqueness just in case
        while Order.objects.filter(po_number=po_number).exists():
            new_num += 1
            po_number = f"PO{new_num}"

        order = Order.objects.create(
            po_number=po_number,
            user=request.user,
            shipping_address=addr,
            total_amount=data['total_amount'],
            status="Pending"
        )
        _record_order_status_event(order, order.status, when=order.purchase_date)
        for item in data.get('items', []):
            product = get_object_or_404(Product, id=item['product'])
            OrderItem.objects.create(
                order=order, 
                product=product, 
                product_name=product.product_name,
                quantity=item['quantity'], 
                unit_price=item['unit_price']
            )
            if product.stock is not None:
                product.stock = max(0, product.stock - item['quantity'])
                product.save(update_fields=['stock'])
        CartItem.objects.filter(user=request.user).delete()

        serializer = self.get_serializer(order)
        return Response(serializer.data, status=status.HTTP_201_CREATED)

    @action(detail=True, methods=['post'])
    def cancel_order(self, request, pk=None):
        order = self.get_object()
        current = _normalize_order_status(order.status)
        if not _can_transition_order_status(current, 'Cancelled'):
            return Response({'error': f'Cannot cancel an order with status: {order.status}'}, status=400)
        order.status = 'Cancelled'
        if not order.cancelled_date:
            order.cancelled_date = timezone.now()
        order.status_updated_at = timezone.now()
        order.save(update_fields=['status', 'cancelled_date', 'status_updated_at'])
        _record_order_status_event(order, order.status, when=order.cancelled_date or order.status_updated_at)
        return Response({'status': 'Order cancelled successfully'})

    @action(detail=True, methods=['post'])
    def refund(self, request, pk=None):
        order = self.get_object()
        current = _normalize_order_status(order.status)
        if not _can_transition_order_status(current, 'Refunded'):
            return Response({'error': f'Cannot refund order with status: {order.status}'}, status=400)
        order.status = 'Refunded'
        if not order.refunded_date:
            order.refunded_date = timezone.now()
        order.status_updated_at = timezone.now()
        order.save(update_fields=['status', 'refunded_date', 'status_updated_at'])
        _record_order_status_event(order, order.status, when=order.refunded_date or order.status_updated_at)
        return Response({'status': 'Refund processed successfully'})

class MeAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]
    authentication_classes = []
    def get(self, request):
        user = request.user
        name = user.username
        address = ''
        try:
            if hasattr(user, 'customer'):
                name = user.customer.full_name or user.username
                address = user.customer.address or ''
            elif hasattr(user, 'vendor'):
                name = user.vendor.shop_name or user.username
        except Exception:
            pass
        return Response({'user_id': user.id, 'username': user.username, 'name': name, 'email': user.email, 'address': address, 'is_customer': hasattr(user, 'customer'), 'is_vendor': hasattr(user, 'vendor')})


class VendorProductViewSet(viewsets.ModelViewSet):
    serializer_class = ProductSerializer
    permission_classes = [permissions.IsAuthenticated, IsVendor]

    def get_queryset(self):
        qs = Product.objects.filter(vendor=self.request.user.vendor)
        product_id_query = self.request.query_params.get('product_id')
        if product_id_query:
            qs = qs.filter(id__icontains=product_id_query)
        return qs

    @action(detail=True, methods=['post'])
    def toggle_status(self, request, pk=None):
        product = self.get_object()
        product.is_active = not product.is_active
        product.save()
        return Response({'status': 'Product visibility updated'})

    def perform_create(self, serializer):
        serializer.save(vendor=self.request.user.vendor)


class VendorOrderViewSet(viewsets.ReadOnlyModelViewSet):
    serializer_class = OrderSerializer
    permission_classes = [permissions.IsAuthenticated, IsVendor]

    def get_queryset(self):
        return Order.objects.filter(items__product__vendor=self.request.user.vendor).distinct().order_by('-purchase_date')

    @action(detail=False, methods=['get'])
    def performance(self, request):
        vendor = request.user.vendor
        products = Product.objects.filter(vendor=vendor)
        total_sales = OrderItem.objects.filter(product__vendor=vendor).aggregate(Sum('quantity'))['quantity__sum'] or 0
        revenue = OrderItem.objects.filter(product__vendor=vendor).aggregate(total=Sum(F('quantity') * F('unit_price')))['total'] or 0
        avg_rating = Review.objects.filter(product__vendor=vendor, is_approved=True).aggregate(Avg('rating'))['rating__avg'] or 0
        return Response({'total_items_sold': total_sales, 'total_revenue': revenue,
                         'average_rating': round(avg_rating, 2), 'product_count': products.count()})

    @action(detail=True, methods=['post'])
    def ship_order(self, request, pk=None):
        order = self.get_object()
        current = _normalize_order_status(order.status)
        if not _can_transition_order_status(current, 'Shipped'):
            return Response({'error': f'Cannot ship an order with status: {order.status}'}, status=400)
        order.status = 'Shipped'
        if not order.shipped_date:
            order.shipped_date = timezone.now()
        order.status_updated_at = timezone.now()
        order.save(update_fields=['status', 'shipped_date', 'status_updated_at'])
        _record_order_status_event(order, order.status, when=order.shipped_date or order.status_updated_at)
        return Response({'status': 'Order marked as shipped'})

    @action(detail=True, methods=['post'])
    def cancel_order(self, request, pk=None):
        order = self.get_object()
        current = _normalize_order_status(order.status)
        if not _can_transition_order_status(current, 'Cancelled'):
            return Response({'error': f'Cannot cancel an order with status: {order.status}'}, status=400)
        order.status = 'Cancelled'
        if not order.cancelled_date:
            order.cancelled_date = timezone.now()
        order.status_updated_at = timezone.now()
        order.save(update_fields=['status', 'cancelled_date', 'status_updated_at'])
        _record_order_status_event(order, order.status, when=order.cancelled_date or order.status_updated_at)
        return Response({'status': 'Order cancelled'})

class CartViewSet(viewsets.ViewSet):
    permission_classes = [permissions.AllowAny]

    def _get_user(self, request):
        if request.user and request.user.is_authenticated:
            user = request.user
            CartItem.objects.filter(user__isnull=True, id=user.id).update(user=user)
            return user
        return None

    def _resolve_thumbnail_url(self, request, product):
        import os
        from django.conf import settings as djs

        thumb = getattr(product, 'thumbnail', None)
        if thumb:
            if str(thumb).startswith('/'):
                return request.build_absolute_uri(thumb)
            if str(thumb).startswith('http://') or str(thumb).startswith('https://'):
                return thumb
            return request.build_absolute_uri(f"{djs.MEDIA_URL}{product.id}/{thumb}")

        folder = os.path.join(djs.MEDIA_ROOT, str(product.id))
        if os.path.isdir(folder):
            for fname in sorted(os.listdir(folder)):
                if fname.startswith('1.'):
                    return request.build_absolute_uri(f"{djs.MEDIA_URL}{product.id}/{fname}")
        return None

    def list(self, request):
        user = self._get_user(request)
        if not user:
            return Response([], status=200)

        qs = CartItem.objects.filter(user=user).select_related('product').order_by('id')
        items = []
        for ci in qs:
            p = ci.product
            thumb_url = self._resolve_thumbnail_url(request, p) if p else None
            items.append({
                'id': str(p.id) if p else None,
                'product': str(p.id) if p else None,
                'quantity': ci.quantity,
                'product_details': {
                    'id': str(p.id) if p else None,
                    'product_name': getattr(p, 'product_name', '') if p else '',
                    'price': getattr(p, 'price', 0) if p else 0,
                    'thumbnail_url': thumb_url,
                }
            })
        return Response(items)

    def create(self, request):
        user = self._get_user(request)
        if not user:
            return Response({'error': 'Login required to add items to cart.'}, status=401)

        product_id = request.data.get('product_id') or request.data.get('product')
        quantity = int(request.data.get('quantity', 1))

        if not product_id:
            return Response({'error': 'product_id required'}, status=400)

        product = get_object_or_404(Product, id=product_id)
        cart_item, created = CartItem.objects.get_or_create(
            user=user,
            product=product,
            defaults={'quantity': quantity},
        )
        if not created:
            cart_item.quantity = cart_item.quantity + quantity
            cart_item.save(update_fields=['quantity'])

        return Response({'message': 'Cart updated'}, status=201)

    @action(detail=False, methods=['post'], url_path='set-quantity')
    def set_quantity(self, request):
        user = self._get_user(request)
        if not user:
            return Response({'error': 'Login required'}, status=401)

        product_id = request.data.get('product_id') or request.data.get('product')
        quantity = int(request.data.get('quantity', 1))

        if not product_id:
            return Response({'error': 'product_id required'}, status=400)

        if quantity <= 0:
            CartItem.objects.filter(user=user, product_id=product_id).delete()
        else:
            CartItem.objects.update_or_create(
                user=user,
                product_id=product_id,
                defaults={'quantity': quantity},
            )
        return Response({'message': 'Updated'})

    @action(detail=False, methods=['post'], url_path='remove-item')
    def remove_item(self, request):
        user = self._get_user(request)
        if not user:
            return Response({'error': 'Login required'}, status=401)

        product_id = request.data.get('product_id') or request.data.get('product')

        if not product_id:
            return Response({'error': 'product_id required'}, status=400)

        CartItem.objects.filter(user=user, product_id=product_id).delete()
        return Response({'message': 'Removed'})

    @action(detail=False, methods=['post'], url_path='remove')
    def remove(self, request):
        return self.remove_item(request)

    @action(detail=False, methods=['delete'])
    def clear(self, request):
        user = self._get_user(request)
        if not user:
            return Response({'error': 'Login required'}, status=401)
        
        CartItem.objects.filter(user=user).delete()
        return Response({'message': 'Cart cleared'})


class CategoryListView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        categories = Category.objects.values('id', 'category_name')
        return Response(list(categories))


class PhotoListView(APIView):
    permission_classes = [permissions.AllowAny]
    authentication_classes = []

    def get(self, request):
        photos = ProductPhoto.objects.values('product_id', 'image')
        return Response(list(photos))

class AdminOrdersView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        orders = Order.objects.select_related('user').prefetch_related('items__product').order_by('-purchase_date')
        result = []
        for order in orders:
            customer_name = order.user.username
            customer_email = order.user.email
            try:
                customer_name = order.user.customer.full_name or order.user.username
            except Exception:
                pass
            items = []
            for item in order.items.all():
                price = float(item.unit_price)
                items.append({
                    'productId': item.product_id,
                    'name': item.product_name or (item.product.product_name if item.product else f"Product #{item.product_id}"),
                    'quantity': item.quantity,
                    'price': price,
                    'subtotal': round(item.quantity * price, 2),
                })
            result.append({
                'id': order.po_number,
                'customerId': order.user_id,
                'customerName': customer_name,
                'customerEmail': customer_email,
                'total': float(order.total_amount),
                'status': _order_status_key(order.status),
                'available_statuses': _available_order_status_keys(order.status),
                'items': items,
                'shippingAddress': order.shipping_address,
                'date': order.purchase_date.strftime('%Y-%m-%d') if order.purchase_date else '',
                'createdAt': order.purchase_date.isoformat() if order.purchase_date else '',
                'shippedDate': order.shipped_date.isoformat() if order.shipped_date else None,
                'cancelDate': order.cancelled_date.isoformat() if order.cancelled_date else None,
                'refundDate': order.refunded_date.isoformat() if order.refunded_date else None,
            })
        return Response(result)


class AdminOrderDetailView(APIView):
    permission_classes = [permissions.AllowAny]

    def put(self, request, order_id):
        try:
            order = Order.objects.get(po_number=order_id)
        except Order.DoesNotExist:
            return Response({'error': 'Order not found'}, status=404)
        requested_status = request.data.get('status', order.status)
        current = _normalize_order_status(order.status)
        new_status = _normalize_order_status(requested_status)
        if not _can_transition_order_status(current, new_status):
            return Response({'message': 'Order updated', 'status': _order_status_key(order.status), 'available_statuses': _available_order_status_keys(order.status)})

        if new_status != current:
            order.status = new_status
            order.status_updated_at = timezone.now()
            if new_status == 'Shipped' and not order.shipped_date:
                order.shipped_date = timezone.now()
            elif new_status == 'Cancelled' and not order.cancelled_date:
                order.cancelled_date = timezone.now()
            elif new_status == 'Refunded' and not order.refunded_date:
                order.refunded_date = timezone.now()
            order.save()
            when = order.status_updated_at
            if new_status == 'Shipped':
                when = order.shipped_date or when
            elif new_status == 'Cancelled':
                when = order.cancelled_date or when
            elif new_status == 'Refunded':
                when = order.refunded_date or when
            _record_order_status_event(order, order.status, when=when)
        return Response({'message': 'Order updated', 'status': _order_status_key(order.status), 'available_statuses': _available_order_status_keys(order.status)})


class AdminCustomersView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        users = User.objects.select_related('customer').all().order_by('id')
        result = []
        for user in users:
            address = ''
            full_name = user.username
            try:
                address = user.customer.address
                full_name = user.customer.full_name or user.username
            except Exception:
                pass
            result.append({
                'id': user.id,
                'name': full_name,
                'email': user.email,
                'address': address,
                'registeredDate': user.date_joined.strftime('%Y-%m-%d') if hasattr(user, 'date_joined') else '',
            })
        return Response(result)

class AdminVendorsView(APIView):
    permission_classes = [permissions.AllowAny]
    def get(self, request):
        vendors = Vendor.objects.all().order_by('shop_name')
        return Response([{'id': v.user_id, 'shop_name': v.shop_name} for v in vendors])

class AdminProductsView(APIView):
    permission_classes = [permissions.AllowAny]

    def get(self, request):
        def resolve_thumbnail(product_id, thumb):
            if thumb:
                return thumb if thumb.startswith('/') else f'/media/{product_id}/{thumb}'
            folder = os.path.join(settings.MEDIA_ROOT, str(product_id))
            if os.path.isdir(folder):
                try:
                    for f in sorted(os.listdir(folder)):
                        if re.match(r'^1\.', f):
                            return f'/media/{product_id}/{f}'
                except: pass
            return ''

        def resolve_photos(product_id):
            folder = os.path.join(settings.MEDIA_ROOT, str(product_id))
            if not os.path.isdir(folder):
                return []
            files = []
            try:
                for f in os.listdir(folder):
                    m = re.match(r'^(\d+)\.', f)
                    if not m:
                        continue
                    try:
                        n = int(m.group(1))
                    except Exception:
                        continue
                    if n >= 2:
                        files.append((n, f))
            except Exception:
                return []
            files.sort(key=lambda t: (t[0], t[1].lower()))
            return [f'/media/{product_id}/{fn}' for _, fn in files]

        products = Product.objects.select_related('category', 'vendor').all().order_by('id')
        
        # Prefetch reviews to optimize query
        # But for admin list simplicity we can iterate (or annotate if complex)
        
        result = []
        for p in products:
            # Calculate ratings
            approved_reviews = p.reviews.filter(is_approved=1)
            review_count = approved_reviews.count()
            avg_rating = approved_reviews.aggregate(Avg('rating'))['rating__avg'] or 0
            
            result.append({
                'id': p.id,
                'product_name': p.product_name,
                'description': p.description,
                'price': p.price if p.price is not None else 0,
                'stock': p.stock if p.stock is not None else 0,
                'is_active': p.is_active,
                'category_id': p.category_id,
                'category_name': p.category.category_name if p.category else '',
                'brand': (p.vendor.shop_name if getattr(p, 'vendor', None) else ''),
                'thumbnail_url': resolve_thumbnail(p.id, p.thumbnail),
                'tags': p.tags or '',
                # Add specs
                'weight': p.weight or '',
                'dimensions': p.dimensions or '',
                'warranty': p.warranty or '',
                # Add rating stats
                'avg_rating': round(avg_rating, 1),
                'review_count': review_count,
                'reviews': review_count, # Compat
                'photos': resolve_photos(p.id),
            })
        return Response(result)

    def post(self, request):
        d = request.data
        category_id = d.get('category_id')
        if not category_id:
            return Response({'error': 'category_id is required'}, status=status.HTTP_400_BAD_REQUEST)
        try:
            category_id = int(category_id)
        except (ValueError, TypeError):
            return Response({'error': 'category_id must be an integer'}, status=status.HTTP_400_BAD_REQUEST)

        thumbnail_url = ''
        if 'thumbnail' in request.FILES:
            from django.core.files.storage import default_storage
            f = request.FILES['thumbnail']
            path = default_storage.save(f'thumbnails/{f.name}', f)
            thumbnail_url = f'/media/{path}'
        else:
            thumbnail_url = d.get('thumbnail_url', '')

        vendor_id = d.get('vendor_id')
        if not vendor_id:
            from .models import Vendor
            first_vendor = Vendor.objects.first()
            vendor_id = first_vendor.user_id if first_vendor else None
        if not vendor_id:
            return Response({'error': 'No vendor available'}, status=status.HTTP_400_BAD_REQUEST)

        status_val = d.get('status', 'active')
        is_active = 1 if status_val == 'active' else 0

        import os
        from django.conf import settings
        from django.db.models import Max

        # Generate unique ID
        max_id = Product.objects.aggregate(m=Max('id'))['m']
        try:
            new_id = str(int(max_id) + 1) if max_id else '4022'
        except (ValueError, TypeError):
            new_id = '4022'
        while Product.objects.filter(id=new_id).exists():
            new_id = str(int(new_id) + 1)

        # Save files into /media/{new_id}/
        product_folder = os.path.join(settings.MEDIA_ROOT, new_id)
        os.makedirs(product_folder, exist_ok=True)
        final_thumbnail = ''
        if 'thumbnail' in request.FILES:
            f = request.FILES['thumbnail']
            ext = os.path.splitext(f.name)[1] or '.jpg'
            dest = os.path.join(product_folder, f'1{ext}')
            with open(dest, 'wb') as out:
                for chunk in f.chunks(): out.write(chunk)
            final_thumbnail = f'1{ext}'
        else:
            final_thumbnail = thumbnail_url

        next_num = 2
        for img_file in request.FILES.getlist('images'):
            ext = os.path.splitext(img_file.name)[1] or '.jpg'
            dest = os.path.join(product_folder, f'{next_num}{ext}')
            with open(dest, 'wb') as out:
                for chunk in img_file.chunks(): out.write(chunk)
            next_num += 1

        product = Product.objects.create(
            id=new_id,
            product_name=d.get('product_name', ''),
            description=d.get('description', ''),
            price=float(d.get('price', 0)),
            stock=int(d.get('stock', 0)),
            is_active=is_active,
            category_id=category_id,
            thumbnail=final_thumbnail,
            tags=d.get('tags', ''),
            vendor_id=int(vendor_id),
        )
        return Response({'id': product.id, 'product_name': product.product_name}, status=status.HTTP_201_CREATED)


class AdminProductDetailView(APIView):
    permission_classes = [permissions.AllowAny]

    def _apply_updates(self, product, d, files):
        import os, re
        import json
        from urllib.parse import urlparse
        from django.conf import settings

        if 'product_name' in d: product.product_name = d['product_name']
        if 'description' in d: product.description = d['description']
        if 'price' in d: product.price = float(d['price'])
        if 'stock' in d:
            try: product.stock = int(d['stock'])
            except (ValueError, TypeError): pass
        if 'category_id' in d: product.category_id = int(d['category_id'])
        if 'vendor_id' in d:
            try: product.vendor_id = int(d['vendor_id'])
            except (ValueError, TypeError): pass
        if 'tags' in d: product.tags = d['tags']
        if 'weight' in d: product.weight = d.get('weight')
        if 'dimensions' in d: product.dimensions = d.get('dimensions')
        if 'warranty' in d: product.warranty = d.get('warranty')
        if 'status' in d:
            product.is_active = 1 if d.get('status') == 'active' else 0
        elif 'is_active' in d:
            product.is_active = d['is_active']

        product_folder = os.path.join(settings.MEDIA_ROOT, str(product.id))
        os.makedirs(product_folder, exist_ok=True)

        if 'thumbnail' in files:
            f = files['thumbnail']
            ext = os.path.splitext(f.name)[1] or '.jpg'
            dest = os.path.join(product_folder, f'1{ext}')
            with open(dest, 'wb') as out:
                for chunk in f.chunks(): out.write(chunk)
            product.thumbnail = f'1{ext}'

        # Save additional images, numbered after existing
        new_images = files.getlist('images') if hasattr(files, 'getlist') else []
        if new_images:
            existing_nums = []
            for fn in os.listdir(product_folder):
                m = re.match(r'^(\d+)\.', fn)
                if m: existing_nums.append(int(m.group(1)))
            next_num = max(existing_nums, default=1) + 1
            for img_file in new_images:
                ext = os.path.splitext(img_file.name)[1] or '.jpg'
                dest = os.path.join(product_folder, f'{next_num}{ext}')
                with open(dest, 'wb') as out:
                    for chunk in img_file.chunks(): out.write(chunk)
                next_num += 1

        deleted = d.getlist('deleted_images') if hasattr(d, 'getlist') else d.get('deleted_images', [])
        if isinstance(deleted, str):
            deleted = [deleted]
        if isinstance(deleted, (list, tuple)) and len(deleted) == 1 and isinstance(deleted[0], str):
            s = deleted[0].strip()
            if s.startswith('[') and s.endswith(']'):
                try:
                    deleted = json.loads(s)
                except Exception:
                    deleted = [deleted[0]]
        for img_url in deleted or []:
            if not img_url:
                continue
            s = str(img_url)
            try:
                parsed = urlparse(s)
                if parsed.scheme and parsed.path:
                    s = parsed.path
            except Exception:
                pass
            filename = os.path.basename(s.split('?', 1)[0])
            filepath = os.path.join(product_folder, filename)
            if os.path.exists(filepath):
                os.remove(filepath)

    def _full_response(self, product):
        import os, re
        from django.conf import settings
        from django.db.models import Avg
        
        thumb = product.thumbnail or ''
        if thumb and not thumb.startswith('/'):
            thumb = f'/media/{product.id}/{thumb}'
            
        # Calculate rating stats
        approved_reviews = product.reviews.filter(is_approved=1)
        review_count = approved_reviews.count()
        avg_rating = approved_reviews.aggregate(Avg('rating'))['rating__avg'] or 0
        
        return Response({
            'id': product.id,
            'product_name': product.product_name,
            'description': product.description,
            'price': product.price if product.price is not None else 0,
            'stock': product.stock if product.stock is not None else 0,
            'is_active': product.is_active,
            'status': 'active' if product.is_active else 'inactive',
            'category_id': product.category_id,
            'brand': (product.vendor.shop_name if getattr(product, 'vendor', None) else ''),
            'tags': product.tags or '',
            'weight': product.weight or '',
            'dimensions': product.dimensions or '',
            'warranty': product.warranty or '',
            'thumbnail_url': thumb,
            # Add rating stats
            'avg_rating': round(avg_rating, 1),
            'review_count': review_count,
            'reviews': review_count # Compat
        })

    def put(self, request, product_id):
        product = get_object_or_404(Product, id=product_id)
        self._apply_updates(product, request.data, request.FILES)
        product.save()
        return self._full_response(product)

    def patch(self, request, product_id):
        product = get_object_or_404(Product, id=product_id)
        self._apply_updates(product, request.data, request.FILES)
        product.save()
        return self._full_response(product)

    def delete(self, request, product_id):
        product = get_object_or_404(Product, id=product_id)
        product.delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
