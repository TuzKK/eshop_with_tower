// CSRF + Auth fetch interceptor (needed since admin.js runs without main.js)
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
const _origFetch = window.fetch;
window.fetch = function() {
    let [resource, config] = arguments;
    if (!config) config = {};
    const extra = { 'X-CSRFToken': getCookie('csrftoken') };
    const token = localStorage.getItem('token');
    if (token) extra['Authorization'] = 'Token ' + token;
    if (config.headers instanceof Headers) {
        Object.entries(extra).forEach(([k, v]) => config.headers.set(k, v));
    } else {
        config.headers = Object.assign({}, config.headers || {}, extra);
    }
    return _origFetch(resource, config);
};

// Admin state management
let adminState = {
    currentSection: 'products',
    filteredProducts: [],
    filteredOrders: [],
    filteredCustomers: []
};

// Store files for new product creation
let newProductFiles = [];
// Store files for edit product
let editProductFiles = [];
let deletedProductImages = [];

// DOM Elements for admin panel
const adminElements = {
    // Section links
    productSectionLink: document.querySelector('[data-section="products"]'),
    orderSectionLink: document.querySelector('[data-section="orders"]'),
    customerSectionLink: document.querySelector('[data-section="customers"]'),
    
    // Sections
    productsSection: document.getElementById('products-section'),
    ordersSection: document.getElementById('orders-section'),
    customersSection: document.getElementById('customers-section'),
    
    // Product management
    productSearch: document.getElementById('product-search'),
    productStatusFilter: document.getElementById('product-status-filter'),
    productSearchBtn: document.getElementById('product-search-btn'),
    adminProductList: document.getElementById('admin-product-list'),
    
    // Order management
    orderSearch: document.getElementById('order-search'),
    orderStatusFilter: document.getElementById('order-status-filter'),
    orderSearchBtn: document.getElementById('order-search-btn'),
    adminOrdersList: document.getElementById('admin-orders-list'),
    
    // Customer management
    customerSearch: document.getElementById('customer-search'),
    customerSearchBtn: document.getElementById('customer-search-btn'),
    adminCustomersList: document.getElementById('admin-customers-list'),
    
    // Buttons
    addProductBtn: document.getElementById('add-product-btn'),
    refreshBtn: document.getElementById('refresh-btn'),
    exportBtn: document.getElementById('export-btn'),
    
    // Statistics
    totalProducts: document.getElementById('total-products'),
    activeProducts: document.getElementById('active-products'),
    totalOrders: document.getElementById('total-orders'),
    totalRevenue: document.getElementById('total-revenue')
};

// Check if URL is video
function isVideo(url) {
    if (!url) return false;
    return url.toLowerCase().match(/\.(mp4|webm|mov|ogg|avi|wmv)$/);
}
// Check if string is an absolute URL
function isAbsoluteUrl(str) {
    return typeof str === 'string' && (/^https?:\/\//i.test(str) || /^data:/i.test(str));
}

// Initialize admin panel
function initAdminPanel() {
    setupAdminEventListeners();
    loadAdminData();
    updateStatistics();
    showProductsSection();
}

// Setup admin event listeners
function setupAdminEventListeners() {
    // Section navigation
    adminElements.productSectionLink.addEventListener('click', () => showSection('products'));
    adminElements.orderSectionLink.addEventListener('click', () => showSection('orders'));
    adminElements.customerSectionLink.addEventListener('click', () => showSection('customers'));
    
    // Product management
    adminElements.addProductBtn.addEventListener('click', showAddProductModal);
    adminElements.productSearchBtn.addEventListener('click', searchProducts);
    adminElements.productStatusFilter.addEventListener('change', searchProducts);
    adminElements.orderStatusFilter.addEventListener('change', searchOrders);
    adminElements.productSearch.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') searchProducts();
    });
    
    // Order management
    adminElements.orderSearchBtn.addEventListener('click', searchOrders);
    adminElements.orderSearch.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') searchOrders();
    });
    
    // Customer management
    adminElements.customerSearchBtn.addEventListener('click', searchCustomers);
    adminElements.customerSearch.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') searchCustomers();
    });
    
    // Refresh and export
    adminElements.refreshBtn.addEventListener('click', refreshAdminData);
    adminElements.exportBtn.addEventListener('click', exportData);
}

// Load admin data
async function loadAdminData() {
    let products = [], orders = [], users = [];

    try {
        const response = await fetch('/api/admin/products/');
        if (response.ok) {
            const data = await response.json();
            const raw = Array.isArray(data) ? data : (data.results || []);
            products = raw.map(p => ({
                ...p,
                name: p.product_name || p.name || '',
                image: p.thumbnail_url || p.thumbnail || '',
                category: p.category_name || p.category || 'Uncategorized',
                brand: p.brand || '',
                status: (p.is_active === 1 || p.is_active === true) ? 'active' : 'inactive',
                images: p.photos || p.images || [],
                images: p.photos || p.images || [],
                stock: p.stock !== undefined && p.stock !== null ? p.stock : 0,
            }));
            localStorage.setItem('products', JSON.stringify(products));
        }
    } catch (e) {
        console.error("Failed to load products from API", e);
    }

    try {
        const response = await fetch('/api/admin/orders/');
        if (response.ok) {
            orders = await response.json();
            try { localStorage.setItem('admin_orders', JSON.stringify(orders)); } catch (e) {}
        }
    } catch (e) {
        console.error("Failed to load orders from API", e);
    }

    try {
        const response = await fetch('/api/admin/customers/');
        if (response.ok) {
            users = await response.json();
            localStorage.setItem('users', JSON.stringify(users));
        }
    } catch (e) {
        console.error("Failed to load customers from API", e);
    }

    adminState.filteredProducts = [...products];
    adminState.filteredOrders = [...orders];
    adminState.filteredCustomers = [...users];
    
    renderProductsTable();
    renderOrdersTable();
    renderCustomersTable();
    updateStatistics();
}

// Show section
function showSection(section) {
    // Update active link
    adminElements.productSectionLink.classList.remove('active');
    adminElements.orderSectionLink.classList.remove('active');
    adminElements.customerSectionLink.classList.remove('active');
    
    // Hide all sections
    adminElements.productsSection.style.display = 'none';
    adminElements.ordersSection.style.display = 'none';
    adminElements.customersSection.style.display = 'none';
    
    // Show selected section
    if (section === 'products') {
        adminElements.productSectionLink.classList.add('active');
        adminElements.productsSection.style.display = 'block';
        adminState.currentSection = 'products';
    } else if (section === 'orders') {
        adminElements.orderSectionLink.classList.add('active');
        adminElements.ordersSection.style.display = 'block';
        adminState.currentSection = 'orders';
    } else if (section === 'customers') {
        adminElements.customerSectionLink.classList.add('active');
        adminElements.customersSection.style.display = 'block';
        adminState.currentSection = 'customers';
    }
}

// Show products section
function showProductsSection() {
    showSection('products');
}

