const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");

const app = getApp();
const PRIVACY_TEXT =
  "本小程序仅用于家族成员之间查阅族谱与人物资料。\n\n" +
  "· 账号由家族管理员分配，登录后可见族谱关系与成员公开资料；\n" +
  "· 手机号、邮箱、现居地等敏感信息按人物资料的隐私设置（全体 / 近亲 / 仅本人）展示；\n" +
  "· 上传的头像仅用于家族内部展示，请勿上传他人未授权的照片；\n" +
  "· 如发现信息有误或需要删除，请联系家族管理员。";

Page({
  data: {
    user: null,
    person: null,
    avatarUrl: "",
    roleText: "",
    birthdays: [],
    birthdayBound: true,
    birthdayError: "",
    loadingBirthdays: true,
    version: "v2.0.1",
  },

  onLoad() {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    this.refreshUser();
    let version = "";
    try {
      const info = wx.getAccountInfoSync();
      version = (info && info.miniProgram && info.miniProgram.version) || "";
    } catch (e) {
      version = "";
    }
    if (version && version !== "0.0.0") this.setData({ version: "v" + version });
  },

  onShow() {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    this.refreshUser();
    this.loadBirthdays();
  },

  onPullDownRefresh() {
    const self = this;
    this.refreshUser();
    this.loadBirthdays(function () {
      wx.stopPullDownRefresh();
    });
  },

  refreshUser() {
    const user = session.getUser();
    const person = (user && user.person) || null;
    this.setData({
      user: user,
      person: person,
      avatarUrl: person ? format.avatarOf(person) : "",
      roleText: user && user.role === "admin" ? "管理员" : "成员",
    });
  },

  loadBirthdays(done) {
    const self = this;
    this.setData({ loadingBirthdays: true, birthdayError: "" });
    api
      .get("/api/notifications/birthdays?days=30")
      .then(function (res) {
        const items = (res.items || []).slice(0, 8).map(function (item) {
          return Object.assign({}, item, {
            avatar_url: format.avatarOf(item.person || {}),
            days_text: item.days_until === 0 ? "今天" : item.days_until + " 天后",
            date_text: String(item.date || "").slice(5),
            calendar_text: item.calendar === "lunar" ? "农历" : "公历",
          });
        });
        self.setData({
          birthdays: items,
          birthdayBound: res.bound !== false,
          loadingBirthdays: false,
        });
        if (done) done();
      })
      .catch(function (err) {
        self.setData({
          loadingBirthdays: false,
          birthdayError: err.message || "生日提醒载入失败",
        });
        if (done) done();
      });
  },

  openMyPerson() {
    if (this.data.user && this.data.user.person_id) {
      wx.navigateTo({ url: "/pages/person/person?id=" + this.data.user.person_id });
    } else {
      wx.showToast({
        title: this.data.user && this.data.user.person_bound ? "无可见人物" : "账号尚未绑定人物",
        icon: "none",
      });
    }
  },

  openBirthdayPerson(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id) wx.navigateTo({ url: "/pages/person/person?id=" + id });
  },

  openKinship() {
    wx.navigateTo({ url: "/pages/kinship/kinship" });
  },

  openMap() {
    wx.navigateTo({ url: "/pages/map/map" });
  },

  openPassword() {
    wx.navigateTo({ url: "/pages/password/password" });
  },

  showPrivacy() {
    wx.showModal({
      title: "隐私说明",
      content: PRIVACY_TEXT,
      showCancel: false,
      confirmText: "我知道了",
    });
  },

  showAbout() {
    wx.showModal({
      title: app.globalData.siteName || "家族关系图谱",
      content:
        "以「人物节点 + 关系连线」记录血亲、婚姻与社会关系。\n\n" +
        "小程序提供族谱长卷、人物名录、称呼计算与文章阅读；\n" +
        "人物录入、批量导入、管理后台等完整功能请使用网页端。",
      showCancel: false,
      confirmText: "好",
    });
  },

  logout() {
    wx.showModal({
      title: "退出登录",
      content: "退出后需要重新微信登录，确定退出？",
      confirmText: "退出",
      confirmColor: "#a53a29",
      success: function (res) {
        if (!res.confirm) return;
        // 先清本地登录态，保证即使退出接口失败也能回到登录页
        session.clear();
        app.globalData.user = null;
        wx.reLaunch({ url: "/pages/login/login" });
        api.post("/api/auth/logout").catch(function () {});
      },
    });
  },
});
