const { request, absMedia, normalizeImage } = require('../../utils/request.js');
Page({
  data: {
    items: [],
    total: '0.00'
  },
  markCartChanged() {
    try {
      wx.setStorageSync('cartChanged', String(Date.now()));
    } catch (e) {}
  },
  onShow() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      wx.setStorageSync('openLoginModal', '1');
      wx.switchTab({ url: '/pages/index/index' });
      return;
    }
    this.loadCart();
  },
  recomputeTotal(items) {
    const total = (items || []).reduce((s, it) => s + Number(it.price || 0) * Number(it.quantity || 0), 0).toFixed(2);
    this.setData({ total });
  },
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/product/detail?id=${id}` });
  },
  async loadCart() {
    try {
      const res = await request('/api/cart/', 'GET');
      if (res.statusCode === 200 && Array.isArray(res.data)) {
        let items = res.data.map(i => {
          const d = i.product_details || {};
          return {
            id: String(i.product || i.id),
            name: d.product_name || '',
            price: Number(d.price || 0),
            quantity: Number(i.quantity || 1),
            thumbnail: d.thumbnail_url ? absMedia(d.thumbnail_url) : ''
          };
        });
        items = await Promise.all(items.map(async it => {
          const n = { ...it };
          if (n.thumbnail && n.thumbnail.startsWith('http://')) {
            n.thumbnail = await normalizeImage(n.thumbnail);
          }
          return n;
        }));
        this.setData({ items });
        this.recomputeTotal(items);
      } else {
        this.setData({ items: [], total: '0.00' });
      }
    } catch (e) {
      this.setData({ items: [], total: '0.00' });
    }
  },
  onQtyInput(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const val = String(e.detail && e.detail.value != null ? e.detail.value : '').trim();
    const list = this.data.items.slice();
    const idx = list.findIndex(x => String(x.id) === String(id));
    if (idx < 0) return;
    const n = { ...list[idx] };
    n._editingQty = val;
    list[idx] = n;
    this.setData({ items: list });
  },
  onQtyBlur(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    const list = this.data.items.slice();
    const idx = list.findIndex(x => String(x.id) === String(id));
    if (idx < 0) return;
    const cur = list[idx];
    const raw = cur && cur._editingQty != null ? String(cur._editingQty) : String(cur.quantity);
    let q = parseInt(raw, 10);
    if (isNaN(q)) q = Number(cur.quantity || 1);
    q = Math.max(1, Math.min(99, q));
    delete cur._editingQty;
    if (q === Number(cur.quantity || 1)) {
      list[idx] = { ...cur, quantity: q };
      this.setData({ items: list });
      return;
    }
    this.setQty(id, q);
  },
  async inc(e) {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) { wx.setStorageSync('openLoginModal','1'); wx.switchTab({ url: '/pages/index/index' }); return; }
    const id = e.currentTarget.dataset.id;
    const item = this.data.items.find(x => String(x.id) === String(id));
    if (!item) return;
    const q = Math.min(99, Number(item.quantity || 1) + 1);
    await this.setQty(id, q);
  },
  async dec(e) {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) { wx.setStorageSync('openLoginModal','1'); wx.switchTab({ url: '/pages/index/index' }); return; }
    const id = e.currentTarget.dataset.id;
    const item = this.data.items.find(x => String(x.id) === String(id));
    if (!item) return;
    const q = Math.max(1, Number(item.quantity || 1) - 1);
    await this.setQty(id, q);
  },
  async remove(e) {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) { wx.setStorageSync('openLoginModal','1'); wx.switchTab({ url: '/pages/index/index' }); return; }
    const id = e.currentTarget.dataset.id;
    await this.setQty(id, 0);
  },
  async setQty(id, quantity) {
    try {
      const res = await request('/api/cart/set-quantity/', 'POST', { product_id: id, quantity });
      if (res.statusCode === 200) {
        const list = this.data.items.slice();
        const idx = list.findIndex(x => String(x.id) === String(id));
        if (quantity <= 0) {
          const next = list.filter(x => String(x.id) !== String(id));
          this.setData({ items: next });
          this.recomputeTotal(next);
          this.markCartChanged();
          wx.showToast({ title: 'Removed', icon: 'none' });
          return;
        }
        if (idx >= 0) {
          list[idx] = { ...list[idx], quantity };
          delete list[idx]._editingQty;
          this.setData({ items: list });
          this.recomputeTotal(list);
          this.markCartChanged();
        } else {
          this.loadCart();
          this.markCartChanged();
        }
      } else if (res.statusCode === 401) {
        wx.setStorageSync('openLoginModal', '1');
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        wx.showToast({ title: 'Failed', icon: 'none' });
      }
    } catch (e) {}
  },
  async checkout() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) { wx.setStorageSync('openLoginModal','1'); wx.switchTab({ url: '/pages/index/index' }); return; }
    if (!this.data.items.length) return;
    const items = this.data.items.map(i => ({
      product: i.id,
      quantity: i.quantity,
      unit_price: i.price
    }));
    const total_amount = Number(this.data.total);
    try {
      const res = await request('/api/orders/', 'POST', { items, total_amount });
      if (res.statusCode === 201) {
        wx.showToast({ title: 'Order placed', icon: 'success' });
        this.loadCart();
        this.markCartChanged();
        wx.switchTab({ url: '/pages/orders/orders' });
      } else if (res.statusCode === 401) {
        wx.setStorageSync('openLoginModal', '1');
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        wx.showToast({ title: 'Order failed', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  }
});
