/**
 * 小程序工程静态自检（无需微信开发者工具）：
 *   1. WXML 标签闭合、插值配对；
 *   2. app.json 里每个页面的 4 个文件是否齐全；
 *   3. tabBar 图标、usingComponents 组件文件是否存在；
 *   4. WXML 里绑定的事件处理函数是否在页面 / 组件 JS 中定义。
 *
 * 用法：node scripts/miniprogram-check.js
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..", "miniprogram");
const VOID = new Set([
  "input", "image", "icon", "progress", "slider", "switch", "checkbox", "radio",
  "textarea", "import", "include", "wxs",
]);

const issues = [];
function fail(message) {
  issues.push(message);
}

function walk(dir, out) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else out.push(p);
  }
}

function checkWxml(file) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file);
  if ((src.match(/\{\{/g) || []).length !== (src.match(/\}\}/g) || []).length) {
    fail(rel + "：{{ }} 插值不配对");
  }
  const stack = [];
  const re = /<\/?([a-zA-Z][\w-]*)([^>]*?)(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    const [full, tag, attrs, selfClose] = m;
    if (attrs.includes("{{") !== attrs.includes("}}")) fail(rel + "：<" + tag + "> 属性插值不完整");
    if (full.startsWith("</")) {
      const top = stack.pop();
      if (top !== tag) fail(rel + "：标签不匹配 <" + top + "> 与 </" + tag + ">");
    } else if (!selfClose && !VOID.has(tag)) {
      stack.push(tag);
    }
  }
  if (stack.length) fail(rel + "：未闭合标签 " + stack.join(", "));
}

/** 用假 Page/Component 加载脚本，拿到事件处理函数表 */
function loadHandlers(file) {
  let captured = null;
  global.Page = function (config) {
    captured = config;
  };
  global.Component = function (config) {
    captured = config;
  };
  global.getApp = function () {
    return { globalData: {} };
  };
  global.wx = global.wx || {};
  delete require.cache[require.resolve(file)];
  try {
    require(file);
  } catch (e) {
    fail(path.relative(ROOT, file) + "：加载失败 " + e.message);
    return null;
  }
  return captured;
}

function checkHandlers(wxmlFile, jsFile) {
  const config = loadHandlers(jsFile);
  if (!config) return;
  // 自定义组件的方法写在 methods 里，页面直接挂在配置上
  const scope = config.methods || config;
  const src = fs.readFileSync(wxmlFile, "utf8");
  const re = /\b(?:bind|catch)(?::)?([a-zA-Z]+)\s*=\s*"([^"{}]+)"/g;
  let m;
  const missing = new Set();
  while ((m = re.exec(src))) {
    const fn = m[2].trim();
    if (fn && typeof scope[fn] !== "function") missing.add(fn);
  }
  if (missing.size) {
    fail(path.relative(ROOT, wxmlFile) + "：事件处理函数未定义 → " + Array.from(missing).join(", "));
  }
}

function main() {
  const files = [];
  walk(ROOT, files);

  files.filter((f) => f.endsWith(".wxml")).forEach(checkWxml);

  const app = JSON.parse(fs.readFileSync(path.join(ROOT, "app.json"), "utf8"));
  app.pages.forEach(function (page) {
    [".js", ".json", ".wxml", ".wxss"].forEach(function (ext) {
      if (!fs.existsSync(path.join(ROOT, page + ext))) fail("缺少文件 " + page + ext);
    });
    const js = path.join(ROOT, page + ".js");
    const wxml = path.join(ROOT, page + ".wxml");
    if (fs.existsSync(js) && fs.existsSync(wxml)) checkHandlers(wxml, js);
  });

  ((app.tabBar && app.tabBar.list) || []).forEach(function (item) {
    ["iconPath", "selectedIconPath"].forEach(function (key) {
      if (item[key] && !fs.existsSync(path.join(ROOT, item[key]))) fail("缺少图标 " + item[key]);
    });
  });

  const checkedComponents = new Set();
  files
    .filter((f) => f.endsWith(".json") && f.includes("pages"))
    .forEach(function (f) {
      const conf = JSON.parse(fs.readFileSync(f, "utf8"));
      Object.keys(conf.usingComponents || {}).forEach(function (name) {
        const target = conf.usingComponents[name];
        const base = target.startsWith("/") ? path.join(ROOT, target) : path.resolve(path.dirname(f), target);
        [".js", ".json", ".wxml", ".wxss"].forEach(function (ext) {
          if (!fs.existsSync(base + ext)) fail("组件 " + name + " 缺少 " + path.basename(base) + ext);
        });
        if (checkedComponents.has(base)) return;
        checkedComponents.add(base);
        if (fs.existsSync(base + ".js") && fs.existsSync(base + ".wxml")) {
          checkHandlers(base + ".wxml", base + ".js");
        }
      });
    });

  if (issues.length) {
    console.log("发现 " + issues.length + " 个问题：");
    issues.forEach((i) => console.log(" ✗ " + i));
    process.exitCode = 1;
  } else {
    console.log("小程序工程自检通过：" + files.filter((f) => f.endsWith(".wxml")).length + " 个 WXML、"
      + app.pages.length + " 个页面");
  }
}

main();
