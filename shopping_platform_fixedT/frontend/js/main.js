// Offline image placeholder — avoids external network requests
const IMG_PLACEHOLDER = "data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 width=%22300%22 height=%22200%22%3E%3Crect width=%22300%22 height=%22200%22 fill=%22%23e0e0e0%22/%3E%3Ctext x=%2250%25%22 y=%2250%25%22 dominant-baseline=%22middle%22 text-anchor=%22middle%22 font-family=%22sans-serif%22 font-size=%2214%22 fill=%22%23999%22%3ENo+Image%3C/text%3E%3C/svg%3E";

// Django CSRF Setup
function getCookie(name) {
    let cookieValue = null;
    if (document.cookie && document.cookie !== '') {
        const cookies = document.cookie.split(';');
        for (let i = 0; i < cookies.length; i++) {
            const cookie = cookies[i].trim();
            if (cookie.substring(0, name.length + 1) === (name + '=')) {
                cookieValue = decodeURIComponent(cookie.substring(name.length + 1));
                break;
            }
        }
    }
    return cookieValue;
}
const csrftoken = getCookie('csrftoken');

function constructImagePath(productId, thumbnailFilename) {
    if (!thumbnailFilename) return '/media/default.jpg';
    // Matches your structure: /media/4001/1.jpeg
    return `/media/${productId}/${thumbnailFilename}`;
}

// Global fetch wrapper to include CSRF and Auth tokens
const originalFetch = window.fetch;
window.fetch = async function() {
    let [resource, config] = arguments;
    if (!config) config = {};
    if (!config.headers) config.headers = {};
    
    config.headers['X-CSRFToken'] = csrftoken;
    
    let token = null;
    if (window.__authToken) token = window.__authToken;
    try {
        if (!token) token = localStorage.getItem('token');
    } catch (e) {
        console.warn('LocalStorage access is blocked by browser tracking prevention.');
    }
    
    if (token) {
        config.headers['Authorization'] = `Token ${token}`;
    }
    
    let response;
    try {
        response = await originalFetch(resource, config);
    } catch (e) {
        console.error('Network fetch failed:', e);
        throw e;
    }
    
    // If we get a 401 Unauthorized and we sent a token, it means the token is invalid
    if (response.status === 401 && token) {
        console.warn('Authentication token is invalid. Clearing token.');
        try {
            localStorage.removeItem('token');
            localStorage.removeItem('username');
            localStorage.removeItem('currentUser');
        } catch (e) {}
        
        if (typeof appState !== 'undefined') {
            appState.currentUser = null;
        }
        window.__authToken = null;
        if (typeof updateUserDisplay === 'function') {
            updateUserDisplay();
        }
        
        // Retry the request once without the token if it's a public API
        // This avoids the 401 loop for public endpoints
        if (config.headers['Authorization']) {
            delete config.headers['Authorization'];
            return originalFetch(resource, config);
        }
    }
    
    return response;
};

// Check for localStorage availability
function isStorageAvailable() {
    try {
        localStorage.setItem('test', 'test');
        localStorage.removeItem('test');
        return true;
    } catch (e) {
        return false;
    }
}

if (!isStorageAvailable()) {
    console.error('LocalStorage is not available. Some features like login and cart persistence will not work.');
    // Optional: show a one-time alert to the user
    window.addEventListener('load', () => {
        setTimeout(() => {
            alert('Warning: Your browser is blocking local storage. Login and shopping cart features may not work correctly. Please check your "Tracking Prevention" settings.');
        }, 1000);
    });
}

// Global State Management
let appState = {
    currentUser: null,
    products: [],
    filteredProducts: [],
    aiRankIndex: {},
    lastAiItemIds: [],
    currentPage: 1,
    itemsPerPage: 12,
    cart: [],
    orders: [],
    currentProductDetail: null,
    isSearching: false,
    cartSyncTimer: null
};
window.appState = appState;

// Gallery state
let galleryState = {
    currentImageIndex: 0,
    productImages: [],
    currentProductForGallery: null
};

