function addToCart(productId) {
    if (!appState.currentUser) {
        alert('Please login first!');
        if (window.showLoginModal) showLoginModal();
        return;
    }
    const product = appState.products.find(p => String(p.id) === String(productId));
    if (!product) return;
    if (product.status !== 'active') {
        alert('This product is currently unavailable!');
        return;
    }

    // POST to server first, then sync — avoids double-quantity from optimistic + sync
    fetch('/api/cart/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ product_id: productId, quantity: 1 })
    })
    .then(async response => {
        if (response.status === 401) {
            alert('Your session has expired or you are not logged in. Please login to manage your cart.');
            if (window.showLoginModal) window.showLoginModal();
            return;
        }
        if (!response.ok) {
            const err = await response.json().catch(() => ({}));
            throw new Error(err.error || 'Server error');
        }
        // Sync cart from server — single source of truth
        if (window.syncCartWithServer) await window.syncCartWithServer();
        if (window.showNotification) showNotification(`${product.name} added to cart!`, 'success');
    })
    .catch(err => {
        console.error('Failed to add to cart:', err);
        if (err.message !== 'Server error') {
            alert('Failed to add to cart: ' + err.message);
        }
    });
}

// Add to cart from product detail modal
function addToCartFromDetail() {
    if (!appState.currentUser) {
        alert('Please login first!');
        if (typeof window.showLoginModal === 'function') window.showLoginModal();
        return;
    }
    if (!appState.currentProductDetail) return;
    
    const quantityInput = document.getElementById('detail-quantity');
    if (!quantityInput) return;
    
    const quantity = parseInt(quantityInput.value);
    const productId = appState.currentProductDetail.id;
    
    if (quantity < 1) {
        alert('Quantity must be at least 1');
        return;
    }
    
    const product = appState.products.find(p => String(p.id) === String(productId));
    if (!product) return;
    
    // Check stock
    const detailStock = product.stock !== null && product.stock !== undefined ? product.stock : Infinity;
    if (quantity > detailStock) {
        alert(`Only ${product.stock} items available in stock!`);
        return;
    }
    
    // Check if product is active
    if (product.status !== 'active') {
        alert('This product is not available!');
        return;
    }
    
    const existingItem = appState.cart.find(item => item.productId === productId);
    
    if (existingItem) {
        const newTotal = existingItem.quantity + quantity;

        const oldQuantity = existingItem.quantity;
        existingItem.quantity = newTotal;
        // Use /api/cart/update/ to set exact quantity
        fetch('/api/cart/set-quantity/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_id: productId, quantity: newTotal })
        }).then(async r => {
            if (!r.ok) throw new Error('update failed');
            if (window.syncCartWithServer) await window.syncCartWithServer();
        }).catch(err => {
            console.error('Failed to update cart:', err);
            existingItem.quantity = oldQuantity;
            if (window.updateCartDisplay) updateCartDisplay();
            if (window.updateUI) updateUI();
        });
    } else {
        const newItem = {
            productId,
            quantity: quantity,
            price: product.price,
            name: product.name,
            image: product.image || product.thumbnail || product.images?.[0]
        };
        
        appState.cart.push(newItem);
        
        fetch('/api/cart/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_id: productId, quantity: quantity })
        }).catch(err => {
            console.error('Failed to add to cart on server:', err);
            appState.cart = appState.cart.filter(item => item !== newItem);
            updateUI();
            alert('Failed to update cart on server');
        });
    }
    
    saveStateToStorage();
    updateUI();
    
    const productDetailModal = document.getElementById('product-detail-modal');
    if (productDetailModal) {
        productDetailModal.style.display = 'none';
    }
    
    showNotification(`${quantity} × ${product.name} added to cart!`, 'success');
}

