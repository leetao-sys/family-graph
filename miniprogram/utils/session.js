/** 本地会话：token + 当前用户。小程序没有 Cookie，登录后把 token 存起来。 */
const TOKEN_KEY = "fg.token";
const USER_KEY = "fg.user";

function getToken() {
  try {
    return wx.getStorageSync(TOKEN_KEY) || "";
  } catch (e) {
    return "";
  }
}

function getUser() {
  try {
    return wx.getStorageSync(USER_KEY) || null;
  } catch (e) {
    return null;
  }
}

function setUser(user) {
  try {
    if (user) wx.setStorageSync(USER_KEY, user);
    else wx.removeStorageSync(USER_KEY);
  } catch (e) {
    /* 存储失败时忽略，下次启动会重新登录 */
  }
}

/** 保存登录响应（含 token），返回去掉 token 的用户对象。 */
function setSession(data) {
  if (!data) return null;
  if (data.token) wx.setStorageSync(TOKEN_KEY, data.token);
  const user = Object.assign({}, data);
  delete user.token;
  setUser(user);
  const app = getApp();
  if (app && app.globalData) app.globalData.user = user;
  return user;
}

function clear() {
  try {
    wx.removeStorageSync(TOKEN_KEY);
    wx.removeStorageSync(USER_KEY);
  } catch (e) {
    /* ignore */
  }
  const app = getApp();
  if (app && app.globalData) app.globalData.user = null;
}

module.exports = { getToken, getUser, setUser, setSession, clear };
