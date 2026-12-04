/**
 * 后端地址（三种模式，只改 USE_PROD / DEV_MODE）。
 *
 * local  ：本机跑后端（微信开发者工具 → 详情 → 本地设置 → 勾选「不校验合法域名…」）
 * remote ：连远程测试服务器（HTTP + IP，同样需要勾选「不校验合法域名…」，仅用于开发调试）
 * prod   ：正式环境，必须是已备案 + HTTPS 域名，并在小程序后台配置服务器域名白名单
 */
const USE_PROD = true;
const DEV_MODE = "remote"; // local | remote

const PROD_BASE_URL = "https://api.kongtongshu.com";
const REMOTE_BASE_URL = "http://your-dev-server:8080";
const LOCAL_BASE_URL = "http://127.0.0.1:8000";

const DEV_BASE_URL = DEV_MODE === "remote" ? REMOTE_BASE_URL : LOCAL_BASE_URL;
const BASE_URL = USE_PROD ? PROD_BASE_URL : DEV_BASE_URL;

module.exports = { BASE_URL };