// DOM Element References
const elements = {
    productList: document.getElementById('product-list'),
    cartCount: document.getElementById('cart-count'),
    cartTotal: document.getElementById('cart-total'),
    cartSidebar: document.getElementById('cart-sidebar'),
    closeCartBtn: document.getElementById('close-cart'),
    cartLink: document.getElementById('cart-link'),
    productSection: document.getElementById('product-section'),
    ordersSection: document.getElementById('orders-section'),
    ordersLink: document.getElementById('orders-link'),
    searchInput: document.getElementById('search-input'),
    searchBtn: document.getElementById('search-btn'),
    prevPageBtn: document.getElementById('prev-page'),
    nextPageBtn: document.getElementById('next-page'),
    pageInfo: document.getElementById('page-info'),
    checkoutBtn: document.getElementById('checkout-btn'),
    productDetailModal: document.getElementById('product-detail-modal'),
    mobileLoadMore: document.getElementById('mobile-load-more')
};

// Expose elements globally for other scripts (like cart.js)
window.elements = elements;
window.orderElements = window.orderElements || { ordersSection: elements.ordersSection };

// 修复1: 确保showLoginModal函数存在
// showLoginModal defined here as a fallback shim — auth.js will override window.showLoginModal
// with the real API-backed version. This stub only runs if auth.js hasn't loaded yet.
function showLoginModal() {
    if (window._authShowLoginModal) {
        window._authShowLoginModal();
    } else {
            alert('Please wait for the page to fully load, then try logging in again.');
    }
}

// updateUserDisplay - moved to auth.js


