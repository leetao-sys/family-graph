const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");
const layoutUtil = require("../../utils/tree-layout");

const CARD_W = layoutUtil.CARD_W;
const CARD_H = layoutUtil.CARD_H;
const PAD = 56;
const SCALES = [0.5, 0.62, 0.75, 0.85, 1, 1.15, 1.3];
const GEN_DIGITS = ["零", "一", "二", "三", "四", "五", "六", "七", "八", "九"];

function cnNumber(n) {
  if (n < 10) return GEN_DIGITS[n];
  if (n < 20) return "十" + (n % 10 ? GEN_DIGITS[n % 10] : "");
  return GEN_DIGITS[Math.floor(n / 10)] + "十" + (n % 10 ? GEN_DIGITS[n % 10] : "");
}

const app = getApp();

Page({
  data: {
    loading: true,
    error: "",
    rootId: 0,
    rootName: "",
    mode: "hourglass",
    gen: 3,
    genBase: 2,
    genLabels: ["上下二代", "上下三代", "上下四代", "上下五代"],
    genIndex: 1,
    cards: [],
    segments: [],
    scale: 0.85,
    worldW: 0,
    worldH: 0,
    stageW: 0,
    stageH: 0,
    scrollLeft: 0,
    scrollTop: 0,
    collapsed: [],
    cardW: CARD_W,
    cardH: CARD_H,
    meId: 0,
    pickerVisible: false,
    legendOpen: false,
  },

  onLoad() {
    const user = session.getUser();
    this.meId = (user && user.person_id) || 0;
    this.setData({ meId: this.meId, rootId: this.meId });
    this._scrollLeft = 0;
    this._scrollTop = 0;
    this.viewport = { w: 375, h: 500 };
  },

  onReady() {
    const self = this;
    this.createSelectorQuery()
      .select(".tree-scroll")
      .boundingClientRect(function (rect) {
        if (rect && rect.width) self.viewport = { w: rect.width, h: rect.height };
        if (self.loaded) self.centerOnRoot();
        else if (!self._seq) self.load(true);
      })
      .exec();
  },

  onShow() {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    const user = session.getUser();
    if (user && user.person_id && !this.data.meId) {
      this.meId = user.person_id;
      this.setData({ meId: user.person_id, rootId: this.data.rootId || user.person_id });
    }
    // 从人物页「设为谱心」跳过来
    let pending = 0;
    try {
      pending = Number(wx.getStorageSync("fg.treeRoot") || 0);
    } catch (e) {
      pending = 0;
    }
    if (pending) {
      wx.removeStorageSync("fg.treeRoot");
      this.changeRoot(pending, true);
      return;
    }
    if (!this.loaded) this.load(true);
  },

  onUnload() {
    this.loaded = false;
  },

  // ---------- 数据 ----------
  load(resetView) {
    const root = this.data.rootId || this.meId;
    if (!root) {
      const user = session.getUser();
      this.setData({
        loading: false,
        error: user && user.person_bound ? "无可见人物，无法展示族谱" : "账号还没有绑定人物，无法展示族谱",
        cards: [],
        segments: [],
      });
      this.loaded = true;
      return;
    }
    const mode = this.data.mode;
    const gen = this.data.gen;
    const seq = (this._seq = (this._seq || 0) + 1);
    this.setData({ loading: true, error: "" });
    const self = this;
    api
      .get("/api/graph/tree?" + api.qs({ root: root, mode: mode, gen: gen }))
      .then((data) => {
        if (seq !== self._seq) return; // 已有更新的请求，丢弃旧响应
        self.treeData = data;
        const collapsed = self.initialCollapsed(data);
        const rootPerson = data.persons[data.root];
        const rootGen = rootPerson && typeof rootPerson.generation === "number" ? rootPerson.generation : null;
        const genBase = rootGen === 1 ? 1 : 2;
        const genLabels = self.buildGenOptions(rootGen);
        const genIndex = genLabels.findIndex(function (_, i) {
          return i + genBase === gen;
        });
        if (genIndex < 0) {
          // 谱心比当前代数更浅（或更深）时，自动收拢到可选范围，避免选出已经越过始祖的代数
          const maxGen = genBase + genLabels.length - 1;
          const nextGen = Math.min(Math.max(genBase, gen), maxGen);
          const nextIndex = genLabels.findIndex(function (_, i) {
            return i + genBase === nextGen;
          });
          self.setData(
            {
              genBase: genBase,
              genLabels: genLabels,
              genIndex: nextIndex < 0 ? genLabels.length - 1 : nextIndex,
              gen: nextGen,
            },
            function () {
              self.load(resetView);
            }
          );
          return;
        }
        self.setData(
          {
            collapsed: collapsed,
            loading: false,
            rootId: data.root,
            mode: mode,
            gen: gen,
            genBase: genBase,
            genLabels: genLabels,
            genIndex: genIndex,
          },
          function () {
            self.relayout();
            if (resetView) self.centerOnRoot();
          }
        );
      })
      .catch((err) => {
        if (seq !== self._seq) return;
        self.loaded = true;
        if (err.status === 404) {
          // 谱心人物已被删除，退回本人
          if (self.meId && self.data.rootId !== self.meId) {
            self.changeRoot(self.meId, true);
            return;
          }
        }
        self.setData({ loading: false, error: err.message || "族谱载入失败" });
      });
  },

  initialCollapsed(data) {
    // 与 Web 端一致：沙漏 / 后代视图默认把孙辈及更远分支折叠，只留本人、配偶、父母、子女
    if (data.mode === "hourglass" || data.mode === "descendants") {
      return Object.keys(data.persons)
        .map(Number)
        .filter(function (id) {
          return id !== data.root;
        });
    }
    return [];
  },

  /** 代数选项：最多到始祖那一代（谱心的世代号就是到始祖的代数） */
  buildGenOptions(rootGen) {
    const base = rootGen === 1 ? 1 : 2;
    const hasAncestor = typeof rootGen === "number" && rootGen >= base;
    const max = hasAncestor ? rootGen : 5;
    const labels = [];
    for (let n = base; n <= max; n++) {
      labels.push(hasAncestor && n === rootGen ? "始祖那一代" : "上下" + cnNumber(n) + "代");
    }
    return labels;
  },

  // ---------- 布局 ----------
  relayout() {
    const data = this.treeData;
    if (!data) return;
    const collapsedSet = new Set(this.data.collapsed || []);
    const layout = layoutUtil.layoutTree(data, collapsedSet);
    const offsetX = -layout.bounds.x1 + PAD;
    const offsetY = -layout.bounds.y1 + PAD;
    const worldW = Math.max(120, layout.bounds.x2 - layout.bounds.x1 + PAD * 2);
    const worldH = Math.max(120, layout.bounds.y2 - layout.bounds.y1 + PAD * 2);

    const cards = layout.cards.map(function (card) {
      const person = data.persons[card.pid] || {};
      return {
        key: card.key,
        pid: card.pid,
        left: Math.round((card.x + offsetX - CARD_W / 2) * 10) / 10,
        top: Math.round((card.y + offsetY - CARD_H / 2) * 10) / 10,
        name: person.name || "佚名",
        years: format.years(person),
        ageText: format.ageText(person),
        genName: person.generation_name || "",
        avatar: format.avatarOf(person),
        genderClass: format.genderClass(person),
        deceased: format.isDeceased(person),
        plus: !!card.canCollapse,
        collapsed: collapsedSet.has(card.pid),
        isRoot: card.pid === data.root,
      };
    });

    const seen = {};
    const segments = [];
    layout.segments.forEach(function (s) {
      const x1 = s.x1 + offsetX;
      const y1 = s.y1 + offsetY;
      const x2 = s.x2 + offsetX;
      const y2 = s.y2 + offsetY;
      const w = Math.abs(x2 - x1);
      const h = Math.abs(y2 - y1);
      if (w < 0.2 && h < 0.2) return;
      const key = [s.kind, Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2)].join("|");
      if (seen[key]) return;
      seen[key] = true;
      const thick = s.kind === "marriage" || s.kind === "marriage-ended" ? 1.5 : 1;
      segments.push({
        key: key,
        left: Math.round(Math.min(x1, x2) * 10) / 10,
        top: Math.round(Math.min(y1, y2) * 10) / 10,
        w: w < 0.2 ? thick : Math.round(w * 10) / 10,
        h: h < 0.2 ? thick : Math.round(h * 10) / 10,
        kind: s.kind,
      });
    });

    const scale = this.data.scale;
    const rootCard = cards.filter(function (c) {
      return c.isRoot;
    })[0];
    this.rootCard = rootCard || null;
    this.world = { w: worldW, h: worldH };
    this.setData({
      cards: cards,
      segments: segments,
      worldW: Math.round(worldW),
      worldH: Math.round(worldH),
      stageW: Math.round(worldW * scale),
      stageH: Math.round(worldH * scale),
      rootName: (data.persons[data.root] && data.persons[data.root].name) || "",
      loading: false,
    });
    this.loaded = true;
  },

  centerOnRoot() {
    const self = this;
    const rootCard = this.rootCard;
    if (!rootCard) return;
    const scale = this.data.scale;
    const left = Math.max(0, (rootCard.left + CARD_W / 2) * scale - this.viewport.w / 2);
    const top = Math.max(0, (rootCard.top + CARD_H / 2) * scale - this.viewport.h / 2);
    this._scrollLeft = left;
    this._scrollTop = top;
    this.setData({ scrollLeft: Math.round(left), scrollTop: Math.round(top) }, function () {
      // 位置没变时 scroll-view 不会滚动，补一次微调
      self.setData({ scrollLeft: Math.round(left) + 0.5 });
    });
  },

  onScroll(e) {
    this._scrollLeft = e.detail.scrollLeft;
    this._scrollTop = e.detail.scrollTop;
  },

  // ---------- 交互 ----------
  onCardTap(e) {
    const pid = Number(e.currentTarget.dataset.pid);
    if (!pid) return;
    if (this._longPressed) {
      this._longPressed = false;
      return;
    }
    wx.navigateTo({ url: "/pages/person/person?id=" + pid });
  },

  onCardLong(e) {
    const pid = Number(e.currentTarget.dataset.pid);
    const self = this;
    this._longPressed = true;
    const items = ["设为谱心", "称呼计算", "关系视图", "查看资料"];
    wx.showActionSheet({
      itemList: items,
      success: function (res) {
        if (res.tapIndex === 0) self.changeRoot(pid, true);
        else if (res.tapIndex === 1) wx.navigateTo({ url: "/pages/kinship/kinship?b=" + pid });
        else if (res.tapIndex === 2) {
          wx.setStorageSync("fg.netCenter", pid);
          wx.switchTab({ url: "/pages/network/network" });
        } else wx.navigateTo({ url: "/pages/person/person?id=" + pid });
      },
      fail: function () {},
      complete: function () {
        setTimeout(function () {
          self._longPressed = false;
        }, 400);
      },
    });
  },

  onToggle(e) {
    const pid = Number(e.currentTarget.dataset.pid);
    const collapsed = (this.data.collapsed || []).slice();
    const index = collapsed.indexOf(pid);
    if (index >= 0) collapsed.splice(index, 1);
    else collapsed.push(pid);
    const self = this;
    this.setData({ collapsed: collapsed }, function () {
      self.relayout();
    });
  },

  changeRoot(pid, resetView) {
    if (!pid || pid === this.data.rootId) {
      if (pid && resetView) this.centerOnRoot();
      return;
    }
    this.setData({ rootId: pid, pickerVisible: false });
    this.load(!!resetView);
  },

  openPicker() {
    this.setData({ pickerVisible: true });
  },

  closePicker() {
    this.setData({ pickerVisible: false });
  },

  onPickRoot(e) {
    const person = e.detail.person;
    if (!person) return;
    this.changeRoot(person.id, true);
  },

  useMe() {
    if (!this.meId) {
      const user = session.getUser();
      wx.showToast({ title: user && user.person_bound ? "无可见人物" : "账号未绑定人物", icon: "none" });
      return;
    }
    this.changeRoot(this.meId, true);
  },

  setMode(e) {
    const mode = e.currentTarget.dataset.mode;
    if (!mode || mode === this.data.mode) return;
    const self = this;
    this.setData({ mode: mode, loading: true }, function () {
      self.load(true);
    });
  },

  onGenChange(e) {
    const index = Number(e.detail.value);
    const self = this;
    this.setData({ genIndex: index, gen: index + this.data.genBase, loading: true }, function () {
      self.load(true);
    });
  },

  zoomIn() {
    this.zoomTo(this.data.scale + 0.15);
  },

  zoomOut() {
    this.zoomTo(this.data.scale - 0.15);
  },

  zoomTo(target) {
    let scale = Math.max(SCALES[0], Math.min(SCALES[SCALES.length - 1], target));
    scale = Math.round(scale * 100) / 100;
    if (scale === this.data.scale) return;
    // 以视口中心为锚点缩放
    const worldX = (this._scrollLeft + this.viewport.w / 2) / this.data.scale;
    const worldY = (this._scrollTop + this.viewport.h / 2) / this.data.scale;
    const left = Math.max(0, worldX * scale - this.viewport.w / 2);
    const top = Math.max(0, worldY * scale - this.viewport.h / 2);
    this._scrollLeft = left;
    this._scrollTop = top;
    this.setData({
      scale: scale,
      stageW: Math.round(this.data.worldW * scale),
      stageH: Math.round(this.data.worldH * scale),
      scrollLeft: Math.round(left),
      scrollTop: Math.round(top),
    });
  },

  fitAll() {
    const world = this.world;
    if (!world) return;
    const scale = Math.max(
      0.28,
      Math.min(1.1, Math.min(this.viewport.w / (world.w + 20), this.viewport.h / (world.h + 20)))
    );
    const rounded = Math.round(scale * 100) / 100;
    this._scrollLeft = 0;
    this._scrollTop = 0;
    this.setData({
      scale: rounded,
      stageW: Math.round(this.data.worldW * rounded),
      stageH: Math.round(this.data.worldH * rounded),
      scrollLeft: 0,
      scrollTop: 0,
    });
  },

  toggleLegend() {
    this.setData({ legendOpen: !this.data.legendOpen });
  },

  openKinship() {
    wx.navigateTo({ url: "/pages/kinship/kinship" });
  },

  openMap() {
    wx.navigateTo({ url: "/pages/map/map" });
  },

  openMe() {
    const user = session.getUser();
    if (user && user.person_id) wx.navigateTo({ url: "/pages/person/person?id=" + user.person_id });
    else wx.switchTab({ url: "/pages/me/me" });
  },

  retry() {
    this.load(true);
  },

  onShareAppMessage() {
    return {
      title: (this.data.rootName || "族谱") + " · 家族关系图谱",
      path: "/pages/tree/tree",
    };
  },
});
