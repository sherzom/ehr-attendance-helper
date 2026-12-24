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
// 统一按考勤日归档，次日凌晨卡也可单独作为上一天的下班卡。
function groupPunches(punches) {
  const byDate = new Map();
  for (const row of punches) {
    if (!row.CARDDATE || !row.CARDTIME) continue;
    const time = row.CARDTIME.trim();
    const early = parseTimeToMinutes(time) < CROSS_MIDNIGHT_CUTOFF_MINUTES;
    const date = early ? addDaysIso(row.CARDDATE, -1) : row.CARDDATE;
    if (!byDate.has(date)) byDate.set(date, new Set());
    byDate.get(date).add(early ? `次日${time}` : time);
  }
  for (const [date, times] of byDate) {
    byDate.set(date, [...times].sort((a, b) => parseTimeToMinutes(a) - parseTimeToMinutes(b)));
  }
  return byDate;
}
function buildOvertimeRecords(punches, holidayMap, profile, defaultReason = "加班", filterEndDate) {
  const byDate = groupPunches(punches);
  const sortedDates = [...byDate.keys()].filter((d) => !filterEndDate || d <= filterEndDate).sort();
  const records = [];
  for (const date of sortedDates) {
    const times = byDate.get(date);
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
  { id: 2, label: "年假", reason: "年假" }, // LEAVEID=2（AnnL，2026-12-24 实测草稿确认）
];
var DEFAULT_LEAVE_REASONS = ["调休", "事假", "年假"];
// 从请假表单初始化响应里扫描 LEAVEID 控件选项（formCtrl.LEAVEID: [{id,text,code}]），动态补齐假别编码
function resolveLeaveTypeIds(init) {
  const found = new Map();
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
          if (text && Number.isFinite(id) && id > 0) {
            const name = text.replace(/（/g, "(").replace(/）/g, ")").trim();
            if (!found.has(name)) found.set(name, new Set());
            found.get(name).add(id);
          }
        }
      } else walk(v);
    }
  };
  walk(init);
  // 仅本次表单生效。动态解析到唯一编码时用解析值；解析不到/有歧义时回退写死编码（调休1/事假3/年假2），
  // 不让任一假别缺失导致其他假别中止存草稿。
  return LEAVE_TYPES.map((t) => {
    const ids = found.get(t.label) ?? found.get(t.reason);
    return ids?.size === 1 ? [...ids][0] : t.id;
  });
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
class EhrRejection extends Error {}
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
        throw new EhrRejection(json.msg || `EHR \u4E1A\u52A1\u9519\u8BEF (code=${json.code ?? "unknown"})`);
      }
      if (path.startsWith("/be/flowform/ctrltrigger/")) checkTriggerErrors(json);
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
    const filterEnd = getCycleAnchorForDate(anchor);
    const [year, month] = filterEnd.split("-").map(Number);
    const filterStart = formatUtcDate(new Date(Date.UTC(year, month - 2, 26)));
    return {
      anchors: [anchor],
      filterStart,
      filterEnd,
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
  // 从当前周期的次日进入下一个周期，不能按固定天数采样后截断。
  const anchors = [];
  for (let date = filterStart; date <= filterEnd;) {
    const anchor = getCycleAnchorForDate(date);
    anchors.push(anchor);
    if (anchor >= filterEnd) break;
    date = addDaysIso(anchor, 1);
  }
  return {
    anchors,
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
  if (!Array.isArray(data.rows) || Number(data.total) > data.rows.length ||
      data.rows.some((r) => !/^\d{4}-\d{2}-\d{2}$/.test(r?.CARDDATE) ||
        addDaysIso(r.CARDDATE, 0) !== r.CARDDATE || !ehrTime(r.CARDDATE + " " + String(r.CARDTIME ?? "").trim()))) {
    throw new Error("EHR 打卡数据不完整，已停止缺卡判断，请重新查询。");
  }
  return data.rows;
}
async function fetchAttendancePunches(token, params, baseUrl = DEFAULT_EHR_BASE_URL) {
  const plan = resolveAttendanceQueryPlan(params);
  const nextDayAfterEnd = addDaysIso(plan.filterEnd, 1);
  const anchors = [...plan.anchors];
  // 历史周期的最后一天可能在下个周期凌晨刷出。
  if (nextDayAfterEnd <= getTodayShanghai() &&
      getCycleAnchorForDate(nextDayAfterEnd) !== getCycleAnchorForDate(plan.filterEnd)) {
    anchors.push(getCycleAnchorForDate(nextDayAfterEnd));
  }
  const batches = [];
  for (let i = 0; i < anchors.length; i += 4) {
    batches.push(...await Promise.all(anchors.slice(i, i + 4).map(
      (anchor) => fetchSingleCyclePunches(token, baseUrl, anchor)
    )));
  }
  const dedup = /* @__PURE__ */ new Map();
  for (const batch of batches) {
    for (const row of batch) {
      const early = parseTimeToMinutes(row.CARDTIME) < CROSS_MIDNIGHT_CUTOFF_MINUTES;
      const date = early ? addDaysIso(row.CARDDATE, -1) : row.CARDDATE;
      if (date < plan.filterStart || date > plan.filterEnd) continue;
      const key = row.CARDDATE + "_" + row.CARDTIME;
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
    filterStart: plan.filterStart,
    filterEnd: plan.filterEnd,
    actualDateRange: {
      start: inRangeDates[0] ?? null,
      end: inRangeDates[inRangeDates.length - 1] ?? null
    }
  };
}

// ===== 已申请标记：查审批中/已完成单据，按摘要日期匹配 =====
// 纯函数区（可独立自测）：parseAppliedFlowRows / applyAppliedMarks
function extractAbstractDates(text, rangeStart, rangeEnd) {
  const s = String(text || "");
  const dates = [];
  const re = /(\d{4})[-/年](\d{1,2})[-/月](\d{1,2})日?/g;
  let m;
  while ((m = re.exec(s)) !== null) {
    dates.push(`${m[1]}-${String(m[2]).padStart(2, "0")}-${String(m[3]).padStart(2, "0")}`);
  }
  // 摘要可能跨多个考勤周期，查询时按所选日期范围展开，避免长假只匹配首尾。
  if (dates.length >= 2 && /至|到|~|～/.test(s)) {
    const [a, b] = [dates[0], dates[dates.length - 1]].sort();
    const first = rangeStart && rangeStart > a ? rangeStart : a;
    const last = rangeEnd && rangeEnd < b ? rangeEnd : b;
    const expanded = [];
    // 无查询范围时仅做候选排序，避免异常摘要导致无界展开。
    if (first <= last && ((rangeStart && rangeEnd) || Date.parse(last)-Date.parse(first) < 62 * 86400000)) {
      for (let d = first; d <= last; d = addDaysIso(d, 1)) {
        expanded.push(d);
        if (d === last) break;
      }
      return [...new Set([a, ...expanded, b])];
    }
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
// EHR 表单可能返回本地时间或带时区的 ISO，统一到上海时间后再比较。
function ehrTime(value) {
  const text = String(value ?? "").trim().replaceAll("/", "-");
  const m = text.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d\d)(?::(\d\d))?(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/);
  if (!m || +m[4] > 23 || +m[5] > 59 || +m[6] > 59) return "";
  const date = `${m[1]}-${pad2(m[2])}-${pad2(m[3])}`;
  // 在 Date 自动进位前检查日历合法性，闰年按 UTC 日期校验。
  if (addDaysIso(date, 0) !== date) return "";
  const time = `${pad2(m[4])}:${m[5]}:${m[6] || "00"}`;
  if (!m[7]) return date + " " + time;
  const ms = Date.parse(date + "T" + time + m[7]);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms + 8 * 3600000).toISOString().slice(0, 19).replace("T", " ");
}
function addAppliedPeriod(target, date, info, start = "", end = "") {
  if (!target.has(date)) target.set(date, []);
  target.get(date).push({ ...info, start, end });
}
function parseAppliedFlowRows(rows, rangeStart, rangeEnd) {
  const overtime = new Map(), leave = new Map(), missing = new Map();
  let unmatched = 0;
  const seen = new Set();
  for (const row of rows || []) {
    const kind = classifyAppliedFlow(row.FLOWID);
    if (!kind) continue;
    const identity = row.FROMNO || row.ID || row.AUTHKEY;
    const dedupeKey = identity ? row.FLOWID + "|" + identity : "";
    if (dedupeKey && seen.has(dedupeKey)) continue;
    if (dedupeKey) seen.add(dedupeKey);
    const info = {
      statusLabel: row._statusLabel || row.STATUS || "已申请",
      fromNo: row.FROMNO || "",
      abstract: row.ABSTRACTS || ""
    };
    const dates = extractAbstractDates(row.ABSTRACTS, rangeStart, rangeEnd);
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
        for (const d of detail.dates) {
          const periods = detail.periods?.filter((p) => p.date === d) || [];
          if (!periods.length) addAppliedPeriod(target, d, info);
          for (const p of periods) addAppliedPeriod(target, d, info, p.start, p.end);
        }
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
      const abstract = String(row.ABSTRACTS || "").replace(/[年月]/g, "-").replace(/日/g, " ");
      const stamps = [...abstract.replace(/\s+/g, " ").matchAll(/\d{4}[-/]\d{1,2}[-/]\d{1,2}[ T]\d{1,2}:\d\d(?::\d\d)?/g)].map((m) => ehrTime(m[0]));
      const shortEnd = String(row.ABSTRACTS || "").match(/(?:至|到|~|～|[-–])\s*(\d{1,2}:\d\d(?::\d\d)?)(?!\d)/);
      if (stamps.length === 1 && shortEnd) stamps.push(ehrTime(dates[0] + " " + shortEnd[1]));
      for (const d of dates) {
        if (stamps.length === 2) addAppliedPeriod(target, d, info, stamps[0], stamps[1]);
        else addAppliedPeriod(target, d, info);
      }
    }
  }
  return { overtime, leave, missing, unmatched };
}
function markTimePeriod(r, target) {
  const start = ehrTime(r.overtimeStart ?? r.start);
  const end = ehrTime(r.overtimeEnd ?? r.end);
  const periods = target.get(start.slice(0, 10) || r.date) || [];
  r.applied = null;
  if (!start || end <= start) return;
  const valid = periods.filter((p) => p.start && p.end > p.start);
  const overlaps = valid.filter((p) => p.start < end && p.end > start).sort((a, b) => a.start.localeCompare(b.start));
  // 连续的多张单据也可能一起覆盖本段。仅日期相同不能认定为已申请。
  if (overlaps.length) {
    let covered = start;
    for (const p of overlaps) {
      if (p.start > covered) break;
      if (p.end > covered) covered = p.end;
    }
    r.applied = { ...overlaps[0], caution: covered < end ? "部分重叠，请核对" : "" };
  } else if (valid.length !== periods.length) {
    r.applied = { ...periods.find((p) => !p.start || p.end <= p.start), caution: "同日有单，请核对" };
  }
  if (r.applied) r.selected = false;
}
// 早卡检查上班时刻，晚卡检查下班时刻。请假刚好在上班时结束或在下班时开始不占用该时刻。
function markMissing(r, parsed) {
  const morning = r.cardType === "cardXType1";
  const point = ehrTime(morning ? r.start : r.end);
  const date = point.slice(0, 10) || r.date;
  r.applied = parsed.missing.get(date + (morning ? "|am" : "|pm")) || null;
  if (!r.applied) {
    const periods = parsed.leave.get(date) || [];
    const covering = periods.find((p) => p.start && p.end > p.start && (morning
      ? p.start <= point && point < p.end
      : p.start < point && point <= p.end));
    const unknown = periods.find((p) => !p.start || p.end <= p.start);
    if (covering) {
      const caution = covering.statusLabel === "已完成" ? "请假覆盖" : "请假" + covering.statusLabel + "，请核对";
      r.applied = { ...covering, caution };
    } else if (unknown) {
      r.applied = { ...unknown, caution: "请假时段不明，请核对" };
    }
  }
  if (r.applied) r.selected = false;
}
function applyAppliedMarks(records, leaveRecords, missingRecords, parsed) {
  let count = 0;
  for (const r of records || []) {
    if (!r.manual) markTimePeriod(r, parsed.overtime);
    if (r.applied) count++;
  }
  for (const r of leaveRecords || []) {
    markTimePeriod(r, parsed.leave);
    if (r.applied) count++;
  }
  for (const r of missingRecords || []) {
    markMissing(r, parsed);
    if (r.applied) count++;
  }
  return count;
}
// 从 formlist 明细提取全部行日期。摘要只含第一行，多行单据必须读明细。
function detailRowData(entry) {
  const fd = entry?.formData ?? {};
  return fd.ROW_VAL && typeof fd.ROW_VAL === "object" ? { ...fd, ...fd.ROW_VAL } : fd;
}
function extractDetailDates(kind, data, rangeStart, rangeEnd) {
  const dates = [], missingKeys = [], periods = [];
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
      const start = ehrTime(r.BEGINTIME), finish = ehrTime(r.ENDTIME);
      const begin = start.slice(0, 10) || dateOf(r.BEGINTIME);
      const end = finish.slice(0, 10) || dateOf(r.ENDTIME) || begin;
      if (!begin) continue;
      // 仅展开本次查询范围内的日期。保留范围外的起点，避免把有明细的单据误判为读取失败。
      const first = rangeStart && begin < rangeStart ? rangeStart : begin;
      const last = rangeEnd && end > rangeEnd ? rangeEnd : end;
      if (first > last) dates.push(begin);
      for (let d = first; d <= last; d = addDaysIso(d, 1)) {
        dates.push(d);
        periods.push({ date: d, start, end: finish });
        if (d === last) break;
      }
    }
  } else if (kind === "overtime") {
    let rows = sectionRows("SW0511");
    if (!rows.some((r) => dateOf(r.OVERBEGINTIME))) rows = allRows().filter((r) => dateOf(r.OVERBEGINTIME));
    for (const r of rows) {
      const start = ehrTime(r.OVERBEGINTIME), end = ehrTime(r.OVERENDTIME);
      const date = start.slice(0, 10) || dateOf(r.OVERBEGINTIME);
      if (date) {
        dates.push(date);
        periods.push({ date, start, end });
      }
    }
  } else if (kind === "missing") {
    let rows = sectionRows("SW0508");
    if (!rows.some((r) => dateOf(r.CARDBEGINTIME) || dateOf(r.CARDENDTIME)))
      rows = allRows().filter((r) => dateOf(r.CARDBEGINTIME) || dateOf(r.CARDENDTIME));
    for (const r of rows) {
      const typeText = String(r.CARDXTYPE ?? "");
      const dir = typeText === "cardXType1" || /刷进|上班|早卡/.test(typeText) ? "am"
        : typeText === "cardXType2" || /刷出|下班|晚卡/.test(typeText) ? "pm" : null;
      const d = ehrTime(r.CARDBEGINTIME).slice(0,10) || dateOf(r.CARDBEGINTIME) ||
        ehrTime(r.CARDENDTIME).slice(0,10) || dateOf(r.CARDENDTIME);
      if (d && dir) missingKeys.push(`${d}|${dir}`);
    }
  }
  return { periods, dates: Array.from(new Set(dates)), missingKeys: Array.from(new Set(missingKeys)) };
}
async function fetchAppliedFlowDetail(token, baseUrl, empId, row, rangeStart, rangeEnd) {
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
      const detail = extractDetailDates(kind, data, rangeStart, rangeEnd);
      if (detail.dates.length > 0 || detail.missingKeys.length > 0) return detail;
      lastError = new Error("明细无日期行");
    } catch (e) { lastError = e; }
  }
  throw lastError || new Error("明细读取失败");
}
// 摘要可能只包括第一行，不能仅凭发起日或首行日期排除旧单据。
async function enrichAppliedFlowDetails(token, baseUrl, empId, rows, rangeStart, rangeEnd, revision = state.revision) {
  const targets = [], seen = new Set();
  let skipped = 0;
  for (const row of rows || []) {
    if (!classifyAppliedFlow(row.FLOWID) || !row.AUTHKEY) {
      skipped++;
      continue;
    }
    const key = row.FLOWID + "|" + (row.FROMNO || row.ID || row.AUTHKEY);
    if (seen.has(key)) continue;
    seen.add(key);
    const dates = [...extractAbstractDates(row.ABSTRACTS), String(row.STARTTIME || "").slice(0,10)];
    const relevant = dates.some((d) => d && (!rangeStart || d >= rangeStart) && (!rangeEnd || d <= rangeEnd));
    targets.push({ row, relevant });
  }
  targets.sort((a,b) => Number(b.relevant) - Number(a.relevant));
  let succeeded = 0, failed = 0, idx = 0;
  // 限制并发。切换账号或重新查询后停止派发旧请求。
  await Promise.all(Array.from({length:Math.min(6, targets.length)}, async () => {
    while (idx < targets.length && revision === state.revision) {
      const { row } = targets[idx++];
      try {
        row._detail = await fetchAppliedFlowDetail(token, baseUrl, empId, row, rangeStart, rangeEnd);
        succeeded++;
      } catch {
        row._detailFailed = true;
        failed++;
      }
      if (revision === state.revision && targets.length > 60 && (succeeded + failed) % 10 === 0) {
        els.tableLoadingText.textContent = `正在核对历史申请，已读取 ${succeeded + failed}/${targets.length} 张…`;
      }
    }
  }));
  return { attempted: idx, succeeded, failed, skipped: skipped + targets.length - idx };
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
async function fetchAppliedFlowList(token, baseUrl, listDef, typeDef, empId, typeRow, revision = state.revision) {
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
  if (!Array.isArray(first?.rows)) throw new Error("流程列表格式异常");
  const rows = [], seen = new Set();
  const append = (page) => {
    for (const r of page.rows) {
      const id = r.FROMNO || r.ID || r.AUTHKEY;
      if (id && seen.has(id)) continue;
      if (id) seen.add(id);
      rows.push({ ...r, _statusLabel: listDef.statusLabel });
    }
  };
  append(first);
  const hasTotal = first.total !== undefined && first.total !== null && first.total !== "" &&
    Number.isSafeInteger(Number(first.total)) && Number(first.total) >= first.rows.length;
  const total = hasTotal ? Number(first.total) : first.rows.length;
  // 每类流程顺序翻页，六类查询并行。漏页时保留已读取结果并显式告警。
  for (let offset = pageSize; offset < total && revision === state.revision; offset += pageSize) {
    try {
      const page = await fetchPage(offset);
      if (!Array.isArray(page?.rows)) break;
      const before = rows.length;
      append(page);
      if (rows.length === before) break;
    } catch {
      break;
    }
  }
  return {
    rows, total, unread: Math.max(0, total - rows.length),
    unknownTotal: !hasTotal && (first.rows.length >= pageSize || first.total != null),
    firstFlowId: rows[0]?.FLOWID || ""
  };
}
// 并行查审批中+已完成；任一失败不抛错，返回 errors 供界面提示
async function fetchAppliedFlows(token, baseUrl = DEFAULT_EHR_BASE_URL, empId) {
  const revision = state.revision;
  const menu = await fetchFlowTypeRows(token, baseUrl);
  if (revision !== state.revision) return {rows:[],errors:[]};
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
    jobs.map((j) => fetchAppliedFlowList(token, baseUrl, j.listDef, j.typeDef, empId, j.typeRow, revision))
  );
  const rows = [], errors = [];
  settled.forEach((res, i) => {
    const j = jobs[i];
    if (res.status === "fulfilled") {
      rows.push(...res.value.rows);
      if (res.value.unread) errors.push(`${j.typeDef.title}${j.listDef.statusLabel}有 ${res.value.unread} 张未读取`);
      if (res.value.unknownTotal) errors.push(`${j.typeDef.title}${j.listDef.statusLabel}总数未能确认`);
      diag.push(`${j.typeDef.title}${j.listDef.statusLabel}=${res.value.total}${res.value.firstFlowId ? "(" + res.value.firstFlowId + ")" : ""}`);
    } else {
      errors.push(`${j.typeDef.title}${j.listDef.statusLabel}单据查询失败`);
      diag.push(`${j.typeDef.title}${j.listDef.statusLabel}=失败`);
    }
  });
  return { rows, errors, diag: diag.join("；") };
}