async function initApp() {
    try {
        // 1. FETCH CATEGORIES
        const catResponse = await fetch('/api/categories/');
        let categoryLookup = {};
        const categoryFilter = document.getElementById('category-filter');
        
        if (catResponse.ok) {
            const categories = await catResponse.json();
            if (categoryFilter) {
                categoryFilter.innerHTML = '<option value="">All Categories</option>';
                categories.forEach(cat => {
                    const id = cat.id || cat.ID;
                    const name = cat.name || cat.category_name || cat.categoryName;
                    categoryLookup[id] = name;

                    const option = document.createElement('option');
                    option.value = id; 
                    option.textContent = name;
                    categoryFilter.appendChild(option);
                });

                // NOTE: change listener is handled by advanced-search.js setupSearchEventListeners()
            }
        }

        // 2. FETCH ALL PRODUCTS — follow pagination so all products load
        let dbProducts = [];
        let nextUrl = '/api/products/';
        while (nextUrl) {
            const response = await fetch(nextUrl);
            if (!response.ok) throw new Error('Failed to fetch products');
            const dbData = await response.json();
            const page = Array.isArray(dbData) ? dbData : (dbData.results || []);
            dbProducts = dbProducts.concat(page);
            nextUrl = (!Array.isArray(dbData) && dbData.next) ? dbData.next : null;
        }

        appState.products = dbProducts.map(p => {
            // Keep ID as string — matches dataset.id and folder names exactly
            const id = String(p.id || p.ID);

            // Images — serializer returns thumbnail_url and photos[]
            const thumbnail = p.thumbnail_url || null;
            const images = [];
            if (thumbnail) images.push(thumbnail);
            if (p.photos && Array.isArray(p.photos)) {
                p.photos.forEach(url => { if (url && !images.includes(url)) images.push(url); });
            }

            return {
                id: id,
                name: p.product_name || p.name,
                brand: p.brand || '',
                price: parseFloat(p.price) || 0,
                description: p.description || '',
                category_id: String(p.category_id || ''),
                category: p.category_name || categoryLookup[p.category_id] || 'General',
                tags: p.tags ? p.tags.split(',').map(t => t.trim().toLowerCase()) : [],
                images: images,
                thumbnail: thumbnail,
                image: thumbnail,
                status: 'active',
                stock: p.stock !== null && p.stock !== undefined ? p.stock : 100,
                // Reviews & ratings from serializer
                rating: p.avg_rating || 0,
                review_count: p.review_count || 0,
                reviews: p.reviews || [],
                avg_rating: p.avg_rating || 0,
                weight: p.weight || '',
                dimensions: p.dimensions || '',
                warranty: p.warranty || ''
            };
        });

        // Populate category dropdown AFTER products are loaded
        if (typeof populateCategories === 'function') populateCategories();

        appState.filteredProducts = [...appState.products];
        
        // 3. RENDER & DELEGATE CLICKS
        if (typeof renderProducts === 'function') {
            renderProducts();
            
            // This makes product cards clickable for the "Product Detail" modal
            const productList = document.getElementById('product-list');
            if (productList && !productList.dataset.hasListener) {
                productList.addEventListener('click', (e) => {
                    const card = e.target.closest('.product-card');
                    const cartBtn = e.target.closest('.add-to-cart-btn');
                    // Only open details if they didn't click the "Add to Cart" button
                    if (card && !cartBtn) {
                        const pid = card.dataset.id;
                        if (typeof window.showProductDetail === 'function') {
                            window.showProductDetail(pid);
                        }
                    }
                });
                productList.dataset.hasListener = "true";
            }
        }

        // 4. TRIGGER TAGS & SIDEBAR
        if (typeof extractAllTags === 'function') extractAllTags(); 
        if (typeof renderTagCloud === 'function') renderTagCloud();
        
        // 5. SESSION RECOVERY (The Token Logic)
        let savedToken = null;
        let savedUsername = null;
        try {
            savedToken = localStorage.getItem('token');
            savedUsername = localStorage.getItem('username');
        } catch (e) {}
        if (savedToken && savedUsername) {
            // Priority: currentUser (full obj) > username (string)
            let savedUser = null;
            try { savedUser = localStorage.getItem('currentUser'); } catch (e) {}
            let userData = null;
            
            if (savedUser) {
                try { 
                    const parsed = JSON.parse(savedUser);
                    // Ensure name is preserved if it exists, otherwise fallback to savedUsername
                    userData = { 
                        ...parsed, 
                        name: parsed.name || savedUsername,
                        token: savedToken 
                    }; 
                } catch {}
            }
            
            // Fallback if currentUser parsing failed or didn't exist
            if (!userData) {
                userData = { name: savedUsername, token: savedToken };
            }
            
            appState.currentUser = userData;
            if (typeof updateUserDisplay === 'function') updateUserDisplay();
            // Clear any stale localStorage cart — server is the single source of truth
            appState.cart = [];
            if (typeof updateUI === 'function') updateUI();
            // Now load the real cart from server
            if (window.syncCartWithServer) await window.syncCartWithServer();
            // Fetch profile to fill missing address
            try {
                const addrVal = String(appState.currentUser.address || '').trim().toLowerCase();
                if (!addrVal || addrVal === 'no address on file' || addrVal === 'n/a') {
                    const meResp = await fetch('/api/me/');
                    if (meResp.ok) {
                        const me = await meResp.json();
                        appState.currentUser.address = me.address || appState.currentUser.address || '';
                        if (typeof saveStateToStorage === 'function') saveStateToStorage();
                        if (typeof updateUserDisplay === 'function') updateUserDisplay();
                    }
                }
            } catch (e) {}
            
            // Start AI Ranking sync if user is logged in
            if (appState.currentUser) {
                console.log(`[INIT] Found logged in user: ${appState.currentUser.name}. Token: ${appState.currentUser.token ? 'YES' : 'NO'}`);
                if (window.startAiRanking) window.startAiRanking();
            } else {
                console.log('[INIT] No logged in user found.');
            }
        }

    } catch (error) {
        console.error("Init Error:", error);
    }
}

// Load state from localStorage
function loadStateFromStorage() {
    try {
        const savedUser = localStorage.getItem('currentUser');
        const savedCart = localStorage.getItem('cart');
        const savedOrders = localStorage.getItem('orders');
        const savedProducts = localStorage.getItem('products');
        
        if (savedUser) appState.currentUser = JSON.parse(savedUser);
        if (savedCart) appState.cart = JSON.parse(savedCart);
        if (savedOrders) appState.orders = JSON.parse(savedOrders);
        // Products always fetched fresh from API — do NOT restore from localStorage
    } catch (error) {
        console.error('Error loading state from storage:', error);
        // Clear corrupted storage if needed, or just continue with defaults
        try { localStorage.clear(); } catch (e) {}
    }
}

