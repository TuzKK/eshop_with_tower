
from shop.models import Order
from django.db.models import Count

statuses = Order.objects.values('status').annotate(count=Count('status'))
print("Current Order Statuses:")
for s in statuses:
    print(f"Status: '{s['status']}' - Count: {s['count']}")
