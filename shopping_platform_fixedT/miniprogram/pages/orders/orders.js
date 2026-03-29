const { request } = require('../../utils/request.js');
Page({
  data: {
    orders: [],
    displayOrders: [],
    isLoggedIn: false,
    showOrderDetail: false,
    selectedOrder: {},
    selectedOrderItems: [],
    selectedOrderHistory: [],
    statusOptions: [
      { label: 'All Status', value: '' },
      { label: 'Pending', value: 'pending' },
      { label: 'Shipped', value: 'shipped' },
      { label: 'Delivered', value: 'delivered' },
      { label: 'Cancelled', value: 'cancelled' },
      { label: 'On Hold', value: 'hold' }
    ],
    statusIndex: 0,
    poQuery: ''
  },
  onShow() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      this.setData({ isLoggedIn: false, orders: [], displayOrders: [] });
      return;
    }
    this.setData({ isLoggedIn: true });
    this.loadOrders();
  },
  openLogin() {
    wx.setStorageSync('openLoginModal', '1');
    wx.switchTab({ url: '/pages/index/index' });
  },
  formatDate(s) {
    if (!s) return '—';
    const d = new Date(s);
    if (isNaN(d.getTime())) return '—';
    const pad = n => String(n).padStart(2, '0');
    const y = d.getFullYear();
    const m = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hh = pad(d.getHours());
    const mm = pad(d.getMinutes());
    const ss = pad(d.getSeconds());
    return `${y}/${m}/${day} ${hh}:${mm}:${ss}`;
  },
  normalizeStatusKey(s) {
    const key = String(s || '').trim().toLowerCase();
    if (!key) return 'pending';
    if (key.includes('deliver')) return 'delivered';
    if (key.includes('ship')) return 'shipped';
    if (key.includes('refund')) return 'refunded';
    if (key.includes('cancel')) return 'cancelled';
    if (key.includes('hold')) return 'hold';
    if (key.includes('pend')) return 'pending';
    return key.replace(/\s+/g, '_');
  },
  statusLabelFromKey(key) {
    const k = String(key || '').trim().toLowerCase();
    if (k === 'pending') return 'Pending';
    if (k === 'shipped') return 'Shipped';
    if (k === 'delivered') return 'Delivered';
    if (k === 'cancelled') return 'Cancelled';
    if (k === 'hold') return 'On Hold';
    if (k === 'refunded') return 'Refunded';
    return k ? k.toUpperCase() : '';
  },
  applyFilters() {
    const all = Array.isArray(this.data.orders) ? this.data.orders : [];
    const opt = this.data.statusOptions[this.data.statusIndex] || this.data.statusOptions[0];
    const statusNeed = (opt && opt.value) ? String(opt.value) : '';
    const q = String(this.data.poQuery || '').trim().toLowerCase();
    let list = all;
    if (statusNeed) {
      list = list.filter(o => String(o.status_key || '').toLowerCase() === statusNeed);
    }
    if (q) {
      list = list.filter(o => String(o.po_number || '').toLowerCase().includes(q));
    }
    this.setData({ displayOrders: list });
  },
  onPickStatus(e) {
    const idx = Number(e.detail.value || 0);
    this.setData({ statusIndex: idx }, () => this.applyFilters());
  },
  onPoInput(e) {
    this.setData({ poQuery: e.detail.value });
  },
  async loadOrders() {
    try {
      const res = await request('/api/orders/', 'GET');
      if (res.statusCode !== 200) return this.setData({ orders: [] });
      const data = res.data;
      const list = Array.isArray(data) ? data : (data && data.results ? data.results : []);
      const normalized = (Array.isArray(list) ? list : []).map(o => {
        const po = o && (o.po_number || o.po || o.id) ? String(o.po_number || o.po || o.id) : '';
        const items = Array.isArray(o && o.items) ? o.items : [];
        const itemsCount = items.reduce((sum, it) => sum + (parseInt(it && it.quantity, 10) || 0), 0);
        const statusKey = this.normalizeStatusKey(o && o.status);
        const total = Number(o && o.total_amount != null ? o.total_amount : (o && o.total != null ? o.total : 0)) || 0;
        return {
          po_number: po,
          purchase_date_fmt: this.formatDate(o && (o.purchase_date || o.createdAt || o.date)),
          status_key: statusKey,
          status_text: this.statusLabelFromKey(statusKey),
          items_text: `${itemsCount} item(s)`,
          total_amount_fmt: total.toFixed(2),
          _raw: o
        };
      });
      this.setData({ orders: normalized }, () => this.applyFilters());
    } catch (e) {
      this.setData({ orders: [] });
    }
  },
  noop() {},
  closeOrderDetail() {
    this.setData({ showOrderDetail: false, selectedOrder: {}, selectedOrderItems: [], selectedOrderHistory: [] });
  },
  openOrderDetail(e) {
    const po = e.currentTarget.dataset.po;
    if (!po) return;
    const order = (this.data.orders || []).find(o => String(o.po_number) === String(po));
    const raw = order && order._raw ? order._raw : null;
    const items = Array.isArray(raw && raw.items) ? raw.items : [];
    const isDelivered = String((order && order.status_key) || this.normalizeStatusKey(raw && raw.status) || '').toLowerCase() === 'delivered';
    const itemsFmt = items.map((it, idx) => {
      const pid = it && it.product != null ? String(it.product) : '';
      const name = it && (it.product_name || it.name) ? String(it.product_name || it.name) : `Product #${it && it.product != null ? it.product : ''}`;
      const qty = Number(it && it.quantity != null ? it.quantity : 0) || 0;
      const unit = Number(it && it.unit_price != null ? it.unit_price : 0) || 0;
      const sub = Number(it && it.subtotal != null ? it.subtotal : (qty * unit)) || 0;
      return {
        __k: `i_${idx}_${pid}`,
        product_id: pid,
        can_review: isDelivered && !!pid,
        name,
        quantity: qty,
        unit_price_fmt: unit.toFixed(2),
        subtotal_fmt: sub.toFixed(2)
      };
    });
    const shipping = raw && raw.shipping_address ? String(raw.shipping_address) : '';
    const app = getApp && getApp();
    const user = (app && app.globalData && app.globalData.user) || wx.getStorageSync('user') || {};
    const customerName = user && (user.name || user.full_name || user.username) ? String(user.name || user.full_name || user.username) : '—';
    const customerEmail = user && user.email ? String(user.email) : '—';
    const shippedDate = this.formatDate(raw && (raw.shipped_date || raw.shippedDate));
    const cancelledDate = this.formatDate(raw && (raw.cancelled_date || raw.canceled_date || raw.cancelledDate));
    const purchaseDate = this.formatDate(raw && (raw.purchase_date || raw.createdAt || raw.date));
    const statusKey = order ? order.status_key : this.normalizeStatusKey(raw && raw.status);
    const historyRaw = Array.isArray(raw && raw.status_history) ? raw.status_history : [];
    const normalizeHistoryEvent = (st, dateIso, idx) => {
      const k = this.normalizeStatusKey(st);
      const ts = dateIso ? new Date(dateIso).getTime() : 0;
      return {
        __k: `h_${idx}_${String(dateIso || '')}_${k}`,
        status_key: k,
        status_text: this.statusLabelFromKey(k),
        date_fmt: this.formatDate(dateIso),
        _ts: isNaN(ts) ? 0 : ts
      };
    };
    let history = [];
    if (historyRaw.length) {
      history = historyRaw
        .filter(h => h && h.status)
        .map((h, idx) => normalizeHistoryEvent(h.status, h.date, idx))
        .filter(h => h.status_text || h.date_fmt)
        .sort((a, b) => (a._ts || 0) - (b._ts || 0));
    } else {
      const createdAt = raw && (raw.purchase_date || raw.createdAt || raw.date);
      history.push(normalizeHistoryEvent('pending', createdAt, 0));

      const updatedAt = raw && (raw.status_updated_at || raw.statusUpdatedAt);
      if (updatedAt && String(statusKey || '').toLowerCase() === 'hold') {
        history.push(normalizeHistoryEvent('hold', updatedAt, 1));
      }

      const shippedAt = raw && (raw.shipped_date || raw.shippedDate);
      if (shippedAt) history.push(normalizeHistoryEvent('shipped', shippedAt, 2));

      const cancelledAt = raw && (raw.cancelled_date || raw.canceled_date || raw.cancelledDate);
      if (cancelledAt) history.push(normalizeHistoryEvent('cancelled', cancelledAt, 3));

      const refundedAt = raw && (raw.refunded_date || raw.refundedDate);
      if (refundedAt) history.push(normalizeHistoryEvent('refunded', refundedAt, 4));
    }
    const selectedOrder = {
      po_number: order ? order.po_number : String(po),
      purchase_date_fmt: order ? order.purchase_date_fmt : purchaseDate,
      status_key: statusKey || 'pending',
      status_text: order ? order.status_text : this.statusLabelFromKey(statusKey),
      shipped_date_fmt: shippedDate || '—',
      cancelled_date_fmt: cancelledDate || '—',
      ticket_issue_date_fmt: '—',
      customer_name: customerName,
      customer_email: customerEmail,
      shipping_address: shipping,
      total_amount_fmt: order ? order.total_amount_fmt : (raw && raw.total_amount != null ? Number(raw.total_amount).toFixed(2) : '0.00')
    };
    this.setData({ showOrderDetail: true, selectedOrder, selectedOrderItems: itemsFmt, selectedOrderHistory: history });
  },
  goProductReviews(e) {
    const pid = e.currentTarget.dataset.pid;
    if (!pid) return;
    if (String(this.data.selectedOrder && this.data.selectedOrder.status_key || '').toLowerCase() !== 'delivered') return;
    this.setData({ showOrderDetail: false }, () => {
      wx.navigateTo({ url: `/pages/product/detail?id=${encodeURIComponent(pid)}&tab=reviews` });
    });
  },
  async createOrderFromCart() {
    try {
      const app = getApp && getApp();
      const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
      if (!token) { wx.setStorageSync('openLoginModal','1'); wx.switchTab({ url: '/pages/index/index' }); return; }
      const cartRes = await request('/api/cart/', 'GET');
      if (cartRes.statusCode !== 200 || !Array.isArray(cartRes.data) || !cartRes.data.length) {
        wx.showToast({ title: 'Cart is empty', icon: 'none' });
        return;
      }
      const items = cartRes.data.map(i => ({
        product: i.product || i.id,
        quantity: Number(i.quantity || 1),
        unit_price: Number((i.product_details && i.product_details.price) || 0)
      }));
      const total_amount = items.reduce((s, it) => s + it.quantity * it.unit_price, 0);
      const orderRes = await request('/api/orders/', 'POST', { items, total_amount });
      if (orderRes.statusCode === 201) {
        wx.showToast({ title: 'Order created', icon: 'success' });
        this.loadOrders();
      } else {
        wx.showToast({ title: 'Create failed', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  }
});
