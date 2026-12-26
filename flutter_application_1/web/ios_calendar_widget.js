// 우리 가족 플래너 iOS 월달력 전용 위젯 (Scriptable 전용 - Small / Medium / Large 자동 대응)
// 호스팅 주소: https://familyplanners-a98b5.web.app/ios_calendar_widget.js

const DB_URL = "https://familyplanners-a98b5-default-rtdb.firebaseio.com";
const APP_URL = "https://familyplanners-a98b5.web.app";

const C_BG_TOP = new Color("#FFF9F2");
const C_BG_BOTTOM = new Color("#FFF3E0");
const C_CARD = new Color("#FFFFFF", 0.94);
const C_BROWN = new Color("#5D4037");
const C_ORANGE = new Color("#FF9800");
const C_DEEP_ORANGE = new Color("#FF5722");
const C_PINK = new Color("#E91E63");
const C_RED = new Color("#E53935");
const C_BLUE = new Color("#1E88E5");
const C_TEXT = new Color("#2D2420");
const C_MUTED = new Color("#8D7B74");
const C_WHITE = new Color("#FFFFFF");

function pad2(n) {
  return String(n).padStart(2, "0");
}

function getKstDate(offsetDays) {
  const now = new Date();
  const kstMs = now.getTime() + (now.getTimezoneOffset() + 540) * 60000 + (offsetDays || 0) * 86400000;
  return new Date(kstMs);
}

