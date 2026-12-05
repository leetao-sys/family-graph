const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");
const markdown = require("../../utils/markdown");

Page({
  data: {
    id: 0,
    loading: true,
    error: "",
    person: null,
    avatarUrl: "",
    facts: [],
    kinFacts: [],
    socialFacts: [],
    kinText: "",
    bioHtml: "",
    tab: "info",
    isMe: false,
    canEdit: false,
    hiddenNote: false,
    uploading: false,
  },

  onLoad(options) {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    const id = Number(options && options.id);
    if (!id) {
      this.setData({ loading: false, error: "缺少人物编号" });
      return;
    }
    this.setData({ id: id });
    this.load(id);
  },

  load(id) {
    this.setData({ loading: true, error: "" });
    const user = session.getUser();
    const me = (user && user.person_id) || 0;
    const self = this;
    Promise.all([
      api.get("/api/persons/" + id),
      api.get("/api/persons/" + id + "/relationships"),
    ])
      .then(function (results) {
        const person = results[0];
        const rels = results[1] || [];
        self.applyPerson(person, rels);
        self.setData({ loading: false });
        if (me && me !== id) {
          api
            .get("/api/kinship?" + api.qs({ a: me, b: id }))
            .then(function (kin) {
              const result = kin.a_to_b || {};
              self.setData({
                kinText: result.term ? "我称呼 TA 为「" + result.term + "」" : "",
              });
            })
            .catch(function () {});
        }
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || "人物载入失败" });
      });
  },

  applyPerson(person, rels) {
    const user = session.getUser();
    const me = (user && user.person_id) || 0;
    const kin = [];
    const social = [];
    (rels || []).forEach(function (r) {
      const item = Object.assign({}, r, {
        otherInitial: (r.other && r.other.name ? r.other.name : "谱").slice(0, 1),
        otherAvatar: format.avatarOf(r.other),
        otherYears: [format.years(r.other || {}), format.ageText(r.other || {})].filter(Boolean).join(" · "),
        deceased: r.other && r.other.is_living === false,
      });
      if (r.category === "kin") kin.push(item);
      else social.push(item);
    });

    const facts = [];
    function add(label, value) {
      if (value) facts.push({ label: label, value: value });
    }
    add("性别", format.genderLabel(person));
    add(person.is_living ? "出生" : "生卒", format.lifeText(person));
    add("世代", format.generationText(person));
    add("排行", person.birth_order ? "第 " + person.birth_order : "");
    add("曾用名", person.former_name);
    add("字 / 号", person.courtesy_name);
    add("封赠 / 功名", person.honorific);
    add("昵称", person.nickname);
    add("所属分支", person.branch);
    add("堂号", person.hall_name);
    add("籍贯", person.native_place);
    add("民族", person.ethnicity);
    add("出生地（今）", person.birth_place_modern);
    add("安葬地", person.burial_place);
    add("出嫁地", person.marriage_place ? person.marriage_place + (person.marriage_inferred ? "（推断）" : "") : "");
    add("旧地名", person.birth_place_modern ? person.birth_place : "");
    add("现居地", person.residence);
    add("手机", person.phone);
    add("邮箱", person.email);
    add("工作单位", person.employer);
    add("职业", person.occupation);

    const hidden = person.hidden_fields && person.hidden_fields.length > 0;

    this.setData({
      person: person,
      avatarUrl: format.avatarLargeOf(person),
      facts: facts,
      kinFacts: kin,
      socialFacts: social,
      genText: format.generationText(person) || "谱中人物",
      lifeText: [format.lifeText(person), format.ageText(person)].filter(Boolean).join(" · "),
      isMe: !!me && me === person.id,
      canEdit: !!person.can_edit,
      hiddenNote: hidden,
      bioHtml: person.bio ? markdown.renderContent(person.bio, person.bio_format || "markdown") : "",
    });
    wx.setNavigationBarTitle({ title: person.name || "人物" });
  },

  switchTab(e) {
    this.setData({ tab: e.currentTarget.dataset.tab });
  },

  openOther(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id && id !== this.data.id) wx.navigateTo({ url: "/pages/person/person?id=" + id });
  },

  setAsRoot() {
    wx.setStorageSync("fg.treeRoot", this.data.id);
    wx.switchTab({ url: "/pages/tree/tree" });
  },

  openNetwork() {
    wx.setStorageSync("fg.netCenter", this.data.id);
    wx.switchTab({ url: "/pages/network/network" });
  },

  openKinship() {
    wx.navigateTo({ url: "/pages/kinship/kinship?b=" + this.data.id });
  },

  changeAvatar() {
    const self = this;
    if (!this.data.canEdit || this.data.uploading) return;
    wx.chooseMedia({
      count: 1,
      mediaType: ["image"],
      sourceType: ["album", "camera"],
      sizeType: ["compressed"],
      success: function (res) {
        const file = res.tempFiles && res.tempFiles[0];
        if (!file) return;
        if (file.size && file.size > 5 * 1024 * 1024) {
          wx.showToast({ title: "图片不能超过 5MB", icon: "none" });
          return;
        }
        self.setData({ uploading: true });
        wx.showLoading({ title: "上传中", mask: true });
        api
          .upload("/api/persons/" + self.data.id + "/avatar", file.tempFilePath)
          .then(function (person) {
            wx.hideLoading();
            self.setData({ uploading: false, person: person, avatarUrl: format.avatarLargeOf(person) });
            wx.showToast({ title: "头像已更新", icon: "success" });
          })
          .catch(function (err) {
            wx.hideLoading();
            self.setData({ uploading: false });
            wx.showToast({ title: err.message || "上传失败", icon: "none", duration: 2600 });
          });
      },
    });
  },

  previewAvatar() {
    if (!this.data.avatarUrl) return;
    wx.previewImage({ urls: [this.data.avatarUrl] });
  },

  retry() {
    this.load(this.data.id);
  },

  onShareAppMessage() {
    const person = this.data.person;
    return {
      title: (person ? person.name : "人物") + " · 家族关系图谱",
      path: "/pages/person/person?id=" + this.data.id,
    };
  },
});
