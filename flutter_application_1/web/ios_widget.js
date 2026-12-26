// 우리 가족 플래너 iOS 위젯 (Scriptable 전용 - Small / Medium / Large 자동 대응)
// 호스팅 주소: https://familyplanners-a98b5.web.app/ios_widget.js

const DB_URL = "https://familyplanners-a98b5-default-rtdb.firebaseio.com";
const APP_URL = "https://familyplanners-a98b5.web.app";

// 테마 컬러 (앱과 동일)
const C_BG_TOP = new Color("#FFF9F2");
const C_BG_BOTTOM = new Color("#FFF3E0");
const C_CARD = new Color("#FFFFFF", 0.92);
const C_PAST_BG = new Color("#FFE0B2", 0.45);
const C_ANNIV_BG = new Color("#FCE4EC");
const C_BROWN = new Color("#5D4037");
const C_ORANGE = new Color("#FF9800");
const C_DEEP_ORANGE = new Color("#FF5722");
const C_TEAL = new Color("#00897B");
const C_PINK = new Color("#E91E63");
const C_TEXT = new Color("#2D2420");
const C_MUTED = new Color("#8D7B74");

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
  // JS getDay(): Sun=0..Sat=6 -> Dart weekday: Mon=1..Sun=7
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
    const data = await req.loadJSON();
    return data;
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

function getTodayAnniversaries(dt, anniversaries) {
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
  const annivs = getTodayAnniversaries(today, anniversaries);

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

function buildWidget(data, family) {
  const w = new ListWidget();
  w.url = APP_URL;
  w.refreshAfterDate = new Date(Date.now() + 15 * 60 * 1000);

  const grad = new LinearGradient();
  grad.colors = [C_BG_TOP, C_BG_BOTTOM];
  grad.locations = [0.0, 1.0];
  w.backgroundGradient = grad;

  const isSmall = family === "small";
  const isLarge = family === "large";
  w.setPadding(isSmall ? 12 : 14, isSmall ? 12 : 15, isSmall ? 12 : 14, isSmall ? 12 : 15);

  const dt = data.today;
  const dateTitle = isSmall
    ? `🐤 ${dt.getMonth() + 1}/${dt.getDate()}(${getKoreanWeekday(dt)})`
    : `🐤 ${dt.getMonth() + 1}월 ${dt.getDate()}일 (${getKoreanWeekday(dt)})`;

  // 상단 헤더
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

  // 기념일 배너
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

  // ---------------- SMALL (2x2) ----------------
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

  // ---------------- MEDIUM (4x2) ----------------
  if (!isLarge) {
    const cols = w.addStack();
    cols.layoutHorizontally();
    cols.topAlignContent();

    // 왼쪽 카드: 오늘 할 일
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

    // 오른쪽 카드: 최근 3일 미완료 우선 + 준비물/장보기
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

  // ---------------- LARGE (4x4) ----------------
  // 1) 오늘 할 일 카드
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

  // 2) 최근 3일 미완료 카드 (있을 때)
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

  // 3) 오늘 준비물 카드 (있을 때)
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

  // 하단 바: 장보기 요약 + 갱신 시각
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

async function runFamilyPlannerWidget(previewFamily) {
  const family = config.runsInWidget ? (config.widgetFamily || "medium") : (previewFamily || "large");
  const data = await loadPlannerSnapshot();
  const widget = buildWidget(data, family);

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

