import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.4";
import { SUPABASE_URL, SUPABASE_KEY, ADMIN_PIN } from "./config.js";

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);

// ===== 状態 =====
const state = {
  trip: null,
  attractions: [],
  members: [],
  wishes: [],         // 全メンバー分
  fixedEvents: [],
  schedule: [],
  currentMember: null,
  filters: { search: "", area: "", hideRated: false, familySort: "consensus" },
};

// 優先度の表示
const PRIO = {
  1: { emoji: "🔥", label: "絶対" },
  2: { emoji: "⭐", label: "乗りたい" },
  3: { emoji: "👍", label: "あれば" },
  4: { emoji: "🤷", label: "どちらでも" },
  5: { emoji: "❌", label: "パス" },
};

// ===== 初期化 =====
async function init() {
  await loadTrip();
  if (!state.trip) {
    show("setup-screen");
    setupSetup();
  } else {
    show("login-screen");
    setupLogin();
  }
}

function show(id) {
  document.querySelectorAll(".screen").forEach(s => s.style.display = "none");
  document.getElementById(id).style.display = "flex";
}

// ===== データロード =====
async function loadTrip() {
  const { data } = await sb.from("trips").select("*").order("created_at", { ascending: false }).limit(1);
  state.trip = data?.[0] || null;
}

async function loadAll() {
  const [att, mem, wish, fe, sch] = await Promise.all([
    sb.from("attractions").select("*"),
    sb.from("members").select("*").eq("trip_id", state.trip.id),
    sb.from("wishes").select("*"),
    sb.from("fixed_events").select("*").eq("trip_id", state.trip.id).order("start_time"),
    sb.from("schedule_items").select("*").eq("trip_id", state.trip.id).order("position"),
  ]);
  state.attractions = att.data || [];
  state.members = mem.data || [];
  state.wishes = wish.data || [];
  state.fixedEvents = fe.data || [];
  state.schedule = sch.data || [];
}

// ===== 初回セットアップ =====
function setupSetup() {
  document.getElementById("setup-btn").onclick = async () => {
    const name = document.getElementById("setup-name").value.trim();
    const date = document.getElementById("setup-date").value;
    const passcode = document.getElementById("setup-passcode").value.trim();
    if (!name || !passcode) return alert("名前と合言葉は必須です");
    const { data, error } = await sb.from("trips").insert({ name, trip_date: date || null, passcode }).select().single();
    if (error) return alert("エラー: " + error.message);
    state.trip = data;
    show("login-screen");
    setupLogin();
  };
}

// ===== ログイン =====
function setupLogin() {
  document.getElementById("passcode-btn").onclick = async () => {
    const code = document.getElementById("passcode-input").value;
    if (code !== state.trip.passcode) {
      document.getElementById("passcode-error").textContent = "合言葉が違います";
      return;
    }
    document.getElementById("passcode-error").textContent = "";
    document.getElementById("login-stage-1").style.display = "none";
    document.getElementById("login-stage-2").style.display = "block";
    await loadAll();
    renderMemberPicker();
  };

  document.getElementById("add-member-btn").onclick = () => {
    document.getElementById("add-member-form").style.display = "block";
  };

  document.getElementById("save-member-btn").onclick = async () => {
    const name = document.getElementById("new-name").value.trim();
    const height = parseInt(document.getElementById("new-height").value, 10) || null;
    if (!name) return;
    const { data, error } = await sb.from("members").insert({ trip_id: state.trip.id, name, height_cm: height }).select().single();
    if (error) return alert(error.message);
    state.members.push(data);
    enterApp(data);
  };
}

function renderMemberPicker() {
  const list = document.getElementById("member-list");
  list.innerHTML = "";
  state.members.forEach(m => {
    const el = document.createElement("div");
    el.className = "member-pick";
    el.textContent = `${m.name}${m.height_cm ? ` (${m.height_cm}cm)` : ""}`;
    el.onclick = () => enterApp(m);
    list.appendChild(el);
  });
}

async function enterApp(member) {
  state.currentMember = member;
  localStorage.setItem("usj_member_id", member.id);
  show("main-screen");
  setupMain();
  await refresh();
  setupRealtime();
}

