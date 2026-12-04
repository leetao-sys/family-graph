const session = require("./utils/session");
const api = require("./utils/api");

App({
  globalData: {
    user: null,
    siteName: "家族关系图谱",
    types: [],
  },

  onLaunch() {
    this.globalData.user = session.getUser();
    let cached = "";
    try {
      cached = wx.getStorageSync("fg.siteName") || "";
    } catch (e) {
      cached = "";
    }
    if (cached) this.globalData.siteName = cached;
    // 站点名称是公开配置，未登录也能取
    api
      .get("/api/public/settings", { auth: false })
      .then((settings) => {
        if (settings && settings.site_name) {
          this.globalData.siteName = settings.site_name;
          wx.setStorageSync("fg.siteName", settings.site_name);
          wx.setNavigationBarTitle({ title: settings.site_name });
        }
      })
      .catch(() => {});
  },

  /** 登录/改密后更新全局用户 */
  setUser(user) {
    this.globalData.user = user;
    session.setUser(user);
  },

  logout() {
    session.clear();
    this.globalData.user = null;
    wx.reLaunch({ url: "/pages/login/login" });
  },
});
