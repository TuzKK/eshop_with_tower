from django.db.models.signals import post_save, pre_save
from django.dispatch import receiver
from django.contrib.auth.models import User
from django.utils import timezone
from .models import Customer, Order
from django.core.mail import send_mail

@receiver(post_save, sender=User)
def create_customer_profile(sender, instance, created, **kwargs):
    # if created:
    #     Customer.objects.get_or_create(user=instance)
    pass

@receiver(pre_save, sender=Order)
def sync_order_status_dates(sender, instance, **kwargs):
    if not instance.pk:
        # New order: Set initial update timestamp
        instance.status_updated_at = timezone.now()
        return

    try:
        old_order = Order.objects.get(pk=instance.pk)
    except Order.DoesNotExist:
        return

    # If status changed, update the general timestamp
    if old_order.status != instance.status:
        instance.status_updated_at = timezone.now()

        # B.4: Track specific Shipped/Cancelled/Refunded dates
        if instance.status == 'Shipped' and not instance.shipped_date:
            instance.shipped_date = timezone.now()
        elif instance.status == 'Cancelled' and not instance.cancelled_date:
            instance.cancelled_date = timezone.now()
        elif instance.status == 'Refunded' and not instance.refunded_date:
            instance.refunded_date = timezone.now()

@receiver(post_save, sender=Order)
def restore_stock_on_cancel(sender, instance, created, **kwargs):
    # Restore stock if order is cancelled
    if not created and instance.status == 'Cancelled':
        try:
            from .models import OrderItem
            for item in OrderItem.objects.filter(order_id=instance.pk).select_related('product'):
                if item.product and item.product.stock is not None:
                    item.product.stock += item.quantity
                    item.product.save(update_fields=['stock'])
        except Exception:
            pass

@receiver(post_save, sender=Order)
def send_order_notification(sender, instance, created, **kwargs):
    if created:
        subject = f"Order Confirmation - {instance.po_number}"
        message = f"Hi {instance.user.username}, your order has been received!"
    else:
        subject = f"Order Update - {instance.po_number}"
        message = f"Your order {instance.po_number} status is now: {instance.status}"

    send_mail(subject, message, 'noreply@ecomm.com', [instance.user.email], fail_silently=True)