// Update cart display
function updateCartDisplay() {
    const cartItemsContainer = document.getElementById('cart-items');
    const cartTotalElement = elements.cartTotal;
    
    if (!cartItemsContainer || !cartTotalElement) {
        console.error('Cart display elements not found');
        return;
    }
    
    if (appState.cart.length === 0) {
        cartItemsContainer.innerHTML = '<p class="empty-cart">Your cart is empty</p>';
        cartTotalElement.textContent = '$0.00';
        return;
    }
    
    cartItemsContainer.innerHTML = '';
    let total = 0;
    
    appState.cart.forEach(item => {
        const itemTotal = item.price * item.quantity;
        total += itemTotal;
        
        const cartItem = document.createElement('div');
        cartItem.className = 'cart-item';
        cartItem.innerHTML = `
            <img src="${item.image || 'https://via.placeholder.com/60/e0e0e0/969696?text=No+Image'}" alt="${item.name}" class="cart-item-img">
            <div class="cart-item-info">
                <div class="cart-item-name">${item.name}</div>
                <div class="cart-item-price">$${item.price.toFixed(2)} × ${item.quantity}</div>
            </div>
            <div class="cart-item-controls">
                <button class="quantity-btn decrease-btn" data-id="${item.productId}">-</button>
                <input type="number" class="quantity-input" value="${item.quantity}" min="1" data-id="${item.productId}">
                <button class="quantity-btn increase-btn" data-id="${item.productId}">+</button>
                <button class="remove-btn" data-id="${item.productId}"><i class="fas fa-trash"></i></button>
            </div>
        `;
        
        cartItemsContainer.appendChild(cartItem);
        
        // Add event listeners
        cartItem.querySelector('.decrease-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            updateQuantity(item.productId, -1);
        });
        cartItem.querySelector('.increase-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            updateQuantity(item.productId, 1);
        });
        cartItem.querySelector('.quantity-input').addEventListener('change', (e) => {
            e.stopPropagation();
            const newQuantity = parseInt(e.target.value);
            if (!isNaN(newQuantity) && newQuantity > 0) {
                updateQuantity(item.productId, newQuantity - item.quantity);
            }
        });
        cartItem.querySelector('.remove-btn').addEventListener('click', (e) => {
            e.stopPropagation();
            removeFromCart(item.productId);
        });
        
        cartItem.addEventListener('click', (e) => {
            if (e.target.closest('.cart-item-controls')) return;
            const productId = item.productId;
            if (window.showProductDetail) window.showProductDetail(productId);
        });
    });
    
    cartTotalElement.textContent = `$${total.toFixed(2)}`;
}

// Update product quantity
function updateQuantity(productId, delta) {
    const item = appState.cart.find(item => item.productId === productId);
    if (!item) return;
    
    const product = appState.products.find(p => String(p.id) === String(productId));
    const newQuantity = item.quantity + delta;
    
    if (newQuantity < 1) {
        removeFromCart(productId);
    } else if (product && product.stock !== null && product.stock !== undefined && newQuantity > product.stock) {
        alert(`Only ${product.stock} items available in stock!`);
    } else {
        const oldQuantity = item.quantity;
        item.quantity = newQuantity;
        
        saveStateToStorage();
        updateCartDisplay();
        updateUI();
        
        // Use /api/cart/update/ to set exact quantity
        if (appState.currentUser) {
            fetch('/api/cart/set-quantity/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ product_id: productId, quantity: newQuantity })
            }).catch(err => {
                console.error('Failed to update quantity on server:', err);
                item.quantity = oldQuantity;
                saveStateToStorage();
                updateCartDisplay();
                updateUI();
            });
        }
    }
}

// Remove product from cart
function removeFromCart(productId) {
    // Optimistic update
    const itemToRemove = appState.cart.find(item => item.productId === productId);
    appState.cart = appState.cart.filter(item => item.productId !== productId);
    
    saveStateToStorage();
    updateCartDisplay();
    updateUI();
    showNotification('Item removed from cart', 'info');
    
    // Use /api/cart/remove/ to delete item
    if (appState.currentUser && itemToRemove) {
        fetch('/api/cart/remove-item/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ product_id: itemToRemove.productId })
        }).catch(err => {
            console.error('Failed to remove from cart on server:', err);
            appState.cart.push(itemToRemove);
            saveStateToStorage();
            updateCartDisplay();
            updateUI();
        });
    }
}

// Checkout
async function checkout() {
    if (!appState.currentUser) {
        alert('Please login first!');
        showLoginModal();
        return;
    }
    
    if (appState.cart.length === 0) {
        alert('Your cart is empty!');
        return;
    }
    
    // Check stock availability
    for (const cartItem of appState.cart) {
        const product = appState.products.find(p => String(p.id) === String(cartItem.productId));
        if (!product) continue;
        
        const availableStock = product.stock !== null && product.stock !== undefined ? product.stock : Infinity;
        if (cartItem.quantity > availableStock) {
            alert(`Insufficient stock for ${product.name}! Only ${product.stock} available.`);
            return;
        }
    }
    
    // Calculate total
    const orderTotal = appState.cart.reduce((total, item) => total + (item.price * item.quantity), 0);
    const createdAt = new Date().toISOString();
    
    // Generate PO number: Backend will handle this
    // const timestamp = Date.now().toString();
    // const poNumber = 'PO5' + timestamp.slice(-6) + Math.floor(Math.random() * 1000).toString().padStart(3, '0');
    const poNumber = null;

    // Get shipping address from user profile (fetched at login)
    let shippingAddress = appState.currentUser.address || '';
    if (!shippingAddress) {
        try {
            const meResp = await fetch('/api/me/');
            if (meResp.ok) {
                const me = await meResp.json();
                shippingAddress = me.address || '';
                appState.currentUser.address = shippingAddress;
                try { saveStateToStorage(); } catch (e) {}
            }
        } catch (e) {}
    }
    // Sanitize placeholder values
    const addr = String(shippingAddress || '').trim().toLowerCase();
    if (!addr || addr === 'no address on file' || addr === 'n/a' || addr === 'undefined' || addr === 'null') {
        shippingAddress = '';
    }

    // Prepare order data matching Django backend fields exactly
    const orderData = {
        // po_number: poNumber, // Let backend generate it
        shipping_address: shippingAddress,
        total_amount: orderTotal,
        items: appState.cart.map(item => ({
            product: item.productId,       // backend expects product ID
            quantity: item.quantity,
            unit_price: item.price
        }))
    };
    
    try {
        const postResponse = await fetch('/api/orders/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(orderData)
        });

        const result = await postResponse.json();

        if (postResponse.ok) {
            const orderId = result.po_number;

            // Create local order object for UI — map to frontend shape
            const newOrder = mapApiOrderToLocal(result, appState.currentUser);
            
            appState.orders.unshift(newOrder); // newest first
            appState.cart = [];
            
            saveStateToStorage();
            updateCartDisplay();
            updateUI();
            
            toggleCartSidebar();
            showNotification(`Order ${orderId} placed successfully!`, 'success');
        } else {
            const errMsg = result.detail || result.error || JSON.stringify(result);
            alert(`Order creation failed: ${errMsg}`);
        }
    } catch (error) {
        console.error('Error during checkout:', error);
        alert('Failed to process order. Please try again.');
    }
}

