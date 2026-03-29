from django.contrib import admin
from .models import Product, ProductPhoto, Category, Order, OrderItem, Customer, Vendor, Review

admin.site.site_header = "Shopping Platform Admin Portal"

class PhotoInline(admin.TabularInline):
    model = ProductPhoto
    extra = 1

@admin.register(Product)
class ProductAdmin(admin.ModelAdmin):
    list_display = ('id', 'product_name', 'price', 'category', 'is_active') 
    search_fields = ('id', 'product_name', 'tags') 
    list_filter = ('category', 'is_active')
    inlines = [PhotoInline]

class OrderItemInline(admin.TabularInline):
    model = OrderItem
    readonly_fields = ('get_subtotal',)
    fields = ('product', 'quantity', 'unit_price', 'get_subtotal')
    extra = 0

    def get_subtotal(self, obj):
        if obj.quantity and obj.unit_price:
            return f"${obj.quantity * obj.unit_price:.2f}"
        return "$0.00"
    get_subtotal.short_description = 'Subtotal'

@admin.register(Order)
class OrderAdmin(admin.ModelAdmin):
    list_display = ('po_number', 'user_id', 'total_amount', 'status', 'purchase_date') 
    list_filter = ('status', 'purchase_date')
    search_fields = ('po_number', 'user__username')
    list_editable = ('status',)
    inlines = [OrderItemInline]

@admin.register(Review)
class ReviewAdmin(admin.ModelAdmin):
    list_display = ('id', 'customer_id', 'product_id', 'rating', 'comment', 'created_at', 'is_approved')
    list_editable = ('is_approved',)

admin.site.register(Category)
admin.site.register(Customer)
admin.site.register(Vendor)