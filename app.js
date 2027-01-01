(() => {
  "use strict";

  const STORAGE_KEY = "habit_tracker_data_v1";
  const SYNC_KEY = "habit_tracker_sync_v1";
  const GIST_FILENAME = "andrew-dan-habit-tracker.json";
  const TOKEN_PREFIX = "HT1.";
  const PUSHUP_GOAL = 50;

  const PEOPLE = [
    { id: "andrew", name: "Andrew", initial: "A" },
    { id: "dan", name: "Dan", initial: "D" }
  ];

  const MONTHS_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const MONTHS_LONG = [
    "January", "February", "March", "April", "May", "June",
    "July", "August", "September", "October", "November", "December"
  ];
  const DOW_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

  /* -------------------------------------------------------------------------- */
  /* Date Helpers (strictly local time, never UTC-shifted)                      */
  /* -------------------------------------------------------------------------- */

  function pad2(n) {
    return String(n).padStart(2, "0");
  }

  function toDateKey(date) {
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function parseDateKey(key) {
    const [y, m, d] = String(key).split("-").map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  function todayKey() {
    return toDateKey(new Date());
  }

  function addDays(dateKey, delta) {
    const d = parseDateKey(dateKey);
    d.setDate(d.getDate() + delta);
    return toDateKey(d);
  }

  function getMondayOfWeek(dateKey) {
    const d = parseDateKey(dateKey);
    const day = d.getDay(); // 0=Sun..6=Sat
    const diff = day === 0 ? -6 : 1 - day;
    d.setDate(d.getDate() + diff);
    return toDateKey(d);
  }

  function daysBetweenKeys(startKey, endKey) {
    const keys = [];
    const cur = parseDateKey(startKey);
    const end = parseDateKey(endKey);
    while (cur <= end) {
      keys.push(toDateKey(cur));
      cur.setDate(cur.getDate() + 1);
    }
    return keys;
  }

  function formatFriendlyDate(dateKey) {
    const t = todayKey();
    if (dateKey === t) return "Today";
    if (dateKey === addDays(t, -1)) return "Yesterday";
    if (dateKey === addDays(t, 1)) return "Tomorrow";
    const d = parseDateKey(dateKey);
    const dow = DOW_SHORT[(d.getDay() + 6) % 7];
    return `${dow}, ${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }

  function formatShortDate(dateKey) {
    const d = parseDateKey(dateKey);
    return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
  }

  function formatNumber(n) {
    return Math.round(Number(n) || 0).toLocaleString();
  }

  function formatCompactSteps(n) {
    const val = Math.round(Number(n) || 0);
    if (val >= 1000000) return `${(val / 1000000).toFixed(1).replace(/\.0$/, "")}M`;
    if (val >= 1000) return `${(val / 1000).toFixed(1).replace(/\.0$/, "")}k`;
    return String(val);
  }

  function formatDist(val) {
    const num = Number(val) || 0;
    if (!num) return "0";
    return Number.isInteger(num) ? String(num) : num.toFixed(1).replace(/\.0$/, "");
  }

  function escapeHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  /* -------------------------------------------------------------------------- */
  /* Storage & Data Schema                                                      */
  /* -------------------------------------------------------------------------- */

  function createEmptyData() {
    return {
      version: 1,
      meta: {
        distanceUnit: "km",
        andrewStepGoal: 8000,
        danStepGoal: 8000,
        updatedAt: 0
      },
      people: {
        andrew: {},
        dan: {}
      }
    };
  }

  function normalizeEntry(raw) {
    if (!raw || typeof raw !== "object") {
      return {
        run: false,
        runDist: 0,
        workout: false,
        pushups: 0,
        steps: 0,
        updatedAt: 0
      };
    }
    const hasPushups = raw.pushups !== undefined && raw.pushups !== null;
    const pushups = hasPushups
      ? Math.max(0, Math.round(Number(raw.pushups) || 0))
      : (raw.workout ? PUSHUP_GOAL : 0);
    return {
      run: Boolean(raw.run),
      runDist: Math.max(0, Number(raw.runDist) || 0),
      workout: pushups >= PUSHUP_GOAL,
      pushups,
      steps: Math.max(0, Math.round(Number(raw.steps) || 0)),
      updatedAt: Number(raw.updatedAt) || 0
    };
  }

  function normalizeData(raw) {
    const base = createEmptyData();
    if (!raw || typeof raw !== "object") return base;

    if (raw.meta && typeof raw.meta === "object") {
      base.meta.distanceUnit = raw.meta.distanceUnit === "mi" ? "mi" : "km";
      base.meta.andrewStepGoal = Math.max(1000, Math.round(Number(raw.meta.andrewStepGoal) || 8000));
      base.meta.danStepGoal = Math.max(1000, Math.round(Number(raw.meta.danStepGoal) || 8000));
      base.meta.updatedAt = Number(raw.meta.updatedAt) || 0;
    }

    for (const p of ["andrew", "dan"]) {
      const src = raw.people && raw.people[p];
      if (src && typeof src === "object") {
        for (const [k, v] of Object.entries(src)) {
          if (/^\d{4}-\d{2}-\d{2}$/.test(k)) {
            base.people[p][k] = normalizeEntry(v);
          }
        }
      }
    }
    return base;
  }

  function loadData() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return createEmptyData();
      return normalizeData(JSON.parse(saved));
    } catch {
      return createEmptyData();
    }
  }

  function saveData() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state.data));
    } catch {
      showToast("Storage full — export a backup from Sync settings.");
    }
  }

  function loadSyncConfig() {
    try {
      const saved = localStorage.getItem(SYNC_KEY);
      if (!saved) return null;
      const parsed = JSON.parse(saved);
      if (parsed && parsed.gistId && parsed.pat) {
        return {
          gistId: String(parsed.gistId),
          pat: String(parsed.pat),
          lastSyncedAt: Number(parsed.lastSyncedAt) || 0
        };
      }
      return null;
    } catch {
      return null;
    }
  }

  function saveSyncConfig(cfg) {
    try {
      if (!cfg) {
        localStorage.removeItem(SYNC_KEY);
      } else {
        localStorage.setItem(SYNC_KEY, JSON.stringify(cfg));
      }
    } catch {
      // Ignore storage failure
    }
  }

  function mergeDatasets(localRaw, remoteRaw) {
    const local = normalizeData(localRaw);
    const remote = normalizeData(remoteRaw);
    const merged = createEmptyData();

    merged.meta = (remote.meta.updatedAt > local.meta.updatedAt)
      ? { ...remote.meta }
      : { ...local.meta };

    for (const p of ["andrew", "dan"]) {
      const keys = new Set([
        ...Object.keys(local.people[p]),
        ...Object.keys(remote.people[p])
      ]);
      for (const key of keys) {
        const l = local.people[p][key];
        const r = remote.people[p][key];
        if (l && !r) {
          merged.people[p][key] = normalizeEntry(l);
        } else if (!l && r) {
          merged.people[p][key] = normalizeEntry(r);
        } else if (l && r) {
          merged.people[p][key] = (r.updatedAt > l.updatedAt)
            ? normalizeEntry(r)
            : normalizeEntry(l);
        }
      }
    }

    return merged;
  }

  /* -------------------------------------------------------------------------- */
  /* Sync Token Encoding (HT1.<base64url>)                                      */
  /* -------------------------------------------------------------------------- */

  function encodeSyncToken(gistId, pat) {
    const json = JSON.stringify({ v: 1, g: gistId.trim(), t: pat.trim() });
    const bytes = new TextEncoder().encode(json);
    let bin = "";
    for (const b of bytes) bin += String.fromCharCode(b);
    const b64 = btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    return TOKEN_PREFIX + b64;
  }

  function decodeSyncToken(tokenStr) {
    const cleaned = String(tokenStr || "").replace(/\s+/g, "");
    if (!cleaned.startsWith(TOKEN_PREFIX)) {
      throw new Error("Invalid Sync Token format. It should start with HT1.");
    }
    let b64 = cleaned.slice(TOKEN_PREFIX.length).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4 !== 0) b64 += "=";
    let parsed;
    try {
      const bin = atob(b64);
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error("Could not read Sync Token. Please copy the full token and try again.");
    }
    if (!parsed || parsed.v !== 1 || !parsed.g || !parsed.t) {
      throw new Error("Sync Token is incomplete or corrupted.");
    }
    return { gistId: String(parsed.g).trim(), pat: String(parsed.t).trim() };
  }

  /* -------------------------------------------------------------------------- */
  /* App State                                                                  */
  /* -------------------------------------------------------------------------- */

  const initialToday = todayKey();
  const state = {
    activeTab: "welcome",
    comparePeriod: "today",
    data: loadData(),
    syncConfig: loadSyncConfig(),
    syncStatus: "local", // "local" | "syncing" | "synced" | "error"
    syncError: "",
    syncTimer: null,
    isSyncing: false,
    pendingPush: false,
    personUI: {
      andrew: { selectedDate: initialToday, period: "weekly", anchorDate: initialToday },
      dan: { selectedDate: initialToday, period: "weekly", anchorDate: initialToday }
    }
  };

  if (state.syncConfig) {
    state.syncStatus = "synced";
  }

  /* -------------------------------------------------------------------------- */
  /* Data Access & Stats                                                        */
  /* -------------------------------------------------------------------------- */

  function getStepGoal(personId) {
    return personId === "andrew" ? state.data.meta.andrewStepGoal : state.data.meta.danStepGoal;
  }

  function getUnit() {
    return state.data.meta.distanceUnit === "mi" ? "mi" : "km";
  }

  function getEntry(personId, dateKey) {
    const existing = state.data.people[personId] && state.data.people[personId][dateKey];
    return existing ? normalizeEntry(existing) : normalizeEntry(null);
  }

  function updateEntry(personId, dateKey, patch, options = {}) {
    const cur = getEntry(personId, dateKey);
    const next = normalizeEntry({
      ...cur,
      ...patch,
      updatedAt: Date.now()
    });
    state.data.people[personId][dateKey] = next;
    saveData();
    scheduleSync();
    if (options.rerender !== false) {
      renderAll();
    } else {
      updateSyncUI();
    }
  }

  function getPeriodRange(period, anchorKey) {
    const d = parseDateKey(anchorKey);
    const y = d.getFullYear();
    const m = d.getMonth();

    if (period === "today") {
      return {
        start: anchorKey,
        end: anchorKey,
        label: formatFriendlyDate(anchorKey),
        sublabel: anchorKey
      };
    }

    if (period === "weekly") {
      const start = getMondayOfWeek(anchorKey);
      const end = addDays(start, 6);
      const curMonday = getMondayOfWeek(todayKey());
      let label = `${formatShortDate(start)} – ${formatShortDate(end)}`;
      if (start === curMonday) label = "This Week";
      else if (start === addDays(curMonday, -7)) label = "Last Week";
      return {
        start,
        end,
        label,
        sublabel: `${formatShortDate(start)} – ${formatShortDate(end)}, ${parseDateKey(end).getFullYear()}`
      };
    }

    if (period === "monthly") {
      const start = toDateKey(new Date(y, m, 1));
      const end = toDateKey(new Date(y, m + 1, 0));
      return {
        start,
        end,
        label: `${MONTHS_LONG[m]} ${y}`,
        sublabel: `${parseDateKey(end).getDate()} days`
      };
    }

    if (period === "quarterly") {
      const q = Math.floor(m / 3);
      const sm = q * 3;
      const start = toDateKey(new Date(y, sm, 1));
      const end = toDateKey(new Date(y, sm + 3, 0));
      return {
        start,
        end,
        label: `Q${q + 1} ${y}`,
        sublabel: `${MONTHS_SHORT[sm]} – ${MONTHS_SHORT[sm + 2]} ${y}`
      };
    }

    // yearly
    return {
      start: `${y}-01-01`,
      end: `${y}-12-31`,
      label: `${y}`,
      sublabel: "Full year breakdown"
    };
  }

  function shiftAnchor(period, anchorKey, delta) {
    const d = parseDateKey(anchorKey);
    if (period === "weekly") {
      d.setDate(d.getDate() + delta * 7);
    } else if (period === "monthly") {
      d.setDate(1);
      d.setMonth(d.getMonth() + delta);
    } else if (period === "quarterly") {
      d.setDate(1);
      d.setMonth(d.getMonth() + delta * 3);
    } else {
      d.setFullYear(d.getFullYear() + delta);
    }
    return toDateKey(d);
  }

  function computeStats(personId, startKey, endKey) {
    const goal = getStepGoal(personId);
    const today = todayKey();
    const keys = daysBetweenKeys(startKey, endKey);

    let runs = 0;
    let runDist = 0;
    let pushupGoalDays = 0;
    let totalPushups = 0;
    let totalSteps = 0;
    let stepDaysLogged = 0;
    let stepGoalsHit = 0;
    let activeDays = 0;
    let elapsedDays = 0;

    for (const k of keys) {
      const e = getEntry(personId, k);
      if (k <= today) elapsedDays += 1;
      if (e.run) {
        runs += 1;
        runDist += e.runDist;
      }
      if (e.pushups > 0) {
        totalPushups += e.pushups;
      }
      const pushupHit = e.pushups >= PUSHUP_GOAL;
      if (pushupHit) {
        pushupGoalDays += 1;
      }
      if (e.steps > 0) {
        totalSteps += e.steps;
        stepDaysLogged += 1;
      }
      const hitGoal = e.steps >= goal;
      if (hitGoal) stepGoalsHit += 1;
      if (e.run || pushupHit || hitGoal) activeDays += 1;
    }

    const avgSteps = stepDaysLogged > 0 ? Math.round(totalSteps / stepDaysLogged) : 0;
    const avgElapsedSteps = elapsedDays > 0 ? Math.round(totalSteps / elapsedDays) : 0;

    return {
      daysCount: keys.length,
      elapsedDays,
      runs,
      runDist,
      pushupGoalDays,
      totalPushups,
      totalSteps,
      stepDaysLogged,
      stepGoalsHit,
      avgSteps,
      avgElapsedSteps,
      activeDays
    };
  }

  function computeStreak(personId) {
    const goal = getStepGoal(personId);
    const isActive = (k) => {
      const e = getEntry(personId, k);
      return e.run || e.pushups >= PUSHUP_GOAL || e.steps >= goal;
    };
    let cursor = todayKey();
    if (!isActive(cursor)) {
      cursor = addDays(cursor, -1);
      if (!isActive(cursor)) return 0;
    }
    let streak = 0;
    while (isActive(cursor) && streak < 1000) {
      streak += 1;
      cursor = addDays(cursor, -1);
    }
    return streak;
  }

  /* -------------------------------------------------------------------------- */
  /* GitHub Gist Sync Engine                                                    */
  /* -------------------------------------------------------------------------- */

  function githubHeaders(pat) {
    return {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${pat}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "Content-Type": "application/json"
    };
  }

  async function createGistForSync(pat) {
    const body = {
      description: "Andrew & Dan Habit Tracker (Synced Data)",
      public: false,
      files: {
        [GIST_FILENAME]: {
          content: JSON.stringify(state.data, null, 2)
        }
      }
    };
    const res = await fetch("https://api.github.com/gists", {
      method: "POST",
      headers: githubHeaders(pat),
      body: JSON.stringify(body)
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("GitHub token was rejected (401). Check that it is valid and has Gists read/write permission.");
      if (res.status === 403) throw new Error("GitHub denied access (403). Make sure the token includes Gists read & write access.");
      throw new Error(`GitHub returned error ${res.status}.`);
    }
    const json = await res.json();
    if (!json || !json.id) throw new Error("GitHub did not return a Gist ID.");
    return json.id;
  }

  async function fetchRemoteData(cfg) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${cfg.pat}`,
        "X-GitHub-Api-Version": "2022-11-28"
      },
      cache: "no-store"
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("Sync Token rejected (401). Token may have expired or been revoked.");
      if (res.status === 403) throw new Error("Access denied (403). Check Gist permission or rate limit.");
      if (res.status === 404) throw new Error("Shared sync Gist not found (404). Check the Sync Token.");
      throw new Error(`Sync fetch failed (${res.status}).`);
    }
    const json = await res.json();
    const file = json.files && json.files[GIST_FILENAME];
    if (!file) return createEmptyData();

    let content = file.content;
    if (file.truncated && file.raw_url) {
      const rawRes = await fetch(file.raw_url, { cache: "no-store" });
      content = await rawRes.text();
    }
    if (!content) return createEmptyData();
    try {
      return normalizeData(JSON.parse(content));
    } catch {
      return createEmptyData();
    }
  }

  async function pushRemoteData(cfg, payload) {
    const res = await fetch(`https://api.github.com/gists/${encodeURIComponent(cfg.gistId)}`, {
      method: "PATCH",
      headers: githubHeaders(cfg.pat),
      body: JSON.stringify({
        files: {
          [GIST_FILENAME]: {
            content: JSON.stringify(payload, null, 2)
          }
        }
      })
    });
    if (!res.ok) {
      if (res.status === 401) throw new Error("Sync Token rejected (401).");
      if (res.status === 403) throw new Error("GitHub denied saving (403). Ensure Gists write permission is enabled.");
      throw new Error(`Sync upload failed (${res.status}).`);
    }
  }

  async function performSync({ silent = true } = {}) {
    if (!state.syncConfig) return false;
    if (state.isSyncing) {
      state.pendingPush = true;
      return false;
    }
    state.isSyncing = true;
    state.pendingPush = false;
    state.syncStatus = "syncing";
    state.syncError = "";
    updateSyncUI();

    try {
      const remoteData = await fetchRemoteData(state.syncConfig);
      const beforeJson = JSON.stringify(remoteData);
      const merged = mergeDatasets(state.data, remoteData);
      const afterJson = JSON.stringify(merged);

      state.data = merged;
      saveData();

      if (afterJson !== beforeJson) {
        await pushRemoteData(state.syncConfig, merged);
      }

      state.syncConfig.lastSyncedAt = Date.now();
      saveSyncConfig(state.syncConfig);
      state.syncStatus = "synced";
      state.syncError = "";
      renderAll();
      if (!silent) showToast("Synced both phones");
      return true;
    } catch (err) {
      state.syncStatus = "error";
      state.syncError = err.message || "Could not sync right now.";
      updateSyncUI();
      if (!silent) showToast(state.syncError);
      return false;
    } finally {
      state.isSyncing = false;
      if (state.pendingPush) {
        scheduleSync(400);
      }
      if (!document.getElementById("sync-modal").classList.contains("hidden")) {
        renderSyncModal();
      }
    }
  }

  function scheduleSync(delay = 1400) {
    if (!state.syncConfig) return;
    if (state.syncTimer) clearTimeout(state.syncTimer);
    state.syncStatus = "syncing";
    updateSyncUI();
    state.syncTimer = setTimeout(() => {
      state.syncTimer = null;
      performSync({ silent: true });
    }, delay);
  }

  function formatLastSynced(ts) {
    if (!ts) return "Not synced yet";
    const diffSec = Math.round((Date.now() - ts) / 1000);
    if (diffSec < 15) return "Just now";
    if (diffSec < 60) return `${diffSec}s ago`;
    const diffMin = Math.round(diffSec / 60);
    if (diffMin < 60) return `${diffMin}m ago`;
    const d = new Date(ts);
    return d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  }

  function updateSyncUI() {
    const dot = document.getElementById("sync-dot");
    const label = document.getElementById("sync-label");
    if (!dot || !label) return;
    dot.className = "sync-dot";
    if (!state.syncConfig) {
      label.textContent = "Sync";
      return;
    }
    if (state.syncStatus === "syncing") {
      dot.classList.add("syncing");
      label.textContent = "Syncing…";
    } else if (state.syncStatus === "error") {
      dot.classList.add("error");
      label.textContent = "Retry";
    } else {
      dot.classList.add("connected");
      label.textContent = "Synced";
    }
  }

  /* -------------------------------------------------------------------------- */
  /* Icons                                                                      */
  /* -------------------------------------------------------------------------- */

  const ICONS = {
    run: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><circle cx="15" cy="4" r="2"/><path d="M10 17l-2 4"/><path d="M15 13l2 4 3 1"/><path d="M9 11l3-3 4 3 3-2"/><path d="M12 8l-2 6 4 2"/></svg>`,
    workout: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 6.5v11"/><path d="M17.5 6.5v11"/><path d="M3 9v6"/><path d="M21 9v6"/><path d="M6.5 12h11"/></svg>`,
    steps: `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M4 16v-2.38C4 11.5 2.97 10.5 3 8c.03-2.72 1.49-6 4.5-6C9.37 2 10 3.8 10 5.5c0 3.11-2 5.66-2 8.68V16a2 2 0 1 1-4 0Z"/><path d="M20 20v-2.38c0-2.12 1.03-3.12 1-5.62-.03-2.72-1.49-6-4.5-6C14.63 6 14 7.8 14 9.5c0 3.11 2 5.66 2 8.68V20a2 2 0 1 0 4 0Z"/></svg>`,
    check: `<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>`,
    prev: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg>`,
    next: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18l6-6-6-6"/></svg>`,
    sync: `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>`,
    arrowRight: `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"/><path d="M13 6l6 6-6 6"/></svg>`,
    cal: `<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>`
  };

  /* -------------------------------------------------------------------------- */
  /* Render: Welcome Tab                                                        */
  /* -------------------------------------------------------------------------- */

  function renderWelcome() {
    const panel = document.getElementById("panel-welcome");
    const t = todayKey();
    const andrewToday = getEntry("andrew", t);
    const danToday = getEntry("dan", t);

    const todayDoneSummary = (entry, personId) => {
      const done = (entry.run ? 1 : 0) + (entry.workout ? 1 : 0) + (entry.steps >= getStepGoal(personId) ? 1 : 0);
      return `${done}/3 today`;
    };

    const compareRange = getPeriodRange(state.comparePeriod, t);
    const aStats = computeStats("andrew", compareRange.start, compareRange.end);
    const dStats = computeStats("dan", compareRange.start, compareRange.end);
    const unit = getUnit();

    const syncBannerTitle = !state.syncConfig
      ? "Local mode only"
      : state.syncStatus === "error"
        ? "Sync needs attention"
        : state.syncStatus === "syncing"
          ? "Syncing with shared token…"
          : "Phone sync connected";

    const syncBannerDesc = !state.syncConfig
      ? "Add a Sync Token so both phones see live updates."
      : state.syncStatus === "error"
        ? state.syncError
        : `Last synced: ${formatLastSynced(state.syncConfig.lastSyncedAt)}`;

    const syncBannerBtn = !state.syncConfig
      ? `<button type="button" class="btn btn-primary btn-sm" data-action="open-sync">Set up</button>`
      : `<button type="button" class="btn btn-secondary btn-sm" data-action="sync-now">Sync now</button>`;

    const comparePills = [
      { id: "today", label: "Today" },
      { id: "weekly", label: "Week" },
      { id: "monthly", label: "Month" },
      { id: "quarterly", label: "Qtr" },
      { id: "yearly", label: "Year" }
    ];

    const runVal = (s) => state.comparePeriod === "today"
      ? (s.runs > 0 ? "Done" : "—")
      : `${s.runs}`;
    const runSub = (s) => s.runDist > 0 ? `${formatDist(s.runDist)} ${unit}` : (state.comparePeriod === "today" ? "Run" : "runs");

    const woVal = (s) => state.comparePeriod === "today"
      ? `${s.totalPushups}`
      : `${formatNumber(s.totalPushups)}`;
    const woSub = (s) => state.comparePeriod === "today"
      ? (s.totalPushups >= PUSHUP_GOAL ? "goal hit ✓" : `of ${PUSHUP_GOAL} goal`)
      : `${s.pushupGoalDays} goal days`;

    const stepVal = (s) => state.comparePeriod === "today"
      ? formatNumber(s.totalSteps)
      : formatCompactSteps(s.totalSteps);
    const stepSub = (s, personId) => state.comparePeriod === "today"
      ? `goal ${formatCompactSteps(getStepGoal(personId))}`
      : `${s.stepGoalsHit} goal days`;

    panel.innerHTML = `
      <div class="welcome-hero">
        <div class="welcome-badge">${escapeHtml(formatFriendlyDate(t))} · ${parseDateKey(t).getDate()} ${MONTHS_SHORT[parseDateKey(t).getMonth()]} ${parseDateKey(t).getFullYear()}</div>
        <h1 class="welcome-title">Welcome back</h1>
        <p class="welcome-subtitle">Choose who is logging today to track Runs, ${PUSHUP_GOAL} Pushups, and Daily Steps.</p>

        <div class="person-btn-grid">
          <button type="button" class="person-cta andrew" data-goto-tab="andrew">
            <span class="cta-avatar andrew" aria-hidden="true">A</span>
            <span class="cta-name">Andrew</span>
            <span class="cta-meta tabular">${todayDoneSummary(andrewToday, "andrew")} · ${formatCompactSteps(andrewToday.steps)} steps</span>
            <span class="cta-arrow">Open tracker ${ICONS.arrowRight}</span>
          </button>

          <button type="button" class="person-cta dan" data-goto-tab="dan">
            <span class="cta-avatar dan" aria-hidden="true">D</span>
            <span class="cta-name">Dan</span>
            <span class="cta-meta tabular">${todayDoneSummary(danToday, "dan")} · ${formatCompactSteps(danToday.steps)} steps</span>
            <span class="cta-arrow">Open tracker ${ICONS.arrowRight}</span>
          </button>
        </div>
      </div>

      <div class="sync-banner">
        <div class="sync-banner-left">
          <div class="sync-banner-icon ${state.syncConfig && state.syncStatus !== "error" ? "connected" : ""}" aria-hidden="true">
            ${ICONS.sync}
          </div>
          <div style="min-width:0;">
            <div class="sync-banner-title">${escapeHtml(syncBannerTitle)}</div>
            <div class="sync-banner-desc">${escapeHtml(syncBannerDesc)}</div>
          </div>
        </div>
        ${syncBannerBtn}
      </div>

      <div class="card">
        <div class="card-header-row">
          <div>
            <h2 class="card-title">At a Glance</h2>
          </div>
          <div class="compare-pills" role="group" aria-label="Comparison timeframe">
            ${comparePills.map((p) => `
              <button type="button" class="compare-pill ${state.comparePeriod === p.id ? "active" : ""}" data-compare-period="${p.id}">
                ${p.label}
              </button>
            `).join("")}
          </div>
        </div>

        <div class="compare-table">
          <div class="compare-head">
            <span></span>
            <span class="andrew-text">Andrew</span>
            <span class="dan-text">Dan</span>
          </div>

          <div class="compare-row">
            <span class="compare-habit"><span class="habit-dot run"></span>Runs</span>
            <div class="compare-val tabular">
              <strong>${runVal(aStats)}</strong>
              <small>${runSub(aStats)}</small>
            </div>
            <div class="compare-val tabular">
              <strong>${runVal(dStats)}</strong>
              <small>${runSub(dStats)}</small>
            </div>
          </div>

          <div class="compare-row">
            <span class="compare-habit"><span class="habit-dot workout"></span>Pushups</span>
            <div class="compare-val tabular">
              <strong>${woVal(aStats)}</strong>
              <small>${woSub(aStats)}</small>
            </div>
            <div class="compare-val tabular">
              <strong>${woVal(dStats)}</strong>
              <small>${woSub(dStats)}</small>
            </div>
          </div>

          <div class="compare-row">
            <span class="compare-habit"><span class="habit-dot steps"></span>Steps</span>
            <div class="compare-val tabular">
              <strong>${stepVal(aStats)}</strong>
              <small>${stepSub(aStats, "andrew")}</small>
            </div>
            <div class="compare-val tabular">
              <strong>${stepVal(dStats)}</strong>
              <small>${stepSub(dStats, "dan")}</small>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  /* -------------------------------------------------------------------------- */
  /* Render: Person Tab (Andrew / Dan)                                          */
  /* -------------------------------------------------------------------------- */

  function renderPerson(personId) {
    const person = PEOPLE.find((p) => p.id === personId);
    const panel = document.getElementById(`panel-${personId}`);
    const ui = state.personUI[personId];
    const t = todayKey();
    const sel = ui.selectedDate;
    const entry = getEntry(personId, sel);
    const goal = getStepGoal(personId);
    const unit = getUnit();
    const streak = computeStreak(personId);

    const monday = getMondayOfWeek(sel);
    const weekKeys = daysBetweenKeys(monday, addDays(monday, 6));
    const stepPct = Math.min(100, Math.round((entry.steps / goal) * 100));
    const stepGoalHit = entry.steps >= goal;
    const pushupPct = Math.min(100, Math.round((entry.pushups / PUSHUP_GOAL) * 100));
    const pushupGoalHit = entry.pushups >= PUSHUP_GOAL;
    const habitsDoneToday = (entry.run ? 1 : 0) + (pushupGoalHit ? 1 : 0) + (stepGoalHit ? 1 : 0);

    const weekStripHtml = weekKeys.map((k, idx) => {
      const e = getEntry(personId, k);
      const isSel = k === sel;
      const isToday = k === t;
      const isFuture = k > t;
      return `
        <button type="button" class="day-pill ${personId} ${isSel ? "selected" : ""} ${isToday ? "today" : ""} ${isFuture ? "future" : ""}" data-select-date="${k}" data-person="${personId}" aria-label="Select ${k}">
          <span class="day-pill-dow">${DOW_SHORT[idx].slice(0, 1)}</span>
          <span class="day-pill-num tabular">${parseDateKey(k).getDate()}</span>
          <span class="day-dots" aria-hidden="true">
            <span class="mini-dot run ${e.run ? "done" : ""}"></span>
            <span class="mini-dot workout ${e.pushups >= PUSHUP_GOAL ? "done" : ""}"></span>
            <span class="mini-dot steps ${e.steps >= goal ? "done" : ""}"></span>
          </span>
        </button>
      `;
    }).join("");

    const breakdownHtml = renderBreakdown(personId, ui);

    panel.innerHTML = `
      <div class="person-hero">
        <div class="person-hero-left">
          <div class="person-hero-avatar ${personId}" aria-hidden="true">${person.initial}</div>
          <div>
            <h1 class="person-hero-name">${person.name}</h1>
            <p class="person-hero-sub tabular">${habitsDoneToday}/3 habits completed · ${formatFriendlyDate(sel)}</p>
          </div>
        </div>
        <div class="streak-chip ${personId} ${streak > 0 ? "active" : ""} tabular" title="Consecutive days with at least 1 habit completed">
          ${streak > 0 ? `🔥 ${streak} day${streak === 1 ? "" : "s"}` : "Start streak"}
        </div>
      </div>

      <!-- Daily Day-by-Day Tracker Card -->
      <div class="card">
        <div class="date-nav">
          <button type="button" class="icon-btn" data-shift-day="-1" data-person="${personId}" aria-label="Previous day">${ICONS.prev}</button>
          <div class="date-nav-center">
            <label class="date-label-btn">
              ${ICONS.cal}
              <span>${escapeHtml(formatFriendlyDate(sel))}</span>
              <input type="date" value="${sel}" data-pick-date="${personId}" aria-label="Pick a date" />
            </label>
            ${sel !== t ? `<button type="button" class="today-jump-btn ${personId}" data-jump-today="${personId}">Today</button>` : ""}
          </div>
          <button type="button" class="icon-btn" data-shift-day="1" data-person="${personId}" aria-label="Next day">${ICONS.next}</button>
        </div>

        <div class="week-strip" role="group" aria-label="Week days">
          ${weekStripHtml}
        </div>

        <div class="habit-list">
          <!-- Runs -->
          <div class="habit-card run ${entry.run ? "done" : ""}">
            <div class="habit-main-row">
              <div class="habit-info">
                <div class="habit-icon run" aria-hidden="true">${ICONS.run}</div>
                <div>
                  <div class="habit-title">Run</div>
                  <div class="habit-sub tabular">${entry.run ? (entry.runDist > 0 ? `${formatDist(entry.runDist)} ${unit} completed` : "Completed") : "Tap to mark done"}</div>
                </div>
              </div>
              <button type="button" class="habit-toggle run ${entry.run ? "done" : ""}" data-toggle-habit="run" data-person="${personId}" data-date="${sel}">
                ${entry.run ? `${ICONS.check} Done` : "Mark"}
              </button>
            </div>
            <div class="habit-detail-row">
              <label class="detail-input-wrap">
                <input type="number" step="0.1" min="0" inputmode="decimal" placeholder="0" value="${entry.runDist > 0 ? entry.runDist : ""}" data-live-field="runDist" data-person="${personId}" data-date="${sel}" aria-label="Run distance" />
                <span>${unit}</span>
              </label>
              <div class="quick-chip-row">
                ${[3, 5, 10].map((dist) => `
                  <button type="button" class="quick-chip" data-set-run-dist="${dist}" data-person="${personId}" data-date="${sel}">${dist} ${unit}</button>
                `).join("")}
              </div>
            </div>
          </div>

          <!-- 50 Pushups a Day -->
          <div class="habit-card workout ${pushupGoalHit ? "done" : ""}" id="pushups-card-${personId}">
            <div class="habit-main-row">
              <div class="habit-info">
                <div class="habit-icon workout" aria-hidden="true">${ICONS.workout}</div>
                <div>
                  <div class="habit-title">Pushups</div>
                  <div class="habit-sub tabular" id="pushups-sub-${personId}">${entry.pushups} / ${PUSHUP_GOAL} goal${pushupGoalHit ? ` (${pushupPct}%)` : ""}</div>
                </div>
              </div>
              <button type="button" class="habit-toggle workout ${pushupGoalHit ? "done" : ""}" id="pushups-toggle-${personId}" data-toggle-pushups="${personId}" data-date="${sel}">
                ${pushupGoalHit ? `${ICONS.check} 50 Done` : "Mark 50"}
              </button>
            </div>

            <div class="steps-progress-track" aria-hidden="true">
              <div class="steps-progress-fill pushups" id="pushups-bar-${personId}" style="width: ${pushupPct}%"></div>
            </div>

            <div class="steps-input-row">
              <label class="detail-input-wrap" style="flex:1;">
                <input type="number" step="5" min="0" inputmode="numeric" class="wide-input" style="width:100%;" placeholder="Enter pushups" value="${entry.pushups > 0 ? entry.pushups : ""}" data-live-field="pushups" data-person="${personId}" data-date="${sel}" aria-label="Daily pushups" />
                <span>reps</span>
              </label>
              <button type="button" class="quick-chip" data-add-pushups="10" data-person="${personId}" data-date="${sel}">+10</button>
              <button type="button" class="quick-chip" data-add-pushups="25" data-person="${personId}" data-date="${sel}">+25</button>
            </div>

            <div class="quick-chip-row" style="margin-top:8px;">
              ${[10, 20, 25, 40, 50].map((val) => `
                <button type="button" class="quick-chip ${entry.pushups === val ? "pushups-active" : ""}" data-set-pushups="${val}" data-person="${personId}" data-date="${sel}">${val}</button>
              `).join("")}
            </div>
          </div>

          <!-- Daily Steps -->
          <div class="habit-card steps ${stepGoalHit ? "done" : ""}" id="steps-card-${personId}">
            <div class="habit-main-row">
              <div class="habit-info">
                <div class="habit-icon steps" aria-hidden="true">${ICONS.steps}</div>
                <div>
                  <div class="habit-title">Daily Steps</div>
                  <div class="habit-sub tabular" id="steps-sub-${personId}">${formatNumber(entry.steps)} / ${formatNumber(goal)} goal</div>
                </div>
              </div>
              <span class="steps-badge tabular ${stepGoalHit ? "goal-hit" : ""}" id="steps-badge-${personId}">${stepGoalHit ? "Goal hit ✓" : `${stepPct}%`}</span>
            </div>

            <div class="steps-progress-track" aria-hidden="true">
              <div class="steps-progress-fill" id="steps-bar-${personId}" style="width: ${stepPct}%"></div>
            </div>

            <div class="steps-input-row">
              <label class="detail-input-wrap" style="flex:1;">
                <input type="number" step="100" min="0" inputmode="numeric" class="wide-input" style="width:100%;" placeholder="Enter steps" value="${entry.steps > 0 ? entry.steps : ""}" data-live-field="steps" data-person="${personId}" data-date="${sel}" aria-label="Daily steps" />
                <span>steps</span>
              </label>
              <button type="button" class="quick-chip" data-add-steps="1000" data-person="${personId}" data-date="${sel}">+1k</button>
              <button type="button" class="quick-chip" data-add-steps="2500" data-person="${personId}" data-date="${sel}">+2.5k</button>
            </div>

            <div class="quick-chip-row" style="margin-top:8px;">
              ${[5000, 8000, 10000, 12000, 15000].map((val) => `
                <button type="button" class="quick-chip ${entry.steps === val ? "steps-active" : ""}" data-set-steps="${val}" data-person="${personId}" data-date="${sel}">${formatCompactSteps(val)}</button>
              `).join("")}
            </div>
          </div>
        </div>
      </div>

      <!-- Weekly / Monthly / Quarterly / Yearly Breakdown -->
      ${breakdownHtml}
    `;
  }

  function renderBreakdown(personId, ui) {
    const period = ui.period;
    const range = getPeriodRange(period, ui.anchorDate);
    const stats = computeStats(personId, range.start, range.end);
    const unit = getUnit();
    const goal = getStepGoal(personId);

    const periodTabs = [
      { id: "weekly", label: "Weekly" },
      { id: "monthly", label: "Monthly" },
      { id: "quarterly", label: "Quarterly" },
      { id: "yearly", label: "Yearly" }
    ];

    let bodyHtml = "";

    if (period === "weekly") {
      const keys = daysBetweenKeys(range.start, range.end);
      bodyHtml = `
        <div class="week-row-head">
          <span>Day</span>
          <span>Run</span>
          <span>Pushups</span>
          <span>Steps</span>
        </div>
        <div class="week-rows">
          ${keys.map((k, idx) => {
            const e = getEntry(personId, k);
            const pct = Math.min(100, Math.round((e.steps / goal) * 100));
            const isSel = k === ui.selectedDate;
            const pDone = e.pushups >= PUSHUP_GOAL;
            const pPartial = !pDone && e.pushups > 0;
            return `
              <button type="button" class="week-row ${personId} ${isSel ? "selected" : ""}" data-select-date="${k}" data-person="${personId}">
                <span class="week-row-day">${DOW_SHORT[idx]}<small class="tabular">${formatShortDate(k)}</small></span>
                <span class="check-badge run ${e.run ? "done" : ""}">${e.run ? "✓" : "–"}</span>
                <span class="check-badge workout tabular ${pDone ? "done" : (pPartial ? "partial" : "")}">${pDone ? "✓" : (pPartial ? e.pushups : "–")}</span>
                <span class="week-steps-cell tabular">
                  <span class="week-steps-top">
                    <span>${formatNumber(e.steps)}</span>
                    <span style="color:var(--text-muted); font-weight:600;">${pct}%</span>
                  </span>
                  <span class="week-steps-bar"><span style="width:${pct}%"></span></span>
                </span>
              </button>
            `;
          }).join("")}
        </div>
      `;
    } else if (period === "monthly") {
      const first = parseDateKey(range.start);
      const last = parseDateKey(range.end);
      const leadingBlanks = (first.getDay() + 6) % 7;
      const totalDays = last.getDate();
      const t = todayKey();

      const cells = [];
      for (let i = 0; i < leadingBlanks; i++) {
        cells.push(`<div class="cal-cell empty"></div>`);
      }
      for (let day = 1; day <= totalDays; day++) {
        const k = toDateKey(new Date(first.getFullYear(), first.getMonth(), day));
        const e = getEntry(personId, k);
        const stepDone = e.steps >= goal;
        const pushupDone = e.pushups >= PUSHUP_GOAL;
        const hasAny = e.run || e.pushups > 0 || e.steps > 0;
        const cls = [
          "cal-cell",
          personId,
          hasAny ? "has-any" : "",
          k === t ? "today" : "",
          k === ui.selectedDate ? "selected" : ""
        ].filter(Boolean).join(" ");
        cells.push(`
          <button type="button" class="${cls}" data-select-date="${k}" data-person="${personId}" aria-label="${k}">
            <span class="cal-day-num tabular">${day}</span>
            <span class="day-dots" aria-hidden="true">
              <span class="mini-dot run ${e.run ? "done" : ""}"></span>
              <span class="mini-dot workout ${pushupDone ? "done" : ""}"></span>
              <span class="mini-dot steps ${stepDone ? "done" : ""}"></span>
            </span>
          </button>
        `);
      }

      // Weekly rollups inside the month
      const weekRollups = [];
      let wStart = range.start;
      let wIdx = 1;
      while (wStart <= range.end) {
        const sunday = addDays(getMondayOfWeek(wStart), 6);
        const wEnd = sunday < range.end ? sunday : range.end;
        const ws = computeStats(personId, wStart, wEnd);
        const target = ws.daysCount * goal;
        const pct = target > 0 ? Math.min(100, Math.round((ws.totalSteps / target) * 100)) : 0;
        weekRollups.push(`
          <div class="sub-bar-card">
            <div class="sub-bar-top">
              <span class="sub-bar-title">Week ${wIdx} <small style="color:var(--text-muted); font-weight:500;">(${formatShortDate(wStart)}–${formatShortDate(wEnd)})</small></span>
              <span class="sub-bar-stats tabular">
                <span class="stat-run">${ws.runs}R</span>
                <span class="stat-workout">${ws.pushupGoalDays}P</span>
                <span class="stat-steps">${formatCompactSteps(ws.totalSteps)}</span>
              </span>
            </div>
            <div class="sub-bar-track"><div class="sub-bar-fill ${personId}" style="width:${pct}%"></div></div>
          </div>
        `);
        wStart = addDays(wEnd, 1);
        wIdx += 1;
      }

      bodyHtml = `
        <div class="cal-weekdays">${DOW_SHORT.map((d) => `<span>${d.slice(0, 1)}</span>`).join("")}</div>
        <div class="cal-grid">${cells.join("")}</div>
        <div class="legend-row">
          <span class="legend-item"><span class="habit-dot run"></span>Run</span>
          <span class="legend-item"><span class="habit-dot workout"></span>50 pushups</span>
          <span class="legend-item"><span class="habit-dot steps"></span>Step goal</span>
        </div>
        <div class="sub-breakdown-list">${weekRollups.join("")}</div>
      `;
    } else if (period === "quarterly") {
      const startD = parseDateKey(range.start);
      const y = startD.getFullYear();
      const qStartMonth = startD.getMonth();
      const monthCards = [0, 1, 2].map((offset) => {
        const m = qStartMonth + offset;
        const mStart = toDateKey(new Date(y, m, 1));
        const mEnd = toDateKey(new Date(y, m + 1, 0));
        const ms = computeStats(personId, mStart, mEnd);
        return `
          <button type="button" class="quarter-month-card" data-drill-month="${mStart}" data-person="${personId}">
            <div class="qm-title">${MONTHS_SHORT[m]}</div>
            <div class="qm-stat"><span>Runs</span><strong class="stat-run tabular">${ms.runs}</strong></div>
            <div class="qm-stat"><span>Pushups</span><strong class="stat-workout tabular">${formatNumber(ms.totalPushups)}</strong></div>
            <div class="qm-stat"><span>Steps</span><strong class="stat-steps tabular">${formatCompactSteps(ms.totalSteps)}</strong></div>
            <div class="qm-stat"><span>Avg/day</span><strong class="tabular">${formatCompactSteps(ms.avgSteps)}</strong></div>
          </button>
        `;
      }).join("");

      const monthBars = [0, 1, 2].map((offset) => {
        const m = qStartMonth + offset;
        const mStart = toDateKey(new Date(y, m, 1));
        const mEnd = toDateKey(new Date(y, m + 1, 0));
        const ms = computeStats(personId, mStart, mEnd);
        const pct = Math.min(100, Math.round((ms.activeDays / ms.daysCount) * 100));
        return `
          <div class="sub-bar-card">
            <div class="sub-bar-top">
              <span class="sub-bar-title">${MONTHS_LONG[m]}</span>
              <span class="sub-bar-stats tabular">
                <span style="color:var(--text-secondary);">${ms.activeDays}/${ms.daysCount} active days (${pct}%)</span>
              </span>
            </div>
            <div class="sub-bar-track"><div class="sub-bar-fill ${personId}" style="width:${pct}%"></div></div>
          </div>
        `;
      }).join("");

      bodyHtml = `
        <div class="quarter-grid">${monthCards}</div>
        <div class="sub-breakdown-list">${monthBars}</div>
      `;
    } else {
      // Yearly
      const y = parseDateKey(range.start).getFullYear();
      const now = new Date();
      const isCurYear = now.getFullYear() === y;
      const curMonth = now.getMonth();

      const tiles = [];
      for (let m = 0; m < 12; m++) {
        const mStart = toDateKey(new Date(y, m, 1));
        const mEnd = toDateKey(new Date(y, m + 1, 0));
        const ms = computeStats(personId, mStart, mEnd);
        const target = ms.daysCount * goal;
        const pct = target > 0 ? Math.min(100, Math.round((ms.totalSteps / target) * 100)) : 0;
        const curCls = isCurYear && m === curMonth ? `current-month ${personId}` : "";
        tiles.push(`
          <button type="button" class="year-month-tile ${curCls}" data-drill-month="${mStart}" data-person="${personId}">
            <div class="ym-head">
              <span class="ym-name">${MONTHS_SHORT[m]}</span>
              <span class="ym-total tabular">${formatCompactSteps(ms.totalSteps)}</span>
            </div>
            <div class="ym-chips tabular">
              <span class="stat-run">${ms.runs}R</span>
              <span class="stat-workout">${ms.pushupGoalDays}P</span>
              <span style="color:var(--text-muted);">${ms.stepGoalsHit}G</span>
            </div>
            <div class="ym-bar"><span style="width:${pct}%"></span></div>
          </button>
        `);
      }

      bodyHtml = `
        <div class="year-grid">${tiles.join("")}</div>
        <div class="legend-row">
          <span class="legend-item"><span class="stat-run">R</span>Runs</span>
          <span class="legend-item"><span class="stat-workout">P</span>50-pushup days</span>
          <span class="legend-item"><span style="color:var(--text-muted); font-weight:700;">G</span>Step goal days</span>
        </div>
      `;
    }

    return `
      <div class="card">
        <div class="segmented-control" role="tablist" aria-label="Breakdown timeframe">
          ${periodTabs.map((pt) => `
            <button type="button" class="seg-btn ${period === pt.id ? "active" : ""}" data-set-period="${pt.id}" data-person="${personId}" role="tab" aria-selected="${period === pt.id}">
              ${pt.label}
            </button>
          `).join("")}
        </div>

        <div class="period-nav">
          <button type="button" class="icon-btn" data-shift-period="-1" data-person="${personId}" aria-label="Previous period">${ICONS.prev}</button>
          <div class="period-label">
            ${escapeHtml(range.label)}
            <span class="period-sublabel tabular">${escapeHtml(range.sublabel)}</span>
          </div>
          <button type="button" class="icon-btn" data-shift-period="1" data-person="${personId}" aria-label="Next period">${ICONS.next}</button>
        </div>

        <div class="kpi-grid">
          <div class="kpi-card run">
            <div class="kpi-label">Runs</div>
            <div class="kpi-value tabular">${stats.runs}</div>
            <div class="kpi-meta tabular">${stats.runDist > 0 ? `${formatDist(stats.runDist)} ${unit}` : `${stats.daysCount}d window`}</div>
          </div>
          <div class="kpi-card workout">
            <div class="kpi-label">Pushups</div>
            <div class="kpi-value tabular">${formatNumber(stats.totalPushups)}</div>
            <div class="kpi-meta tabular">${stats.pushupGoalDays} goal day${stats.pushupGoalDays === 1 ? "" : "s"}</div>
          </div>
          <div class="kpi-card steps">
            <div class="kpi-label">Steps</div>
            <div class="kpi-value tabular">${formatCompactSteps(stats.totalSteps)}</div>
            <div class="kpi-meta tabular">${formatCompactSteps(stats.avgSteps)}/day avg</div>
          </div>
        </div>

        ${bodyHtml}
      </div>
    `;
  }

  /* -------------------------------------------------------------------------- */
  /* Render: Sync & Settings Modals                                             */
  /* -------------------------------------------------------------------------- */

  function renderSyncModal() {
    const body = document.getElementById("sync-modal-body");
    const cfg = state.syncConfig;

    let topHtml = "";
    if (cfg) {
      const shareToken = encodeSyncToken(cfg.gistId, cfg.pat);
      const statusClass = state.syncStatus === "error" ? "error" : "connected";
      const statusTitle = state.syncStatus === "error"
        ? "Sync error"
        : state.syncStatus === "syncing"
          ? "Syncing now…"
          : "Connected & syncing";
      const statusDesc = state.syncStatus === "error"
        ? state.syncError
        : `Last synced: ${formatLastSynced(cfg.lastSyncedAt)} · Gist ID: ${cfg.gistId.slice(0, 8)}…`;

      topHtml = `
        <div class="status-box ${statusClass}">
          <strong>${escapeHtml(statusTitle)}</strong>
          <span>${escapeHtml(statusDesc)}</span>
        </div>

        <div class="form-box">
          <h3>Your Shared Sync Token</h3>
          <p>Copy this token and paste it on the other phone so Andrew &amp; Dan see each other's updates.</p>
          <textarea class="text-area" readonly id="share-sync-token" aria-label="Shared Sync Token">${escapeHtml(shareToken)}</textarea>
          <div class="inline-row">
            <button type="button" class="btn btn-primary" id="copy-sync-token-btn">Copy Sync Token</button>
            <button type="button" class="btn btn-secondary" id="modal-sync-now-btn" ${state.isSyncing ? "disabled" : ""}>${state.isSyncing ? "Syncing…" : "Sync Now"}</button>
          </div>
        </div>

        <div class="inline-row">
          <button type="button" class="btn btn-danger btn-sm" id="disconnect-sync-btn">Disconnect Sync (Keep local data)</button>
        </div>
      `;
    } else {
      topHtml = `
        <div class="status-box info">
          <strong>Currently saving on this phone only</strong>
          <span>Set up a Sync Token once to share runs, pushups, and steps live between Andrew &amp; Dan's phones.</span>
        </div>

        <div class="form-box">
          <h3>Join with an existing Sync Token</h3>
          <p>Already set up on the other phone? Paste the shared token here.</p>
          <textarea class="text-area" id="join-sync-token-input" placeholder="Paste token starting with HT1."></textarea>
          <button type="button" class="btn btn-primary btn-block" id="connect-token-btn">Connect &amp; Sync</button>
        </div>

        <div class="form-box">
          <h3>Or create a new Sync Token</h3>
          <p>Uses a private GitHub Secret Gist (free, zero backend, only needs <strong>gist</strong> permission).</p>
          <ol class="steps-list">
            <li>On GitHub: <strong>Settings → Developer settings → Personal access tokens</strong></li>
            <li>Create a token with <strong>Gists</strong> read &amp; write access (or classic <code>gist</code> scope).</li>
            <li>Paste it below to generate one shareable Sync Token.</li>
          </ol>
          <label class="field-label" for="github-pat-input">GitHub Personal Access Token</label>
          <input type="password" class="text-input" id="github-pat-input" placeholder="github_pat_… or ghp_…" autocomplete="off" />
          <button type="button" class="btn btn-secondary btn-block" id="create-sync-token-btn">Create Shared Sync Token</button>
          <p style="font-size:11.5px; color:var(--text-muted);">Keep your Sync Token private between Andrew &amp; Dan. It is stored only in each phone's browser storage and never committed to GitHub.</p>
        </div>
      `;
    }

    body.innerHTML = `
      ${topHtml}
      <details class="details-toggle">
        <summary>Manual backup (Export / Import JSON)</summary>
        <div class="details-inner">
          <div class="inline-row">
            <button type="button" class="btn btn-secondary btn-sm" id="export-json-btn">Download JSON Backup</button>
            <label class="btn btn-secondary btn-sm" style="cursor:pointer;">
              Import JSON
              <input type="file" accept="application/json,.json" id="import-json-input" class="hidden" />
            </label>
          </div>
        </div>
      </details>
    `;

    // Bind modal-specific listeners
    const copyBtn = document.getElementById("copy-sync-token-btn");
    if (copyBtn) {
      copyBtn.addEventListener("click", async () => {
        const area = document.getElementById("share-sync-token");
        try {
          await navigator.clipboard.writeText(area.value);
          showToast("Sync Token copied!");
        } catch {
          area.select();
          document.execCommand("copy");
          showToast("Sync Token copied!");
        }
      });
    }

    const syncNowBtn = document.getElementById("modal-sync-now-btn");
    if (syncNowBtn) {
      syncNowBtn.addEventListener("click", () => performSync({ silent: false }));
    }

    const disconnectBtn = document.getElementById("disconnect-sync-btn");
    if (disconnectBtn) {
      disconnectBtn.addEventListener("click", () => {
        state.syncConfig = null;
        state.syncStatus = "local";
        state.syncError = "";
        saveSyncConfig(null);
        updateSyncUI();
        renderWelcome();
        renderSyncModal();
        showToast("Disconnected — local data kept");
      });
    }

    const connectBtn = document.getElementById("connect-token-btn");
    if (connectBtn) {
      connectBtn.addEventListener("click", async () => {
        const input = document.getElementById("join-sync-token-input").value;
        try {
          const decoded = decodeSyncToken(input);
          connectBtn.disabled = true;
          connectBtn.textContent = "Connecting…";
          state.syncConfig = { gistId: decoded.gistId, pat: decoded.pat, lastSyncedAt: 0 };
          saveSyncConfig(state.syncConfig);
          const ok = await performSync({ silent: false });
          if (!ok) {
            state.syncConfig = null;
            saveSyncConfig(null);
            state.syncStatus = "local";
            updateSyncUI();
          }
          renderSyncModal();
        } catch (err) {
          showToast(err.message || "Invalid Sync Token.");
          connectBtn.disabled = false;
          connectBtn.textContent = "Connect & Sync";
        }
      });
    }

    const createBtn = document.getElementById("create-sync-token-btn");
    if (createBtn) {
      createBtn.addEventListener("click", async () => {
        const pat = document.getElementById("github-pat-input").value.trim();
        if (!pat) {
          showToast("Paste your GitHub token first.");
          return;
        }
        try {
          createBtn.disabled = true;
          createBtn.textContent = "Creating…";
          const gistId = await createGistForSync(pat);
          state.syncConfig = { gistId, pat, lastSyncedAt: Date.now() };
          saveSyncConfig(state.syncConfig);
          state.syncStatus = "synced";
          state.syncError = "";
          updateSyncUI();
          renderWelcome();
          renderSyncModal();
          showToast("Shared Sync Token created!");
        } catch (err) {
          showToast(err.message || "Could not create Sync Token.");
          createBtn.disabled = false;
          createBtn.textContent = "Create Shared Sync Token";
        }
      });
    }

    const exportBtn = document.getElementById("export-json-btn");
    if (exportBtn) {
      exportBtn.addEventListener("click", () => {
        const blob = new Blob([JSON.stringify(state.data, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `habit-tracker-backup-${todayKey()}.json`;
        a.click();
        URL.revokeObjectURL(url);
        showToast("Backup downloaded");
      });
    }

    const importInput = document.getElementById("import-json-input");
    if (importInput) {
      importInput.addEventListener("change", async (e) => {
        const file = e.target.files && e.target.files[0];
        if (!file) return;
        try {
          const text = await file.text();
          const imported = normalizeData(JSON.parse(text));
          state.data = mergeDatasets(state.data, imported);
          saveData();
          scheduleSync(200);
          renderAll();
          showToast("Backup merged!");
          closeModal("sync-modal");
        } catch {
          showToast("Could not read that JSON file.");
        }
      });
    }
  }

  function renderSettingsModal() {
    const body = document.getElementById("settings-modal-body");
    const m = state.data.meta;

    body.innerHTML = `
      <div class="form-box">
        <h3>Daily Step Goals</h3>
        <div class="settings-grid">
          <div>
            <label class="field-label" for="goal-andrew">Andrew</label>
            <input type="number" class="text-input tabular" id="goal-andrew" min="1000" step="500" value="${m.andrewStepGoal}" />
          </div>
          <div>
            <label class="field-label" for="goal-dan">Dan</label>
            <input type="number" class="text-input tabular" id="goal-dan" min="1000" step="500" value="${m.danStepGoal}" />
          </div>
        </div>
      </div>

      <div class="form-box">
        <h3>Run Distance Unit</h3>
        <div class="inline-row">
          <button type="button" class="btn ${m.distanceUnit === "km" ? "btn-primary" : "btn-secondary"}" data-pick-unit="km">Kilometers (km)</button>
          <button type="button" class="btn ${m.distanceUnit === "mi" ? "btn-primary" : "btn-secondary"}" data-pick-unit="mi">Miles (mi)</button>
        </div>
      </div>

      <button type="button" class="btn btn-primary btn-block" id="save-settings-btn">Save Goals &amp; Units</button>
    `;

    let pendingUnit = m.distanceUnit;
    body.querySelectorAll("[data-pick-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        pendingUnit = btn.dataset.pickUnit;
        body.querySelectorAll("[data-pick-unit]").forEach((b) => {
          b.className = `btn ${b.dataset.pickUnit === pendingUnit ? "btn-primary" : "btn-secondary"}`;
        });
      });
    });

    document.getElementById("save-settings-btn").addEventListener("click", () => {
      const aGoal = Math.max(1000, Math.round(Number(document.getElementById("goal-andrew").value) || 8000));
      const dGoal = Math.max(1000, Math.round(Number(document.getElementById("goal-dan").value) || 8000));
      state.data.meta = {
        distanceUnit: pendingUnit,
        andrewStepGoal: aGoal,
        danStepGoal: dGoal,
        updatedAt: Date.now()
      };
      saveData();
      scheduleSync();
      renderAll();
      closeModal("settings-modal");
      showToast("Goals saved");
    });
  }

  /* -------------------------------------------------------------------------- */
  /* Modals, Tabs & Toast                                                       */
  /* -------------------------------------------------------------------------- */

  function openModal(id) {
    if (id === "sync-modal") renderSyncModal();
    if (id === "settings-modal") renderSettingsModal();
    document.getElementById(id).classList.remove("hidden");
  }

  function closeModal(id) {
    document.getElementById(id).classList.add("hidden");
  }

  function switchTab(tabId) {
    if (!["welcome", "andrew", "dan"].includes(tabId)) return;
    state.activeTab = tabId;

    document.querySelectorAll(".tab-btn").forEach((btn) => {
      const active = btn.dataset.tab === tabId;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", active ? "true" : "false");
    });

    for (const id of ["welcome", "andrew", "dan"]) {
      document.getElementById(`panel-${id}`).classList.toggle("hidden", id !== tabId);
    }

    renderAll();
    window.scrollTo({ top: 0, behavior: "instant" in window ? "instant" : "auto" });
  }

  function renderAll() {
    updateSyncUI();
    if (state.activeTab === "welcome") renderWelcome();
    else if (state.activeTab === "andrew") renderPerson("andrew");
    else if (state.activeTab === "dan") renderPerson("dan");
  }

  function showToast(msg) {
    const container = document.getElementById("toast-container");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => {
      el.style.opacity = "0";
      el.style.transition = "opacity 0.25s ease";
      setTimeout(() => el.remove(), 260);
    }, 2600);
  }

  /* -------------------------------------------------------------------------- */
  /* Event Delegation                                                           */
  /* -------------------------------------------------------------------------- */

  document.addEventListener("click", (e) => {
    const closeBtn = e.target.closest("[data-close-modal]");
    if (closeBtn) {
      closeModal(closeBtn.dataset.closeModal);
      return;
    }

    if (e.target.classList.contains("modal-backdrop")) {
      e.target.classList.add("hidden");
      return;
    }

    const tabBtn = e.target.closest(".tab-btn");
    if (tabBtn) {
      switchTab(tabBtn.dataset.tab);
      return;
    }

    const gotoBtn = e.target.closest("[data-goto-tab]");
    if (gotoBtn) {
      switchTab(gotoBtn.dataset.gotoTab);
      return;
    }

    const brand = e.target.closest("#brand-home");
    if (brand) {
      switchTab("welcome");
      return;
    }

    if (e.target.closest("#sync-open-btn") || e.target.closest('[data-action="open-sync"]')) {
      openModal("sync-modal");
      return;
    }

    if (e.target.closest('[data-action="sync-now"]')) {
      performSync({ silent: false });
      return;
    }

    if (e.target.closest("#settings-open-btn")) {
      openModal("settings-modal");
      return;
    }

    const comparePill = e.target.closest("[data-compare-period]");
    if (comparePill) {
      state.comparePeriod = comparePill.dataset.comparePeriod;
      renderWelcome();
      return;
    }

    const shiftDay = e.target.closest("[data-shift-day]");
    if (shiftDay) {
      const p = shiftDay.dataset.person;
      const ui = state.personUI[p];
      ui.selectedDate = addDays(ui.selectedDate, Number(shiftDay.dataset.shiftDay));
      if (ui.period === "weekly") ui.anchorDate = ui.selectedDate;
      renderPerson(p);
      return;
    }

    const jumpToday = e.target.closest("[data-jump-today]");
    if (jumpToday) {
      const p = jumpToday.dataset.jumpToday;
      const t = todayKey();
      state.personUI[p].selectedDate = t;
      state.personUI[p].anchorDate = t;
      renderPerson(p);
      return;
    }

    const selDate = e.target.closest("[data-select-date]");
    if (selDate) {
      const p = selDate.dataset.person;
      state.personUI[p].selectedDate = selDate.dataset.selectDate;
      renderPerson(p);
      return;
    }

    const toggleHabit = e.target.closest("[data-toggle-habit]");
    if (toggleHabit) {
      const p = toggleHabit.dataset.person;
      const d = toggleHabit.dataset.date;
      const habit = toggleHabit.dataset.toggleHabit;
      const cur = getEntry(p, d);
      updateEntry(p, d, { [habit]: !cur[habit] });
      return;
    }

    const setRunDist = e.target.closest("[data-set-run-dist]");
    if (setRunDist) {
      const p = setRunDist.dataset.person;
      const d = setRunDist.dataset.date;
      const dist = Number(setRunDist.dataset.setRunDist);
      updateEntry(p, d, { run: true, runDist: dist });
      return;
    }

    const togglePushups = e.target.closest("[data-toggle-pushups]");
    if (togglePushups) {
      const p = togglePushups.dataset.togglePushups;
      const d = togglePushups.dataset.date;
      const cur = getEntry(p, d);
      const next = cur.pushups >= PUSHUP_GOAL ? 0 : PUSHUP_GOAL;
      updateEntry(p, d, { pushups: next, workout: next >= PUSHUP_GOAL });
      return;
    }

    const addPushups = e.target.closest("[data-add-pushups]");
    if (addPushups) {
      const p = addPushups.dataset.person;
      const d = addPushups.dataset.date;
      const delta = Number(addPushups.dataset.addPushups);
      const cur = getEntry(p, d);
      const next = cur.pushups + delta;
      updateEntry(p, d, { pushups: next, workout: next >= PUSHUP_GOAL });
      return;
    }

    const setPushups = e.target.closest("[data-set-pushups]");
    if (setPushups) {
      const p = setPushups.dataset.person;
      const d = setPushups.dataset.date;
      const val = Number(setPushups.dataset.setPushups);
      updateEntry(p, d, { pushups: val, workout: val >= PUSHUP_GOAL });
      return;
    }

    const addSteps = e.target.closest("[data-add-steps]");
    if (addSteps) {
      const p = addSteps.dataset.person;
      const d = addSteps.dataset.date;
      const delta = Number(addSteps.dataset.addSteps);
      const cur = getEntry(p, d);
      updateEntry(p, d, { steps: cur.steps + delta });
      return;
    }

    const setSteps = e.target.closest("[data-set-steps]");
    if (setSteps) {
      const p = setSteps.dataset.person;
      const d = setSteps.dataset.date;
      const val = Number(setSteps.dataset.setSteps);
      updateEntry(p, d, { steps: val });
      return;
    }

    const setPeriod = e.target.closest("[data-set-period]");
    if (setPeriod) {
      const p = setPeriod.dataset.person;
      state.personUI[p].period = setPeriod.dataset.setPeriod;
      renderPerson(p);
      return;
    }

    const shiftPeriodBtn = e.target.closest("[data-shift-period]");
    if (shiftPeriodBtn) {
      const p = shiftPeriodBtn.dataset.person;
      const ui = state.personUI[p];
      ui.anchorDate = shiftAnchor(ui.period, ui.anchorDate, Number(shiftPeriodBtn.dataset.shiftPeriod));
      renderPerson(p);
      return;
    }

    const drillMonth = e.target.closest("[data-drill-month]");
    if (drillMonth) {
      const p = drillMonth.dataset.person;
      state.personUI[p].period = "monthly";
      state.personUI[p].anchorDate = drillMonth.dataset.drillMonth;
      renderPerson(p);
      return;
    }
  });

  // Live typing inside Run distance / Pushups / Steps
  document.addEventListener("input", (e) => {
    const fieldEl = e.target.closest("[data-live-field]");
    if (!fieldEl) return;
    const p = fieldEl.dataset.person;
    const d = fieldEl.dataset.date;
    const field = fieldEl.dataset.liveField;

    if (field === "steps") {
      const val = Math.max(0, Math.round(Number(fieldEl.value) || 0));
      updateEntry(p, d, { steps: val }, { rerender: false });
      const goal = getStepGoal(p);
      const pct = Math.min(100, Math.round((val / goal) * 100));
      const hit = val >= goal;
      const sub = document.getElementById(`steps-sub-${p}`);
      const badge = document.getElementById(`steps-badge-${p}`);
      const bar = document.getElementById(`steps-bar-${p}`);
      const card = document.getElementById(`steps-card-${p}`);
      if (sub) sub.textContent = `${formatNumber(val)} / ${formatNumber(goal)} goal`;
      if (badge) {
        badge.textContent = hit ? "Goal hit ✓" : `${pct}%`;
        badge.classList.toggle("goal-hit", hit);
      }
      if (bar) bar.style.width = `${pct}%`;
      if (card) card.classList.toggle("done", hit);
    } else if (field === "pushups") {
      const val = Math.max(0, Math.round(Number(fieldEl.value) || 0));
      const hit = val >= PUSHUP_GOAL;
      updateEntry(p, d, { pushups: val, workout: hit }, { rerender: false });
      const pct = Math.min(100, Math.round((val / PUSHUP_GOAL) * 100));
      const sub = document.getElementById(`pushups-sub-${p}`);
      const toggle = document.getElementById(`pushups-toggle-${p}`);
      const bar = document.getElementById(`pushups-bar-${p}`);
      const card = document.getElementById(`pushups-card-${p}`);
      if (sub) sub.textContent = `${val} / ${PUSHUP_GOAL} goal${hit ? ` (${pct}%)` : ""}`;
      if (toggle) {
        toggle.innerHTML = hit ? `${ICONS.check} 50 Done` : "Mark 50";
        toggle.classList.toggle("done", hit);
      }
      if (bar) bar.style.width = `${pct}%`;
      if (card) card.classList.toggle("done", hit);
    } else if (field === "runDist") {
      const val = Math.max(0, Number(fieldEl.value) || 0);
      updateEntry(p, d, { runDist: val, ...(val > 0 ? { run: true } : {}) }, { rerender: false });
    }
  });

  // Commit UI breakdown refresh after leaving an input or picking a date
  document.addEventListener("change", (e) => {
    const picker = e.target.closest("[data-pick-date]");
    if (picker && picker.value) {
      const p = picker.dataset.pickDate;
      state.personUI[p].selectedDate = picker.value;
      state.personUI[p].anchorDate = picker.value;
      renderPerson(p);
      return;
    }

    const fieldEl = e.target.closest("[data-live-field]");
    if (fieldEl) {
      const p = fieldEl.dataset.person;
      if (state.activeTab === p) renderPerson(p);
    }
  });

  // Keyboard shortcut: Escape closes modals; Enter/Space activates brand button
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      closeModal("sync-modal");
      closeModal("settings-modal");
    }
    if ((e.key === "Enter" || e.key === " ") && e.target.id === "brand-home") {
      e.preventDefault();
      switchTab("welcome");
    }
  });

  // Auto-sync when coming back to the app on mobile
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.syncConfig) {
      performSync({ silent: true });
    }
  });

  /* -------------------------------------------------------------------------- */
  /* Boot                                                                       */
  /* -------------------------------------------------------------------------- */

  renderAll();
  if (state.syncConfig) {
    performSync({ silent: true });
  }
})();
