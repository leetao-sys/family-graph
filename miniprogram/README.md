# 家族关系图谱 · 微信小程序

原生小程序（WXML / WXSS / JS），没有构建步骤，也没有 npm 依赖。

## 导入与运行

1. 安装 [微信开发者工具](https://developers.weixin.qq.com/miniprogram/dev/devtools/download.html)（稳定版）。
2. 「导入项目」→ 目录选这个 `miniprogram/` 文件夹。
3. AppID：
   - 有正式 AppID：把 `project.config.json` 里的 `"appid": "touristappid"` 换成自己的；
   - 还没有：保留 `touristappid`，选择「不使用云服务 / 测试号」也能跑界面。
4. 修改 `config.js` 里的后端地址：
   - `USE_PROD = false` + `DEV_MODE = "local"`：本机后端 `http://127.0.0.1:8000`
   - `USE_PROD = false` + `DEV_MODE = "remote"`：远程测试服务器（把 `config.js` 里的 `REMOTE_BASE_URL` 改成你自己的开发服务器地址，仅开发调试）
   - `USE_PROD = true`：正式环境 `https://api.kongtongshu.com`（必须是已备案 + HTTPS 域名）
5. 「详情 → 本地设置」勾选 **不校验合法域名、web-view（业务域名）、TLS 版本以及 HTTPS 证书**。
6. 点「微信一键登录」。账号由家族管理员在网页端「谱务管理 → 微信用户」中绑定；首次使用若提示未绑定，把页面上的绑定码告诉管理员，绑定后点「重新检查」即可。

> 真机预览和体验版必须使用 HTTPS 域名，并且要在小程序后台把域名加入
> 「开发 → 开发设置 → 服务器域名」的 request / uploadFile / downloadFile 白名单。
> 上线前的备案、类目、隐私指引等准备项见 [../docs/miniprogram/01-准备清单.md](../docs/miniprogram/01-准备清单.md)。

## 目录

| 路径 | 说明 |
|---|---|
| `pages/tree` | 族谱长卷（核心页，代数最多到始祖那一代） |
| `pages/network` | 关系视图（首页）：谱心居中，点人物展开一跳亲缘，带动画 |
| `pages/persons` / `pages/person` | 人物名录 / 人物详情 |
| `pages/kinship` | 称呼计算 |
| `pages/articles` / `pages/article` | 文章列表 / 详情 |
| `pages/map` | 族人地图：按姓名搜索，点标记查看该地点人物 |
| `pages/me` | 我的：生日提醒、隐私说明、退出 |
| `pages/login` / `pages/password` | 微信登录（未绑定提示绑定码）/ 修改密码 |
| `components/person-picker` | 人物搜索选择器 |
| `utils/api.js` | 请求层（Bearer Token、错误处理、401 跳转） |
| `utils/tree-layout.js` | 族谱布局（移植自网页端，输出线段） |
| `utils/network-layout.js` | 关系视图布局（世代分行 + 卡片避让） |
| `utils/markdown.js` | Markdown → rich-text |
| `utils/format.js` | 农历、生卒、世代、默认头像 |
| `images/` | tabBar 图标与默认头像，由 `../scripts/miniprogram_assets.py` 生成 |

## 自检

```bash
node ../scripts/miniprogram-check.js
```

检查 WXML 标签闭合、页面文件完整性、tabBar 图标与组件引用、事件处理函数是否存在。
