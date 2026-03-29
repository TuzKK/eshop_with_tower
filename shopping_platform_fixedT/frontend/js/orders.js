// Show orders page
async function showOrders(e) {
    if (e) e.preventDefault();
    
    if (!window.appState.currentUser) {
        alert('Please login first!');
        if (window.showLoginModal) window.showLoginModal();
        return;
    }
    
    try {
        // Backend authenticates via token and returns only the current user's orders
        const response = await fetch('/api/orders/');
        if (response.ok) {
            const data = await response.json();
            const rawOrders = data.results || data;
            // Map backend fields to frontend shape
            window.appState.orders = rawOrders.map(o => ({
                id: o.po_number,
                po_number: o.po_number,
                date: o.purchase_date,
                createdAt: o.purchase_date,
                customerName: window.appState.currentUser.name,
                total: parseFloat(o.total_amount) || 0,
                total_amount: parseFloat(o.total_amount) || 0,
                status: String(o.status || 'pending').toLowerCase(),
                available_statuses: Array.isArray(o.available_statuses) ? o.available_statuses.map(s => String(s).toLowerCase()) : [],
                shippingAddress: o.shipping_address,
                shipping_address: o.shipping_address,
                status_updated_at: o.status_updated_at,
                status_history: Array.isArray(o.status_history) ? o.status_history : [],
                shippedDate: o.shipped_date,
                shipped_date: o.shipped_date,
                cancelledDate: o.cancelled_date,
                cancelled_date: o.cancelled_date,
                refunded_date: o.refunded_date,
                items: (o.items || []).map(item => ({
                    productId: item.product,
                    product: item.product,
                    product_name: item.product_name || 'Product',
                    name: item.product_name || 'Product',
                    quantity: item.quantity,
                    price: parseFloat(item.unit_price) || 0,
                    unit_price: parseFloat(item.unit_price) || 0,
                    subtotal: parseFloat(item.subtotal) || 0
                }))
            }));
            try {
                const cuAddr = String(window.appState.currentUser.address || '').trim();
                if (!cuAddr) {
                    const meResp = await fetch('/api/me/');
                    if (meResp.ok) {
                        const me = await meResp.json();
                        window.appState.currentUser.address = me.address || '';
                        if (window.saveStateToStorage) window.saveStateToStorage();
                    }
                }
                window.appState.orders = window.appState.orders.map(o => {
                    const addr = String(o.shippingAddress || o.shipping_address || '').trim().toLowerCase();
                    if (!addr || addr === 'no address on file' || addr === 'n/a' || addr === 'undefined' || addr === 'null') {
                        const fixed = window.appState.currentUser.address || '';
                        return { ...o, shippingAddress: fixed, shipping_address: fixed };
                    }
                    return o;
                });
            } catch {}
            if (window.saveStateToStorage) window.saveStateToStorage();
        }
    } catch (error) {
        console.error('Error fetching orders:', error);
    }

    const productSection = document.getElementById('product-section');
    if (productSection) productSection.style.display = 'none';
    const ordersSection = (window.elements && window.elements.ordersSection) ? window.elements.ordersSection : document.getElementById('orders-section');
    if (ordersSection) ordersSection.style.display = 'block';

    if (window.elements && window.elements.cartSidebar) {
        window.elements.cartSidebar.style.display = 'none';
        window.elements.cartSidebar.dataset.open = 'false';
    }
    
    renderOrders();
}

window.showOrders = showOrders;

function formatCurrency(amount) {
    const n = Number(amount);
    if (Number.isNaN(n)) return '$0.00';
    return `$${n.toFixed(2)}`;
}

function formatDate(value) {
    if (!value) return '—';
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '—';
    return d.toLocaleString();
}

function statusLabel(status) {
    const s = String(status || '').toLowerCase();
    const map = {
        pending: 'Pending',
        hold: 'On Hold',
        shipped: 'Shipped',
        delivered: 'Delivered',
        cancelled: 'Cancelled',
        refunded: 'Refunded'
    };
    if (s === 'processing') return 'Pending';
    if (s === 'placed') return 'Pending';
    if (s === 'refund') return 'Refunded';
    return map[s] || (s ? s.charAt(0).toUpperCase() + s.slice(1) : '—');
}

function normalizeStatusForFilter(status) {
    const s = String(status || '').toLowerCase();
    if (s === 'processing') return 'pending';
    if (s === 'placed') return 'pending';
    if (s === 'refund') return 'refunded';
    return s;
}

function getOrdersUiState() {
    if (!window.__ordersUiState) {
        window.__ordersUiState = { status: 'all', query: '' };
    }
    return window.__ordersUiState;
}

