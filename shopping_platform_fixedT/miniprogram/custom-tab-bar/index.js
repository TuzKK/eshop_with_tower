Component({
  data: {
    selected: 0,
    list: [
      { pagePath: 'pages/index/index', text: 'Home' },
      { pagePath: 'pages/cart/cart', text: 'Cart' },
      { pagePath: 'pages/orders/orders', text: 'Orders' }
    ]
  },
  lifetimes: {
    attached() {
      this.updateSelected();
    }
  },
  pageLifetimes: {
    show() {
      this.updateSelected();
    }
  },
  methods: {
    updateSelected() {
      const pages = getCurrentPages();
      const cur = pages[pages.length - 1];
      const routeRaw = cur && cur.route ? cur.route : '';
      const route = routeRaw.startsWith('/') ? routeRaw.slice(1) : routeRaw;
      const idx = this.data.list.findIndex(i => i.pagePath === route);
      if (idx >= 0 && idx !== this.data.selected) {
        this.setData({ selected: idx });
      }
    },
    onTabItemTap(e) {
      const idx = Number(e.currentTarget.dataset.index);
      if (isNaN(idx) || idx < 0 || idx >= this.data.list.length) return;
      const item = this.data.list[idx];
      if (!item || !item.pagePath) return;
      const pages = getCurrentPages();
      const cur = pages[pages.length - 1];
      const routeRaw = cur && cur.route ? cur.route : '';
      const route = routeRaw.startsWith('/') ? routeRaw.slice(1) : routeRaw;
      if (route === item.pagePath) return;
      wx.switchTab({ url: '/' + item.pagePath });
    }
  }
});
