const api = require("../../utils/api");
const session = require("../../utils/session");

const app = getApp();

Page({
  data: {
    forced: false,
    oldPassword: "",
    newPassword: "",
    confirm: "",
    loading: false,
    error: "",
  },

  onLoad(options) {
    const forced = options && (options.forced === "1" || options.forced === 1);
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    this.setData({ forced: !!forced });
    if (forced) {
      wx.showToast({ title: "请先修改初始密码", icon: "none", duration: 2600 });
    }
    wx.setNavigationBarTitle({ title: forced ? "设置新密码" : "修改密码" });
  },

  onOld(e) {
    this.setData({ oldPassword: e.detail.value, error: "" });
  },

  onNew(e) {
    this.setData({ newPassword: e.detail.value, error: "" });
  },

  onConfirmInput(e) {
    this.setData({ confirm: e.detail.value, error: "" });
  },

  submit() {
    if (this.data.loading) return;
    const oldPassword = this.data.oldPassword;
    const newPassword = this.data.newPassword;
    if (!oldPassword) return this.setData({ error: "请输入原密码" });
    if (newPassword.length < 8) return this.setData({ error: "新密码至少 8 位" });
    if (!/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return this.setData({ error: "新密码需同时包含字母和数字" });
    }
    if (newPassword === oldPassword) return this.setData({ error: "新密码不能与原密码相同" });
    if (newPassword !== this.data.confirm) return this.setData({ error: "两次输入的新密码不一致" });

    this.setData({ loading: true, error: "" });
    api
      .post("/api/auth/change-password", { old_password: oldPassword, new_password: newPassword })
      .then((data) => {
        session.setSession(data);
        app.globalData.user = session.getUser();
        wx.showToast({ title: "密码已更新", icon: "success" });
        setTimeout(() => {
          if (this.data.forced) {
            wx.switchTab({ url: "/pages/network/network" });
          } else {
            wx.navigateBack({ fail: () => wx.switchTab({ url: "/pages/me/me" }) });
          }
        }, 600);
      })
      .catch((err) => {
        this.setData({ loading: false, error: err.message || "修改失败" });
      });
  },
});
