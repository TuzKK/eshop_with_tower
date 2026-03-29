const { request, absMedia, normalizeImage } = require('../../utils/request.js');
function normalizeReview(raw, fallbackKey) {
  const r = raw || {};
  const id = r.id != null ? r.id : (r.ID != null ? r.ID : (fallbackKey != null ? fallbackKey : null));
  const rating = r.rating != null ? Number(r.rating) : null;
  const rr = rating != null && !isNaN(rating) ? Math.max(0, Math.min(5, rating)) : null;
  const stars = rr != null ? ('★★★★★'.slice(0, Math.round(rr)) + '☆☆☆☆☆'.slice(0, 5 - Math.round(rr))) : '';
  const parentRaw = r.parent_review_id != null ? r.parent_review_id : (r.parentReviewId != null ? r.parentReviewId : null);
  const parentNum = parentRaw == null ? 0 : Number(parentRaw);
  const parent_review_id = parentNum && !isNaN(parentNum) ? parentNum : null;
  return {
    id,
    customer_name: r.customer_name ? r.customer_name : (r.customerName ? r.customerName : 'Anonymous'),
    comment: r.comment ? r.comment : '',
    rating: rr,
    stars,
    created_date: r.created_date ? r.created_date : '',
    created_at: r.created_at ? r.created_at : '',
    parent_review_id,
    is_followup: r.is_followup != null ? r.is_followup : 0,
    followup_note: r.followup_note ? r.followup_note : ''
  };
}
Page({
  data: {
    id: '',
    product: {},
    recs: [],
    cartQty: 0,
    reviews: [],
    displayReviews: [],
    selectedTab: 'desc'
  },
  onLoad(options) {
    const id = options.id || '';
    const tab = options.tab || '';
    const selectedTab = tab === 'reviews' ? 'reviews' : 'desc';
    this.setData({ id, selectedTab });
    if (id) this.loadDetail(id);
  },
  async loadReviews(productId) {
    try {
      let next = `/api/products/${productId}/reviews/`;
      const all = [];
      while (next) {
        const res = await request(next, 'GET');
        const data = res.data;
        if (Array.isArray(data)) {
          data.forEach(r => all.push(r));
          next = '';
        } else {
          const page = (data && data.results) ? data.results : [];
          page.forEach(r => all.push(r));
          next = (data && data.next) ? data.next : '';
        }
        if (all.length > 2000) break;
      }
      const reviews = (all || []).map((r, idx) => normalizeReview(r, `r_${productId}_${idx}`));
      const mergedById = {};
      (this.data.reviews || []).forEach(r => {
        if (!r || r.id == null) return;
        mergedById[String(r.id)] = r;
      });
      reviews.forEach(r => {
        if (!r || r.id == null) return;
        mergedById[String(r.id)] = r;
      });
      const merged = Object.keys(mergedById).map(k => mergedById[k]).sort((a, b) => {
        const da = a && a.created_at ? new Date(a.created_at).getTime() : 0;
        const db = b && b.created_at ? new Date(b.created_at).getTime() : 0;
        return db - da;
      });
      const product = this.data.product ? { ...this.data.product, review_count: merged.length } : this.data.product;
      this.setData({ product, reviews: merged }, () => this.updateDisplayReviews());
    } catch (e) {}
  },
  updateDisplayReviews() {
    const reviews = Array.isArray(this.data.reviews) ? this.data.reviews : [];
    const flat = reviews.map((r, idx) => {
      const raw = r ? r.parent_review_id : null;
      const pidNum = raw == null ? 0 : Number(raw);
      return { ...r, indentRpx: pidNum && !isNaN(pidNum) && pidNum > 0 ? 24 : 0, __k: `k_${idx}_${String(r && r.id != null ? r.id : '')}` };
    });
    this.setData({ displayReviews: flat });
  },
  async loadDetail(id) {
    try {
      const res = await request(`/api/products/${id}/`, 'GET');
      const p = res.data || {};
      let images = [];
      if (p.thumbnail_url) images.push(absMedia(p.thumbnail_url));
      if (Array.isArray(p.photos)) p.photos.forEach(u => images.push(absMedia(u)));
      const rating = Number(p.avg_rating || 0);
      const full = Math.round(rating);
      const stars = '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
      const product = {
        id: String(p.id || id),
        name: p.product_name || p.name || '',
        price: Number(p.price || 0).toFixed(2),
        description: p.description || '',
        thumbnail: p.thumbnail_url ? absMedia(p.thumbnail_url) : '',
        images: images.length ? images : [p.thumbnail_url ? absMedia(p.thumbnail_url) : ''],
        brand: p.brand || '',
        category_name: p.category_name || '',
        review_count: p.review_count || 0,
        stars,
        weight: p.weight || '',
        dimensions: p.dimensions || '',
        warranty: p.warranty || '',
        tags: p.tags || ''
      };
      const rawReviews = Array.isArray(p.reviews) ? p.reviews : [];
      const preReviews = rawReviews.map((r, idx) => normalizeReview(r, `p_${id}_${idx}`));
      this.setData({ product, reviews: preReviews, cartQty: 0 }, () => this.updateDisplayReviews());
      this.refreshCartQty();
      this.loadRecs(id);
      this.loadReviews(id);
    } catch (e) {
      this.setData({ product: {} });
    }
  },
  switchTab(e) {
    const v = e.currentTarget.dataset.tab;
    if (!v) return;
    this.setData({ selectedTab: v }, () => {
      if (v === 'reviews' && this.data.id) {
        this.loadReviews(this.data.id);
      }
    });
  },
  async onImageError(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (isNaN(idx) || !this.data.product || !Array.isArray(this.data.product.images)) return;
    const cur = this.data.product.images[idx];
    if (!cur || !cur.startsWith('http://')) return;
    try {
      const local = await normalizeImage(cur);
      if (local) {
        const key = `product.images[${idx}]`;
        this.setData({ [key]: local });
      }
    } catch (_) {}
  },
  async onRecImgError(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (isNaN(idx) || !Array.isArray(this.data.recs)) return;
    const rec = this.data.recs[idx];
    if (!rec || !rec.thumbnail || !rec.thumbnail.startsWith('http://')) return;
    try {
      const local = await normalizeImage(rec.thumbnail);
      if (local) {
        const key = `recs[${idx}].thumbnail`;
        this.setData({ [key]: local });
      }
    } catch (_) {}
  },
  onPickRating(e) {
    const v = Number(e.currentTarget.dataset.val || 0);
    this.setData({ reviewRating: Math.max(1, Math.min(5, v)) });
  },
  onReviewText(e) {
    this.setData({ reviewText: e.detail.value });
  },
  async submitReview() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      wx.setStorageSync('openLoginModal', '1');
      wx.switchTab({ url: '/pages/index/index' });
      return;
    }
    const rating = Number(this.data.reviewRating || 0);
    const comment = (this.data.reviewText || '').trim();
    if (!rating || !comment) { wx.showToast({ title: 'Enter rating and text', icon: 'none' }); return; }
    try {
      const res = await request(`/api/products/${this.data.id}/reviews/`, 'POST', { rating, comment });
      if (res.statusCode === 201) {
        this.setData({ reviewRating: 0, reviewText: '' });
        this.loadReviews(this.data.id);
        wx.showToast({ title: 'Submitted', icon: 'success' });
      } else if (res.statusCode === 401) {
        wx.setStorageSync('openLoginModal', '1');
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        let msg = 'Failed';
        const d = res.data;
        if (typeof d === 'string' && d.trim()) {
          msg = d.trim();
        } else if (d && typeof d === 'object') {
          if (d.detail) msg = String(d.detail);
          else if (d.error) msg = String(d.error);
          else if (d.message) msg = String(d.message);
          else {
            const keys = Object.keys(d);
            if (keys.length) {
              const v = d[keys[0]];
              if (Array.isArray(v) && v.length) msg = String(v[0]);
              else if (v != null) msg = String(v);
            }
          }
        }
        wx.showToast({ title: msg, icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  },
  async loadRecs(id) {
    try {
      const res = await request(`/api/products/${id}/recommendations/`, 'GET');
      const arr = Array.isArray(res.data) ? res.data : [];
      const recsRaw = arr.map(p => {
        const rating = Number(p.avg_rating || 0);
        const full = Math.round(rating);
        const stars = '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
        return {
          id: String(p.id),
          name: p.product_name || p.name,
          price: Number(p.price || 0).toFixed(2),
          thumbnail: p.thumbnail_url ? absMedia(p.thumbnail_url) : '',
          stars
        };
      });
      const recs = await Promise.all(recsRaw.map(async it => {
        const n = { ...it };
        if (n.thumbnail && n.thumbnail.startsWith('http://')) {
          n.thumbnail = await normalizeImage(n.thumbnail);
        }
        return n;
      }));
      this.setData({ recs });
    } catch (e) {
      this.setData({ recs: [] });
    }
  },
  refreshCartQty() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) return;
    request('/api/cart/', 'GET').then(res => {
      if (res.statusCode !== 200 || !Array.isArray(res.data)) return;
      const rec = res.data.find(i => String(i.product || i.id) === String(this.data.id));
      this.setData({ cartQty: rec ? Number(rec.quantity || 0) : 0 });
    }).catch(()=>{});
  },
  async addToCart() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      wx.setStorageSync('openLoginModal', '1');
      wx.switchTab({ url: '/pages/index/index' });
      return;
    }
    const id = this.data.id;
    if (!id) return;
    try {
      const res = await request('/api/cart/', 'POST', { product_id: id, quantity: 1 });
      if (res.statusCode === 201) {
        const q = Number(this.data.cartQty || 0) + 1;
        this.setData({ cartQty: q });
        const pages = getCurrentPages();
        const prev = pages.find(p => p.route === 'pages/index/index');
        if (prev && typeof prev.refreshCartCounts === 'function') prev.refreshCartCounts();
        wx.showToast({ title: 'Added', icon: 'success' });
      } else if (res.statusCode === 401) {
        wx.setStorageSync('openLoginModal', '1');
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        wx.showToast({ title: 'Failed', icon: 'none' });
      }
    } catch (e2) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  },
  async incQty() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      wx.setStorageSync('openLoginModal', '1');
      wx.switchTab({ url: '/pages/index/index' });
      return;
    }
    const q = Number(this.data.cartQty || 0) + 1;
    const res = await request('/api/cart/set-quantity/', 'POST', { product_id: this.data.id, quantity: q });
    if (res.statusCode === 200) {
      this.setData({ cartQty: q });
      const pages = getCurrentPages();
      const prev = pages.find(p => p.route === 'pages/index/index');
      if (prev && typeof prev.refreshCartCounts === 'function') prev.refreshCartCounts();
    }
  },
  async decQty() {
    const app = getApp && getApp();
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    if (!token) {
      wx.setStorageSync('openLoginModal', '1');
      wx.switchTab({ url: '/pages/index/index' });
      return;
    }
    const q = Math.max(0, Number(this.data.cartQty || 0) - 1);
    const res = await request('/api/cart/set-quantity/', 'POST', { product_id: this.data.id, quantity: q });
    if (res.statusCode === 200) {
      this.setData({ cartQty: q });
      const pages = getCurrentPages();
      const prev = pages.find(p => p.route === 'pages/index/index');
      if (prev && typeof prev.refreshCartCounts === 'function') prev.refreshCartCounts();
    }
  },
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/product/detail?id=${id}` });
  }
});