// Save state to localStorage
function saveStateToStorage() {
    try {
        localStorage.setItem('currentUser', JSON.stringify(appState.currentUser));
        localStorage.setItem('cart', JSON.stringify(appState.cart));
        localStorage.setItem('orders', JSON.stringify(appState.orders));
        localStorage.setItem('products', JSON.stringify(appState.products));
    } catch (e) {}
}

// Setup event listeners
function setupEventListeners() {
    
    // Shopping cart related
    if (elements.cartLink) {
        elements.cartLink.addEventListener('click', (e) => {
            e.preventDefault();
            if (!appState.currentUser) {
                showLoginModal();
                return;
            }
            toggleCartSidebar();
        });
    }
    
    if (elements.closeCartBtn) {
        elements.closeCartBtn.addEventListener('click', (e) => {
            e.preventDefault();
            toggleCartSidebar();
        });
    }
    
    // Orders related
    if (elements.ordersLink) {
        elements.ordersLink.addEventListener('click', (e) => {
            e.preventDefault();
            if (!appState.currentUser) {
                showLoginModal();
                return;
            }
            showOrders(e);
        });
    }
    
    // Pagination controls
    if (elements.prevPageBtn) {
        elements.prevPageBtn.addEventListener('click', (e) => {
            e.preventDefault();
            changePage(-1);
        });
    }
    
    if (elements.nextPageBtn) {
        elements.nextPageBtn.addEventListener('click', (e) => {
            e.preventDefault();
            changePage(1);
        });
    }
    
    if (elements.mobileLoadMore) {
        elements.mobileLoadMore.addEventListener('click', (e) => {
            e.preventDefault();
            appState.itemsPerPage += 12;
            renderProducts();
        });
    }
    
    // Search functionality
    if (elements.searchBtn) {
        elements.searchBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (typeof performAdvancedSearch === 'function') {
                searchState.searchQuery = elements.searchInput.value;
                performAdvancedSearch();
            } else {
                performSearch(); // Fallback if advanced isn't loaded
            }
        });
    }
    
    if (elements.searchInput) {
        elements.searchInput.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                if (typeof performAdvancedSearch === 'function') {
                    searchState.searchQuery = elements.searchInput.value;
                    performAdvancedSearch();
                } else {
                    performSearch();
                }
            }
        });
    }
    
    window.addEventListener('resize', updateListControlsForViewport);
    
    // Checkout functionality
    if (elements.checkoutBtn) {
        elements.checkoutBtn.addEventListener('click', (e) => {
            e.preventDefault();
            if (window.checkout) {
                window.checkout();
            } else {
                console.error('Checkout function not found');
                alert('Checkout function not available');
            }
        });
    }
    
    window.addEventListener('storage', (e) => {
        if (e.key === 'cart') {
            try {
                const newCart = JSON.parse(e.newValue || '[]');
                appState.cart = Array.isArray(newCart) ? newCart : [];
                updateCartDisplay();
                updateUI();
            } catch {}
        }
    });
    
    // Login button
    const loginBtn = document.getElementById('login-btn');
    if (loginBtn) {
        loginBtn.addEventListener('click', (e) => {
            e.preventDefault();
            showLoginModal();
        });
    }
    
    // Close cart sidebar when clicking outside
    document.addEventListener('click', (e) => {
        if (elements.cartSidebar && 
            !elements.cartSidebar.contains(e.target) && 
            elements.cartLink && !elements.cartLink.contains(e.target) &&
            elements.cartSidebar.dataset.open === 'true') {
            toggleCartSidebar();
        }
        
        // Close product detail modal when clicking outside
        if (elements.productDetailModal && 
            e.target === elements.productDetailModal) {
            elements.productDetailModal.style.display = 'none';
        }
    });
}