// ===== メイン =====
function setupMain() {
  document.getElementById("trip-name").textContent = state.trip.name;
  document.getElementById("trip-date").textContent = state.trip.trip_date || "";
  document.getElementById("current-member").textContent = state.currentMember.name;
  document.getElementById("logout-btn").onclick = () => {
    localStorage.removeItem("usj_member_id");
    location.reload();
  };

  // タブ切替
  document.querySelectorAll(".nav-btn").forEach(btn => {
    btn.onclick = () => {
      document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      const tab = btn.dataset.tab;
      document.querySelectorAll(".tab-content").forEach(t => t.style.display = "none");
      document.getElementById(`tab-${tab}`).style.display = "block";
      if (tab === "family") renderFamily();
      if (tab === "schedule") renderSchedule();
      if (tab === "admin") renderAdmin();
    };
  });

  // フィルタ
  document.getElementById("search-input").oninput = (e) => {
    state.filters.search = e.target.value.toLowerCase();
    renderWishes();
  };
  const areaSel = document.getElementById("area-filter");
  areaSel.innerHTML = '<option value="">全エリア</option>' +
    [...new Set(state.attractions.map(a => a.area).filter(Boolean))].sort()
      .map(a => `<option value="${a}">${a}</option>`).join("");
  areaSel.onchange = (e) => { state.filters.area = e.target.value; renderWishes(); };
  document.getElementById("hide-rated").onchange = (e) => { state.filters.hideRated = e.target.checked; renderWishes(); };

  document.getElementById("family-sort").onchange = (e) => { state.filters.familySort = e.target.value; renderFamily(); };

  // 管理画面
  document.getElementById("admin-unlock-btn").onclick = () => {
    if (document.getElementById("admin-pin").value === ADMIN_PIN) {
      document.getElementById("admin-locked").style.display = "none";
      document.getElementById("admin-unlocked").style.display = "block";
    } else alert("PINが違います");
  };
}

async function refresh() {
  await loadAll();
  renderWishes();
}

// ===== 希望タブ =====
function renderWishes() {
  const list = document.getElementById("attractions-list");
  const myWishes = new Map(state.wishes.filter(w => w.member_id === state.currentMember.id).map(w => [w.attraction_id, w]));
  const filtered = state.attractions.filter(a => {
    if (state.filters.search && !a.name.toLowerCase().includes(state.filters.search)) return false;
    if (state.filters.area && a.area !== state.filters.area) return false;
    if (state.filters.hideRated && myWishes.has(a.id)) return false;
    return true;
  });
  // エリア順 → 名前順
  filtered.sort((a, b) => (a.area || "").localeCompare(b.area || "") || a.name.localeCompare(b.name));
  list.innerHTML = filtered.map(a => attractionCard(a, myWishes.get(a.id))).join("");
  list.querySelectorAll(".prio-btn").forEach(btn => {
    btn.onclick = () => setPriority(btn.dataset.attraction, parseInt(btn.dataset.p, 10));
  });
}

function attractionCard(a, myWish) {
  const tags = [];
  if (a.tags?.includes("絶叫")) tags.push('<span class="tag thrill">絶叫</span>');
  if (a.tags?.includes("ファミリー")) tags.push('<span class="tag family">ファミリー</span>');
  if (a.tags?.includes("水濡れ")) tags.push('<span class="tag wet">水濡れ</span>');
  if (a.tags?.includes("ショー")) tags.push('<span class="tag show">ショー</span>');
  if (a.express_pass) tags.push('<span class="tag express">エクスプレス対応</span>');
  if (a.height_min_alone_cm) tags.push(`<span class="tag height">身長${a.height_min_alone_cm}cm〜</span>`);

  const prios = [1,2,3,4,5].map(p => {
    const active = myWish?.priority === p ? "active" : "";
    return `<button class="prio-btn ${active}" data-attraction="${a.id}" data-p="${p}">
      <span class="emoji">${PRIO[p].emoji}</span><span>${PRIO[p].label}</span>
    </button>`;
  }).join("");

  return `<div class="card">
    <h3>${escapeHtml(a.name)}</h3>
    <div class="meta">${a.area || ""} ${a.duration ? "・" + a.duration : ""}</div>
    <div class="tags">${tags.join("")}</div>
    <div class="priority-row">${prios}</div>
  </div>`;
}