// Render products table
function renderProductsTable() {
    const tbody = adminElements.adminProductList;
    tbody.innerHTML = '';
    
    if (adminState.filteredProducts.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="8" style="text-align: center; padding: 2rem; color: #777;">
                    No products found
                </td>
            </tr>
        `;
        return;
    }
    
    adminState.filteredProducts.forEach(product => {
        const statusClass = product.status === 'active' ? 'status-active' : 'status-inactive';
        const statusText = product.status === 'active' ? 'Active' : 'Inactive';
        
        let mediaHtml = '';
        if (isVideo(product.image)) {
            mediaHtml = `<video src="${product.image}" style="width: 40px; height: 40px; border-radius: 4px; object-fit: cover;" muted></video>`;
        } else {
            mediaHtml = `<img src="${product.image}" alt="${product.name}" style="width: 40px; height: 40px; border-radius: 4px; object-fit: cover;">`;
        }
        
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${product.id}</td>
            <td>
                <div style="display: flex; align-items: center; gap: 0.5rem;">
                    ${mediaHtml}
                    ${product.name}
                </div>
            </td>
            <td>${product.category || 'Uncategorized'}</td>
            <td>$${product.price.toFixed(2)}</td>
            <td>${product.stock !== null && product.stock !== undefined ? product.stock : 0}</td>
            <td><span class="status-badge ${statusClass}">${statusText}</span></td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-outline btn-sm edit-product-btn" data-id="${product.id}">
                        <i class="fas fa-edit"></i> Edit
                    </button>
                    <button class="btn btn-outline btn-sm toggle-product-btn" data-id="${product.id}">
                        <i class="fas fa-power-off"></i> ${product.status === 'active' ? 'Disable' : 'Enable'}
                    </button>
                    <button class="btn btn-outline btn-sm delete-product-btn" data-id="${product.id}">
                        <i class="fas fa-trash"></i> Delete
                    </button>
                </div>
            </td>
        `;
        
        tbody.appendChild(tr);
        
        // Add event listeners
        tr.querySelector('.edit-product-btn').addEventListener('click', () => showEditProductModal(product.id));
        tr.querySelector('.toggle-product-btn').addEventListener('click', () => toggleProductStatus(product.id));
        tr.querySelector('.delete-product-btn').addEventListener('click', () => deleteProduct(product.id));
    });
}

// Get status configuration
function getStatusConfig(status) {
    const statusMap = {
        'pending': { class: 'status-pending', text: 'Pending' },
        'shipped': { class: 'status-shipped', text: 'Shipped' },
        'delivered': { class: 'status-delivered', text: 'Delivered' },
        'cancelled': { class: 'status-cancelled', text: 'Cancelled' },
        'hold': { class: 'status-hold', text: 'On Hold' },
        'completed': { class: 'status-completed', text: 'Completed' },
        'ticket_issued': { class: 'status-processing', text: 'Ticket Issued' },
        'refunded': { class: 'status-cancelled', text: 'Refunded' }
    };
    if (String(status || '').toLowerCase() === 'processing') return statusMap['pending'];
    return statusMap[status] || { class: 'status-pending', text: status ? status.charAt(0).toUpperCase() + status.slice(1) : 'Unknown' };
}

// Render orders table
function renderOrdersTable() {
    const tbody = adminElements.adminOrdersList;
    tbody.innerHTML = '';
    
    if (adminState.filteredOrders.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="6" style="text-align: center; padding: 2rem; color: #777;">
                    No orders found
                </td>
            </tr>
        `;
        return;
    }
    
    adminState.filteredOrders.forEach(order => {
        const statusConfig = getStatusConfig(order.status ? order.status.toLowerCase() : '');
        
        const tr = document.createElement('tr');
        tr.style.cursor = 'pointer'; // Make row clickable
        tr.innerHTML = `
            <td><strong>${order.id}</strong></td>
            <td>${order.date}</td>
            <td>${order.customerName}</td>
            <td>$${order.total.toFixed(2)}</td>
            <td><span class="status-badge ${statusConfig.class}">${statusConfig.text}</span></td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-outline btn-sm update-order-btn" data-id="${order.id}">
                        <i class="fas fa-sync-alt"></i> Update Status
                    </button>
                </div>
            </td>
        `;
        
        tbody.appendChild(tr);
        
        // Add event listeners
        // Row click opens details modal
        tr.addEventListener('click', () => showOrderDetailModal(order.id));
        
        // Update status button click should not trigger row click
        const updateBtn = tr.querySelector('.update-order-btn');
        if (updateBtn) {
            updateBtn.addEventListener('click', (e) => {
                e.stopPropagation();
                showUpdateOrderStatusModal(order.id);
            });
        }
    });
}

// Render customers table
function renderCustomersTable() {
    const tbody = adminElements.adminCustomersList;
    tbody.innerHTML = '';
    
    if (adminState.filteredCustomers.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" style="text-align: center; padding: 2rem; color: #777;">
                    No customers found
                </td>
            </tr>
        `;
        return;
    }
    
    adminState.filteredCustomers.forEach(customer => {
        const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
        const customerOrders = orders.filter(order => order.customerId === customer.id);
        
        const tr = document.createElement('tr');
        tr.innerHTML = `
            <td>${customer.id}</td>
            <td>${customer.name}</td>
            <td>${customer.email}</td>
            <td>${customer.address || 'Not provided'}</td>
            <td>${customer.registeredDate || 'N/A'}</td>
            <td>${customerOrders.length}</td>
            <td>
                <div class="action-buttons">
                    <button class="btn btn-outline btn-sm view-customer-btn" data-id="${customer.id}">
                        <i class="fas fa-eye"></i> View
                    </button>
                </div>
            </td>
        `;
        
        tbody.appendChild(tr);
        
        // Add event listener
        tr.querySelector('.view-customer-btn').addEventListener('click', () => showCustomerDetailModal(customer.id));
    });
}

// Search products
function searchProducts() {
    const query = adminElements.productSearch.value.toLowerCase().trim();
    const statusFilter = adminElements.productStatusFilter.value;
    
    const products = JSON.parse(localStorage.getItem('products') || '[]');
    
    adminState.filteredProducts = products.filter(product => {
        // Text search
        const matchesText = !query || 
            product.name.toLowerCase().includes(query) ||
            product.id.toString().includes(query) ||
            (product.description && product.description.toLowerCase().includes(query));
        
        // Status filter
        const matchesStatus = statusFilter === 'all' || 
            (statusFilter === 'active' && product.status === 'active') ||
            (statusFilter === 'inactive' && product.status !== 'active');
        
        return matchesText && matchesStatus;
    });
    
    renderProductsTable();
}

// Search orders
function searchOrders() {
    const query = adminElements.orderSearch.value.toLowerCase().trim();
    const statusFilter = adminElements.orderStatusFilter.value;
    
    const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
    
    adminState.filteredOrders = orders.filter(order => {
        // Text search
        const matchesText = !query || 
            order.id.toLowerCase().includes(query) ||
            order.customerName.toLowerCase().includes(query);
        
        // Status filter
        const matchesStatus = statusFilter === 'all' || 
            order.status === statusFilter;
        
        return matchesText && matchesStatus;
    });
    
    renderOrdersTable();
}

// Search customers
function searchCustomers() {
    const query = adminElements.customerSearch.value.toLowerCase().trim();
    
    const users = JSON.parse(localStorage.getItem('users') || '[]');
    
    adminState.filteredCustomers = users.filter(user => {
        return !query || 
            user.name.toLowerCase().includes(query) ||
            user.email.toLowerCase().includes(query);
    });
    
    renderCustomersTable();
}