// Toggle cart sidebar
function toggleCartSidebar(e) {
    if (e) e.preventDefault();
    
    if (!elements.cartSidebar) {
        console.error('Cart sidebar element not found');
        return;
    }
    
    // Use a data attribute as the open/closed flag — reliable regardless of CSS
    const isOpen = elements.cartSidebar.dataset.open === 'true';
    
    if (!isOpen) {
        elements.cartSidebar.style.display = 'block';
        elements.cartSidebar.dataset.open = 'true';
        if (window.updateCartDisplay) window.updateCartDisplay();
    } else {
        elements.cartSidebar.style.display = 'none';
        elements.cartSidebar.dataset.open = 'false';
    }
}

// Checkout function is handled in cart.js

// 修复3: 简化产品数据，修复图片URL
async function loadProducts() {
    try {
        const response = await fetch('/api/products');
        if (!response.ok) {
            throw new Error('Network response was not ok');
        }
        const products = await response.json();
        
        appState.products = products;
        appState.filteredProducts = appState.products.filter(product => product.status === 'active');
        
        saveStateToStorage();
        renderProducts();
    } catch (error) {
        console.error('Error loading products:', error);
        if (appState.products.length === 0) {
        }
        renderProducts();
    }
    updateListControlsForViewport();
}

// Render product list
function renderProducts() {
    if (!elements.productList) return;
    
    elements.productList.innerHTML = '';
    
    // Filter only active products for customers
    let productsToShow = appState.filteredProducts.filter(product => !product.status || product.status === 'active');
    if (appState.aiRankIndex && Object.keys(appState.aiRankIndex).length > 0) {
        productsToShow = [...productsToShow].sort((a, b) => {
            const aid = String(a.id || a.ID || '');
            const bid = String(b.id || b.ID || '');
            const idxA = appState.aiRankIndex[aid] ?? 999999;
            const idxB = appState.aiRankIndex[bid] ?? 999999;
            return idxA - idxB;
        });
    }
    if (appState.lastAiItemIds && appState.lastAiItemIds.length > 0) {
        const currentTop10 = productsToShow.slice(0, 10).map(p => String(p.id || p.ID || ''));
        const aiTop10 = appState.lastAiItemIds.slice(0, 10).map(id => String(id));
        const isMatch = currentTop10.length === aiTop10.length && currentTop10.every((id, i) => id === aiTop10[i]);
        console.log('[AI-ORDER-CHECK]', {
            verdict: isMatch ? 'MATCH' : 'MISMATCH',
            currentTop10,
            aiTop10
        });
    }
    
    const startIndex = (appState.currentPage - 1) * appState.itemsPerPage;
    const endIndex = startIndex + appState.itemsPerPage;
    const paginatedProducts = productsToShow.slice(startIndex, endIndex);
    
    if (paginatedProducts.length === 0) {
        elements.productList.innerHTML = '<p class="no-products">No products found</p>';
    } else {
        paginatedProducts.forEach(product => {
            const productCard = createProductCard(product);
            elements.productList.appendChild(productCard);
        });
    }
    
    updatePaginationInfo(productsToShow.length);
}

function isMobileView() {
    return window.innerWidth <= 768;
}

function updateListControlsForViewport() {
    const paginationContainer = document.querySelector('.pagination-controls');
    if (!paginationContainer) return;
    const mobileBtn = elements.mobileLoadMore;
    if (isMobileView()) {
        paginationContainer.style.display = 'none';
        if (mobileBtn) mobileBtn.style.display = 'inline-block';
    } else {
        paginationContainer.style.display = 'flex';
        if (mobileBtn) mobileBtn.style.display = 'none';
        appState.itemsPerPage = 12;
    }
}

async function syncCartFromServer() {
    if (!appState.currentUser) return;
    try {
        const res = await fetch(`/api/cart/${appState.currentUser.id}`);
        if (res.ok) {
            const data = await res.json();
            if (Array.isArray(data)) {
                appState.cart = data;
                saveStateToStorage();
                updateCartDisplay();
                updateUI();
            }
        }
    } catch {}
}

