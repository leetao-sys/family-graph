const api = require("../../utils/api");
const session = require("../../utils/session");
const format = require("../../utils/format");
const markdown = require("../../utils/markdown");

Page({
  data: {
    id: 0,
    article: null,
    html: "",
    dateText: "",
    authorName: "",
    loading: true,
    error: "",
  },

  onLoad(options) {
    if (!session.getToken()) {
      wx.reLaunch({ url: "/pages/login/login" });
      return;
    }
    const id = Number(options && options.id);
    if (!id) {
      this.setData({ loading: false, error: "缺少文章编号" });
      return;
    }
    this.setData({ id: id });
    this.load(id);
  },

  load(id) {
    this.setData({ loading: true, error: "" });
    const self = this;
    api
      .get("/api/articles/" + id)
      .then(function (article) {
        self.setData({
          article: article,
          html: markdown.renderContent(article.content, article.format),
          dateText: format.shortDate(article.updated_at || article.created_at),
          authorName: (article.author && article.author.name) || "佚名",
          loading: false,
        });
        wx.setNavigationBarTitle({ title: article.title || "文章" });
      })
      .catch(function (err) {
        self.setData({ loading: false, error: err.message || "文章载入失败" });
      });
  },

  retry() {
    this.load(this.data.id);
  },

  onShareAppMessage() {
    const article = this.data.article || {};
    return {
      title: article.title || "家族文章",
      path: "/pages/article/article?id=" + this.data.id,
    };
  },
});
