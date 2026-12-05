const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");
const layoutUtil = require("../../utils/network-layout");

const NODE_W = layoutUtil.NODE_W;
const NODE_H = layoutUtil.NODE_H;
const PAD = 64;

function canvasStyle(e, highlightId) {
  const hot =
    highlightId !== null && highlightId !== undefined && (e.source === highlightId || e.target === highlightId);
  const dim = highlightId !== null && highlightId !== undefined && !hot;
  const alpha = function (base) {
    if (dim) return base * 0.55;
    if (hot) return Math.min(1, base + 0.15);
    return base;
  };
  if (e.type_code === "spouse") {
    return { color: "rgba(163, 77, 63, " + alpha(0.95) + ")", width: hot ? 1.8 : 1, dash: [] };
  }
  if (e.category === "social") {
    return { color: "rgba(138, 106, 61, " + alpha(0.85) + ")", width: hot ? 1.2 : 0.65, dash: [1.2, 3] };
  }
  if (e.type_code === "sibling") {
    return { color: "rgba(94, 79, 112, " + alpha(0.9) + ")", width: hot ? 1.3 : 0.7, dash: [2, 3] };
  }
  if (e.status === "derived") {
    return { color: "rgba(94, 79, 62, " + alpha(0.7) + ")", width: hot ? 1.1 : 0.6, dash: [1, 2.5] };
  }
  return { color: "rgba(86, 72, 52, " + alpha(0.92) + ")", width: hot ? 1.8 : 0.9, dash: [] };
}

function clamp(value, min, max) {
  return Math.max(min, Math.min(max, value));
}