// Cart auto-sync disabled — syncCartWithServer is called explicitly
// after login, page load, and add/remove operations instead.
window.startCartAutoSync = function() { /* disabled */ };
window.stopCartAutoSync = function() {
    if (appState.cartSyncTimer) {
        clearInterval(appState.cartSyncTimer);
        appState.cartSyncTimer = null;
    }
};

window.tryNextImageExt = function(img) {
    const extensions = ['jpg', 'jpeg', 'png', 'webp'];
    const src = img.src;
    const match = src.match(/\.([a-zA-Z0-9]+)(\?.*)?$/);
    if (!match) { img.src = ''; return; }
    const currentExt = match[1].toLowerCase();
    const currentIdx = extensions.indexOf(currentExt);
    if (currentIdx === -1 || currentIdx === extensions.length - 1) {
        img.onerror = null;
        img.src = IMG_PLACEHOLDER;
        return;
    }
    const nextExt = extensions[currentIdx + 1];
    img.src = src.replace(/\.[a-zA-Z0-9]+(\?.*)?$/, `.${nextExt}`);
};

// 修复4: 简化产品卡片创建，确保点击事件工作
// Helper to check if file is video
function isVideo(src) {
    if (!src) return false;
    // Remove query parameters for extension check and handle potential URL encoding
    const cleanSrc = src.split('?')[0].toLowerCase();
    return cleanSrc.match(/\.(mp4|webm|mov|ogg|avi|wmv|m4v|mkv)$/);
}

// Create product card with safe event handling
function createProductCard(product) {
    const card = document.createElement('div');
    card.className = 'product-card';
    card.dataset.id = product.id;
    
    const hasVideo = product.images && product.images.some(img => isVideo(img));
    const hasMultipleImages = (product.images && product.images.length > 1) || hasVideo;
    const imageCount = product.images ? product.images.length : 1;
    
    const mainImage = product.thumbnail || product.image || product.images?.[0] || IMG_PLACEHOLDER;
    
    let imageHtml = '';
    if (isVideo(mainImage)) {
        imageHtml = `<video src="${mainImage}" class="product-img" style="object-fit: cover;" muted loop playsinline onmouseover="this.play()" onmouseout="this.pause(); this.currentTime=0;"></video>`;
    } else {
        imageHtml = `<img src="${mainImage}" alt="${product.name}" class="product-img" onerror="window.tryNextImageExt(this)">`;
    }
    
    card.innerHTML = `
        <div class="product-image-container">
            ${imageHtml}
            ${hasMultipleImages ? `
                <div class="image-count-badge">
                    <i class="fas fa-images"></i> ${imageCount}
                    ${hasVideo ? ' + Video' : ''}
                </div>
            ` : ''}
        </div>
        <div class="product-info">
            <h3 class="product-name">${product.name}</h3>
            <p class="product-description">${product.description || 'No description available'}</p>
            <div class="product-price">$${product.price.toFixed(2)}</div>
            <div class="product-actions">
                <button class="btn btn-primary add-to-cart-btn" data-id="${product.id}">
                    <i class="fas fa-cart-plus"></i> Add to Cart
                </button>
                <button class="btn btn-outline view-detail-btn" data-id="${product.id}">
                    <i class="fas fa-info-circle"></i> Details
                </button>
            </div>
        </div>
    `;
    
    // Add event listeners with proper event handling
    const addToCartBtn = card.querySelector('.add-to-cart-btn');
    const viewDetailBtn = card.querySelector('.view-detail-btn');
    
    if (addToCartBtn) {
        // Clone and replace to prevent duplicate event listeners
        const newAddToCartBtn = addToCartBtn.cloneNode(true);
        addToCartBtn.parentNode.replaceChild(newAddToCartBtn, addToCartBtn);
        
            newAddToCartBtn.addEventListener('click', (e) => {
            e.stopPropagation(); // Prevent event bubbling
            e.preventDefault(); // Prevent any default behavior
            const productId = newAddToCartBtn.dataset.id;
            if (!isNaN(productId)) {
                if (window.addToCart) window.addToCart(productId);
            }
        });
    }
    
    if (viewDetailBtn) {
        // Clone and replace to prevent duplicate event listeners
        const newViewDetailBtn = viewDetailBtn.cloneNode(true);
        viewDetailBtn.parentNode.replaceChild(newViewDetailBtn, viewDetailBtn);
        
        newViewDetailBtn.addEventListener('click', (e) => {
            e.stopPropagation(); // Prevent event bubbling
            e.preventDefault(); // Prevent any default behavior
            const productId = newViewDetailBtn.dataset.id;
            if (!isNaN(productId) && window.showProductDetail) {
                window.showProductDetail(productId);
            }
        });
    }
    
    // Click on card to show details
    card.addEventListener('click', (e) => {
        // Only trigger if the click wasn't on a button
        if (!e.target.closest('.add-to-cart-btn') && 
            !e.target.closest('.view-detail-btn') &&
            !e.target.closest('.product-card-actions')) {
            const productId = card.dataset.id;
            if (productId && window.showProductDetail) {
                window.showProductDetail(productId);
            }
        }
    });
    
    return card;
}

