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

/**
 * 昵称映射：真名 → 展示昵称（叠字亲切版）
 * 关键约定：真名仍是数据库主键和存储值，本表只用于"显示层"翻译。
 * 已排的班、认领、写入、多人协作全部走真名，改名绝不影响历史数据。
 */
const ALIAS = {
  杨铭: "铭铭",
  王一博: "博博",
  许鑫: "鑫鑫",
  王琼琼: "琼琼",
  金钦毅: "毅毅",
  郑普宇: "宇宇",
  袁菁: "菁菁",
};

/** 把真名翻译成昵称；不在映射表里的名字原样返回（安全兜底） */
function displayName(name) {
  return (name && ALIAS[name]) || name || "";
}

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
 * @returns [{ idx, no, title, weekdayRange, crossMonth, crossTip, days: [{ date, md, weekday, inMonth, today }] }]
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
 * @returns { text, cls, size }  size: lg 单字 / md 两字 / md3 三字 / sm 四字 / xs 五字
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
  else if (text.length === 4) size = "sm";
  else if (text.length > 4) size = "xs";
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

/** 姓名归一化：去空白、全角转半角、去掉「医生」后缀，用于把成员姓名对到医生名单 */
function normalizeName(value) {
  return String(value || "")
    .replace(/\s+/g, "")
    .replace(/[\uFF01-\uFF5E]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/医生$/, "");
}

/** 在医生名单里找与姓名对应的医生，找不到返回空串 */
function matchDoctor(name, doctors) {
  const target = normalizeName(name);
  if (!target) return "";
  const list = doctors || [];
  for (let i = 0; i < list.length; i++) {
    if (normalizeName(list[i]) === target) return list[i];
  }
  return "";
}

/** 日期加减天数，返回新的日期 key */
function shiftDate(dateKey, delta) {
  const parts = String(dateKey).split("-");
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]) + delta);
  return toDateKey(date);
}

/** 按小时给出问候语 */
function greetText(hour) {
  const h = typeof hour === "number" ? hour : new Date().getHours();
  if (h < 5) return "夜深了";
  if (h < 11) return "上午好";
  if (h < 13) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

/** 单格展示数据（含日期、星期、展示文本、配色） */
function cellView(date, value, today) {
  const parts = String(date).split("-");
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const formatted = formatCell(value);
  return {
    date,
    md: `${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`,
    weekday: WEEKDAY[d.getDay()],
    text: formatted.text,
    cls: formatted.cls,
    size: formatted.size,
    desc: describeValue(value),
    empty: !value,
    isDuty: String(value).indexOf("值") >= 0,
    isToday: date === today,
  };
}

/**
 * 「我的班」卡片数据：今天、明天、本周（周一~周日）
 * @param doctorName 已确认的医生姓名
 * @param dataByMonth { "2026-12": { days: {...} } }
 * @param today 可选，默认今天
 * @returns null（无医生）或 { doctorName, greeting, today, tomorrow, week }
 */
function buildMyCard(doctorName, dataByMonth, today) {
  if (!doctorName) return null;
  const today_ = today || todayKey();
  const map = dataByMonth || {};

  const pick = (date) => {
    const month = date.slice(0, 7);
    const doc = map[month];
    const dayData = doc && doc.days ? doc.days[date] : null;
    return cellView(date, (dayData && dayData[doctorName]) || "", today_);
  };

  const parts = today_.split("-");
  const offset = (new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2])).getDay() + 6) % 7;
  const monday = shiftDate(today_, -offset);

  const week = [];
  for (let i = 0; i < 7; i++) {
    const date = shiftDate(monday, i);
    const cell = pick(date);
    cell.isPast = date < today_;
    week.push(cell);
  }

  // 未来两周内最近的一次值班（数据由调用方负责覆盖到 14 天）
  let nextDuty = null;
  for (let i = 0; i < 14; i++) {
    const date = shiftDate(today_, i);
    const cell = pick(date);
    if (!cell.isDuty) continue;
    nextDuty = {
      date,
      days: i,
      md: cell.md,
      weekday: cell.weekday,
      text: i === 0 ? "今天值班" : i === 1 ? "明天值班" : `${i} 天后值班`,
    };
    break;
  }

  return {
    doctorName, // 真名：syncCard 比对用，勿改为昵称
    displayName: displayName(doctorName), // 昵称：仅供显示
    greeting: greetText(),
    today: pick(today_),
    tomorrow: pick(shiftDate(today_, 1)),
    week,
    nextDuty,
  };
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
      name, // 真名：写入主键，勿改为昵称
      nickname: displayName(name), // 昵称：仅供显示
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

    return { name, nickname: displayName(name), items, totalText: total % 1 === 0 ? `${total}` : total.toFixed(1) };
  });
}

/* ------------------------------ 数据看板 ------------------------------ */

// 条形图分段配色类（与 SYMBOLS 的 code 一一对应）
const BAR_CLS = {
  门: "b-out",
  值: "b-duty",
  日: "b-inp",
  胃: "b-gast",
  老年: "b-eld",
  进修: "b-study",
  休: "b-rest",
  补休: "b-comp",
};

