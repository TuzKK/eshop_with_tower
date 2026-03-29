const { request, absMedia, normalizeImage } = require('../../utils/request.js');
Page({
  data: {
    products: [],
    query: '',
    isLoggedIn: false,
    displayName: 'Guest',
    Username: 'Guest',
    cartMap: {},
    showLogin: false,
    showRegister: false,
    loginEmail: '',
    loginPassword: '',
    regName: '',
    regEmail: '',
    regPassword: '',
    regAddress: '',
    categories: [],
    categoryIndex: 0,
    selectedCategory: '',
    selectedCategoryName: '',
    minPrice: '',
    maxPrice: '',
    minSlider: 0,
    maxSlider: 1400,
    maxSliderValue: 1400,
    // dual range UI (px)
    rangeLeftPx: 0,
    rangeWidthPx: 0,
    leftHandlePx: 0,
    rightHandlePx: 0,
    _rangeBoxLeft: 0,
    _rangeBoxWidth: 0,
    _activeHandle: '',
    next: '',
    loading: false,
    hasMore: true,
    sortIndex: 0,
    sortOptions: [
      { key: 'default', label: 'Default' },
      { key: 'price_asc', label: 'Price ↑' },
      { key: 'price_desc', label: 'Price ↓' },
      { key: 'rating_desc', label: 'Rating ↓' }
    ],
    showFilters: false,
    tagsOptions: [],
    selectedTags: [],
    selectedTagsSet: {}
  },
  onLoad() {
    this.loadCategories().then(() => this.refresh());
  },
  onShow() {
    const app = getApp && getApp();
    const user = (app && app.globalData && app.globalData.user) || wx.getStorageSync('user') || null;
    const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
    this.setData({
      isLoggedIn: !!token,
      displayName: user && user.name ? user.name : 'Guest',
      Username: user && user.name ? user.name : 'Guest'
    });
    const need = wx.getStorageSync('openLoginModal') || '';
    if (need === '1' && !token) {
      wx.removeStorageSync('openLoginModal');
      this.openLogin();
    }
    const cartChanged = wx.getStorageSync('cartChanged') || '';
    if (token) {
      if (cartChanged) wx.removeStorageSync('cartChanged');
      this.refreshCartCounts();
    }
  },
  onInput(e) {
    this.setData({ query: e.detail.value });
  },
  onMinPrice(e) {
    this.setData({ minPrice: e.detail.value });
  },
  onMaxPrice(e) {
    this.setData({ maxPrice: e.detail.value });
  },
  onPickCategory(e) {
    const idx = Number(e.detail.value || 0);
    const cat = this.data.categories[idx];
    this.setData({ 
      categoryIndex: idx, 
      selectedCategory: cat ? String(cat.id) : '', 
      selectedCategoryName: cat ? cat.name : '' 
    });
  },
  search() {
    this.refresh();
  },
  onPickSort(e) {
    const idx = Number(e.detail.value || 0);
    this.setData({ sortIndex: idx });
    this.applySort();
  },
  stopTap() {},
  toggleFilters() {
    const willShow = !this.data.showFilters;
    this.setData({ showFilters: willShow }, () => {
      if (willShow) {
        wx.nextTick(() => this.measureRangeTrack());
      }
    });
  },
  measureRangeTrack() {
    const q = wx.createSelectorQuery();
    q.select('#rangeTrack').boundingClientRect();
    q.exec(res => {
      const box = res && res[0];
      if (!box) return;
      const left = box.left || 0;
      const width = box.width || 0;
      this.setData({ _rangeBoxLeft: left, _rangeBoxWidth: width }, () => this.syncRangeUI());
    });
  },
  syncRangeUI() {
    const w = this.data._rangeBoxWidth || 0;
    if (!w) return;
    const max = Number(this.data.maxSlider) || 1400;
    const minV = Math.max(0, Math.min(Number(this.data.minSlider) || 0, max));
    const maxV = Math.max(minV, Math.min(Number(this.data.maxSliderValue) || max, max));
    const l = Math.round((minV / max) * w);
    const r = Math.round((maxV / max) * w);
    const handleHalf = 10; // px, keep in sync with CSS
    this.setData({
      leftHandlePx: l,
      rightHandlePx: r,
      rangeLeftPx: l,
      rangeWidthPx: Math.max(0, r - l)
    });
  },
  onRangeTouchStart(e) {
    const handle = e.target && e.target.dataset && e.target.dataset.handle;
    if (handle === 'left' || handle === 'right') {
      this.setData({ _activeHandle: handle });
    } else {
      // Click on track: choose nearest handle
      const x = e.touches && e.touches[0] && e.touches[0].clientX;
      if (typeof x !== 'number') return;
      const rel = x - (this.data._rangeBoxLeft || 0);
      const mid = this.data.leftHandlePx + (this.data.rightHandlePx - this.data.leftHandlePx) / 2;
      this.setData({ _activeHandle: (rel <= mid) ? 'left' : 'right' });
    }
    this.onRangeTouchMove(e);
  },
  onRangeTouchMove(e) {
    if (!this.data._activeHandle) return;
    const x = e.touches && e.touches[0] && e.touches[0].clientX;
    if (typeof x !== 'number') return;
    const left = this.data._rangeBoxLeft || 0;
    const w = this.data._rangeBoxWidth || 0;
    const rel = Math.max(0, Math.min(x - left, w));
    const max = Number(this.data.maxSlider) || 1400;
    const val = Math.round((rel / w) * max);
    if (this.data._activeHandle === 'left') {
      const newMin = Math.min(val, Number(this.data.maxSliderValue));
      this.setData({ minSlider: newMin, minPrice: String(newMin) }, () => this.syncRangeUI());
    } else {
      const newMax = Math.max(val, Number(this.data.minSlider));
      this.setData({ maxSliderValue: newMax, maxPrice: String(newMax) }, () => this.syncRangeUI());
    }
  },
  onRangeTouchEnd() {
    this.setData({ _activeHandle: '' });
  },
  onMinSlide(e) {
    const v = Number(e.detail.value || 0);
    const maxv = this.data.maxSliderValue;
    this.setData({ minSlider: Math.min(v, maxv), minPrice: String(Math.min(v, maxv)) });
  },
  onMaxSlide(e) {
    const v = Number(e.detail.value || 0);
    const minv = this.data.minSlider;
    const clamped = Math.max(v, minv);
    this.setData({ maxSliderValue: clamped, maxPrice: String(clamped) });
  },
  onMinSlideEnd(e) {
    this.onMinSlide(e);
  },
  onMaxSlideEnd(e) {
    this.onMaxSlide(e);
  },
  toggleTag(e) {
    const tag = e.currentTarget.dataset.tag;
    if (!tag) return;
    const sel = new Set(this.data.selectedTags);
    if (sel.has(tag)) sel.delete(tag); else sel.add(tag);
    const arr = Array.from(sel);
    const setMap = {};
    arr.forEach(t => setMap[t] = true);
    this.setData({ selectedTags: arr, selectedTagsSet: setMap });
  },
  resetFilters() {
    const setMap = {};
    this.setData({
      categoryIndex: 0,
      selectedCategory: '',
      selectedCategoryName: '',
      minPrice: '',
      maxPrice: '',
      minSlider: 0,
      maxSliderValue: this.data.maxSlider,
      selectedTags: [],
      selectedTagsSet: setMap
    }, () => {
      this.syncRangeUI();
    });
  },
  applyFilters() {
    this.setData({ showFilters: false });
    this.refresh();
  },
  async loadCategories() {
    try {
      const res = await request('/api/categories/', 'GET');
      if (res.statusCode === 200) {
        const cats = [{ id: '', name: 'All Categories' }].concat(
          (res.data || []).map(c => ({ id: String(c.id), name: c.category_name || c.name }))
        );
        this.setData({ categories: cats, categoryIndex: 0, selectedCategory: '', selectedCategoryName: '' });
      }
    } catch (e) {}
  },
  async refresh() {
    this.setData({ products: [], next: '', hasMore: true });
    await this.loadMore(true);
  },
  async loadMore(reset = false) {
    if (this.data.loading || !this.data.hasMore) return;
    this.setData({ loading: true });
    try {
      let next = this.data.next;
      if (!next) {
        const params = [];
        const { query, selectedCategoryName, minPrice, maxPrice, selectedTags } = this.data;
        let qCombined = (query || '').trim();
        if (selectedTags && selectedTags.length) {
          qCombined = (qCombined + ' ' + selectedTags.join(' ')).trim();
        }
        if (qCombined) params.push('q=' + encodeURIComponent(qCombined));
        if (selectedCategoryName) params.push('category=' + encodeURIComponent(selectedCategoryName));
        if (minPrice) params.push('min_price=' + encodeURIComponent(minPrice));
        if (maxPrice) params.push('max_price=' + encodeURIComponent(maxPrice));
        // Hint server to return smaller first page to reduce payload
        params.push('page_size=8');
        next = '/api/products/' + (params.length ? ('?' + params.join('&')) : '');
      }
      const res = await request(next, 'GET');
      const all = [];
      let newNext = '';
      if (Array.isArray(res.data)) {
        res.data.forEach(p => all.push(p));
        newNext = '';
      } else {
        const page = res.data.results || [];
        page.forEach(p => all.push(p));
        newNext = res.data.next || '';
      }
      // Prepare cart quantity map
      const cartMap = this.data.cartMap || {};
      let normalized = all.map(p => {
        const t = p.thumbnail_url ? absMedia(p.thumbnail_url) : '';
        const rating = Number(p.avg_rating || 0);
        const full = Math.round(rating);
        const stars = '★★★★★'.slice(0, full) + '☆☆☆☆☆'.slice(0, 5 - full);
        return {
          id: String(p.id),
          name: p.product_name || p.name,
          price: Number(p.price || 0).toFixed(2),
          thumbnail: t || '',
          stars,
          rating,
          tags: (p.tags || '').split(',').map(s => s.trim()).filter(Boolean),
          cartQty: Number(cartMap[String(p.id)] || 0)
        };
      });
      
      const tagSet = new Set(this.data.tagsOptions || []);
      normalized.forEach(it => (it.tags || []).forEach(t => tagSet.add(t)));
      let tagsOptions = Array.from(tagSet).sort((a,b)=>a.localeCompare(b));
      if (tagsOptions.length > 20) tagsOptions = tagsOptions.slice(0, 20);
      this.setData({ 
        products: reset ? normalized : this.data.products.concat(normalized),
        next: newNext,
        hasMore: !!newNext,
        tagsOptions
      });
      this.applySort();
      // If logged in, ensure we have latest cart counts
      const app = getApp && getApp();
      const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
      if (token) {
        this.refreshCartCounts();
      }
    } catch (e) {
      this.setData({ products: [] });
    }
    this.setData({ loading: false });
  },
  refreshCartCounts() {
    request('/api/cart/', 'GET').then(res => {
      if (res.statusCode !== 200 || !Array.isArray(res.data)) return;
      const map = {};
      res.data.forEach(i => { map[String(i.product || i.id)] = Number(i.quantity || 0); });
      const list = (this.data.products || []).map(it => ({ ...it, cartQty: Number(map[String(it.id)] || 0) }));
      this.setData({ cartMap: map, products: list });
    }).catch(()=>{});
  },
  applySort() {
    const opt = this.data.sortOptions[this.data.sortIndex] || this.data.sortOptions[0];
    const key = opt.key;
    const arr = [...this.data.products];
    if (key === 'price_asc') {
      arr.sort((a, b) => Number(a.price) - Number(b.price));
    } else if (key === 'price_desc') {
      arr.sort((a, b) => Number(b.price) - Number(a.price));
    } else if (key === 'rating_desc') {
      arr.sort((a, b) => Number(b.rating || 0) - Number(a.rating || 0));
    }
    this.setData({ products: arr });
  },
  async onImgError(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (isNaN(idx) || idx < 0 || idx >= this.data.products.length) return;
    try {
      const cur = this.data.products[idx];
      if (!cur || !cur.thumbnail) return;
      if (!cur.thumbnail.startsWith('http://')) return;
      const local = await normalizeImage(cur.thumbnail);
      if (local) {
        const key = `products[${idx}].thumbnail`;
        this.setData({ [key]: local });
      }
    } catch (err) {}
  },
  onAccountTap() {
    if (!this.data.isLoggedIn) {
      this.openLogin();
    }
  },
  openLogin() { this.setData({ showLogin: true, showRegister: false }); },
  openRegister() { this.setData({ showRegister: true, showLogin: false }); },
  closeModals() { this.setData({ showLogin: false, showRegister: false }); },
  switchToRegister() { this.setData({ showRegister: true, showLogin: false }); },
  switchToLogin() { this.setData({ showRegister: false, showLogin: true }); },
  noop() {},
  onLoginEmail(e){ this.setData({ loginEmail: e.detail.value }); },
  onLoginPassword(e){ this.setData({ loginPassword: e.detail.value }); },
  onRegName(e){ this.setData({ regName: e.detail.value }); },
  onRegEmail(e){ this.setData({ regEmail: e.detail.value }); },
  onRegPassword(e){ this.setData({ regPassword: e.detail.value }); },
  onRegAddress(e){ this.setData({ regAddress: e.detail.value }); },
  async submitLogin() {
    const username = (this.data.loginEmail || '').trim();
    const password = this.data.loginPassword || '';
    if (!username || !password) { wx.showToast({ title: 'Enter info', icon: 'none' }); return; }
    try {
      const res = await request('/api/login/', 'POST', { username, password });
      if (res.statusCode === 200) {
        const data = res.data || {};
        const app = getApp && getApp();
        app.setToken(data.token || '');
        app.setUser({ id: data.user_id, name: data.name || data.username, address: data.address || '' });
        this.setData({ isLoggedIn: true, displayName: data.name || data.username, Username: data.name || data.username, showLogin: false });
        wx.showToast({ title: 'Signed in', icon: 'success' });
      } else {
        wx.showToast({ title: (res.data && res.data.error) ? res.data.error : 'Sign in failed', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  },
  async submitRegister() {
    const name = (this.data.regName || '').trim();
    const email = (this.data.regEmail || '').trim();
    const password = this.data.regPassword || '';
    const address = (this.data.regAddress || '').trim();
    if (!name || !email || !password || !address) { wx.showToast({ title: 'Complete all', icon: 'none' }); return; }
    try {
      const res = await request('/api/register/', 'POST', { username: email, full_name: name, email, password, address, is_customer: true });
      if (res.statusCode === 201) {
        const data = res.data || {};
        const app = getApp && getApp();
        app.setToken(data.token || '');
        app.setUser({ id: data.user_id, name: data.name || data.username, address: address || '' });
        this.setData({ isLoggedIn: true, displayName: data.name || data.username, Username: data.name || data.username, showRegister: false });
        wx.showToast({ title: 'Account created', icon: 'success' });
      } else {
        wx.showToast({ title: (res.data && res.data.error) ? res.data.error : 'Registration failed', icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  },
  logout() {
    const app = getApp && getApp();
    app.setToken('');
    app.setUser(null);
    this.setData({ isLoggedIn: false, displayName: 'Guest', Username: 'Guest' });
    wx.showToast({ title: 'Logged out', icon: 'none' });
  },
  goDetail(e) {
    const id = e.currentTarget.dataset.id;
    if (!id) return;
    wx.navigateTo({ url: `/pages/product/detail?id=${id}` });
  },
  incQty(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (isNaN(idx)) return;
    const list = this.data.products.slice();
    const item = list[idx];
    if (!item) return;
    const newQty = Math.min(99, Number(item.cartQty || 0) + 1);
    this.setQuantity(item.id, newQty, idx);
  },
  decQty(e) {
    const idx = Number(e.currentTarget.dataset.index);
    if (isNaN(idx)) return;
    const list = this.data.products.slice();
    const item = list[idx];
    if (!item) return;
    const newQty = Math.max(0, Number(item.cartQty || 0) - 1);
    this.setQuantity(item.id, newQty, idx);
  },
  async setQuantity(productId, quantity, indexHint) {
    try {
      const app = getApp && getApp();
      const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
      if (!token) { this.openLogin(); return; }
      const res = await request('/api/cart/set-quantity/', 'POST', { product_id: productId, quantity });
      if (res.statusCode === 200) {
        const list = this.data.products.slice();
        const idx = Number(indexHint);
        if (!isNaN(idx) && list[idx] && String(list[idx].id) === String(productId)) {
          list[idx].cartQty = quantity;
          this.setData({ products: list });
        } else {
          // fallback refresh
          this.refreshCartCounts();
        }
      } else if (res.statusCode === 401) {
        this.openLogin();
      }
    } catch (e) {}
  },
  async addToCart(e) {
    const id = e.currentTarget.dataset.id;
    const idx = Number(e.currentTarget.dataset.index);
    const qty = 1;
    if (!id) return;
    try {
      const app = getApp && getApp();
      const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
      if (!token) {
        this.openLogin();
        return;
      }
      const res = await request('/api/cart/', 'POST', { product_id: id, quantity: qty });
      if (res.statusCode === 201) {
        // After first add, show quantity control with 1
        const list = this.data.products.slice();
        if (!isNaN(idx) && list[idx] && String(list[idx].id) === String(id)) {
          list[idx].cartQty = Number(list[idx].cartQty || 0) + qty;
          this.setData({ products: list });
        } else {
          this.refreshCartCounts();
        }
        wx.showToast({ title: 'Added', icon: 'success' });
      } else if (res.statusCode === 401) {
        this.openLogin();
      } else {
        wx.showToast({ title: 'Failed', icon: 'none' });
      }
    } catch (e2) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  },
  toggleLoginPwd() {
    this.setData({ showLoginPwd: !this.data.showLoginPwd });
  },
  toggleRegPwd() {
    this.setData({ showRegPwd: !this.data.showRegPwd });
  },
  onReachBottom() {
    this.loadMore();
  }
});