// addToCart is authoritatively defined in cart.js

// AI Ranking logic
let aiRankTimer = null;

window.startAiRanking = function() {
    if (aiRankTimer) return;
    console.warn('!!! [AI SYSTEM] STARTING SYNC TIMER (5s) !!!');
    // Using a more persistent UI indicator if possible, but alert is most certain
    if (!window.aiAlertShown) {
        alert('AI 推荐同步已启动 (每 5 秒一次)');
        window.aiAlertShown = true;
    }
    // Initial sync
    syncAiRanking();
    aiRankTimer = setInterval(syncAiRanking, 5000);
}

window.stopAiRanking = function() {
    if (aiRankTimer) {
        console.log('Stopping AI ranking sync...');
        clearInterval(aiRankTimer);
        aiRankTimer = null;
    }
}

async function syncAiRanking() {
    // FIX: Get token from appState or localStorage directly to be 100% sure
    const token = appState.currentUser?.token || localStorage.getItem('token');
    const username = appState.currentUser?.name || localStorage.getItem('username');

    console.log(`[SYNC-DEBUG] Current State: User=${username}, Token=${token ? 'EXISTS' : 'MISSING'}`);

    if (!token) {
        console.warn('[AI SYNC] Skip sync: No token found. User might not be logged in.');
        window.stopAiRanking();
        return;
    }
    
    console.log(`[SYNC-REQUEST] Syncing for user ${username}...`);
    
    try {
        const response = await fetch('/api/ai-rank/', {
            headers: {
                'Authorization': `Token ${token}`,
                'Accept': 'application/json',
                'Content-Type': 'application/json'
            }
        });
        
        if (response.status === 401) {
            console.error('[SYNC-ERROR] Unauthorized (401). Token might be invalid.');
            // Optional: window.stopAiRanking();
            return;
        }

        if (response.ok) {
            const data = await response.json();
            const sortedItemIds = data.item_ids;
            appState.lastAiItemIds = Array.isArray(sortedItemIds) ? [...sortedItemIds] : [];
            console.log(`[SYNC-RESPONSE] Success! Ranking for user ${appState.currentUser.name}:`, sortedItemIds);
            if (sortedItemIds && sortedItemIds.length > 0) {
                applyAiRanking(sortedItemIds);
            }
        } else {
            const errData = await response.json();
            console.error(`[SYNC-ERROR] Server returned error:`, errData);
        }
    } catch (error) {
        console.error('[SYNC-ERROR] Network/Request failed:', error);
    }
}

function applyAiRanking(sortedItemIds) {
    const idToIndex = {};
    sortedItemIds.forEach((id, index) => {
        idToIndex[String(id)] = index;
    });
    appState.aiRankIndex = idToIndex;
    
    let changed = false;
    const currentProducts = [...appState.products];
    const newProducts = [...appState.products].sort((a, b) => {
        const aid = String(a.id || a.ID || '');
        const bid = String(b.id || b.ID || '');
        const idxA = idToIndex[aid] ?? 999999;
        const idxB = idToIndex[bid] ?? 999999;
        return idxA - idxB;
    });
    
    for (let i = 0; i < newProducts.length; i++) {
        const nid = String(newProducts[i].id || newProducts[i].ID || '');
        const oid = String(appState.products[i].id || appState.products[i].ID || '');
        if (nid !== oid) {
            changed = true;
            break;
        }
    }
    
    if (changed) {
        console.log('AI ranking updated, re-rendering products...');
        appState.products = newProducts;
        appState.currentPage = 1;
        if (typeof performAdvancedSearch === 'function') {
            performAdvancedSearch();
        } else {
            appState.filteredProducts = appState.products.filter(p => !p.status || p.status === 'active');
            renderProducts();
        }
    }
}

