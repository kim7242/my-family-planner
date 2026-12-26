// 우리 가족 플래너 iOS 위젯 (Scriptable 전용)
// - Small (2x2): 오늘 할 일 + 밀린 일 요약
// - Medium (4x2): 좌(오늘 할 일) + 우(최근 3일 미완료 / 준비물)  [Parameter="달력" 시 좌(달력)+우(다가오는 일정)]
// - Large (4x4): 올인원 대시보드 — 상단(이번 달 월달력) + 하단 좌/우(오늘 할 일 & 최근 3일 미완료/준비물/다가오는 일정)
// 호스팅 주소: https://familyplanners-a98b5.web.app/ios_widget.js

const DB_URL = "https://familyplanners-a98b5-default-rtdb.firebaseio.com";
const APP_URL = "https://familyplanners-a98b5.web.app";

const C_BG_TOP = new Color("#FFF9F2");
const C_BG_BOTTOM = new Color("#FFF3E0");
const C_CARD = new Color("#FFFFFF", 0.94);
const C_PAST_BG = new Color("#FFE0B2", 0.48);
const C_ANNIV_BG = new Color("#FCE4EC");
const C_BROWN = new Color("#5D4037");
const C_ORANGE = new Color("#FF9800");
const C_DEEP_ORANGE = new Color("#FF5722");
const C_TEAL = new Color("#00897B");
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

function formatMd(dt) {
  return `${pad2(dt.getMonth() + 1)}/${pad2(dt.getDate())}`;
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

function parseSupplies(rawSupplies) {
  const items = [];
  if (rawSupplies && typeof rawSupplies === "object") {
    for (const [cat, arr] of Object.entries(rawSupplies)) {
      if (!Array.isArray(arr)) continue;
      for (const it of arr) {
        if (!it) continue;
        const text = typeof it === "string" ? it : String(it.text || "").trim();
        const done = typeof it === "object" && it.done === true;
        if (text && !done) items.push({ cat, text });
      }
    }
  }
  return items;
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

// =========================================================
// 통합 데이터 로드 (달력 + 오늘 + 최근 3일 미완료 + 다가오는 일정 + 장보기)
// =========================================================
async function loadFullSnapshot() {
  const today = getKstDate(0);
  const todayStr = formatYmd(today);
  const year = today.getFullYear();
  const month = today.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();

  const [allTasks, allSupplies, recurringTasks, allRecDone, anniversaries, shoppingList] = await Promise.all([
    fetchJson("tasks"),
    fetchJson("supplies"),
    fetchJson("recurring_tasks"),
    fetchJson("recurring_done"),
    fetchJson("anniversaries"),
    fetchJson("shopping_list"),
  ]);

  const tasksMap = allTasks && typeof allTasks === "object" ? allTasks : {};
  const suppliesMap = allSupplies && typeof allSupplies === "object" ? allSupplies : {};
  const recDoneMap = allRecDone && typeof allRecDone === "object" ? allRecDone : {};

  // 오늘 데이터
  const todos = parseDayTodos(tasksMap[todayStr], today, recurringTasks, recDoneMap[todayStr]);
  const todoPending = todos.filter((t) => !t.done);
  const todoDoneCount = todos.length - todoPending.length;
  const supplies = parseSupplies(suppliesMap[todayStr]);
  const annivs = getAnniversariesForDate(today, anniversaries);

  // 최근 3일 미완료
  const pastUnfinished = [];
  for (let delta = 1; delta <= 3; delta++) {
    const dt = getKstDate(-delta);
    const ymd = formatYmd(dt);
    const md = formatMd(dt);
    const pTodos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    for (const item of pTodos) {
      if (!item.done) {
        pastUnfinished.push({ md, text: item.text, isRecurring: item.isRecurring });
      }
    }
  }

  // 이번 달 각 날짜 마커
  const dayMarkers = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d);
    const ymd = formatYmd(dt);
    const dayTodos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    const hasPendingTodo = dayTodos.some((t) => !t.done);
    const hasPendingSupply = parseSupplies(suppliesMap[ymd]).length > 0;
    const dayAnnivs = getAnniversariesForDate(dt, anniversaries);
    dayMarkers[d] = {
      hasTask: hasPendingTodo || hasPendingSupply,
      hasAnniv: dayAnnivs.length > 0,
    };
  }

  // 내일부터 향후 14일간 다가오는 일정
  const upcoming = [];
  for (let offset = 1; offset <= 14; offset++) {
    const dt = getKstDate(offset);
    const ymd = formatYmd(dt);
    const md = `${dt.getMonth() + 1}/${dt.getDate()}`;
    for (const a of getAnniversariesForDate(dt, anniversaries)) {
      upcoming.push({ tag: md, text: `🎂 ${a}`, color: C_PINK });
    }
    const uTodos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    for (const t of uTodos) {
      if (!t.done) {
        upcoming.push({
          tag: md,
          text: t.isRecurring ? `🔁 ${t.text}` : t.text,
          color: C_ORANGE,
        });
      }
    }
  }

  const shoppingPending = (Array.isArray(shoppingList) ? shoppingList : [])
    .filter((s) => s && !s.done && s.text)
    .map((s) => String(s.text).trim());

  return {
    today,
    todayStr,
    year,
    month,
    daysInMonth,
    dayMarkers,
    todoPending,
    todoDoneCount,
    supplies,
    annivs,
    pastUnfinished,
    upcoming,
    shoppingPending,
  };
}

