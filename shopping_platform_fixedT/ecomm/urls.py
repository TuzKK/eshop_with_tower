from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import path, include
from shop.views import index
from django.views.generic import TemplateView

def home(request):
    return JsonResponse({"message": "Shopping Platform API is running"})

urlpatterns = [
    path('', index, name='index'),
    path('my-admin/', TemplateView.as_view(template_name='admin/index.html'), name='custom_admin'),
    path('admin/', admin.site.urls),
    path('api/', include('shop.urls')),
] + static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT) 

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)