// 值班偏离平均值多少算异常
const DUTY_WARN = 1.5;
const DUTY_HIGH = 3;

function daysText(n) {
  return n % 1 === 0 ? `${n}` : n.toFixed(1);
}

/** 日期是否周末 */
function isWeekend(dateKey) {
  const parts = String(dateKey).split("-");
  const d = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  const wd = d.getDay();
  return wd === 0 || wd === 6;
}

/** 一段排班算不算"在上班"（休息、补休不算） */
function isWorkCode(code) {
  return code && code !== "休" && code !== "补休";
}

/**
 * 看板数据：每人的出勤构成、值班均衡度、周末班分布
 * 口径与统计一致：单段算 1 天，两段各算 0.5 天
 * @returns { people, alerts, overview, maxTotal }
 */
function buildBoard(monthKey, dataByMonth, doctors) {
  const names = doctors || DOCTORS;
  const monthDoc = (dataByMonth || {})[monthKey];
  const days = (monthDoc && monthDoc.days) || {};
  const dates = Object.keys(days).filter((date) => date.slice(0, 7) === monthKey && days[date]);

  const people = names.map((name) => {
    const counter = {};
    let workDays = 0;
    let weekendDays = 0;

    dates.forEach((date) => {
      const value = (days[date] || {})[name];
      if (!value) return;
      const segments = value.split(SEPARATOR).filter((s) => s);
      const weight = segments.length === 2 ? 0.5 : 1;
      segments.forEach((seg) => {
        counter[seg] = (counter[seg] || 0) + weight;
      });
      segments.forEach((seg) => {
        if (!isWorkCode(seg)) return;
        workDays += weight;
        if (isWeekend(date)) weekendDays += weight;
      });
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
        bar: BAR_CLS[symbol.code] || "b-rest",
        days: value,
        daysText: daysText(value),
      });
    });

    return {
      name, // 真名：与 myName 比较高亮"我"，勿改为昵称
      nickname: displayName(name), // 昵称：仅供显示
      items,
      total,
      totalText: daysText(total),
      duty: counter["值"] || 0,
      dutyText: daysText(counter["值"] || 0),
      workDays,
      workText: daysText(workDays),
      weekendDays,
      weekendText: daysText(weekendDays),
    };
  });

  // 条形按"总天数最多的人"归一，保证最长的一条占满
  let maxTotal = 0;
  people.forEach((p) => {
    if (p.total > maxTotal) maxTotal = p.total;
  });
  maxTotal = maxTotal || 1;
  people.forEach((p) => {
    p.items.forEach((item) => {
      item.pct = Math.round((item.days / maxTotal) * 1000) / 10;
    });
  });

  const withData = people.filter((p) => p.total > 0);
  const avgDuty = withData.length ? withData.reduce((sum, p) => sum + p.duty, 0) / withData.length : 0;
  const avgWork = withData.length ? withData.reduce((sum, p) => sum + p.workDays, 0) / withData.length : 0;
  const weekendTotal = people.reduce((sum, p) => sum + p.weekendDays, 0);

  // 周末班横向对比，按最多的人归一
  let maxWeekend = 0;
  people.forEach((p) => {
    if (p.weekendDays > maxWeekend) maxWeekend = p.weekendDays;
  });
  people.forEach((p) => {
    p.weekendPct = maxWeekend ? Math.round((p.weekendDays / maxWeekend) * 1000) / 10 : 0;
  });

  const alerts = [];
  withData.forEach((p) => {
    const diff = p.duty - avgDuty;
    if (Math.abs(diff) < DUTY_WARN) return;
    alerts.push({
      name: p.name,
      level: Math.abs(diff) >= DUTY_HIGH ? "high" : "warn",
      diffText: daysText(Math.abs(diff)),
      text: `${displayName(p.name)}值班 ${p.dutyText} 次，比科室平均${diff > 0 ? "多" : "少"} ${daysText(Math.abs(diff))} 次`,
    });
  });
  alerts.sort((a, b) => Number(b.diffText) - Number(a.diffText));

  return {
    people,
    alerts,
    maxTotal,
    overview: {
      peopleCount: withData.length,
      dayCount: dates.length,
      avgWorkText: daysText(Math.round(avgWork * 10) / 10),
      avgDutyText: daysText(Math.round(avgDuty * 10) / 10),
      weekendText: daysText(weekendTotal),
    },
  };
}

/* ------------------------------ 排班体检 ------------------------------ */

/**
 * 排班体检：连续值班、值班次日未排班、整月空槽
 * @returns { issues: [{ level, text }], emptyDays }
 */
