/** 展示格式化：农历、生卒、世代、头像。与 Web 端 src/lunar.ts、src/avatars.ts 保持一致。 */
const { mediaUrl } = require("./api");

const STEMS = "甲乙丙丁戊己庚辛壬癸";
const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"];
const LUNAR_MONTHS = ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"];
const TENS = ["初", "十", "廿", "三"];
const DIGITS = "一二三四五六七八九十";

const GENDER_LABEL = { male: "男", female: "女", unknown: "未知" };

const DEFAULT_AVATAR = {
  male: "/images/avatar-male.png",
  female: "/images/avatar-female.png",
  unknown: "/images/avatar-unknown.png",
};
const DECEASED_AVATAR = {
  male: "/images/avatar-male-deceased.png",
  female: "/images/avatar-female-deceased.png",
  unknown: "/images/avatar-unknown-deceased.png",
};

function ganzhiYear(year) {
  return STEMS[(((year - 4) % 10) + 10) % 10] + BRANCHES[(((year - 4) % 12) + 12) % 12];
}

function lunarDayName(day) {
  if (day === 10) return "初十";
  if (day === 20) return "二十";
  if (day === 30) return "三十";
  return TENS[Math.floor(day / 10)] + DIGITS[(day % 10) - 1];
}

/** "2025-02-02" + 寅 → "乙巳年二月初二寅时（2025）"；支持只有年 / 年月 */
function formatLunar(date, leap, hour) {
  if (!date) return null;
  const parts = String(date).split("-").map(Number);
  const y = parts[0];
  const m = parts[1];
  const d = parts[2];
  if (!y || isNaN(y)) return date;
  let text = ganzhiYear(y) + "年";
  if (m) text += (leap ? "闰" : "") + (LUNAR_MONTHS[m - 1] || m + "月");
  if (m && d) {
    text += lunarDayName(d);
    if (hour) text += hour + "时";
  }
  return text + "（" + y + "）";
}

/** 日期显示：农历 → "农历戊午年二月初二寅时（1798）"；公历原样 */
function dateText(date, opts) {
  opts = opts || {};
  if (!date) return null;
  const hour = String(date).length === 10 ? opts.hour : null;
  if (opts.lunar) return "农历" + formatLunar(date, opts.leap, hour);
  return hour ? date + " " + hour + "时" : date;
}

function birthText(p) {
  return dateText(p.birth_date || p.birth_year, {
    lunar: p.birth_lunar,
    leap: p.birth_lunar_leap,
    hour: p.birth_date ? p.birth_hour : null,
  });
}

function deathText(p) {
  return dateText(p.death_date, { lunar: p.death_lunar, leap: p.death_lunar_leap, hour: p.death_hour });
}

function years(p) {
  const b = (p.birth_date && String(p.birth_date).slice(0, 4)) || p.birth_year || "";
  const d = p.death_date ? String(p.death_date).slice(0, 4) : "";
  if (!b && !d) return p.is_living === false ? "已故" : "";
  if (p.is_living !== false && !d) return b ? b + "—" : "";
  return (b || "?") + "—" + (d || (p.is_living === false ? "?" : ""));
}

/** 生卒一行：在世显示出生，已故显示生卒 */
function lifeText(p) {
  const b = birthText(p);
  const d = deathText(p);
  if (!b && !d) return p.is_living ? "生卒不详" : "已故";
  if (p.is_living && !d) return b;
  return (b || "?") + " – " + (d || "?");
}

function generationText(p) {
  if (p.generation === null || p.generation === undefined) return null;
  return "第 " + (p.generation + 1) + " 世" + (p.generation_name ? "（" + p.generation_name + "字辈）" : "");
}

function isDeceased(p) {
  return p && p.is_living === false;
}

function ageText(p) {
  return (p && p.age_text) || "";
}

function avatarOf(p) {
  if (!p) return DEFAULT_AVATAR.unknown;
  if (p.avatar) return mediaUrl(p.avatar);
  const key = p.gender === "male" || p.gender === "female" ? p.gender : "unknown";
  return isDeceased(p) ? DECEASED_AVATAR[key] : DEFAULT_AVATAR[key];
}

function avatarLargeOf(p) {
  if (p && p.avatar_large) return mediaUrl(p.avatar_large);
  return avatarOf(p);
}

function genderClass(p) {
  if (!p) return "unknown";
  return p.gender === "male" || p.gender === "female" ? p.gender : "unknown";
}

function genderLabel(p) {
  return GENDER_LABEL[genderClass(p)];
}

/** "2026-11-18T09:30:00" → "2026-11-18" */
function shortDate(iso) {
  if (!iso) return "";
  return String(iso).slice(0, 10);
}

module.exports = {
  GENDER_LABEL,
  BRANCHES,
  LUNAR_MONTHS,
  ganzhiYear,
  lunarDayName,
  formatLunar,
  dateText,
  birthText,
  deathText,
  years,
  lifeText,
  generationText,
  isDeceased,
  ageText,
  avatarOf,
  avatarLargeOf,
  genderClass,
  genderLabel,
  shortDate,
};
