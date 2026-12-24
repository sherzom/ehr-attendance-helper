// src/holidays.ts
var WEEKDAY_NAMES = ["\u5468\u65E5", "\u5468\u4E00", "\u5468\u4E8C", "\u5468\u4E09", "\u5468\u56DB", "\u5468\u4E94", "\u5468\u516D"];
function getDayOfWeekFromIso(dateStr) {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}
function buildFallbackHolidayInfo(date) {
  const dow = getDayOfWeekFromIso(date);
  const isWeekend = dow === 0 || dow === 6;
  const dayCategory = isWeekend ? "weekend" : "workday";
  const shortType = isWeekend ? "\u5468\u672B" : "\u5DE5\u4F5C\u65E5";
  const dayLabel = `${shortType}\uFF08${WEEKDAY_NAMES[dow]}\uFF09`;
  return {
    date,
    dayCategory,
    isWorkday: !isWeekend,
    isHoliday: isWeekend,
    holidayName: null,
    dayLabel,
    dateWithType: `${date}\uFF08${WEEKDAY_NAMES[dow]}\uFF09- ${shortType}`,
    dayOfWeek: dow,
    fallback: true
  };
}
function mapApisboItem(item) {
  const dow = typeof item.dayOfWeek === "number" ? item.dayOfWeek : getDayOfWeekFromIso(item.date);
  const dowLabel = WEEKDAY_NAMES[dow] ?? "";
  const holidayName = item.holiday?.name ?? null;
  let dayCategory;
  let shortType;
  let dayLabel;
  if (item.isWorkday) {
    dayCategory = "workday";
    shortType = "\u5DE5\u4F5C\u65E5";
    dayLabel = holidayName ? `\u5DE5\u4F5C\u65E5\uFF08${holidayName}\uFF09` : `\u5DE5\u4F5C\u65E5\uFF08${dowLabel}\uFF09`;
  } else if (item.holiday && item.holiday.type === "holiday") {
    dayCategory = "holiday";
    shortType = "\u8282\u5047\u65E5";
    dayLabel = holidayName ? `\u8282\u5047\u65E5\uFF08${holidayName}\uFF09` : `\u8282\u5047\u65E5\uFF08${dowLabel}\uFF09`;
  } else {
    dayCategory = "weekend";
    shortType = "\u5468\u672B";
    dayLabel = `\u5468\u672B\uFF08${dowLabel}\uFF09`;
  }
  return {
    date: item.date,
    dayCategory,
    isWorkday: item.isWorkday,
    isHoliday: item.isHoliday,
    holidayName,
    dayLabel,
    dateWithType: `${item.date}\uFF08${dowLabel}\uFF09- ${shortType}`,
    dayOfWeek: dow,
    fallback: false
  };
}
async function fetchHolidayMap(dates, holidayApiUrl = "https://api.apisbo.com/holidays/batch") {
  const uniqueDates = Array.from(new Set(dates)).sort();
  const map = /* @__PURE__ */ new Map();
  if (uniqueDates.length === 0) {
    return { map, warning: null };
  }
  try {
    const resp = await fetch(holidayApiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        "User-Agent": "overtime-helper/0.1"
      },
      body: JSON.stringify({ dates: uniqueDates })
    });
    if (!resp.ok) {
      throw new Error(`\u8282\u5047\u65E5\u63A5\u53E3\u8FD4\u56DE HTTP ${resp.status}`);
    }
    const json = await resp.json();
    if (json.code !== 0 || !Array.isArray(json.data)) {
      throw new Error(`\u8282\u5047\u65E5\u63A5\u53E3\u54CD\u5E94\u5F02\u5E38: ${json.msg ?? "unknown error"}`);
    }
    for (const item of json.data) {
      if (item && typeof item.date === "string") {
        map.set(item.date, mapApisboItem(item));
      }
    }
    const missing = [];
    for (const d of uniqueDates) {
      if (!map.has(d)) {
        map.set(d, buildFallbackHolidayInfo(d));
        missing.push(d);
      }
    }
    const warning = missing.length > 0 ? `\u8282\u5047\u65E5\u63A5\u53E3\u672A\u8FD4\u56DE\u4EE5\u4E0B\u65E5\u671F\uFF08\u5DF2\u6309\u661F\u671F\u964D\u7EA7\u5224\u65AD\uFF0C\u8BF7\u6838\u5BF9\uFF09\uFF1A${missing.join(", ")}` : null;
    return { map, warning };
  } catch (err) {
    for (const d of uniqueDates) {
      map.set(d, buildFallbackHolidayInfo(d));
    }
    const reason = err instanceof Error ? err.message : String(err);
    return {
      map,
      warning: `\u8282\u5047\u65E5\u63A5\u53E3\u8C03\u7528\u5931\u8D25\uFF08${reason}\uFF09\uFF0C\u5DF2\u964D\u7EA7\u6309\u5468\u516D/\u5468\u65E5\u5224\u65AD\uFF0C\u8BF7\u4EBA\u5DE5\u590D\u6838\u8C03\u4F11\u4E0E\u6CD5\u5B9A\u8282\u5047\u65E5\uFF01`
    };
  }
}

// src/overtime.ts
var WORKDAY_START_MINUTES = 18 * 60;
var WORKDAY_MIN_END_MINUTES = 19 * 60;
var STEP_MINUTES = 30;
var LUNCH_START_MINUTES = 12 * 60 + 30;
var LUNCH_END_MINUTES = 13 * 60 + 30;
var DINNER_START_MINUTES = 17 * 60 + 30;
var DINNER_END_MINUTES = 18 * 60;
var MIDNIGHT_BREAK_START_MINUTES = 24 * 60;
var MIDNIGHT_BREAK_END_MINUTES = 24 * 60 + 30;
var CROSS_MIDNIGHT_CUTOFF_MINUTES = 4 * 60;
function addDaysIso(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}
function parseTimeToMinutes(timeStr) {
  const trimmed = timeStr.trim();
  const isNextDay = trimmed.startsWith("+") || trimmed.startsWith("\u6B21\u65E5");
  const clean = trimmed.replace(/^(?:\+|次日)/, "").trim();
  const parts = clean.split(":").map(Number);
  if (parts.length < 2 || Number.isNaN(parts[0]) || Number.isNaN(parts[1])) {
    throw new Error(`\u65E0\u6548\u7684\u65F6\u95F4\u683C\u5F0F: ${timeStr}`);
  }
  return (isNextDay ? 24 * 60 : 0) + parts[0] * 60 + parts[1];
}
function formatMinutesToHHMM(totalMinutes) {
  const safe = Math.max(0, Math.floor(totalMinutes));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}
function formatDateAndMinutes(baseDate, totalMinutes) {
  const dayOffset = Math.floor(totalMinutes / (24 * 60));
  const withinDay = totalMinutes - dayOffset * 24 * 60;
  const targetDate = dayOffset === 0 ? baseDate : addDaysIso(baseDate, dayOffset);
  return `${targetDate} ${formatMinutesToHHMM(withinDay)}`;
}
function calcLunchOverlapMinutes(startMin, endMin) {
  if (endMin <= startMin) return 0;
  const overlapStart = Math.max(startMin, LUNCH_START_MINUTES);
  const overlapEnd = Math.min(endMin, LUNCH_END_MINUTES);
  return Math.max(0, overlapEnd - overlapStart);
}
function calcDinnerOverlapMinutes(startMin, endMin) {
  if (endMin <= startMin) return 0;
  const overlapStart = Math.max(startMin, DINNER_START_MINUTES);
  const overlapEnd = Math.min(endMin, DINNER_END_MINUTES);
  return Math.max(0, overlapEnd - overlapStart);
}
function calcMidnightBreakMinutes(startMin, endMin) {
  if (endMin <= startMin) return 0;
  const overlapStart = Math.max(startMin, MIDNIGHT_BREAK_START_MINUTES);
  const overlapEnd = Math.min(endMin, MIDNIGHT_BREAK_END_MINUTES);
  return Math.max(0, overlapEnd - overlapStart);
}
function calculateDayOvertime(date, sortedPunches, dayCategory) {
  if (sortedPunches.length === 0) {
    return {
      overtimeStart: "",
      overtimeEnd: "",
      overtimeHours: 0,
      lunchDeductedMinutes: 0,
      eligible: false
    };
  }
  const firstPunch = sortedPunches[0];
  const lastPunch = sortedPunches[sortedPunches.length - 1];
  const firstMin = parseTimeToMinutes(firstPunch);
  const lastMin = parseTimeToMinutes(lastPunch);
  if (dayCategory === "workday") {
    if (lastMin < WORKDAY_MIN_END_MINUTES) {
      return {
        overtimeStart: "",
        overtimeEnd: "",
        overtimeHours: 0,
        lunchDeductedMinutes: 0,
        eligible: false
      };
    }
    const midnightDeducted = calcMidnightBreakMinutes(WORKDAY_START_MINUTES, lastMin);
    const netMinutes2 = Math.max(0, lastMin - WORKDAY_START_MINUTES - midnightDeducted);
    const halfHours2 = Math.floor(netMinutes2 / STEP_MINUTES);
    const overtimeHours2 = halfHours2 * 0.5;
    const paidMinutes = halfHours2 * STEP_MINUTES;
    const roundedEndMin2 = paidMinutes <= MIDNIGHT_BREAK_START_MINUTES - WORKDAY_START_MINUTES ? WORKDAY_START_MINUTES + paidMinutes : WORKDAY_START_MINUTES + paidMinutes + (MIDNIGHT_BREAK_END_MINUTES - MIDNIGHT_BREAK_START_MINUTES);
    return {
      overtimeStart: `${date} 18:00`,
      overtimeEnd: formatDateAndMinutes(date, roundedEndMin2),
      overtimeHours: overtimeHours2,
      lunchDeductedMinutes: 0,
      eligible: overtimeHours2 >= 1
    };
  }
  if (sortedPunches.length < 2 || lastMin <= firstMin) {
    return {
      overtimeStart: "",
      overtimeEnd: "",
      overtimeHours: 0,
      lunchDeductedMinutes: 0,
      eligible: false
    };
  }
  const roundedStartMin = Math.ceil(firstMin / STEP_MINUTES) * STEP_MINUTES;
  const roundedEndMin = Math.floor(lastMin / STEP_MINUTES) * STEP_MINUTES;
  if (roundedEndMin <= roundedStartMin) {
    return {
      overtimeStart: "",
      overtimeEnd: "",
      overtimeHours: 0,
      lunchDeductedMinutes: 0,
      eligible: false
    };
  }
  const totalSpanMinutes = roundedEndMin - roundedStartMin;
  const lunchMinutes = calcLunchOverlapMinutes(roundedStartMin, roundedEndMin);
  const dinnerMinutes = calcDinnerOverlapMinutes(roundedStartMin, roundedEndMin);
  const lunchDeductedMinutes = lunchMinutes + dinnerMinutes;
  const midnightBreakMinutes = calcMidnightBreakMinutes(roundedStartMin, roundedEndMin);
  const netMinutes = Math.max(0, totalSpanMinutes - lunchDeductedMinutes - midnightBreakMinutes);
  const halfHours = Math.floor(netMinutes / STEP_MINUTES);
  const overtimeHours = halfHours * 0.5;
  if (overtimeHours <= 0) {
    return {
      overtimeStart: "",
      overtimeEnd: "",
      overtimeHours: 0,
      lunchDeductedMinutes,
      eligible: false
    };
  }
  return {
    overtimeStart: formatDateAndMinutes(date, roundedStartMin),
    overtimeEnd: formatDateAndMinutes(date, roundedEndMin),
    overtimeHours,
    lunchDeductedMinutes,
    eligible: true
  };
}
function buildOvertimeRecords(punches, holidayMap, profile, defaultReason = "加班", filterEndDate) {
  const byDate = /* @__PURE__ */ new Map();
  for (const row of punches) {
    if (!row.CARDDATE || !row.CARDTIME) continue;
    const list = byDate.get(row.CARDDATE) ?? [];
    list.push(row.CARDTIME.trim());
    byDate.set(row.CARDDATE, list);
  }
  for (const [date, list] of byDate.entries()) {
    byDate.set(date, Array.from(new Set(list)).sort());
  }
  const rawDates = Array.from(byDate.keys()).sort();
  for (const date of rawDates) {
    const times = byDate.get(date) ?? [];
    const prevDate = addDaysIso(date, -1);
    if (!byDate.has(prevDate)) continue;
    const earlyPunches = [];
    const normalPunches = [];
    for (const t of times) {
      if (parseTimeToMinutes(t) < CROSS_MIDNIGHT_CUTOFF_MINUTES) {
        earlyPunches.push(t);
      } else {
        normalPunches.push(t);
      }
    }
    if (earlyPunches.length > 0) {
      const prevList = byDate.get(prevDate) ?? [];
      for (const ep of earlyPunches) {
        prevList.push(`\u6B21\u65E5${ep}`);
      }
      byDate.set(prevDate, prevList);
      if (normalPunches.length > 0) {
        byDate.set(date, normalPunches);
      } else {
        byDate.delete(date);
      }
    }
  }
  const sortedDates = Array.from(byDate.keys()).filter((d) => !filterEndDate || d <= filterEndDate).sort();
  const records = [];
  for (const date of sortedDates) {
    const times = (byDate.get(date) ?? []).sort(
      (a, b) => parseTimeToMinutes(a) - parseTimeToMinutes(b)
    );
    const holidayInfo = holidayMap.get(date) ?? buildFallbackHolidayInfo(date);
    const calc = calculateDayOvertime(date, times, holidayInfo.dayCategory);
    records.push({
      id: `${profile.empNo || profile.empId}_${date}`,
      date,
      dayCategory: holidayInfo.dayCategory,
      dayLabel: holidayInfo.dayLabel,
      dateWithType: holidayInfo.dateWithType,
      empId: profile.empId,
      empNo: profile.empNo,
      empDisplay: profile.empDisplay,
      empName: profile.name,
      punches: times,
      firstPunch: times[0] ?? "",
      lastPunch: times[times.length - 1] ?? "",
      overtimeStart: calc.overtimeStart,
      overtimeEnd: calc.overtimeEnd,
      overtimeHours: calc.overtimeHours,
      lunchDeductedMinutes: calc.lunchDeductedMinutes,
      reason: calc.eligible ? defaultReason : "",
      eligible: calc.eligible,
      selected: calc.eligible
    });
  }
  return records;
}

