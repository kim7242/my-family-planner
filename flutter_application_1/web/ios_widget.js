// 우리 가족 플래너 iOS 위젯 (Scriptable 전용)
// - 기본 모드 (Parameter 비움): 일간 대시보드 (Small / Medium / Large)
// - 월달력 모드 (Parameter에 "달력" 또는 "월간" 입력): 이번 달 달력 + 일정 마커 + 다가오는 일정 (Small / Medium / Large)
// 호스팅 주소: https://familyplanners-a98b5.web.app/ios_widget.js

const DB_URL = "https://familyplanners-a98b5-default-rtdb.firebaseio.com";
const APP_URL = "https://familyplanners-a98b5.web.app";

// 테마 컬러 (앱과 동일)
const C_BG_TOP = new Color("#FFF9F2");
const C_BG_BOTTOM = new Color("#FFF3E0");
const C_CARD = new Color("#FFFFFF", 0.94);
const C_PAST_BG = new Color("#FFE0B2", 0.45);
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
// 1. 일간 대시보드 데이터 로드 & UI
// =========================================================
async function loadPlannerSnapshot() {
  const today = getKstDate(0);
  const todayStr = formatYmd(today);
  const pastDates = [1, 2, 3].map((d) => {
    const dt = getKstDate(-d);
    return { dt, ymd: formatYmd(dt), md: formatMd(dt) };
  });

  const [
    todayTasks,
    todaySupplies,
    recurringTasks,
    todayRecDone,
    anniversaries,
    shoppingList,
    ...pastFetches
  ] = await Promise.all([
    fetchJson(`tasks/${todayStr}`),
    fetchJson(`supplies/${todayStr}`),
    fetchJson("recurring_tasks"),
    fetchJson(`recurring_done/${todayStr}`),
    fetchJson("anniversaries"),
    fetchJson("shopping_list"),
    ...pastDates.flatMap((p) => [fetchJson(`tasks/${p.ymd}`), fetchJson(`recurring_done/${p.ymd}`)]),
  ]);

  const todos = parseDayTodos(todayTasks, today, recurringTasks, todayRecDone);
  const todoPending = todos.filter((t) => !t.done);
  const todoDoneCount = todos.length - todoPending.length;
  const supplies = parseSupplies(todaySupplies);
  const annivs = getAnniversariesForDate(today, anniversaries);

  const pastUnfinished = [];
  for (let i = 0; i < pastDates.length; i++) {
    const pTasks = pastFetches[i * 2];
    const pRecDone = pastFetches[i * 2 + 1];
    const pTodos = parseDayTodos(pTasks, pastDates[i].dt, recurringTasks, pRecDone);
    for (const item of pTodos) {
      if (!item.done) {
        pastUnfinished.push({ md: pastDates[i].md, text: item.text, isRecurring: item.isRecurring });
      }
    }
  }

  const shoppingPending = (Array.isArray(shoppingList) ? shoppingList : [])
    .filter((s) => s && !s.done && s.text)
    .map((s) => String(s.text).trim());

  return {
    today,
    todayStr,
    todoPending,
    todoDoneCount,
    todoTotal: todos.length,
    supplies,
    annivs,
    pastUnfinished,
    shoppingPending,
  };
}

