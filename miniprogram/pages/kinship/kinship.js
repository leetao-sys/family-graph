const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");

Page({
  data: {
    a: null,
    b: null,
    result: null,
    loading: false,
    error: "",
    pickerVisible: false,
    pickTarget: "b",
    pickerTitle: "选择人物",
    pickerExclude: 0,
  },

  onLoad(options) {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    const user = session.getUser();
    const me = (user && user.person_id) || 0;
    const bId = Number(options && options.b);
    const wanted = [];
    if (me) wanted.push({ slot: "a", id: me });
    if (bId && bId !== me) wanted.push({ slot: "b", id: bId });
    if (!wanted.length) {
      this.openPicker("a");
      return;
    }
    const self = this;
    Promise.all(
      wanted.map(function (item) {
        return api
          .get("/api/persons/" + item.id)
          .then(function (person) {
            return { slot: item.slot, person: person };
          })
          .catch(function () {
            return null;
          });
      })
    ).then(function (list) {
      const patch = {};
      list.forEach(function (entry) {
        if (entry) patch[entry.slot] = self.decorate(entry.person);
      });
      self.setData(patch);
      if (patch.a && patch.b) self.compute();
      else if (patch.a) self.openPicker("b");
      else self.openPicker("a");
    });
  },

  decorate(person) {
    return {
      id: person.id,
      name: person.name || "—",
      years: format.years(person),
      avatarUrl: format.avatarOf(person),
      deceased: person.is_living === false,
    };
  },

  loadPerson(id, slot) {
    const self = this;
    api
      .get("/api/persons/" + id)
      .then(function (person) {
        const view = self.decorate(person);
        const patch = {};
        patch[slot] = view;
        self.setData(patch);
        if (self.data.a && self.data.b) self.compute();
      })
      .catch(function (err) {
        self.setData({ error: err.message || "人物载入失败" });
      });
  },

  openPicker(slot) {
    const other = slot === "a" ? this.data.b : this.data.a;
    this.setData({
      pickerVisible: true,
      pickTarget: slot,
      pickerTitle: slot === "a" ? "选择「我」这一方" : "选择另一方",
      pickerExclude: other ? other.id : 0,
    });
  },

  pickA() {
    this.openPicker("a");
  },

  pickB() {
    this.openPicker("b");
  },

  closePicker() {
    this.setData({ pickerVisible: false });
  },

  onPick(e) {
    const person = e.detail.person;
    if (!person) return;
    const slot = this.data.pickTarget;
    const view = this.decorate(person);
    const patch = { pickerVisible: false, error: "" };
    patch[slot] = view;
    this.setData(patch);
    this.compute();
  },

  swap() {
    if (!this.data.a || !this.data.b) return;
    const a = this.data.a;
    this.setData({ a: this.data.b, b: a, result: null });
    this.compute();
  },

  compute() {
    const a = this.data.a;
    const b = this.data.b;
    if (!a || !b) return;
    if (a.id === b.id) {
      this.setData({ result: null, error: "请选择两个不同的人物" });
      return;
    }
    this.setData({ loading: true, error: "" });
    const self = this;
    const seq = (this._seq = (this._seq || 0) + 1);
    api
      .get("/api/kinship?" + api.qs({ a: a.id, b: b.id }))
      .then(function (result) {
        if (seq !== self._seq) return;
        self.setData({ result: result, loading: false });
      })
      .catch(function (err) {
        if (seq !== self._seq) return;
        self.setData({ loading: false, error: err.message || "计算失败" });
      });
  },

  copyResult() {
    const result = this.data.result;
    if (!result) return;
    const aName = this.data.a.name;
    const bName = this.data.b.name;
    const forward = result.a_to_b && result.a_to_b.term ? aName + " 称呼 " + bName + " 为「" + result.a_to_b.term + "」" : "";
    const reverse = result.b_to_a && result.b_to_a.term ? bName + " 称呼 " + aName + " 为「" + result.b_to_a.term + "」" : "";
    const text = [forward, reverse].filter(Boolean).join("\n");
    if (!text) return;
    wx.setClipboardData({ data: text });
  },

  onShareAppMessage() {
    return { title: "称呼计算 · 家族关系图谱", path: "/pages/kinship/kinship" };
  },
});