// Show add product modal
function showAddProductModal() {
    // Reset file list
    newProductFiles = [];
    
    const modal = createModal('Add New Product', `
        <style>
            .image-preview-grid {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                margin-top: 10px;
                padding: 10px;
                border: 1px dashed #ddd;
                border-radius: 4px;
                min-height: 100px;
                background: #f9f9f9;
            }
            .preview-item {
                position: relative;
                width: 80px;
                height: 80px;
                border: 1px solid #ddd;
                border-radius: 4px;
                overflow: hidden;
                box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            }
            .preview-item img {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .preview-item .remove-btn {
                position: absolute;
                top: 2px;
                right: 2px;
                background: rgba(255,0,0,0.7);
                color: white;
                border: none;
                border-radius: 50%;
                width: 20px;
                height: 20px;
                font-size: 12px;
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                transition: background 0.2s;
            }
            .preview-item .remove-btn:hover {
                background: rgba(255,0,0,0.9);
            }
            .custom-file-upload {
                display: flex;
                align-items: center;
                gap: 10px;
            }
        </style>
        <form id="add-product-form">
            <div class="form-row">
                <div class="form-group">
                    <label for="product-name">Product Name *</label>
                    <input type="text" id="product-name" required>
                </div>
            </div>
            <div class="form-group">
                <label for="product-description">Description *</label>
                <textarea id="product-description" rows="3" required></textarea>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label for="product-price">Price ($) *</label>
                    <input type="number" id="product-price" min="0" step="0.01" required>
                </div>
                <div class="form-group">
                    <label for="product-stock">Stock Quantity *</label>
                    <input type="number" id="product-stock" min="0" required>
                </div>
            </div>
            <div class="form-group">
                <label>Thumbnail Image *</label>
                <div class="custom-file-upload">
                    <label for="product-thumbnail" class="btn btn-outline btn-sm" style="cursor: pointer; margin-bottom: 0;">
                        <i class="fas fa-image"></i> Choose Thumbnail
                    </label>
                    <input type="file" id="product-thumbnail" accept="image/*,video/*" required style="opacity: 0; position: absolute; pointer-events: none; width: 1px; height: 1px;">
                    <span id="thumbnail-filename" class="text-muted small" style="margin-left: 10px;">No file chosen</span>
                </div>
                <div id="thumbnail-preview-container" style="margin-top:10px; display:none;">
                    <div id="thumbnail-media-container">
                        <img id="thumbnail-preview" src="" style="max-height:100px; border-radius:4px; border:1px solid #ddd;">
                    </div>
                </div>
            </div>
            <div class="form-group">
                <label>Additional Images & Videos</label>
                <div class="custom-file-upload">
                    <label for="product-images-input" class="btn btn-outline btn-sm" style="cursor: pointer; margin-bottom: 0;">
                        <i class="fas fa-plus"></i> Add Images/Videos
                    </label>
                    <input type="file" id="product-images-input" accept="image/*,video/*" multiple style="display:none;">
                    <span id="file-count-info" class="text-muted small">0 files selected</span>
                </div>
                <div id="additional-images-preview" class="image-preview-grid">
                    <div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No additional media added yet</div>
                </div>
                <small>Click "Add Images/Videos" to select photos or videos. You can add multiple batches.</small>
            </div>
            <div class="form-row">
                <div class="form-group">
                    <label for="product-category">Category</label>
                    <select id="product-category" required>
                        <option value="">Select category...</option>
                        <option value="1">Premium Pet Food</option>
                        <option value="2">Organic Pet Food</option>
                        <option value="3">Pet Treats</option>
                        <option value="4">Pet Toys</option>
                        <option value="5">Pet Accessories</option>
                        <option value="6">Pet Health &amp; Supplements</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="product-brand">Brand</label>
                    <select id="product-brand">
                        <option value="">Select brand...</option>
                    </select>
                </div>
                <div class="form-group">
                    <label for="product-status">Status</label>
                    <select id="product-status">
                        <option value="active">Active</option>
                        <option value="inactive">Inactive</option>
                    </select>
                </div>
            </div>
            
            <div class="form-row">
                <div class="form-group">
                    <label for="product-weight">Weight</label>
                    <input type="text" id="product-weight" placeholder="e.g. 0.5kg">
                </div>
                <div class="form-group">
                    <label for="product-dimensions">Dimensions</label>
                    <input type="text" id="product-dimensions" placeholder="e.g. 10x10x10 cm">
                </div>
            </div>
            
            <div class="form-group">
                <label for="product-warranty">Warranty</label>
                <input type="text" id="product-warranty" placeholder="e.g. 1 Year">
            </div>

            <div class="form-group">
                <label for="product-tags">Tags (comma separated)</label>
                <input type="text" id="product-tags" placeholder="e.g. organic, grain-free, puppy">
            </div>
            <div class="form-actions">
                <button type="submit" class="btn btn-primary">Add Product</button>
                <button type="button" class="btn btn-outline close-modal-btn">Cancel</button>
            </div>
        </form>
    `);
    
    // Setup image handlers
    setupAddProductImageHandlers(modal);
    
    // Load brands (vendors) for selection
    (async () => {
        try {
            const resp = await fetch('/api/admin/vendors/');
            if (resp.ok) {
                const vendors = await resp.json();
                const brandSelect = modal.querySelector('#product-brand');
                if (brandSelect) {
                    brandSelect.innerHTML = '<option value=\"\">Select brand...</option>';
                    vendors.forEach(v => {
                        const opt = document.createElement('option');
                        opt.value = v.id;
                        opt.textContent = v.shop_name;
                        brandSelect.appendChild(opt);
                    });
                }
            }
        } catch (e) {}
    })();
    
    modal.querySelector('#add-product-form').addEventListener('submit', handleAddProduct);
}