function addSectionHeader(container, title, badgeText, color) {
  const row = container.addStack();
  row.layoutHorizontally();
  row.centerAlignContent();

  const t = row.addText(title);
  t.font = Font.boldSystemFont(12);
  t.textColor = color || C_BROWN;

  if (badgeText) {
    row.addSpacer(4);
    const b = row.addText(badgeText);
    b.font = Font.boldSystemFont(10.5);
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
  p.font = Font.boldSystemFont(fontSize || 11.5);
  p.textColor = prefixColor || C_ORANGE;
  row.addSpacer(4);

  const label = row.addText(text);
  label.font = Font.mediumSystemFont(fontSize || 11.5);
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
  w.setPadding(isSmall ? 10 : 13, isSmall ? 10 : 14, isSmall ? 10 : 13, isSmall ? 10 : 14);
  return w;
}

function buildDailyWidget(data, family) {
  const w = createBaseWidget(family);
  const isSmall = family === "small";
  const isLarge = family === "large";

  const dt = data.today;
  const dateTitle = isSmall
    ? `🐤 ${dt.getMonth() + 1}/${dt.getDate()}(${getKoreanWeekday(dt)})`
    : `🐤 ${dt.getMonth() + 1}월 ${dt.getDate()}일 (${getKoreanWeekday(dt)})`;

  const header = w.addStack();
  header.layoutHorizontally();
  header.centerAlignContent();

  const titleTxt = header.addText(dateTitle);
  titleTxt.font = Font.boldSystemFont(isSmall ? 13 : 15);
  titleTxt.textColor = C_BROWN;

  header.addSpacer();

  if (!isSmall) {
    const summaryText = `할일 ${data.todoPending.length} · 준비물 ${data.supplies.length}`;
    const pill = header.addStack();
    pill.backgroundColor = new Color("#FFE0B2");
    pill.cornerRadius = 8;
    pill.setPadding(3, 7, 3, 7);
    const pillTxt = pill.addText(summaryText);
    pillTxt.font = Font.boldSystemFont(10);
    pillTxt.textColor = C_BROWN;
  }

  if (data.annivs.length > 0) {
    w.addSpacer(5);
    const annivBox = w.addStack();
    annivBox.backgroundColor = C_ANNIV_BG;
    annivBox.cornerRadius = 8;
    annivBox.setPadding(4, 8, 4, 8);
    const aTxt = annivBox.addText(`🎂 ${data.annivs.join(", ")}`);
    aTxt.font = Font.boldSystemFont(isSmall ? 10 : 11);
    aTxt.textColor = C_PINK;
    aTxt.lineLimit = 1;
  }

  w.addSpacer(isSmall ? 6 : 8);

  // SMALL
  if (isSmall) {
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
      if (data.todoPending.length > 3) {
        const more = w.addText(`+${data.todoPending.length - 3}건 더 있음`);
        more.font = Font.systemFont(10);
        more.textColor = C_MUTED;
      }
    }
    w.addSpacer();
    if (data.pastUnfinished.length > 0) {
      const footer = w.addText(`⏪ 밀린 일 ${data.pastUnfinished.length}건`);
      footer.font = Font.boldSystemFont(10.5);
      footer.textColor = C_DEEP_ORANGE;
    } else if (data.supplies.length > 0) {
      const footer = w.addText(`🎒 준비물 ${data.supplies.length}개`);
      footer.font = Font.boldSystemFont(10.5);
      footer.textColor = C_DEEP_ORANGE;
    }
    return w;
  }

  // MEDIUM
  if (!isLarge) {
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.topAlignContent();

    const left = cols.addStack();
    left.layoutVertically();
    left.backgroundColor = C_CARD;
    left.cornerRadius = 12;
    left.setPadding(8, 10, 8, 10);
    left.size = new Size(146, 0);

    addSectionHeader(left, "✅ 오늘 할 일", `${data.todoPending.length}건`, C_BROWN);
    const maxLeft = data.annivs.length > 0 ? 3 : 4;
    if (data.todoPending.length === 0) {
      const empty = left.addText(data.todoDoneCount > 0 ? "모두 완료했어요! 🎉" : "등록된 할 일이 없어요");
      empty.font = Font.systemFont(11);
      empty.textColor = C_MUTED;
    } else {
      for (const item of data.todoPending.slice(0, maxLeft)) {
        addBulletLine(left, item.isRecurring ? "🔁" : "•", item.text, item.isRecurring ? C_TEAL : C_ORANGE, 11.5);
        left.addSpacer(3);
      }
      if (data.todoPending.length > maxLeft) {
        const more = left.addText(`외 ${data.todoPending.length - maxLeft}건`);
        more.font = Font.systemFont(10);
        more.textColor = C_MUTED;
      }
    }
    left.addSpacer();

    cols.addSpacer(8);

    const right = cols.addStack();
    right.layoutVertically();
    right.backgroundColor = data.pastUnfinished.length > 0 ? C_PAST_BG : C_CARD;
    right.cornerRadius = 12;
    right.setPadding(8, 10, 8, 10);
    right.size = new Size(146, 0);

    if (data.pastUnfinished.length > 0) {
      addSectionHeader(right, "⏪ 최근 3일 미완료", `${data.pastUnfinished.length}건`, C_DEEP_ORANGE);
      const maxPast = data.supplies.length > 0 ? 2 : (data.annivs.length > 0 ? 3 : 4);
      for (const p of data.pastUnfinished.slice(0, maxPast)) {
        addBulletLine(right, p.md, p.text, C_DEEP_ORANGE, 11);
        right.addSpacer(3);
      }
      if (data.pastUnfinished.length > maxPast) {
        const more = right.addText(`외 ${data.pastUnfinished.length - maxPast}건`);
        more.font = Font.systemFont(10);
        more.textColor = C_MUTED;
      }
      if (data.supplies.length > 0) {
        right.addSpacer(4);
        const sLine = right.addText(`🎒 준비물 ${data.supplies.length}개 (${data.supplies.slice(0, 2).map((s) => s.text).join(", ")})`);
        sLine.font = Font.boldSystemFont(10.5);
        sLine.textColor = C_BROWN;
        sLine.lineLimit = 1;
      }
    } else if (data.supplies.length > 0) {
      addSectionHeader(right, "🎒 오늘 준비물", `${data.supplies.length}개`, C_DEEP_ORANGE);
      for (const s of data.supplies.slice(0, maxLeft)) {
        addBulletLine(right, "•", s.text, C_DEEP_ORANGE, 11.5);
        right.addSpacer(3);
      }
      if (data.supplies.length > maxLeft) {
        const more = right.addText(`외 ${data.supplies.length - maxLeft}개`);
        more.font = Font.systemFont(10);
        more.textColor = C_MUTED;
      }
    } else {
      addSectionHeader(right, "🛒 장보기 · 메모", `${data.shoppingPending.length}개`, C_BROWN);
      if (data.shoppingPending.length === 0) {
        const empty = right.addText("밀린 일정·준비물 없음 ✨");
        empty.font = Font.systemFont(11);
        empty.textColor = C_MUTED;
      } else {
        for (const s of data.shoppingPending.slice(0, maxLeft)) {
          addBulletLine(right, "•", s, C_ORANGE, 11.5);
          right.addSpacer(3);
        }
      }
    }
    right.addSpacer();

    return w;
  }

  // LARGE
  const todoCard = w.addStack();
  todoCard.layoutVertically();
  todoCard.backgroundColor = C_CARD;
  todoCard.cornerRadius = 14;
  todoCard.setPadding(10, 12, 10, 12);

  addSectionHeader(
    todoCard,
    "✅ 오늘 할 일",
    data.todoDoneCount > 0 ? `남음 ${data.todoPending.length} · 완료 ${data.todoDoneCount}` : `${data.todoPending.length}건`,
    C_BROWN
  );

  const maxLargeTodo = data.pastUnfinished.length > 0 ? 4 : 6;
  if (data.todoPending.length === 0) {
    const empty = todoCard.addText(data.todoDoneCount > 0 ? "오늘 할 일을 모두 완료했어요! 🎉" : "등록된 오늘 할 일이 없습니다.");
    empty.font = Font.systemFont(12);
    empty.textColor = C_MUTED;
  } else {
    for (const item of data.todoPending.slice(0, maxLargeTodo)) {
      addBulletLine(todoCard, item.isRecurring ? "🔁" : "•", item.text, item.isRecurring ? C_TEAL : C_ORANGE, 12.5);
      todoCard.addSpacer(4);
    }
    if (data.todoPending.length > maxLargeTodo) {
      const more = todoCard.addText(`외 ${data.todoPending.length - maxLargeTodo}건 더 보기...`);
      more.font = Font.systemFont(10.5);
      more.textColor = C_MUTED;
    }
  }

  if (data.pastUnfinished.length > 0) {
    w.addSpacer(8);
    const pastCard = w.addStack();
    pastCard.layoutVertically();
    pastCard.backgroundColor = C_PAST_BG;
    pastCard.cornerRadius = 14;
    pastCard.setPadding(10, 12, 10, 12);

    addSectionHeader(pastCard, "⏪ 최근 3일 미완료", `${data.pastUnfinished.length}건`, C_DEEP_ORANGE);
    const maxLargePast = data.supplies.length > 0 ? 3 : 4;
    for (const p of data.pastUnfinished.slice(0, maxLargePast)) {
      addBulletLine(pastCard, `[${p.md}]`, p.text, C_DEEP_ORANGE, 12);
      pastCard.addSpacer(3);
    }
    if (data.pastUnfinished.length > maxLargePast) {
      const more = pastCard.addText(`외 ${data.pastUnfinished.length - maxLargePast}건`);
      more.font = Font.systemFont(10.5);
      more.textColor = C_MUTED;
    }
  }

  if (data.supplies.length > 0) {
    w.addSpacer(8);
    const supCard = w.addStack();
    supCard.layoutVertically();
    supCard.backgroundColor = C_CARD;
    supCard.cornerRadius = 14;
    supCard.setPadding(10, 12, 10, 12);

    addSectionHeader(supCard, "🎒 오늘 준비물", `${data.supplies.length}개`, C_DEEP_ORANGE);
    const preview = data.supplies.slice(0, 6).map((s) => s.text).join(" · ");
    const supTxt = supCard.addText(preview + (data.supplies.length > 6 ? ` 외 ${data.supplies.length - 6}개` : ""));
    supTxt.font = Font.mediumSystemFont(12);
    supTxt.textColor = C_TEXT;
    supTxt.lineLimit = 2;
  }

  w.addSpacer();

  const bottom = w.addStack();
  bottom.layoutHorizontally();
  bottom.centerAlignContent();

  if (data.shoppingPending.length > 0) {
    const shopTxt = bottom.addText(`🛒 장보기 ${data.shoppingPending.length}개: ${data.shoppingPending.slice(0, 3).join(", ")}`);
    shopTxt.font = Font.mediumSystemFont(10.5);
    shopTxt.textColor = C_BROWN;
    shopTxt.lineLimit = 1;
  } else {
    const tipTxt = bottom.addText("탭하면 가족 플래너 앱이 열립니다");
    tipTxt.font = Font.systemFont(10);
    tipTxt.textColor = C_MUTED;
  }
  bottom.addSpacer();

  const updated = bottom.addText(`${pad2(dt.getHours())}:${pad2(dt.getMinutes())} 갱신`);
  updated.font = Font.systemFont(10);
  updated.textColor = C_MUTED;

  return w;
}