// Map API order object to local frontend shape
function mapApiOrderToLocal(apiOrder, currentUser) {
    return {
        id: apiOrder.po_number,
        po_number: apiOrder.po_number,
        date: apiOrder.purchase_date || new Date().toISOString(),
        createdAt: apiOrder.purchase_date || new Date().toISOString(),
        userId: apiOrder.user,
        customerName: currentUser ? currentUser.name : '',
        total: parseFloat(apiOrder.total_amount) || 0,
        total_amount: parseFloat(apiOrder.total_amount) || 0,
        status: (apiOrder.status || 'Pending').toLowerCase(),
        shippingAddress: apiOrder.shipping_address || '',
        shipping_address: apiOrder.shipping_address || '',
        shippedDate: apiOrder.shipped_date || null,
        cancelledDate: apiOrder.cancelled_date || null,
        items: (apiOrder.items || []).map(item => ({
            productId: item.product,
            product: item.product,
            name: item.product_name || 'Product',
            quantity: item.quantity,
            price: parseFloat(item.unit_price) || 0,
            unit_price: parseFloat(item.unit_price) || 0,
            subtotal: parseFloat(item.subtotal) || 0
        }))
    };
}

// Show product detail - FIXED: Safe DOM operations
function showProductDetail(productId) {
    const product = appState.products.find(p => String(p.id) === String(productId));
    if (!product) {
        console.error('Product not found:', productId);
        return;
    }
    
    appState.currentProductDetail = product;
    galleryState.currentProductForGallery = product;
    
    // Get all DOM elements safely
    const elementsToUpdate = {
        'modal-product-name': product.name,
        'modal-product-description': product.description || 'No description available',
        'modal-product-category': product.category || 'Uncategorized',
        'modal-product-brand': product.brand || 'N/A'
    };
    
    // Update each element safely
    Object.entries(elementsToUpdate).forEach(([id, value]) => {
        const element = document.getElementById(id);
        if (element) {
            element.textContent = value;
        }
    });
    
    // If brand is missing, fetch product detail from API to populate it
    if (!product.brand) {
        fetch(`/api/products/${product.id}/`)
            .then(r => r.ok ? r.json() : null)
            .then(data => {
                if (data && data.brand) {
                    product.brand = data.brand;
                    const brandEl = document.getElementById('modal-product-brand');
                    if (brandEl) brandEl.textContent = product.brand;
                }
            })
            .catch(() => {});
    }
    
    // Update price with discount handling
    const priceElement = document.getElementById('modal-product-price');
    const discountBadge = document.getElementById('modal-product-discount');
    
    if (priceElement) {
        if (product.discount > 0) {
            const discountedPrice = product.price * (1 - product.discount / 100);
            priceElement.innerHTML = `
                <span style="color: #dc3545; text-decoration: line-through;">$${product.price.toFixed(2)}</span>
                <span style="color: #4a6cf7;"> $${discountedPrice.toFixed(2)}</span>
            `;
            
            if (discountBadge) {
                discountBadge.textContent = `-${product.discount}%`;
                discountBadge.style.display = 'inline-block';
            }
        } else {
            priceElement.textContent = `$${product.price.toFixed(2)}`;
            if (discountBadge) {
                discountBadge.style.display = 'none';
            }
        }
    }
    
    // Update brand if element exists
    const brandElement = document.getElementById('modal-product-brand');
    if (brandElement) {
        brandElement.textContent = product.brand || 'N/A';
    }
    
    // Update rating
    const ratingElement = document.getElementById('modal-product-rating');
    if (ratingElement) {
        const rating = product.avg_rating || product.rating || 0;
        const fullStars = Math.floor(rating);
        const hasHalf = (rating - fullStars) >= 0.5;
        let starsHtml = '';
        for (let i = 0; i < 5; i++) {
            if (i < fullStars) starsHtml += '<i class="fas fa-star" style="color:#f5a623"></i>';
            else if (i === fullStars && hasHalf) starsHtml += '<i class="fas fa-star-half-alt" style="color:#f5a623"></i>';
            else starsHtml += '<i class="far fa-star" style="color:#ccc"></i>';
        }
        ratingElement.innerHTML = starsHtml;
    }
    
    // Update review count if element exists
    const reviewCount = document.getElementById('modal-product-reviews');
    if (reviewCount) {
        const count = product.review_count || (Array.isArray(product.reviews) ? product.reviews.length : 0);
        reviewCount.textContent = `(${count} review${count !== 1 ? 's' : ''})`;
    }
    
    // Update stock status
    const stockElement = document.getElementById('modal-product-stock');
    if (stockElement) {
        if (product.stock === 0) {
            stockElement.textContent = 'Out of stock';
            stockElement.className = 'stock-status out-of-stock';
        } else {
            stockElement.textContent = 'In stock';
            stockElement.className = 'stock-status in-stock';
        }
    }
    
    // Update tags if element exists
    const tagsElement = document.getElementById('modal-product-tags');
    if (tagsElement && product.tags && Array.isArray(product.tags)) {
        tagsElement.innerHTML = product.tags.map(tag => 
            `<span class="product-tag">${tag}</span>`
        ).join('');
    } else if (tagsElement) {
        tagsElement.innerHTML = '';
    }
    
    // Update product images
    galleryState.productImages = product.images || [product.image || product.thumbnail];
    if (galleryState.productImages.length === 0) {
        galleryState.productImages = ['https://via.placeholder.com/400x400/e0e0e0/969696?text=No+Image'];
    }
    galleryState.currentImageIndex = 0;
    
    // Update gallery
    updateProductGallery();
    
    // Handle video section if it exists
    const videoSection = document.getElementById('video-section');
    if (videoSection) {
        if (product.video) {
            videoSection.style.display = 'block';
            const videoElement = document.getElementById('product-video');
            if (videoElement) {
                videoElement.querySelector('source').src = product.video.url;
                videoElement.load();
            }
        } else {
            videoSection.style.display = 'none';
        }
    }
    
    // Update quantity input
    const quantityInput = document.getElementById('detail-quantity');
    if (quantityInput) {
        quantityInput.value = 1;
        quantityInput.max = (product.stock === null || product.stock === 999) ? 99 : product.stock;
    }
    
    // Load detailed information and related products
    loadProductTabs(product);
    loadRelatedProducts(product);
    
    // Show modal
    const productDetailModal = document.getElementById('product-detail-modal');
    if (productDetailModal) {
        productDetailModal.style.display = 'flex';
    } else {
        console.error('Product detail modal not found');
    }
}

