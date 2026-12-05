const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");

const DEFAULT_CENTER = { latitude: 35.0, longitude: 105.0 };

Page({
  data: {
    loading: true,
    error: "",
    groups: [],
    markers: [],
    fitPoints: [],
    center: DEFAULT_CENTER,
    mapScale: 4,
    selectedIndex: -1,
    mappedCount: 0,
    totalPlaces: 0,
    unlocated: 0,
    query: "",
    searched: false,
    resultCount: 0,
    panelVisible: false,
    panelAddress: "",
    panelSub: "",
    panelPeople: [],
    panelListHeight: 10,
  },

  onLoad() {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    this.load();
  },

  onShow() {
    if (!session.getToken()) wx.reLaunch({ url: "/pages/login/login" });
  },

  onPullDownRefresh() {
    this.load(function () {
      wx.stopPullDownRefresh();
    });
  },

  load(done) {
    const self = this;
    this.setData({ loading: true, error: "" });
    api
      .get("/api/map/persons")
      .then(function (data) {
        const places = data.places || {};
        const items = data.items || [];
        const missing = data.missing || [];
        const byAddress = new Map();
        let unlocated = missing.length;

        items.forEach(function (item) {
          const place = places[item.address];
          if (!place || place.lat === null || place.lng === null || place.lat === undefined) {
            unlocated += 1;
            return;
          }
          let group = byAddress.get(item.address);
          if (!group) {
            group = {
              address: item.address,
              lat: Number(place.lat),
              lng: Number(place.lng),
              formatted: place.formatted || "",
              sourceLabels: [],
              people: [],
            };
            byAddress.set(item.address, group);
          }
          if (item.source_label && group.sourceLabels.indexOf(item.source_label) < 0) {
            group.sourceLabels.push(item.source_label);
          }
          group.people.push({
            id: item.person.id,
            name: item.person.name,
            avatar: format.avatarOf(item.person),
            years: format.years(item.person) || "",
            ageText: format.ageText(item.person),
            genText: format.generationText(item.person) || "",
            deceased: format.isDeceased(item.person),
          });
        });

        const groups = Array.from(byAddress.values()).sort(function (a, b) {
          return b.people.length - a.people.length || (a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
        });
        groups.forEach(function (g) {
          g.sourceText = g.sourceLabels.length ? g.sourceLabels.join(" · ") : "人物地址";
        });

        self.allGroups = groups;
        self.totalMapped = groups.reduce(function (sum, g) {
          return sum + g.people.length;
        }, 0);
        self.setData(
          {
            loading: false,
            mappedCount: self.totalMapped,
            totalPlaces: groups.length,
            unlocated: unlocated,
          },
          function () {
            if (self.data.query.trim()) self.search();
            else self.resetView();
            if (done) done();
          }
        );
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || "地图数据载入失败" });
        if (done) done();
      });
  },

  /** 把一组地点画到地图上；selectIndex 指定展开哪一处的人物面板 */
  applyGroups(groups, opts) {
    opts = opts || {};
    const selectIndex = opts.selectIndex === undefined ? -1 : opts.selectIndex;
    const markers = groups.map(function (g, index) {
      const names = g.people
        .slice(0, 3)
        .map(function (p) {
          return p.name;
        })
        .join("、");
      const suffix = g.people.length > 3 ? " 等" : "";
      return {
        id: index,
        latitude: g.lat,
        longitude: g.lng,
        iconPath: "/images/map-pin.png",
        width: 30,
        height: 38,
        anchor: { x: 0.5, y: 1 },
        callout: {
          content: g.address + " · " + names + suffix + (g.people.length > 1 ? "（" + g.people.length + "人）" : ""),
          color: "#2a231a",
          fontSize: 12,
          borderRadius: 6,
          padding: 6,
          bgColor: "#fbf6ea",
          display: index === selectIndex ? "ALWAYS" : "BYCLICK",
          textAlign: "center",
        },
      };
    });
    const fitPoints = groups.map(function (g) {
      return { latitude: g.lat, longitude: g.lng };
    });
    const first = groups[selectIndex] || groups[0];
    const self = this;
    this.setData(
      {
        groups: groups,
        markers: markers,
        fitPoints: opts.fit === false ? [] : fitPoints,
        center: first ? { latitude: first.lat, longitude: first.lng } : DEFAULT_CENTER,
        mapScale: groups.length === 1 ? 11 : 7,
        selectedIndex: selectIndex,
        panelVisible: false,
      },
      function () {
        if (opts.openPanel && first) self.openGroup(selectIndex < 0 ? 0 : selectIndex);
      }
    );
  },

  /** 恢复全部地点（搜索框为空时与改动前一致） */
  resetView() {
    this.setData({ searched: false, resultCount: 0, panelVisible: false, selectedIndex: -1 });
    this.applyGroups(this.allGroups || [], {});
  },

  onQuery(e) {
    this.setData({ query: e.detail.value });
  },

  clearQuery() {
    this.setData({ query: "" });
    this.resetView();
  },

  search() {
    const q = this.data.query.trim();
    if (!q) {
      this.resetView();
      return;
    }
    const groups = [];
    (this.allGroups || []).forEach(function (g) {
      const people = g.people.filter(function (p) {
        return p.name.indexOf(q) >= 0;
      });
      if (people.length) {
        groups.push(Object.assign({}, g, { people: people }));
      }
    });
    const resultCount = groups.reduce(function (sum, g) {
      return sum + g.people.length;
    }, 0);
    if (!resultCount) {
      this.setData({
        searched: true,
        resultCount: 0,
        groups: [],
        markers: [],
        fitPoints: [],
        panelVisible: false,
        selectedIndex: -1,
      });
      return;
    }
    this.setData({ searched: true, resultCount: resultCount });
    // 只匹配到一个人时直接展开人物信息，省去再点一次标记
    this.applyGroups(groups, { openPanel: resultCount === 1 });
  },

  openGroup(index) {
    const group = this.data.groups[index];
    if (!group) return;
    const markers = this.data.markers.map(function (marker, i) {
      const next = Object.assign({}, marker);
      next.callout = Object.assign({}, marker.callout, {
        display: i === index ? "ALWAYS" : "BYCLICK",
      });
      return next;
    });
    let sub = group.sourceText || "";
    if (group.formatted && group.formatted !== group.address) sub += " · " + group.formatted;
    this.setData({
      selectedIndex: index,
      markers: markers,
      center: { latitude: group.lat, longitude: group.lng },
      mapScale: 12,
      fitPoints: [],
      panelVisible: true,
      panelAddress: group.address,
      panelSub: sub,
      panelPeople: group.people,
      // 1 人约 8vh，最多 30vh；给 scroll-view 一个确定高度才能滚动
      panelListHeight: Math.min(30, Math.max(8, group.people.length * 8)),
    });
  },

  closePanel() {
    const markers = this.data.markers.map(function (marker) {
      const next = Object.assign({}, marker);
      next.callout = Object.assign({}, marker.callout, { display: "BYCLICK" });
      return next;
    });
    this.setData({ panelVisible: false, selectedIndex: -1, markers: markers });
  },

  onMarkerTap(e) {
    this.openGroup(Number(e.detail.markerId));
  },

  openPerson(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: "/pages/person/person?id=" + id });
  },

  retry() {
    this.load();
  },
});