// Setup image handlers for Add Product modal
function setupAddProductImageHandlers(modal) {
    // Thumbnail preview
    const thumbInput = modal.querySelector('#product-thumbnail');
    const thumbPreviewContainer = modal.querySelector('#thumbnail-preview-container');
    const thumbMediaContainer = modal.querySelector('#thumbnail-media-container');
    const thumbFilename = modal.querySelector('#thumbnail-filename');
    
    thumbInput.addEventListener('change', function() {
        if (this.files && this.files[0]) {
            const file = this.files[0];
            // Update filename text
            if (thumbFilename) thumbFilename.textContent = file.name;
            
            const reader = new FileReader();
            reader.onload = function(e) {
                // Check if it's a video
                if (file.type.startsWith('video/')) {
                    thumbMediaContainer.innerHTML = `<video src="${e.target.result}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;" controls muted></video>`;
                } else {
                    thumbMediaContainer.innerHTML = `<img src="${e.target.result}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;">`;
                }
                thumbPreviewContainer.style.display = 'block';
            }
            reader.readAsDataURL(file);
        } else {
            if (thumbFilename) thumbFilename.textContent = 'No file chosen';
            thumbPreviewContainer.style.display = 'none';
        }
    });
    
    // Additional images handler
    const addImagesInput = modal.querySelector('#product-images-input');
    const previewGrid = modal.querySelector('#additional-images-preview');
    const countInfo = modal.querySelector('#file-count-info');
    
    addImagesInput.addEventListener('change', function() {
        if (this.files && this.files.length > 0) {
            // Remove empty message if exists
            if (newProductFiles.length === 0) {
                previewGrid.innerHTML = '';
            }
            
            // Process new files
            Array.from(this.files).forEach(file => {
                // Check if file already exists (by name and size to be safe)
                const exists = newProductFiles.some(f => f.name === file.name && f.size === file.size);
                if (!exists) {
                    newProductFiles.push(file);
                    
                    const reader = new FileReader();
                    reader.onload = function(e) {
                        const item = document.createElement('div');
                        item.className = 'preview-item';
                        
                        let mediaHtml = '';
                        if (file.type.startsWith('video/')) {
                            mediaHtml = `<video src="${e.target.result}" title="${file.name}" style="width:100%; height:100%; object-fit:cover;" controls muted></video>`;
                        } else {
                            mediaHtml = `<img src="${e.target.result}" title="${file.name}">`;
                        }
                        
                        item.innerHTML = `
                            ${mediaHtml}
                            <button type="button" class="remove-btn" data-name="${file.name}">
                                <i class="fas fa-times"></i>
                            </button>
                        `;
                        
                        // Add remove handler
                        item.querySelector('.remove-btn').addEventListener('click', function() {
                            const name = this.getAttribute('data-name');
                            newProductFiles = newProductFiles.filter(f => f.name !== name);
                            item.remove();
                            updateCount();
                            
                            if (newProductFiles.length === 0) {
                                previewGrid.innerHTML = '<div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No additional media added yet</div>';
                            }
                        });
                        
                        previewGrid.appendChild(item);
                    }
                    reader.readAsDataURL(file);
                }
            });
            
            updateCount();
            
            // Reset input so same files can be selected again if needed (though we filter duplicates)
            // or to allow selecting new batch
            this.value = '';
        }
    });
    
    function updateCount() {
        countInfo.textContent = `${newProductFiles.length} files selected`;
    }
}


