/**
 * 排班表公共配置与工具
 * - 科室与各科室的医生名单写死在这里，改名单改 DEPARTMENTS 后重新编译即可
 * - 单元格存储格式：上午/下午 两段，用 "/" 分隔，例如 "门/休"、"门/门"、"补休/补休"
 */

// 科室列表：doctors 为空表示该科室还没配置医生，表格只有日期没有医生行
const DEPARTMENTS = [
  { id: "digest", name: "消化内科", doctors: ["杨铭", "王一博", "许鑫", "王琼琼", "金钦毅", "郑普宇", "袁菁"] },
  { id: "cardio", name: "心血管内科", doctors: [] },
  { id: "resp", name: "呼吸内科", doctors: [] },
  { id: "neuro", name: "神经内科", doctors: [] },
  { id: "surgery", name: "普通外科", doctors: [] },
  { id: "ortho", name: "骨科", doctors: [] },
  { id: "pediatrics", name: "儿科", doctors: [] },
];

// 默认科室（老数据都挂在默认科室下）
const DEFAULT_DEPT = DEPARTMENTS[0].id;

// 默认科室的医生名单，顺序即表格行顺序
const DOCTORS = DEPARTMENTS[0].doctors;

// 符号字典：code 为存储值，display 为展示值，label 为释义
const SYMBOLS = [
  { code: "门", display: "门", label: "门诊", cls: "c-out" },
  { code: "值", display: "值", label: "24 小时值班", cls: "c-duty" },
  { code: "日", display: "日", label: "住院部日班", cls: "c-inp" },
  { code: "胃", display: "胃", label: "胃镜", cls: "c-gast" },
  { code: "老年", display: "老年", label: "老年大学义诊", cls: "c-eld" },
  { code: "进修", display: "进修", label: "外出进修（不在本院）", cls: "c-study" },
  { code: "休", display: "休", label: "休息", cls: "c-rest" },
  { code: "补休", display: "/", label: "值班后补休", cls: "c-comp" },
];

const WEEKDAY = ["日", "一", "二", "三", "四", "五", "六"];
const SEPARATOR = "/";

// 长符号优先匹配，保证 "老年休" 先拆成 老年 + 休
const CODES = SYMBOLS.map((s) => s.code).sort((a, b) => b.length - a.length);

const SYMBOL_MAP = {};
SYMBOLS.forEach((s) => {
  SYMBOL_MAP[s.code] = s;
});

function pad2(n) {
  return n < 10 ? `0${n}` : `${n}`;
}

function toDateKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function toMonthKey(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}`;
}

function todayKey() {
  return toDateKey(new Date());
}

function currentMonthKey() {
  return toMonthKey(new Date());
}

function parseMonthKey(monthKey) {
  const parts = monthKey.split("-");
  return { year: Number(parts[0]), month: Number(parts[1]) };
}

function monthTitle(monthKey) {
  const { year, month } = parseMonthKey(monthKey);
  return `${year} 年 ${month} 月`;
}

function shiftMonth(monthKey, delta) {
  const { year, month } = parseMonthKey(monthKey);
  return toMonthKey(new Date(year, month - 1 + delta, 1));
}

/**
 * 把一个月按自然周（周一~周日）切分，首尾会包含相邻月份的日期
 * @returns [{ idx, no, title, weekdayRange, crossMonth, crossTip, days: [{ date, md, weekday, weekend, inMonth, today }] }]
 */
function buildWeeks(monthKey, today) {
  const { year, month } = parseMonthKey(monthKey);
  const today_ = today || todayKey();
  const first = new Date(year, month - 1, 1);
  const last = new Date(year, month, 0);
  // getDay(): 0=周日，转成以周一为一周起点
  const offset = (first.getDay() + 6) % 7;
  const cursor = new Date(year, month - 1, 1 - offset);

  const weeks = [];

  for (let idx = 0; cursor <= last; idx++) {
    const days = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(cursor.getFullYear(), cursor.getMonth(), cursor.getDate() + i);
      const key = toDateKey(d);
      const mk = toMonthKey(d);
      days.push({
        date: key,
        month: mk,
        md: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
        weekday: WEEKDAY[d.getDay()],
        weekend: d.getDay() === 0 || d.getDay() === 6,
        inMonth: mk === monthKey,
        today: key === today_,
      });
    }
    weeks.push({
      idx,
      no: idx + 1,
      title: `${days[0].md} ~ ${days[6].md}`,
      weekdayRange: `周${days[0].weekday}~周${days[6].weekday}`,
      crossMonth: days[0].month !== days[6].month,
      crossTip: crossTipOf(days),
      days,
    });
    cursor.setDate(cursor.getDate() + 7);
  }

  return weeks;
}

/** 本周包含的相邻月份提示，例如 "含 11 月日期" */
function crossTipOf(days) {
  const months = [];
  days.forEach((day) => {
    if (day.inMonth) return;
    const month = Number(day.date.slice(5, 7));
    if (months.indexOf(month) < 0) months.push(month);
  });
  return months.length ? `含 ${months.join("、")} 月日期` : "";
}

/** 展示用符号（补休存 "补休"，单独出现展示 "/"，与其他符号组合时展示 "补"） */
function displayOf(code, compact) {
  if (compact && code === "补休") return "补";
  const item = SYMBOL_MAP[code];
  return item ? item.display : code;
}

function clsOf(segments) {
  const target = (segments && segments[0]) || "";
  const item = SYMBOL_MAP[target];
  return item ? item.cls : "";
}

/**
 * 把存储值转成展示内容
 * @returns { text, cls, size }  size: lg 单字 / md 两字 / sm 三字以上
 */
function formatCell(value) {
  if (!value) {
    return { text: "", cls: "", size: "lg" };
  }
  const segments = value.split(SEPARATOR).filter((s) => s);
  let text;
  if (segments.length === 2 && segments[0] !== segments[1]) {
    text = `${displayOf(segments[0], true)}/${displayOf(segments[1], true)}`;
  } else {
    text = displayOf(segments[0] || "");
  }
  let size = "lg";
  if (text.length === 2) size = "md";
  else if (text.length === 3) size = "md3";
  else if (text.length > 3) size = "sm";
  return { text, cls: clsOf(segments), size };
}

/** 释义文本：上午 门诊 / 下午 休息 */
function describeValue(value) {
  if (!value) return "未排班";
  const segments = value.split(SEPARATOR).filter((s) => s);
  if (segments.length === 2 && segments[0] !== segments[1]) {
    return `上午 ${labelOf(segments[0])} / 下午 ${labelOf(segments[1])}`;
  }
  return `全天 ${labelOf(segments[0])}`;
}

function labelOf(code) {
  const item = SYMBOL_MAP[code];
  return item ? item.label : code;
}

/** 尝试把连写文本拆成两个合法符号，例如 "老年休" → ["老年","休"] */
function splitTwo(text) {
  for (let i = 0; i < CODES.length; i++) {
    const head = CODES[i];
    if (text.indexOf(head) !== 0) continue;
    const rest = text.slice(head.length);
    if (CODES.indexOf(rest) >= 0) return [head, rest];
  }
  return null;
}

/**
 * 解析用户输入，规范成存储值
 * 支持：门、门/休、门值、/、进修/休、老年休、休/休
 * @returns { ok, value, segments, error }
 */
function parseCell(raw) {
  const text = String(raw || "")
    .replace(/\s+/g, "")
    .replace(/／/g, SEPARATOR)
    .replace(/、/g, SEPARATOR);

  if (!text) return { ok: true, value: "", segments: [] };

  let segments;
  if (text === SEPARATOR) {
    segments = ["补休"];
  } else if (text.indexOf(SEPARATOR) >= 0) {
    segments = text.split(SEPARATOR).filter((s) => s);
  } else {
    segments = [text];
  }

  if (segments.length === 1 && CODES.indexOf(segments[0]) < 0) {
    const pair = splitTwo(segments[0]);
    if (pair) segments = pair;
  }
  if (segments.length > 2) segments = [segments[0], segments[1]];

  for (let i = 0; i < segments.length; i++) {
    if (CODES.indexOf(segments[i]) < 0) {
      return { ok: false, value: "", segments: [], error: `认不出「${segments[i]}」，可用：${SYMBOLS.map((s) => s.code).join("、")}` };
    }
  }

  return { ok: true, value: segments.join(SEPARATOR), segments };
}

/**
 * 把 weeks 与数据库数据合并成可直接渲染的结构
 * @param weeks buildWeeks 的结果
 * @param dataByMonth { "2026-12": { days: { "2026-12-21": { 杨铭: "门/休" } } } }
 */
function buildRows(weeks, dataByMonth, doctors) {
  const names = doctors || DOCTORS;
  const map = dataByMonth || {};
  return weeks.map((week) => ({
    idx: week.idx,
    no: week.no,
    title: week.title,
    weekdayRange: week.weekdayRange,
    crossMonth: week.crossMonth,
    crossTip: week.crossTip,
    days: week.days,
    rows: names.map((name, rowIdx) => ({
      idx: rowIdx,
      name,
      cells: week.days.map((day, colIdx) => {
        const monthDoc = map[day.month];
        const dayData = monthDoc && monthDoc.days ? monthDoc.days[day.date] : null;
        const value = (dayData && dayData[name]) || "";
        const formatted = formatCell(value);
        return {
          date: day.date,
          month: day.month,
          value,
          text: formatted.text,
          cls: formatted.cls,
          size: formatted.size,
          weekend: day.weekend,
          inMonth: day.inMonth,
          today: day.today,
          rowIdx,
          colIdx,
        };
      }),
    })),
  }));
}

/**
 * 月度统计：只统计当月日期，单个符号算 1 天，上午/下午各算 0.5 天
 * @returns [{ name, items: [{ code, display, label, days }], totalText }]
 */
function computeStats(monthKey, dataByMonth, doctors) {
  const names = doctors || DOCTORS;
  const monthDoc = (dataByMonth || {})[monthKey];
  const days = (monthDoc && monthDoc.days) || {};

  return names.map((name) => {
    const counter = {};
    Object.keys(days).forEach((date) => {
      if (date.slice(0, 7) !== monthKey) return;
      const value = (days[date] || {})[name];
      if (!value) return;
      const segments = value.split(SEPARATOR).filter((s) => s);
      if (segments.length === 2) {
        segments.forEach((seg) => {
          counter[seg] = (counter[seg] || 0) + 0.5;
        });
      } else if (segments.length === 1) {
        counter[segments[0]] = (counter[segments[0]] || 0) + 1;
      }
    });

    let total = 0;
    const items = [];
    SYMBOLS.forEach((symbol) => {
      const value = counter[symbol.code];
      if (!value) return;
      total += value;
      items.push({
        code: symbol.code,
        display: symbol.display,
        label: symbol.label,
        cls: symbol.cls,
        days: value % 1 === 0 ? `${value}` : value.toFixed(1),
      });
    });

    return { name, items, totalText: total % 1 === 0 ? `${total}` : total.toFixed(1) };
  });
}

module.exports = {
  DEPARTMENTS,
  DEFAULT_DEPT,
  DOCTORS,
  SYMBOLS,
  WEEKDAY,
  toDateKey,
  toMonthKey,
  todayKey,
  currentMonthKey,
  monthTitle,
  shiftMonth,
  buildWeeks,
  formatCell,
  describeValue,
  labelOf,
  displayOf,
  parseCell,
  buildRows,
  computeStats,
};
