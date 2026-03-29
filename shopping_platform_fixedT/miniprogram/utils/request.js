const app = getApp();
function buildURL(path) {
  if (!path) return app.globalData.baseURL;
  if (path.startsWith('http')) return path;
  return app.globalData.baseURL + path;
}
function request(path, method = 'GET', data = {}) {
  const headers = { 'Content-Type': 'application/json' };
  const token = (app && app.globalData && app.globalData.token) || wx.getStorageSync('token') || '';
  if (token) headers['Authorization'] = 'Token ' + token;
  return new Promise((resolve, reject) => {
    wx.request({
      url: buildURL(path),
      method,
      data,
      header: headers,
      timeout: 12000,
      success: (res) => resolve(res),
      fail: (err) => reject(err)
    });
  });
}
function absMedia(url) {
  if (!url) return '';
  if (url.startsWith('http')) return url;
  return buildURL(url);
}
function urlExt(url) {
  const u = (url || '').toLowerCase();
  if (u.endsWith('.png')) return '.png';
  if (u.endsWith('.webp')) return '.webp';
  if (u.endsWith('.gif')) return '.gif';
  if (u.endsWith('.jpg')) return '.jpg';
  if (u.endsWith('.jpeg')) return '.jpeg';
  return '.jpg';
}
function simpleHash(str) {
  let h = 0;
  for (let i = 0; i < (str || '').length; i++) {
    h = ((h << 5) - h + str.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}
function downloadToLocal(url) {
  return new Promise((resolve) => {
    if (!url) return resolve('');
    const ext = urlExt(url);
    const name = `img_${simpleHash(url)}${ext}`;
    const base = `${wx.env.USER_DATA_PATH}/${name}`;
    const fs = wx.getFileSystemManager();
    try {
      fs.accessSync(base);
      return resolve(base);
    } catch (e) {}
    wx.downloadFile({
      url,
      timeout: 5000,
      success: (res) => {
        const tempPath = res.tempFilePath || '';
        if (!tempPath) return resolve('');
        // Persist to USER_DATA_PATH for reuse
        try {
          fs.saveFile({
            tempFilePath: tempPath,
            filePath: base,
            success: () => resolve(base),
            fail: () => resolve(tempPath)
          });
        } catch (e) {
          resolve(tempPath);
        }
      },
      fail: () => resolve('')
    });
  });
}
async function normalizeImage(url) {
  if (!url) return '';
  if (url.startsWith('https://') || url.startsWith('data:')) return url;
  if (url.startsWith('/')) return buildURL(url);
  if (url.startsWith('http://')) {
    const local = await downloadToLocal(url);
    return local || '';
  }
  return url;
}
module.exports = { request, absMedia, buildURL, normalizeImage };