// Show edit product modal with multiple image support
// 在 admin/admin.js 中更新 showEditProductModal 函数
// 在 admin/admin.js 中更新产品编辑表单
function showEditProductModal(productId) {
    const products = adminState.filteredProducts;
    const product = products.find(p => String(p.id) === String(productId));
    if (!product) { console.error('Product not found:', productId); return; }
    
    // Reset edit state
    editProductFiles = [];
    deletedProductImages = [];
    
    // Prepare data for form
    const rawTags = product.tags || '';
    const tagsText = Array.isArray(rawTags) ? rawTags.join(', ') : rawTags;
    const specsText = product.specifications ? JSON.stringify(product.specifications, null, 2) : '';
    
    const modal = createModal('Edit Product - Advanced', `
        <style>
            .image-preview-grid {
                display: flex;
                flex-wrap: wrap;
                gap: 10px;
                margin-top: 10px;
                padding: 10px;
                border: 1px dashed #ddd;
                border-radius: 4px;
                min-height: 100px;
                background: #f9f9f9;
            }
            .preview-item {
                position: relative;
                width: 80px;
                height: 80px;
                border: 1px solid #ddd;
                border-radius: 4px;
                overflow: hidden;
                box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            }
            .preview-item img, .preview-item video {
                width: 100%;
                height: 100%;
                object-fit: cover;
            }
            .preview-item .remove-btn {
                position: absolute;
                top: 2px;
                right: 2px;
                background: rgba(255,0,0,0.7);
                color: white;
                border: none;
                border-radius: 50%;
                width: 20px;
                height: 20px;
                font-size: 12px;
                cursor: pointer;
                display: flex;
                align-items: center;
                justify-content: center;
                transition: background 0.2s;
            }
            .preview-item .remove-btn:hover {
                background: rgba(255,0,0,0.9);
            }
            .custom-file-upload {
                display: flex;
                align-items: center;
                gap: 10px;
            }
        </style>
        <form id="edit-product-form" data-id="${productId}" class="advanced-product-form">
            <!-- Basic Information Tab -->
            <div class="form-tabs">
                <button type="button" class="form-tab active" data-tab="basic">Basic Info</button>
                <button type="button" class="form-tab" data-tab="details">Details</button>
                <button type="button" class="form-tab" data-tab="media">Media</button>
            </div>
            
            <div class="form-tab-content active" id="tab-basic">
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-name">Product Name *</label>
                        <input type="text" id="edit-product-name" value="${product.name}" required>
                    </div>
                </div>
                
                <div class="form-group">
                    <label for="edit-product-detailed">Description (HTML supported) *</label>
                    <textarea id="edit-product-detailed" rows="10" required>${product.description || ''}</textarea>
                    <!-- hidden compat field -->
                    <input type="hidden" id="edit-product-description" value="${product.description || ''}">
                    <small class="form-text">Supports HTML formatting: &lt;p&gt;, &lt;ul&gt;, &lt;li&gt;, &lt;strong&gt;, etc.</small>
                </div>
                
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-price">Price ($) *</label>
                        <input type="number" id="edit-product-price" value="${product.price || 0}" min="0" step="0.01" required>
                    </div>
                    <div class="form-group">
                        <label for="edit-product-discount">Discount (%)</label>
                        <input type="number" id="edit-product-discount" value="${product.discount || 0}" min="0" max="100" step="1">
                    </div>
                </div>
            </div>
            
            <!-- Details Tab -->
            <div class="form-tab-content" id="tab-details">
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-category">Category</label>
                        <select id="edit-product-category" required>
                            <option value="1" ${String(product.category_id)==='1'?'selected':''}>Premium Pet Food</option>
                            <option value="2" ${String(product.category_id)==='2'?'selected':''}>Organic Pet Food</option>
                            <option value="3" ${String(product.category_id)==='3'?'selected':''}>Pet Treats</option>
                            <option value="4" ${String(product.category_id)==='4'?'selected':''}>Pet Toys</option>
                            <option value="5" ${String(product.category_id)==='5'?'selected':''}>Pet Accessories</option>
                            <option value="6" ${String(product.category_id)==='6'?'selected':''}>Pet Health &amp; Supplements</option>
                        </select>
                    </div>
                    <div class="form-group">
                        <label for="edit-product-brand">Brand</label>
                        <select id="edit-product-brand">
                            <option value="">Select brand...</option>
                        </select>
                    </div>
                </div>
                
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-stock">Stock Quantity *</label>
                        <input type="number" id="edit-product-stock" value="${product.stock !== null && product.stock !== undefined ? product.stock : 0}" min="0" required>
                    </div>
                </div>
                
                <div class="form-group">
                    <label for="edit-product-tags">Tags (comma separated)</label>
                    <input type="text" id="edit-product-tags" value="${tagsText}" 
                           placeholder="smartphone, mobile, premium, 5g">
                    <small class="form-text">Separate tags with commas</small>
                </div>
                
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-weight">Weight</label>
                        <input type="text" id="edit-product-weight" value="${product.weight || ''}" 
                               placeholder="0.5kg">
                    </div>
                    <div class="form-group">
                        <label for="edit-product-dimensions">Dimensions</label>
                        <input type="text" id="edit-product-dimensions" value="${product.dimensions || ''}" 
                               placeholder="160.8 x 78.1 x 7.85 mm">
                    </div>
                </div>
                
                <div class="form-group">
                    <label for="edit-product-warranty">Warranty</label>
                    <input type="text" id="edit-product-warranty" value="${product.warranty || ''}" 
                           placeholder="1 year">
                </div>
                
                <div class="form-row">
                    <div class="form-group">
                        <label for="edit-product-rating">Rating (0-5)</label>
                        <input type="number" id="edit-product-rating" value="${product.avg_rating || 0}" 
                               min="0" max="5" step="0.1" readonly style="background-color: #f8f9fa; cursor: not-allowed;">
                        <small class="form-text text-muted">Calculated from approved reviews</small>
                    </div>
                    <div class="form-group">
                        <label for="edit-product-reviews">Review Count</label>
                        <input type="number" id="edit-product-reviews" value="${product.review_count || 0}" min="0" readonly style="background-color: #f8f9fa; cursor: not-allowed;">
                    </div>
                </div>
                
                <div class="form-group">
                    <label for="edit-product-status">Status</label>
                    <select id="edit-product-status">
                        <option value="active" ${product.status === 'active' || !product.status ? 'selected' : ''}>Active</option>
                        <option value="inactive" ${product.status === 'inactive' ? 'selected' : ''}>Inactive</option>
                    </select>
                </div>
            </div>
            
            <!-- Media Tab -->
            <div class="form-tab-content" id="tab-media">
                <div class="form-group">
                    <label>Thumbnail Image</label>
                    <div class="custom-file-upload">
                        <label for="edit-product-thumbnail-file" class="btn btn-outline btn-sm" style="cursor: pointer; margin-bottom: 0;">
                            <i class="fas fa-image"></i> Change Thumbnail
                        </label>
                        <input type="file" id="edit-product-thumbnail-file" accept="image/*,video/*" style="opacity: 0; position: absolute; pointer-events: none; width: 1px; height: 1px;">
                        <span id="edit-thumbnail-filename" class="text-muted small" style="margin-left: 10px;">Keep current thumbnail</span>
                    </div>
                    <!-- URL input removed as per request -->
                    <div id="edit-thumbnail-preview-container" style="margin-top:10px;">
                        <div id="edit-thumbnail-media-container">
                            ${isVideo(product.thumbnail || product.image) 
                                ? `<video src="${product.thumbnail || product.image}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;" controls muted playsinline></video>` 
                                : `<img src="${product.thumbnail || product.image}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;">`
                            }
                        </div>
                    </div>
                </div>

                <div class="form-group">
                    <label>Product Images & Videos</label>
                    <div class="custom-file-upload">
                        <label for="edit-product-images-file" class="btn btn-outline btn-sm" style="cursor: pointer; margin-bottom: 0;">
                            <i class="fas fa-plus"></i> Add New Images/Videos
                        </label>
                        <input type="file" id="edit-product-images-file" accept="image/*,video/*" multiple style="display:none;">
                        <span id="edit-file-count-info" class="text-muted small">0 new files selected</span>
                    </div>
                    <!-- URL input removed as per request -->
                    
                    <div style="margin-top: 10px;"><strong>Existing Images:</strong></div>
                    <div id="existing-images-preview" class="image-preview-grid">
                        ${(product.images || []).map((img, idx) => `
                            <div class="preview-item existing-image" data-src="${img}">
                                ${isVideo(img) 
                                    ? `<video src="${img}" style="width:100%; height:100%; object-fit:cover;" controls muted playsinline></video>` 
                                    : `<img src="${img}">`
                                }
                                <button type="button" class="remove-btn remove-existing-btn" data-src="${img}">
                                    <i class="fas fa-times"></i>
                                </button>
                            </div>
                        `).join('')}
                        ${(!product.images || product.images.length === 0) ? '<div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No existing images</div>' : ''}
                    </div>
                    
                    <div style="margin-top: 10px;"><strong>New Images to Upload:</strong></div>
                    <div id="new-images-preview" class="image-preview-grid">
                        <div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No new images added yet</div>
                    </div>
                </div>
            </div>
            
            <div class="form-actions">
                <button type="submit" class="btn btn-primary">Save Changes</button>
                <button type="button" class="btn btn-outline close-modal-btn">Cancel</button>
            </div>
        </form>
    `, 'modal-wide');
    
    // Setup tab switching
    setupFormTabs();
    
    // Setup image management
    setupEditProductImageHandlers(modal);
    
    // Load brands (vendors) for selection and preselect current
    (async () => {
        try {
            const resp = await fetch('/api/admin/vendors/');
            if (resp.ok) {
                const vendors = await resp.json();
                const brandSelect = modal.querySelector('#edit-product-brand');
                if (brandSelect) {
                    brandSelect.innerHTML = '<option value=\"\">Select brand...</option>';
                    vendors.forEach(v => {
                        const opt = document.createElement('option');
                        opt.value = v.id;
                        opt.textContent = v.shop_name;
                        if (String(product.brand || '').trim() === String(v.shop_name).trim()) {
                            opt.selected = true;
                        }
                        brandSelect.appendChild(opt);
                    });
                }
            }
        } catch (e) {}
    })();
    
    modal.querySelector('#edit-product-form').addEventListener('submit', (e) => handleEditProduct(e, productId));
}

// Setup form tabs
function setupFormTabs() {
    const tabs = document.querySelectorAll('.form-tab');
    const tabContents = document.querySelectorAll('.form-tab-content');
    
    tabs.forEach(tab => {
        tab.addEventListener('click', () => {
            const tabId = tab.dataset.tab;
            
            // Update active tab
            tabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            // Show corresponding content
            tabContents.forEach(content => {
                content.classList.remove('active');
                if (content.id === `tab-${tabId}`) {
                    content.classList.add('active');
                }
            });
        });
    });
}