// Helper to check if file is video
function isGalleryVideo(src) {
    if (!src) return false;
    const cleanSrc = src.split('?')[0].toLowerCase();
    return cleanSrc.match(/\.(mp4|webm|mov|ogg|avi|wmv|m4v|mkv)$/);
}

// Update product gallery safely
function updateProductGallery() {
    if (!galleryState.currentProductForGallery) return;
    
    const mainImage = document.getElementById('modal-main-image');
    const imageCounter = document.getElementById('image-counter');
    const thumbnailGallery = document.getElementById('thumbnail-gallery');
    const mainImageContainer = document.querySelector('.main-image-container');
    
    // Check if elements exist
    if (!mainImage || !imageCounter || !thumbnailGallery || !mainImageContainer) {
        console.warn('Gallery elements not found');
        return;
    }
    
    const currentMedia = galleryState.productImages[galleryState.currentImageIndex];
    
    // Handle Main Media Display
    let currentVideo = document.getElementById('modal-main-video');
    
    if (currentMedia) {
        if (isGalleryVideo(currentMedia)) {
            // Show video, hide image
            mainImage.style.display = 'none';
            
            if (!currentVideo) {
                currentVideo = document.createElement('video');
                currentVideo.id = 'modal-main-video';
                currentVideo.className = 'main-image'; // Reuse style
                currentVideo.controls = true;
                currentVideo.autoplay = true;
                currentVideo.muted = true;
                currentVideo.loop = true;
                currentVideo.playsInline = true;
                currentVideo.style.objectFit = 'contain';
                currentVideo.style.maxHeight = '400px';
                currentVideo.style.width = '100%';
                
                // Insert before navigation buttons to keep layout
                mainImageContainer.insertBefore(currentVideo, mainImage.nextSibling);
            } else {
                currentVideo.style.display = 'block';
            }
            
            currentVideo.src = currentMedia;
            currentVideo.onerror = function() {
                // Fallback UI for video error
                console.error('Video load failed:', currentMedia);
            };
        } else {
            // Show image, hide video
            if (currentVideo) {
                currentVideo.style.display = 'none';
                currentVideo.pause();
                currentVideo.src = '';
            }
            mainImage.style.display = 'block';
            mainImage.src = currentMedia;
            mainImage.alt = `${galleryState.currentProductForGallery.name} - Image ${galleryState.currentImageIndex + 1}`;
        }
    }
    
    // Update counter
    imageCounter.textContent = `${galleryState.currentImageIndex + 1} / ${galleryState.productImages.length}`;
    
    // Update thumbnail gallery
    thumbnailGallery.innerHTML = '';
    
    galleryState.productImages.forEach((imageUrl, index) => {
        const thumbnailItem = document.createElement('div');
        thumbnailItem.className = `thumbnail-item ${index === galleryState.currentImageIndex ? 'active' : ''}`;
        thumbnailItem.dataset.index = index;
        
        // Check if item is video
        if (isGalleryVideo(imageUrl)) {
            const videoThumb = document.createElement('video');
            videoThumb.src = imageUrl;
            videoThumb.style.width = '100%';
            videoThumb.style.height = '100%';
            videoThumb.style.objectFit = 'cover';
            videoThumb.muted = true;
            // Add play icon overlay
            const playIcon = document.createElement('div');
            playIcon.innerHTML = '<i class="fas fa-play"></i>';
            playIcon.style.position = 'absolute';
            playIcon.style.top = '50%';
            playIcon.style.left = '50%';
            playIcon.style.transform = 'translate(-50%, -50%)';
            playIcon.style.color = 'white';
            playIcon.style.textShadow = '0 0 4px rgba(0,0,0,0.5)';
            
            thumbnailItem.appendChild(videoThumb);
            thumbnailItem.appendChild(playIcon);
        } else {
            const img = document.createElement('img');
            img.src = imageUrl;
            img.alt = `${galleryState.currentProductForGallery.name} - Thumbnail ${index + 1}`;
            img.loading = 'lazy';
            
            // Handle image error
            img.onerror = function() {
                this.src = 'https://via.placeholder.com/80/e0e0e0/969696?text=Image+Error';
            };
            
            thumbnailItem.appendChild(img);
        }
        
        // Click thumbnail to switch main image
        thumbnailItem.addEventListener('click', function(e) {
            e.preventDefault();
            e.stopPropagation();
            const clickedIndex = parseInt(this.dataset.index);
            galleryState.currentImageIndex = clickedIndex;
            updateProductGallery();
        });
        
        thumbnailGallery.appendChild(thumbnailItem);
    });
    
    // Show/hide navigation buttons
    const prevBtn = document.getElementById('prev-image');
    const nextBtn = document.getElementById('next-image');
    
    if (prevBtn && nextBtn) {
        if (galleryState.productImages.length <= 1) {
            prevBtn.style.display = 'none';
            nextBtn.style.display = 'none';
        } else {
            prevBtn.style.display = 'flex';
            nextBtn.style.display = 'flex';
            // Attach navigation handlers
            prevBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                if (galleryState.currentImageIndex > 0) {
                    galleryState.currentImageIndex -= 1;
                } else {
                    galleryState.currentImageIndex = galleryState.productImages.length - 1;
                }
                updateProductGallery();
            };
            nextBtn.onclick = function(e) {
                e.preventDefault();
                e.stopPropagation();
                if (galleryState.currentImageIndex < galleryState.productImages.length - 1) {
                    galleryState.currentImageIndex += 1;
                } else {
                    galleryState.currentImageIndex = 0;
                }
                updateProductGallery();
            };
        }
    }
}

