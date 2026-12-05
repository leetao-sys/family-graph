const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");

Page({
  data: {
    q: "",
    items: [],
    total: 0,
    page: 1,
    size: 50,
    loading: false,
    done: false,
    error: "",
  },

  onLoad() {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    this.load(true);
  },

  onShow() {
    if (!session.getToken()) wx.reLaunch({ url: "/pages/login/login" });
  },

  onPullDownRefresh() {
    this.load(true, function () {
      wx.stopPullDownRefresh();
    });
  },

  onReachBottom() {
    if (this.data.loading || this.data.done) return;
    this.load(false);
  },

  onInput(e) {
    this.setData({ q: e.detail.value });
    if (this._timer) clearTimeout(this._timer);
    const self = this;
    this._timer = setTimeout(function () {
      self.load(true);
    }, 320);
  },

  onConfirm() {
    this.load(true);
  },

  clearSearch() {
    this.setData({ q: "" });
    this.load(true);
  },

  load(reset, done) {
    const page = reset ? 1 : this.data.page;
    const seq = (this._seq = (this._seq || 0) + 1);
    this.setData({ loading: true, error: "" });
    const self = this;
    api
      .get("/api/persons?" + api.qs({ q: this.data.q.trim(), page: page, size: this.data.size }))
      .then((res) => {
        if (seq !== self._seq) {
          if (done) done();
          return;
        }
        const mapped = (res.items || []).map(function (p) {
          return Object.assign({}, p, {
            initial: (p.name || "谱").slice(0, 1),
            avatar_url: format.avatarOf(p),
            years_text: [format.years(p), format.ageText(p)].filter(Boolean).join(" · "),
            gen_text: format.generationText(p),
          });
        });
        const items = reset ? mapped : self.data.items.concat(mapped);
        self.setData({
          items: items,
          total: res.total || 0,
          page: page + 1,
          loading: false,
          done: items.length >= (res.total || 0) || mapped.length === 0,
        });
        if (done) done();
      })
      .catch((err) => {
        if (seq !== self._seq) {
          if (done) done();
          return;
        }
        self.setData({ loading: false, error: err.message || "载入失败" });
        if (done) done();
      });
  },

  openPerson(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (id) wx.navigateTo({ url: "/pages/person/person?id=" + id });
  },
});