// Setup image handlers for edit product modal
function setupEditProductImageHandlers(modal) {
    const thumbnailInput = modal.querySelector('#edit-product-thumbnail-file');
    const thumbnailFilename = modal.querySelector('#edit-thumbnail-filename');
    const thumbnailPreviewContainer = modal.querySelector('#edit-thumbnail-media-container');
    
    const imagesInput = modal.querySelector('#edit-product-images-file');
    const imagesCountInfo = modal.querySelector('#edit-file-count-info');
    const newImagesPreview = modal.querySelector('#new-images-preview');
    const existingImagesPreview = modal.querySelector('#existing-images-preview');

    // Handle thumbnail selection
    if (thumbnailInput) {
        thumbnailInput.addEventListener('change', function(e) {
            if (this.files && this.files[0]) {
                const file = this.files[0];
                thumbnailFilename.textContent = file.name;
                
                const reader = new FileReader();
                reader.onload = function(e) {
                    const isVideo = file.type.startsWith('video/');
                    thumbnailPreviewContainer.innerHTML = isVideo 
                        ? `<video src="${e.target.result}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;" controls muted></video>`
                        : `<img src="${e.target.result}" style="max-height:100px; border-radius:4px; border:1px solid #ddd;">`;
                };
                reader.readAsDataURL(file);
            }
        });
    }

    // URL handling removed as per request

    // Handle new images selection
    if (imagesInput) {
        imagesInput.addEventListener('change', function(e) {
            if (this.files && this.files.length > 0) {
                Array.from(this.files).forEach(file => {
                    editProductFiles.push(file);
                });
                updateEditNewImagesPreview();
                this.value = ''; // Reset input
            }
        });
    }

    // Update new images preview
    function updateEditNewImagesPreview() {
        if (!newImagesPreview || !imagesCountInfo) return;

        const totalNew = editProductFiles.length;
        if (totalNew === 0) {
            newImagesPreview.innerHTML = '<div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No new images added yet</div>';
            imagesCountInfo.textContent = '0 new items selected';
            return;
        }

        imagesCountInfo.textContent = `${totalNew} new items selected`;
        newImagesPreview.innerHTML = '';

        editProductFiles.forEach((file, index) => {
            const reader = new FileReader();
            reader.onload = function(e) {
                const isVideo = file.type.startsWith('video/');
                const div = document.createElement('div');
                div.className = 'preview-item';
                div.innerHTML = `
                    ${isVideo 
                        ? `<video src="${e.target.result}" style="width:100%; height:100%; object-fit:cover;" controls muted></video>` 
                        : `<img src="${e.target.result}">`
                    }
                    <button type="button" class="remove-btn" data-index="${index}" data-type="file">
                        <i class="fas fa-times"></i>
                    </button>
                `;
                newImagesPreview.appendChild(div);
            };
            reader.readAsDataURL(file);
        });
    }

    // Handle removal of new images
    if (newImagesPreview) {
        newImagesPreview.addEventListener('click', function(e) {
            if (e.target.closest('.remove-btn')) {
                const btn = e.target.closest('.remove-btn');
                const index = parseInt(btn.dataset.index);
                const type = btn.dataset.type;
                if (type === 'file') {
                    editProductFiles.splice(index, 1);
                    updateEditNewImagesPreview();
                }
            }
        });
    }

    // Handle removal of existing images
    if (existingImagesPreview) {
        existingImagesPreview.addEventListener('click', function(e) {
            if (e.target.closest('.remove-existing-btn')) {
                const btn = e.target.closest('.remove-existing-btn');
                const item = btn.closest('.preview-item');
                const src = btn.dataset.src;
                
                // Add to deleted list if not already there
                if (!deletedProductImages.includes(src)) {
                    deletedProductImages.push(src);
                }
                
                // Remove from DOM
                item.remove();
                
                // Check if empty
                if (existingImagesPreview.children.length === 0) {
                    existingImagesPreview.innerHTML = '<div class="text-muted small" style="width:100%; text-align:center; padding-top:30px;">No existing images</div>';
                }
            }
        });
    }
}

// Handle edit product submission
async function handleEditProduct(e, productId) {
    e.preventDefault();
    const form = e.target;
    const submitBtn = form.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn.textContent;
    submitBtn.textContent = 'Saving...';
    submitBtn.disabled = true;
    
    try {
        const formData = new FormData();
        
        // Add basic fields
        formData.append('product_name', document.getElementById('edit-product-name').value);
        // Single description field - send as both keys for compatibility
        const detailedDesc = document.getElementById('edit-product-detailed');
        const descValue = detailedDesc ? detailedDesc.value : document.getElementById('edit-product-description').value;
        formData.append('description', descValue);
        formData.append('detailed_description', descValue);
        formData.append('price', document.getElementById('edit-product-price').value);
        formData.append('stock', document.getElementById('edit-product-stock').value);
        formData.append('category_id', document.getElementById('edit-product-category').value);
        formData.append('status', document.getElementById('edit-product-status').value);
        
        // Add tags
        const tagsInput = document.getElementById('edit-product-tags').value;
        formData.append('tags', tagsInput);
        
        // Brand as vendor_id
        const brandSel = document.getElementById('edit-product-brand');
        if (brandSel && brandSel.value) {
            formData.append('vendor_id', brandSel.value);
        }

        // Add other fields if they exist
        const optionalFields = ['discount', 'subcategory', 'rating', 'reviews'];
        optionalFields.forEach(field => {
            const el = document.getElementById(`edit-product-${field}`);
            if (el && el.value) {
                formData.append(field, el.value);
            }
        });
        
        // Add new specs fields
        const specsFields = ['weight', 'dimensions', 'warranty'];
        specsFields.forEach(field => {
            const el = document.getElementById(`edit-product-${field}`);
            if (el && el.value) {
                formData.append(field, el.value);
            }
        });

        // Add thumbnail file
        const thumbnailInput = document.getElementById('edit-product-thumbnail-file');
        if (thumbnailInput && thumbnailInput.files && thumbnailInput.files[0]) {
            formData.append('thumbnail', thumbnailInput.files[0]);
        }
        
        // Thumbnail URL handling removed

        // Add new images
        editProductFiles.forEach(file => {
            formData.append('images', file);
        });
        
        // Image URLs handling removed

        // Add deleted images
        deletedProductImages.forEach(img => {
            formData.append('deleted_images', img);
        });

        // Send request
        console.log('[EDIT SAVE] productId:', productId, 'stock:', formData.get('stock'), 'status:', formData.get('status'), 'category_id:', formData.get('category_id'), 'description len:', formData.get('description')?.length);
        const response = await fetch(`/api/admin/products/${productId}/`, {
            method: 'PATCH',
            body: formData
        });

        if (response.ok) {
            showNotification('Product updated successfully!', 'success');
            closeModal();
            await loadAdminData();
        } else {
            let errMsg = `HTTP ${response.status}`;
            try { const err = await response.json(); errMsg += ': ' + (err.error || err.detail || JSON.stringify(err)); } catch {}
            console.error('Save product failed:', errMsg);
            showNotification('Failed to save: ' + errMsg, 'error');
        }
    } catch (error) {
        console.error('Error updating product:', error);
        showNotification('Error: ' + error.message, 'error');
    } finally {
        if (submitBtn) {
            submitBtn.textContent = originalBtnText;
            submitBtn.disabled = false;
        }
    }
}

