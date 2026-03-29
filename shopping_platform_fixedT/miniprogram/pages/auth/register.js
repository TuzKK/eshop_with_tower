const app = getApp();
const { request } = require('../../utils/request.js');
Page({
  data: {
    name: '',
    email: '',
    password: '',
    address: ''
  },
  onInputName(e) { this.setData({ name: e.detail.value }); },
  onInputEmail(e) { this.setData({ email: e.detail.value }); },
  onInputPassword(e) { this.setData({ password: e.detail.value }); },
  onInputAddress(e) { this.setData({ address: e.detail.value }); },
  async register() {
    const { name, email, password, address } = this.data;
    if (!name || !email || !password || !address) {
      wx.showToast({ title: 'Please complete all fields', icon: 'none' });
      return;
    }
    try {
      const res = await request('/api/register/', 'POST', {
        username: email,
        full_name: name,
        email,
        password,
        address,
        is_customer: true
      });
      if (res.statusCode === 201) {
        const data = res.data || {};
        app.setToken(data.token || '');
        app.setUser({ id: data.user_id, name: data.name || data.username, address: address || '' });
        wx.showToast({ title: 'Account created', icon: 'success' });
        wx.switchTab({ url: '/pages/index/index' });
      } else {
        const msg = (res.data && res.data.error) ? res.data.error : 'Registration failed';
        wx.showToast({ title: msg, icon: 'none' });
      }
    } catch (e) {
      wx.showToast({ title: 'Network error', icon: 'none' });
    }
  }
});