// src/ehr.ts
var DEFAULT_EHR_BASE_URL = "https://ehr.want-want.com";
var PORTAL_INDEX_ENDPOINT = "/be/view/portal/index";
var HOME_INDEX_ENDPOINT = "/be/view/home/index";
var PORTAL_DATA_PREFIX = "/be/portal/pdatalist/";
var FALLBACK_PORTAL_KEY = "L4JVBloIsMs";
var ATTENDANCE_ENDPOINT = "/be/func/glist/Ww4X8bbl4SAuu66_aaGYvA.250119";
var OVERTIME_FLOW_KEY = "k5EPgRzwi4CSoEDUovdrlA";
var OVERTIME_FORMLIST_PREFIX = "/be/flowform/formlist/";
var OVERTIME_TRIGGER_ENDPOINT = `/be/flowform/ctrltrigger/${OVERTIME_FLOW_KEY}?ctrlkey=SW0511.1.OVERENDTIME`;
var OVERTIME_DRAFT_ENDPOINT = `/be/flow/draft/${OVERTIME_FLOW_KEY}`;
var LEAVE_FLOW_KEY = "KDw8HgcHfYVVKn974dR58Q";
var MISSING_FLOW_KEY = "Qt1gwKgnq8XNMR9ixd02rA";
// 流程查询/取消列表（2026-12-24 抓包确认：SW0101.data 必须带选中流程类型行，否则查不到）
var APPLIED_FLOW_LISTS = [
  { statusLabel: "审批中", endpoint: "/be/func/glist/mp2bH5VJi5xc1BPOuSecwA.290103" },
  { statusLabel: "已完成", endpoint: "/be/func/glist/mp2bH5VJi5xc1BPOuSecwA.290104" }
];
var APPLIED_FLOW_TYPES = [
  { title: "未打卡申请", authKey: MISSING_FLOW_KEY, id: "10", extattr: "SW0102,SW0103,SW0104,SW0106" },
  { title: "请假申请", authKey: LEAVE_FLOW_KEY, id: "9", extattr: "SW0102,SW0103,SW0104,SW0106,SW0701,SW0702" },
  { title: "加班申请", authKey: OVERTIME_FLOW_KEY, id: "14", extattr: "SW0102,SW0103,SW0104,SW0106,SW0703,SW0704" }
];
var LEAVE_TYPES = [
  { id: 1, label: "调休", reason: "调休" },
  { id: 3, label: "事假(扣本薪)", reason: "事假" }, // LEAVEID=3
  { id: 2, label: "年假", reason: "年假" },
];
var DEFAULT_LEAVE_REASONS = ["调休", "事假", "年假"];
// 从请假表单初始化响应里扫描 LEAVEID 控件选项（formCtrl.LEAVEID: [{id,text,code}]），动态补齐假别编码
function resolveLeaveTypeIds(init) {
  const found = {};
  const seen = new Set();
  const walk = (node) => {
    if (!node || typeof node !== "object" || seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) { node.forEach(walk); return; }
    for (const [k, v] of Object.entries(node)) {
      if (k === "LEAVEID" && Array.isArray(v)) {
        for (const opt of v) {
          const text = String(opt?.text ?? opt?.label ?? opt?.name ?? "");
          const id = Number(opt?.id ?? opt?.value);
          if (text && Number.isFinite(id) && id > 0) found[text] = id;
        }
      } else walk(v);
    }
  };
  walk(init);
  for (const t of LEAVE_TYPES) {
    const key = Object.keys(found).find((text) => text === t.label || text.includes(t.reason));
    if (key) t.id = found[key];
  }
  return found;
}
function normalizeMchrToken(input) {
  const trimmed = (input ?? "").trim();
  if (!trimmed) return "";
  const authMatch = trimmed.match(/authorization\s*:\s*MCHR\s+([^\s'"`;]+)/i);
  if (authMatch?.[1]) return authMatch[1].trim();
  const mchrPrefix = trimmed.match(/^MCHR\s+([^\s'"`;]+)$/i);
  if (mchrPrefix?.[1]) return mchrPrefix[1].trim();
  const cookieMatch = trimmed.match(/MCHRID=([^\s'"`;]+)/i);
  if (cookieMatch?.[1]) return cookieMatch[1].trim();
  return trimmed.replace(/^['"]|['"]$/g, "");
}
function buildEhrHeaders(token, baseUrl) {
  return {
    accept: "application/json, text/plain, */*",
    "accept-language": "zh,zh-CN;q=0.9",
    authorization: `MCHR ${token}`,
    "content-type": "application/json;charset=UTF-8",
    origin: baseUrl,
    referer: `${baseUrl}/dashboard`,
    "x-ua-via": "ua=pc,tz=8",
    "user-agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
  };
}
var RETRYABLE_HTTP_STATUSES = /* @__PURE__ */ new Set([502, 503, 504, 520, 522, 524]);
function sleepMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
async function requestEhr(baseUrl, path, token, options) {
  const method = options?.method ?? "POST";
  const maxRetries = options?.maxRetries ?? 2;
  const retryStatuses = options?.retryStatuses ?? RETRYABLE_HTTP_STATUSES;
  const timeoutMs = options?.timeoutMs ?? 15e3;
  let lastError = null;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const headers = buildEhrHeaders(token, baseUrl);
      if (method === "GET") {
        delete headers["content-type"];
      }
      const resp = await fetch(`${baseUrl}${path}`, {
        method,
        headers,
        body: method === "POST" ? JSON.stringify(options?.payload ?? {}) : void 0,
        signal: controller.signal
      });
      const text = await resp.text();
      if (resp.status === 401 || resp.status === 403) {
        throw new Error("EHR Token \u5DF2\u5931\u6548\u6216\u65E0\u6743\u9650\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6 MCHR Token\u3002");
      }
      if (!resp.ok) {
        if (retryStatuses.has(resp.status) && attempt < maxRetries) {
          await sleepMs(450 * (attempt + 1));
          continue;
        }
        if (resp.status === 522 || resp.status === 524) {
          throw new Error(
            `Cloudflare \u8282\u70B9\u8FDE\u63A5 EHR \u8D85\u65F6 (HTTP ${resp.status})\uFF0C\u5C5E\u4E8E\u8DE8\u5883\u7F51\u7EDC\u77AC\u65F6\u6296\u52A8\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002`
          );
        }
        throw new Error(`EHR \u63A5\u53E3\u8BF7\u6C42\u5931\u8D25 (HTTP ${resp.status})`);
      }
      let json;
      try {
        json = JSON.parse(text);
      } catch {
        throw new Error("EHR \u8FD4\u56DE\u4E86\u975E JSON \u5185\u5BB9\uFF0C\u53EF\u80FD\u662F\u767B\u5F55\u5DF2\u8FC7\u671F\u88AB\u91CD\u5B9A\u5411\uFF0C\u8BF7\u66F4\u65B0 Token\u3002");
      }
      if (json.code === 201 || json.msg === "/login") {
        throw new Error("EHR \u767B\u5F55\u5DF2\u8FC7\u671F\u6216 Token \u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u767B\u5F55 EHR \u540E\u83B7\u53D6\u6700\u65B0 Token\u3002");
      }
      if (json.success === false || typeof json.code === "number" && json.code !== 200) {
        throw new Error(json.msg || `EHR \u4E1A\u52A1\u9519\u8BEF (code=${json.code ?? "unknown"})`);
      }
      if (json.data === void 0 || json.data === null) {
        throw new Error("EHR \u8FD4\u56DE\u6570\u636E\u4E3A\u7A7A");
      }
      return json.data;
    } catch (err) {
      const isAbort = err instanceof Error && err.name === "AbortError";
      const isNetworkErr = err instanceof TypeError;
      if ((isAbort || isNetworkErr) && attempt < maxRetries) {
        await sleepMs(450 * (attempt + 1));
        continue;
      }
      if (isAbort) {
        lastError = new Error("\u8FDE\u63A5 EHR \u54CD\u5E94\u8D85\u65F6\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5\u3002");
      } else {
        lastError = err instanceof Error ? err : new Error(String(err));
      }
      break;
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastError ?? new Error("EHR \u63A5\u53E3\u8BF7\u6C42\u5931\u8D25");
}
async function postEhr(baseUrl, path, token, payload, options) {
  return requestEhr(baseUrl, path, token, {
    method: "POST",
    payload,
    ...options
  });
}
async function getEhr(baseUrl, path, token, options) {
  return requestEhr(baseUrl, path, token, {
    method: "GET",
    ...options
  });
}
async function resolvePortalAuthKey(token, baseUrl) {
  try {
    const portalIndex = await getEhr(baseUrl, PORTAL_INDEX_ENDPOINT, token);
    const mcappKey = portalIndex?.dataModel?.mcapp?.AuthKey?.trim();
    if (mcappKey) return mcappKey;
    if (Array.isArray(portalIndex?.portalList)) {
      for (const item of portalIndex.portalList) {
        if (!item || typeof item !== "object") continue;
        for (const rawKey of Object.keys(item)) {
          const stripped = rawKey.startsWith("index") ? rawKey.slice(5) : rawKey;
          if (stripped.trim()) return stripped.trim();
        }
      }
    }
  } catch (err) {
    if (err instanceof Error && /过期|无效|Token/.test(err.message)) {
      throw err;
    }
  }
  return FALLBACK_PORTAL_KEY;
}
function findPortletRows(data, preferredPortletId, tableKey) {
  const direct = data?.[preferredPortletId]?.[tableKey];
  if (Array.isArray(direct) && direct.length > 0) {
    return direct;
  }
  for (const portlet of Object.values(data ?? {})) {
    if (!portlet || typeof portlet !== "object") continue;
    const rows = portlet[tableKey];
    if (Array.isArray(rows) && rows.length > 0) {
      return rows;
    }
  }
  return [];
}
async function fetchEmployeeProfile(token, baseUrl = DEFAULT_EHR_BASE_URL) {
  const portalKey = await resolvePortalAuthKey(token, baseUrl);
  const data = await postEhr(
    baseUrl,
    `${PORTAL_DATA_PREFIX}${encodeURIComponent(portalKey)}`,
    token,
    { appParam: {} }
  );
  const profileRow = findPortletRows(data, "310101", "PC0101")[0];
  if (profileRow) {
    const quotaRows = findPortletRows(data, "310117", "PC0120");
    const empNo2 = profileRow.EMPNO ?? "";
    const name2 = profileRow.TITLE ?? "";
    return {
      empId: String(profileRow.EMPID ?? ""),
      empNo: empNo2,
      name: name2,
      empDisplay: empNo2 && name2 ? `${empNo2}-${name2}` : empNo2 || name2,
      orgName: profileRow.ORGID ?? "",
      orgPath: profileRow.ORGPATHTITLE ?? "",
      postName: profileRow.POSTID ?? "",
      jobName: profileRow.JOBID ?? "",
      quotas: quotaRows.filter((q) => q.TITLE).map((q) => ({
        title: q.TITLE,
        amount: q.AMOUNT ?? "",
        unit: q.UNIT ?? ""
      }))
    };
  }
  const home = await getEhr(baseUrl, HOME_INDEX_ENDPOINT, token);
  const mchr = home?.mchr;
  if (!mchr?.EMPID && !mchr?.ACCOUNT) {
    throw new Error("\u672A\u5728 EHR \u54CD\u5E94\u4E2D\u83B7\u53D6\u5230\u5458\u5DE5\u57FA\u7840\u4FE1\u606F\uFF08PC0101 / home\uFF09");
  }
  const empNo = String(mchr.ACCOUNT ?? "");
  const name = String(mchr.USERNAME ?? "");
  return {
    empId: String(mchr.EMPID ?? ""),
    empNo,
    name,
    empDisplay: empNo && name ? `${empNo}-${name}` : empNo || name,
    orgName: "",
    orgPath: "",
    postName: "",
    jobName: "",
    quotas: []
  };
}
function pad2(n) {
  return String(n).padStart(2, "0");
}
function formatUtcDate(d) {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function getTodayShanghai() {
  const now = new Date(Date.now() + 8 * 3600 * 1e3);
  return formatUtcDate(now);
}
function getCycleAnchorForDate(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  if (d <= 25) {
    return `${y}-${pad2(m)}-25`;
  }
  const nextMonth = new Date(Date.UTC(y, m, 25));
  return formatUtcDate(nextMonth);
}
function resolveAttendanceQueryPlan(params) {
  const today = getTodayShanghai();
  if (params.mode === "cycle") {
    const anchor = params.anchorDate && /^\d{4}-\d{2}-\d{2}$/.test(params.anchorDate) ? params.anchorDate : today;
    return {
      anchors: [anchor],
      filterStart: null,
      filterEnd: null,
      rangeDescription: `\u8003\u52E4\u5468\u671F\uFF08\u57FA\u51C6\u65E5 ${anchor}\uFF09`
    };
  }
  if (params.mode === "month") {
    const ym = params.month && /^\d{4}-\d{2}$/.test(params.month) ? params.month : today.slice(0, 7);
    const [y, m] = ym.split("-").map(Number);
    const lastDay = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const filterStart2 = `${ym}-01`;
    const filterEnd2 = `${ym}-${pad2(lastDay)}`;
    const anchor1 = getCycleAnchorForDate(filterStart2);
    const anchor2 = getCycleAnchorForDate(filterEnd2);
    const anchors = Array.from(/* @__PURE__ */ new Set([anchor1, anchor2]));
    return {
      anchors,
      filterStart: filterStart2,
      filterEnd: filterEnd2,
      rangeDescription: `\u81EA\u7136\u6708 ${ym}\uFF08${filterStart2} ~ ${filterEnd2}\uFF09`
    };
  }
  const start = params.startDate && /^\d{4}-\d{2}-\d{2}$/.test(params.startDate) ? params.startDate : today;
  const end = params.endDate && /^\d{4}-\d{2}-\d{2}$/.test(params.endDate) ? params.endDate : start;
  const [filterStart, filterEnd] = start <= end ? [start, end] : [end, start];
  const anchorsSet = /* @__PURE__ */ new Set();
  const [sy, sm, sd] = filterStart.split("-").map(Number);
  const [ey, em, ed] = filterEnd.split("-").map(Number);
  const cursor = new Date(Date.UTC(sy, sm - 1, sd));
  const endObj = new Date(Date.UTC(ey, em - 1, ed));
  let guard = 0;
  while (cursor <= endObj && guard < 15) {
    anchorsSet.add(getCycleAnchorForDate(formatUtcDate(cursor)));
    cursor.setUTCDate(cursor.getUTCDate() + 20);
    guard += 1;
  }
  anchorsSet.add(getCycleAnchorForDate(filterEnd));
  return {
    anchors: Array.from(anchorsSet).sort(),
    filterStart,
    filterEnd,
    rangeDescription: `\u81EA\u5B9A\u4E49\u533A\u95F4\uFF08${filterStart} ~ ${filterEnd}\uFF09`
  };
}
async function fetchSingleCyclePunches(token, baseUrl, vGedDate) {
  const payload = {
    filter: {},
    editType: 0,
    form: {
      appFnKey: "SA0119",
      appParam: {
        V_GEDDATE: vGedDate,
        SEARCH: `${vGedDate} 23:59:59`
      },
      formData: {
        SA0119: {
          bnparam: {},
          fnparam: { ISMONTH: 1 },
          data: [],
          old: []
        }
      }
    },
    limit: null,
    offset: null,
    order: "asc",
    search: "",
    searchcols: ""
  };
  const data = await postEhr(
    baseUrl,
    ATTENDANCE_ENDPOINT,
    token,
    payload
  );
  return Array.isArray(data.rows) ? data.rows : [];
}
async function fetchAttendancePunches(token, params, baseUrl = DEFAULT_EHR_BASE_URL) {
  const plan = resolveAttendanceQueryPlan(params);
  const nextDayAfterEnd = plan.filterEnd ? addDaysIso(plan.filterEnd, 1) : null;
  const anchorSet = new Set(plan.anchors);
  if (nextDayAfterEnd) {
    anchorSet.add(getCycleAnchorForDate(nextDayAfterEnd));
  }
  const anchors = Array.from(anchorSet).sort();
  const batches = await Promise.all(
    anchors.map((anchor) => fetchSingleCyclePunches(token, baseUrl, anchor))
  );
  const dedup = /* @__PURE__ */ new Map();
  for (const batch of batches) {
    for (const row of batch) {
      if (!row.CARDDATE || !row.CARDTIME) continue;
      if (plan.filterStart && row.CARDDATE < plan.filterStart) continue;
      if (plan.filterEnd && row.CARDDATE > plan.filterEnd) {
        const isNextDayEarly = row.CARDDATE === nextDayAfterEnd && row.CARDTIME.trim() < "04:00:00";
        if (!isNextDayEarly) continue;
      }
      const key = row.ID || `${row.CARDDATE}_${row.CARDTIME}`;
      if (!dedup.has(key)) {
        dedup.set(key, row);
      }
    }
  }
  const punches = Array.from(dedup.values()).sort(
    (a, b) => `${a.CARDDATE} ${a.CARDTIME}`.localeCompare(`${b.CARDDATE} ${b.CARDTIME}`)
  );
  const inRangeDates = punches.map((p) => p.CARDDATE).filter((d) => !plan.filterEnd || d <= plan.filterEnd);
  return {
    punches,
    rangeDescription: plan.rangeDescription,
    filterEnd: plan.filterEnd,
    actualDateRange: {
      start: inRangeDates[0] ?? null,
      end: inRangeDates[inRangeDates.length - 1] ?? null
    }
  };
}

// ===== 已申请标记：查审批中/已完成单据，按摘要日期匹配 =====
// 纯函数区（可独立自测）：parseAppliedFlowRows / applyAppliedMarks
function extractAbstractDates(text) {
  const s = String(text || "");
  const dates = [];
  const re = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    dates.push(`${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`);
  }
  // 摘要写成区间（如 2026-12-01至2026-12-03）时展开中间日期，上限 62 天防误展开
  if (dates.length >= 2 && /至|到|~|～/.test(s)) {
    const [a, b] = [dates[0], dates[dates.length - 1]].sort();
    const expanded = [];
    for (let d = a, i = 0; d <= b && i < 62; d = addDaysIso(d, 1), i++) expanded.push(d);
    if (expanded.length > 0 && expanded[expanded.length - 1] === b) return expanded;
  }
  return Array.from(new Set(dates));
}
function classifyAppliedFlow(flowId) {
  const s = String(flowId || "");
  if (s.includes("未打卡")) return "missing";
  if (s.includes("请假")) return "leave";
  if (s.includes("加班")) return "overtime";
  return null; // 公出等其他流程与本工具无关，忽略
}
// rows: [{...EHR行, _statusLabel}]；rangeStart 用于过滤无法匹配的旧单据提示
function parseAppliedFlowRows(rows, rangeStart) {
  const overtime = new Map(), leave = new Map(), missing = new Map();
  let unmatched = 0;
  const seen = new Set();
  for (const row of rows || []) {
    const kind = classifyAppliedFlow(row.FLOWID);
    if (!kind) continue;
    const dedupeKey = row.FROMNO || row.ID || "";
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    const info = {
      statusLabel: row._statusLabel || row.STATUS || "已申请",
      fromNo: row.FROMNO || "",
      abstract: row.ABSTRACTS || ""
    };
    const dates = extractAbstractDates(row.ABSTRACTS);
    const startDate = String(row.STARTTIME || "").slice(0, 10);
    const inScope = !rangeStart || !startDate || startDate >= rangeStart || dates.some((d) => d >= rangeStart);
    // 明细读取失败：退回摘要匹配，但计入未匹配提示（摘要只含第一行，可能漏标）
    if (row._detailFailed && inScope) unmatched++;
    const detail = row._detail;
    if (detail && (detail.dates.length > 0 || detail.missingKeys.length > 0)) {
      // 明细含全部行日期（摘要只含第一行），优先用明细
      if (kind === "missing") {
        for (const k of detail.missingKeys) missing.set(k, info);
      } else {
        const target = kind === "leave" ? leave : overtime;
        for (const d of detail.dates) target.set(d, info);
      }
      continue;
    }
    if (kind === "missing") {
      const abs = String(row.ABSTRACTS || "");
      const dir = /刷进|上班|早卡/.test(abs) ? "am" : /刷出|下班|晚卡/.test(abs) ? "pm" : null;
      if (dates.length === 0 || !dir) { if (inScope && !row._detailFailed) unmatched++; continue; }
      for (const d of dates) missing.set(`${d}|${dir}`, info);
    } else {
      if (dates.length === 0) { if (inScope && !row._detailFailed) unmatched++; continue; }
      const target = kind === "leave" ? leave : overtime;
      for (const d of dates) target.set(d, info);
    }
  }
  return { overtime, leave, missing, unmatched };
}
function applyAppliedMarks(records, leaveRecords, missingRecords, parsed) {
  let count = 0;
  for (const r of records || []) {
    const info = parsed.overtime.get(r.date);
    if (info && !r.manual) { r.applied = info; r.selected = false; count++; }
  }
  for (const r of leaveRecords || []) {
    const info = parsed.leave.get(r.date);
    if (info) { r.applied = info; r.selected = false; count++; }
  }
  for (const r of missingRecords || []) {
    const dir = r.cardType === "cardXType1" ? "am" : "pm";
    const info = parsed.missing.get(`${r.date}|${dir}`);
    if (info) { r.applied = info; r.selected = false; count++; }
  }
  return count;
}
// 从 formlist 明细提取全部行日期。摘要只含第一行，多行单据必须读明细。
function detailRowData(entry) {
  const fd = entry?.formData ?? {};
  return fd.ROW_VAL && typeof fd.ROW_VAL === "object" ? { ...fd, ...fd.ROW_VAL } : fd;
}
function extractDetailDates(kind, data) {
  const dates = [], missingKeys = [];
  const sectionRows = (sec) => Array.isArray(data?.[sec]?.formList) ? data[sec].formList.map(detailRowData) : [];
  const allRows = () => Object.values(data || {}).flatMap((sec) =>
    Array.isArray(sec?.formList) ? sec.formList.map(detailRowData) : []);
  const dateOf = (v) => {
    const m = String(v || "").match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
    return m ? `${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}` : "";
  };
  if (kind === "leave") {
    let rows = sectionRows("SW0513");
    if (!rows.some((r) => dateOf(r.BEGINTIME))) rows = allRows().filter((r) => dateOf(r.BEGINTIME) && r.OVERBEGINTIME === undefined);
    for (const r of rows) {
      const begin = dateOf(r.BEGINTIME), end = dateOf(r.ENDTIME) || begin;
      if (!begin) continue;
      // 跨天请假展开区间（上限 62 天）
      for (let d = begin, i = 0; d <= end && i < 62; d = addDaysIso(d, 1), i++) dates.push(d);
    }
  } else if (kind === "overtime") {
    let rows = sectionRows("SW0511");
    if (!rows.some((r) => dateOf(r.OVERBEGINTIME))) rows = allRows().filter((r) => dateOf(r.OVERBEGINTIME));
    for (const r of rows) {
      const d = dateOf(r.OVERBEGINTIME);
      if (d) dates.push(d);
    }
  } else if (kind === "missing") {
    let rows = sectionRows("SW0508");
    if (!rows.some((r) => dateOf(r.CARDBEGINTIME) || dateOf(r.CARDENDTIME)))
      rows = allRows().filter((r) => dateOf(r.CARDBEGINTIME) || dateOf(r.CARDENDTIME));
    for (const r of rows) {
      const typeText = String(r.CARDXTYPE ?? "");
      const dir = typeText === "cardXType1" || /刷进|上班|早卡/.test(typeText) ? "am"
        : typeText === "cardXType2" || /刷出|下班|晚卡/.test(typeText) ? "pm" : null;
      const d = dateOf(r.CARDBEGINTIME) || dateOf(r.CARDENDTIME);
      if (d && dir) missingKeys.push(`${d}|${dir}`);
    }
  }
  return { dates: Array.from(new Set(dates)), missingKeys: Array.from(new Set(missingKeys)) };
}
async function fetchAppliedFlowDetail(token, baseUrl, empId, row) {
  const kind = classifyAppliedFlow(row.FLOWID);
  let lastError = null;
  // 已完成/审批中单据先按查看模式读，读不到再按草稿模式（readBackSavedDraftRows 同款）重试
  for (const isView of [1, 0]) {
    try {
      const data = await postEhr(baseUrl, `${OVERTIME_FORMLIST_PREFIX}${row.AUTHKEY}`, token, {
        logic: 0,
        bizData: { WF_ACTIONID: 1, WF_ISVIEW: isView, WF_EMPID: Number(empId) || empId, WF_NODEID: 1 },
        formData: {}
      });
      const detail = extractDetailDates(kind, data);
      if (detail.dates.length > 0 || detail.missingKeys.length > 0) return detail;
      lastError = new Error("明细无日期行");
    } catch (e) { lastError = e; }
  }
  throw lastError || new Error("明细读取失败");
}
// 对区间附近的已申请单据逐张读明细（发起时间在区间起始前 60 天内），控制请求数
async function enrichAppliedFlowDetails(token, baseUrl, empId, rows, rangeStart) {
  const cutoff = rangeStart ? addDaysIso(rangeStart, -180) : "";
  const seen = new Set();
  const targets = [];
  for (const row of rows || []) {
    if (!classifyAppliedFlow(row.FLOWID) || !row.AUTHKEY) continue;
    const key = row.FROMNO || row.ID || row.AUTHKEY;
    if (seen.has(key)) continue;
    seen.add(key);
    const startDate = String(row.STARTTIME || "").slice(0, 10);
    const abstractDates = extractAbstractDates(row.ABSTRACTS);
    const nearRange = !cutoff || startDate >= cutoff || abstractDates.some((d) => d >= cutoff);
    if (nearRange) targets.push(row);
  }
  // 最近发起的优先读明细（本周期单据不会被旧单挤掉），并发限 6
  targets.sort((a, b) => String(b.STARTTIME || "").localeCompare(String(a.STARTTIME || "")));
  const capped = targets.slice(0, 60);
  let succeeded = 0, failed = 0, idx = 0;
  await Promise.all(Array.from({ length: Math.min(6, capped.length) }, async () => {
    while (idx < capped.length) {
      const row = capped[idx++];
      try {
        row._detail = await fetchAppliedFlowDetail(token, baseUrl, empId, row);
        succeeded++;
      } catch {
        row._detailFailed = true;
        failed++;
      }
    }
  }));
  return { attempted: capped.length, succeeded, failed };
}
// 先查流程类型菜单（SW0101），拿到服务端签发的完整行（含 K_PKEYS），再用完整行查单据列表
async function fetchFlowTypeRows(token, baseUrl) {
  const candidates = ["290101", "290102", "290106", "290105"];
  const diag = [];
  for (const fnId of candidates) {
    try {
      const data = await postEhr(baseUrl, `/be/func/glist/mp2bH5VJi5xc1BPOuSecwA.${fnId}`, token, {
        filter: {}, editType: 0,
        form: { appFnKey: "SW0101", appParam: {}, formData: {
          SW0101: { bnparam: {}, fnparam: {}, data: [], old: [] }
        }},
        limit: 100, offset: 0, order: "asc", search: "", searchcols: ""
      });
      const rows = Array.isArray(data?.rows) ? data.rows : [];
      const typeRows = rows.filter((r) => r && (r.TITLE || r.AUTHKEY));
      diag.push(`${fnId}=${rows.length}行`);
      if (typeRows.length > 0) return { rows: typeRows, diag };
    } catch (e) {
      diag.push(`${fnId}=失败`);
    }
  }
  return { rows: [], diag };
}
async function fetchAppliedFlowList(token, baseUrl, listDef, typeDef, empId, typeRow) {
  const pageSize = 100;
  const row = typeRow || {
    AUTHKEY: typeDef.authKey, TITLE: typeDef.title, ID: typeDef.id,
    EMPID: String(empId || ""), PID: "-3", VALID: "1", ISOPEN: "1",
    NEWNUM: "0", INAPPNUM: "0", RETURNNUM: "0", FINISHNUM: "0",
    COLOR: "#FFFFFF", E_EXTATTR: typeDef.extattr
  };
  const fetchPage = (offset) => postEhr(baseUrl, listDef.endpoint, token, {
    filter: {},
    editType: 0,
    form: {
      appFnKey: "SW0104",
      appParam: {},
      formData: {
        SW0104: { bnparam: {}, fnparam: {}, data: [], old: [] },
        SW0101: { bnparam: {}, fnparam: {}, data: [row], old: [] }
      }
    },
    limit: pageSize,
    offset,
    order: "asc",
    search: "",
    searchcols: ""
  });
  const first = await fetchPage(0);
  const rows = Array.isArray(first?.rows) ? [...first.rows] : [];
  const total = Number(first?.total) || rows.length;
  const offsets = [];
  // order=asc 时靠前的是旧单据；超过 500 张取最近 500 张，避免漏掉本周期
  const startOffset = total > 500 ? total - 500 : 0;
  for (let o = startOffset === 0 ? pageSize : startOffset; o < total; o += pageSize) offsets.push(o);
  if (offsets.length > 0) {
    const pages = await Promise.all(offsets.map(fetchPage));
    if (startOffset > 0) rows.length = 0; // 丢弃第一页旧单据，避免与最近 500 张重叠
    for (const p of pages) if (Array.isArray(p?.rows)) rows.push(...p.rows);
  }
  return {
    rows: rows.map((r) => ({ ...r, _statusLabel: listDef.statusLabel })),
    total,
    firstFlowId: rows[0]?.FLOWID || ""
  };
}
// 并行查审批中+已完成；任一失败不抛错，返回 errors 供界面提示
async function fetchAppliedFlows(token, baseUrl = DEFAULT_EHR_BASE_URL, empId) {
  const menu = await fetchFlowTypeRows(token, baseUrl);
  const diag = [`菜单(${menu.diag.join(" ")})`];
  const jobs = [];
  for (const listDef of APPLIED_FLOW_LISTS)
    for (const typeDef of APPLIED_FLOW_TYPES) {
      const typeRow = menu.rows.find((r) => r.AUTHKEY === typeDef.authKey)
        || menu.rows.find((r) => String(r.TITLE || "") === typeDef.title)
        || menu.rows.find((r) => String(r.TITLE || "").includes(typeDef.title.replace("申请", "")))
        || null;
      jobs.push({ listDef, typeDef, typeRow });
    }
  const settled = await Promise.allSettled(
    jobs.map((j) => fetchAppliedFlowList(token, baseUrl, j.listDef, j.typeDef, empId, j.typeRow))
  );
  const rows = [], errors = [];
  settled.forEach((res, i) => {
    const j = jobs[i];
    if (res.status === "fulfilled") {
      rows.push(...res.value.rows);
      diag.push(`${j.typeDef.title}${j.listDef.statusLabel}=${res.value.total}${res.value.firstFlowId ? "(" + res.value.firstFlowId + ")" : ""}`);
    } else {
      errors.push(`${j.typeDef.title}${j.listDef.statusLabel}单据查询失败`);
      diag.push(`${j.typeDef.title}${j.listDef.statusLabel}=失败`);
    }
  });
  return { rows, errors, diag: diag.join("；") };
}

function toEhrDateTime(dtStr) {
  const s = dtStr.trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[T\s](\d{2}:\d{2})(?::(\d{2}))?(?:\.\d{3}[+-]\d{2}:\d{2})?$/);
  if (!m) {
    throw new Error(`\u52A0\u73ED\u65F6\u95F4\u683C\u5F0F\u65E0\u6548\uFF08\u9700\u4E3A YYYY-MM-DD HH:mm\uFF09\uFF1A${dtStr}`);
  }
  return `${m[1]}T${m[2]}:${m[3] ?? "00"}`;
}
function toEhrEndDateTimeWithTz(dtStr) {
  return `${toEhrDateTime(dtStr)}.000+08:00`;
}
async function fetchOvertimeFormInit(token, empId, baseUrl) {
  const data = await postEhr(
    baseUrl,
    `${OVERTIME_FORMLIST_PREFIX}${OVERTIME_FLOW_KEY}`,
    token,
    {
      logic: 0,
      bizData: {
        WF_ACTIONID: 1,
        WF_ISVIEW: 0,
        WF_EMPID: empId,
        WF_NODEID: 1
      },
      formData: {}
    }
  );
  const sw0510Init = data?.SW0510?.formList?.[0]?.formData;
  const sw0511Template = data?.SW0511?.formData;
  const sw0511InitRow = data?.SW0511?.formList?.[0]?.formData?.ROW_VAL ?? sw0511Template;
  if (!sw0510Init || !sw0511Template || !sw0511InitRow) {
    throw new Error("\u672A\u80FD\u4ECE EHR \u83B7\u53D6\u52A0\u73ED\u8868\u5355\u521D\u59CB\u5316\u6570\u636E\uFF08SW0510/SW0511\uFF09\uFF0C\u8BF7\u68C0\u67E5\u767B\u5F55\u72B6\u6001\u3002");
  }
  return { sw0510Init, sw0511Template, sw0511InitRow };
}
async function triggerOvertimeRow(token, baseUrl, empId, sw0510Data, sw0510Old, sw0511InitRow, baseRow, beginIso, endIsoTz) {
  const pRow = `kpkeys@${crypto.randomUUID()}`;
  const triggerPayload = {
    logic: 0,
    bizData: {
      WF_ACTIONID: 1,
      WF_ISVIEW: 0,
      WF_EMPID: empId,
      WF_NODEID: 1
    },
    formData: {
      SW0529: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0530: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0531: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0510: {
        data: [sw0510Data],
        old: [sw0510Old],
        bnparam: {},
        fnparam: {}
      },
      SW0511: {
        data: [
          {
            ...baseRow,
            OVERBEGINTIME: beginIso,
            OVERENDTIME: endIsoTz,
            ERRORINFO: "",
            REASON: ""
          }
        ],
        old: [
          {
            ...sw0511InitRow,
            rowKey: `rowKey@${crypto.randomUUID()}`,
            K_PKEYS: pRow
          }
        ],
        bnparam: {},
        fnparam: {}
      }
    }
  };
  const res = await postEhr(
    baseUrl,
    OVERTIME_TRIGGER_ENDPOINT,
    token,
    triggerPayload
  );
  return res?.data;
}
function buildOvertimeDraftPayload(profile, items, formInit, triggeredMeta) {
  const numericEmpId = Number(profile.empId);
  if (!Number.isFinite(numericEmpId) || numericEmpId <= 0) {
    throw new Error("\u5458\u5DE5 EMPID \u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6\u4E2A\u4EBA\u4FE1\u606F\u540E\u518D\u4FDD\u5B58\u8349\u7A3F\u3002");
  }
  const orgName = (profile.orgPath || profile.orgName || "").replace(/^旺旺集团\//, "");
  const headerPkey = `kpkeys@${crypto.randomUUID()}`;
  const sw0510Base = formInit?.sw0510Init ?? {
    ATTACHMENT: null,
    EMPBAND: null,
    OVERTIMETYPE: null,
    THEME: "\u52A0\u73ED\u7533\u8BF7",
    ORGNAME: orgName,
    WFINSTANCEID: null,
    JOBID: null,
    EMPID: numericEmpId,
    POSTID: null,
    EMPNO: profile.empNo,
    TITLE: profile.name,
    ISTAIWAN: 0,
    ID: null
  };
  const sw0510Data = {
    ...sw0510Base,
    K_PKEYS: headerPkey
  };
  const sw0510Old = {
    ...sw0510Data,
    rowKey: `rowKey@${crypto.randomUUID()}`
  };
  const sw0511Data = [];
  const sw0511Old = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const rowPkey = `kpkeys@${crypto.randomUUID()}`;
    const itemEmpId = Number(item.empId || profile.empId);
    const beginTime = toEhrDateTime(item.overtimeStart);
    const endTime = toEhrEndDateTimeWithTz(item.overtimeEnd);
    const trig = triggeredMeta?.[i];
    const amount = typeof trig?.AMOUNT === "number" && Number.isFinite(trig.AMOUNT) ? trig.AMOUNT : Number(item.overtimeHours);
    const baseRow = i === 0 && formInit?.sw0511InitRow ? formInit.sw0511InitRow : formInit?.sw0511Template ?? {};
    const row = {
      OVERTIMETYPE: null,
      WFINSTANCEID: i === 0 ? null : "",
      K_LOCKED: "",
      ERRORINFO: "",
      CHOICE: null,
      ID: null,
      ...baseRow,
      CSID: typeof trig?.CSID === "number" ? trig.CSID : Number.isFinite(itemEmpId) && itemEmpId > 0 ? itemEmpId : numericEmpId,
      EMPNO: item.empNo || profile.empNo,
      TITLE: trig?.TITLE || item.empName || profile.name,
      OVERBEGINTIME: beginTime,
      OVERENDTIME: endTime,
      AMOUNT: amount,
      REASON: item.reason.trim(),
      K_PKEYS: rowPkey
    };
    if (i > 0) {
      row.WFINSTANCEID = "";
    }
    if (trig?.K_TRIGGS) {
      row.K_TRIGGS = trig.K_TRIGGS;
    }
    if (typeof trig?.ERRORINFO === "string") {
      row.ERRORINFO = trig.ERRORINFO;
    }
    sw0511Data.push(row);
    if (i === 0 && formInit?.sw0511InitRow) {
      sw0511Old.push({
        ...formInit.sw0511InitRow,
        K_PKEYS: rowPkey,
        rowKey: `rowKey@${crypto.randomUUID()}`
      });
    }
  }
  return {
    logic: 0,
    bizData: {
      WF_ACTIONID: 1,
      WF_ISVIEW: 0,
      WF_EMPID: numericEmpId,
      WF_NODEID: 1
    },
    formData: {
      SW0529: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0530: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0531: { data: [], old: [], bnparam: {}, fnparam: {} },
      SW0510: {
        data: [sw0510Data],
        old: [sw0510Old],
        bnparam: {},
        fnparam: {}
      },
      SW0511: {
        data: sw0511Data,
        old: sw0511Old,
        bnparam: {},
        fnparam: {}
      }
    },
    comments: ""
  };
}
async function readBackSavedDraftRows(token, baseUrl, empId, draftAuthKey) {
  if (!draftAuthKey) return [];
  const data = await postEhr(
    baseUrl,
    `${OVERTIME_FORMLIST_PREFIX}${draftAuthKey}`,
    token,
    {
      logic: 0,
      bizData: {
        WF_ACTIONID: 1,
        WF_ISVIEW: 0,
        WF_EMPID: empId,
        WF_NODEID: 1
      },
      formData: {}
    }
  );
  const list = data?.SW0511?.formList ?? [];
  return list.map((entry) => {
    const fd = entry.formData ?? {};
    return {
      empNo: String(fd.EMPNO ?? ""),
      overtimeStart: String(fd.OVERBEGINTIME ?? ""),
      overtimeEnd: String(fd.OVERENDTIME ?? ""),
      amount: Number(fd.AMOUNT ?? 0),
      reason: String(fd.REASON ?? "")
    };
  });
}
async function submitOvertimeDraft(token, items, profile, baseUrl = DEFAULT_EHR_BASE_URL) {
  if (!Array.isArray(items) || items.length === 0) {
    throw new Error("\u8BF7\u81F3\u5C11\u52FE\u9009\u4E00\u6761\u52A0\u73ED\u8BB0\u5F55\u518D\u4FDD\u5B58\u8349\u7A3F\u3002");
  }
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item.overtimeStart || !item.overtimeEnd) {
      throw new Error(`\u7B2C ${i + 1} \u6761\u8BB0\u5F55\uFF08${item.date}\uFF09\u7F3A\u5C11\u52A0\u73ED\u5F00\u59CB\u6216\u7ED3\u675F\u65F6\u95F4\u3002`);
    }
    if (!item.overtimeHours || item.overtimeHours <= 0) {
      throw new Error(`\u7B2C ${i + 1} \u6761\u8BB0\u5F55\uFF08${item.date}\uFF09\u52A0\u73ED\u65F6\u6570\u5FC5\u987B\u5927\u4E8E 0\u3002`);
    }
    if (!item.reason || !item.reason.trim()) {
      throw new Error(`\u7B2C ${i + 1} \u6761\u8BB0\u5F55\uFF08${item.date}\uFF09\u7F3A\u5C11\u5FC5\u586B\u7684\u300C\u52A0\u73ED\u4E8B\u7531\u300D\u3002`);
    }
  }
  const resolvedProfile = profile?.empId && profile?.empNo ? profile : await fetchEmployeeProfile(token, baseUrl);
  const numericEmpId = Number(resolvedProfile.empId);
  if (!Number.isFinite(numericEmpId) || numericEmpId <= 0) {
    throw new Error("\u5458\u5DE5 EMPID \u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6\u4E2A\u4EBA\u4FE1\u606F\u3002");
  }
  const formInit = await fetchOvertimeFormInit(token, numericEmpId, baseUrl);
  const tempHeaderPkey = `kpkeys@${crypto.randomUUID()}`;
  const tempSw0510Data = { ...formInit.sw0510Init, K_PKEYS: tempHeaderPkey };
  const tempSw0510Old = { ...tempSw0510Data, rowKey: `rowKey@${crypto.randomUUID()}` };
  const triggerGroups = /* @__PURE__ */ new Map();
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    const beginIso = toEhrDateTime(item.overtimeStart);
    const endIso = toEhrDateTime(item.overtimeEnd);
    const beginDate = beginIso.slice(0, 10);
    const endDate = endIso.slice(0, 10);
    const daySpan = endDate !== beginDate ? "+1d" : "0d";
    const beginHHMM = beginIso.slice(11, 16);
    const endHHMM = endIso.slice(11, 16);
    const key = `${item.dayCategory}|${item.empNo || resolvedProfile.empNo}|${daySpan}|${beginHHMM}|${endHHMM}`;
    const existing = triggerGroups.get(key);
    if (existing) {
      existing.indices.push(i);
    } else {
      triggerGroups.set(key, { firstIndex: i, item, indices: [i] });
    }
  }
  const triggeredMeta = new Array(items.length);
  const uniqueGroups = Array.from(triggerGroups.values());
  const BATCH_SIZE = 2;
  for (let start = 0; start < uniqueGroups.length; start += BATCH_SIZE) {
    const slice = uniqueGroups.slice(start, start + BATCH_SIZE);
    const results = await Promise.all(
      slice.map((group) => {
        const baseRow = group.firstIndex === 0 ? formInit.sw0511InitRow : formInit.sw0511Template;
        return triggerOvertimeRow(
          token,
          baseUrl,
          numericEmpId,
          tempSw0510Data,
          tempSw0510Old,
          formInit.sw0511InitRow,
          baseRow,
          toEhrDateTime(group.item.overtimeStart),
          toEhrEndDateTimeWithTz(group.item.overtimeEnd)
        );
      })
    );
    for (let offset = 0; offset < results.length; offset++) {
      for (const idx of slice[offset].indices) {
        triggeredMeta[idx] = results[offset];
      }
    }
  }
  const payload = buildOvertimeDraftPayload(resolvedProfile, items, formInit, triggeredMeta);
  const ehrResult = await postEhr(baseUrl, OVERTIME_DRAFT_ENDPOINT, token, payload, {
    maxRetries: 2,
    retryStatuses: /* @__PURE__ */ new Set([522]),
    timeoutMs: 2e4
  });
  const title = ehrResult?.title || "\u64CD\u4F5C\u6210\u529F";
  const draftRef = ehrResult?.message || "";
  const draftAuthKey = draftRef.includes("!") ? draftRef.split("!").pop() || "" : "";
  let savedRows = [];
  if (draftAuthKey) {
    try {
      savedRows = await readBackSavedDraftRows(token, baseUrl, numericEmpId, draftAuthKey);
    } catch {
    }
  }
  const verifiedCount = savedRows.length;
  const totalHours = Number(
    (verifiedCount > 0 ? savedRows.reduce((sum, r) => sum + (Number(r.amount) || 0), 0) : items.reduce((sum, r) => sum + (Number(r.overtimeHours) || 0), 0)).toFixed(2)
  );
  if (draftAuthKey && verifiedCount === 0) {
    throw new Error("EHR \u521B\u5EFA\u4E86\u8349\u7A3F\u4E3B\u5355\u4F46\u660E\u7EC6\u8868\uFF08SW0511\uFF09\u672A\u5199\u5165\u6210\u529F\uFF0C\u8BF7\u68C0\u67E5\u65F6\u95F4\u6BB5\u662F\u5426\u6709\u51B2\u7A81\u540E\u91CD\u8BD5\u3002");
  }
  const message = verifiedCount > 0 ? `\u5DF2\u6210\u529F\u4FDD\u5B58\u5E76\u56DE\u67E5\u786E\u8BA4\uFF1A\u5171 ${verifiedCount} \u6761\u52A0\u73ED\u660E\u7EC6\u5199\u5165 EHR \u8349\u7A3F\u7BB1\uFF08EHR \u6838\u7B97\u5408\u8BA1 ${totalHours} \u5C0F\u65F6\uFF09\u3002` : `\u5DF2\u63D0\u4EA4 ${items.length} \u6761\u52A0\u73ED\u8BB0\u5F55\uFF08\u5408\u8BA1 ${totalHours} \u5C0F\u65F6\uFF09\u5230 EHR \u8349\u7A3F\u7BB1\u3002`;
  return {
    configured: true,
    submittedCount: items.length,
    verifiedCount,
    totalHours,
    title,
    draftRef,
    message,
    savedRows,
    validatedItems: items
  };
}

// ext-src/app.ts
var STORAGE_KEY_REASON = "overtime_helper_default_reason_v2";
var DEFAULT_REASON = "加班";
var EHR_BASE_URL = "https://ehr.want-want.com";
var HOLIDAY_API_URL = "https://api.apisbo.com/holidays/batch";
var state = {
  token: "",
  profile: null,
  mode: "cycle",
  filter: "eligible",
  records: [],
  leaveRecords: [],
  missingRecords: [],
  rangeDescription: "",
  actualDateRange: { start: null, end: null },
  showValidation: false
};
function byId(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing element #${id}`);
  return el;
}
var els = {
  btnRules: byId("btnRules"),
  btnSyncCookieNav: byId("btnSyncCookieNav"),
  btnSwitchAccount: byId("btnSwitchAccount"),
  authView: byId("authView"),
  authForm: byId("authForm"),
  cookieStatusText: byId("cookieStatusText"),
  btnAutoCookie: byId("btnAutoCookie"),
  tokenInput: byId("tokenInput"),
  btnToggleToken: byId("btnToggleToken"),
  tokenDetected: byId("tokenDetected"),
  authError: byId("authError"),
  btnConnect: byId("btnConnect"),
  workspaceView: byId("workspaceView"),
  empAvatar: byId("empAvatar"),
  empName: byId("empName"),
  empNoBadge: byId("empNoBadge"),
  empOrg: byId("empOrg"),
  quotaList: byId("quotaList"),
  metricHours: byId("metricHours"),
  breakdownText: byId("breakdownText"),
  cycleControl: byId("cycleControl"),
  monthControl: byId("monthControl"),
  customControl: byId("customControl"),
  anchorDateInput: byId("anchorDateInput"),
  monthInput: byId("monthInput"),
  startDateInput: byId("startDateInput"),
  endDateInput: byId("endDateInput"),
  btnQueryAttendance: byId("btnQueryAttendance"),
  metricRange: byId("metricRange"),
  workAlert: byId("workAlert"),
  countEligible: byId("countEligible"),
  countAll: byId("countAll"),
  batchReasonInput: byId("batchReasonInput"),
  btnApplyReason: byId("btnApplyReason"),
  btnAddRow: byId("btnAddRow"),
  btnCopyTsv: byId("btnCopyTsv"),
  btnExportCsv: byId("btnExportCsv"),
  tableLoading: byId("tableLoading"),
  tableLoadingText: byId("tableLoadingText"),
  tableWrap: byId("tableWrap"),
  checkAll: byId("checkAll"),
  tableBody: byId("tableBody"),
  footSummary: byId("footSummary"),
  validationHint: byId("validationHint"),
  btnSubmitDraft: byId("btnSubmitDraft"),
  submitCount: byId("submitCount"),
  rulesModal: byId("rulesModal"),
  savingModal: byId("savingModal"),
  savingSummary: byId("savingSummary"),
  savingSteps: byId("savingSteps"),
  savingElapsed: byId("savingElapsed"),
  draftModal: byId("draftModal"),
  draftModalTitle: byId("draftModalTitle"),
  draftModalMessage: byId("draftModalMessage"),
  draftModalActions: byId("draftModalActions"),
  draftModalRef: byId("draftModalRef"),
  draftModalJson: byId("draftModalJson"),
  draftModalSummary: byId("draftModalSummary"),
  leaveCount: byId("leaveCount"),
  leaveSubmitCount: byId("leaveSubmitCount"),
  leaveCheckAll: byId("leaveCheckAll"),
  leaveTableBody: byId("leaveTableBody"),
  btnSubmitLeave: byId("btnSubmitLeave"),
  missingCount: byId("missingCount"),
  missingSubmitCount: byId("missingSubmitCount"),
  missingCheckAll: byId("missingCheckAll"),
  missingTableBody: byId("missingTableBody"),
  metricLeaveHours: byId("metricLeaveHours"),
  leaveBreakdownText: byId("leaveBreakdownText"),
  metricMissingCount: byId("metricMissingCount"),
  missingBreakdownText: byId("missingBreakdownText"),
  leaveSubmitHours: byId("leaveSubmitHours"),
  leaveFootSummary: byId("leaveFootSummary"),
  missingFootSummary: byId("missingFootSummary"),
  btnLeaveAllTiaoxiu: byId("btnLeaveAllTiaoxiu"),
  btnLeaveAllShijia: byId("btnLeaveAllShijia"),
  btnLeaveAllNianjia: byId("btnLeaveAllNianjia"),
  leaveBatchReasonInput: byId("leaveBatchReasonInput"),
  btnLeaveApplyReason: byId("btnLeaveApplyReason"),
  missingBatchReasonInput: byId("missingBatchReasonInput"),
  missingApplyReason: byId("missingApplyReason"),
  btnSubmitMissing: byId("btnSubmitMissing")
};
function getTodayIso() {
  const now = /* @__PURE__ */ new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}
function escapeHtml(str) {
  return String(str ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function appliedBadgeHtml(rec) {
  if (!rec.applied) return "";
  const title = [rec.applied.fromNo, rec.applied.abstract].filter(Boolean).join(" · ");
  return `<span class="applied-tag" title="${escapeHtml(title)}">已申请·${escapeHtml(rec.applied.statusLabel)}</span>`;
}
function parseDateTimeToMinutes(dtStr) {
  const m = String(dtStr || "").trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})$/);
  if (!m) return null;
  return { date: m[1], minutes: Number(m[2]) * 60 + Number(m[3]) };
}
function recalcHoursByRule(dayCategory, startStr, endStr) {
  const s = parseDateTimeToMinutes(startStr);
  const e = parseDateTimeToMinutes(endStr);
  if (!s || !e) return 0;
  const [sy, sm, sd] = s.date.split("-").map(Number);
  const [ey, em, ed] = e.date.split("-").map(Number);
  const dayDiff = Math.round(
    (Date.UTC(ey, em - 1, ed) - Date.UTC(sy, sm - 1, sd)) / (24 * 3600 * 1e3)
  );
  const startMin = s.minutes;
  const endMin = dayDiff * 24 * 60 + e.minutes;
  if (endMin <= startMin) return 0;
  let span = endMin - startMin;
  if (dayCategory !== "workday") {
    const lunchOverlap = Math.max(0, Math.min(endMin, 13 * 60 + 30) - Math.max(startMin, 12 * 60 + 30));
    const dinnerOverlap = Math.max(0, Math.min(endMin, 18 * 60) - Math.max(startMin, 17 * 60 + 30));
    span = Math.max(0, span - lunchOverlap - dinnerOverlap);
  }
  const midnightOverlap = Math.max(0, Math.min(endMin, 24 * 60 + 30) - Math.max(startMin, 24 * 60));
  span = Math.max(0, span - midnightOverlap);
  const hours = Math.floor(span / 30) * 0.5;
  if (dayCategory === "workday" && hours < 1) return 0;
  return hours;
}
async function readEhrCookieToken() {
  if (typeof chrome === "undefined" || !chrome.cookies) {
    return "";
  }
  try {
    const direct = await chrome.cookies.get({
      url: "https://ehr.want-want.com",
      name: "MCHRID"
    });
    if (direct?.value) return decodeURIComponent(direct.value).trim();
    const all = await chrome.cookies.getAll({
      domain: "want-want.com",
      name: "MCHRID"
    });
    const matched = all.find((c) => c.value);
    return matched?.value ? decodeURIComponent(matched.value).trim() : "";
  } catch {
    return "";
  }
}
function showAuthError(msg) {
  if (!msg) {
    els.authError.classList.add("hidden");
    els.authError.textContent = "";
    return;
  }
  els.authError.textContent = msg;
  els.authError.classList.remove("hidden");
}
function showNotice(msg, type = "success") {
  if (!msg) {
    els.workAlert.className = "ledger-notice hidden";
    els.workAlert.textContent = "";
    return;
  }
  els.workAlert.className = `ledger-notice notice-${type}`;
  els.workAlert.textContent = msg;
  els.workAlert.scrollIntoView({ behavior: "smooth", block: "center" });
}
function setStage(stage) {
  const isWorkspace = stage === "workspace";
  els.authView.classList.toggle("hidden", isWorkspace);
  els.workspaceView.classList.toggle("hidden", !isWorkspace);
  els.btnSwitchAccount.classList.toggle("hidden", !isWorkspace);
  els.btnSyncCookieNav.classList.toggle("hidden", !isWorkspace);
}
function renderProfile(profile) {
  els.empAvatar.textContent = (profile.name || "?").slice(-2);
  els.empName.textContent = profile.name || "-";
  els.empNoBadge.textContent = profile.empNo || "-";
  els.empOrg.textContent = [profile.orgPath || profile.orgName, profile.postName].filter(Boolean).join(" / ");
  els.quotaList.innerHTML = (profile.quotas || []).slice(0, 4).map(
    (q) => `<span class="quota-item">${escapeHtml(q.title)}<strong>${escapeHtml(q.amount)}${escapeHtml(q.unit || "")}</strong></span>`
  ).join("");
}
function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  els.cycleControl.classList.toggle("hidden", mode !== "cycle");
  els.monthControl.classList.toggle("hidden", mode !== "month");
  els.customControl.classList.toggle("hidden", mode !== "custom");
}
function getVisibleRecords() {
  if (state.filter === "eligible") {
    return state.records.filter((r) => r.eligible || r.manual);
  }
  return state.records;
}
function updateStats() {
  const selected = state.records.filter((r) => r.selected);
  let total = 0;
  let wd = 0;
  let we = 0;
  let hol = 0;
  let missingReasons = 0;
  for (const r of selected) {
    const h = Number(r.overtimeHours) || 0;
    total += h;
    if (r.dayCategory === "workday") wd += h;
    else if (r.dayCategory === "holiday") hol += h;
    else we += h;
    if (!String(r.reason || "").trim()) missingReasons++;
  }
  const totalFmt = Number(total.toFixed(2));
  els.metricHours.textContent = String(totalFmt);
  els.breakdownText.textContent = `\u5DF2\u9009 ${selected.length} \u6761\uFF08\u5DE5\u4F5C\u65E5 ${wd}h / \u5468\u672B ${we}h / \u8282\u5047\u65E5 ${hol}h\uFF09`;
  els.footSummary.textContent = `\u5DF2\u52FE\u9009 ${selected.length} \u6761\uFF0C\u5408\u8BA1 ${totalFmt} \u5C0F\u65F6`;
  els.submitCount.textContent = String(selected.length);
  els.countEligible.textContent = String(
    state.records.filter((r) => r.eligible || r.manual).length
  );
  els.countAll.textContent = String(state.records.length);
  if (selected.length > 0 && missingReasons > 0) {
    els.validationHint.textContent = `\u8FD8\u6709 ${missingReasons} \u6761\u672A\u586B\u52A0\u73ED\u4E8B\u7531`;
    els.validationHint.classList.remove("hidden");
  } else {
    els.validationHint.classList.add("hidden");
  }
  const vis = getVisibleRecords().filter((r) => !r.applied);
  els.checkAll.checked = vis.length > 0 && vis.every((r) => r.selected);
}
function tagClass(rec) {
  if (rec.dayCategory === "holiday") return "tag-holiday";
  if (rec.dayCategory === "weekend") return "tag-weekend";
  if (rec.dayLabel && rec.dayLabel.includes("\u8C03\u4F11")) return "tag-adjust";
  return "tag-workday";
}
function getWeekdayLabel(isoDate) {
  const m = String(isoDate || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "";
  const names = ["\u5468\u65E5", "\u5468\u4E00", "\u5468\u4E8C", "\u5468\u4E09", "\u5468\u56DB", "\u5468\u4E94", "\u5468\u516D"];
  const dow = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return names[dow] || "";
}
function shortDayTag(rec) {
  if (rec.manual) return "\u5DE5\u4F5C\u65E5";
  if (rec.dayCategory === "holiday") return "\u8282\u5047\u65E5";
  if (rec.dayCategory === "weekend") return "\u5468\u672B";
  if (rec.dayLabel && rec.dayLabel.includes("\u8C03\u4F11")) return "\u8C03\u4F11\u73ED";
  return "\u5DE5\u4F5C\u65E5";
}
function renderTable() {
  const visible = getVisibleRecords();
  if (visible.length === 0) {
    els.tableBody.innerHTML = `
      <tr>
        <td colspan="10" class="empty-cell">
          \u5F53\u524D\u7B5B\u9009\u4E0B\u6682\u65E0\u52A0\u73ED\u8BB0\u5F55\u3002\u53EF\u5207\u5230\u300C\u5168\u90E8\u6253\u5361\u65E5\u300D\u6838\u5BF9\u539F\u59CB\u6253\u5361\uFF0C\u6216\u70B9\u51FB\u300C\u65B0\u589E\u884C\u300D\u624B\u52A8\u5F55\u5165\u3002
        </td>
      </tr>
    `;
    updateStats();
    return;
  }
  const shortPunch = (p) => {
    if (!p) return "";
    if (p.startsWith("\u6B21\u65E5")) return `\u6B21\u65E5${p.slice(2, 7)}`;
    return p.slice(0, 5);
  };
  els.tableBody.innerHTML = visible.map((r) => {
    const punchText = r.punches && r.punches.length > 0 ? `${shortPunch(r.firstPunch)}\u2013${shortPunch(r.lastPunch)}` : "\u624B\u52A8\u884C";
    const punchTitle = r.punches && r.punches.length > 0 ? `\u5F53\u5929\u6253\u5361\uFF1A${r.punches.join(" / ")}` : "";
    const reasonInvalid = state.showValidation && r.selected && !String(r.reason || "").trim();
    const wdText = getWeekdayLabel(r.date);
    const isWeekendDow = wdText === "\u5468\u516D" || wdText === "\u5468\u65E5";
    const rowClasses = [
      r.eligible || r.manual ? "" : "row-dim",
      r.applied ? "row-applied" : "",
      r.dayCategory === "weekend" ? "row-weekend" : "",
      r.dayCategory === "holiday" ? "row-holiday" : ""
    ].filter(Boolean).join(" ");
    return `
        <tr data-id="${escapeHtml(r.id)}" class="${rowClasses}">
          <td class="c-check">
            <input type="checkbox" class="row-check" ${r.selected ? "checked" : ""} />
          </td>
          <td class="c-date">
            <div class="date-line">
              <span class="date-iso">${escapeHtml(r.date)}</span>
              <span class="date-wk ${isWeekendDow ? "date-wk-end" : ""}">${escapeHtml(wdText)}</span>
              <span class="day-tag ${tagClass(r)}" title="${escapeHtml(r.dayLabel)}">${escapeHtml(shortDayTag(r))}</span>${appliedBadgeHtml(r)}
            </div>
          </td>
          <td class="c-emp"><span class="mono-text">${escapeHtml(r.empDisplay)}</span></td>
          <td class="c-name">${escapeHtml(r.empName)}</td>
          <td class="c-punch"><span class="mono-text" title="${escapeHtml(punchTitle)}">${escapeHtml(punchText)}</span></td>
          <td class="c-dt">
            <input type="text" class="cell-edit input-start" value="${escapeHtml(r.overtimeStart)}" placeholder="YYYY-MM-DD HH:mm" />
          </td>
          <td class="c-dt">
            <input type="text" class="cell-edit input-end" value="${escapeHtml(r.overtimeEnd)}" placeholder="YYYY-MM-DD HH:mm" />
          </td>
          <td class="c-hours">
            <input type="number" step="0.5" min="0" max="24" class="cell-edit hours-edit input-hours" value="${escapeHtml(r.overtimeHours)}" />
          </td>
          <td class="c-reason">
            <input type="text" class="reason-edit input-reason ${reasonInvalid ? "invalid" : ""}" value="${escapeHtml(r.reason)}" placeholder="\u8BF7\u8F93\u5165\u52A0\u73ED\u4E8B\u7531" />
          </td>
          <td class="c-del">
            <button type="button" class="del-btn" title="\u5220\u9664\u6B64\u884C">\u5220\u9664</button>
          </td>
        </tr>
      `;
  }).join("");
  updateStats();
}
async function connectAndFetchProfile(rawInput, sourceLabel) {
  const token = normalizeMchrToken(rawInput ?? els.tokenInput.value);
  if (!token) {
    showAuthError("\u672A\u8BFB\u53D6\u5230\u6709\u6548 MCHR Token\uFF0C\u8BF7\u5148\u767B\u5F55 ehr.want-want.com \u6216\u624B\u52A8\u7C98\u8D34 Token\u3002");
    return;
  }
  els.tokenInput.value = token;
  showAuthError("");
  els.btnConnect.disabled = true;
  els.btnAutoCookie.disabled = true;
  els.btnAutoCookie.textContent = "\u6B63\u5728\u9A8C\u8BC1\u8EAB\u4EFD...";
  try {
    const profile = await fetchEmployeeProfile(token, EHR_BASE_URL);
    state.token = token;
    state.profile = profile;
    renderProfile(profile);
    setStage("workspace");
    await fetchAttendanceData(sourceLabel);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    setStage("auth");
    showAuthError(msg);
  } finally {
    els.btnConnect.disabled = false;
    els.btnAutoCookie.disabled = false;
    els.btnAutoCookie.textContent = "\u81EA\u52A8\u8BFB\u53D6 EHR \u767B\u5F55\u6001";
  }
}
async function tryAutoConnectFromCookie(silentIfMissing = false) {
  els.cookieStatusText.textContent = "\u6B63\u5728\u8BFB\u53D6\u5F53\u524D\u6D4F\u89C8\u5668 ehr.want-want.com \u767B\u5F55\u6001...";
  const cookieToken = await readEhrCookieToken();
  if (!cookieToken) {
    els.cookieStatusText.textContent = "\u672A\u68C0\u6D4B\u5230\u5DF2\u767B\u5F55\u7684 EHR Cookie\u3002\u8BF7\u5148\u70B9\u53F3\u4FA7\u300C\u53BB\u767B\u5F55 EHR\u300D\uFF0C\u767B\u5F55\u5B8C\u6210\u540E\u518D\u70B9\u300C\u81EA\u52A8\u8BFB\u53D6 EHR \u767B\u5F55\u6001\u300D\u3002";
    if (!silentIfMissing) {
      showAuthError("\u5F53\u524D\u6D4F\u89C8\u5668\u5C1A\u672A\u767B\u5F55 ehr.want-want.com\uFF08\u672A\u627E\u5230 MCHRID Cookie\uFF09\u3002");
    }
    return;
  }
  els.cookieStatusText.textContent = "\u5DF2\u81EA\u52A8\u68C0\u6D4B\u5230 EHR \u767B\u5F55\u6001\uFF0C\u6B63\u5728\u9A8C\u8BC1\u4E2A\u4EBA\u4FE1\u606F...";
  await connectAndFetchProfile(cookieToken, "\u5DF2\u81EA\u52A8\u8BFB\u53D6\u6D4F\u89C8\u5668 EHR \u767B\u5F55\u6001");
}
async function fetchAttendanceData(prefixMsg) {
  if (!state.token || !state.profile) {
    setStage("auth");
    return;
  }
  showNotice("");
  els.btnQueryAttendance.disabled = true;
  els.btnQueryAttendance.textContent = "\u83B7\u53D6\u4E2D...";
  els.tableLoadingText.textContent = `已加载 ${state.profile.name}（${state.profile.empNo}）的个人信息，正在直连 EHR 获取打卡、节假日与已申请单据...`;
  els.tableLoading.classList.remove("hidden");
  els.tableWrap.classList.add("hidden");
  try {
    const defaultReason = (els.batchReasonInput.value || localStorage.getItem(STORAGE_KEY_REASON) || "").trim() || DEFAULT_REASON;
    const appliedPromise = fetchAppliedFlows(state.token, EHR_BASE_URL, state.profile.empId);
    const attendance = await fetchAttendancePunches(
      state.token,
      {
        mode: state.mode,
        anchorDate: els.anchorDateInput.value,
        month: els.monthInput.value,
        startDate: els.startDateInput.value,
        endDate: els.endDateInput.value
      },
      EHR_BASE_URL
    );
    const rangeStart = attendance.actualDateRange?.start;
    const rangeEnd = attendance.actualDateRange?.end;
    const allRangeDates = [];
    if (rangeStart && rangeEnd) {
      for (let d = rangeStart; d <= rangeEnd; d = addDaysIso(d, 1)) allRangeDates.push(d);
    }
    const uniqueDates = Array.from(new Set([...attendance.punches.map((p) => p.CARDDATE), ...allRangeDates]));
    const { map: holidayMap, warning: holidayWarning } = await fetchHolidayMap(
      uniqueDates,
      HOLIDAY_API_URL
    );
    const records = buildOvertimeRecords(
      attendance.punches,
      holidayMap,
      state.profile,
      defaultReason,
      attendance.filterEnd
    );
    state.records = records;
    const lm = buildLeaveAndMissingRecords(attendance.punches, holidayMap, state.profile, rangeStart, rangeEnd);
    state.leaveRecords = lm.leave;
    state.missingRecords = lm.missing;
    const applied = await appliedPromise;
    const detailStats = await enrichAppliedFlowDetails(state.token, EHR_BASE_URL, state.profile.empId, applied.rows, rangeStart);
    const parsedApplied = parseAppliedFlowRows(applied.rows, rangeStart);
    const appliedCount = applyAppliedMarks(state.records, state.leaveRecords, state.missingRecords, parsedApplied);
    renderLeaveMissing();
    state.showValidation = false;
    state.rangeDescription = attendance.rangeDescription;
    state.actualDateRange = attendance.actualDateRange;
    els.metricRange.textContent = attendance.actualDateRange.start && attendance.actualDateRange.end ? `${attendance.actualDateRange.start} \u81F3 ${attendance.actualDateRange.end}` : attendance.rangeDescription;
    renderTable();
    const eligible = records.filter((r) => r.eligible);
    const totalHours = Number(eligible.reduce((s, r) => s + r.overtimeHours, 0).toFixed(2));
    const appliedNotes = [`已申请单据查询：共返回 ${applied.rows.length} 张，标记 ${appliedCount} 条，明细读取 ${detailStats.succeeded} 张${detailStats.failed > 0 ? `（${detailStats.failed} 张明细读取失败，已按摘要匹配）` : ""}`];
    if (appliedCount > 0) appliedNotes.push(`已标记 ${appliedCount} 条已申请（审批中/已完成）并默认取消勾选，如需补申请可手动重新勾选`);
    if (parsedApplied.unmatched > 0) appliedNotes.push(`有 ${parsedApplied.unmatched} 张已申请单据未能自动匹配，请人工核对`);
    if (applied.errors.length > 0) appliedNotes.push(`${applied.errors.join("、")}，已申请标记可能不完整，请人工核对`);
    const appliedWarn = parsedApplied.unmatched > 0 || applied.errors.length > 0;
    if (records.length === 0) {
      showNotice(["所选时间范围内没有打卡记录，请调整周期或日期重新获取。", holidayWarning, ...appliedNotes].filter(Boolean).join(" "), "warning");
    } else {
      const lead = prefixMsg ? `${prefixMsg} · ` : "";
      showNotice(
        [`${lead}已获取 ${records.length} 个打卡日，按规则核算 ${eligible.length} 条有效加班（合计 ${totalHours} 小时）。`, holidayWarning, ...appliedNotes].filter(Boolean).join(" "),
        holidayWarning || appliedWarn ? "warning" : "success"
      );
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    showNotice(msg, "error");
    if (msg.includes("Token \u5DF2\u5931\u6548")) {
      setStage("auth");
      showAuthError(`${msg} \u8BF7\u5728 EHR \u9875\u9762\u5237\u65B0\u767B\u5F55\u540E\u70B9\u300C\u81EA\u52A8\u8BFB\u53D6 EHR \u767B\u5F55\u6001\u300D\u3002`);
    }
  } finally {
    els.btnQueryAttendance.disabled = false;
    els.btnQueryAttendance.textContent = "\u83B7\u53D6\u6253\u5361\u8BB0\u5F55";
    els.tableLoading.classList.add("hidden");
    els.tableWrap.classList.remove("hidden");
  }
}
function startSavingProgress(count, totalHours) {
  els.savingSummary.textContent = `\u6B63\u5728\u4FDD\u5B58 ${count} \u6761\u52A0\u73ED\u8BB0\u5F55\uFF08\u5408\u8BA1 ${totalHours} \u5C0F\u65F6\uFF09\u5230 EHR \u8349\u7A3F\u7BB1...`;
  els.savingElapsed.textContent = "\u5DF2\u7B49\u5F85 0 \u79D2";
  const stepItems = Array.from(els.savingSteps.querySelectorAll("li"));
  const applyStep = (activeIdx) => {
    stepItems.forEach((li, i) => {
      li.classList.toggle("done", i < activeIdx);
      li.classList.toggle("active", i === activeIdx);
    });
  };
  applyStep(0);
  openModal(els.savingModal);
  const startedAt = Date.now();
  const timerId = window.setInterval(() => {
    const sec = Math.floor((Date.now() - startedAt) / 1e3);
    els.savingElapsed.textContent = `\u5DF2\u7B49\u5F85 ${sec} \u79D2`;
    if (sec >= 5) applyStep(3);
    else if (sec >= 3) applyStep(2);
    else if (sec >= 1) applyStep(1);
  }, 400);
  return () => {
    window.clearInterval(timerId);
    els.savingModal.classList.add("hidden");
    els.savingModal.setAttribute("aria-hidden", "true");
  };
}
async function submitDraft() {
  const selected = state.records.filter((r) => r.selected);
  if (selected.length === 0) {
    showNotice("\u8BF7\u81F3\u5C11\u52FE\u9009\u4E00\u6761\u52A0\u73ED\u8BB0\u5F55\u540E\u518D\u63D0\u4EA4\u8349\u7A3F\u3002", "warning");
    return;
  }
  const missingReason = selected.filter((r) => !String(r.reason || "").trim());
  if (missingReason.length > 0) {
    state.showValidation = true;
    renderTable();
    showNotice(`\u8FD8\u6709 ${missingReason.length} \u6761\u5DF2\u52FE\u9009\u8BB0\u5F55\u672A\u586B\u300C\u52A0\u73ED\u4E8B\u7531\u300D\uFF0C\u53EF\u4F7F\u7528\u4E0A\u65B9\u6279\u91CF\u586B\u5165\u3002`, "error");
    const firstInvalid = els.tableBody.querySelector(".reason-edit.invalid");
    if (firstInvalid) firstInvalid.focus();
    return;
  }
  const totalHours = Number(
    selected.reduce((sum, r) => sum + (Number(r.overtimeHours) || 0), 0).toFixed(2)
  );
  els.btnSubmitDraft.disabled = true;
  const origBtnHtml = els.btnSubmitDraft.innerHTML;
  els.btnSubmitDraft.textContent = "\u6B63\u5728\u4FDD\u5B58\u5230 EHR \u8349\u7A3F...";
  const stopProgress = startSavingProgress(selected.length, totalHours);
  try {
    const res = await submitOvertimeDraft(
      state.token,
      selected.map((r) => ({
        date: r.date,
        dayCategory: r.dayCategory,
        empId: r.empId,
        empNo: r.empNo,
        empDisplay: r.empDisplay,
        empName: r.empName,
        overtimeStart: r.overtimeStart,
        overtimeEnd: r.overtimeEnd,
        overtimeHours: Number(r.overtimeHours),
        reason: r.reason.trim()
      })),
      state.profile ?? void 0,
      EHR_BASE_URL
    );
    stopProgress();
    els.draftModalTitle.textContent = `\u4FDD\u5B58\u6210\u529F \xB7 ${res.title || "\u64CD\u4F5C\u6210\u529F"}`;
    els.draftModalMessage.textContent = res.message;
    if (els.draftModalSummary) els.draftModalSummary.textContent = "本次保存的加班明细";
    els.draftModalActions.classList.remove("hidden");
    els.draftModalRef.textContent = res.draftRef ? `\u5355\u636E\u6807\u8BC6\uFF1A${res.draftRef}` : "";
    showNotice(res.message, "success");
    els.draftModalJson.textContent = JSON.stringify(
      res.savedRows.length > 0 ? res.savedRows : res.validatedItems,
      null,
      2
    );
    openModal(els.draftModal);
  } catch (err) {
    stopProgress();
    showNotice(err instanceof Error ? err.message : String(err), "error");
  } finally {
    stopProgress();
    els.btnSubmitDraft.disabled = false;
    els.btnSubmitDraft.innerHTML = origBtnHtml;
    updateStats();
  }
}
function exportCsv() {
  const selected = state.records.filter((r) => r.selected);
  const rows = selected.length > 0 ? selected : getVisibleRecords();
  if (rows.length === 0) return;
  const headers = ["\u65E5\u671F-\u7C7B\u578B", "\u5DE5\u53F7", "\u59D3\u540D", "\u52A0\u73ED\u5F00\u59CB\u65F6\u95F4", "\u52A0\u73ED\u7ED3\u675F\u65F6\u95F4", "\u52A0\u73ED\u65F6\u6570", "\u52A0\u73ED\u4E8B\u7531"];
  const esc = (v) => `"${String(v ?? "").replaceAll('"', '""')}"`;
  const lines = [
    headers.map(esc).join(","),
    ...rows.map(
      (r) => [r.dateWithType, r.empDisplay, r.empName, r.overtimeStart, r.overtimeEnd, r.overtimeHours, r.reason].map(esc).join(",")
    )
  ];
  const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `overtime-${getTodayIso()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}
async function copyTsv() {
  const selected = state.records.filter((r) => r.selected);
  const rows = selected.length > 0 ? selected : getVisibleRecords();
  if (rows.length === 0) return;
  const lines = [
    ["\u65E5\u671F-\u7C7B\u578B", "\u5DE5\u53F7", "\u59D3\u540D", "\u52A0\u73ED\u5F00\u59CB\u65F6\u95F4", "\u52A0\u73ED\u7ED3\u675F\u65F6\u95F4", "\u52A0\u73ED\u65F6\u6570", "\u52A0\u73ED\u4E8B\u7531"].join("	"),
    ...rows.map(
      (r) => [r.dateWithType, r.empDisplay, r.empName, r.overtimeStart, r.overtimeEnd, r.overtimeHours, r.reason].join("	")
    )
  ];
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    showNotice(`\u5DF2\u590D\u5236 ${rows.length} \u6761\u8BB0\u5F55\u5230\u526A\u8D34\u677F\u3002`, "success");
  } catch {
    showNotice("\u6D4F\u89C8\u5668\u672A\u5141\u8BB8\u5199\u5165\u526A\u8D34\u677F\uFF0C\u8BF7\u4F7F\u7528\u300C\u5BFC\u51FA CSV\u300D\u3002", "warning");
  }
}
function addManualRow() {
  const today = getTodayIso();
  const profile = state.profile || { empId: "", empNo: "", name: "", empDisplay: "" };
  const wdLabel = getWeekdayLabel(today);
  state.records.unshift({
    id: `manual_${Date.now()}`,
    date: today,
    dayCategory: "workday",
    dayLabel: `\u5DE5\u4F5C\u65E5\uFF08${wdLabel}\uFF09`,
    dateWithType: `${today}\uFF08${wdLabel}\uFF09- \u5DE5\u4F5C\u65E5`,
    empId: profile.empId,
    empNo: profile.empNo,
    empDisplay: profile.empDisplay,
    empName: profile.name,
    punches: [],
    firstPunch: "",
    lastPunch: "",
    overtimeStart: `${today} 18:00`,
    overtimeEnd: `${today} 19:00`,
    overtimeHours: 1,
    lunchDeductedMinutes: 0,
    reason: els.batchReasonInput.value.trim() || DEFAULT_REASON,
    eligible: true,
    selected: true,
    manual: true
  });
  renderTable();
}
function openModal(el) {
  el.classList.remove("hidden");
  el.setAttribute("aria-hidden", "false");
}
function closeModals() {
  for (const m of [els.rulesModal, els.draftModal]) {
    m.classList.add("hidden");
    m.setAttribute("aria-hidden", "true");
  }
}

// ===== 迟到调休请假 + 未打卡 =====
function buildLeaveAndMissingRecords(punches, holidayMap, profile, rangeStart, rangeEnd) {
  const leave = [];
  const missing = [];
  if (!rangeStart || !rangeEnd) return { leave, missing };
  const byDate = new Map();
  for (const row of punches) {
    if (!row.CARDDATE || !row.CARDTIME) continue;
    const t = row.CARDTIME.trim();
    if (parseTimeToMinutes(t) < 4 * 60) continue; // 次日凌晨打卡归前一天，不算当天早卡
    const list = byDate.get(row.CARDDATE) ?? [];
    list.push(t);
    byDate.set(row.CARDDATE, list);
  }
  const today = getTodayShanghai();
  const end = rangeEnd < today ? rangeEnd : today;
  for (let date = rangeStart; date <= end; date = addDaysIso(date, 1)) {
    const info = holidayMap.get(date) ?? buildFallbackHolidayInfo(date);
    if (info.dayCategory !== "workday") continue;
    const times = Array.from(new Set(byDate.get(date) ?? [])).sort();
    const mins = times.map(parseTimeToMinutes);
    const morning = mins.find((m) => m < 12 * 60);
    const evening = [...mins].reverse().find((m) => m >= 12 * 60);
    const punchText = times.length ? times.map((t) => t.slice(0, 5)).join(" / ") : "无打卡";
    if (morning !== undefined && morning > 8 * 60 + 30) {
      const endMin = Math.min(Math.ceil(morning / 30) * 30, 17 * 60 + 30);
      if (endMin > 8 * 60 + 30) {
        leave.push({
          id: "leave_" + date, date, firstPunch: times[mins.indexOf(morning)].slice(0, 5),
          start: date + " 08:30", end: date + " " + formatMinutesToHHMM(endMin),
          hours: (endMin - (8 * 60 + 30)) / 60, reason: "调休", leaveType: 0, selected: true
        });
      }
    }
    if (morning === undefined) {
      missing.push({ id: "miss_am_" + date, date, cardType: "cardXType1", cardLabel: "上班（早卡）",
        punchText, start: date + " 08:30", end: date + " 17:30", reason: "漏打卡", selected: true });
    }
    if (evening === undefined) {
      missing.push({ id: "miss_pm_" + date, date, cardType: "cardXType2", cardLabel: "下班（晚卡）",
        punchText, start: date + " 08:30", end: date + " 17:30", reason: "漏打卡", selected: true });
    }
  }
  return { leave, missing };
}

function updateLeaveMissingTotals() {
  const L = state.leaveRecords, M = state.missingRecords;
  const selL = L.filter((r) => r.selected), selM = M.filter((r) => r.selected);
  const leaveHours = Number(selL.reduce((s, r) => s + Number(r.hours || 0), 0).toFixed(2));
  const am = selM.filter((r) => r.cardType === "cardXType1").length;
  const pm = selM.length - am;
  els.leaveSubmitCount.textContent = String(selL.length);
  els.missingSubmitCount.textContent = String(selM.length);
  if (els.metricLeaveHours) els.metricLeaveHours.textContent = String(leaveHours);
  if (els.leaveBreakdownText) els.leaveBreakdownText.textContent = `已选 ${selL.length} 条`;
  if (els.metricMissingCount) els.metricMissingCount.textContent = String(selM.length);
  if (els.missingBreakdownText) els.missingBreakdownText.textContent = `上班 ${am} · 下班 ${pm}`;
  if (els.leaveSubmitHours) els.leaveSubmitHours.textContent = String(leaveHours);
  if (els.leaveFootSummary) els.leaveFootSummary.textContent = `已勾选 ${selL.length} 条，合计 ${leaveHours} 小时`;
  if (els.missingFootSummary) els.missingFootSummary.textContent = `已勾选 ${selM.length} 次（上班 ${am} · 下班 ${pm}）`;
}
function renderLeaveMissing() {
  const L = state.leaveRecords, M = state.missingRecords;
  els.leaveCount.textContent = String(L.length);
  els.missingCount.textContent = String(M.length);
  updateLeaveMissingTotals();
  const freeL = L.filter((r) => !r.applied), freeM = M.filter((r) => !r.applied);
  els.leaveCheckAll.checked = freeL.length > 0 && freeL.every((r) => r.selected);
  els.missingCheckAll.checked = freeM.length > 0 && freeM.every((r) => r.selected);
  els.leaveTableBody.innerHTML = L.length ? L.map((r) => `<tr data-id="${r.id}" class="${r.applied ? "row-applied" : ""}">
    <td class="c-check"><input type="checkbox" class="lm-check" data-kind="leave" ${r.selected ? "checked" : ""} /></td>
    <td class="c-date"><span class="date-iso">${r.date}</span> <span class="date-wk">${getWeekdayLabel(r.date)}</span>${appliedBadgeHtml(r)}</td>
    <td><select class="cell-edit lm-leavetype" data-kind="leave">${LEAVE_TYPES.map((t,i)=>`<option value="${i}" ${ (r.leaveType||0)===i ? "selected":""}>${t.label}</option>`).join("")}</select></td>
    <td class="c-punch"><span class="mono-text">${r.firstPunch}</span></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-start" data-kind="leave" value="${r.start}" /></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-end" data-kind="leave" value="${r.end}" /></td>
    <td class="c-hours"><input type="number" step="0.5" min="0" class="cell-edit hours-edit lm-hours" data-kind="leave" value="${r.hours}" /></td>
    <td class="c-reason"><input type="text" class="reason-edit lm-reason" data-kind="leave" value="${escapeHtml(r.reason)}" /></td></tr>`).join("")
    : `<tr><td colspan="8" class="empty-cell">当前区间无迟到请假记录。</td></tr>`;
  els.missingTableBody.innerHTML = M.length ? M.map((r) => `<tr data-id="${r.id}" class="${r.applied ? "row-applied" : ""}">
    <td class="c-check"><input type="checkbox" class="lm-check" data-kind="missing" ${r.selected ? "checked" : ""} /></td>
    <td class="c-date"><span class="date-iso">${r.date}</span> <span class="date-wk">${getWeekdayLabel(r.date)}</span>${appliedBadgeHtml(r)}</td>
    <td>${r.cardLabel}</td>
    <td class="c-punch"><span class="mono-text">${escapeHtml(r.punchText)}</span></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-start" data-kind="missing" value="${r.start}" /></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-end" data-kind="missing" value="${r.end}" /></td>
    <td class="c-reason"><input type="text" class="reason-edit lm-reason" data-kind="missing" value="${escapeHtml(r.reason)}" /></td></tr>`).join("")
    : `<tr><td colspan="7" class="empty-cell">当前区间无未打卡记录。</td></tr>`;
}
async function fetchFlowFormInit(token, flowKey, empId, baseUrl) {
  return postEhr(baseUrl, `${OVERTIME_FORMLIST_PREFIX}${flowKey}`, token, {
    logic: 0,
    bizData: { WF_ACTIONID: 1, WF_ISVIEW: 0, WF_EMPID: empId, WF_NODEID: 1 },
    formData: {}
  });
}
function sectionOf(init, sec, rows) {
  const initRow = init?.[sec]?.formList?.[0]?.formData ?? {};
  const template = init?.[sec]?.formData ?? {};
  const base = { ...(template || {}), ...(initRow.ROW_VAL ?? initRow) };
  delete base.ROW_VAL;
  const data = rows.map((over) => ({ ...base, ...over, K_PKEYS: `kpkeys@${crypto.randomUUID()}` }));
  const old = data.map((d) => ({ ...base, K_PKEYS: d.K_PKEYS, rowKey: `rowKey@${crypto.randomUUID()}` }));
  return { data, old, bnparam: {}, fnparam: {} };
}
async function saveFlowDraft(token, flowKey, empId, formData, baseUrl) {
  const res = await postEhr(baseUrl, `/be/flow/draft/${flowKey}`, token, {
    logic: 0,
    bizData: { WF_ACTIONID: 1, WF_ISVIEW: 0, WF_EMPID: empId, WF_NODEID: 1 },
    formData, comments: ""
  }, { maxRetries: 2, retryStatuses: new Set([522]), timeoutMs: 2e4 });
  const ref = res?.message || "";
  const authKey = ref.includes("!") ? ref.split("!").pop() || "" : "";
  let saved = null;
  if (authKey) { try { saved = await fetchFlowFormInit(token, authKey, empId, baseUrl); } catch {} }
  return { title: res?.title || "操作成功", ref, saved };
}
async function submitLeaveDraft() {
  const selected = state.leaveRecords.filter((r) => r.selected);
  if (!selected.length) { showNotice("请至少勾选一条迟到请假记录。", "warning"); return; }
  const empId = Number(state.profile.empId);
  els.btnSubmitLeave.disabled = true;
  const origText = els.btnSubmitLeave.innerHTML;
  els.btnSubmitLeave.textContent = "正在保存请假草稿...";
  showNotice(`正在保存 ${selected.length} 条请假到 EHR 草稿，请稍候...`, "warning");
  try {
    const init = await fetchFlowFormInit(state.token, LEAVE_FLOW_KEY, empId, EHR_BASE_URL);
    resolveLeaveTypeIds(init);
    const unknown = selected.find((r) => !LEAVE_TYPES[r.leaveType||0].id);
    if (unknown) throw new Error(`未能从 EHR 请假表单初始化中解析假别「${LEAVE_TYPES[unknown.leaveType||0].label}」的编码（LEAVEID），已中止存草稿。请先改回调休/事假，或在 EHR 手动建一条年假草稿后把表单数据发维护者补编码。`);
    // 逐条触发核验，带回服务端计算的 AMOUNT/UNIT/K_TRIGGS 等字段
    const rows = [];
    for (const r of selected) {
      const header = sectionOf(init, "SW0512", [{}]);
      const initRow = init?.SW0513?.formList?.[0]?.formData?.ROW_VAL ?? init?.SW0513?.formData ?? {};
      const pRow = `kpkeys@${crypto.randomUUID()}`;
      const detail = {
        data: [{ ...initRow,
          BEGINTIME: toEhrDateTime(r.start), ENDTIME: toEhrDateTime(r.end),
          LEAVEID: LEAVE_TYPES[r.leaveType||0].id, LEAVEID_TRANSFER: LEAVE_TYPES[r.leaveType||0].id,
          UNIT: "D0006", AMOUNT: Number(r.hours), REASON: r.reason || "调休",
          EMPNO: state.profile.empNo, EMPIDS: empId, TITLE: state.profile.name, ERRORMSG: ""
        }],
        old: [{ ...initRow, K_PKEYS: pRow, rowKey: `rowKey@${crypto.randomUUID()}` }],
        bnparam: {}, fnparam: {}
      };
      let trigRow = null;
      for (const ctrl of ["SW0513.1.LEAVEID", "SW0513.1.BEGINTIME", "SW0513.1.ENDTIME"]) {
        const res = await postEhr(EHR_BASE_URL,
          `/be/flowform/ctrltrigger/${LEAVE_FLOW_KEY}?ctrlkey=${ctrl}`, state.token, {
            logic: 0,
            bizData: { WF_ACTIONID: 1, WF_ISVIEW: 0, WF_EMPID: empId, WF_NODEID: 1 },
            formData: { SW0512: header, SW0513: detail }
          });
        const trig = res?.data ?? {};
        trigRow = trig?.SW0513?.data?.[0] ?? trig?.SW0513?.formList?.[0]?.formData?.ROW_VAL ?? trig;
        if (trigRow && typeof trigRow === "object") {
          detail.data[0] = { ...detail.data[0], ...Object.fromEntries(Object.entries(trigRow).filter(([,v]) => v !== null && v !== undefined)) };
        }
        if (typeof trigRow?.AMOUNT === "number" && trigRow.AMOUNT > 0) break;
      }
      const amount = typeof trigRow?.AMOUNT === "number" && trigRow.AMOUNT > 0 ? trigRow.AMOUNT : null;
      if (!amount) {
        throw new Error(`请假触发核验未返回时数（${r.date} ${r.start.slice(11)}-${r.end.slice(11)}），已中止存草稿。触发返回字段：${Object.keys(trigRow || {}).join(",") || "无"}；AMOUNT=${JSON.stringify(trigRow?.AMOUNT ?? null)} UNIT=${JSON.stringify(trigRow?.UNIT ?? null)} ERRORMSG=${JSON.stringify(trigRow?.ERRORMSG ?? trigRow?.ERRORINFO ?? null)}`);
      }
      const row = {
        ...(trigRow && typeof trigRow === "object" ? trigRow : {}),
        BEGINTIME: toEhrDateTime(r.start), ENDTIME: toEhrDateTime(r.end),
        LEAVEID: LEAVE_TYPES[r.leaveType||0].id, LEAVEID_TRANSFER: LEAVE_TYPES[r.leaveType||0].id,
        UNIT: trigRow.UNIT || "D0006", AMOUNT: amount,
        REASON: (r.reason || "调休").trim(),
        EMPNO: state.profile.empNo, EMPIDS: empId, TITLE: state.profile.name, ERRORMSG: ""
      };
      delete row.ROW_VAL; delete row.K_PKEYS; delete row.rowKey;
      rows.push(row);
    }
    const formData = { SW0512: sectionOf(init, "SW0512", [{}]), SW0513: sectionOf(init, "SW0513", rows) };
    const { title, ref, saved } = await saveFlowDraft(state.token, LEAVE_FLOW_KEY, empId, formData, EHR_BASE_URL);
    const savedRows = saved?.SW0513?.formList ?? [];
    if (ref && savedRows.length === 0) throw new Error("EHR 创建了请假草稿主单但明细未写入，请检查时间段是否冲突后重试。");
    const total = Number(selected.reduce((s, r) => s + Number(r.hours || 0), 0).toFixed(2));
    showNotice(`已保存请假草稿：${savedRows.length || selected.length} 条请假明细，合计 ${total} 小时。单据标识：${ref}`, "success");
    els.draftModalTitle.textContent = `保存成功 · 请假草稿`;
    const typeText = [...new Set(selected.map((r) => LEAVE_TYPES[r.leaveType||0].label))].join("、");
    els.draftModalMessage.textContent = `请假（${typeText}）草稿已保存，共 ${savedRows.length || selected.length} 条，合计 ${total} 小时。请到 EHR 草稿箱核对后自行发起。`;
    if (els.draftModalSummary) els.draftModalSummary.textContent = "本次保存的请假明细";
    els.draftModalRef.textContent = ref ? `单据标识：${ref}` : "";
    els.draftModalJson.textContent = JSON.stringify(savedRows.map((e) => e.formData?.ROW_VAL ?? e.formData), null, 2);
    openModal(els.draftModal);
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "error");
  } finally { els.btnSubmitLeave.disabled = false; els.btnSubmitLeave.innerHTML = origText; updateLeaveMissingTotals(); }
}
async function submitMissingDraft() {
  const selected = state.missingRecords.filter((r) => r.selected);
  if (!selected.length) { showNotice("请至少勾选一条未打卡记录。", "warning"); return; }
  const empId = Number(state.profile.empId);
  els.btnSubmitMissing.disabled = true;
  const origMissingText = els.btnSubmitMissing.innerHTML;
  els.btnSubmitMissing.textContent = "正在保存未打卡草稿...";
  showNotice(`正在保存 ${selected.length} 条未打卡到 EHR 草稿，请稍候...`, "warning");
  try {
    const init = await fetchFlowFormInit(state.token, MISSING_FLOW_KEY, empId, EHR_BASE_URL);
    const refs = [];
    for (const r of selected) {
      const formData = { SW0508: sectionOf(init, "SW0508", [{
        NOTCLOCKIN: r.reason || "漏打卡", CARDXTYPE: r.cardType,
        CARDBEGINTIME: toEhrDateTime(r.start), CARDENDTIME: toEhrDateTime(r.end),
        EMPNO: state.profile.empNo, EMPIDS: empId, REGBY: empId, TITLE: state.profile.name,
        THEME: "未打卡申请"
      }]) };
      const { ref, saved } = await saveFlowDraft(state.token, MISSING_FLOW_KEY, empId, formData, EHR_BASE_URL);
      const savedRows = saved?.SW0508?.formList ?? [];
      if (ref && savedRows.length === 0) throw new Error(`${r.date} ${r.cardLabel} 草稿明细未写入，已保存 ${refs.length} 条后停止。`);
      refs.push(ref);
    }
    showNotice(`已保存未打卡草稿 ${refs.length} 份。单据标识：${refs.join("；")}`, "success");
    els.draftModalTitle.textContent = "保存成功 · 未打卡草稿";
    els.draftModalMessage.textContent = `已保存 ${refs.length} 份未打卡草稿，请到 EHR 草稿箱核对后自行发起。`;
    if (els.draftModalSummary) els.draftModalSummary.textContent = "本次保存的未打卡明细";
    els.draftModalRef.textContent = refs.join("；");
    els.draftModalJson.textContent = JSON.stringify(selected, null, 2);
    openModal(els.draftModal);
  } catch (err) {
    showNotice(err instanceof Error ? err.message : String(err), "error");
  } finally { els.btnSubmitMissing.disabled = false; els.btnSubmitMissing.innerHTML = origMissingText; updateLeaveMissingTotals(); }
}

function bindEvents() {
  els.authForm.addEventListener("submit", (e) => {
    e.preventDefault();
    connectAndFetchProfile();
  });
  els.btnAutoCookie.addEventListener("click", () => {
    tryAutoConnectFromCookie(false);
  });
  els.btnSyncCookieNav.addEventListener("click", () => {
    tryAutoConnectFromCookie(false);
  });
  els.tokenInput.addEventListener("input", () => {
    const raw = els.tokenInput.value.trim();
    const extracted = normalizeMchrToken(raw);
    els.tokenDetected.classList.toggle("hidden", !(raw && extracted && raw !== extracted));
    showAuthError("");
  });
  els.btnToggleToken.addEventListener("click", () => {
    const isPassword = els.tokenInput.type === "password";
    els.tokenInput.type = isPassword ? "text" : "password";
    els.btnToggleToken.textContent = isPassword ? "\u9690\u85CF" : "\u663E\u793A";
  });
  els.btnSwitchAccount.addEventListener("click", () => {
    setStage("auth");
    els.tokenInput.value = state.token || "";
    els.tokenInput.focus();
  });
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mode;
      if (m) setMode(m);
    });
  });
  els.btnQueryAttendance.addEventListener("click", () => fetchAttendanceData());
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      state.filter = btn.dataset.filter || "eligible";
      renderTable();
    });
  });
  els.btnApplyReason.addEventListener("click", () => {
    const val = els.batchReasonInput.value.trim();
    if (!val) return;
    localStorage.setItem(STORAGE_KEY_REASON, val);
    let count = 0;
    for (const r of state.records) {
      if (r.selected) {
        r.reason = val;
        count++;
      }
    }
    renderTable();
    showNotice(`\u5DF2\u4E3A ${count} \u6761\u52FE\u9009\u8BB0\u5F55\u586B\u5165\u4E8B\u7531\u300C${val}\u300D\u3002`, "success");
  });
  els.btnAddRow.addEventListener("click", addManualRow);
  els.btnCopyTsv.addEventListener("click", copyTsv);
  els.btnExportCsv.addEventListener("click", exportCsv);
  els.btnSubmitDraft.addEventListener("click", submitDraft);
  els.btnSubmitLeave.addEventListener("click", submitLeaveDraft);
  els.btnSubmitMissing.addEventListener("click", submitMissingDraft);
  const toggleAllSkipApplied = (list, checked) => list.forEach((r) => { if (checked && r.applied) return; r.selected = checked; });
  els.leaveCheckAll.addEventListener("change", () => { toggleAllSkipApplied(state.leaveRecords, els.leaveCheckAll.checked); renderLeaveMissing(); });
  els.missingCheckAll.addEventListener("change", () => { toggleAllSkipApplied(state.missingRecords, els.missingCheckAll.checked); renderLeaveMissing(); });
  const setLeaveTypeBatch = (idx) => {
    const sel = state.leaveRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改假别的请假记录。", "warning"); return; }
    sel.forEach((r) => { r.leaveType = idx; if (DEFAULT_LEAVE_REASONS.includes(r.reason)) r.reason = LEAVE_TYPES[idx].reason; });
    renderLeaveMissing();
    showNotice(`已将 ${sel.length} 条已勾选请假改为${LEAVE_TYPES[idx].label}。`, "success");
  };
  els.btnLeaveAllTiaoxiu?.addEventListener("click", () => setLeaveTypeBatch(0));
  els.btnLeaveAllShijia?.addEventListener("click", () => setLeaveTypeBatch(1));
  els.btnLeaveAllNianjia?.addEventListener("click", () => setLeaveTypeBatch(2));
  els.btnLeaveApplyReason?.addEventListener("click", () => {
    const val = els.leaveBatchReasonInput.value.trim();
    if (!val) { showNotice("请先填写要批量填入的请假事由。", "warning"); return; }
    const sel = state.leaveRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改事由的请假记录。", "warning"); return; }
    sel.forEach((r) => r.reason = val); renderLeaveMissing();
  });
  els.missingApplyReason?.addEventListener("click", () => {
    const val = els.missingBatchReasonInput.value.trim();
    if (!val) { showNotice("请先填写要批量填入的未打卡原因。", "warning"); return; }
    const sel = state.missingRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改原因的未打卡记录。", "warning"); return; }
    sel.forEach((r) => r.reason = val); renderLeaveMissing();
  });
  const lmHandler = (e) => {
    const tr = e.target.closest("tr[data-id]"); if (!tr) return;
    const kind = e.target.dataset.kind;
    const list = kind === "leave" ? state.leaveRecords : state.missingRecords;
    const rec = list.find((r) => r.id === tr.dataset.id); if (!rec) return;
    if (e.target.classList.contains("lm-check")) rec.selected = e.target.checked;
    else if (e.target.classList.contains("lm-start")) rec.start = e.target.value;
    else if (e.target.classList.contains("lm-end")) rec.end = e.target.value;
    else if (e.target.classList.contains("lm-hours")) rec.hours = Number(e.target.value);
    else if (e.target.classList.contains("lm-reason")) rec.reason = e.target.value;
    else if (e.target.classList.contains("lm-leavetype")) { rec.leaveType = Number(e.target.value); const t=LEAVE_TYPES[rec.leaveType]; if (DEFAULT_LEAVE_REASONS.includes(rec.reason)) rec.reason=t.reason; renderLeaveMissing(); return; }
    updateLeaveMissingTotals();
  };
  els.leaveTableBody.addEventListener("input", lmHandler);
  els.missingTableBody.addEventListener("input", lmHandler);
  els.checkAll.addEventListener("change", () => {
    const checked = els.checkAll.checked;
    for (const r of getVisibleRecords()) { if (checked && r.applied) continue; r.selected = checked; }
    renderTable();
  });
  els.tableBody.addEventListener("input", (e) => {
    const target = e.target;
    const tr = target.closest("tr");
    const rec = state.records.find((r) => r.id === tr?.dataset.id);
    if (!rec || !tr) return;
    if (target.classList.contains("input-start")) {
      rec.overtimeStart = target.value;
      rec.overtimeHours = recalcHoursByRule(rec.dayCategory, rec.overtimeStart, rec.overtimeEnd);
      const hrsEl = tr.querySelector(".input-hours");
      if (hrsEl) hrsEl.value = String(rec.overtimeHours);
      updateStats();
    } else if (target.classList.contains("input-end")) {
      rec.overtimeEnd = target.value;
      rec.overtimeHours = recalcHoursByRule(rec.dayCategory, rec.overtimeStart, rec.overtimeEnd);
      const hrsEl = tr.querySelector(".input-hours");
      if (hrsEl) hrsEl.value = String(rec.overtimeHours);
      updateStats();
    } else if (target.classList.contains("input-hours")) {
      rec.overtimeHours = Math.max(0, Number(target.value) || 0);
      updateStats();
    } else if (target.classList.contains("input-reason")) {
      rec.reason = target.value;
      target.classList.toggle("invalid", state.showValidation && rec.selected && !rec.reason.trim());
      updateStats();
    }
  });
  els.tableBody.addEventListener("change", (e) => {
    const target = e.target;
    if (!target.classList.contains("row-check")) return;
    const tr = target.closest("tr");
    const rec = state.records.find((r) => r.id === tr?.dataset.id);
    if (!rec || !tr) return;
    rec.selected = target.checked;
    const reasonEl = tr.querySelector(".input-reason");
    if (reasonEl) {
      reasonEl.classList.toggle("invalid", state.showValidation && rec.selected && !String(rec.reason || "").trim());
    }
    updateStats();
  });
  els.tableBody.addEventListener("click", (e) => {
    const target = e.target;
    const delBtn = target.closest(".del-btn");
    if (!delBtn) return;
    const tr = delBtn.closest("tr");
    state.records = state.records.filter((r) => r.id !== tr?.dataset.id);
    renderTable();
  });
  els.btnRules.addEventListener("click", () => openModal(els.rulesModal));
  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeModals);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeModals();
  });
}
function init() {
  const today = getTodayIso();
  els.anchorDateInput.value = today;
  els.monthInput.value = today.slice(0, 7);
  els.startDateInput.value = `${today.slice(0, 7)}-01`;
  els.endDateInput.value = today;
  const savedReason = localStorage.getItem(STORAGE_KEY_REASON);
  els.batchReasonInput.value = savedReason || DEFAULT_REASON;
  bindEvents();
  setStage("auth");
  tryAutoConnectFromCookie(true);
}
init();
