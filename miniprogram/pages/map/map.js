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
    scrollInto: "",
    mappedCount: 0,
    unlocated: 0,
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
            deceased: format.isDeceased(item.person),
          });
        });

        const groups = Array.from(byAddress.values()).sort(function (a, b) {
          return b.people.length - a.people.length || (a.address < b.address ? -1 : a.address > b.address ? 1 : 0);
        });
        groups.forEach(function (g) {
          g.sourceText = g.sourceLabels.length ? g.sourceLabels.join(" · ") : "人物地址";
        });
        const markers = groups.map(function (g, index) {
          return {
            id: index,
            latitude: g.lat,
            longitude: g.lng,
            iconPath: "/images/map-pin.png",
            width: 30,
            height: 38,
            anchor: { x: 0.5, y: 1 },
            callout: {
              content: g.address + " · " + g.people.length + "人",
              color: "#2a231a",
              fontSize: 12,
              borderRadius: 6,
              padding: 6,
              bgColor: "#fbf6ea",
              display: index === 0 ? "ALWAYS" : "BYCLICK",
              textAlign: "center",
            },
          };
        });
        const fitPoints = groups.map(function (g) {
          return { latitude: g.lat, longitude: g.lng };
        });
        const mappedCount = groups.reduce(function (sum, g) {
          return sum + g.people.length;
        }, 0);
        const first = groups[0];
        self.setData({
          loading: false,
          groups: groups,
          markers: markers,
          fitPoints: fitPoints,
          center: first ? { latitude: first.lat, longitude: first.lng } : DEFAULT_CENTER,
          mapScale: groups.length ? 8 : 4,
          selectedIndex: groups.length ? 0 : -1,
          mappedCount: mappedCount,
          unlocated: unlocated,
        });
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || "地图数据载入失败" });
      })
      .then(function () {
        if (done) done();
      });
  },

  selectGroup(index) {
    const group = this.data.groups[index];
    if (!group) return;
    const markers = this.data.markers.map(function (marker, i) {
      const next = Object.assign({}, marker);
      next.callout = Object.assign({}, marker.callout, {
        display: i === index ? "ALWAYS" : "BYCLICK",
      });
      return next;
    });
    this.setData({
      selectedIndex: index,
      markers: markers,
      center: { latitude: group.lat, longitude: group.lng },
      mapScale: 12,
      fitPoints: [],
      scrollInto: "place-" + index,
    });
  },

  onMarkerTap(e) {
    this.selectGroup(Number(e.detail.markerId));
  },

  onGroupTap(e) {
    this.selectGroup(Number(e.currentTarget.dataset.index));
  },

  openPerson(e) {
    const id = e.currentTarget.dataset.id;
    if (id) wx.navigateTo({ url: "/pages/person/person?id=" + id });
  },

  retry() {
    this.load();
  },
});