// Expose key cart functions so other modules (main.js, orders.js) can call them
window.addToCart = addToCart;
window.addToCartFromDetail = addToCartFromDetail;
window.updateCartDisplay = updateCartDisplay;
window.showProductDetail = showProductDetail;
window.checkout = checkout;

// Load product tabs safely
function loadProductTabs(product) {
    // Description tab
    const descriptionTab = document.getElementById('tab-description');
    if (descriptionTab) {
        descriptionTab.innerHTML = product.detailedDescription || 
            `<p>${product.description || 'No detailed description available.'}</p>`;
    }
    
    // Specifications tab removed
    
    // Details tab
    const detailsTab = document.getElementById('tab-details');
    if (detailsTab) {
        const details = [];
        
        if (product.weight) details.push(`<p><strong>Weight:</strong> ${product.weight}</p>`);
        if (product.dimensions) details.push(`<p><strong>Dimensions:</strong> ${product.dimensions}</p>`);
        if (product.warranty) details.push(`<p><strong>Warranty:</strong> ${product.warranty}</p>`);
        if (product.isFeatured) details.push('<p><strong>Featured Product</strong></p>');
        
        detailsTab.innerHTML = details.length > 0 ? details.join('') : 
            '<p>No additional details available.</p>';
    }
    
    // Reviews tab
    const reviewsList = document.getElementById('reviews-list');
    const msgDiv = document.getElementById('review-message');
    if (msgDiv) {
        msgDiv.textContent = '';
    }
    if (reviewsList) {
        const reviews = Array.isArray(product.reviews) ? product.reviews : [];
        if (reviews.length === 0) {
            reviewsList.innerHTML = '<p style="color:#888;padding:1rem 0">No reviews yet for this product.</p>';
        } else {
            const reviewById = {};
            reviews.forEach(r => { if (r && r.id != null) reviewById[String(r.id)] = r; });

            const childrenByParent = {};
            reviews.forEach(r => {
                const pid = r && (r.parent_review_id != null ? String(r.parent_review_id) : null);
                if (pid) {
                    if (!childrenByParent[pid]) childrenByParent[pid] = [];
                    childrenByParent[pid].push(r);
                }
            });

            const topLevel = reviews.filter(r => !(r && r.parent_review_id != null));
            const dateValue = (r) => {
                if (!r) return '';
                if (r.created_date) return String(r.created_date);
                if (r.created_at) return String(r.created_at).slice(0, 10);
                return '';
            };
            const renderOne = (r, indentPx) => {
                const ratingNum = (r && r.rating != null) ? parseInt(r.rating) : null;
                const stars = ratingNum == null || isNaN(ratingNum) ? '' : ('★'.repeat(ratingNum) + '☆'.repeat(5 - ratingNum));
                const dt = dateValue(r);
                const followNote = r && r.followup_note ? String(r.followup_note) : '';
                const noteHtml = followNote ? `<div style="margin:0.2rem 0 0;color:#888;font-size:0.9rem">${followNote}</div>` : '';
                const starsHtml = stars ? `<span style="color:#f5a623">${stars}</span>` : '';
                const dateLine = dt ? `<div style="margin:0.2rem 0 0;color:#888;font-size:0.85rem">${dt}</div>` : '';
                return `<div style="border-bottom:1px solid #eee;padding:0.8rem 0;margin-left:${indentPx}px">
                    <div style="display:flex;justify-content:space-between;align-items:flex-start">
                        <div>
                            <strong>${r.customer_name || 'Customer'}</strong>
                            ${dateLine}
                            ${noteHtml}
                        </div>
                        ${starsHtml}
                    </div>
                    <p style="margin:0.4rem 0 0;color:#444">${r.comment || ''}</p>
                </div>`;
            };

            const htmlParts = [];
            topLevel.forEach(r => {
                htmlParts.push(renderOne(r, 0));
                const children = childrenByParent[String(r.id)] || [];
                children.sort((a, b) => {
                    const da = (a && a.created_at) ? new Date(a.created_at).getTime() : 0;
                    const db = (b && b.created_at) ? new Date(b.created_at).getTime() : 0;
                    return da - db;
                });
                children.forEach(c => htmlParts.push(renderOne(c, 18)));
            });

            reviewsList.innerHTML = htmlParts.join('');
        }
    }
    
    // Setup review form handling
    const reviewForm = document.getElementById('review-form');
    if (reviewForm) {
        reviewForm.onsubmit = async (e) => {
            e.preventDefault();
            const rating = document.getElementById('review-rating').value;
            const comment = document.getElementById('review-comment').value;
            const msgDiv = document.getElementById('review-message');
            
            if (!localStorage.getItem('token')) {
                msgDiv.style.color = 'red';
                msgDiv.textContent = 'Please log in to submit a review.';
                if (window.showLoginModal) window.showLoginModal();
                return;
            }
            
            try {
                const response = await fetch(`/api/products/${product.id}/reviews/`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'Authorization': `Token ${localStorage.getItem('token')}`
                    },
                    body: JSON.stringify({ rating: parseInt(rating), comment })
                });
                
                if (response.ok) {
                    const newReview = await response.json();
                    reviewForm.reset();
                    
                    // Add new review to local state
                    if (!Array.isArray(product.reviews)) {
                        product.reviews = [];
                    }

                    const submittedRating = parseInt(rating);
                    if (newReview && newReview.is_followup && newReview.parent_review_id != null) {
                        const parentId = String(newReview.parent_review_id);
                        const parent = product.reviews.find(r => r && String(r.id) === parentId);
                        if (parent && !isNaN(submittedRating)) {
                            parent.rating = submittedRating;
                        }
                        newReview.rating = null;
                    }

                    product.reviews.unshift(newReview); // Add to top
                    
                    // Update stats
                    product.review_count = product.reviews.length;
                    const ratingHolders = product.reviews.filter(r => r && r.rating != null && !isNaN(parseInt(r.rating)));
                    const totalRating = ratingHolders.reduce((sum, r) => sum + parseInt(r.rating), 0);
                    product.avg_rating = ratingHolders.length ? (totalRating / ratingHolders.length) : 0;
                    
                    // Re-render tabs immediately
                    loadProductTabs(product);
                    
                    // Update star rating in DOM
                    const ratingElement = document.getElementById('modal-product-rating');
                    if (ratingElement) {
                        const rating = product.avg_rating || 0;
                        const fullStars = Math.floor(rating);
                        const hasHalf = (rating - fullStars) >= 0.5;
                        let starsHtml = '';
                        for (let i = 0; i < 5; i++) {
                            if (i < fullStars) starsHtml += '<i class="fas fa-star" style="color:#f5a623"></i>';
                            else if (i === fullStars && hasHalf) starsHtml += '<i class="fas fa-star-half-alt" style="color:#f5a623"></i>';
                            else starsHtml += '<i class="far fa-star" style="color:#ccc"></i>';
                        }
                        ratingElement.innerHTML = starsHtml;
                    }
                    
                    // Update review count in DOM
                    const reviewCountEl = document.getElementById('modal-product-reviews');
                    if (reviewCountEl) {
                        const count = product.review_count;
                        reviewCountEl.textContent = `(${count} review${count !== 1 ? 's' : ''})`;
                    }
                    
                    // Display success message
                    const updatedMsgDiv = document.getElementById('review-message');
                    if (updatedMsgDiv) {
                        updatedMsgDiv.style.color = 'green';
                        updatedMsgDiv.textContent = 'Review submitted successfully!';
                        setTimeout(() => {
                            updatedMsgDiv.textContent = '';
                        }, 3000);
                    }
                    
                } else {
                    let data = null;
                    try {
                        data = await response.json();
                    } catch (e) {}
                    let text = '';
                    if (!data) {
                        try {
                            text = await response.text();
                        } catch (e) {}
                    }
                    msgDiv.style.color = 'red';
                    msgDiv.textContent =
                        (data && (data.detail || (data.non_field_errors && data.non_field_errors[0]) || (data.rating && data.rating[0]) || (data.comment && data.comment[0]))) ||
                        (text ? text.slice(0, 200) : '') ||
                        `Failed to submit review. (HTTP ${response.status})`;
                }
            } catch (err) {
                msgDiv.style.color = 'red';
                msgDiv.textContent = (err && err.message) ? err.message : 'An error occurred while submitting.';
            }
        };
    }

    // Setup tab switching
    setupInfoTabs();
}