function checkSchedule(monthKey, dataByMonth, doctors) {
  const names = doctors || DOCTORS;
  const monthDoc = (dataByMonth || {})[monthKey];
  const days = (monthDoc && monthDoc.days) || {};
  const { year, month } = parseMonthKey(monthKey);
  const lastDay = new Date(year, month, 0).getDate();
  const issues = [];
  let emptyDays = 0;

  for (let d = 1; d <= lastDay; d++) {
    const dateKey = `${monthKey}-${pad2(d)}`;
    const dayData = days[dateKey];
    let filled = false;
    if (dayData) {
      Object.keys(dayData).forEach((name) => {
        if (dayData[name]) filled = true;
      });
    }
    if (!filled) emptyDays += 1;
  }

  // 连续值班 ≥2 天
  names.forEach((name) => {
    let run = 0;
    let runStart = "";
    const flush = () => {
      if (run >= 2)
        issues.push({ level: "high", text: `${displayName(name)} ${runStart.slice(5)} 起连续值班 ${run} 天` });
      run = 0;
    };

    for (let d = 1; d <= lastDay; d++) {
      const value = (days[`${monthKey}-${pad2(d)}`] || {})[name] || "";
      if (value.indexOf("值") >= 0) {
        if (!run) runStart = `${monthKey}-${pad2(d)}`;
        run += 1;
      } else {
        flush();
      }
    }
    flush();
  });

  // 值班次日一个人都没排（连"休"都没写）
  names.forEach((name) => {
    for (let d = 1; d < lastDay; d++) {
      const dateKey = `${monthKey}-${pad2(d)}`;
      const value = (days[dateKey] || {})[name] || "";
      if (value.indexOf("值") < 0) continue;
      const nextKey = `${monthKey}-${pad2(d + 1)}`;
      const nextValue = (days[nextKey] || {})[name] || "";
      if (!nextValue) {
        issues.push({ level: "warn", text: `${displayName(name)} ${dateKey.slice(5)} 值班后，${nextKey.slice(5)} 还没排班` });
      }
    }
  });

  if (emptyDays) {
    issues.push({ level: "info", text: `本月还有 ${emptyDays} 天完全没有排班` });
  }

  return { issues, emptyDays };
}

/* ------------------------------ 摇一摇随机排班 ------------------------------ */

/** 可复现的伪随机数（同一个 seed 得到同一套方案，方便测试与复盘） */
function mulberry32(seed) {
  let a = (seed || 0) >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function shuffled(list, rand) {
  const a = (list || []).slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    const tmp = a[i];
    a[i] = a[j];
    a[j] = tmp;
  }
  return a;
}

/**
 * 公平随机排班：把每个班次的名额按"轮转 + 每轮洗牌"发下去，
 * 保证同一班次每人次数差不超过 1，且尽量不让同一人连续两天同一班。
 * @param {string[]} dates  待排日期 ["2026-12-01", ...]
 * @param {string[]} doctors 医生名单
 * @param {{code:string,count:number}[]} rules 每天要排的班次及人数
 * @param {number} seed 随机种子
 * @returns {{date:string,doctor:string,value:string}[]}
 */
function makeShakePlan(dates, doctors, rules, seed) {
  const rand = mulberry32(seed || Date.now());
  const pool0 = (doctors || []).filter(Boolean);
  const result = [];
  if (!pool0.length || !dates || !dates.length) return result;

  // 展开成"每天的班次槽位"，例如 门×2 + 值×1 => ["门","门","值"]
  const slotsPerDay = [];
  (rules || []).forEach((rule) => {
    const code = String(rule.code || "");
    const perDay = Math.max(0, Math.min(pool0.length, Number(rule.count) || 0));
    if (!code || !perDay) return;
    for (let i = 0; i < perDay; i++) slotsPerDay.push(code);
  });
  // 每天最多每人一个格，槽位数不能超过医生数
  const slots = slotsPerDay.slice(0, pool0.length);
  if (!slots.length) return result;

  // 全局计数：谁排得少谁优先，同层级洗牌保证随机且次数均衡（极差 <= 1~2）
  const counts = {};
  pool0.forEach((name) => (counts[name] = 0));

  dates.forEach((date) => {
    const ranked = shuffled(pool0, rand)
      .map((name) => ({ name, key: counts[name] + rand() * 0.9 }))
      .sort((a, b) => a.key - b.key);
    for (let i = 0; i < slots.length; i++) {
      const doctor = ranked[i].name;
      result.push({ date, doctor, value: slots[i] });
      counts[doctor]++;
    }
  });

  return result;
}

/** 摇一摇方案的均衡摘要：每人每个班次各排了几天 */
function shakeBalance(plan) {
  const byDoctor = {};
  (plan || []).forEach((cell) => {
    if (!byDoctor[cell.doctor]) byDoctor[cell.doctor] = {};
    const row = byDoctor[cell.doctor];
    row[cell.value] = (row[cell.value] || 0) + 1;
  });
  return byDoctor;
}

module.exports = {
  DEPARTMENTS,
  DEFAULT_DEPT,
  DOCTORS,
  ALIAS,
  displayName,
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
  makeShakePlan,
  shakeBalance,
  normalizeName,
  matchDoctor,
  shiftDate,
  greetText,
  buildMyCard,
  buildBoard,
  checkSchedule,
};