async function setPriority(attractionId, priority) {
  const existing = state.wishes.find(w => w.member_id === state.currentMember.id && w.attraction_id === attractionId);
  if (existing) {
    if (existing.priority === priority) {
      // 同じボタンをタップ → 解除
      await sb.from("wishes").delete().eq("id", existing.id);
      state.wishes = state.wishes.filter(w => w.id !== existing.id);
    } else {
      const { data } = await sb.from("wishes").update({ priority }).eq("id", existing.id).select().single();
      Object.assign(existing, data);
    }
  } else {
    const { data, error } = await sb.from("wishes").insert({
      member_id: state.currentMember.id,
      attraction_id: attractionId,
      priority,
    }).select().single();
    if (error) return alert(error.message);
    state.wishes.push(data);
  }
  renderWishes();
}

// ===== 家族タブ =====
function renderFamily() {
  const list = document.getElementById("family-list");
  // アトラクションごとに家族の票を集計
  const rows = state.attractions.map(a => {
    const votes = state.members.map(m => {
      const w = state.wishes.find(x => x.member_id === m.id && x.attraction_id === a.id);
      return { member: m, wish: w };
    });
    const rated = votes.filter(v => v.wish);
    const score = rated.reduce((s, v) => s + (6 - v.wish.priority), 0); // 1=5pt, 5=1pt
    const variance = rated.length >= 2
      ? Math.max(...rated.map(v => v.wish.priority)) - Math.min(...rated.map(v => v.wish.priority))
      : 0;
    return { attraction: a, votes, score, variance, ratedCount: rated.length };
  }).filter(r => r.ratedCount > 0);

  if (state.filters.familySort === "consensus") rows.sort((a,b) => b.score - a.score);
  else if (state.filters.familySort === "conflict") rows.sort((a,b) => b.variance - a.variance);
  else rows.sort((a,b) => (a.attraction.area || "").localeCompare(b.attraction.area || ""));

  list.innerHTML = rows.map(r => {
    const votes = r.votes.map(v => {
      const emoji = v.wish ? PRIO[v.wish.priority].emoji : "—";
      return `<span class="member-vote"><span class="name">${escapeHtml(v.member.name)}</span><span class="emoji">${emoji}</span></span>`;
    }).join("");
    return `<div class="card">
      <h3>${escapeHtml(r.attraction.name)}</h3>
      <div class="meta">${r.attraction.area || ""}</div>
      <div class="family-row">${votes}</div>
    </div>`;
  }).join("") || '<p style="text-align:center;color:var(--muted);padding:40px">まだ希望が登録されていません</p>';
}

// ===== スケジュールタブ =====
function renderSchedule() {
  const list = document.getElementById("schedule-list");
  // 固定イベント + スケジュール項目をマージして時刻順に
  const items = [];
  state.fixedEvents.forEach(fe => {
    items.push({ kind: "fixed", id: fe.id, time: fe.start_time, end: fe.end_time, title: fe.title, sub: kindLabel(fe.kind) + (fe.note ? " / " + fe.note : ""), fixed: true });
  });
  state.schedule.forEach(si => {
    const a = state.attractions.find(x => x.id === si.attraction_id);
    items.push({
      kind: "sched",
      id: si.id,
      time: si.start_time,
      end: si.end_time,
      title: si.custom_title || a?.name || "(未指定)",
      sub: a?.area || "",
      pos: si.position,
    });
  });
  items.sort((a,b) => (a.time || "99:99").localeCompare(b.time || "99:99") || (a.pos||0) - (b.pos||0));

  list.innerHTML = items.length ? items.map(it => `
    <div class="sched-item ${it.fixed ? "fixed" : ""}">
      <div class="time">${formatTime(it.time)}${it.end ? "〜" + formatTime(it.end) : ""}</div>
      <div class="body">
        <div class="title">${escapeHtml(it.title)}</div>
        <div class="sub">${escapeHtml(it.sub)}</div>
      </div>
      <div class="actions">
        ${!it.fixed ? `<button data-del-sched="${it.id}">削除</button>` : ""}
      </div>
    </div>
  `).join("") : '<p style="text-align:center;color:var(--muted);padding:40px">「自動生成」で家族の希望からスケジュールを作成</p>';

  list.querySelectorAll("[data-del-sched]").forEach(btn => {
    btn.onclick = async () => {
      await sb.from("schedule_items").delete().eq("id", btn.dataset.delSched);
      await refresh(); renderSchedule();
    };
  });

  document.getElementById("generate-schedule-btn").onclick = generateSchedule;
  document.getElementById("add-schedule-btn").onclick = addScheduleItem;
}