function formatYmd(dt) {
  return `${dt.getFullYear()}-${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
}

function getKoreanWeekday(dt) {
  return ["일", "월", "화", "수", "목", "금", "토"][dt.getDay()];
}

function getDartWeekday(dt) {
  const d = dt.getDay();
  return d === 0 ? 7 : d;
}

function getLunarMd(dt) {
  try {
    const parts = new Intl.DateTimeFormat("en-u-ca-chinese", {
      month: "numeric",
      day: "numeric",
    }).formatToParts(dt);
    let m = "";
    let d = "";
    for (const p of parts) {
      if (p.type === "month") m = p.value.replace(/\D/g, "");
      if (p.type === "day") d = p.value.replace(/\D/g, "");
    }
    if (m && d) return `${pad2(Number(m))}-${pad2(Number(d))}`;
  } catch (_) {}
  return "";
}

async function fetchJson(path) {
  try {
    const req = new Request(`${DB_URL}/${path}.json`);
    req.timeoutInterval = 10;
    return await req.loadJSON();
  } catch (_) {
    return null;
  }
}

function matchRecurringForDate(dt, recurringTasks, doneMap) {
  const dartWd = getDartWeekday(dt);
  const lastDay = new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate();
  const out = [];
  for (const rec of recurringTasks || []) {
    if (!rec || typeof rec !== "object") continue;
    const id = String(rec.id || "");
    const done = Boolean(doneMap && doneMap[id] === true);
    const type = rec.type || "weekly";
    let matched = false;
    if (type === "daily") matched = true;
    else if (type === "weekly") matched = Array.isArray(rec.weekdays) && rec.weekdays.includes(dartWd);
    else if (type === "monthly") {
      const target = Number(rec.dayOfMonth || 1);
      matched = dt.getDate() === Math.min(target, lastDay);
    }
    if (matched && rec.text) {
      out.push({ text: String(rec.text).trim(), done, isRecurring: true });
    }
  }
  return out;
}

function parseDayTodos(rawTasks, dt, recurringTasks, recDoneMap) {
  const list = [];
  for (const r of matchRecurringForDate(dt, recurringTasks, recDoneMap)) {
    list.push(r);
  }
  if (Array.isArray(rawTasks)) {
    for (const t of rawTasks) {
      if (!t) continue;
      if (typeof t === "string") list.push({ text: t, done: false, isRecurring: false });
      else if (typeof t === "object" && t.text) {
        list.push({ text: String(t.text).trim(), done: t.done === true, isRecurring: false });
      }
    }
  }
  return list;
}

function hasPendingSupplies(rawSupplies) {
  if (!rawSupplies || typeof rawSupplies !== "object") return false;
  for (const arr of Object.values(rawSupplies)) {
    if (!Array.isArray(arr)) continue;
    for (const it of arr) {
      if (!it) continue;
      if (typeof it === "string" || it.done !== true) return true;
    }
  }
  return false;
}

function getAnniversariesForDate(dt, anniversaries) {
  const solarMd = `${pad2(dt.getMonth() + 1)}-${pad2(dt.getDate())}`;
  const lunarMd = getLunarMd(dt);
  const res = [];
  for (const a of anniversaries || []) {
    if (!a || !a.name || !a.date) continue;
    if (!a.isLunar && a.date === solarMd) res.push(a.name);
    else if (a.isLunar && lunarMd && a.date === lunarMd) res.push(`${a.name}(음력)`);
  }
  return res;
}

async function loadCalendarSnapshot() {
  const today = getKstDate(0);
  const year = today.getFullYear();
  const month = today.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const [allTasks, allSupplies, recurringTasks, allRecDone, anniversaries] = await Promise.all([
    fetchJson("tasks"),
    fetchJson("supplies"),
    fetchJson("recurring_tasks"),
    fetchJson("recurring_done"),
    fetchJson("anniversaries"),
  ]);

  const tasksMap = allTasks && typeof allTasks === "object" ? allTasks : {};
  const suppliesMap = allSupplies && typeof allSupplies === "object" ? allSupplies : {};
  const recDoneMap = allRecDone && typeof allRecDone === "object" ? allRecDone : {};

  const dayMarkers = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d);
    const ymd = formatYmd(dt);
    const todos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    const hasPendingTodo = todos.some((t) => !t.done);
    const hasSup = hasPendingSupplies(suppliesMap[ymd]);
    const annivs = getAnniversariesForDate(dt, anniversaries);
    dayMarkers[d] = {
      hasTask: hasPendingTodo || hasSup,
      hasAnniv: annivs.length > 0,
    };
  }

  const upcoming = [];
  for (let offset = 0; offset <= 14; offset++) {
    const dt = getKstDate(offset);
    const ymd = formatYmd(dt);
    const md = offset === 0 ? "오늘" : `${dt.getMonth() + 1}/${dt.getDate()}`;

    for (const a of getAnniversariesForDate(dt, anniversaries)) {
      upcoming.push({ tag: md, text: `🎂 ${a}`, color: C_PINK });
    }
    const todos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    for (const t of todos) {
      if (!t.done) {
        upcoming.push({
          tag: md,
          text: t.isRecurring ? `🔁 ${t.text}` : t.text,
          color: offset === 0 ? C_DEEP_ORANGE : C_ORANGE,
        });
      }
    }
  }

  return { today, year, month, daysInMonth, dayMarkers, upcoming };
}

function addSectionHeader(container, title, badgeText) {
  const row = container.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const t = row.addText(title);
  t.font = Font.boldSystemFont(11.5);
  t.textColor = C_BROWN;
  if (badgeText) {
    row.addSpacer(4);
    const b = row.addText(badgeText);
    b.font = Font.boldSystemFont(10);
    b.textColor = C_MUTED;
  }
  row.addSpacer();
  container.addSpacer(4);
}

function addBulletLine(container, prefix, text, prefixColor, fontSize) {
  const row = container.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();
  const p = row.addText(prefix);
  p.font = Font.boldSystemFont(fontSize);
  p.textColor = prefixColor;
  row.addSpacer(4);
  const label = row.addText(text);
  label.font = Font.mediumSystemFont(fontSize);
  label.textColor = C_TEXT;
  label.lineLimit = 1;
  row.addSpacer();
}

function renderCalendarGrid(parent, calData, opts) {
  const { year, month, daysInMonth, dayMarkers, today } = calData;
  const firstDow = new Date(year, month, 1).getDay();
  const weeks = Math.ceil((firstDow + daysInMonth) / 7);

  const cellW = opts.cellW;
  const cellH = weeks === 6 ? opts.cellH6 : opts.cellH5;

  const dayNames = ["일", "월", "화", "수", "목", "금", "토"];
  const dowRow = parent.addStack();
  dowRow.layoutHorizontally();
  for (let c = 0; c < 7; c++) {
    const cell = dowRow.addStack();
    cell.size = new Size(cellW, opts.dowH);
    cell.centerAlignContent();
    const txt = cell.addText(dayNames[c]);
    txt.font = Font.boldSystemFont(opts.dowFontSize);
    txt.textColor = c === 0 ? C_RED : c === 6 ? C_BLUE : C_MUTED;
  }
  parent.addSpacer(2);

  for (let wIdx = 0; wIdx < weeks; wIdx++) {
    const row = parent.addStack();
    row.layoutHorizontally();
    for (let c = 0; c < 7; c++) {
      const dayNum = wIdx * 7 + c - firstDow + 1;
      const cell = row.addStack();
      cell.layoutVertically();
      cell.size = new Size(cellW, cellH);
      cell.centerAlignContent();

      if (dayNum < 1 || dayNum > daysInMonth) continue;

      const isToday = dayNum === today.getDate();
      const marker = dayMarkers[dayNum] || { hasTask: false, hasAnniv: false };

      const numRow = cell.addStack();
      numRow.layoutHorizontally();
      numRow.addSpacer();
      const badge = numRow.addStack();
      badge.centerAlignContent();
      badge.size = new Size(opts.badgeSize, opts.badgeSize);
      if (isToday) {
        badge.backgroundColor = C_ORANGE;
        badge.cornerRadius = opts.badgeSize / 2;
      }
      const nTxt = badge.addText(String(dayNum));
      nTxt.font = isToday ? Font.boldSystemFont(opts.fontSize) : Font.mediumSystemFont(opts.fontSize);
      if (isToday) nTxt.textColor = C_WHITE;
      else if (c === 0) nTxt.textColor = C_RED;
      else if (c === 6) nTxt.textColor = C_BLUE;
      else nTxt.textColor = C_TEXT;
      numRow.addSpacer();

      const dotRow = cell.addStack();
      dotRow.layoutHorizontally();
      dotRow.addSpacer();
      if (marker.hasAnniv || marker.hasTask) {
        const dot = dotRow.addText("•");
        dot.font = Font.boldSystemFont(opts.dotSize);
        dot.textColor = marker.hasAnniv ? C_PINK : C_DEEP_ORANGE;
      } else {
        const sp = dotRow.addText(" ");
        sp.font = Font.systemFont(opts.dotSize);
      }
      dotRow.addSpacer();
    }
  }
}

function buildCalendarWidget(calData, family) {
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const grad = new LinearGradient();
  grad.colors = [C_BG_TOP, C_BG_BOTTOM];
  grad.locations = [0.0, 1.0];
  w.backgroundGradient = grad;

  const isSmall = family === "small";
  const isLarge = family === "large";
  w.setPadding(isSmall ? 10 : 12, isSmall ? 10 : 13, isSmall ? 10 : 12, isSmall ? 10 : 13);
  const dt = calData.today;

  if (isSmall) {
    const header = w.addStack();
    header.layoutHorizontally();
    header.centerAlignContent();
    const title = header.addText(`📅 ${calData.year}.${pad2(calData.month + 1)}`);
    title.font = Font.boldSystemFont(11.5);
    title.textColor = C_BROWN;
    header.addSpacer();
    const todayChip = header.addText(`${dt.getDate()}(${getKoreanWeekday(dt)})`);
    todayChip.font = Font.boldSystemFont(10);
    todayChip.textColor = C_ORANGE;

    w.addSpacer(4);
    const gridWrap = w.addStack();
    gridWrap.layoutVertically();
    gridWrap.backgroundColor = C_CARD;
    gridWrap.cornerRadius = 10;
    gridWrap.setPadding(4, 3, 2, 3);

    renderCalendarGrid(gridWrap, calData, {
      cellW: 18,
      cellH5: 18,
      cellH6: 15,
      dowH: 11,
      dowFontSize: 8.5,
      fontSize: 9.5,
      badgeSize: 13,
      dotSize: 6,
    });
    return w;
  }

  if (!isLarge) {
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.topAlignContent();

    const left = cols.addStack();
    left.layoutVertically();
    left.backgroundColor = C_CARD;
    left.cornerRadius = 12;
    left.setPadding(6, 6, 4, 6);
    left.size = new Size(170, 0);

    const calHeader = left.addStack();
    calHeader.layoutHorizontally();
    calHeader.centerAlignContent();
    const mTxt = calHeader.addText(`📅 ${calData.year}년 ${calData.month + 1}월`);
    mTxt.font = Font.boldSystemFont(11.5);
    mTxt.textColor = C_BROWN;
    calHeader.addSpacer();
    left.addSpacer(3);

    renderCalendarGrid(left, calData, {
      cellW: 22,
      cellH5: 20,
      cellH6: 17,
      dowH: 12,
      dowFontSize: 9,
      fontSize: 10,
      badgeSize: 14,
      dotSize: 6.5,
    });
    left.addSpacer();

    cols.addSpacer(8);

    const right = cols.addStack();
    right.layoutVertically();
    right.backgroundColor = C_CARD;
    right.cornerRadius = 12;
    right.setPadding(8, 9, 8, 9);
    right.size = new Size(124, 0);

    addSectionHeader(right, "✨ 다가오는 일정", "");
    if (calData.upcoming.length === 0) {
      const empty = right.addText("예정된 일정 없음 ✨");
      empty.font = Font.systemFont(10.5);
      empty.textColor = C_MUTED;
    } else {
      for (const item of calData.upcoming.slice(0, 5)) {
        addBulletLine(right, item.tag, item.text, item.color, 10.5);
        right.addSpacer(4);
      }
      if (calData.upcoming.length > 5) {
        const more = right.addText(`외 ${calData.upcoming.length - 5}건`);
        more.font = Font.systemFont(9.5);
        more.textColor = C_MUTED;
      }
    }
    right.addSpacer();
    return w;
  }

  // LARGE
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const title = header.addText(`📅 ${calData.year}년 ${calData.month + 1}월`);
  title.font = Font.boldSystemFont(16);
  title.textColor = C_BROWN;
  header.addSpacer();

  const pill = header.addStack();
  pill.backgroundColor = new Color("#FFE0B2");
  pill.cornerRadius = 8;
  pill.setPadding(3, 8, 3, 8);
  const pillTxt = pill.addText(`오늘 ${dt.getMonth() + 1}/${dt.getDate()}(${getKoreanWeekday(dt)})`);
  pillTxt.font = Font.boldSystemFont(10.5);
  pillTxt.textColor = C_BROWN;

  w.addSpacer(8);

  const calCard = w.addStack();
  calCard.layoutVertically();
  calCard.backgroundColor = C_CARD;
  calCard.cornerRadius = 14;
  calCard.setPadding(8, 10, 6, 10);

  renderCalendarGrid(calCard, calData, {
    cellW: 39,
    cellH5: 31,
    cellH6: 26,
    dowH: 15,
    dowFontSize: 10.5,
    fontSize: 12,
    badgeSize: 19,
    dotSize: 8,
  });

  w.addSpacer(8);

  const upCard = w.addStack();
  upCard.layoutVertically();
  upCard.backgroundColor = C_CARD;
  upCard.cornerRadius = 14;
  upCard.setPadding(8, 12, 8, 12);

  addSectionHeader(upCard, "✨ 오늘 · 다가오는 일정", `${calData.upcoming.length}건`);
  if (calData.upcoming.length === 0) {
    const empty = upCard.addText("향후 2주간 예정된 일정이 없습니다.");
    empty.font = Font.systemFont(11.5);
    empty.textColor = C_MUTED;
  } else {
    for (const item of calData.upcoming.slice(0, 3)) {
      addBulletLine(upCard, `[${item.tag}]`, item.text, item.color, 11.5);
      upCard.addSpacer(3);
    }
    if (calData.upcoming.length > 3) {
      const more = upCard.addText(`외 ${calData.upcoming.length - 3}건 더 보기...`);
      more.font = Font.systemFont(10);
      more.textColor = C_MUTED;
    }
  }

  return w;
}

async function runFamilyCalendarWidget(previewFamily) {
  const family = config.runsInWidget ? (config.widgetFamily || "medium") : (previewFamily || "large");
  const calData = await loadCalendarSnapshot();
  const widget = buildCalendarWidget(calData, family);

  if (config.runsInWidget) {
    Script.setWidget(widget);
  } else if (family === "medium") {
    await widget.presentMedium();
  } else if (family === "small") {
    await widget.presentSmall();
  } else {
    await widget.presentLarge();
  }
  Script.complete();
}

module.exports = runFamilyCalendarWidget;