function renderOrders() {
    const ordersList = document.getElementById('orders-list');
    if (!ordersList) return;

    const statusFilterEl = document.getElementById('order-status-filter');
    const searchInputEl = document.getElementById('order-search-input');
    const state = getOrdersUiState();

    if (statusFilterEl && state.status !== statusFilterEl.value) state.status = statusFilterEl.value;
    if (searchInputEl && state.query !== searchInputEl.value) state.query = searchInputEl.value;

    const statusFilter = normalizeStatusForFilter(state.status);
    const query = String(state.query || '').trim().toLowerCase();

    let orders = Array.isArray(window.appState.orders) ? window.appState.orders : [];
    orders = orders.slice().sort((a, b) => new Date(b.createdAt || b.date || 0) - new Date(a.createdAt || a.date || 0));

    const filtered = orders.filter(o => {
        const s = normalizeStatusForFilter(o.status);
        if (statusFilter && statusFilter !== 'all' && s !== statusFilter) return false;
        if (query) {
            const po = String(o.po_number || o.id || '').toLowerCase();
            if (!po.includes(query)) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        ordersList.innerHTML = `<div style="padding:1rem; color:#666;">No orders found.</div>`;
        return;
    }

    ordersList.innerHTML = filtered.map(o => {
        const po = String(o.po_number || o.id || '');
        const status = normalizeStatusForFilter(o.status || 'pending');
        const statusClass = `order-status status-${status}`;
        const dateText = formatDate(o.createdAt || o.date);
        const totalText = formatCurrency(o.total_amount ?? o.total);
        const itemsCount = Array.isArray(o.items) ? o.items.reduce((sum, it) => sum + (parseInt(it.quantity, 10) || 0), 0) : 0;

        return `
            <div class="order-card" data-po="${po}">
                <div class="order-header">
                    <div>
                        <div class="order-number">${po}</div>
                        <div class="order-date">${dateText}</div>
                    </div>
                    <div class="${statusClass}">${statusLabel(status)}</div>
                </div>
                <div class="order-summary">
                    <div class="order-customer">${itemsCount ? `${itemsCount} item(s)` : ''}</div>
                    <div class="order-total">${totalText}</div>
                </div>
            </div>
        `;
    }).join('');

    ordersList.querySelectorAll('.order-card').forEach(card => {
        card.addEventListener('click', () => {
            const po = card.getAttribute('data-po');
            const order = (window.appState.orders || []).find(o => String(o.po_number || o.id) === String(po));
            if (order) showOrderDetail(order);
        });
    });
}

window.renderOrders = renderOrders;

function showOrderDetail(order) {
    const modal = document.getElementById('order-detail-modal');
    if (!modal) return;

    const po = String(order.po_number || order.id || '—');
    const status = normalizeStatusForFilter(order.status || 'pending');
    const email = (() => {
        const v = order.customerEmail || (window.appState.currentUser && window.appState.currentUser.email);
        if (v) return v;
        try {
            return localStorage.getItem('username') || '—';
        } catch (e) {
            return '—';
        }
    })();

    const setText = (id, value) => {
        const el = document.getElementById(id);
        if (el) el.textContent = value;
    };

    const setStatusBadge = (id, st) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.textContent = statusLabel(st);
        el.className = `status-badge status-${String(st || '').toLowerCase()}`;
    };

    setText('detail-order-id', po);
    setText('detail-order-date', formatDate(order.createdAt || order.date));
    setStatusBadge('detail-order-status', status);
    setText('detail-shipped-date', formatDate(order.shipped_date || order.shippedDate));
    setText('detail-cancel-date', formatDate(order.cancelled_date || order.cancelledDate));
    setText('detail-ticket-date', '—');
    setText('detail-customer-name', order.customerName || (window.appState.currentUser && window.appState.currentUser.name) || '—');
    setText('detail-customer-email', email);
    setText('detail-shipping-address', order.shippingAddress || order.shipping_address || '—');
    setText('detail-order-total', formatCurrency(order.total_amount ?? order.total));

    const itemsTbody = document.getElementById('order-items-list');
    const itemsTotalEl = document.getElementById('order-items-total');
    const items = Array.isArray(order.items) ? order.items : [];
    const total = items.reduce((sum, it) => sum + (Number(it.subtotal) || (Number(it.unit_price) || Number(it.price) || 0) * (Number(it.quantity) || 0)), 0);
    if (itemsTbody) {
        itemsTbody.innerHTML = items.map(it => {
            const pid = it.product_id ?? it.product ?? it.productId ?? it.id;
            const name = it.product_name || it.name || 'Product';
            const qty = Number(it.quantity) || 0;
            const unit = Number(it.unit_price ?? it.price) || 0;
            const sub = Number(it.subtotal) || unit * qty;
            return `
                <tr>
                    <td>${pid ? `<a href=\"#\" class=\"order-item-product-link\" data-product-id=\"${pid}\">${name}</a>` : name}</td>
                    <td>${qty}</td>
                    <td>${formatCurrency(unit)}</td>
                    <td>${formatCurrency(sub)}</td>
                </tr>
            `;
        }).join('');

        itemsTbody.querySelectorAll('.order-item-product-link').forEach(a => {
            a.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                const pid = a.getAttribute('data-product-id');
                if (!pid) return;
                modal.style.display = 'none';
                if (typeof window.showProductDetail === 'function') {
                    window.showProductDetail(pid);
                    return;
                }
                try {
                    const resp = await fetch(`/api/products/${encodeURIComponent(pid)}/`);
                    const prod = await resp.json();
                    if (resp.ok) {
                        if (!window.appState) window.appState = {};
                        if (!Array.isArray(window.appState.products)) window.appState.products = [];
                        const idx = window.appState.products.findIndex(p => String(p.id) === String(prod.id));
                        if (idx >= 0) window.appState.products[idx] = prod;
                        else window.appState.products.unshift(prod);
                    }
                } catch (err) {}
                if (typeof window.showProductDetail === 'function') {
                    window.showProductDetail(pid);
                }
            });
        });
    }
    if (itemsTotalEl) itemsTotalEl.textContent = formatCurrency(total);

    const timeline = document.getElementById('detail-status-history');
    if (timeline) {
        let events = [];
        const history = Array.isArray(order.status_history) ? order.status_history : [];
        if (history.length) {
            events = history
                .filter(h => h && h.status)
                .map(h => {
                    const st = normalizeStatusForFilter(h.status);
                    const kind = st === 'cancelled' ? 'cancelled' : (st === 'pending' || st === 'hold' ? 'pending' : 'completed');
                    return { label: statusLabel(st), date: h.date, kind };
                });
        } else {
            events.push({ label: statusLabel('pending'), date: order.createdAt || order.date, kind: 'pending' });

            const updatedAt = order.status_updated_at;
            if (updatedAt && status === 'hold') {
                events.push({ label: statusLabel('hold'), date: updatedAt, kind: 'pending' });
            }

            const shippedAt = order.shipped_date || order.shippedDate;
            if (shippedAt) events.push({ label: statusLabel('shipped'), date: shippedAt, kind: 'completed' });

            const cancelledAt = order.cancelled_date || order.cancelledDate;
            if (cancelledAt) events.push({ label: statusLabel('cancelled'), date: cancelledAt, kind: 'cancelled' });

            const refundedAt = order.refunded_date;
            if (refundedAt) events.push({ label: statusLabel('refunded'), date: refundedAt, kind: 'completed' });
        }

        timeline.innerHTML = events.map(ev => {
            const dotClass = ev.kind === 'cancelled' ? 'cancelled' : (ev.kind === 'completed' ? 'completed' : 'pending');
            return `
                <div class="status-event">
                    <div class="status-dot ${dotClass}"></div>
                    <div class="status-event-info">
                        <div>${ev.label}</div>
                        <div class="status-event-date">${formatDate(ev.date)}</div>
                    </div>
                </div>
            `;
        }).join('');
    }

    const actionsEl = document.getElementById('detail-order-actions');
    if (actionsEl) {
        const available = Array.isArray(order.available_statuses) ? order.available_statuses : [];
        const canCancel = available.includes('cancelled') && status !== 'cancelled' && status !== 'refunded';

        const buttons = [];
        if (canCancel) {
            buttons.push(`<button class="btn btn-outline" id="btn-cancel-order">Cancel Order</button>`);
        }
        actionsEl.innerHTML = buttons.length ? buttons.join(' ') : '';

        const cancelBtn = document.getElementById('btn-cancel-order');
        if (cancelBtn) {
            cancelBtn.addEventListener('click', async (e) => {
                e.preventDefault();
                e.stopPropagation();
                try {
                    const resp = await fetch(`/api/orders/${encodeURIComponent(po)}/cancel_order/`, { method: 'POST' });
                    const data = await resp.json().catch(() => ({}));
                    if (!resp.ok) {
                        alert(data.error || 'Cancel failed');
                        return;
                    }
                    modal.style.display = 'none';
                    await showOrders();
                } catch (err) {
                    console.error(err);
                    alert('Cancel failed');
                }
            });
        }

    }

    modal.style.display = 'flex';
}

window.showOrderDetail = showOrderDetail;

function setupOrdersEventListeners() {
    const statusFilterEl = document.getElementById('order-status-filter');
    const searchInputEl = document.getElementById('order-search-input');
    const searchBtnEl = document.getElementById('order-search-btn');

    const state = getOrdersUiState();

    if (statusFilterEl && !statusFilterEl.dataset.hasListener) {
        statusFilterEl.addEventListener('change', () => {
            state.status = statusFilterEl.value;
            renderOrders();
        });
        statusFilterEl.dataset.hasListener = '1';
    }

    if (searchBtnEl && !searchBtnEl.dataset.hasListener) {
        searchBtnEl.addEventListener('click', (e) => {
            e.preventDefault();
            state.query = searchInputEl ? searchInputEl.value : '';
            renderOrders();
        });
        searchBtnEl.dataset.hasListener = '1';
    }

    if (searchInputEl && !searchInputEl.dataset.hasListener) {
        searchInputEl.addEventListener('keypress', (e) => {
            if (e.key === 'Enter') {
                e.preventDefault();
                state.query = searchInputEl.value;
                renderOrders();
            }
        });
        searchInputEl.dataset.hasListener = '1';
    }
}

document.addEventListener('DOMContentLoaded', setupOrdersEventListeners);
