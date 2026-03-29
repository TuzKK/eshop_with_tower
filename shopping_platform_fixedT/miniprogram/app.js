App({
  globalData: {
    baseURL: "http://127.0.0.1:8000",
    token: "",
    user: null
  },
  onLaunch() {
    const token = wx.getStorageSync("token") || "";
    const user = wx.getStorageSync("user") || null;
    const storedBase = wx.getStorageSync("baseURL") || "";
    if (storedBase) {
      this.globalData.baseURL = storedBase;
    }
    this.globalData.token = token;
    this.globalData.user = user;
  },
  setToken(token) {
    this.globalData.token = token || "";
    wx.setStorageSync("token", this.globalData.token);
  },
  setUser(user) {
    this.globalData.user = user || null;
    wx.setStorageSync("user", this.globalData.user || null);
  },
  setBaseURL(url) {
    if (typeof url === 'string' && url) {
      this.globalData.baseURL = url;
      wx.setStorageSync('baseURL', url);
    }
  }
}); 