// 修复5: 简化的产品详情显示 (Removed - consolidated in cart.js)
// Show orders page - moved to orders.js
// renderOrders - moved to orders.js
// updateUserDisplay - moved to auth.js

// Change page
function changePage(delta) {
    const newPage = appState.currentPage + delta;
    const totalPages = Math.ceil(appState.filteredProducts.length / appState.itemsPerPage);
    
    if (newPage >= 1 && newPage <= totalPages) {
        appState.currentPage = newPage;
        renderProducts();
    }
}

// Perform search
function performSearch() {
    const query = elements.searchInput.value.toLowerCase().trim();
    
    if (!query) {
        // If search is empty, show all active products
        appState.filteredProducts = appState.products.filter(product => product.status === 'active');
        appState.isSearching = false;
    } else {
        appState.filteredProducts = appState.products.filter(product => {
            if (product.status !== 'active') return false;
            const nameMatch = (product.name || '').toLowerCase().includes(query);
            const descMatch = (product.description || '').toLowerCase().includes(query);
            const brandMatch = (product.brand || '').toLowerCase().includes(query);
            const categoryMatch = (product.category || '').toLowerCase().includes(query);
            const tagsMatch = Array.isArray(product.tags) ? product.tags.some(t => (t || '').toLowerCase().includes(query)) : false;
            const specsText = product.specifications ? JSON.stringify(product.specifications).toLowerCase() : '';
            const specsMatch = specsText.includes(query);
            return nameMatch || descMatch || brandMatch || categoryMatch || tagsMatch || specsMatch;
        });
        appState.isSearching = true;
    }
    
    appState.currentPage = 1; // Reset to first page
    renderProducts();
}

// Update UI
function updateUI() {
    // Update cart count
    const totalItems = appState.cart.reduce((total, item) => total + item.quantity, 0);
    if (elements.cartCount) {
        elements.cartCount.textContent = totalItems;
    }
    
    // Update user display
    updateUserDisplay();
}

// Update pagination info
function updatePaginationInfo(totalProducts) {
    const totalPages = Math.ceil(totalProducts / appState.itemsPerPage);
    if (elements.pageInfo) {
        elements.pageInfo.textContent = `Page ${appState.currentPage} of ${totalPages}`;
    }
    
    if (elements.prevPageBtn) {
        elements.prevPageBtn.disabled = appState.currentPage === 1;
    }
    if (elements.nextPageBtn) {
        elements.nextPageBtn.disabled = appState.currentPage === totalPages;
    }
}

// Show notification
function showNotification(message, type = 'info') {
    // Create notification element
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.innerHTML = `
        <span>${message}</span>
        <button class="close-notification"><i class="fas fa-times"></i></button>
    `;
    
    // Add styles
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
    `;
    
    document.body.appendChild(notification);
    
    // Auto remove after 3 seconds
    setTimeout(() => {
        if (notification.parentNode) {
            notification.remove();
        }
    }, 3000);
}

// Render orders - moved to orders.js
// Initialize application
document.addEventListener('DOMContentLoaded', () => {
    setupEventListeners();
    initApp();
});

// Export functions for other modules
window.appState = appState;
window.toggleCartSidebar = toggleCartSidebar;
window.showLoginModal = showLoginModal;
window.saveStateToStorage = saveStateToStorage;
window.updateUI = updateUI;
// Note: `updateCartDisplay` and `showProductDetail` are implemented in `cart.js`.
// Exporting them from `main.js` would override the consolidated versions.