async function generateSchedule() {
  if (!confirm("家族の希望からスケジュールを再生成します。既存のスケジュール項目（手動追加分含む）は削除されます。続行しますか？")) return;
  await sb.from("schedule_items").delete().eq("trip_id", state.trip.id);

  // 各アトラクションのスコア（=家族の合意度）でソート
  const candidates = state.attractions.map(a => {
    const votes = state.wishes.filter(w => w.attraction_id === a.id);
    if (votes.length === 0) return null;
    const score = votes.reduce((s,w) => s + (6 - w.priority), 0);
    const wantCount = votes.filter(w => w.priority <= 3).length;
    return { a, score, wantCount };
  }).filter(Boolean).filter(c => c.wantCount > 0);
  candidates.sort((x,y) => y.score - x.score);

  // 固定イベントの時間帯を取得
  const fixedTimes = state.fixedEvents.map(fe => ({ start: fe.start_time, end: fe.end_time, title: fe.title }));

  // 開園〜閉園の時刻
  const openEv = state.fixedEvents.find(e => e.kind === "park_open");
  const closeEv = state.fixedEvents.find(e => e.kind === "park_close");
  let cursor = openEv?.start_time || "09:00";
  const closeTime = closeEv?.start_time || "21:00";

  const items = [];
  let pos = 0;
  for (const c of candidates) {
    if (cursor >= closeTime) break;
    // 固定イベント時間帯はスキップ
    const overlap = fixedTimes.find(ft => ft.start && ft.end && cursor >= ft.start && cursor < ft.end);
    if (overlap) cursor = overlap.end;
    if (cursor >= closeTime) break;
    items.push({
      trip_id: state.trip.id,
      position: pos++,
      start_time: cursor,
      attraction_id: c.a.id,
    });
    // 所要時間 + 待ち時間目安として60分進める
    cursor = addMinutes(cursor, 60);
  }
  if (items.length) await sb.from("schedule_items").insert(items);
  await refresh(); renderSchedule();
}

async function addScheduleItem() {
  const title = prompt("項目タイトル（例: 昼食、休憩）");
  if (!title) return;
  const time = prompt("開始時刻 (HH:MM)", "12:00");
  await sb.from("schedule_items").insert({
    trip_id: state.trip.id,
    position: state.schedule.length,
    start_time: time || null,
    custom_title: title,
  });
  await refresh(); renderSchedule();
}