// Load related products safely
function loadRelatedProducts(currentProduct) {
    const relatedContainer = document.getElementById('related-products');
    if (!relatedContainer) return;
    
    // Find related products (same category or shared tags)
    const relatedProducts = appState.products.filter(product => 
        product.id !== currentProduct.id &&
        product.status === 'active' &&
        (product.category === currentProduct.category ||
         (product.tags && currentProduct.tags && 
          product.tags.some(tag => currentProduct.tags.includes(tag))))
    ).slice(0, 4); // Show up to 4 related products
    
    if (relatedProducts.length === 0) {
        relatedContainer.innerHTML = '<p>No related products found.</p>';
        return;
    }
    
    relatedContainer.innerHTML = relatedProducts.map(product => `
        <div class="related-product" data-id="${product.id}">
            <img src="${product.thumbnail || product.images?.[0] || 'https://via.placeholder.com/150/e0e0e0/969696?text=No+Image'}" 
                 alt="${product.name}">
            <div class="related-product-info">
                <div class="related-product-name">${product.name}</div>
                <div class="related-product-price">$${product.price.toFixed(2)}</div>
            </div>
        </div>
    `).join('');
    
    // Add click events to related products
    relatedContainer.querySelectorAll('.related-product').forEach(item => {
        item.addEventListener('click', () => {
            const productId = item.dataset.id;
            if (!isNaN(productId)) {
                showProductDetail(productId);
            }
        });
    });
}

