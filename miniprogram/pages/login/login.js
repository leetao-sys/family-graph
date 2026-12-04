const api = require("../../utils/api");
const session = require("../../utils/session");

const app = getApp();

Page({
  data: {
    username: "",
    password: "",
    loading: false,
    wechatLoading: false,
    bindVisible: false,
    bindToken: "",
    bindUsername: "",
    bindPassword: "",
    bindLoading: false,
    siteName: "家族关系图谱",
    testAccount: null,
    version: "v1.0.0",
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
        if (!settings) return;
        self.setData({
          siteName: settings.site_name || self.data.siteName,
          testAccount: settings.test_account || null,
        });
      })
      .catch(function () {});
  },

  fillTestAccount() {
    const account = this.data.testAccount;
    if (!account) return;
    this.setData({ username: account.username, password: account.password });
  },

  onUsername(e) {
    this.setData({ username: e.detail.value });
  },

  onPassword(e) {
    this.setData({ password: e.detail.value });
  },

  onBindUsername(e) {
    this.setData({ bindUsername: e.detail.value });
  },

  onBindPassword(e) {
    this.setData({ bindPassword: e.detail.value });
  },

  finishLogin(data) {
    session.setSession(data);
    app.globalData.user = session.getUser();
    this.setData({ loading: false, wechatLoading: false, bindLoading: false, bindVisible: false });
    if (data.must_change_password) {
      wx.reLaunch({ url: "/pages/password/password?forced=1" });
      return;
    }
    wx.switchTab({ url: "/pages/network/network" });
  },

  submit() {
    if (this.data.loading) return;
    const username = this.data.username.trim();
    const password = this.data.password;
    if (!username) {
      wx.showToast({ title: "请输入账号", icon: "none" });
      return;
    }
    if (!password) {
      wx.showToast({ title: "请输入密码", icon: "none" });
      return;
    }
    this.setData({ loading: true });
    api
      .post("/api/auth/login", { username: username, password: password }, { auth: false })
      .then((data) => {
        this.finishLogin(data);
      })
      .catch((err) => {
        this.setData({ loading: false });
        wx.showToast({ title: err.message || "登录失败", icon: "none", duration: 2600 });
      });
  },

  wechatLogin() {
    if (this.data.wechatLoading) return;
    if (!wx.login) {
      wx.showToast({ title: "当前微信版本不支持一键登录", icon: "none" });
      return;
    }
    this.setData({ wechatLoading: true });
    wx.login({
      success: (res) => {
        if (!res.code) {
          this.setData({ wechatLoading: false });
          wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
          return;
        }
        api
          .post("/api/auth/wechat/login", { code: res.code }, { auth: false })
          .then((data) => {
            if (data.bound === false) {
              this.setData({
                wechatLoading: false,
                bindVisible: true,
                bindToken: data.bind_token,
                bindUsername: this.data.username,
                bindPassword: "",
              });
              return;
            }
            this.finishLogin(data);
          })
          .catch((err) => {
            this.setData({ wechatLoading: false });
            wx.showToast({ title: err.message || "微信登录失败", icon: "none", duration: 2600 });
          });
      },
      fail: () => {
        this.setData({ wechatLoading: false });
        wx.showToast({ title: "微信登录失败，请重试", icon: "none" });
      },
    });
  },

  submitBind() {
    if (this.data.bindLoading) return;
    const username = this.data.bindUsername.trim();
    const password = this.data.bindPassword;
    if (!username || !password) {
      wx.showToast({ title: "请输入家族账号和密码", icon: "none" });
      return;
    }
    this.setData({ bindLoading: true });
    api
      .post(
        "/api/auth/wechat/bind",
        { bind_token: this.data.bindToken, username: username, password: password },
        { auth: false }
      )
      .then((data) => {
        this.finishLogin(data);
      })
      .catch((err) => {
        this.setData({ bindLoading: false });
        wx.showToast({ title: err.message || "绑定失败", icon: "none", duration: 2600 });
      });
  },

  cancelBind() {
    this.setData({
      bindVisible: false,
      bindToken: "",
      bindPassword: "",
      wechatLoading: false,
      bindLoading: false,
    });
  },
});