// ===== 管理タブ =====
function renderAdmin() {
  // 旅行情報
  document.getElementById("admin-trip-name").value = state.trip.name;
  document.getElementById("admin-trip-date").value = state.trip.trip_date || "";
  document.getElementById("admin-trip-passcode").value = state.trip.passcode;
  document.getElementById("admin-save-trip").onclick = async () => {
    const upd = {
      name: document.getElementById("admin-trip-name").value,
      trip_date: document.getElementById("admin-trip-date").value || null,
      passcode: document.getElementById("admin-trip-passcode").value,
    };
    await sb.from("trips").update(upd).eq("id", state.trip.id);
    Object.assign(state.trip, upd);
    setupMain();
    alert("保存しました");
  };

  // 固定イベント一覧
  const feList = document.getElementById("fixed-events-list");
  feList.innerHTML = state.fixedEvents.map(fe => `
    <div class="fe-item">
      <div>
        <strong>${formatTime(fe.start_time)}${fe.end_time ? "〜" + formatTime(fe.end_time) : ""}</strong>
        ${escapeHtml(fe.title)} <small style="color:var(--muted)">[${kindLabel(fe.kind)}]</small>
      </div>
      <button class="btn-secondary" data-del-fe="${fe.id}" style="padding:6px 10px;font-size:13px">削除</button>
    </div>
  `).join("") || '<p style="color:var(--muted);font-size:14px">未登録</p>';
  feList.querySelectorAll("[data-del-fe]").forEach(btn => {
    btn.onclick = async () => {
      await sb.from("fixed_events").delete().eq("id", btn.dataset.delFe);
      await refresh(); renderAdmin();
    };
  });

  // アトラクションselect
  const aSel = document.getElementById("fe-attraction");
  aSel.innerHTML = '<option value="">アトラクション選択（任意）</option>' +
    state.attractions.map(a => `<option value="${a.id}">${escapeHtml(a.name)}</option>`).join("");

  document.getElementById("fe-add-btn").onclick = async () => {
    const row = {
      trip_id: state.trip.id,
      kind: document.getElementById("fe-kind").value,
      title: document.getElementById("fe-title").value || kindLabel(document.getElementById("fe-kind").value),
      start_time: document.getElementById("fe-start").value || null,
      end_time: document.getElementById("fe-end").value || null,
      attraction_id: document.getElementById("fe-attraction").value || null,
      note: document.getElementById("fe-note").value || null,
    };
    if (!row.start_time) return alert("開始時刻は必須です");
    const { error } = await sb.from("fixed_events").insert(row);
    if (error) return alert(error.message);
    document.getElementById("fe-title").value = "";
    document.getElementById("fe-start").value = "";
    document.getElementById("fe-end").value = "";
    document.getElementById("fe-attraction").value = "";
    document.getElementById("fe-note").value = "";
    await refresh(); renderAdmin();
  };

  // メンバー管理
  const ml = document.getElementById("admin-members");
  ml.innerHTML = state.members.map(m => `
    <div class="fe-item">
      <div><strong>${escapeHtml(m.name)}</strong> ${m.height_cm ? m.height_cm + "cm" : ""}</div>
      <button class="btn-secondary" data-del-m="${m.id}" style="padding:6px 10px;font-size:13px">削除</button>
    </div>
  `).join("") || '<p style="color:var(--muted);font-size:14px">なし</p>';
  ml.querySelectorAll("[data-del-m]").forEach(btn => {
    btn.onclick = async () => {
      if (!confirm("このメンバーと関連する希望を全て削除します。よろしいですか？")) return;
      await sb.from("members").delete().eq("id", btn.dataset.delM);
      await refresh(); renderAdmin();
    };
  });

  document.getElementById("admin-clear-schedule").onclick = async () => {
    if (!confirm("スケジュール全削除します。元に戻せません。")) return;
    await sb.from("schedule_items").delete().eq("trip_id", state.trip.id);
    await refresh(); renderSchedule();
  };
}

// ===== Realtime =====
function setupRealtime() {
  sb.channel("usj-app")
    .on("postgres_changes", { event: "*", schema: "public", table: "wishes" }, async () => {
      await loadAll();
      const active = document.querySelector(".nav-btn.active")?.dataset.tab;
      if (active === "wishes") renderWishes();
      else if (active === "family") renderFamily();
      else if (active === "schedule") renderSchedule();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "members" }, async () => { await loadAll(); })
    .on("postgres_changes", { event: "*", schema: "public", table: "fixed_events" }, async () => {
      await loadAll();
      const active = document.querySelector(".nav-btn.active")?.dataset.tab;
      if (active === "schedule") renderSchedule();
      if (active === "admin") renderAdmin();
    })
    .on("postgres_changes", { event: "*", schema: "public", table: "schedule_items" }, async () => {
      await loadAll();
      if (document.querySelector(".nav-btn.active")?.dataset.tab === "schedule") renderSchedule();
    })
    .subscribe();
}

// ===== ユーティリティ =====
function escapeHtml(s) {
  return String(s ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c]));
}
function formatTime(t) {
  if (!t) return "";
  return t.slice(0, 5);
}
function addMinutes(time, mins) {
  const [h, m] = time.split(":").map(Number);
  const total = h * 60 + m + mins;
  const nh = Math.floor(total / 60) % 24;
  const nm = total % 60;
  return `${String(nh).padStart(2, "0")}:${String(nm).padStart(2, "0")}`;
}
function kindLabel(k) {
  return { park_open: "開園", park_close: "退園", private_time: "貸切", express_pass: "EP予約", meal: "食事", other: "その他" }[k] || k;
}

init();
