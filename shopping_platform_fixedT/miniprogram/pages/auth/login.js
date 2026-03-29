const app = getApp();
const { request } = require('../../utils/request.js');
Page({
  data: {
    username: '',
    password: '',
    user: null
  },
  onInputUsername(e) {
    this.setData({ username: e.detail.value });
  },
  onInputPassword(e) {
    this.setData({ password: e.detail.value });
  },
  async login() {
    const username = this.data.username.trim();
    const password = this.data.password;
    if (!username || !password) {
      wx.showToast({ title: 'Please enter information', icon: 'none' });
      return;
    }
    try {
      const res = await request('/api/login/', 'POST', { username, password });
      if (res.statusCode === 200) {
        const data = res.data || {};
        app.setToken(data.token || '');
        const user = { id: data.user_id, name: data.name || data.username, address: data.address || '' };
        app.setUser(user);
        this.setData({ user });
        wx.showToast({ title: 'Signed in', icon: 'success' });
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        const msg = (res.data && res.data.error) ? res.data.error : 'Sign in failed';
        wx.showToast({ title: msg, icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  }
});