// Format specification keys for display
function formatSpecKey(key) {
    return key
        .replace(/([A-Z])/g, ' $1')
        .replace(/^./, str => str.toUpperCase())
        .replace(/Ram/i, 'RAM')
        .replace(/Gpu/i, 'GPU')
        .replace(/Cpu/i, 'CPU')
        .replace(/Ssd/i, 'SSD')
        .replace(/Hdd/i, 'HDD');
}

// Setup info tabs safely
function setupInfoTabs() {
    const tabs = document.querySelectorAll('.info-tab');
    const tabContents = document.querySelectorAll('.tab-content');
    
    if (tabs.length === 0 || tabContents.length === 0) {
        return;
    }
    
    tabs.forEach(tab => {
        // Remove existing event listeners to prevent duplicates
        const newTab = tab.cloneNode(true);
        tab.parentNode.replaceChild(newTab, tab);
        
        newTab.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            
            const tabId = newTab.dataset.tab;
            if (!tabId) return;
            
            // Update active tab
            tabs.forEach(t => t.classList.remove('active'));
            newTab.classList.add('active');
            
            // Show corresponding content
            tabContents.forEach(content => {
                content.classList.remove('active');
                if (content.id === `tab-${tabId}`) {
                    content.classList.add('active');
                }
            });
        });
    });
    
    // Ensure first tab is active
    if (tabs.length > 0 && !tabs[0].classList.contains('active')) {
        tabs[0].classList.add('active');
    }
    
    // Ensure first content is active
    const firstTabId = tabs[0]?.dataset.tab;
    if (firstTabId) {
        const firstContent = document.getElementById(`tab-${firstTabId}`);
        if (firstContent) {
            firstContent.classList.add('active');
        }
    }
}