// Show order detail modal
function showOrderDetailModal(orderId) {
    const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
    const order = orders.find(o => o.id === orderId);
    
    if (!order) return;
    
    const statusConfig = getStatusConfig(order.status);
    const formatDateTime = (d) => {
        try {
            return new Date(d).toLocaleString();
        } catch { return d || '—'; }
    };
    const shippedDate = order.shippedDate;
    const cancelDate = order.cancelDate;
    const ticketDate = order.ticketIssuedDate;
    const refundDate = order.refundDate;
    
    const modal = createModal(`Order Details - ${orderId}`, `
        <div class="order-detail-modal">
            <div class="order-info">
                <p><strong>Order ID:</strong> ${order.id}</p>
                <p><strong>Order Date:</strong> ${order.date}</p>
                <p><strong>Customer:</strong> ${order.customerName}</p>
                <p><strong>Email:</strong> ${order.customerEmail || 'N/A'}</p>
                <p><strong>Shipping Address:</strong> ${order.shippingAddress}</p>
                <p><strong>Status:</strong> <span class="status-badge ${statusConfig.class}">${statusConfig.text}</span></p>
                <div style="margin-top: 0.75rem;">
                    <p><strong>Shipment Date:</strong> ${shippedDate ? formatDateTime(shippedDate) : '—'}</p>
                    <p><strong>Cancel Date:</strong> ${cancelDate ? formatDateTime(cancelDate) : '—'}</p>
                    <p><strong>Ticket Issue Date:</strong> ${ticketDate ? formatDateTime(ticketDate) : '—'}</p>
                    <p><strong>Refund Date:</strong> ${refundDate ? formatDateTime(refundDate) : '—'}</p>
                </div>
            </div>
            
            <div class="order-line-items">
                <h4>Order Items</h4>
                ${order.items.map(item => `
                    <div class="order-line-item">
                        <div>
                            <strong>${(item.name || 'Product')} ${item.productId ? `(#${item.productId})` : ''}</strong><br>
                            Quantity: ${item.quantity} × $${item.price.toFixed(2)}
                        </div>
                        <div>$${item.subtotal.toFixed(2)}</div>
                    </div>
                `).join('')}
            </div>
            
            <div class="order-total" style="text-align: right; margin-top: 1rem; padding-top: 1rem; border-top: 2px solid #4a6cf7;">
                <h3>Total: $${order.total.toFixed(2)}</h3>
            </div>
            
            <div class="modal-actions" style="margin-top: 1.5rem; display: flex; justify-content: flex-end; gap: 1rem;">
                <button class="btn btn-primary" id="print-order-btn">Print Receipt</button>
                <button class="btn btn-outline" id="close-detail-modal-btn">Close</button>
            </div>
        </div>
    `, 'modal-wide');
    
    // Add event listener for print button
    modal.querySelector('#print-order-btn').addEventListener('click', () => {
        window.print();
    });
    
    // Add event listener for close button
    modal.querySelector('#close-detail-modal-btn').addEventListener('click', () => {
        closeModal();
    });
}

// Create modal (reusable) - 修复这个函数确保Close按钮工作
function createModal(title, content, extraClass = '') {
    const modalContainer = document.getElementById('modal-container');
    
    const modal = document.createElement('div');
    modal.className = 'modal';
    modal.innerHTML = `
        <div class="modal-content ${extraClass}">
            <div class="modal-header">
                <h3>${title}</h3>
                <button class="close-btn close-modal-btn"><i class="fas fa-times"></i></button>
            </div>
            <div class="modal-body">
                ${content}
            </div>
        </div>
    `;
    
    modalContainer.innerHTML = '';
    modalContainer.appendChild(modal);
    
    // Bind close event to all close buttons inside modal
    const closeBtns = modal.querySelectorAll('.close-modal-btn');
    closeBtns.forEach(btn => btn.addEventListener('click', closeModal));
    
    // Close modal when clicking outside
    modal.addEventListener('click', (e) => {
        if (e.target === modal) {
            closeModal();
        }
    });
    
    return modal;
}

// Close modal - 确保能正常工作
function closeModal() {
    const modalContainer = document.getElementById('modal-container');
    modalContainer.innerHTML = '';
}

// Show customer detail modal
function showCustomerDetailModal(customerId) {
    const users = JSON.parse(localStorage.getItem('users') || '[]');
    const customer = users.find(u => u.id === customerId);
    const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
    const customerOrders = orders.filter(order => order.customerId === customerId);
    
    if (!customer) return;
    
    const modal = createModal(`Customer Details - ${customer.name}`, `
        <div class="customer-detail-modal">
            <div class="customer-info">
                <p><strong>Customer ID:</strong> ${customer.id}</p>
                <p><strong>Name:</strong> ${customer.name}</p>
                <p><strong>Email:</strong> ${customer.email}</p>
                <p><strong>Shipping Address:</strong> ${customer.address}</p>
                <p><strong>Registered Date:</strong> ${customer.registeredDate || 'N/A'}</p>
                <p><strong>Total Orders:</strong> ${customerOrders.length}</p>
                <p><strong>Total Spent:</strong> $${customerOrders.reduce((sum, order) => sum + order.total, 0).toFixed(2)}</p>
            </div>
            
            ${customerOrders.length > 0 ? `
                <div class="customer-orders" style="margin-top: 1.5rem;">
                    <h4>Order History</h4>
                    <table style="width: 100%; border-collapse: collapse; margin-top: 0.5rem;">
                        <thead>
                            <tr>
                                <th style="padding: 0.5rem; border-bottom: 1px solid #eee;">Order ID</th>
                                <th style="padding: 0.5rem; border-bottom: 1px solid #eee;">Date</th>
                                <th style="padding: 0.5rem; border-bottom: 1px solid #eee;">Total</th>
                                <th style="padding: 0.5rem; border-bottom: 1px solid #eee;">Status</th>
                            </tr>
                        </thead>
                        <tbody>
                            ${customerOrders.map(order => {
                                const statusConfig = getStatusConfig(order.status);
                                return `
                                <tr>
                                    <td style="padding: 0.5rem; border-bottom: 1px solid #eee;">${order.id}</td>
                                    <td style="padding: 0.5rem; border-bottom: 1px solid #eee;">${order.date}</td>
                                    <td style="padding: 0.5rem; border-bottom: 1px solid #eee;">$${order.total.toFixed(2)}</td>
                                    <td style="padding: 0.5rem; border-bottom: 1px solid #eee;">
                                        <span class="status-badge ${statusConfig.class}">
                                            ${statusConfig.text}
                                        </span>
                                    </td>
                                </tr>
                            `}).join('')}
                        </tbody>
                    </table>
                </div>
            ` : ''}
            
            <div class="modal-actions" style="margin-top: 1.5rem;">
                <button class="btn btn-outline close-modal-btn">Close</button>
            </div>
        </div>
    `, 'modal-wide');
}

// Show update order status modal with all options
function showUpdateOrderStatusModal(orderId) {
    let orders = [];
    try { orders = JSON.parse(localStorage.getItem('admin_orders') || '[]'); } catch (e) { orders = []; }
    const order = orders.find(o => o.id === orderId);
    
    if (!order) return;

    const currentStatus = (order.status || '').toLowerCase();
    const deriveAvailable = (s) => {
        const status = (s || '').toLowerCase();
        const map = {
            pending: ['pending', 'hold', 'shipped', 'cancelled'],
            hold: ['hold', 'shipped', 'cancelled'],
            shipped: ['shipped', 'delivered'],
            delivered: ['delivered', 'refunded'],
            cancelled: ['cancelled'],
            refunded: ['refunded']
        };
        return map[status] || (status ? [status] : []);
    };
    let available = Array.isArray(order.available_statuses) && order.available_statuses.length > 0
        ? order.available_statuses.map(s => String(s).toLowerCase())
        : deriveAvailable(currentStatus);
    if (currentStatus && !available.includes(currentStatus)) available = [currentStatus, ...available];
    available = Array.from(new Set(available));
    const optionsHtml = available.map(s => {
        const cfg = getStatusConfig(s);
        return `<option value="${s}" ${s === currentStatus ? 'selected' : ''}>${cfg.text}</option>`;
    }).join('');
    
    const modal = createModal('Update Order Status', `
        <form id="update-order-status-form" data-id="${orderId}">
            <div class="form-group">
                <label for="order-status-select">Order Status</label>
                <select id="order-status-select">
                    ${optionsHtml}
                </select>
            </div>
            <div class="form-group">
                <label for="order-date">Status Date</label>
                <input type="datetime-local" id="order-date" value="${new Date().toISOString().slice(0, 16)}">
            </div>
            <div class="form-group">
                <label for="order-notes">Notes (Optional)</label>
                <textarea id="order-notes" rows="3" placeholder="Add any notes about this order..."></textarea>
            </div>
            <div class="form-actions">
                <button type="submit" class="btn btn-primary">Update Status</button>
                <button type="button" class="btn btn-outline close-modal-btn">Cancel</button>
            </div>
        </form>
    `);
    
    modal.querySelector('#update-order-status-form').addEventListener('submit', handleUpdateOrderStatus);
}

