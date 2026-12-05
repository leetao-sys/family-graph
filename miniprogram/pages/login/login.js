const api = require("../../utils/api");
const session = require("../../utils/session");

const app = getApp();
const FALLBACK_VERSION = "v2.0.1";

Page({
  data: {
    wechatLoading: false,
    claiming: false,
    unbound: false,
    bindCode: "",
    codeInput: "",
    siteName: "家族关系图谱",
    version: FALLBACK_VERSION,
  },

  onLoad() {
    if (session.getToken()) {
      wx.switchTab({ url: "/pages/network/network" });
      return;
    }
    this.setData({
      siteName: app.globalData.siteName || "家族关系图谱",
    });
    const self = this;
    api
      .get("/api/public/settings", { auth: false })
      .then(function (settings) {
        if (settings && settings.site_name) self.setData({ siteName: settings.site_name });
      })
      .catch(function () {});
  },

  finishLogin(data) {
    session.setSession(data);
    app.globalData.user = session.getUser();
    this.setData({ wechatLoading: false, claiming: false, unbound: false });
    wx.switchTab({ url: "/pages/network/network" });
  },

  requestLogin() {
    const self = this;
    wx.login({
      success: function (res) {
        if (!res.code) {
          self.setData({ wechatLoading: false, claiming: false });
          wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
          return;
        }
        api
          .post("/api/auth/wechat/login", { code: res.code }, { auth: false })
          .then(function (data) {
            if (data.bound === false) {
              self.setData({
                wechatLoading: false,
                claiming: false,
                unbound: true,
                bindCode: data.bind_code || "",
              });
              return;
            }
            self.finishLogin(data);
          })
          .catch(function (err) {
            self.setData({ wechatLoading: false, claiming: false });
            wx.showToast({ title: err.message || "微信登录失败", icon: "none", duration: 2600 });
          });
      },
      fail: function () {
        self.setData({ wechatLoading: false, claiming: false });
        wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
      },
    });
  },

  wechatLogin() {
    if (this.data.wechatLoading || this.data.claiming) return;
    this.setData({ wechatLoading: true });
    this.requestLogin();
  },

  /** 管理员绑定后，点上方的微信按钮重新检查即可（wx.login 的 code 只能用一次） */
  onCodeInput(e) {
    this.setData({ codeInput: e.detail.value });
  },

  /** 管理员预先给了绑定码：输入后认领，可直接登录 */
  claim() {
    if (this.data.claiming || this.data.wechatLoading) return;
    const code = this.data.codeInput.trim();
    if (!code) {
      wx.showToast({ title: "请输入管理员给的绑定码", icon: "none" });
      return;
    }
    this.setData({ claiming: true });
    const self = this;
    wx.login({
      success: function (res) {
        if (!res.code) {
          self.setData({ claiming: false });
          wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
          return;
        }
        api
          .post("/api/auth/wechat/claim", { code: res.code, bind_code: code }, { auth: false })
          .then(function (data) {
            if (data.bound === false) {
              self.setData({
                claiming: false,
                unbound: true,
                bindCode: data.bind_code || self.data.bindCode,
              });
              return;
            }
            self.finishLogin(data);
          })
          .catch(function (err) {
            self.setData({ claiming: false });
            wx.showToast({ title: err.message || "绑定失败", icon: "none", duration: 2600 });
          });
      },
      fail: function () {
        self.setData({ claiming: false });
        wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
      },
    });
  },

  copyCode() {
    if (!this.data.bindCode) return;
    wx.setClipboardData({ data: this.data.bindCode });
  },
});