// =========================================================
// 2. 월달력 위젯 데이터 로드 & UI (Parameter: "달력" 또는 "월간")
// =========================================================
async function loadCalendarSnapshot() {
  const today = getKstDate(0);
  const year = today.getFullYear();
  const month = today.getMonth(); // 0-based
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

  // 이번 달 각 날짜별 마커 계산
  const dayMarkers = {};
  for (let d = 1; d <= daysInMonth; d++) {
    const dt = new Date(year, month, d);
    const ymd = formatYmd(dt);
    const todos = parseDayTodos(tasksMap[ymd], dt, recurringTasks, recDoneMap[ymd]);
    const hasPendingTodo = todos.some((t) => !t.done);
    const hasPendingSupply = parseSupplies(suppliesMap[ymd]).length > 0;
    const annivs = getAnniversariesForDate(dt, anniversaries);
    dayMarkers[d] = {
      hasTask: hasPendingTodo || hasPendingSupply,
      hasAnniv: annivs.length > 0,
    };
  }

  // 오늘 포함 향후 14일간 다가오는 일정 수집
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

function renderCalendarGrid(parent, calData, opts) {
  const { year, month, daysInMonth, dayMarkers, today } = calData;
  const firstDow = new Date(year, month, 1).getDay(); // 0=일
  const totalCells = firstDow + daysInMonth;
  const weeks = Math.ceil(totalCells / 7);

  const cellW = opts.cellW;
  const cellH = weeks === 6 ? opts.cellH6 : opts.cellH5;
  const fontSize = opts.fontSize;
  const dotSize = opts.dotSize;

  // 요일 헤더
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

  // 날짜 그리드
  for (let wIdx = 0; wIdx < weeks; wIdx++) {
    const row = parent.addStack();
    row.layoutHorizontally();
    for (let c = 0; c < 7; c++) {
      const dayNum = wIdx * 7 + c - firstDow + 1;
      const cell = row.addStack();
      cell.layoutVertically();
      cell.size = new Size(cellW, cellH);
      cell.centerAlignContent();

      if (dayNum < 1 || dayNum > daysInMonth) {
        continue;
      }

      const isToday = dayNum === today.getDate();
      const marker = dayMarkers[dayNum] || { hasTask: false, hasAnniv: false };

      // 날짜 숫자 박스 (오늘은 주황 원)
      const numRow = cell.addStack();
      numRow.layoutHorizontally();
      numRow.addSpacer();
      const badge = numRow.addStack();
      badge.centerAlignContent();
      const badgeSize = opts.badgeSize;
      badge.size = new Size(badgeSize, badgeSize);
      if (isToday) {
        badge.backgroundColor = C_ORANGE;
        badge.cornerRadius = badgeSize / 2;
      }
      const nTxt = badge.addText(String(dayNum));
      nTxt.font = isToday ? Font.boldSystemFont(fontSize) : Font.mediumSystemFont(fontSize);
      if (isToday) nTxt.textColor = C_WHITE;
      else if (c === 0) nTxt.textColor = C_RED;
      else if (c === 6) nTxt.textColor = C_BLUE;
      else nTxt.textColor = C_TEXT;
      numRow.addSpacer();

      // 마커 점 (높이 균일 유지)
      const dotRow = cell.addStack();
      dotRow.layoutHorizontally();
      dotRow.addSpacer();
      if (marker.hasAnniv || marker.hasTask) {
        const dot = dotRow.addText("•");
        dot.font = Font.boldSystemFont(dotSize);
        dot.textColor = marker.hasAnniv ? C_PINK : C_DEEP_ORANGE;
      } else {
        const sp = dotRow.addText(" ");
        sp.font = Font.systemFont(dotSize);
      }
      dotRow.addSpacer();
    }
  }
}

function buildCalendarWidget(calData, family) {
  const w = createBaseWidget(family);
  const isSmall = family === "small";
  const isLarge = family === "large";
  const dt = calData.today;

  // ---------------- SMALL 월달력 ----------------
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

  // ---------------- MEDIUM 월달력 (좌: 달력 / 우: 다가오는 일정) ----------------
  if (!isLarge) {
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.topAlignContent();

    // 왼쪽: 이번 달 미니 달력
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

    // 오른쪽: 다가오는 일정
    const right = cols.addStack();
    right.layoutVertically();
    right.backgroundColor = C_CARD;
    right.cornerRadius = 12;
    right.setPadding(8, 9, 8, 9);
    right.size = new Size(124, 0);

    addSectionHeader(right, "✨ 다가오는 일정", "", C_BROWN);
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

  // ---------------- LARGE 월달력 (상: 풀 월달력 / 하: 다가오는 일정) ----------------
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

  addSectionHeader(upCard, "✨ 오늘 · 다가오는 일정", `${calData.upcoming.length}건`, C_BROWN);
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

// =========================================================
// 메인 진입점
// =========================================================
async function runFamilyPlannerWidget(previewFamily, previewMode) {
  const family = config.runsInWidget ? (config.widgetFamily || "medium") : (previewFamily || "large");
  const rawParam = String(previewMode || args.widgetParameter || "").trim().toLowerCase();
  const isCalendarMode =
    rawParam.includes("달력") ||
    rawParam.includes("월") ||
    rawParam.includes("cal") ||
    rawParam.includes("month");

  let widget;
  if (isCalendarMode) {
    const calData = await loadCalendarSnapshot();
    widget = buildCalendarWidget(calData, family);
  } else {
    const dailyData = await loadPlannerSnapshot();
    widget = buildDailyWidget(dailyData, family);
  }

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
