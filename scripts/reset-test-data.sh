#!/usr/bin/env bash
# 清空测试数据（数据库 + 头像卷）并重新初始化。
#
# 用途：演示/测试阶段结束后，切换成真实家族数据之前，把库恢复成「只有管理员」的干净状态。
# 不会删除 ./backups 里的备份文件；需要保留头像时请先备份 media 卷。
#
# 用法：
#   bash scripts/reset-test-data.sh        # 交互确认
#   bash scripts/reset-test-data.sh -y     # 跳过确认
set -euo pipefail
cd "$(dirname "$0")/.."

if [ "${1:-}" != "-y" ]; then
  echo "将删除数据库卷 db-data 与头像卷 media（./backups 目录保留）。"
  read -r -p "确认继续？输入 yes：" ans
  [ "$ans" = "yes" ] || { echo "已取消"; exit 1; }
fi

docker compose down -v
docker compose up -d
echo "已重置。请用 .env 中的 ADMIN_PASSWORD 登录、修改密码，然后在「管理后台 → 导入导出」导入真实 JSON。"
