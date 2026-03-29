from django.urls import path, include
from rest_framework.routers import DefaultRouter
from . import views

router = DefaultRouter()
router.register(r'products', views.ProductViewSet, basename='product')
router.register(r'cart', views.CartViewSet, basename='cart')
router.register(r'orders', views.CustomerOrderViewSet, basename='customer-orders')
router.register(r'vendor/products', views.VendorProductViewSet, basename='vendor-product')
router.register(r'vendor/orders', views.VendorOrderViewSet, basename='vendor-order')

urlpatterns = [
    path('register/', views.RegisterAPIView.as_view()),
    path('login/', views.LoginAPIView.as_view()),
    path('me/', views.MeAPIView.as_view()),
    path('ai-rank/', views.AIRankView.as_view()),
    path('test-log/', views.TestLogView.as_view()),
    path('categories/', views.CategoryListView.as_view()),
    path('photos/', views.PhotoListView.as_view()),
    # Nested reviews: /api/products/{product_pk}/reviews/
    path('products/<str:product_pk>/reviews/',
         views.ReviewViewSet.as_view({'get': 'list', 'post': 'create'}),
         name='product-reviews'),
    path('admin/orders/', views.AdminOrdersView.as_view()),
    path('admin/orders/<str:order_id>/', views.AdminOrderDetailView.as_view()),
    path('admin/customers/', views.AdminCustomersView.as_view()),
    path('admin/vendors/', views.AdminVendorsView.as_view()),
    path('admin/products/', views.AdminProductsView.as_view()),
    path('admin/products/<str:product_id>/', views.AdminProductDetailView.as_view()),
    path('', include(router.urls)),
]