Page({
  data: {
    loading: true,
    error: "",
    centerId: 0,
    centerName: "",
    canBack: false,
    nodes: [],
    edgeImage: "",
    edgeOpacity: 0,
    count: 0,
    nodeW: NODE_W,
    nodeH: NODE_H,
    scale: 1,
    worldW: 0,
    worldH: 0,
    stageW: 0,
    stageH: 0,
    innerLeft: 0,
    innerTop: 0,
    scrollLeft: 0,
    scrollTop: 0,
    meId: 0,
    pickerVisible: false,
    selected: null,
    selectedNode: null,
    notice: "",
    loadingName: "",
  },

  onLoad() {
    const user = session.getUser();
    this.meId = (user && user.person_id) || 0;
    this.history = [];
    this.pending = new Set();
    this.graph = null;
    this.viewport = { w: 375, h: 520 };
    this.setData({ meId: this.meId, centerId: this.meId });
  },

  onReady() {
    const self = this;
    this.createSelectorQuery()
      .select(".net-scroll")
      .boundingClientRect(function (rect) {
        if (rect && rect.width) self.viewport = { w: rect.width, h: rect.height };
        if (self.loaded) self.focusNode(self.data.centerId || self.graph.center);
        else if (!self._seq) self.boot();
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
      this.setData({ meId: user.person_id, centerId: this.data.centerId || user.person_id });
    }
    let pending = 0;
    try {
      pending = Number(wx.getStorageSync("fg.netCenter") || 0);
    } catch (e) {
      pending = 0;
    }
    if (pending) {
      wx.removeStorageSync("fg.netCenter");
      this.history = [];
      this.setData({ canBack: false, pickerVisible: false });
      this.loadCenter(pending, false);
      return;
    }
    if (!this.loaded) this.boot();
  },

  boot() {
    if (this.data.centerId) this.loadCenter(this.data.centerId, false);
    else {
      this.setData({ loading: false });
      this.openPicker();
    }
  },

  // ---------- 构建图谱 ----------
  makeGraph(data) {
    const center = data.nodes.filter(function (n) {
      return n.id === data.center;
    })[0];
    if (!center) throw new Error("未找到谱心人物");
    const positions = layoutUtil.layoutInitial(center, data.nodes, data.edges);
    const centerGen = center.generation !== null && center.generation !== undefined ? center.generation : null;
    const nodes = new Map();
    data.nodes.forEach(function (n, i) {
      const pos = positions.get(n.id) || { x: 0, y: 0 };
      const kind = layoutUtil.neighborKind(data.edges, data.center, n.id);
      let kin = n.id === data.center ? "" : n.kin_term || "";
      if (!kin && n.id !== data.center) {
        // 社会关系没有亲属称谓时，用关系类型名兜底（如「同学」「朋友」）
        for (let k = 0; k < data.edges.length; k++) {
          const e = data.edges[k];
          if (
            (e.source === data.center && e.target === n.id) ||
            (e.target === data.center && e.source === n.id)
          ) {
            kin = e.label || e.type_name || "";
            break;
          }
        }
      }
      nodes.set(n.id, {
        id: n.id,
        name: n.name,
        gender: n.gender,
        is_living: n.is_living,
        birth_year: n.birth_year,
        birth_date: n.birth_date,
        death_date: n.death_date,
        avatar: n.avatar,
        generation: n.generation,
        has_account: n.has_account,
        x: pos.x,
        y: pos.y,
        gen: layoutUtil.kindDelta(kind),
        hop: n.id === data.center ? 0 : 1,
        expanded: n.id === data.center,
        loading: false,
        kin: kin,
        rel: "",
        delay: n.id === data.center ? 0 : 180 + i * 70,
      });
    });
    const edges = new Map();
    data.edges.forEach(function (e, i) {
      edges.set(String(e.id), Object.assign({}, e, { _delay: 20 + i * 10, _new: false }));
    });
    return { center: data.center, centerGen: centerGen, nodes: nodes, edges: edges };
  },

  mergeNeighborhood(graph, data, parentId) {
    const nodes = new Map(graph.nodes);
    const edges = new Map(graph.edges);
    const parent = nodes.get(parentId);
    if (!parent) return { graph: graph, added: 0 };
    const existing = new Set(nodes.keys());
    const fresh = data.nodes.filter(function (n) {
      return !existing.has(n.id);
    });
    const positions = layoutUtil.layoutAround(parent, fresh, graph.nodes, data.edges, graph.centerGen);
    const added = [];
    fresh.forEach(function (n, i) {
      const pos = positions.get(n.id);
      if (!pos) return;
      let rel = "";
      for (let k = 0; k < data.edges.length; k++) {
        const e = data.edges[k];
        if (
          (e.source === parentId && e.target === n.id) ||
          (e.target === parentId && e.source === n.id)
        ) {
          rel = layoutUtil.relationPill(e, parent, n);
          break;
        }
      }
      nodes.set(n.id, {
        id: n.id,
        name: n.name,
        gender: n.gender,
        is_living: n.is_living,
        birth_year: n.birth_year,
        birth_date: n.birth_date,
        death_date: n.death_date,
        avatar: n.avatar,
        generation: n.generation,
        has_account: n.has_account,
        x: pos.x,
        y: pos.y,
        gen: pos.gen !== undefined ? pos.gen : parent.gen + (rel.indexOf("父") === 0 ? -1 : 1),
        hop: parent.hop + 1,
        expanded: false,
        loading: false,
        kin: "",
        rel: rel,
        delay: 140 + i * 90,
      });
      added.push(n.id);
    });
    const p = nodes.get(parentId);
    if (p) nodes.set(parentId, Object.assign({}, p, { expanded: true, loading: false }));
    let edgeIndex = 0;
    data.edges.forEach(function (e) {
      const key = String(e.id);
      if (edges.has(key)) return;
      if (!nodes.has(e.source) || !nodes.has(e.target)) return;
      edges.set(key, Object.assign({}, e, { _delay: 40 + edgeIndex * 30, _new: true }));
      edgeIndex++;
    });
    return { graph: { center: graph.center, centerGen: graph.centerGen, nodes: nodes, edges: edges }, added: added.length };
  },

  // ---------- 渲染 ----------
  rebuild(mode) {
    const g = this.graph;
    if (!g) return;
    const self = this;
    const list = Array.from(g.nodes.values());
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    list.forEach(function (n) {
      minX = Math.min(minX, n.x - NODE_W / 2);
      maxX = Math.max(maxX, n.x + NODE_W / 2);
      minY = Math.min(minY, n.y - NODE_H / 2 - 12);
      maxY = Math.max(maxY, n.y + NODE_H / 2 + 8);
    });
    const worldW = Math.max(160, maxX - minX + PAD * 2);
    const worldH = Math.max(160, maxY - minY + PAD * 2);
    const ox = -minX + PAD;
    const oy = -minY + PAD;

    const nodeViews = list.map(function (n) {
      return {
        id: n.id,
        left: Math.round((n.x + ox - NODE_W / 2) * 10) / 10,
        top: Math.round((n.y + oy - NODE_H / 2) * 10) / 10,
        name: n.name,
        kin: n.kin || n.rel || "",
        meta: [format.years(n), format.ageText(n)].filter(Boolean).join(" · ") || (n.is_living === false ? "已故" : "谱中人物"),
        avatar: format.avatarOf(n),
        genderClass: format.genderClass(n),
        deceased: format.isDeceased(n),
        isCenter: n.id === g.center,
        expanded: !!n.expanded,
        loading: !!n.loading,
        selected: self.data.selected === n.id,
        z: self.data.selected === n.id ? 8 : n.id === g.center ? 7 : 3,
        delay: n.delay || 0,
      };
    });

    const view =
      mode === "all"
        ? this.computeFit(worldW, worldH, nodeViews)
        : mode === "focus"
          ? this.computeFocus(worldW, worldH, nodeViews)
          : this.computeKeep(worldW, worldH);
    this.world = { w: worldW, h: worldH };
    this.viewOffset = { x: ox, y: oy };
    this._canvasTries = 0;
    if (view.scrollLeft !== undefined) {
      this._scrollLeft = view.scrollLeft;
      this._scrollTop = view.scrollTop;
    }
    this.suppressSheetClose();
    this.setData(
      Object.assign(
        {
          nodes: nodeViews,
          worldW: Math.round(worldW),
          worldH: Math.round(worldH),
          centerId: g.center,
          centerName: (g.nodes.get(g.center) || {}).name || "",
          count: list.length,
          loading: false,
          error: "",
          edgeOpacity: 0,
        },
        view
      ),
      function () {
        self.drawEdges();
      }
    );
    this.loaded = true;
  },

  /** 先在屏幕外的 canvas 画好，导出透明 PNG，放进滚动层随人物一起移动 */
  drawEdges() {
    if (!this.graph || !this.world) return;
    const self = this;
    this.ensureEdgeCanvas(function () {
      self.renderEdgeImage();
    });
  },

  ensureEdgeCanvas(cb) {
    if (this.edgeCanvas) {
      cb();
      return;
    }
    const self = this;
    this.createSelectorQuery()
      .select("#edgeCanvas")
      .fields({ node: true, size: true })
      .exec(function (res) {
        if (res && res[0] && res[0].node) {
          self.edgeCanvas = res[0].node;
          cb();
        } else {
          self._canvasTries = (self._canvasTries || 0) + 1;
          if (self._canvasTries < 30) {
            setTimeout(function () {
              self.ensureEdgeCanvas(cb);
            }, 60);
          }
        }
      });
  },

  renderEdgeImage() {
    const g = this.graph;
    const canvas = this.edgeCanvas;
    if (!g || !canvas) return;
    const seq = (this._edgeSeq = (this._edgeSeq || 0) + 1);
    const w = this.world.w;
    const h = this.world.h;
    const ratio = Math.min(2, Math.max(1, Math.sqrt(3600000 / (w * h))));
    const pw = Math.round(w * ratio);
    const ph = Math.round(h * ratio);
    canvas.width = pw;
    canvas.height = ph;
    const ctx = canvas.getContext("2d");
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    const ox = this.viewOffset.x;
    const oy = this.viewOffset.y;
    const highlight = this.data.selected;

    g.edges.forEach(function (e) {
      const a = g.nodes.get(e.source);
      const b = g.nodes.get(e.target);
      if (!a || !b) return;
      const geo = layoutUtil.edgeGeometry(e, a, b);
      const style = canvasStyle(e, highlight);
      ctx.strokeStyle = style.color;
      ctx.lineWidth = style.width;
      ctx.setLineDash(style.dash);
      ctx.beginPath();
      if (geo.type === "line") {
        ctx.moveTo(geo.x1 + ox, geo.y1 + oy);
        ctx.lineTo(geo.x2 + ox, geo.y2 + oy);
      } else {
        ctx.moveTo(geo.x1 + ox, geo.y1 + oy);
        ctx.bezierCurveTo(
          geo.c1x + ox, geo.c1y + oy,
          geo.c2x + ox, geo.c2y + oy,
          geo.x2 + ox, geo.y2 + oy
        );
      }
      ctx.stroke();
      if (geo.knot) {
        ctx.setLineDash([]);
        ctx.beginPath();
        ctx.arc(geo.knot.x + ox, geo.knot.y + oy, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = "#a53a29";
        ctx.fill();
        ctx.lineWidth = 1.2;
        ctx.strokeStyle = "#f2ebdc";
        ctx.stroke();
      }
    });
    ctx.setLineDash([]);

    const self = this;
    wx.canvasToTempFilePath({
      canvas: canvas,
      fileType: "png",
      success: function (res) {
        if (seq !== self._edgeSeq) return;
        self.setData({ edgeImage: res.tempFilePath, edgeOpacity: 0 });
      },
      fail: function () {
        if (seq !== self._edgeSeq) return;
        // 导不出来时宁可不显示线，也不显示错位的线
        self.setData({ edgeImage: "", edgeOpacity: 1 });
      },
    });
  },

  onEdgesLoaded() {
    this.setData({ edgeOpacity: 1 });
  },

  onEdgesError() {
    this.setData({ edgeOpacity: 1 });
  },

  /**
   * 舞台尺寸。底部额外留出一段空白（约一张人物笺的高度），
   * 这样弹开人物笺后，仍能把最下面的人物滚到笺的上方点选。
   */
  stageMetrics(worldW, worldH, scale) {
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    const contentH = worldH * scale;
    const stageW = Math.max(vw, Math.round(worldW * scale));
    const stageH = Math.max(vh, Math.round(contentH + 220));
    const innerLeft = Math.round((stageW - worldW * scale) / 2);
    const innerTop = stageH > vh ? 0 : Math.round((vh - contentH) / 2);
    return { stageW: stageW, stageH: stageH, innerLeft: innerLeft, innerTop: innerTop };
  },

  computeFit(worldW, worldH, nodeViews) {
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    let scale = Math.min((vw - 28) / worldW, (vh - 28) / worldH, 1.1);
    scale = Math.max(0.42, Math.round(scale * 100) / 100);
    const stage = this.stageMetrics(worldW, worldH, scale);
    let center = null;
    for (let i = 0; i < nodeViews.length; i++) {
      if (nodeViews[i].isCenter) {
        center = nodeViews[i];
        break;
      }
    }
    let sl = 0;
    let st = 0;
    if (center) {
      sl = (center.left + NODE_W / 2) * scale + stage.innerLeft - vw / 2;
      st = (center.top + NODE_H / 2) * scale + stage.innerTop - vh / 2;
    }
    return {
      scale: scale,
      stageW: stage.stageW,
      stageH: stage.stageH,
      innerLeft: stage.innerLeft,
      innerTop: stage.innerTop,
      scrollLeft: Math.round(clamp(sl, 0, stage.stageW - vw)),
      scrollTop: Math.round(clamp(st, 0, stage.stageH - vh)),
    };
  },

  /** 初始视角：保持可读字号（约 0.85 倍），谱心居中，其余靠拖动查看 */
  computeFocus(worldW, worldH, nodeViews) {
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    let scale = Math.round(Math.min(1, Math.max(0.72, vw / 440)) * 100) / 100;
    const stage = this.stageMetrics(worldW, worldH, scale);
    let center = null;
    for (let i = 0; i < nodeViews.length; i++) {
      if (nodeViews[i].isCenter) {
        center = nodeViews[i];
        break;
      }
    }
    let sl = 0;
    let st = 0;
    if (center) {
      sl = (center.left + NODE_W / 2) * scale + stage.innerLeft - vw / 2;
      st = (center.top + NODE_H / 2) * scale + stage.innerTop - vh / 2;
    }
    return {
      scale: scale,
      stageW: stage.stageW,
      stageH: stage.stageH,
      innerLeft: stage.innerLeft,
      innerTop: stage.innerTop,
      scrollLeft: Math.round(clamp(sl, 0, stage.stageW - vw)),
      scrollTop: Math.round(clamp(st, 0, stage.stageH - vh)),
    };
  },

  /** 展开后把新人物所在的节点拉回视口中央 */
  focusNode(id) {
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    let node = null;
    for (let i = 0; i < this.data.nodes.length; i++) {
      if (this.data.nodes[i].id === id) {
        node = this.data.nodes[i];
        break;
      }
    }
    if (!node) return;
    const scale = this.data.scale || 1;
    const sl = (node.left + NODE_W / 2) * scale + this.data.innerLeft - vw / 2;
    const st = (node.top + NODE_H / 2) * scale + this.data.innerTop - vh / 2;
    const self = this;
    const nextLeft = Math.round(clamp(sl, 0, Math.max(0, this.data.stageW - vw)));
    const nextTop = Math.round(clamp(st, 0, Math.max(0, this.data.stageH - vh)));
    this._scrollLeft = nextLeft;
    this._scrollTop = nextTop;
    this.suppressSheetClose();
    this.setData({
      scrollLeft: nextLeft,
      scrollTop: nextTop,
    });
  },

  computeKeep(worldW, worldH) {
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    const scale = this.data.scale || 1;
    const stage = this.stageMetrics(worldW, worldH, scale);
    const curLeft = this._scrollLeft !== undefined ? this._scrollLeft : this.data.scrollLeft;
    const curTop = this._scrollTop !== undefined ? this._scrollTop : this.data.scrollTop;
    return {
      scale: scale,
      stageW: stage.stageW,
      stageH: stage.stageH,
      innerLeft: stage.innerLeft,
      innerTop: stage.innerTop,
      scrollLeft: Math.round(clamp(curLeft, 0, Math.max(0, stage.stageW - vw))),
      scrollTop: Math.round(clamp(curTop, 0, Math.max(0, stage.stageH - vh))),
    };
  },

  fitAll() {
    if (!this.world) return;
    const view = this.computeFit(this.world.w, this.world.h, this.data.nodes);
    this._scrollLeft = view.scrollLeft;
    this._scrollTop = view.scrollTop;
    this.suppressSheetClose();
    this.setData(view);
  },

  collapseAll() {
    const center = this.graph ? this.graph.center : this.data.centerId;
    if (!center) return;
    this.history = [];
    this.setData({ canBack: false, pickerVisible: false });
    this.loadCenter(center, false);
  },

  zoomBy(delta) {
    if (!this.world) return;
    let scale = Math.round((this.data.scale + delta) * 100) / 100;
    scale = clamp(scale, 0.35, 1.9);
    if (scale === this.data.scale) return;
    const vw = this.viewport.w;
    const vh = this.viewport.h;
    const worldW = this.world.w;
    const worldH = this.world.h;
    const stage = this.stageMetrics(worldW, worldH, scale);
    const curLeft = this._scrollLeft !== undefined ? this._scrollLeft : this.data.scrollLeft;
    const curTop = this._scrollTop !== undefined ? this._scrollTop : this.data.scrollTop;
    // 以视口中心为锚点缩放
    const worldX = (curLeft + vw / 2 - this.data.innerLeft) / this.data.scale;
    const worldY = (curTop + vh / 2 - this.data.innerTop) / this.data.scale;
    const sl = worldX * scale + stage.innerLeft - vw / 2;
    const st = worldY * scale + stage.innerTop - vh / 2;
    const nextLeft = Math.round(clamp(sl, 0, stage.stageW - vw));
    const nextTop = Math.round(clamp(st, 0, stage.stageH - vh));
    this._scrollLeft = nextLeft;
    this._scrollTop = nextTop;
    this.suppressSheetClose();
    this.setData({
      scale: scale,
      stageW: stage.stageW,
      stageH: stage.stageH,
      innerLeft: stage.innerLeft,
      innerTop: stage.innerTop,
      scrollLeft: nextLeft,
      scrollTop: nextTop,
    });
  },

  zoomIn() {
    this.zoomBy(0.18);
  },

  zoomOut() {
    this.zoomBy(-0.18);
  },

  onScroll(e) {
    this._scrollLeft = e.detail.scrollLeft;
    this._scrollTop = e.detail.scrollTop;
    // 拖动时只收起人物笺，保留选中人物和连线高亮，方便拖去看远处的亲属
    if (this.data.selectedNode && !this._suppressSheetClose) this.hideSheet();
  },

  hideSheet() {
    if (!this.data.selectedNode) return;
    this.setData({ selectedNode: null });
  },

  /** 程序化滚动（换谱心、展开、全览、缩放）时，短暂阻止“滚动即收起人物笺” */
  suppressSheetClose() {
    this._suppressSheetClose = true;
    if (this._sheetCloseTimer) clearTimeout(this._sheetCloseTimer);
    const self = this;
    this._sheetCloseTimer = setTimeout(function () {
      self._suppressSheetClose = false;
    }, 800);
  },

  // ---------- 谱心 ----------
  loadCenter(id, push) {
    if (!id) return;
    const seq = (this._seq = (this._seq || 0) + 1);
    this.pending.clear();
    this.graph = null;
    this.setData({
      loading: true,
      error: "",
      selected: null,
      selectedNode: null,
      notice: "",
      loadingName: "",
    });
    const self = this;
    api
      .get("/api/graph/network?" + api.qs({ center: id, depth: 1 }))
      .then(function (data) {
        if (seq !== self._seq) return;
        self.graph = self.makeGraph(data);
        if (push && self.data.centerId && self.data.centerId !== data.center) {
          self.history.push({ id: self.data.centerId, name: self.data.centerName });
        }
        self.setData({ canBack: self.history.length > 0, centerId: data.center });
        self.rebuild("focus");
      })
      .catch(function (err) {
        if (seq !== self._seq) return;
        self.loaded = true;
        self.setData({ loading: false, error: err.message || "关系数据载入失败" });
      });
  },

  goBack() {
    if (!this.history.length) return;
    const prev = this.history.pop();
    this.setData({ canBack: this.history.length > 0 });
    this.loadCenter(prev.id, false);
  },

  useMe() {
    if (!this.meId) {
      const user = session.getUser();
      wx.showToast({ title: user && user.person_bound ? "无可见人物" : "账号未绑定人物", icon: "none" });
      return;
    }
    this.loadCenter(this.meId, true);
  },

  openPicker() {
    this.setData({ pickerVisible: true });
  },

  closePicker() {
    this.setData({ pickerVisible: false });
  },

  onPick(e) {
    const person = e.detail.person;
    if (!person) return;
    this.history = [];
    this.setData({ pickerVisible: false, canBack: false });
    this.loadCenter(person.id, false);
  },

  // ---------- 人物交互 ----------
  onNodeTap(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    if (this._longPressed) {
      this._longPressed = false;
      return;
    }
    this.select(id);
    const g = this.graph;
    const node = g && g.nodes.get(id);
    if (node && !node.expanded && id !== g.center) this.expandNode(id);
  },

  onNodeLong(e) {
    const id = Number(e.currentTarget.dataset.id);
    if (!id) return;
    this._longPressed = true;
    const self = this;
    wx.showActionSheet({
      itemList: ["设为谱心", "称呼计算", "查看资料"],
      success: function (res) {
        if (res.tapIndex === 0) self.loadCenter(id, true);
        else if (res.tapIndex === 1) wx.navigateTo({ url: "/pages/kinship/kinship?b=" + id });
        else wx.navigateTo({ url: "/pages/person/person?id=" + id });
      },
      fail: function () {},
      complete: function () {
        setTimeout(function () {
          self._longPressed = false;
        }, 400);
      },
    });
  },

  select(id) {
    const g = this.graph;
    if (!g) return;
    const n = g.nodes.get(id);
    if (!n) return;
    const view = {
      id: n.id,
      name: n.name,
      kin: n.kin || n.rel || (id === g.center ? "谱心" : ""),
      meta: [format.years(n), format.ageText(n)].filter(Boolean).join(" · ") || (n.is_living === false ? "已故" : "谱中人物"),
      avatar: format.avatarOf(n),
      expanded: !!n.expanded,
      isCenter: id === g.center,
    };
    // 只改选中状态，不重建节点数组，避免入场动画被重新触发
    const self = this;
    this.setData({ selected: id, selectedNode: view }, function () {
      self.drawEdges();
    });
  },

  closeSheet() {
    const self = this;
    this.setData({ selected: null, selectedNode: null }, function () {
      self.scheduleEdgeRefresh();
    });
  },

  scheduleEdgeRefresh() {
    if (this._edgeRefreshTimer) clearTimeout(this._edgeRefreshTimer);
    const self = this;
    this._edgeRefreshTimer = setTimeout(function () {
      self._edgeRefreshTimer = null;
      self.drawEdges();
    }, 120);
  },

  openPerson() {
    if (this.data.selectedNode) {
      wx.navigateTo({ url: "/pages/person/person?id=" + this.data.selectedNode.id });
    }
  },

  openKinship() {
    if (this.data.selectedNode) {
      wx.navigateTo({ url: "/pages/kinship/kinship?b=" + this.data.selectedNode.id });
    }
  },

  setCenter() {
    if (!this.data.selectedNode) return;
    const id = this.data.selectedNode.id;
    this.closeSheet();
    this.loadCenter(id, true);
  },

  // ---------- 展开一跳亲缘 ----------
  expandNode(id) {
    const g = this.graph;
    if (!g) return;
    const node = g.nodes.get(id);
    if (!node || node.expanded || node.loading || this.pending.has(id)) return;
    if (g.nodes.size > 320) {
      wx.showToast({ title: "关系太多，先换个谱心吧", icon: "none" });
      return;
    }
    this.pending.add(id);
    node.loading = true;
    this.setData({ loadingName: node.name });
    this.rebuild(false);
    const seq = this._seq;
    const self = this;
    api
      .get("/api/graph/network?" + api.qs({ center: id, depth: 1 }))
      .then(function (data) {
        if (seq !== self._seq || !self.graph) return;
        const result = self.mergeNeighborhood(self.graph, data, id);
        self.graph = result.graph;
        self.rebuild(false);
        self.focusNode(id);
        if (result.added > 0) {
          self.setData({ notice: "+" + result.added + " 人 · " + node.name + "的亲缘" });
          if (self._noticeTimer) clearTimeout(self._noticeTimer);
          self._noticeTimer = setTimeout(function () {
            self.setData({ notice: "" });
          }, 2600);
        }
      })
      .catch(function (err) {
        const current = self.graph && self.graph.nodes.get(id);
        if (current) current.loading = false;
        self.rebuild(false);
        wx.showToast({ title: err.message || "展开失败", icon: "none" });
      })
      .then(function () {
        self.pending.delete(id);
        self.setData({ loadingName: "" });
      });
  },

  retry() {
    this.loadCenter(this.data.centerId, false);
  },

  onShareAppMessage() {
    return {
      title: (this.data.centerName || "关系") + " · 家族关系图",
      path: "/pages/network/network",
    };
  },
});
