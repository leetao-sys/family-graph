const api = require("../../utils/api");
const format = require("../../utils/format");

Component({
  properties: {
    visible: { type: Boolean, value: false },
    title: { type: String, value: "选择人物" },
    /** 不显示的人物 id（例如称呼计算里已经选过的人） */
    exclude: { type: Number, value: 0 },
  },

  data: {
    q: "",
    items: [],
    loading: false,
    error: "",
    page: 1,
    size: 30,
    done: false,
  },

  observers: {
    visible: function (visible) {
      if (visible) {
        this.setData({ q: "", items: [], done: false, error: "", page: 1 });
        this.search(true);
      }
    },
  },

  methods: {
    onInput: function (e) {
      const value = e.detail.value;
      this.setData({ q: value });
      if (this._timer) clearTimeout(this._timer);
      const self = this;
      this._timer = setTimeout(function () {
        self.search(true);
      }, 320);
    },

    onConfirm: function () {
      this.search(true);
    },

    search: function (reset) {
      const self = this;
      const page = reset ? 1 : this.data.page;
      const seq = (this._seq = (this._seq || 0) + 1);
      if (reset) this.setData({ loading: true, error: "", done: false, page: 1 });
      api
        .get(
          "/api/persons?" +
            api.qs({ q: this.data.q.trim(), page: page, size: this.data.size })
        )
        .then(function (res) {
          if (seq !== self._seq) return; // 输入太快时丢弃旧响应
          const mapped = (res.items || []).map(function (p) {
            return Object.assign({}, p, {
              avatar_url: format.avatarOf(p),
              years_text: format.years(p),
              gen_text: format.generationText(p),
            });
          });
          const items = reset ? mapped : self.data.items.concat(mapped);
          self.setData({
            items: items,
            page: page + 1,
            loading: false,
            done: items.length >= (res.total || 0) || mapped.length === 0,
          });
        })
        .catch(function (err) {
          if (seq !== self._seq) return;
          self.setData({ loading: false, error: err.message || "载入失败" });
        });
    },

    loadMore: function () {
      if (this.data.loading || this.data.done) return;
      this.search(false);
    },

    onSelect: function (e) {
      const id = Number(e.currentTarget.dataset.id);
      const person = this.data.items.filter(function (p) {
        return p.id === id;
      })[0];
      if (!person) return;
      this.triggerEvent("select", { person: person });
    },

    onClose: function () {
      this.triggerEvent("close");
    },

    noop: function () {},
  },
});