// Handle update order status with date tracking
async function handleUpdateOrderStatus(e) {
    e.preventDefault();
    
    const orderId = e.target.getAttribute('data-id');
    const newStatus = document.getElementById('order-status-select').value;
    const statusDate = document.getElementById('order-date').value || new Date().toISOString();
    const notes = document.getElementById('order-notes').value;
    
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Updating...';
    
    try {
        const response = await fetch(`/api/admin/orders/${orderId}/`, {
            method: 'PUT',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                status: newStatus,
                date: statusDate,
                notes: notes
            })
        });

        const raw = await response.text();
        let result = {};
        try { result = raw ? JSON.parse(raw) : {}; } catch (e) { result = {}; }

        if (!response.ok) {
            throw new Error(result.error || 'Failed to update order status');
        }

        closeModal();
        await loadAdminData(); // Reload data from server
        updateStatistics();
        const finalStatus = (result.status || newStatus).toString().toLowerCase();
        if (finalStatus !== newStatus.toLowerCase()) {
            showNotification(`Order status unchanged (${finalStatus})`, 'info');
        } else {
            showNotification(`Order status updated to ${newStatus}`, 'success');
        }
        
    } catch (error) {
        console.error('Error updating order status:', error);
        showNotification(error.message, 'error');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnText;
        }
    }
}

// Handle add product with multiple images
async function handleAddProduct(e) {
    e.preventDefault();
    
    const submitBtn = e.target.querySelector('button[type="submit"]');
    const originalBtnText = submitBtn.innerHTML;
    submitBtn.disabled = true;
    submitBtn.innerHTML = '<i class="fas fa-spinner fa-spin"></i> Adding...';
    
    try {
        const formData = new FormData();
        formData.append('product_name', document.getElementById('product-name').value);
        formData.append('description', document.getElementById('product-description').value);
        formData.append('price', document.getElementById('product-price').value);
        formData.append('stock', document.getElementById('product-stock').value);
        formData.append('category_id', document.getElementById('product-category').value);
        const brandSel = document.getElementById('product-brand');
        if (brandSel && brandSel.value) {
            formData.append('vendor_id', brandSel.value);
        }

        // Tags
        const tagsEl = document.getElementById('product-tags');
        if (tagsEl) formData.append('tags', tagsEl.value);

        const thumbnailInput = document.getElementById('product-thumbnail');
        if (thumbnailInput.files.length > 0) {
            formData.append('thumbnail', thumbnailInput.files[0]);
        }

        // Use newProductFiles array which stores accumulated files
        if (newProductFiles && newProductFiles.length > 0) {
            for (let i = 0; i < newProductFiles.length; i++) {
                formData.append('images', newProductFiles[i]);
            }
        }
        
        const response = await fetch('/api/admin/products/', {
            method: 'POST',
            body: formData
        });
        
        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to add product');
        }
        
        closeModal();
        await loadAdminData(); // Reload data
        
        // Update appState
        const updatedProducts = JSON.parse(localStorage.getItem('products') || '[]');
        updateStatistics();
        showNotification('Product added successfully!', 'success');
        
    } catch (error) {
        console.error('Error adding product:', error);
        showNotification(error.message, 'error');
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.innerHTML = originalBtnText;
        }
    }
}



// Toggle product status
async function toggleProductStatus(productId) {
    const products = JSON.parse(localStorage.getItem('products') || '[]');
    const productIndex = products.findIndex(p => p.id === productId);
    
    if (productIndex === -1) return;
    
    const newStatus = products[productIndex].status === 'active' ? 'inactive' : 'active';
    
    try {
        const response = await fetch(`/api/admin/products/${productId}/`, {
            method: 'PATCH',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({ status: newStatus })
        });

        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to update product status');
        }

        await loadAdminData();
        
        // Update appState
        const updatedProducts = JSON.parse(localStorage.getItem('products') || '[]');
        updateStatistics();
        showNotification(`Product ${newStatus === 'active' ? 'enabled' : 'disabled'}`, 'success');
    } catch (error) {
        console.error('Error toggling product status:', error);
        showNotification(error.message, 'error');
    }
}

// Delete product
async function deleteProduct(productId) {
    if (!confirm('Are you sure you want to delete this product? This action cannot be undone.')) {
        return;
    }
    
    try {
        const response = await fetch(`/api/admin/products/${productId}/`, {
            method: 'DELETE'
        });

        if (!response.ok) {
            const data = await response.json();
            throw new Error(data.error || 'Failed to delete product');
        }

        await loadAdminData();
        updateStatistics();
        showNotification('Product deleted successfully!', 'success');
    } catch (error) {
        console.error('Error deleting product:', error);
        showNotification(error.message, 'error');
    }
}

// Update statistics
function updateStatistics() {
    const products = JSON.parse(localStorage.getItem('products') || '[]');
    const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
    
    const totalProducts = products.length;
    const activeProducts = products.filter(p => p.status === 'active').length;
    const totalOrders = orders.length;
    const totalRevenue = orders.reduce((sum, order) => sum + order.total, 0);
    
    adminElements.totalProducts.textContent = totalProducts;
    adminElements.activeProducts.textContent = activeProducts;
    adminElements.totalOrders.textContent = totalOrders;
    adminElements.totalRevenue.textContent = `$${totalRevenue.toFixed(2)}`;
}

// Refresh admin data
function refreshAdminData() {
    loadAdminData();
    updateStatistics();
    showNotification('Data refreshed successfully!', 'success');
}

// Export data
function exportData() {
    const products = JSON.parse(localStorage.getItem('products') || '[]');
    const orders = JSON.parse(localStorage.getItem('admin_orders') || '[]');
    const users = JSON.parse(localStorage.getItem('users') || '[]');
    
    const data = {
        exportedAt: new Date().toISOString(),
        products,
        orders,
        users
    };
    
    const dataStr = JSON.stringify(data, null, 2);
    const dataUri = 'data:application/json;charset=utf-8,'+ encodeURIComponent(dataStr);
    
    const exportFileDefaultName = `online-shopping-data-${new Date().toISOString().split('T')[0]}.json`;
    
    const linkElement = document.createElement('a');
    linkElement.setAttribute('href', dataUri);
    linkElement.setAttribute('download', exportFileDefaultName);
    linkElement.click();
    
    showNotification('Data exported successfully!', 'success');
}

// Create modal (reusable)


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

// Initialize admin panel
document.addEventListener('DOMContentLoaded', initAdminPanel);
