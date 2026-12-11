const api = require("../../utils/api");
const session = require("../../utils/session");

const app = getApp();
const FALLBACK_VERSION = "v2.0.2";

Page({
  data: {
    wechatLoading: false,
    binding: false,
    unbound: false,
    accounts: [],
    accountIndex: 0,
    selectToken: "",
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
    this.setData({ wechatLoading: false, binding: false, unbound: false });
    wx.switchTab({ url: "/pages/network/network" });
  },

  requestLogin() {
    const self = this;
    wx.login({
      success: function (res) {
        if (!res.code) {
          self.setData({ wechatLoading: false, binding: false });
          wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
          return;
        }
        api
          .post("/api/auth/wechat/login", { code: res.code }, { auth: false })
          .then(function (data) {
            if (data.bound === false) {
              const accounts = data.accounts || [];
              self.setData({
                wechatLoading: false,
                binding: false,
                unbound: true,
                accounts: accounts,
                accountIndex: 0,
                selectToken: data.select_token || "",
              });
              return;
            }
            self.finishLogin(data);
          })
          .catch(function (err) {
            self.setData({ wechatLoading: false, binding: false });
            wx.showToast({ title: err.message || "微信登录失败", icon: "none", duration: 2600 });
          });
      },
      fail: function () {
        self.setData({ wechatLoading: false, binding: false });
        wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
      },
    });
  },

  wechatLogin() {
    if (this.data.wechatLoading || this.data.binding) return;
    this.setData({ wechatLoading: true });
    this.requestLogin();
  },

  onAccountChange(e) {
    this.setData({ accountIndex: Number(e.detail.value) });
  },

  bindAccount() {
    if (this.data.binding || this.data.wechatLoading) return;
    const account = this.data.accounts[this.data.accountIndex];
    if (!account) {
      wx.showToast({ title: "请选择账号", icon: "none" });
      return;
    }
    if (!this.data.selectToken) {
      wx.showToast({ title: "请重新微信登录", icon: "none" });
      return;
    }
    const self = this;
    wx.showModal({
      title: "确认绑定",
      content: "确认绑定到 " + account.label + "？",
      confirmText: "绑定",
      confirmColor: "#a53a29",
      success: function (res) {
        if (!res.confirm) return;
        self.setData({ binding: true });
        api
          .post(
            "/api/auth/wechat/bind-account",
            { select_token: self.data.selectToken, user_id: account.id, confirm: true },
            { auth: false }
          )
          .then(function (data) {
            self.finishLogin(data);
          })
          .catch(function (err) {
            self.setData({ binding: false });
            wx.showToast({ title: err.message || "绑定失败", icon: "none", duration: 2600 });
          });
      },
    });
  },
});