// =========================================================
// 공통 UI 헬퍼
// =========================================================
function addSectionHeader(container, title, badgeText, color) {
  const row = container.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  const t = row.addText(title);
  t.font = Font.boldSystemFont(11.5);
  t.textColor = color || C_BROWN;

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
  p.font = Font.boldSystemFont(fontSize || 11);
  p.textColor = prefixColor || C_ORANGE;
  row.addSpacer(4);

  const label = row.addText(text);
  label.font = Font.mediumSystemFont(fontSize || 11);
  label.textColor = C_TEXT;
  label.lineLimit = 1;
  row.addSpacer();
}

function createBaseWidget(family) {
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const grad = new LinearGradient();
  grad.colors = [C_BG_TOP, C_BG_BOTTOM];
  grad.locations = [0.0, 1.0];
  w.backgroundGradient = grad;

  const isSmall = family === "small";
  w.setPadding(isSmall ? 10 : 11, isSmall ? 10 : 12, isSmall ? 10 : 11, isSmall ? 10 : 12);
  return w;
}

function renderCalendarGrid(parent, data, opts) {
  const { year, month, daysInMonth, dayMarkers, today } = data;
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

function renderTwoColumnDailyCards(parent, data, maxLines) {
  const cols = parent.addStack();
  cols.layoutHorizontally();
  cols.topAlignContent();

  // 왼쪽 카드: 오늘 할 일 (+ 비어있으면 다가오는 일정 미리보기)
  const left = cols.addStack();
  left.layoutVertically();
  left.backgroundColor = C_CARD;
  left.cornerRadius = 12;
  left.setPadding(8, 10, 8, 10);
  left.size = new Size(146, 0);

  addSectionHeader(left, "✅ 오늘 할 일", `${data.todoPending.length}건`, C_BROWN);
  if (data.todoPending.length === 0) {
    const empty = left.addText(data.todoDoneCount > 0 ? "모두 완료했어요! 🎉" : "오늘 할 일 없음 ✨");
    empty.font = Font.systemFont(10.5);
    empty.textColor = C_MUTED;
    if (data.upcoming.length > 0 && maxLines >= 3) {
      left.addSpacer(5);
      const upTitle = left.addText("다가오는 일정");
      upTitle.font = Font.boldSystemFont(9.5);
      upTitle.textColor = C_ORANGE;
      left.addSpacer(2);
      for (const u of data.upcoming.slice(0, 2)) {
        addBulletLine(left, u.tag, u.text, u.color, 10.5);
        left.addSpacer(2);
      }
    }
  } else {
    for (const item of data.todoPending.slice(0, maxLines)) {
      addBulletLine(left, item.isRecurring ? "🔁" : "•", item.text, item.isRecurring ? C_TEAL : C_ORANGE, 11);
      left.addSpacer(3);
    }
    if (data.todoPending.length > maxLines) {
      const more = left.addText(`외 ${data.todoPending.length - maxLines}건`);
      more.font = Font.systemFont(9.5);
      more.textColor = C_MUTED;
    }
  }
  left.addSpacer();

  cols.addSpacer(8);

  // 오른쪽 카드: 최근 3일 미완료 우선 + 준비물/장보기
  const right = cols.addStack();
  right.layoutVertically();
  right.backgroundColor = data.pastUnfinished.length > 0 ? C_PAST_BG : C_CARD;
  right.cornerRadius = 12;
  right.setPadding(8, 10, 8, 10);
  right.size = new Size(146, 0);

  if (data.pastUnfinished.length > 0) {
    addSectionHeader(right, "⏪ 최근 3일 미완료", `${data.pastUnfinished.length}건`, C_DEEP_ORANGE);
    const maxPast = data.supplies.length > 0 ? Math.max(2, maxLines - 1) : maxLines;
    for (const p of data.pastUnfinished.slice(0, maxPast)) {
      addBulletLine(right, p.md, p.text, C_DEEP_ORANGE, 11);
      right.addSpacer(3);
    }
    if (data.pastUnfinished.length > maxPast) {
      const more = right.addText(`외 ${data.pastUnfinished.length - maxPast}건`);
      more.font = Font.systemFont(9.5);
      more.textColor = C_MUTED;
    }
    if (data.supplies.length > 0) {
      right.addSpacer(3);
      const sLine = right.addText(`🎒 준비물 ${data.supplies.length}개`);
      sLine.font = Font.boldSystemFont(10);
      sLine.textColor = C_BROWN;
      sLine.lineLimit = 1;
    }
  } else if (data.supplies.length > 0) {
    addSectionHeader(right, "🎒 오늘 준비물", `${data.supplies.length}개`, C_DEEP_ORANGE);
    for (const s of data.supplies.slice(0, maxLines)) {
      addBulletLine(right, "•", s.text, C_DEEP_ORANGE, 11);
      right.addSpacer(3);
    }
    if (data.supplies.length > maxLines) {
      const more = right.addText(`외 ${data.supplies.length - maxLines}개`);
      more.font = Font.systemFont(9.5);
      more.textColor = C_MUTED;
    }
  } else if (data.shoppingPending.length > 0) {
    addSectionHeader(right, "🛒 장보기 · 메모", `${data.shoppingPending.length}개`, C_BROWN);
    for (const s of data.shoppingPending.slice(0, maxLines)) {
      addBulletLine(right, "•", s, C_ORANGE, 11);
      right.addSpacer(3);
    }
  } else {
    addSectionHeader(right, "✨ 다가오는 일정", `${data.upcoming.length}건`, C_BROWN);
    if (data.upcoming.length === 0) {
      const empty = right.addText("밀린 일정·준비물 없음 ✨");
      empty.font = Font.systemFont(10.5);
      empty.textColor = C_MUTED;
    } else {
      for (const u of data.upcoming.slice(0, maxLines)) {
        addBulletLine(right, u.tag, u.text, u.color, 11);
        right.addSpacer(3);
      }
    }
  }
  right.addSpacer();
}

// =========================================================
// 위젯 빌더
// =========================================================
function buildWidget(data, family, isCalendarOnly) {
  const w = createBaseWidget(family);
  const dt = data.today;

  // ---------------- LARGE (4x4): 월달력 + 오늘 할 일 + 최근 3일 미완료 올인원! ----------------
  if (family === "large") {
    const header = w.addStack();
    header.layoutHorizontally();
    header.centerAlignContent();

    const titleTxt = header.addText(`🐤 ${data.year}년 ${data.month + 1}월`);
    titleTxt.font = Font.boldSystemFont(15);
    titleTxt.textColor = C_BROWN;
    header.addSpacer();

    const pill = header.addStack();
    pill.backgroundColor = new Color("#FFE0B2");
    pill.cornerRadius = 8;
    pill.setPadding(3, 8, 3, 8);
    const pillTxt = pill.addText(
      `오늘 ${dt.getMonth() + 1}/${dt.getDate()}(${getKoreanWeekday(dt)}) · 할일 ${data.todoPending.length}`
    );
    pillTxt.font = Font.boldSystemFont(10);
    pillTxt.textColor = C_BROWN;

    if (data.annivs.length > 0) {
      w.addSpacer(4);
      const annivBox = w.addStack();
      annivBox.backgroundColor = C_ANNIV_BG;
      annivBox.cornerRadius = 8;
      annivBox.setPadding(3, 8, 3, 8);
      const aTxt = annivBox.addText(`🎂 ${data.annivs.join(", ")}`);
      aTxt.font = Font.boldSystemFont(10.5);
      aTxt.textColor = C_PINK;
      aTxt.lineLimit = 1;
    }

    w.addSpacer(6);

    // 상단: 이번 달 월달력 카드
    const calCard = w.addStack();
    calCard.layoutVertically();
    calCard.backgroundColor = C_CARD;
    calCard.cornerRadius = 13;
    calCard.setPadding(6, 10, 4, 10);

    renderCalendarGrid(calCard, data, {
      cellW: 40,
      cellH5: 25,
      cellH6: 21,
      dowH: 13,
      dowFontSize: 9.5,
      fontSize: 11,
      badgeSize: 17,
      dotSize: 7,
    });

    w.addSpacer(8);

    // 하단: 좌(오늘 할 일) + 우(최근 3일 미완료 / 준비물) 2단 카드
    renderTwoColumnDailyCards(w, data, data.annivs.length > 0 ? 3 : 4);
    return w;
  }

  // ---------------- SMALL (2x2) ----------------
  if (family === "small") {
    if (isCalendarOnly) {
      const header = w.addStack();
      header.layoutHorizontally();
      header.centerAlignContent();
      const title = header.addText(`📅 ${data.year}.${pad2(data.month + 1)}`);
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
      renderCalendarGrid(gridWrap, data, {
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

    const titleTxt = w.addText(`🐤 ${dt.getMonth() + 1}/${dt.getDate()}(${getKoreanWeekday(dt)})`);
    titleTxt.font = Font.boldSystemFont(13);
    titleTxt.textColor = C_BROWN;
    w.addSpacer(6);

    const list = data.todoPending.slice(0, 3);
    if (list.length === 0) {
      const empty = w.addText("오늘 할 일 완료! 🎉");
      empty.font = Font.mediumSystemFont(11.5);
      empty.textColor = C_MUTED;
    } else {
      for (const item of list) {
        addBulletLine(w, item.isRecurring ? "🔁" : "•", item.text, item.isRecurring ? C_TEAL : C_ORANGE, 11.5);
        w.addSpacer(3);
      }
    }
    w.addSpacer();
    if (data.pastUnfinished.length > 0) {
      const footer = w.addText(`⏪ 밀린 일 ${data.pastUnfinished.length}건`);
      footer.font = Font.boldSystemFont(10.5);
      footer.textColor = C_DEEP_ORANGE;
    }
    return w;
  }

  // ---------------- MEDIUM (4x2) ----------------
  if (isCalendarOnly) {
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
    const mTxt = calHeader.addText(`📅 ${data.year}년 ${data.month + 1}월`);
    mTxt.font = Font.boldSystemFont(11.5);
    mTxt.textColor = C_BROWN;
    calHeader.addSpacer();
    left.addSpacer(3);

    renderCalendarGrid(left, data, {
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

    addSectionHeader(right, "✨ 다가오는 일정", "", C_BROWN);
    if (data.upcoming.length === 0) {
      const empty = right.addText("예정된 일정 없음 ✨");
      empty.font = Font.systemFont(10.5);
      empty.textColor = C_MUTED;
    } else {
      for (const item of data.upcoming.slice(0, 5)) {
        addBulletLine(right, item.tag, item.text, item.color, 10.5);
        right.addSpacer(4);
      }
    }
    right.addSpacer();
    return w;
  }

  // 기본 MEDIUM: 일간 2단
  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const titleTxt = header.addText(`🐤 ${dt.getMonth() + 1}월 ${dt.getDate()}일 (${getKoreanWeekday(dt)})`);
  titleTxt.font = Font.boldSystemFont(15);
  titleTxt.textColor = C_BROWN;
  header.addSpacer();

  const pill = header.addStack();
  pill.backgroundColor = new Color("#FFE0B2");
  pill.cornerRadius = 8;
  pill.setPadding(3, 7, 3, 7);
  const pillTxt = pill.addText(`할일 ${data.todoPending.length} · 준비물 ${data.supplies.length}`);
  pillTxt.font = Font.boldSystemFont(10);
  pillTxt.textColor = C_BROWN;

  if (data.annivs.length > 0) {
    w.addSpacer(4);
    const annivBox = w.addStack();
    annivBox.backgroundColor = C_ANNIV_BG;
    annivBox.cornerRadius = 8;
    annivBox.setPadding(3, 8, 3, 8);
    const aTxt = annivBox.addText(`🎂 ${data.annivs.join(", ")}`);
    aTxt.font = Font.boldSystemFont(10.5);
    aTxt.textColor = C_PINK;
    aTxt.lineLimit = 1;
  }

  w.addSpacer(7);
  renderTwoColumnDailyCards(w, data, data.annivs.length > 0 ? 3 : 4);
  return w;
}

async function runFamilyPlannerWidget(previewFamily, previewMode) {
  const family = config.runsInWidget ? (config.widgetFamily || "large") : (previewFamily || "large");
  const rawParam = String(previewMode || args.widgetParameter || "").trim().toLowerCase();
  const isCalendarOnly =
    rawParam.includes("달력") ||
    rawParam.includes("딜력") ||
    rawParam.includes("월") ||
    rawParam.includes("cal") ||
    rawParam.includes("month");

  const data = await loadFullSnapshot();
  const widget = buildWidget(data, family, isCalendarOnly);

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

module.exports = runFamilyPlannerWidget;