// Show notification
function showNotification(message, type = 'info') {
    // Remove existing notifications
    const existingNotifications = document.querySelectorAll('.notification');
    existingNotifications.forEach(notif => notif.remove());
    
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.innerHTML = `
        <span>${message}</span>
        <button class="close-notification"><i class="fas fa-times"></i></button>
    `;
    
    // Add styles for notification
    notification.style.cssText = `
        position: fixed;
        top: 20px;
        right: 20px;
        background-color: ${type === 'success' ? '#d4edda' : type === 'error' ? '#f8d7da' : '#d1ecf1'};
        color: ${type === 'success' ? '#155724' : type === 'error' ? '#721c24' : '#0c5460'};
        padding: 1rem 1.5rem;
        border-radius: 4px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.15);
        display: flex;
        align-items: center;
        gap: 1rem;
        z-index: 3000;
        animation: slideIn 0.3s ease;
    `;
    
    document.body.appendChild(notification);
    
    // Add close button event
    notification.querySelector('.close-notification').addEventListener('click', () => {
        notification.remove();
    });
    
    // Auto remove after 3 seconds
    setTimeout(() => {
        if (notification.parentNode) {
            notification.style.animation = 'slideOut 0.3s ease';
            setTimeout(() => notification.remove(), 300);
        }
    }, 3000);
}

async function syncCartWithServer() {
    if (!appState.currentUser) return;
    try {
        // Token is added by the global fetch interceptor in main.js
        const response = await fetch('/api/cart/');
        if (response.ok) {
            const data = await response.json();
            const items = Array.isArray(data) ? data : (data.results || []);
            // Raw SQL response shape: {id: product_id, product: product_id, quantity, product_details: {...}}
            appState.cart = items.map(item => {
                const pd = item.product_details || {};
                return {
                    productId: item.product || item.id,
                    quantity: item.quantity,
                    price: parseFloat(pd.price) || 0,
                    name: pd.product_name || pd.name || 'Product',
                    image: pd.thumbnail_url || null
                };
            });
            if (window.saveStateToStorage) saveStateToStorage();
            if (window.updateCartDisplay) updateCartDisplay();
            if (window.updateUI) updateUI();
        }
    } catch (error) {
        console.error('Cart sync error:', error);
    }
}

// Add animation styles if not already present
if (!document.querySelector('#cart-animation-styles')) {
    const style = document.createElement('style');
    style.id = 'cart-animation-styles';
    style.textContent = `
        @keyframes slideIn {
            from {
                transform: translateX(100%);
                opacity: 0;
            }
            to {
                transform: translateX(0);
                opacity: 1;
            }
        }
        
        @keyframes slideOut {
            from {
                transform: translateX(0);
                opacity: 1;
            }
            to {
                transform: translateX(100%);
                opacity: 0;
            }
        }
        
        .close-notification {
            background: none;
            border: none;
            cursor: pointer;
            padding: 0;
            font-size: 0.9rem;
        }
        
        .empty-cart {
            text-align: center;
            color: #777;
            padding: 2rem;
        }
        
        .no-products {
            grid-column: 1 / -1;
            text-align: center;
            padding: 3rem;
            color: #777;
        }
    `;
    document.head.appendChild(style);
}

// Initialize gallery navigation
document.addEventListener('DOMContentLoaded', () => {
    // Quantity controls
    const decreaseQty = document.getElementById('decrease-qty');
    const increaseQty = document.getElementById('increase-qty');
    const detailQuantity = document.getElementById('detail-quantity');
    
    if (decreaseQty && detailQuantity) {
        decreaseQty.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const current = parseInt(detailQuantity.value);
            if (current > 1) {
                detailQuantity.value = current - 1;
            }
        });
    }
    
    if (increaseQty && detailQuantity) {
        increaseQty.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const current = parseInt(detailQuantity.value);
            const max = parseInt(detailQuantity.max);
            if (current < max) {
                detailQuantity.value = current + 1;
            }
        });
    }
    
    // Add to cart from detail modal
    const addToCartDetail = document.getElementById('add-to-cart-detail');
    if (addToCartDetail) {
        addToCartDetail.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            addToCartFromDetail();
        });
    }
});

// Ensure other modules can call cart functions and provide a namespaced module
window.updateQuantity = updateQuantity;
window.updateCartQuantity = updateQuantity;
window.removeFromCart = removeFromCart;

// Also ensure top-level globals point to authoritative implementations
window.addToCart = addToCart;
window.addToCartFromDetail = addToCartFromDetail;
window.updateCartDisplay = updateCartDisplay;
window.showProductDetail = showProductDetail;
window.checkout = checkout;

window.syncCartWithServer = syncCartWithServer;
