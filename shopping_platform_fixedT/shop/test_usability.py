from django.test import TestCase
from django.contrib.auth.models import User
from rest_framework.test import APIClient
from rest_framework import status
from .models import Category, Product, Vendor, Customer

class UsabilityTest(TestCase):
    def setUp(self):
        self.client = APIClient()
        # Create a user
        self.user = User.objects.create_user(username='testuser', password='password123')
        # Create a vendor
        self.vendor = Vendor.objects.create(user=self.user, shop_name='Test Shop')
        # Create a category
        self.category = Category.objects.create(category_name='Electronics')
        # Create a product
        self.product = Product.objects.create(
            id='prod001',
            product_name='Test Phone',
            price=999.99,
            vendor=self.vendor,
            category=self.category,
            is_active=1
        )

    def test_product_list(self):
        """Test that we can list products"""
        response = self.client.get('/api/products/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data['results']), 1)
        self.assertEqual(response.data['results'][0]['product_name'], 'Test Phone')

    def test_product_detail(self):
        """Test that we can get product detail"""
        response = self.client.get(f'/api/products/{self.product.id}/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data['product_name'], 'Test Phone')

    def test_login(self):
        """Test that we can login"""
        response = self.client.post('/api/login/', {'username': 'testuser', 'password': 'password123'})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertIn('token', response.data)

    def test_cart_operations(self):
        """Test cart add and list operations"""
        self.client.force_authenticate(user=self.user)
        # Add product to cart
        response = self.client.post('/api/cart/', {'product_id': self.product.id, 'quantity': 2})
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        
        # List cart
        response = self.client.get('/api/cart/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(len(response.data), 1)
        self.assertEqual(response.data[0]['quantity'], 2)
        
        # Add another of the same product
        self.client.post('/api/cart/', {'product_id': self.product.id, 'quantity': 3})
        response = self.client.get('/api/cart/')
        self.assertEqual(response.data[0]['quantity'], 5)
        
        # Set exact quantity
        self.client.post('/api/cart/set-quantity/', {'product_id': self.product.id, 'quantity': 10})
        response = self.client.get('/api/cart/')
        self.assertEqual(response.data[0]['quantity'], 10)
        
        # Remove from cart (set quantity to 0)
        self.client.post('/api/cart/set-quantity/', {'product_id': self.product.id, 'quantity': 0})
        response = self.client.get('/api/cart/')
        self.assertEqual(len(response.data), 0)
        
        # Test remove action
        self.client.post('/api/cart/', {'product_id': self.product.id, 'quantity': 1})
        response = self.client.post('/api/cart/remove/', {'product_id': self.product.id})
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.get('/api/cart/')
        self.assertEqual(len(response.data), 0)
        
        # Test clear action
        self.client.post('/api/cart/', {'product_id': self.product.id, 'quantity': 1})
        response = self.client.delete('/api/cart/clear/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        response = self.client.get('/api/cart/')
        self.assertEqual(len(response.data), 0)

    def test_order_status_transitions(self):
        self.client.force_authenticate(user=self.user)
        from .models import Order, OrderItem

        order = Order.objects.create(
            po_number='PO_TEST_1',
            user=self.user,
            shipping_address='addr',
            total_amount=10.0,
            status='Pending',
        )
        OrderItem.objects.create(order=order, product=self.product, quantity=1, unit_price=10.0)

        response = self.client.post(f'/api/orders/{order.po_number}/cancel_order/')
        self.assertEqual(response.status_code, status.HTTP_200_OK)

        response = self.client.post(f'/api/orders/{order.po_number}/refund/')
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

        response = self.client.put(f'/api/admin/orders/{order.po_number}/', {'status': 'Shipped'}, format='json')
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data.get('status'), 'cancelled')
