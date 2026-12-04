/**
 * 请求层：统一加鉴权头、错误信息、401 跳登录。
 * 后端同时支持 Cookie（网页）与 Bearer Token（小程序），这里全部走 Token。
 */
const { BASE_URL } = require("../config");
const session = require("./session");

let redirecting = false;

function goLogin() {
  if (redirecting) return;
  redirecting = true;
  session.clear();
  wx.reLaunch({
    url: "/pages/login/login",
    complete: function () {
      setTimeout(function () {
        redirecting = false;
      }, 800);
    },
  });
}

function ApiError(status, message, warnings) {
  this.name = "ApiError";
  this.status = status;
  this.message = message || "请求失败";
  this.warnings = warnings || [];
}
ApiError.prototype = Object.create(Error.prototype);
ApiError.prototype.constructor = ApiError;

function messageOf(detail, status) {
  if (typeof detail === "string" && detail) return detail;
  if (Array.isArray(detail)) {
    return (
      detail
        .map(function (d) {
          return d && d.msg ? String(d.msg).replace(/^Value error, /, "") : "";
        })
        .filter(Boolean)
        .join("；") || "提交的内容有误"
    );
  }
  if (detail && typeof detail === "object") {
    if (detail.warnings) return "需要确认";
    if (detail.detail) return messageOf(detail.detail, status);
  }
  if (status === 401) return "登录已过期，请重新登录";
  if (status === 403) return "没有权限";
  if (status === 404) return "内容不存在或已被删除";
  if (status === 413) return "文件太大了";
  if (status >= 500) return "服务器开小差了，请稍后重试";
  return "请求失败（" + status + "）";
}

function urlOf(path) {
  return /^https?:\/\//.test(path) ? path : BASE_URL + path;
}

function request(path, options) {
  options = options || {};
  const method = options.method || "GET";
  const needAuth = options.auth !== false;
  const header = Object.assign({ "X-Requested-With": "family-graph" }, options.header || {});
  if (options.data !== undefined) header["Content-Type"] = "application/json";
  if (needAuth) {
    const token = session.getToken();
    if (token) header.Authorization = "Bearer " + token;
  }
  return new Promise(function (resolve, reject) {
    wx.request({
      url: urlOf(path),
      method: method,
      data: options.data,
      header: header,
      timeout: 20000,
      success: function (res) {
        const status = res.statusCode;
        const body = res.data;
        if (status >= 200 && status < 300) {
          resolve(body);
          return;
        }
        if (status === 401 && path.indexOf("/api/auth/login") !== 0) {
          goLogin();
          reject(new ApiError(401, "登录已过期，请重新登录"));
          return;
        }
        if (status === 403 && body && String(body.detail || "").indexOf("初始密码") >= 0) {
          wx.reLaunch({ url: "/pages/password/password?forced=1" });
          reject(new ApiError(403, body.detail));
          return;
        }
        let detail = body;
        if (body && typeof body === "object" && !Array.isArray(body) && "detail" in body) detail = body.detail;
        const warnings =
          detail && typeof detail === "object" && !Array.isArray(detail) && detail.warnings ? detail.warnings : [];
        reject(new ApiError(status, messageOf(detail, status), warnings));
      },
      fail: function () {
        reject(new ApiError(0, "网络连接失败，请检查网络后重试"));
      },
    });
  });
}

function get(path, options) {
  return request(path, options);
}

function post(path, data, options) {
  return request(path, Object.assign({ method: "POST", data: data === undefined ? {} : data }, options || {}));
}

function put(path, data, options) {
  return request(path, Object.assign({ method: "PUT", data: data === undefined ? {} : data }, options || {}));
}

function del(path, options) {
  return request(path, Object.assign({ method: "DELETE" }, options || {}));
}

/** 上传文件（头像）。wx.uploadFile 不走 wx.request，单独处理。 */
function upload(path, filePath) {
  const token = session.getToken();
  const header = { "X-Requested-With": "family-graph" };
  if (token) header.Authorization = "Bearer " + token;
  return new Promise(function (resolve, reject) {
    wx.uploadFile({
      url: urlOf(path),
      filePath: filePath,
      name: "file",
      header: header,
      timeout: 60000,
      success: function (res) {
        let body = res.data;
        try {
          body = JSON.parse(res.data);
        } catch (e) {
          /* 非 JSON 响应 */
        }
        if (res.statusCode >= 200 && res.statusCode < 300) {
          resolve(body);
          return;
        }
        if (res.statusCode === 401) {
          goLogin();
          reject(new ApiError(401, "登录已过期，请重新登录"));
          return;
        }
        let detail = body;
        if (body && typeof body === "object" && "detail" in body) detail = body.detail;
        reject(new ApiError(res.statusCode, messageOf(detail, res.statusCode)));
      },
      fail: function () {
        reject(new ApiError(0, "上传失败，请检查网络后重试"));
      },
    });
  });
}

/**
 * 图片地址。头像接口要求登录，而 <image src> 不能加请求头，
 * 所以把 token 拼到查询串里（后端 /api/media/avatars 支持 ?token=）。
 */
function mediaUrl(path) {
  if (!path) return "";
  if (/^data:/.test(path)) return path;
  const token = session.getToken();
  const base = urlOf(path);
  if (!token) return base;
  return base + (base.indexOf("?") >= 0 ? "&" : "?") + "token=" + encodeURIComponent(token);
}

function qs(params) {
  const parts = [];
  Object.keys(params || {}).forEach(function (key) {
    const value = params[key];
    if (value === undefined || value === null || value === "") return;
    parts.push(encodeURIComponent(key) + "=" + encodeURIComponent(String(value)));
  });
  return parts.join("&");
}

module.exports = { request, get, post, put, del, upload, mediaUrl, qs, ApiError, BASE_URL };
