# 服务器部署（Ubuntu + Docker）

适用于腾讯云轻量 / CVM 等 Ubuntu 22.04、24.04 服务器，2 核 4G 起。
下面以部署到 `/opt/family-graph` 为例。

## 1. 安装 Docker 与 Compose

```bash
sudo apt-get update
sudo apt-get install -y docker.io docker-compose-v2
sudo systemctl enable --now docker
```

国内服务器拉 Docker Hub 通常不通，配置镜像加速（腾讯云内网地址）：

```bash
sudo mkdir -p /etc/docker
printf '{"registry-mirrors":["https://mirror.ccs.tencentyun.com"]}\n' | sudo tee /etc/docker/daemon.json
sudo systemctl restart docker
```

> 其他云厂商请换成对应的镜像加速地址。校验：`docker info --format '{{json .RegistryConfig.Mirrors}}'`。

## 2. 上传源码

在本机仓库根目录打包（排除依赖与产物）：

```bash
tar -czf fg-src.tar.gz \
  --exclude=node_modules --exclude=frontend/dist --exclude=.git \
  --exclude=.venv --exclude=backend/data --exclude=__pycache__ \
  backend frontend scripts docker-compose.yml .env.example
scp -P <SSH端口> fg-src.tar.gz ubuntu@<服务器IP>:/tmp/
```

服务器上解包：

```bash
sudo mkdir -p /opt/family-graph && sudo chown $USER:$USER /opt/family-graph
tar -xzf /tmp/fg-src.tar.gz -C /opt/family-graph
cd /opt/family-graph
```

## 3. 写 .env

```bash
cp .env.example .env
```

至少改这几项（其余保持默认即可）：

| 变量 | 说明 |
|---|---|
| `DB_PASSWORD` | 只能用字母、数字、`-`、`_`；生成：`openssl rand -hex 16` |
| `SECRET_KEY` | 生成：`openssl rand -hex 32`；改了会让所有登录失效 |
| `ADMIN_PASSWORD` | 初始管理员密码，首次登录会强制修改 |
| `WEB_PORT` | 默认 8080；现在只绑定 127.0.0.1，由 1Panel OpenResty 反代 |
| `PIP_INDEX_URL` | 国内构建加速：`https://mirrors.cloud.tencent.com/pypi/simple` |
| `NPM_REGISTRY` | 国内构建加速：`https://registry.npmmirror.com` |

```bash
chmod 600 .env
```

## 4. 构建并启动

```bash
sudo docker compose build       # 首次约 3–8 分钟（有构建缓存后更快）
sudo docker compose up -d
sudo docker compose ps          # 等 backend / db 变成 healthy
curl http://127.0.0.1:8080/api/health
```

首次启动会自动建表并创建管理员（`ADMIN_USERNAME` / `ADMIN_PASSWORD`）。

## 5. 生成演示数据

```bash
sudo docker compose exec -T backend python -m app.demo
# 需要 3000 人性能基准数据时：
# sudo docker compose exec -T backend python -m app.demo --large
```

演示数据：约 65 人、100 条关系，成员账号 `liming / Demo1234`、`xiaowen / Demo1234`。

## 6. 切换成真实数据（全局替换测试数据）

确认要丢掉演示数据后：

```bash
cd /opt/family-graph
bash scripts/reset-test-data.sh        # 会二次确认；-y 跳过
```

> 如果提示 `permission denied ... docker.sock`，说明当前会话还没加载 docker 组：
> 重新登录 SSH，或改用 `sudo bash scripts/reset-test-data.sh`。

它会 `docker compose down -v` 删除数据库卷与头像卷，再重新启动，效果是：

- 演示人物、关系、文章、账号、头像全部清空；
- 只剩 `.env` 里的管理员账号；
- `./backups` 里的备份文件保留。

然后用 `ADMIN_PASSWORD` 登录 → 修改密码 → 「管理后台 → 导入导出」导入真实 JSON
（JSON 由旧环境导出；头像文件需要另外备份 `media` 卷）。

## 7. 接域名与 HTTPS

当前生产环境使用 **1Panel + OpenResty** 统一接管 80/443：

- `www.kongtongshu.com`、`api.kongtongshu.com` 的 A 记录都指向服务器公网 IP；
- 域名已完成 ICP 备案（`浙ICP备2024132176号-3`）；
- 1Panel → 网站 → 创建反向代理，代理地址 `127.0.0.1:8080`；
- 证书使用 1Panel 的 Let's Encrypt（HTTP 验证），已开启自动续签；
- 家谱自身的 `web` 容器只绑定 `127.0.0.1:8080`，不再对公网暴露。

验证：

```bash
curl -I https://www.kongtongshu.com
curl -I https://api.kongtongshu.com/api/public/settings
```

HTTP 会自动 301 到 HTTPS。

1Panel 面板地址与账号：

```bash
sudo 1pctl user-info
```

面板端口 `10086` 默认不对公网开放；建议安全组只允许你的 IP，或用 SSH 隧道访问。

`.env` 里的 `COOKIE_SECURE` 已设为 `true`；HTTPS 访问网页时登录 Cookie 才会下发。

### 小程序后台

在微信公众平台 → 开发管理 → 开发设置 → 服务器域名，添加：

| 类型 | 域名 |
|---|---|
| request 合法域名 | `https://api.kongtongshu.com` |
| uploadFile 合法域名 | `https://api.kongtongshu.com` |
| downloadFile 合法域名 | `https://api.kongtongshu.com` |

然后把 `miniprogram/config.js` 改为 `USE_PROD = true`，重新编译、上传体验版。

## 8. 日常运维

```bash
sudo docker compose ps
sudo docker compose logs -f backend
sudo docker compose pull && sudo docker compose up -d   # 用镜像升级时
sudo docker compose exec -T backup /usr/local/bin/backup-loop.sh now   # 立即备份（如镜像支持）
```

- 备份默认在 `./backups`，保留 `BACKUP_KEEP_DAYS` 天；建议再同步一份到对象存储。
- 日志已限制 10MB × 3，不会写满磁盘。
- 安全组只开 `22 / 80 / 443`；`8080` 只在内网或调试期开放。
