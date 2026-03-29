from django.db import models
from django.contrib.auth.models import User
from django.utils import timezone

class Customer(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, primary_key=True, db_column='user_id')
    full_name = models.TextField() 
    address = models.TextField()   
    user_asin = models.CharField(max_length=50, null=True, blank=True)

    class Meta:
        db_table = 'customer'

    def __str__(self):
        return self.full_name[:50]

class Vendor(models.Model):
    user = models.OneToOneField(User, on_delete=models.CASCADE, primary_key=True, db_column='user_id')
    shop_name = models.TextField()

    class Meta:
        db_table = 'vendor'

    def __str__(self):
        return self.shop_name[:50]

class Category(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    category_name = models.TextField(db_column='categoryName', unique=True, null=True, blank=True)

    class Meta:
        db_table = 'category'
    
    def __str__(self):
        return (self.category_name[:50] + '..') if len(self.category_name) > 50 else self.category_name

class Product(models.Model):
    id = models.CharField(primary_key=True, db_column='ID', max_length=50)
    asin = models.CharField(max_length=50, null=True, blank=True)
    product_name = models.TextField()
    description = models.TextField(null=True, blank=True)
    price = models.FloatField() 
    chunk_price = models.IntegerField(null=True, blank=True)
    thumbnail = models.TextField(null=True, blank=True)
    vendor = models.ForeignKey(Vendor, on_delete=models.CASCADE, db_column='vendor_id')
    category = models.ForeignKey(Category, on_delete=models.RESTRICT, db_column='category_id')
    main_cat = models.TextField(null=True, blank=True)
    tags = models.TextField(null=True, blank=True) 
    is_active = models.IntegerField(default=1)
    stock = models.IntegerField(default=100, null=True, blank=True)
    weight = models.TextField(null=True, blank=True)
    dimensions = models.TextField(null=True, blank=True)
    warranty = models.TextField(null=True, blank=True)

    class Meta:
        db_table = 'product'

class ProductPhoto(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    product = models.ForeignKey(Product, on_delete=models.CASCADE, db_column='product_id', related_name='photos')
    image = models.TextField()

    class Meta:
        db_table = 'product_photo'

class Order(models.Model):
    po_number = models.TextField(primary_key=True) 
    user = models.ForeignKey(User, on_delete=models.CASCADE, db_column='user_id')
    purchase_date = models.DateTimeField(default=timezone.now) 
    shipping_address = models.TextField()
    total_amount = models.FloatField()
    
    status = models.CharField(max_length=20, default='Pending') 
    status_updated_at = models.DateTimeField(null=True, blank=True) 
    shipped_date = models.DateTimeField(null=True, blank=True)
    cancelled_date = models.DateTimeField(null=True, blank=True)
    refunded_date = models.DateTimeField(null=True, blank=True)

    class Meta:
        db_table = 'orders'
        ordering = ['-purchase_date'] 

    def __str__(self):
        return self.po_number 

class OrderStatusEvent(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    order = models.ForeignKey(Order, on_delete=models.CASCADE, db_column='order_id', related_name='status_events')
    status = models.CharField(max_length=20)
    changed_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'order_status_event'
        ordering = ['changed_at', 'id']

class OrderItem(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    order = models.ForeignKey(Order, on_delete=models.CASCADE, db_column='order_id', related_name='items')
    product = models.ForeignKey(Product, on_delete=models.SET_NULL, null=True, db_column='product_id')
    product_name = models.TextField(null=True, blank=True)
    quantity = models.IntegerField()
    unit_price = models.FloatField()

    class Meta:
        db_table = 'order_item'

class Review(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    product = models.ForeignKey(Product, on_delete=models.CASCADE, db_column='product_id', related_name='reviews')
    customer = models.ForeignKey(Customer, on_delete=models.CASCADE, db_column='customer_id')
    rating = models.IntegerField() 
    comment = models.TextField(null=True, blank=True)
    created_at = models.DateTimeField(default=timezone.now)
    is_approved = models.IntegerField(default=0) 
    is_followup = models.IntegerField(default=0)
    parent_review = models.ForeignKey('self', null=True, blank=True, on_delete=models.SET_NULL, related_name='followups')
    followup_note = models.TextField(null=True, blank=True)

    class Meta:
        db_table = 'reviews'
        ordering = ['-created_at', '-id']

class CartItem(models.Model):
    id = models.AutoField(primary_key=True, db_column='ID')
    user = models.ForeignKey(User, on_delete=models.CASCADE, null=True)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, db_column='product_id')
    quantity = models.IntegerField()
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        db_table = 'cart_item'
