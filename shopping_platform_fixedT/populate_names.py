
from shop.models import OrderItem

items = OrderItem.objects.all()
count = 0
for item in items:
    if item.product:
        item.product_name = item.product.product_name
        item.save()
        count += 1
print(f"Updated {count} OrderItems with product names.")