function toEhrDateTime(dtStr) {
  const text = String(dtStr ?? "").trim();
  const local = ehrTime(text);
  if (!local || !/^\d{4}-\d{2}-\d{2}[ T]\d\d:\d\d(?::\d\d)?(?:\.\d{3}\+08:00)?$/.test(text)) {
    throw new Error("日期或时间无效，请按 YYYY-MM-DD HH:mm 填写。");
  }
  return local.replace(" ", "T");
}
// 批量操作在第一次网络调用之前校验全部行，防止后行错误造成半批写入。
function validateBatch(kind, records) {
  const seen = new Map();
  const periods = [];
  for (const [i, row] of records.entries()) {
    const at = `第 ${i + 1} 条（${row.date}）`;
    let start, end;
    try {
      start = toEhrDateTime(row.overtimeStart ?? row.start);
      end = toEhrDateTime(row.overtimeEnd ?? row.end);
    } catch (err) {
      throw new Error(at + err.message);
    }
    if (end <= start) throw new Error(at + "结束时间必须晚于开始时间。");
    const date = start.slice(0, 10);
    const endDate = end.slice(0, 10);
    const overtime = kind === "加班";
    if (date !== endDate && (!overtime || endDate !== addDaysIso(date, 1) ||
        parseTimeToMinutes(end.slice(11)) >= CROSS_MIDNIGHT_CUTOFF_MINUTES)) {
      throw new Error(at + (overtime ? "跨天加班须在次日 04:00 前结束。" : "开始和结束必须在同一天。"));
    }
    if (!overtime && date !== row.date) throw new Error(at + "日期与当前行不一致，请重新核对。");
    if (overtime && date !== row.date &&
        !(date === addDaysIso(row.date, 1) && parseTimeToMinutes(end.slice(11)) < CROSS_MIDNIGHT_CUTOFF_MINUTES &&
          endDate === date)) throw new Error(at + "加班时段与所属考勤日不符。");
    if (kind !== "未打卡") {
      const hours = overtime ? row.overtimeHours : row.hours;
      if (!Number.isFinite(hours) || hours <= 0) throw new Error(at + "时数必须是正数。");
      periods.push({ start, end, line: i + 1 });
    }
    const key = kind === "未打卡" ? date + "|" + row.cardType : start + "|" + end;
    if (seen.has(key)) throw new Error(`${kind}重复：第 ${seen.get(key)} 条和第 ${i+1} 条（${date}），请只保留一条。`);
    seen.set(key, i + 1);
  }
  periods.sort((a,b) => a.start.localeCompare(b.start));
  for (let i = 1; i < periods.length; i++) {
    const prev = periods[i - 1], cur = periods[i];
    if (cur.start < prev.end) throw new Error(`第 ${prev.line} 条和第 ${cur.line} 条${kind}时间重叠，请核对后再保存。`);
  }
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
  const row = triggerResult(res, "SW0511", beginIso.slice(0,10));
  verifiedHours(row, beginIso.slice(0,10), "加班");
  return row;
}
// 已有契约没有可忽略的错误码，出现核验错误时保留业务原因并停止创建。
function checkTriggerErrors(part, date = "") {
  const errors = [part?.ERRORMSG, part?.ERRORINFO].map((v) => String(v ?? "").trim()).filter(Boolean);
  if (errors.length) throw new Error(`${date} EHR 核验未通过：${errors.join("、")}`.trim());
}
function triggerResult(response, section, date) {
  const data = response?.data ?? response;
  const group = data?.[section];
  const entry = group?.formList?.[0];
  const row = group?.data?.[0] ?? (entry ? detailRowData(entry) : data);
  for (const part of [response, data, group, entry?.formData, row]) checkTriggerErrors(part, date);
  return row;
}
function verifiedHours(row, date, kind) {
  if (!Number.isFinite(row?.AMOUNT) || row.AMOUNT <= 0) {
    throw new Error(`${date} ${kind}核验未返回时数或时数无效，已中止保存。`);
  }
  return row.AMOUNT;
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
    const amount = trig.AMOUNT;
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
// 回查以发给 EHR 的核验结果为准，不能用前端估算时数替代。
function matchesDraftRow(section, expected, actual, empId) {
  const hasNo = actual.EMPNO != null && actual.EMPNO !== "";
  const id = actual.EMPIDS ?? actual.EMPID;
  const hasId = id != null && id !== "";
  if (!hasNo && !hasId) return false;
  if (hasNo && String(actual.EMPNO) !== String(expected.EMPNO)) return false;
  if (hasId && String(id) !== String(empId)) return false;
  const reason = section === "SW0508" ? "NOTCLOCKIN" : "REASON";
  const sentReason = String(expected[reason] ?? "").trim();
  if (!sentReason || String(actual[reason] ?? "").trim() !== sentReason) return false;
  const sameTime = (key) => !!ehrTime(expected[key]) && ehrTime(expected[key]) === ehrTime(actual[key]);
  if (section === "SW0508") {
    return actual.CARDXTYPE === expected.CARDXTYPE && sameTime("CARDBEGINTIME") && sameTime("CARDENDTIME");
  }
  // 请假表单有明确的 UNIT；加班模板可不含单位，若有则必须一致。
  const unit = String(expected.UNIT ?? "").trim();
  if (section === "SW0513" && !unit) return false;
  if (unit !== String(actual.UNIT ?? "").trim()) return false;
  if (!(Number(actual.AMOUNT) > 0) || Number(actual.AMOUNT) !== Number(expected.AMOUNT)) return false;
  if (section === "SW0513") {
    return sameTime("BEGINTIME") && sameTime("ENDTIME") && Number(actual.LEAVEID) === Number(expected.LEAVEID);
  }
  return sameTime("OVERBEGINTIME") && sameTime("OVERENDTIME");
}
// message 中感叹号前是跳转路径，后面是回查凭证。只展示表单明确返回的唯一流程单号。
function readFlowNumber(saved, section) {
  const header = { SW0511: "SW0510", SW0513: "SW0512", SW0508: "SW0508" }[section];
  const group = saved?.[header];
  const fields = [saved, group?.formData, detailRowData({formData:group?.formData}), detailRowData(group?.formList?.[0])];
  const numbers = new Set(fields.map((r) => String(r?.FROMNO ?? "").trim()).filter(Boolean));
  const [number] = numbers;
  return numbers.size === 1 && /^\d+$/.test(number) ? number : "";
}
async function writeDraft(token, baseUrl, path, payload, section, checkedRows = payload.formData[section].data) {
  const empId = payload.bizData.WF_EMPID;
  const expected = checkedRows;
  const result = { ref: "", matches: expected.map(() => false), issue: "", rejected: false };
  let response;
  try {
    // 创建没有已知幂等保障。即使超时、断网或 522 也不能自动重发。
    savingStep(2);
    response = await postEhr(baseUrl, path, token, payload, { maxRetries: 0, timeoutMs: 20000 });
  } catch (err) {
    result.rejected = err instanceof EhrRejection;
    result.issue = result.rejected ? `EHR 拒绝保存，${err.message}` : "创建请求未收到有效确认";
    return result;
  }
  const ref = String(response?.message || "");
  const split = ref.lastIndexOf("!");
  if (split < 0 || !ref.slice(split + 1).trim()) {
    result.issue = "未返回可回查的草稿标识";
    return result;
  }
  try {
    savingStep(3);
    const saved = await fetchFlowFormInit(token, ref.slice(split + 1), empId, baseUrl);
    const remaining = (saved?.[section]?.formList ?? []).map(detailRowData);
    result.extra = Math.max(0, remaining.length - expected.length);
    // 逐行消耗，防止同一条回查明细被重复计数。允许返回顺序不同。
    result.matches = expected.map((row) => {
      const index = remaining.findIndex((actual) => matchesDraftRow(section, row, actual, empId));
      if (index < 0) return false;
      remaining.splice(index, 1);
      return true;
    });
    if (result.matches.some(Boolean)) result.ref = readFlowNumber(saved, section);
    if (result.extra) {
      result.issue = `回查发现 ${result.extra} 条额外明细，整份草稿待核对`;
    } else if (result.matches.includes(false)) {
      result.issue = "回查明细缺失或内容不一致，请核对草稿";
    }
  } catch {
    result.issue = "草稿回查失败";
  }
  return result;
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
  validateBatch("加班", items);
  const resolvedProfile = profile?.empId && profile?.empNo ? profile : await fetchEmployeeProfile(token, baseUrl);
  const numericEmpId = Number(resolvedProfile.empId);
  if (!Number.isFinite(numericEmpId) || numericEmpId <= 0) {
    throw new Error("\u5458\u5DE5 EMPID \u65E0\u6548\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6\u4E2A\u4EBA\u4FE1\u606F\u3002");
  }
  if (items.some((item) => String(item.empId) !== String(resolvedProfile.empId) ||
      String(item.empNo) !== String(resolvedProfile.empNo))) {
    throw new Error("加班记录与当前员工不一致，请重新查询。");
  }
  const formInit = await fetchOvertimeFormInit(token, numericEmpId, baseUrl);
  const tempHeaderPkey = `kpkeys@${crypto.randomUUID()}`;
  const tempSw0510Data = { ...formInit.sw0510Init, K_PKEYS: tempHeaderPkey };
  const tempSw0510Old = { ...tempSw0510Data, rowKey: `rowKey@${crypto.randomUUID()}` };
  savingStep(1);
  // 同批重复时段已在预检中拦截，逐条核验，保留原并发上限。
  const triggeredMeta = [];
  const batchSize = 2;
  for (let i = 0; i < items.length; i += batchSize) {
    const results = await Promise.all(items.slice(i, i + batchSize).map((item, offset) =>
      triggerOvertimeRow(token, baseUrl, numericEmpId, tempSw0510Data, tempSw0510Old,
        formInit.sw0511InitRow, i + offset === 0 ? formInit.sw0511InitRow : formInit.sw0511Template,
        toEhrDateTime(item.overtimeStart), toEhrEndDateTimeWithTz(item.overtimeEnd))
    ));
    triggeredMeta.push(...results);
  }
  const payload = buildOvertimeDraftPayload(resolvedProfile, items, formInit, triggeredMeta);
  // 核验返回的单位仅用于回查，不给原有加班写入报文增加字段。
  const rows = payload.formData.SW0511.data.map((row, i) => {
    const unit = triggeredMeta[i].UNIT;
    if (unit && row.UNIT && String(unit) !== String(row.UNIT)) throw new Error("加班模板与 EHR 核验单位不一致，请核对。");
    return unit ? { ...row, UNIT: unit } : row;
  });
  const result = await writeDraft(token, baseUrl, OVERTIME_DRAFT_ENDPOINT, payload, "SW0511", rows);
  return { result, rows };
}

// ext-src/app.ts
// 历史全局事由没有账号归属，不能直接套用到新登录的员工。
function reasonStorageKey(profile) {
  return "overtime_helper_default_reason_v3:" + JSON.stringify([profile.empId, profile.empNo]);
}
var DEFAULT_REASON = "加班";
var EHR_BASE_URL = "https://ehr.want-want.com";
var HOLIDAY_API_URL = "https://api.apisbo.com/holidays/batch";
var state = {
  revision: 0,
  ready: false,
  saving: false,
  applied: null,
  holidays: new Map(),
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
  return getTodayShanghai();
}
function escapeHtml(str) {
  return String(str ?? "").replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;").replaceAll("'", "&#39;");
}
function appliedBadgeHtml(rec) {
  const tags = [];
  if (rec.applied) {
    const title = [rec.applied.fromNo, rec.applied.abstract].filter(Boolean).join(" · ");
    const label = rec.applied.caution || `已申请·${rec.applied.statusLabel}`;
    tags.push(`<span class="applied-tag" title="${escapeHtml(title)}">${escapeHtml(label)}</span>`);
  }
  if (rec.draftStatus) {
    const color = rec.draftStatus === "待核对" ? "tag-adjust" : "tag-weekend";
    tags.push(`<span class="applied-tag ${color}">${escapeHtml(rec.draftStatus)}</span>`);
  }
  return tags.join("");
}
function parseDateTimeToMinutes(dtStr) {
  const m = String(dtStr || "").trim().match(/^(\d{4}-\d{2}-\d{2})\s+(\d{2}):(\d{2})$/);
  if (!m || !ehrTime(dtStr)) return null;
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
  const startMin = dayCategory === "workday" ? Math.max(WORKDAY_START_MINUTES, s.minutes) : s.minutes;
  const endMin = dayDiff * 24 * 60 + e.minutes;
  if (endMin <= startMin) return 0;
  if (dayCategory !== "workday") {
    // 编辑周末或节假日时间也必须先分别取整，再扣除休息时间。
    // 23:45 向上取整后是次日 00:00，重新编辑时仍应扣除 00:00–00:30。
    const offset = startMin < CROSS_MIDNIGHT_CUTOFF_MINUTES ? 1440 : 0;
    return calculateDayOvertime(offset ? addDaysIso(s.date, -1) : s.date,
      [formatMinutesToHHMM(startMin + offset), formatMinutesToHHMM(endMin + offset)], dayCategory).overtimeHours;
  }
  const span = endMin - startMin - calcMidnightBreakMinutes(startMin, endMin);
  return span >= 60 ? Math.floor(span / STEP_MINUTES) * 0.5 : 0;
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
  if (views && els.workAlert.getBoundingClientRect().bottom < 60) toast(msg);
}
function setStage(stage) {
  const isWorkspace = stage === "workspace";
  els.authView.classList.toggle("hidden", isWorkspace);
  els.workspaceView.classList.toggle("hidden", !isWorkspace);
  byId("accountToggle").classList.toggle("hidden", !isWorkspace);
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
    btn.setAttribute("aria-pressed",String(btn.dataset.mode === mode));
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
    if (state.showValidation && !missingReasons) {
      state.showValidation = false;
      if (state.queryMessage) {
        els.workAlert.textContent = state.queryMessage.text;
        els.workAlert.className = state.queryMessage.style;
      }
    }
  }
  const vis = getVisibleRecords().filter((r) => !skipBulk(r));
  els.checkAll.checked = vis.length > 0 && vis.every((r) => r.selected);
  if (activeView === "overtime") refreshWorkspace();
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
  if (rec.manual) return "手动";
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
        <td colspan="8" class="empty-cell">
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
            <button type="button" class="del-btn" title="移除此行" aria-label="移除 ${escapeHtml(r.date)} 的记录"><svg class="icon" aria-hidden="true"><use href="#ic-trash"/></svg></button>
          </td>
        </tr>
      `;
  }).join("");
  updateStats();
}
// 加载与保存互斥。查询结果只允许由发起它的账号和请求写回。
function updateControls() {
  const locked = !state.ready || state.saving;
  for (const section of els.workspaceView.querySelectorAll(".table-bar,.table-wrap,.ledger-foot")) {
    section.inert = locked;
  }
  for (const button of [els.btnSubmitDraft, els.btnSubmitLeave, els.btnSubmitMissing,
    els.btnAddRow, els.btnExportCsv, els.btnCopyTsv]) button.disabled = locked;
  els.workspaceView.querySelector(".query-rail").inert = state.saving;
  els.btnSwitchAccount.disabled = els.btnSyncCookieNav.disabled = state.saving;
}
function clearAttendance() {
  state.ready = false;
  byId("queryFailure").hidden = true;
  state.queryMessage = null;
  if (views) {
    toast("");
    for (const view of Object.values(views)) view.only.checked = false;
    byId("bars").replaceChildren();
  }
  state.records = [];
  state.leaveRecords = [];
  state.missingRecords = [];
  state.applied = null;
  state.holidays = new Map();
  state.showValidation = false;
  state.rangeDescription = "";
  state.actualDateRange = { start: null, end: null };
  els.metricRange.textContent = "-";
  renderTable();
  renderLeaveMissing();
  updateControls();
}
function resetAccount() {
  state.revision++;
  if (views) {
    toast("");
    hideAccount();
    byId("draftRows").replaceChildren();
    byId("cookieStatusText").textContent = "登录 EHR 后，返回此页读取登录状态。";
  }
  state.profile = null;
  state.token = "";
  clearAttendance();
  renderProfile({});
  closeModals();
  showNotice("");
  els.btnConnect.disabled = els.btnAutoCookie.disabled = false;
  els.btnAutoCookie.textContent = "读取浏览器登录状态";
  els.btnQueryAttendance.disabled = false;
  els.btnQueryAttendance.textContent = "获取打卡记录";
  els.tableLoading.classList.add("hidden");
  els.tableWrap.classList.remove("hidden");
  els.tokenInput.value = "";
  els.tokenInput.type = "password";
  els.btnToggleToken.textContent = "显示";
  els.tokenDetected.classList.add("hidden");
  els.leaveBatchReasonInput.value = els.missingBatchReasonInput.value = "";
  els.batchReasonInput.value = DEFAULT_REASON;
  for (const el of [els.draftModalJson, els.draftModalRef, els.draftModalMessage, els.savingSummary, els.tableLoadingText]) el.textContent = "";
  setStage("auth");
}
async function connectAndFetchProfile(rawInput, sourceLabel) {
  if (state.saving) return;
  const token = normalizeMchrToken(rawInput ?? els.tokenInput.value);
  if (!token) {
    showAuthError("\u672A\u8BFB\u53D6\u5230\u6709\u6548 MCHR Token\uFF0C\u8BF7\u5148\u767B\u5F55 ehr.want-want.com \u6216\u624B\u52A8\u7C98\u8D34 Token\u3002");
    return;
  }
  resetAccount();
  const revision = state.revision;
  els.tokenInput.value = token;
  showAuthError("");
  els.btnConnect.disabled = true;
  els.btnAutoCookie.disabled = true;
  els.btnAutoCookie.textContent = "正在验证身份…";
  try {
    const profile = await fetchEmployeeProfile(token, EHR_BASE_URL);
    if (revision !== state.revision) return;
    state.token = token;
    els.tokenInput.value = "";
    state.profile = profile;
    els.batchReasonInput.value = localStorage.getItem(reasonStorageKey(profile)) || DEFAULT_REASON;
    renderProfile(profile);
    setStage("workspace");
  } catch (err) {
    if (revision === state.revision) showAuthError(err instanceof Error ? err.message : String(err));
    return;
  } finally {
    if (revision === state.revision) {
      els.btnConnect.disabled = els.btnAutoCookie.disabled = false;
      els.btnAutoCookie.textContent = "读取浏览器登录状态";
    }
  }
  await fetchAttendanceData(sourceLabel);
}
async function tryAutoConnectFromCookie(silentIfMissing = false) {
  els.cookieStatusText.textContent = "\u6B63\u5728\u8BFB\u53D6\u5F53\u524D\u6D4F\u89C8\u5668 ehr.want-want.com \u767B\u5F55\u6001...";
  const revision = state.revision;
  const cookieToken = await readEhrCookieToken();
  if (revision !== state.revision || state.saving) return;
  if (!cookieToken) {
    els.cookieStatusText.textContent = "请先登录 EHR，再返回此页读取登录状态。";
    if (!silentIfMissing) {
      const message = "未检测到 EHR 登录状态，请确认已在当前浏览器登录。";
      if (state.profile) showNotice(message, "warning");
      else showAuthError(message);
    }
    return;
  }
  await connectAndFetchProfile(cookieToken);
}
async function fetchAttendanceData(prefixMsg) {
  if (state.saving) return;
  if (!state.token || !state.profile) {
    setStage("auth");
    return;
  }
  showNotice("");
  const revision = ++state.revision;
  const { token, profile } = state;
  clearAttendance();
  els.btnQueryAttendance.disabled = true;
  els.btnQueryAttendance.textContent = "\u83B7\u53D6\u4E2D...";
  els.tableLoadingText.textContent = "正在查询打卡、节假日和申请记录…";
  els.tableLoading.classList.remove("hidden");
  els.tableWrap.classList.add("hidden");
  try {
    const defaultReason = (els.batchReasonInput.value || localStorage.getItem(reasonStorageKey(profile)) || "").trim() || DEFAULT_REASON;
    const appliedPromise = fetchAppliedFlows(token, EHR_BASE_URL, profile.empId);
    const attendance = await fetchAttendancePunches(
      token,
      {
        mode: state.mode,
        anchorDate: els.anchorDateInput.value,
        month: els.monthInput.value,
        startDate: els.startDateInput.value,
        endDate: els.endDateInput.value
      },
      EHR_BASE_URL
    );
    if (revision !== state.revision) return;
    const rangeStart = attendance.filterStart;
    const rangeEnd = attendance.filterEnd < getTodayShanghai() ? attendance.filterEnd : getTodayShanghai();
    const allRangeDates = [];
    if (rangeStart && rangeEnd) {
      for (let d = rangeStart; d <= rangeEnd; d = addDaysIso(d, 1)) allRangeDates.push(d);
    }
    const uniqueDates = Array.from(new Set([...attendance.punches.map((p) => p.CARDDATE), ...allRangeDates]));
    const { map: holidayMap, warning: holidayWarning } = await fetchHolidayMap(
      uniqueDates,
      HOLIDAY_API_URL
    );
    if (revision !== state.revision) return;
    const records = buildOvertimeRecords(
      attendance.punches,
      holidayMap,
      profile,
      defaultReason,
      attendance.filterEnd
    );
    const lm = buildLeaveAndMissingRecords(attendance.punches, holidayMap, profile, rangeStart, rangeEnd);
    const applied = await appliedPromise;
    if (revision !== state.revision) return;
    const detailStats = await enrichAppliedFlowDetails(token, EHR_BASE_URL, profile.empId, applied.rows, rangeStart, rangeEnd, revision);
    if (revision !== state.revision) return;
    const parsedApplied = parseAppliedFlowRows(applied.rows, rangeStart, rangeEnd);
    const appliedCount = applyAppliedMarks(records, lm.leave, lm.missing, parsedApplied);
    state.applied = parsedApplied;
    state.holidays = holidayMap;
    state.records = records;
    state.leaveRecords = lm.leave;
    state.missingRecords = lm.missing;
    for (const r of [...records, ...lm.leave, ...lm.missing]) restoreDraftStatus(r, true);
    renderLeaveMissing();
    state.showValidation = false;
    state.rangeDescription = attendance.rangeDescription;
    state.actualDateRange = attendance.actualDateRange;
    els.metricRange.textContent = `${rangeStart} 至 ${attendance.filterEnd}`;
    renderTable();
    state.chartRange = {start: rangeStart, end: attendance.filterEnd};
    state.ready = true;
    refreshWorkspace();

    const appliedNotes = [`查到 ${applied.rows.length} 张申请，读取 ${detailStats.succeeded} 张明细${detailStats.failed > 0 ? `（${detailStats.failed} 张明细读取失败，已按摘要匹配）` : ""}`];
    if (detailStats.skipped) appliedNotes.push(`${detailStats.skipped} 张申请缺少可用类型或明细标识，防重可能不完整，请核对`);
    if (appliedCount > 0) appliedNotes.push(`已跳过 ${appliedCount} 条已申请或需核对的记录`);
    if (parsedApplied.unmatched > 0) appliedNotes.push(`有 ${parsedApplied.unmatched} 张已申请单据未能自动匹配，请人工核对`);
    if (applied.errors.length > 0) appliedNotes.push(`${applied.errors.join("、")}，已申请标记可能不完整，请人工核对`);
    const pending = [...records, ...lm.leave, ...lm.missing].filter((r) => r.draftStatus === "待核对").length;
    if (pending) appliedNotes.push(`有 ${pending} 条草稿待核对，请先查看 EHR 草稿箱`);
    const appliedWarn = pending > 0 || detailStats.skipped > 0 || detailStats.failed > 0 || parsedApplied.unmatched > 0 || applied.errors.length > 0;
    if (records.length === 0) {
      showNotice([`所选区间没有打卡记录，已按工作日识别 ${lm.missing.length} 次缺卡。请核对请假、出差和实际排班。`, holidayWarning, ...appliedNotes].filter(Boolean).join("　"), "warning");
    } else {
      showNotice(
        [`已获取 ${records.length} 个打卡日。`, holidayWarning, ...appliedNotes].filter(Boolean).join("　"),
        holidayWarning || appliedWarn ? "warning" : "success"
      );
    }
    state.queryMessage = {text:els.workAlert.textContent, style:els.workAlert.className};
  } catch (err) {
    if (revision !== state.revision) return;
    clearAttendance();
    byId("queryFailure").hidden = false;
    const msg = err instanceof Error ? err.message : String(err);
    showNotice(msg, "error");
    if (/Token|登录已过期/.test(msg)) {
      resetAccount();
      showAuthError(msg);
    }
  } finally {
    if (revision === state.revision) {
      updateControls();
      els.btnQueryAttendance.disabled = false;
      els.btnQueryAttendance.textContent = "获取打卡记录";
      els.tableLoading.classList.add("hidden");
      els.tableWrap.classList.remove("hidden");
    }
  }
}
// 按真实接口阶段更新，不根据经过秒数猜测保存结果。
function savingStep(index) {
  if (!state.saving || !views) return;
  els.savingSteps.querySelectorAll("li").forEach((li, i) => {
    li.classList.toggle("active", i === index);
    li.classList.toggle("done", i < index);
  });
}
function startSavingProgress(kind, count) {
  if (!views) return () => {};
  els.savingSummary.textContent = `正在处理 ${count} 条${kind}记录`;
  els.savingSteps.querySelectorAll("li")[1].hidden = kind === "未打卡";
  els.savingElapsed.textContent = "已等待 0 秒";
  savingStep(0);
  openModal(els.savingModal);
  const started = Date.now();
  const timer = window.setInterval(() => {
    els.savingElapsed.textContent = `已等待 ${Math.floor((Date.now() - started) / 1000)} 秒`;
  }, 500);
  return () => {
    window.clearInterval(timer);
    dismissModal(els.savingModal);
  };
}
// 当前页面内按员工、类型、时段记住已发送结果，重新查询和全选均不自动重发。
const draftHistory = new Map();
function draftKey(r) {
  if (r.cardType) return JSON.stringify([r.empId, r.empNo, r.cardType, ehrTime(r.start).slice(0, 10)]);
  return JSON.stringify([r.empId, r.empNo, r.overtimeStart !== undefined ? "加班" : "请假",
    ehrTime(r.overtimeStart ?? r.start), ehrTime(r.overtimeEnd ?? r.end)]);
}
function restoreDraftStatus(r, reload = false) {
  const last = draftHistory.get(draftKey(r));
  r.draftStatus = last?.status;
  if (!last) return;
  r.selected = false;
  if (reload) {
    r.reason = last.reason;
    if (last.leaveType !== undefined) {
      r.leaveType = last.leaveType;
      r.hours = last.amount;
    } else if (r.overtimeStart) r.overtimeHours = last.amount;
  }
}
function skipBulk(r) {
  return !!(r.applied || r.draftStatus);
}
function recordDraftResult(records, rows, result, summary) {
  if (result.ref) summary.refs.push(result.ref);
  if (result.issue) summary.issue = result.issue;
  if (result.extra) summary.extra = true;
  records.forEach((r, i) => {
    const confirmed = result.matches[i];
    let status = "待核对";
    if (result.rejected) status = "保存失败";
    else if (confirmed && !result.extra) status = "已存草稿";
    if (!result.rejected) {
      draftHistory.set(draftKey(r), {
        status, reason: rows[i].REASON ?? rows[i].NOTCLOCKIN ?? r.reason, leaveType: r.leaveType,
        amount: confirmed ? Number(rows[i].AMOUNT) : (r.hours ?? r.overtimeHours)
      });
      restoreDraftStatus(r, confirmed);
    }
    if (confirmed) {
      if (r.overtimeStart && !rows[i].UNIT) summary.unitUnavailable = true;
      summary.count++;
      summary.hours += Number(rows[i].AMOUNT || 0);
    }
    summary.details.push({
      日期: r.date, 类型: r.cardLabel ?? (r.leaveType !== undefined ? LEAVE_TYPES[r.leaveType].label : "加班"),
      开始: r.overtimeStart ?? r.start, 结束: r.overtimeEnd ?? r.end,
      已确认时数: confirmed && !r.cardType ? Number(rows[i].AMOUNT) : undefined,
      事由: rows[i].REASON ?? rows[i].NOTCLOCKIN ?? r.reason, 状态: status
    });
  });
}
function showDraftResult(kind, selected, summary) {
  const { count, hours, refs, details, issue } = summary;
  const total = selected.length;
  const complete = count === total && !issue;
  const pending = details.filter((d) => d.状态 === "待核对").length;
  const failed = details.filter((d) => d.状态 === "保存失败").length;
  let title = "结果待核对";
  if (complete) title = "保存成功";
  else if (!summary.extra && count && count < total) title = "部分保存";
  else if (failed) title = "保存失败";
  const parts = [`${kind}草稿明细匹配 ${count}/${total} 条`];
  if (kind !== "未打卡" && count) parts.push(`已确认合计 ${Number(hours.toFixed(2))} 小时`);
  if (summary.unitUnavailable) parts.push("加班表单未提供独立单位字段，已按时数核对");
  if (issue) parts.push(issue);
  if (pending) parts.push(`${pending} 条待核对，请先查看 EHR 草稿箱，避免重复保存`);
  if (failed) parts.push(`${failed} 条失败`);
  if (details.length < total) parts.push(`${total - details.length} 条尚未发送`);
  if (complete) parts.push("请前往 EHR 草稿箱核对后自行发起");
  const message = parts.join("。") + "。";
  showNotice(message, complete ? "success" : failed ? "error" : "warning");
  els.draftModalTitle.textContent = `${title} · ${kind}草稿`;
  els.draftModalMessage.textContent = message;
  els.draftModalSummary.textContent = "本次发送明细及回查结果";
  els.draftModalActions.classList.remove("hidden");
  els.draftModalRef.textContent = refs.length ? `流程单号 ${[...new Set(refs)].join("、")}` : "";
  els.draftModalJson.textContent = JSON.stringify(details, null, 2);
  if (views) {
    els.draftModalMessage.className = complete ? "notice-success" : failed ? "notice-error" : "notice-warning";
    els.draftModal.querySelector(".raw").open = false;
    byId("draftRows").innerHTML = details.map((r) => {
      const status = r.状态 === "已存草稿" ? "tag-weekend" : r.状态 === "保存失败" ? "tag-holiday" : "tag-adjust";
      const end = r.开始.slice(0, 10) === r.结束.slice(0, 10) ? r.结束.slice(11) : r.结束;
      const duration = r.已确认时数 == null ? "" : ` · ${r.已确认时数} 小时`;
      return `<div class="result-row"><div>${escapeHtml(r.开始)} – ${escapeHtml(end)}${duration}<small>${escapeHtml(r.类型)} · ${escapeHtml(r.事由)}</small></div><b class="${status}">${escapeHtml(r.状态)}</b></div>`;
    }).join("");
  }
  openModal(els.draftModal);
}
async function submitSelected(kind, list, save) {
  if (state.saving || !state.ready || !state.token || !state.profile) return;
  const selected = list.filter((r) => r.selected);
  if (!selected.length) return showNotice(`请至少勾选一条${kind}记录。`, "warning");
  const empId = Number(state.profile.empId);
  if (!Number.isSafeInteger(empId) || empId <= 0 || !state.profile.empNo ||
      selected.some((r) => r.empId !== state.profile.empId || r.empNo !== state.profile.empNo)) {
    showNotice("员工信息缺失或与当前账号不一致，请重新获取打卡记录。", "error");
    return;
  }
  try {
    validateBatch(kind, selected);
  } catch (err) {
    showNotice(err.message, "error");
    return;
  }
  if (selected.some((r) => draftHistory.has(draftKey(r))) &&
      !window.confirm("选中记录包含已保存或待核对的草稿。请先核对 EHR 草稿箱，确认仍要重新创建吗？")) return;
  state.saving = true;
  updateControls();
  const summary = { count: 0, hours: 0, details: [], refs: [], issue: "" };
  try {
    const stop = startSavingProgress(kind, selected.length);
    try {
      await save(selected, empId, summary);
    } finally {
      stop();
    }
    showDraftResult(kind, selected, summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (summary.details.length) {
      summary.issue = message;
      showDraftResult(kind, selected, summary);
    } else showNotice(message, "error");
  } finally {
    state.saving = false;
    renderTable();
    renderLeaveMissing();
    updateControls();
  }
}
async function submitDraft() {
  if (state.records.some((r) => r.selected && !String(r.reason || "").trim())) {
    state.showValidation = true;
    renderTable();
    showNotice("请补全已勾选记录的加班事由。", "error");
    els.tableBody.querySelector(".reason-edit.invalid")?.focus();
    return;
  }
  return submitSelected("加班", state.records, async (selected, empId, summary) => {
    const { result, rows } = await submitOvertimeDraft(state.token, selected, state.profile, EHR_BASE_URL);
    recordDraftResult(selected, rows, result, summary);
  });
}
function exportCsv() {
  if (!state.ready || state.saving) return;
  const selected = state.records.filter((r) => r.selected);
  const rows = selected.length > 0 ? selected : getVisibleRecords();
  if (!rows.length || (!selected.length && views.overtime.only.checked)) return toast("请先选择加班记录");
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
  toast(`已导出 ${rows.length} 条加班记录`);
}
async function copyTsv() {
  if (!state.ready || state.saving) return;
  const selected = state.records.filter((r) => r.selected);
  const rows = selected.length > 0 ? selected : getVisibleRecords();
  if (!rows.length || (!selected.length && views.overtime.only.checked)) return toast("请先选择加班记录");
  const lines = [
    ["\u65E5\u671F-\u7C7B\u578B", "\u5DE5\u53F7", "\u59D3\u540D", "\u52A0\u73ED\u5F00\u59CB\u65F6\u95F4", "\u52A0\u73ED\u7ED3\u675F\u65F6\u95F4", "\u52A0\u73ED\u65F6\u6570", "\u52A0\u73ED\u4E8B\u7531"].join("	"),
    ...rows.map(
      (r) => [r.dateWithType, r.empDisplay, r.empName, r.overtimeStart, r.overtimeEnd, r.overtimeHours, r.reason].join("	")
    )
  ];
  try {
    await navigator.clipboard.writeText(lines.join("\n"));
    toast(`已复制 ${rows.length} 条记录`);
  } catch {
    showNotice("\u6D4F\u89C8\u5668\u672A\u5141\u8BB8\u5199\u5165\u526A\u8D34\u677F\uFF0C\u8BF7\u4F7F\u7528\u300C\u5BFC\u51FA CSV\u300D\u3002", "warning");
  }
}
function addManualRow() {
  if (!state.ready || state.saving) return;
  const today = getTodayIso();
  const profile = state.profile;
  const day = state.holidays.get(today) ?? buildFallbackHolidayInfo(today);
  state.records.unshift({
    id: `manual_${Date.now()}`,
    date: today,
    dayCategory: day.dayCategory,
    dayLabel: day.dayLabel,
    dateWithType: day.dateWithType,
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
  restoreDraftStatus(state.records[0]);
  if (views) views.overtime.only.checked = false;
  renderTable();
  els.tableBody.querySelector(".input-start")?.focus();
}
let modalOrigin;
function openModal(el) {
  el.classList.remove("hidden");
  el.setAttribute("aria-hidden", "false");
  if (!views) return;
  toast("");
  modalOrigin = el === els.draftModal
    ? views[activeView].panel.querySelector(".ledger-foot button")
    : document.activeElement;
  for (const region of document.querySelectorAll("body > main, body > header")) region.inert = true;
  el.querySelector(".modal-body").scrollTop = 0;
  (el.querySelector(".modal-close") || el).focus({ preventScroll: true });
}
function dismissModal(el) {
  if (!views || el.classList.contains("hidden")) return;
  el.classList.add("hidden");
  el.setAttribute("aria-hidden", "true");
  for (const region of document.querySelectorAll("body > main, body > header")) region.inert = false;
  modalOrigin?.focus({ preventScroll: true });
  modalOrigin = null;
}
function closeModals() {
  dismissModal(els.rulesModal);
  dismissModal(els.draftModal);
}

// ===== 迟到调休请假 + 未打卡 =====
function buildLeaveAndMissingRecords(punches, holidayMap, profile, rangeStart, rangeEnd) {
  const leave = [];
  const missing = [];
  if (!rangeStart || !rangeEnd) return { leave, missing };
  const byDate = groupPunches(punches);
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  const today = formatUtcDate(now);
  const clock = now.getUTCHours() * 60 + now.getUTCMinutes();
  const owner = { empId: profile.empId, empNo: profile.empNo };
  const end = rangeEnd < today ? rangeEnd : today;
  for (let date = rangeStart; date <= end; date = addDaysIso(date, 1)) {
    const info = holidayMap.get(date) ?? buildFallbackHolidayInfo(date);
    if (info.dayCategory !== "workday") continue;
    const times = byDate.get(date) ?? [];
    const mins = times.map(parseTimeToMinutes);
    const morning = mins.find((m) => m < 12 * 60);
    const evening = [...mins].reverse().find((m) => m >= 12 * 60);
    const punchText = times.length ? times.map((t) => t.startsWith("次日") ? t.slice(0, 7) : t.slice(0, 5)).join(" / ") : "无打卡";
    if (morning !== undefined && morning > 8 * 60 + 30) {
      const endMin = Math.min(Math.ceil(morning / 30) * 30, 17 * 60 + 30);
      if (endMin > 8 * 60 + 30) {
        leave.push({
          ...owner, id: "leave_" + date, date, firstPunch: times[mins.indexOf(morning)].slice(0, 5),
          start: date + " 08:30", end: date + " " + formatMinutesToHHMM(endMin),
          hours: (endMin - (8 * 60 + 30)) / 60, reason: "调休", leaveType: 0, selected: true
        });
      }
    }
    if (morning === undefined && (date < today || clock >= 8 * 60 + 30)) {
      missing.push({ ...owner, id: "miss_am_" + date, date, cardType: "cardXType1", cardLabel: "上班（早卡）",
        punchText, start: date + " 08:30", end: date + " 17:30", reason: "漏打卡", selected: true });
    }
    if (evening === undefined && (date < today || clock >= 17 * 60 + 30)) {
      missing.push({ ...owner, id: "miss_pm_" + date, date, cardType: "cardXType2", cardLabel: "下班（晚卡）",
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
  const freeL = L.filter((r) => !skipBulk(r)), freeM = M.filter((r) => !skipBulk(r));
  els.leaveCheckAll.checked = freeL.length > 0 && freeL.every((r) => r.selected);
  els.missingCheckAll.checked = freeM.length > 0 && freeM.every((r) => r.selected);
  if (activeView !== "overtime") refreshWorkspace();
}
function originalPunchLabel(row) {
  const source = row.originalDate && row.originalDate !== row.date ? `原 ${row.originalDate} · ` : "";
  return source + (row.punchText ?? row.firstPunch);
}
function renderLeaveMissing() {
  const L = state.leaveRecords, M = state.missingRecords;
  els.leaveCount.textContent = String(L.length);
  els.missingCount.textContent = String(M.length);
  els.leaveTableBody.innerHTML = L.length ? L.map((r) => `<tr data-id="${r.id}" class="${r.applied ? "row-applied" : ""}">
    <td class="c-check"><input type="checkbox" class="lm-check" data-kind="leave" ${r.selected ? "checked" : ""} /></td>
    <td class="c-date"><span class="date-iso">${r.date}</span> <span class="date-wk">${getWeekdayLabel(r.date)}</span>${appliedBadgeHtml(r)}</td>
    <td><select class="cell-edit lm-leavetype" data-kind="leave">${LEAVE_TYPES.map((t,i)=>`<option value="${i}" ${ (r.leaveType||0)===i ? "selected":""}>${t.label}</option>`).join("")}</select></td>
    <td class="c-punch"><span class="mono-text">${escapeHtml(originalPunchLabel(r))}</span></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-start" data-kind="leave" value="${escapeHtml(r.start)}" /></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-end" data-kind="leave" value="${escapeHtml(r.end)}" /></td>
    <td class="c-hours"><input type="number" step="0.5" min="0" class="cell-edit hours-edit lm-hours" data-kind="leave" value="${r.hours}" /></td>
    <td class="c-reason"><input type="text" class="reason-edit lm-reason" data-kind="leave" value="${escapeHtml(r.reason)}" /></td></tr>`).join("")
    : `<tr><td colspan="8" class="empty-cell">当前区间无迟到请假记录。</td></tr>`;
  els.missingTableBody.innerHTML = M.length ? M.map((r) => `<tr data-id="${r.id}" class="${r.applied ? "row-applied" : ""}">
    <td class="c-check"><input type="checkbox" class="lm-check" data-kind="missing" ${r.selected ? "checked" : ""} /></td>
    <td class="c-date"><span class="date-iso">${r.date}</span> <span class="date-wk">${getWeekdayLabel(r.date)}</span>${appliedBadgeHtml(r)}</td>
    <td>${r.cardLabel}</td>
    <td class="c-punch"><span class="mono-text">${escapeHtml(originalPunchLabel(r))}</span></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-start" data-kind="missing" value="${escapeHtml(r.start)}" /></td>
    <td class="c-dt"><input type="text" class="cell-edit lm-end" data-kind="missing" value="${escapeHtml(r.end)}" /></td>
    <td class="c-reason"><input type="text" class="reason-edit lm-reason" data-kind="missing" value="${escapeHtml(r.reason)}" /></td></tr>`).join("")
    : `<tr><td colspan="7" class="empty-cell">当前区间无未打卡记录。</td></tr>`;
  updateLeaveMissingTotals();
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
  return writeDraft(token, baseUrl, `/be/flow/draft/${flowKey}`, {
    logic: 0,
    bizData: { WF_ACTIONID: 1, WF_ISVIEW: 0, WF_EMPID: empId, WF_NODEID: 1 },
    formData, comments: ""
  }, flowKey === LEAVE_FLOW_KEY ? "SW0513" : "SW0508");
}
async function submitLeaveDraft() {
  return submitSelected("请假", state.leaveRecords, async (selected, empId, summary) => {
    const init = await fetchFlowFormInit(state.token, LEAVE_FLOW_KEY, empId, EHR_BASE_URL);
    savingStep(1);
    const typeIds = resolveLeaveTypeIds(init);
    const unknown = selected.find((r) => !typeIds[r.leaveType||0]);
    if (unknown) throw new Error(`未能从 EHR 请假表单初始化中解析假别「${LEAVE_TYPES[unknown.leaveType||0].label}」的编码（LEAVEID），已中止存草稿。请在 EHR 核对可用假别。`);
    // 逐条触发核验，带回服务端计算的 AMOUNT/UNIT/K_TRIGGS 等字段
    const rows = [];
    for (const r of selected) {
      const reason = r.reason?.trim() || LEAVE_TYPES[r.leaveType || 0].reason;
      const header = sectionOf(init, "SW0512", [{}]);
      const initRow = init?.SW0513?.formList?.[0]?.formData?.ROW_VAL ?? init?.SW0513?.formData ?? {};
      const pRow = `kpkeys@${crypto.randomUUID()}`;
      const detail = {
        data: [{ ...initRow,
          BEGINTIME: toEhrDateTime(r.start), ENDTIME: toEhrDateTime(r.end),
          LEAVEID: typeIds[r.leaveType||0], LEAVEID_TRANSFER: typeIds[r.leaveType||0],
          UNIT: "D0006", AMOUNT: Number(r.hours), REASON: reason,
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
        trigRow = triggerResult(res, "SW0513", r.date);
        if (trigRow && typeof trigRow === "object") {
          detail.data[0] = { ...detail.data[0], ...Object.fromEntries(Object.entries(trigRow).filter(([,v]) => v !== null && v !== undefined)) };
        }
        if (trigRow?.UNIT && trigRow.UNIT !== "D0006") {
          throw new Error(`${r.date} 请假核验单位与申请时数单位不一致，已中止保存。`);
        }
        if (typeof trigRow?.AMOUNT === "number" && trigRow.AMOUNT > 0) break;
      }
      const amount = verifiedHours(trigRow, r.date, "请假");
      const row = {
        ...(trigRow && typeof trigRow === "object" ? trigRow : {}),
        BEGINTIME: toEhrDateTime(r.start), ENDTIME: toEhrDateTime(r.end),
        LEAVEID: typeIds[r.leaveType||0], LEAVEID_TRANSFER: typeIds[r.leaveType||0],
        UNIT: trigRow.UNIT || "D0006", AMOUNT: amount,
        REASON: reason,
        EMPNO: state.profile.empNo, EMPIDS: empId, TITLE: state.profile.name
      };
      delete row.ROW_VAL; delete row.K_PKEYS; delete row.rowKey;
      rows.push(row);
    }
    const formData = { SW0512: sectionOf(init, "SW0512", [{}]), SW0513: sectionOf(init, "SW0513", rows) };
    const result = await saveFlowDraft(state.token, LEAVE_FLOW_KEY, empId, formData, EHR_BASE_URL);
    recordDraftResult(selected, rows, result, summary);
  });
}
async function submitMissingDraft() {
  return submitSelected("未打卡", state.missingRecords, async (selected, empId, summary) => {
    const init = await fetchFlowFormInit(state.token, MISSING_FLOW_KEY, empId, EHR_BASE_URL);
    for (const r of selected) {
      els.savingSummary.textContent = `正在处理第 ${summary.details.length + 1} / ${selected.length} 条未打卡记录`;
      const formData = { SW0508: sectionOf(init, "SW0508", [{
        NOTCLOCKIN: r.reason?.trim() || "漏打卡", CARDXTYPE: r.cardType,
        CARDBEGINTIME: toEhrDateTime(r.start), CARDENDTIME: toEhrDateTime(r.end),
        EMPNO: state.profile.empNo, EMPIDS: empId, REGBY: empId, TITLE: state.profile.name,
        THEME: "未打卡申请"
      }]) };
      const result = await saveFlowDraft(state.token, MISSING_FLOW_KEY, empId, formData, EHR_BASE_URL);
      recordDraftResult([r], formData.SW0508.data, result, summary);
      renderLeaveMissing();
      if (result.issue) break;
    }
  });
}
// 编辑时间后同步行标记，保留当前输入框与光标。
function refreshRowMarks(row, tr, kind) {
  if (kind !== "overtime") {
    const date = ehrTime(row.start).slice(0,10);
    // 只看已选时，避免用户刚改完第一个字段就因命中旧单而隐藏整行。
    if (!date || date !== ehrTime(row.end).slice(0,10)) return;
    // 编辑中两个字段可能尚未对齐。完成同日修改时同步日期、原打卡来源和防重标记。
    if (date !== row.date) {
      row.originalDate ??= row.date;
      row.date = date;
      tr.querySelector(".date-iso").textContent = date;
      tr.querySelector(".date-wk").textContent = getWeekdayLabel(date);
      tr.querySelector(".c-punch span").textContent = originalPunchLabel(row);
      tr.removeAttribute?.("data-labeled");
    }
  }
  if (state.applied) {
    if (kind === "missing") markMissing(row, state.applied);
    else markTimePeriod(row, state.applied[kind]);
  }
  restoreDraftStatus(row);
  tr.querySelectorAll(".applied-tag").forEach((tag) => tag.remove());
  (tr.querySelector(".date-line") || tr.querySelector(".c-date")).insertAdjacentHTML("beforeend", appliedBadgeHtml(row));
  tr.classList.toggle("row-applied", !!row.applied);
  tr.querySelector("input[type=checkbox]").checked = row.selected;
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
    if (state.saving) return;
    resetAccount();
    byId("manualAuth").open = true;
    els.tokenInput.focus();
  });
  document.querySelectorAll(".seg-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const m = btn.dataset.mode;
      if (m) setMode(m);
    });
  });
  els.btnQueryAttendance.addEventListener("click", () => fetchAttendanceData());
  byId("retryQuery").addEventListener("click", () => fetchAttendanceData());
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      document.querySelectorAll(".tab-btn").forEach((b) => {
        b.classList.remove("active");
        b.setAttribute("aria-pressed", String(b === btn));
      });
      btn.classList.add("active");
      state.filter = btn.dataset.filter || "eligible";
      renderTable();
    });
  });
  els.btnApplyReason.addEventListener("click", () => {
    const val = els.batchReasonInput.value.trim();
    if (!val) return toast("请先填写加班事由");
    if (!state.records.some((r) => r.selected)) return toast("请先勾选加班记录");
    localStorage.setItem(reasonStorageKey(state.profile), val);
    let count = 0;
    for (const r of state.records) {
      if (r.selected) {
        r.reason = val;
        count++;
      }
    }
    renderTable();
    toast(`已更新 ${count} 条加班事由`);
  });
  els.btnAddRow.addEventListener("click", addManualRow);
  els.btnCopyTsv.addEventListener("click", copyTsv);
  els.btnExportCsv.addEventListener("click", exportCsv);
  els.btnSubmitDraft.addEventListener("click", submitDraft);
  els.btnSubmitLeave.addEventListener("click", submitLeaveDraft);
  els.btnSubmitMissing.addEventListener("click", submitMissingDraft);
  const toggleAllSkipApplied = (list, checked) => list.forEach((r) => { if (checked && skipBulk(r)) return; r.selected = checked; });
  els.leaveCheckAll.addEventListener("change", () => { toggleAllSkipApplied(state.leaveRecords, els.leaveCheckAll.checked); renderLeaveMissing(); });
  els.missingCheckAll.addEventListener("change", () => { toggleAllSkipApplied(state.missingRecords, els.missingCheckAll.checked); renderLeaveMissing(); });
  const setLeaveTypeBatch = (idx) => {
    const sel = state.leaveRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改假别的请假记录。", "warning"); return; }
    sel.forEach((r) => { r.leaveType = idx; if (DEFAULT_LEAVE_REASONS.includes(r.reason)) r.reason = LEAVE_TYPES[idx].reason; });
    renderLeaveMissing();
    toast(`已将 ${sel.length} 条记录改为${LEAVE_TYPES[idx].label}`);
  };
  els.btnLeaveAllTiaoxiu?.addEventListener("click", () => setLeaveTypeBatch(0));
  els.btnLeaveAllShijia?.addEventListener("click", () => setLeaveTypeBatch(1));
  els.btnLeaveAllNianjia?.addEventListener("click", () => setLeaveTypeBatch(2));
  els.btnLeaveApplyReason?.addEventListener("click", () => {
    const val = els.leaveBatchReasonInput.value.trim();
    if (!val) { showNotice("请先填写要批量填入的请假事由。", "warning"); return; }
    const sel = state.leaveRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改事由的请假记录。", "warning"); return; }
    sel.forEach((r) => r.reason = val); renderLeaveMissing(); toast(`已更新 ${sel.length} 条记录`);
  });
  els.missingApplyReason?.addEventListener("click", () => {
    const val = els.missingBatchReasonInput.value.trim();
    if (!val) { showNotice("请先填写要批量填入的未打卡原因。", "warning"); return; }
    const sel = state.missingRecords.filter((r) => r.selected);
    if (!sel.length) { showNotice("请先勾选要改原因的未打卡记录。", "warning"); return; }
    sel.forEach((r) => r.reason = val); renderLeaveMissing(); toast(`已更新 ${sel.length} 条记录`);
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
    if (e.target.matches(".lm-start,.lm-end")) refreshRowMarks(rec, tr, kind);
    updateLeaveMissingTotals();
  };
  els.leaveTableBody.addEventListener("input", lmHandler);
  els.missingTableBody.addEventListener("input", lmHandler);
  els.checkAll.addEventListener("change", () => {
    const checked = els.checkAll.checked;
    for (const r of getVisibleRecords()) { if (checked && skipBulk(r)) continue; r.selected = checked; }
    renderTable();
  });
  els.tableBody.addEventListener("input", (e) => {
    const target = e.target;
    const tr = target.closest("tr");
    const rec = state.records.find((r) => r.id === tr?.dataset.id);
    if (!rec || !tr) return;
    if (target.classList.contains("input-start")) {
      rec.overtimeStart = target.value;
      const start = ehrTime(target.value);
      const date = start && start.slice(11, 16) < "04:00" ? addDaysIso(start.slice(0, 10), -1) : start.slice(0, 10);
      if (date && date !== rec.date) {
        const day = state.holidays.get(date) ?? buildFallbackHolidayInfo(date);
        Object.assign(rec, { date, dayCategory: day.dayCategory, dayLabel: day.dayLabel, dateWithType: day.dateWithType });
        tr.querySelector(".date-iso").textContent = date;
        tr.querySelector(".date-wk").textContent = getWeekdayLabel(date);
        const tag = tr.querySelector(".day-tag");
        tag.textContent = shortDayTag(rec);
        tag.title = rec.dayLabel;
        tag.className = "day-tag " + tagClass(rec);
      }
      refreshRowMarks(rec, tr, "overtime");
      rec.overtimeHours = recalcHoursByRule(rec.dayCategory, rec.overtimeStart, rec.overtimeEnd);
      const hrsEl = tr.querySelector(".input-hours");
      if (hrsEl) hrsEl.value = String(rec.overtimeHours);
      updateStats();
    } else if (target.classList.contains("input-end")) {
      rec.overtimeEnd = target.value;
      refreshRowMarks(rec, tr, "overtime");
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
    const index = state.records.findIndex((r) => r.id === tr?.dataset.id);
    if (index < 0) return;
    const revision = state.revision;
    const [removed] = state.records.splice(index, 1);
    renderTable();
    toast(`已移除 ${removed.date} 的记录`, () => {
      if (revision !== state.revision || state.saving) return;
      state.records.splice(index, 0, removed);
      renderTable();
    });
  });
  els.btnRules.addEventListener("click", () => openModal(els.rulesModal));
  document.querySelectorAll("[data-close-modal]").forEach((el) => {
    el.addEventListener("click", closeModals);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { hideAccount(); closeModals(); }
  });
}
// 三类明细继续使用各自的业务记录，切换视图不重建表格。
let views, activeView = "overtime", noticeTimer;
function hideAccount() {
  byId("account").classList.remove("open");
  byId("accountToggle").setAttribute("aria-expanded", "false");
}
function chooseView(key) {
  if (state.queryMessage && key !== activeView) {
    els.workAlert.textContent = state.queryMessage.text;
    els.workAlert.className = state.queryMessage.style;
  }
  toast("");
  activeView = key;
  for (const [name, view] of Object.entries(views)) {
    view.panel.hidden = key !== name;
    view.breakdown.hidden = key !== name;
    if (key === name) view.button.setAttribute("aria-current", "page");
    else view.button.removeAttribute("aria-current");
  }
  byId("viewTitle").textContent = views[key].title;
  refreshWorkspace();
  hideAccount();
  window.scrollTo(0, 0);
}
function toast(message, undo) {
  const box = byId("toast");
  box.textContent = message;
  box.hidden = !message;
  clearTimeout(noticeTimer);
  if (undo) {
    const action = document.createElement("button");
    action.textContent = "撤销";
    action.addEventListener("click", () => { toast(""); undo(); }, {once:true});
    box.appendChild(action);
  }
  if (message) noticeTimer = setTimeout(() => { box.hidden = true; }, undo ? 6000 : 2400);
}
function refreshWorkspace() {
  if (!views) return;
  byId("navOvertime").textContent = els.countEligible.textContent;
  const view = views[activeView];
  const records = view.records();
  const selected = records.filter((r) => r.selected);
  const selectable = records.filter((r) => !skipBulk(r));
  view.all.disabled = view.only.checked && !selected.length;
  if (view.only.checked) view.all.checked = selected.length > 0;
  view.all.indeterminate = !view.all.checked && selectable.some((r) => r.selected);
  if (activeView === "overtime") {
    const hidden = Number(els.submitCount.textContent) - selected.length;
    byId("hiddenCount").textContent = hidden > 0 ? `含「全部打卡日」中的另外 ${hidden} 条` : "";
  }
  const rows = view.body.querySelectorAll("tr[data-id]");
  rows.forEach((tr, i) => {
    tr.hidden = view.only.checked && !records[i]?.selected;
    if (!tr.hasAttribute("data-labeled")) {
      tr.dataset.labeled = "true";
      for (const cell of tr.cells) {
        const label = view.head[cell.cellIndex].innerText.trim() || view.head[cell.cellIndex].textContent.trim();
        cell.dataset.label = label;
        const input = cell.querySelector("input,select");
        if (input) input.setAttribute("aria-label", (cell.cellIndex ? label : "选择") + " " + records[i]?.date);
      }
    }
  });
  view.panel.querySelector(".no-selected").hidden = !view.only.checked || !rows.length || !!selected.length;
  byId("viewTotal").textContent = view.metric.textContent;
  byId("viewUnit").textContent = activeView === "missing" ? "次" : "小时";
  byId("overview").hidden = !state.ready;
  if (state.ready) drawDistribution(view, records);
}
// 长区间合并相邻日期，柱高表示本组总量。定位使用原始行号，避免筛选后跳错行。
function drawDistribution(view, records) {
  const { start, end } = state.chartRange;
  const bars = byId("bars");
  const unit = activeView === "missing" ? "次" : "小时";
  const dates = new Map();
  const length = Math.max(0, 1 + (Date.parse(end) - Date.parse(start)) / 86400000);
  const step = Math.max(1, Math.ceil(length / 32));
  if (length > 0) {
    for (let offset = 0; offset < length; offset += step) {
      const date = addDaysIso(start, offset);
      dates.set(date, { date, until: addDaysIso(start, Math.min(length - 1, offset + step - 1)), value: 0, selected: 0, index: -1 });
    }
  }
  records.forEach((r, i) => {
    if (view.only.checked && !r.selected) return;
    const date = r.date;
    const offset = Math.floor((Date.parse(date) - Date.parse(start)) / 86400000 / step);
    const key = date >= start && date <= end ? addDaysIso(start, offset * step) : date;
    if (!dates.has(key)) dates.set(key, {date, until:date, value:0,selected:0,index:-1});
    const row = dates.get(key);
    const n = Number(r.overtimeHours ?? r.hours ?? 1) || 0;
    // 同日多条或跨日汇总时，优先定位至本组已选明细。
    if (row.index < 0 || (r.selected && !row.selected) || (!row.value && n)) row.index = i;
    row.value += n;
    if (r.selected) row.selected += n;
  });
  const groups = [...dates.values()].sort((a,b) => a.date.localeCompare(b.date));
  const max = Math.max(0.5,...groups.map(r=>r.value));
  byId("chartCaption").textContent = (step === 1 ? "每日" : "每 " + step + " 天") + view.caption +
    (groups.some(r=>r.value > r.selected) ? " · 灰色未选" : "");
  byId("barInfo").textContent = groups.some(g=>g.index>=0) ? "点击柱形定位明细" : "暂无明细";
  const sparse = groups.length < 12 || step > 1;
  const html = groups.map((r,i) => {
    const label = (step === 1 ? r.date : r.date + " 至 " + r.until) +
      ` · 共 ${Number(r.value.toFixed(2))} ${unit}，已选 ${Number(r.selected.toFixed(2))} ${unit}`;
    const portion = r.value ? Math.round(100 * r.selected / r.value) : 0;
    const tick = sparse ? r.date.slice(5).replace("-", "/") : r.date.slice(-2);
    const height = Math.max(3, Math.round(43*r.value/max));
    const visibleTick = step === 1 || groups.length <= 15 || i % 3 === 0;
    return `<button type="button" data-row="${r.index}" title="${escapeHtml(label)}" aria-label="${escapeHtml(label)}" ${r.index<0?"disabled":""}>
      ${r.value ? `<em>${Number(r.value.toFixed(2))}</em>` : ""}<i class="${r.selected ? "" : "unselected"}" style="height:${height}px;--selected:${portion}%"></i><span>${visibleTick?tick:""}</span></button>`;
  }).join("");
  if (view.chartHtml !== html || bars.dataset.view !== activeView || !bars.childElementCount) {
    bars.innerHTML = html;
    bars.dataset.view = activeView;
    view.chartHtml = html;
  }
}
function initWorkspace() {
  views = {
    overtime: {title:"加班记录", caption:"加班时数", metric:els.metricHours, breakdown:els.breakdownText, body:els.tableBody, all:els.checkAll, records:getVisibleRecords},
    leave: {title:"迟到请假", caption:"请假时数", metric:els.metricLeaveHours, breakdown:els.leaveBreakdownText, body:els.leaveTableBody, all:els.leaveCheckAll, records:()=>state.leaveRecords},
    missing: {title:"未打卡", caption:"缺卡次数", metric:els.metricMissingCount, breakdown:els.missingBreakdownText, body:els.missingTableBody, all:els.missingCheckAll, records:()=>state.missingRecords}
  };
  for (const [key,view] of Object.entries(views)) {
    view.button = document.querySelector(`[data-view="${key}"]`);
    view.panel = byId(key);
    view.head = view.panel.querySelectorAll("th");
    view.only = view.panel.querySelector("[data-only]");
    view.only.addEventListener("change",() => {
      if (key === "overtime") updateStats();
      else updateLeaveMissingTotals();
    });
    view.button.addEventListener("click",()=>chooseView(key));
    const group = view.panel.querySelector(".reason");
    group.querySelector("input").addEventListener("keydown",e=>{
      if (e.key === "Enter" && !e.isComposing) group.querySelector("button").click();
    });
  }
  const toggle = byId("chartToggle");
  toggle.addEventListener("click", () => {
    const expand = toggle.getAttribute("aria-expanded") !== "true";
    toggle.setAttribute("aria-expanded", String(expand));
    toggle.firstChild.textContent = expand ? "收起分布" : "查看分布";
  });
  const bars = byId("bars");
  function explain(e) {
    const button = e.target.closest("button[data-row]");
    if (button) byId("barInfo").textContent=button.title;
  }
  bars.addEventListener("pointerover",explain);
  bars.addEventListener("focusin",explain);
  for (const event of ["pointerleave","focusout"]) bars.addEventListener(event,()=>{
    byId("barInfo").textContent = bars.querySelector("button:enabled") ? "点击柱形定位明细" : "暂无明细";
  });
  bars.addEventListener("click",e=>{
    const button=e.target.closest("button[data-row]");
    if (!button || button.disabled) return;
    const tr=views[activeView].body.rows[Number(button.dataset.row)];
    if (!tr || tr.hidden) return;
    tr.scrollIntoView({block:"center",behavior:matchMedia("(prefers-reduced-motion: reduce)").matches?"instant":"smooth"});
    tr.querySelector("input")?.focus({preventScroll:true});
    tr.classList.remove("located");
    requestAnimationFrame(()=>requestAnimationFrame(()=>tr.classList.add("located")));
  });
  byId("accountToggle").addEventListener("click",e=>{
    const open=byId("account").classList.toggle("open");
    e.currentTarget.setAttribute("aria-expanded",String(open));
  });
  document.addEventListener("click",e=>{
    if (!e.target.closest("#account,#accountToggle")) hideAccount();
  });
  for(const button of [els.btnAddRow,els.btnCopyTsv,els.btnExportCsv]) {
    button.title = button.textContent.trim();
    button.setAttribute("aria-label",button.title);
  }
  chooseView("overtime");
}
function init() {
  const today = getTodayIso();
  els.anchorDateInput.value = today;
  els.monthInput.value = today.slice(0, 7);
  els.startDateInput.value = `${today.slice(0, 7)}-01`;
  els.endDateInput.value = today;
  els.batchReasonInput.value = DEFAULT_REASON;
  initWorkspace();
  bindEvents();
  setStage("auth");
  tryAutoConnectFromCookie(true);
}
init();
