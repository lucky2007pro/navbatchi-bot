// Telegram Web App SDK initsializatsiyasi
const tg = window.Telegram?.WebApp || null;

if (tg) {
  try {
    tg.ready();
    tg.expand();
    if (tg.setHeaderColor) {
      tg.setHeaderColor("#0B0C0E");
    }
    if (tg.setBackgroundColor) {
      tg.setBackgroundColor("#0B0C0E");
    }
  } catch (e) {
    console.error("Telegram WebApp initsializatsiya xatosi:", e);
  }
}

// Global holat (State)
let appState = {
  chatId: null,
  group: null,
  members: [],
  tasks: [],
  currentDuty: null,
  currentIndex: 0,
  isAdmin: false,
  ratings: [],

  // Moliya va Bozorlik
  fundBalance: 0,
  monthExpense: 0,
  recentExpenses: [],
  recentFund: [],
  financeFilter: "all",
  rentSettings: { total_amount: 0, due_day: 5 },
  rentStatus: [],
  shoppingItems: [],

  // 1 oylik kalendar va kun almashtirish
  calYear: null,
  calMonth: null,
  monthlySchedule: null,
  selectedSwapDay: null,
  pendingSwapTarget: null,
  activeAwayMember: null,
};

// URL parametrlarini o'qish
function getUrlParam(name) {
  const params = new URLSearchParams(window.location.search);
  let val = params.get(name);
  if (!val && tg?.initDataUnsafe?.start_param) {
    val = tg.initDataUnsafe.start_param;
  }
  return val;
}

// Haptic tebranish yordamchisi
function triggerHaptic(type = "light") {
  if (tg?.HapticFeedback) {
    if (type === "success" || type === "error" || type === "warning") {
      tg.HapticFeedback.notificationOccurred(type);
    } else {
      tg.HapticFeedback.impactOccurred(type);
    }
  }
}

// Toast xabari
function showToast(message, type = "success") {
  const toast = document.getElementById("toast");
  toast.textContent = message;
  toast.className = `toast ${type}`;
  toast.classList.remove("hidden");
  triggerHaptic(type === "error" ? "error" : "success");

  setTimeout(() => {
    toast.classList.add("hidden");
  }, 3200);
}

// Modal oynalarni yopish
function closeModals() {
  document.querySelectorAll(".modal-overlay").forEach((m) => m.classList.add("hidden"));
}

// Barcha ma'lumotlarni yuklash (Guruh + Moliya)
async function loadAllData() {
  const rawChatId = getUrlParam("chat_id");
  const parsedChatId = rawChatId ? Number(rawChatId) : NaN;
  if (!rawChatId || Number.isNaN(parsedChatId) || parsedChatId >= 0) {
    showError(
      "Faqat guruhlar uchun",
      "Smart Kvartira Web App shaxsiy chatda ishlamaydi. Iltimos, bot qo'shilgan Telegram guruhiga kiring va /webapp tugmasini bosing."
    );
    return;
  }
  appState.chatId = String(parsedChatId);

  const loadingSpinner = document.getElementById("loading-spinner");
  const mainContent = document.getElementById("main-content");
  const errorScreen = document.getElementById("error-screen");

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    // 1. Guruh va Navbatchilik ma'lumotlari
    const resGroup = await fetch(`/api/group-data?chat_id=${encodeURIComponent(appState.chatId)}`, { headers });
    const dataGroup = await resGroup.json();
    if (!resGroup.ok || !dataGroup.success) {
      throw new Error(dataGroup.error || "Guruh ma'lumotlarini yuklab bo'lmadi.");
    }

    appState.group = dataGroup.group;
    appState.members = dataGroup.members || [];
    appState.tasks = dataGroup.tasks ? dataGroup.tasks.map((t) => t.task_text || t) : [];
    appState.currentDuty = dataGroup.current_duty;
    appState.currentIndex = dataGroup.current_index || 0;
    appState.isAdmin = Boolean(dataGroup.is_admin);
    appState.ratings = dataGroup.ratings || [];

    // 2. Moliya va Bozorlik ma'lumotlari
    const resFinance = await fetch(`/api/finance-data?chat_id=${encodeURIComponent(appState.chatId)}`, { headers });
    const dataFinance = await resFinance.json();
    if (resFinance.ok && dataFinance.success) {
      appState.fundBalance = dataFinance.fund_balance || 0;
      appState.monthExpense = dataFinance.month_expense || 0;
      appState.recentExpenses = dataFinance.recent_expenses || [];
      appState.recentFund = dataFinance.recent_fund || [];
      appState.rentSettings = dataFinance.rent_settings || { total_amount: 0, due_day: 5 };
      appState.rentStatus = dataFinance.rent_status || [];
      appState.shoppingItems = dataFinance.shopping_items || [];
    }

    // 3. 1 oylik kalendar jadvali
    await loadMonthlySchedule(appState.calYear, appState.calMonth, false);

    renderAll();

    loadingSpinner.classList.add("hidden");
    errorScreen.classList.add("hidden");
    mainContent.classList.remove("hidden");
  } catch (err) {
    console.error("Yuklashda xatolik:", err);
    showError("Xatolik yuz berdi", err.message);
  }
}

function showError(title, desc) {
  document.getElementById("loading-spinner").classList.add("hidden");
  document.getElementById("main-content").classList.add("hidden");
  const errScreen = document.getElementById("error-screen");
  document.getElementById("error-title").textContent = title;
  document.getElementById("error-desc").textContent = desc;
  errScreen.classList.remove("hidden");
}

// ==================== CHIZISH (RENDER) ====================

function renderAll() {
  renderHeader();
  renderCurrentDuty();
  renderCalendar();
  renderMembers();
  renderTasks();
  renderRatings();
  renderFinance();
  renderRent();
  renderShopping();
  renderSettings();
  populateMemberSelects();
  setupPermissions();
}

function renderHeader() {
  const title = appState.group?.chat_title || "Smart Kvartira";
  document.getElementById("group-title").textContent = title;

  const roleBadge = document.getElementById("role-badge");
  if (appState.isAdmin) {
    roleBadge.textContent = "Admin";
    roleBadge.className = "badge badge-admin";
  } else {
    roleBadge.textContent = "A'zo";
    roleBadge.className = "badge badge-member";
  }

  const statusBadge = document.getElementById("status-badge");
  if (appState.group?.is_active) {
    statusBadge.textContent = "Faol";
    statusBadge.className = "badge badge-active";
  } else {
    statusBadge.textContent = "Nofaol";
    statusBadge.className = "badge badge-inactive";
  }
}

function getInitials(name) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function renderCurrentDuty() {
  const currentMember = appState.currentDuty;
  const avatarEl = document.getElementById("duty-avatar");
  const nameEl = document.getElementById("duty-name");
  const userEl = document.getElementById("duty-username");
  const timeEl = document.getElementById("duty-time-val");
  const tasksEl = document.getElementById("duty-tasks-val");

  if (currentMember) {
    if (avatarEl) avatarEl.textContent = getInitials(currentMember.name);
    nameEl.textContent = currentMember.name || "Nomsiz";
    userEl.textContent = currentMember.username ? `@${currentMember.username}` : "Username yo'q";
  } else {
    if (avatarEl) {
      avatarEl.innerHTML = `<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="5"/><path d="M20 21a8 8 0 1 0-16 0"/></svg>`;
    }
    nameEl.textContent = "Hozircha belgilanmagan";
    userEl.textContent = "Navbatchilar ro'yxatini to'ldiring";
  }

  if (timeEl) {
    timeEl.textContent = appState.group?.notify_time || "08:00";
  }
  if (tasksEl) {
    tasksEl.textContent = `${appState.tasks.length} ta vazifa`;
  }
}

function getLocalTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function isMemberAway(member) {
  if (!member || !member.away_until) return false;
  return String(member.away_until) >= getLocalTodayStr();
}

function formatShortDate(iso) {
  const parts = String(iso || "").split("-");
  if (parts.length === 3) return `${parts[2]}.${parts[1]}`;
  return iso || "";
}

function renderMembers() {
  const listEl = document.getElementById("members-list");
  const countEl = document.getElementById("members-count");
  listEl.innerHTML = "";
  countEl.textContent = appState.members.length;

  if (appState.members.length === 0) {
    listEl.innerHTML = `
      <div class="empty-state">
        <p>Hozircha navbatchilar qo'shilmagan.</p>
        ${appState.isAdmin ? '<p style="font-size:0.85rem; margin-top:4px;">Qo\'shish uchun yuqoridagi tugmani bosing.</p>' : ""}
      </div>
    `;
    return;
  }

  appState.members.forEach((m, idx) => {
    const isCurrent = idx === appState.currentIndex;
    const awayActive = isMemberAway(m);
    const item = document.createElement("div");
    item.className = `list-item ${isCurrent ? "is-current" : ""} ${awayActive ? "is-away" : ""}`.trim();

    let actionsHtml = "";
    if (appState.isAdmin) {
      const awayBtn = m.id
        ? `<button class="btn btn-icon ${awayActive ? "btn-away-active" : ""}" onclick="openAwayModal(${m.id})" title="Safar / uyda yo'qlik">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><line x1="10" y1="14" x2="14" y2="18"/><line x1="14" y1="14" x2="10" y2="18"/></svg>
          </button>`
        : "";
      actionsHtml = `
        <div class="item-actions">
          ${awayBtn}
          <button class="btn btn-icon" onclick="moveMember(${idx}, -1)" ${idx === 0 ? "disabled" : ""} title="Yuqoriga">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg>
          </button>
          <button class="btn btn-icon" onclick="moveMember(${idx}, 1)" ${idx === appState.members.length - 1 ? "disabled" : ""} title="Pastga">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <button class="btn btn-icon btn-delete" onclick="deleteMember(${idx})" title="O'chirish">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      `;
    }

    const awayBadge = awayActive
      ? `<span class="item-away-pill">Yo'q · ${escapeHtml(formatShortDate(m.away_until))} gacha</span>`
      : "";

    item.innerHTML = `
      <div class="item-left">
        <div class="item-order">#${idx + 1}</div>
        <div class="item-info">
          <div class="item-title">
            ${escapeHtml(m.name)}
            ${isCurrent ? '<span class="item-current-pill">BUGUN</span>' : ""}
            ${awayBadge}
          </div>
          <div class="item-subtitle">${m.username ? `@${escapeHtml(m.username)}` : "username yo'q"}</div>
        </div>
      </div>
      ${actionsHtml}
    `;
    listEl.appendChild(item);
  });
}

function renderTasks() {
  const listEl = document.getElementById("tasks-list");
  const countEl = document.getElementById("tasks-count");
  listEl.innerHTML = "";
  countEl.textContent = appState.tasks.length;

  if (appState.tasks.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><p>Kunlik vazifalar kiritilmagan.</p></div>`;
    return;
  }

  appState.tasks.forEach((task, idx) => {
    const item = document.createElement("div");
    item.className = "list-item";

    let actionsHtml = "";
    if (appState.isAdmin) {
      actionsHtml = `
        <div class="item-actions">
          <button class="btn btn-icon btn-delete" onclick="deleteTask(${idx})" title="O'chirish">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
          </button>
        </div>
      `;
    }

    item.innerHTML = `
      <div class="item-left">
        <div class="item-order">${idx + 1}</div>
        <div class="item-info">
          <div class="item-title" style="white-space: normal;">${escapeHtml(task)}</div>
        </div>
      </div>
      ${actionsHtml}
    `;
    listEl.appendChild(item);
  });
}

function renderRatings() {
  const container = document.getElementById("ratings-list");
  if (!container) return;

  const ratings = appState.ratings || [];
  if (ratings.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>Hali navbatchiliklar baholanmagan.</p></div>`;
    return;
  }

  container.innerHTML = ratings.map((r, idx) => {
    const topClass = idx === 0 ? "top-1" : "";
    const rankNum = idx + 1;
    return `
      <div class="rating-item ${topClass}">
        <div style="display: flex; align-items: center; gap: 12px;">
          <div class="item-order">#${rankNum}</div>
          <div>
            <div style="font-weight: 700; font-size: 0.98rem; color: #fff;">${escapeHtml(r.member_name)}</div>
            <div style="font-size: 0.8rem; color: var(--text-secondary);">
              ${r.total_duties} ta navbatchilik (${r.approval_rate}% ijobiy)
            </div>
          </div>
        </div>
        <div style="display: flex; gap: 8px; font-weight: 700;">
          <span class="badge-like">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -2px;"><path d="M7 10v12"/><path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h3"/><path d="M18 10h-5.83l.87-4.12a2 2 0 0 0-.25-1.5 2.1 2.1 0 0 0-1.79-1.26L11 3l-4 7"/></svg>
            ${r.total_likes}
          </span>
          <span class="badge-dislike">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="vertical-align: -2px;"><path d="M17 14V2"/><path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-3"/><path d="M6 14h5.83l-.87 4.12a2 2 0 0 0 .25 1.5 2.1 2.1 0 0 0 1.79 1.26L13 21l4-7"/></svg>
            ${r.total_dislikes}
          </span>
        </div>
      </div>
    `;
  }).join("");
}

// 💸 Moliya Tabini chizish
function renderFinance() {
  const balance = appState.fundBalance || 0;
  const monthExp = appState.monthExpense || 0;

  document.getElementById("fund-balance-display").textContent = `${balance.toLocaleString()} so'm`;
  document.getElementById("month-expense-display").textContent = `${monthExp.toLocaleString()} so'm`;

  const withdrawCurEl = document.getElementById("withdrawal-current-balance");
  if (withdrawCurEl) withdrawCurEl.textContent = `${balance.toLocaleString()} so'm`;

  const resetCurEl = document.getElementById("reset-current-balance");
  if (resetCurEl) resetCurEl.textContent = `${balance.toLocaleString()} so'm`;

  const listEl = document.getElementById("transactions-list");
  if (!listEl) return;
  listEl.innerHTML = "";

  // Tranzaksiyalar ro'yxatini yig'ish
  let items = [];

  // 1. Kassa harakatlari (Kirim, Chiqim/Yechish, Nollash)
  (appState.recentFund || []).forEach((tx) => {
    if (tx.type === "income") {
      items.push({
        id: tx.id,
        kind: "fund",
        type: "income",
        title: `${escapeHtml(tx.member_name)} pul tashladi`,
        subtitle: tx.note ? `${escapeHtml(tx.note)} • ${tx.created_at || ""}` : (tx.created_at || ""),
        amount: Math.abs(tx.amount),
        rawTime: tx.created_at || "",
        badge: `<span class="tx-badge income">Kirim</span>`,
        amountHtml: `<span class="tx-amount-tag income">+${Math.abs(tx.amount).toLocaleString()} so'm</span>`,
      });
    } else if (tx.type === "withdrawal") {
      items.push({
        id: tx.id,
        kind: "fund",
        type: "withdrawal",
        title: `${escapeHtml(tx.member_name)} pul yechdi`,
        subtitle: tx.note ? `${escapeHtml(tx.note)} • ${tx.created_at || ""}` : (tx.created_at || ""),
        amount: Math.abs(tx.amount),
        rawTime: tx.created_at || "",
        badge: `<span class="tx-badge withdrawal">Chiqim</span>`,
        amountHtml: `<span class="tx-amount-tag withdrawal">-${Math.abs(tx.amount).toLocaleString()} so'm</span>`,
      });
    } else if (tx.type === "reset") {
      items.push({
        id: tx.id,
        kind: "fund",
        type: "reset",
        title: `Kassa mablag'i 0 qilindi`,
        subtitle: `${escapeHtml(tx.note || "")} • ${tx.created_at || ""}`,
        amount: 0,
        rawTime: tx.created_at || "",
        badge: `<span class="tx-badge reset">Nollandi</span>`,
        amountHtml: `<span class="tx-amount-tag reset">0 so'm</span>`,
      });
    }
  });

  // 2. Xarajatlar
  (appState.recentExpenses || []).forEach((exp) => {
    const isFund = exp.payment_source === "fund";
    items.push({
      id: exp.id,
      kind: "expense",
      type: "expense",
      title: escapeHtml(exp.title),
      subtitle: `${escapeHtml(exp.paid_by)} (${isFund ? "Kassadan" : "Shaxsiy"}) • ${exp.created_at || ""}`,
      amount: exp.amount,
      rawTime: exp.created_at || "",
      badge: `<span class="tx-badge expense">${escapeHtml(exp.category || "Xarajat")}</span>`,
      amountHtml: `<span class="tx-amount-tag expense">-${Number(exp.amount).toLocaleString()} so'm</span>`,
    });
  });

  // Filtrlash
  const currentFilter = appState.financeFilter || "all";
  if (currentFilter === "income") {
    items = items.filter((i) => i.type === "income");
  } else if (currentFilter === "withdraw") {
    items = items.filter((i) => i.type === "withdrawal");
  } else if (currentFilter === "expense") {
    items = items.filter((i) => i.type === "expense");
  }

  // Vaqt bo'yicha saralash (eng yangi amallar tepada)
  items.sort((a, b) => {
    if (!a.rawTime) return 1;
    if (!b.rawTime) return -1;
    return b.rawTime.localeCompare(a.rawTime);
  });

  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><p>Tanlangan filtr bo'yicha amallar mavjud emas.</p></div>`;
    return;
  }

  const trashSvg = `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`;

  items.forEach((item) => {
    const el = document.createElement("div");
    el.className = "list-item";

    const deleteBtn = item.kind === "fund"
      ? `<button class="btn btn-icon btn-delete" onclick="deleteFundTx(${item.id})" title="O'chirish">${trashSvg}</button>`
      : `<button class="btn btn-icon btn-delete" onclick="deleteExpenseItem(${item.id})" title="O'chirish">${trashSvg}</button>`;

    el.innerHTML = `
      <div class="item-left">
        <div class="item-info">
          <div class="item-title">
            ${item.badge}
            <span>${item.title}</span>
          </div>
          <div class="item-subtitle">${item.subtitle}</div>
        </div>
      </div>
      <div class="item-actions">
        ${item.amountHtml}
        ${deleteBtn}
      </div>
    `;
    listEl.appendChild(el);
  });
}

// 🏠 Ijara Tabini chizish
function renderRent() {
  const total = appState.rentSettings.total_amount || 0;
  const dueDay = appState.rentSettings.due_day || 5;
  document.getElementById("rent-total-display").textContent = `${total.toLocaleString()} so'm`;
  document.getElementById("rent-due-day").textContent = `Har oyning ${dueDay}-kuni`;

  const membersCount = appState.members.length || 1;
  const perPerson = Math.round(total / membersCount);
  document.getElementById("rent-per-person").textContent = `${perPerson.toLocaleString()} so'm`;

  const listEl = document.getElementById("rent-members-list");
  listEl.innerHTML = "";

  if (appState.rentStatus.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><p>Navbatchilar ro'yxatida xonadoshlar mavjud emas.</p></div>`;
    return;
  }

  appState.rentStatus.forEach((m) => {
    const item = document.createElement("div");
    item.className = "list-item";

    const isPaid = m.is_paid;
    const btnClass = isPaid ? "status-btn paid" : "status-btn unpaid";
    const btnText = isPaid ? "To'langan" : "To'lanmagan";

    item.innerHTML = `
      <div class="item-left">
        <div class="item-info">
          <div class="item-title">${escapeHtml(m.member_name)}</div>
          <div class="item-subtitle">${Number(m.amount).toLocaleString()} so'm ${m.paid_at ? `(${escapeHtml(m.paid_at)})` : ""}</div>
        </div>
      </div>
      <div class="rent-action-slot"></div>
    `;
    const btn = document.createElement("button");
    btn.className = btnClass;
    btn.textContent = btnText;
    btn.addEventListener("click", () => toggleRent(m.member_name, m.amount));
    item.querySelector(".rent-action-slot").appendChild(btn);
    listEl.appendChild(item);
  });
}

// 🛒 Bozorlik Tabini chizish
function renderShopping() {
  const listEl = document.getElementById("shopping-list");
  listEl.innerHTML = "";

  if (appState.shoppingItems.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><p>Bozorlik ro'yxati bo'sh. Mahsulot qo'shing.</p></div>`;
    return;
  }

  appState.shoppingItems.forEach((item) => {
    const el = document.createElement("div");
    el.className = `shopping-item ${item.is_bought ? "bought" : ""}`;

    const checkIcon = item.is_bought 
      ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>` 
      : "";

    el.innerHTML = `
      <div class="shopping-left" onclick="toggleShopping(${item.id})">
        <div class="shopping-check">${checkIcon}</div>
        <div class="shopping-title">${escapeHtml(item.title)}</div>
      </div>
      <button class="btn btn-icon btn-delete" onclick="deleteShopping(${item.id})" title="O'chirish">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>
      </button>
    `;
    listEl.appendChild(el);
  });
}

function renderSettings() {
  if (!appState.group) return;

  const timeInput = document.getElementById("setting-notify-time");
  timeInput.value = appState.group.notify_time || "08:00";

  const workDaysVal = appState.group.work_days || "workdays_sat";
  const radio = document.querySelector(`input[name="work_days"][value="${workDaysVal}"]`);
  if (radio) radio.checked = true;

  const activeCheck = document.getElementById("setting-is-active");
  activeCheck.checked = Boolean(appState.group.is_active);
}

// Xonadoshlar selectlarini to'ldirish
function populateMemberSelects() {
  const incomeSelect = document.getElementById("select-income-member");
  const withdrawalSelect = document.getElementById("select-withdrawal-member");
  const resetSelect = document.getElementById("select-reset-member");
  const expenseSelect = document.getElementById("select-expense-member");

  if (incomeSelect) incomeSelect.innerHTML = "";
  if (withdrawalSelect) withdrawalSelect.innerHTML = "";
  if (resetSelect) resetSelect.innerHTML = "";
  if (expenseSelect) expenseSelect.innerHTML = `<option value="Kassa">Umumiy kassa</option>`;

  const sourceMembers = appState.members.length > 0 ? appState.members : [{ name: "Xonadosh" }];

  sourceMembers.forEach((m) => {
    const createOption = () => {
      const opt = document.createElement("option");
      opt.value = m.name;
      opt.textContent = m.name;
      return opt;
    };

    if (incomeSelect) incomeSelect.appendChild(createOption());
    if (withdrawalSelect) withdrawalSelect.appendChild(createOption());
    if (resetSelect) resetSelect.appendChild(createOption());
    if (expenseSelect) expenseSelect.appendChild(createOption());
  });
}

function setupPermissions() {
  const addMemberBtn = document.getElementById("btn-add-member");
  const addTaskBtn = document.getElementById("btn-add-task");
  const nextDutyBtn = document.getElementById("btn-next-duty");
  const nextDutyMainBtn = document.getElementById("btn-next-duty-main");
  const rentSettingsBtn = document.getElementById("btn-open-rent-settings");
  const saveBtn = document.getElementById("btn-save");

  if (!appState.isAdmin) {
    if (addMemberBtn) addMemberBtn.classList.add("hidden");
    if (addTaskBtn) addTaskBtn.classList.add("hidden");
    if (nextDutyBtn) nextDutyBtn.classList.add("hidden");
    if (nextDutyMainBtn) nextDutyMainBtn.classList.add("hidden");
    if (rentSettingsBtn) rentSettingsBtn.classList.add("hidden");
    if (saveBtn) saveBtn.classList.add("hidden");
  } else {
    if (addMemberBtn) addMemberBtn.classList.remove("hidden");
    if (addTaskBtn) addTaskBtn.classList.remove("hidden");
    if (nextDutyBtn) nextDutyBtn.classList.remove("hidden");
    if (nextDutyMainBtn) nextDutyMainBtn.classList.remove("hidden");
    if (rentSettingsBtn) rentSettingsBtn.classList.remove("hidden");
    if (saveBtn) saveBtn.classList.remove("hidden");
  }
}

// ==================== HARAKATLAR VA HODISALAR ====================

// Tab almashtirish
document.querySelectorAll(".tab-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    triggerHaptic("selection");
    document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".tab-pane").forEach((p) => p.classList.remove("active"));

    btn.classList.add("active");
    const targetTab = btn.getAttribute("data-tab");
    const pane = document.getElementById(`tab-${targetTab}`);
    if (pane) pane.classList.add("active");
  });
});

// Tezkor summa yordamchilari
window.addAmountToInput = function (inputId, amount) {
  triggerHaptic("selection");
  const el = document.getElementById(inputId);
  if (!el) return;
  const current = parseInt(el.value, 10) || 0;
  el.value = current + amount;
};

window.setAmountToInput = function (inputId, amount) {
  triggerHaptic("selection");
  const el = document.getElementById(inputId);
  if (!el) return;
  el.value = amount;
};

window.setAllWithdrawalAmount = function () {
  triggerHaptic("selection");
  const el = document.getElementById("input-withdrawal-amount");
  if (!el) return;
  el.value = Math.max(0, appState.fundBalance || 0);
};

// 1. Kassa Kirim
document.getElementById("btn-open-income-modal").addEventListener("click", () => {
  document.getElementById("input-income-amount").value = "";
  document.getElementById("input-income-note").value = "";
  document.getElementById("modal-income").classList.remove("hidden");
});

document.getElementById("btn-confirm-income").addEventListener("click", async () => {
  const member = document.getElementById("select-income-member").value;
  const amount = parseInt(document.getElementById("input-income-amount").value, 10);
  const note = document.getElementById("input-income-note").value.trim();

  if (!member || isNaN(amount) || amount <= 0) {
    alert("Iltimos, summani to'g'ri kiriting!");
    return;
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/add-fund-income", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, member_name: member, amount, note }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik yuz berdi");

    closeModals();
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// 2. Kassa Chiqim (Mablag' chiqarish / Yechish)
const openWithdrawalBtn = document.getElementById("btn-open-withdrawal-modal");
if (openWithdrawalBtn) {
  openWithdrawalBtn.addEventListener("click", () => {
    document.getElementById("input-withdrawal-amount").value = "";
    document.getElementById("input-withdrawal-note").value = "";
    const curBalEl = document.getElementById("withdrawal-current-balance");
    if (curBalEl) curBalEl.textContent = `${(appState.fundBalance || 0).toLocaleString()} so'm`;
    document.getElementById("modal-withdrawal").classList.remove("hidden");
  });
}

const confirmWithdrawalBtn = document.getElementById("btn-confirm-withdrawal");
if (confirmWithdrawalBtn) {
  confirmWithdrawalBtn.addEventListener("click", async () => {
    const member = document.getElementById("select-withdrawal-member").value;
    const amount = parseInt(document.getElementById("input-withdrawal-amount").value, 10);
    const note = document.getElementById("input-withdrawal-note").value.trim();

    if (!member || isNaN(amount) || amount <= 0) {
      alert("Iltimos, chiqariladigan summani to'g'ri kiriting!");
      return;
    }

    try {
      const headers = { "Content-Type": "application/json" };
      if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

      const res = await fetch("/api/add-fund-withdrawal", {
        method: "POST",
        headers,
        body: JSON.stringify({ chat_id: appState.chatId, member_name: member, amount, note }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Xatolik yuz berdi");

      closeModals();
      showToast(data.message, "success");
      await loadAllData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// 3. Kassa Mablag'ini 0 Qilish (Reset)
const openResetFundBtn = document.getElementById("btn-open-reset-fund-modal");
if (openResetFundBtn) {
  openResetFundBtn.addEventListener("click", () => {
    const curBalEl = document.getElementById("reset-current-balance");
    if (curBalEl) curBalEl.textContent = `${(appState.fundBalance || 0).toLocaleString()} so'm`;
    document.getElementById("modal-reset-fund").classList.remove("hidden");
  });
}

const confirmResetFundBtn = document.getElementById("btn-confirm-reset-fund");
if (confirmResetFundBtn) {
  confirmResetFundBtn.addEventListener("click", async () => {
    const modeRadio = document.querySelector('input[name="reset_fund_mode"]:checked');
    const clearAll = modeRadio ? modeRadio.value === "clear" : false;
    const member = document.getElementById("select-reset-member")?.value || "Xonadosh";

    try {
      const headers = { "Content-Type": "application/json" };
      if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

      const res = await fetch("/api/reset-fund", {
        method: "POST",
        headers,
        body: JSON.stringify({ chat_id: appState.chatId, clear_all: clearAll, reset_by: member }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Xatolik yuz berdi");

      closeModals();
      showToast(data.message, "success");
      await loadAllData();
    } catch (err) {
      showToast(err.message, "error");
    }
  });
}

// 4. Tarix Filtrlari
document.querySelectorAll(".history-filter-tabs .filter-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    triggerHaptic("selection");
    document.querySelectorAll(".history-filter-tabs .filter-chip").forEach((c) => c.classList.remove("active"));
    chip.classList.add("active");
    appState.financeFilter = chip.dataset.filter || "all";
    renderFinance();
  });
});

// 5. Kassa va Xarajatlarni o'chirish (Delete)
window.deleteFundTx = async function (txId) {
  if (!confirm("Ushbu kassa amalini o'chirmoqchimisiz?")) return;
  triggerHaptic("warning");
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/delete-fund-transaction", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, tx_id: txId }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "O'chirishda xatolik");

    showToast("Amal o'chirildi", "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

window.deleteExpenseItem = async function (expenseId) {
  if (!confirm("Ushbu xarajatni o'chirmoqchimisiz?")) return;
  triggerHaptic("warning");
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/delete-expense", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, expense_id: expenseId }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "O'chirishda xatolik");

    showToast("Xarajat o'chirildi", "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

// 2. Xarajat Chiqim
document.getElementById("btn-open-expense-modal").addEventListener("click", () => {
  document.getElementById("input-expense-title").value = "";
  document.getElementById("input-expense-amount").value = "";
  document.getElementById("modal-expense").classList.remove("hidden");
});

document.getElementById("btn-confirm-expense").addEventListener("click", async () => {
  const title = document.getElementById("input-expense-title").value.trim();
  const amount = parseInt(document.getElementById("input-expense-amount").value, 10);
  const paidBy = document.getElementById("select-expense-member").value;
  const source = document.getElementById("select-expense-source").value;
  const category = document.getElementById("select-expense-category").value;

  if (!title || isNaN(amount) || amount <= 0) {
    alert("Iltimos, xarajat nomi va summasini kiriting!");
    return;
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/add-expense", {
      method: "POST",
      headers,
      body: JSON.stringify({
        chat_id: appState.chatId,
        title,
        amount,
        paid_by: paidBy,
        payment_source: source,
        category,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik yuz berdi");

    closeModals();
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// 3. Ijara sozlamalari
document.getElementById("btn-open-rent-settings").addEventListener("click", () => {
  if (!appState.isAdmin) return;
  document.getElementById("input-rent-total").value = appState.rentSettings.total_amount || "";
  document.getElementById("input-rent-due-day").value = appState.rentSettings.due_day || 5;
  document.getElementById("modal-rent-settings").classList.remove("hidden");
});

document.getElementById("btn-confirm-rent-settings").addEventListener("click", async () => {
  const total = parseInt(document.getElementById("input-rent-total").value, 10);
  const dueDay = parseInt(document.getElementById("input-rent-due-day").value, 10);

  if (isNaN(total) || isNaN(dueDay)) {
    alert("Iltimos, ma'lumotlarni to'g'ri kiriting!");
    return;
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/update-rent-settings", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, total_amount: total, due_day: dueDay }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    closeModals();
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// 4. Xonadosh ijara to'lovini belgilash
window.toggleRent = async function (memberName, amount) {
  if (!appState.isAdmin) {
    showToast("Faqat admin to'lov holatini belgilashi mumkin", "error");
    return;
  }
  triggerHaptic("selection");

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const monthYear = new Date().toISOString().slice(0, 7);

    const res = await fetch("/api/toggle-rent-payment", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, member_name: memberName, amount, month_year: monthYear }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    showToast(`${memberName}: ${data.message}`, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

// 5. Bozorlik qo'shish
document.getElementById("btn-add-shopping").addEventListener("click", async () => {
  const input = document.getElementById("input-shopping-title");
  const title = input.value.trim();
  if (!title) return;

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/shopping-item", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, action: "add", title }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    input.value = "";
    triggerHaptic("success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

window.toggleShopping = async function (itemId) {
  triggerHaptic("selection");
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    await fetch("/api/shopping-item", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, action: "toggle", item_id: itemId }),
    });
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

window.deleteShopping = async function (itemId) {
  triggerHaptic("warning");
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    await fetch("/api/shopping-item", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, action: "delete", item_id: itemId }),
    });
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

document.getElementById("btn-clear-bought").addEventListener("click", async () => {
  if (!confirm("Olingan barcha mahsulotlar ro'yxatdan o'chirilsinmi?")) return;
  triggerHaptic("warning");
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    await fetch("/api/shopping-item", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, action: "clear_bought" }),
    });
    showToast("Tozalandi", "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// 6. Navbatchilik boshqaruvi va darhol saqlash yordamchisi
async function persistGroupData(toastMessage = "Saqlandi!") {
  if (!appState.isAdmin) return;
  const notifyTime = document.getElementById("setting-notify-time")?.value || appState.group?.notify_time || "08:00";
  const selectedRadio = document.querySelector('input[name="work_days"]:checked');
  const workDays = selectedRadio ? selectedRadio.value : (appState.group?.work_days || "workdays_sat");
  const activeEl = document.getElementById("setting-is-active");
  const isActive = activeEl ? (activeEl.checked ? 1 : 0) : (appState.group?.is_active ?? 1);

  const payload = {
    chat_id: appState.chatId,
    members: appState.members,
    tasks: appState.tasks,
    settings: {
      notify_time: notifyTime,
      work_days: workDays,
      is_active: isActive,
    },
  };

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/save-group-data", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Saqlashda xatolik");

    if (toastMessage) showToast(toastMessage, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
}

window.moveMember = async function (index, direction) {
  triggerHaptic("selection");
  const newIndex = index + direction;
  if (newIndex < 0 || newIndex >= appState.members.length) return;

  const temp = appState.members[index];
  appState.members[index] = appState.members[newIndex];
  appState.members[newIndex] = temp;
  renderMembers();
  await persistGroupData("Tartib saqlandi!");
};

window.deleteMember = async function (index) {
  triggerHaptic("warning");
  if (!confirm("Ushbu a'zoni o'chirmoqchimisiz?")) return;
  appState.members.splice(index, 1);
  renderMembers();
  await persistGroupData("A'zo o'chirildi!");
};

window.deleteTask = async function (index) {
  triggerHaptic("warning");
  appState.tasks.splice(index, 1);
  renderTasks();
  await persistGroupData("Vazifa o'chirildi!");
};

const handleNextDutyAdvance = async () => {
  if (!appState.isAdmin) return;
  triggerHaptic("medium");

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/next-duty", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
};

document.getElementById("btn-next-duty")?.addEventListener("click", handleNextDutyAdvance);
document.getElementById("btn-next-duty-main")?.addEventListener("click", handleNextDutyAdvance);

// Modallarni ochish (A'zo va Vazifa)
document.getElementById("btn-add-member").addEventListener("click", () => {
  document.getElementById("input-member-name").value = "";
  document.getElementById("input-member-username").value = "";
  document.getElementById("modal-member").classList.remove("hidden");
});

document.getElementById("btn-add-task").addEventListener("click", () => {
  document.getElementById("input-task-text").value = "";
  document.getElementById("modal-task").classList.remove("hidden");
});

document.getElementById("btn-confirm-add-member").addEventListener("click", async () => {
  const name = document.getElementById("input-member-name").value.trim();
  const username = document.getElementById("input-member-username").value.trim().replace(/^@/, "");

  if (!name) {
    alert("Iltimos, ismni kiriting!");
    return;
  }

  appState.members.push({ name, username, away_from: "", away_until: "" });
  closeModals();
  renderMembers();
  populateMemberSelects();
  triggerHaptic("success");
  await persistGroupData("A'zo qo'shildi va saqlandi!");
});

document.getElementById("btn-confirm-add-task").addEventListener("click", async () => {
  const taskText = document.getElementById("input-task-text").value.trim();
  if (!taskText) {
    alert("Iltimos, vazifa matnini kiriting!");
    return;
  }

  appState.tasks.push(taskText);
  closeModals();
  renderTasks();
  triggerHaptic("success");
  await persistGroupData("Vazifa qo'shildi va saqlandi!");
});

// Sozlamalarni saqlash
document.getElementById("btn-save").addEventListener("click", async () => {
  if (!appState.isAdmin) return;
  triggerHaptic("medium");

  const notifyTime = document.getElementById("setting-notify-time").value || "08:00";
  const selectedRadio = document.querySelector('input[name="work_days"]:checked');
  const workDays = selectedRadio ? selectedRadio.value : "workdays_sat";
  const isActive = document.getElementById("setting-is-active").checked ? 1 : 0;

  const payload = {
    chat_id: appState.chatId,
    members: appState.members,
    tasks: appState.tasks,
    settings: {
      notify_time: notifyTime,
      work_days: workDays,
      is_active: isActive,
    },
  };

  const saveBtn = document.getElementById("btn-save");
  const originalHtml = saveBtn.innerHTML;
  saveBtn.disabled = true;
  saveBtn.textContent = "Saqlanmoqda...";

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/save-group-data", {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Saqlashda xatolik");

    showToast("Barcha o'zgarishlar saqlandi!", "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  } finally {
    saveBtn.disabled = false;
    saveBtn.innerHTML = originalHtml;
  }
});

function escapeHtml(text) {
  if (!text) return "";
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

// ==================== 1 OYLIK KALENDAR VA KUN ALMASHTIRISH ====================

const UZ_MONTH_NAMES = {
  1: "Yanvar", 2: "Fevral", 3: "Mart", 4: "Aprel",
  5: "May", 6: "Iyun", 7: "Iyul", 8: "Avgust",
  9: "Sentabr", 10: "Oktabr", 11: "Noyabr", 12: "Dekabr",
};

async function loadMonthlySchedule(year = null, month = null, shouldRender = true) {
  if (!appState.chatId) return;
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    let url = `/api/monthly-schedule?chat_id=${encodeURIComponent(appState.chatId)}`;
    if (year && month) {
      url += `&year=${encodeURIComponent(year)}&month=${encodeURIComponent(month)}`;
    }
    const res = await fetch(url, { headers });
    const data = await res.json();
    if (res.ok && data.success && data.schedule) {
      appState.monthlySchedule = data.schedule;
      appState.calYear = data.schedule.year;
      appState.calMonth = data.schedule.month;
      if (shouldRender) renderCalendar();
    }
  } catch (err) {
    console.error("Kalendar yuklashda xatolik:", err);
  }
}

function updateCalendarSwapBanner() {
  const banner = document.getElementById("cal-swap-banner");
  const textEl = document.getElementById("cal-swap-banner-text");
  const resetBtn = document.getElementById("btn-cal-reset-date");
  if (!banner || !textEl || !resetBtn) return;

  const sel = appState.selectedSwapDay;
  if (!sel) {
    banner.classList.add("hidden");
    resetBtn.classList.add("hidden");
    return;
  }

  banner.classList.remove("hidden");
  textEl.innerHTML = `<b>${escapeHtml(sel.date)} (${escapeHtml(sel.member_name || "?")})</b> tanlandi — endi 2-kunni bosing.`;
  if (sel.is_swapped) {
    resetBtn.classList.remove("hidden");
  } else {
    resetBtn.classList.add("hidden");
  }
}

function renderCalendar() {
  const grid = document.getElementById("calendar-grid");
  const label = document.getElementById("cal-month-label");
  if (!grid || !label) return;

  updateCalendarSwapBanner();

  const sched = appState.monthlySchedule;
  if (!sched || !Array.isArray(sched.days) || sched.days.length === 0) {
    label.textContent = "Kalendar";
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;"><p>Navbatchilar ro'yxatini kiriting.</p></div>`;
    return;
  }

  label.textContent = `${UZ_MONTH_NAMES[sched.month] || sched.month} ${sched.year}`;
  grid.innerHTML = "";

  // 1-kun haftaning qaysi kuniga to'g'ri kelishini hisoblab bo'sh katakchalar qo'shamiz (0=Du..6=Ya)
  const leadingEmpty = sched.days[0].weekday || 0;
  for (let i = 0; i < leadingEmpty; i++) {
    const emptyEl = document.createElement("div");
    emptyEl.className = "cal-cell-empty";
    grid.appendChild(emptyEl);
  }

  sched.days.forEach((dayInfo) => {
    const cell = document.createElement("div");
    const isSelected = appState.selectedSwapDay && appState.selectedSwapDay.date === dayInfo.date;
    const classes = ["cal-cell"];
    if (dayInfo.is_today) classes.push("is-today");
    if (dayInfo.is_past) classes.push("is-past");
    if (!dayInfo.is_workday) classes.push("is-off");
    if (dayInfo.is_swapped) classes.push("is-swapped");
    if (isSelected) classes.push("is-selected");
    cell.className = classes.join(" ");

    const topRow = document.createElement("div");
    topRow.className = "cal-day-top";
    const daySpan = document.createElement("span");
    daySpan.textContent = String(dayInfo.day);
    topRow.appendChild(daySpan);
    if (dayInfo.is_swapped) {
      const iconSpan = document.createElement("span");
      iconSpan.className = "cal-swap-dot";
      iconSpan.title = "Almashtirilgan";
      topRow.appendChild(iconSpan);
    }

    const nameDiv = document.createElement("div");
    nameDiv.className = "cal-member-name";
    if (!dayInfo.is_workday) {
      nameDiv.textContent = "Dam";
    } else if (dayInfo.member_name) {
      nameDiv.textContent = dayInfo.member_name;
    } else {
      nameDiv.textContent = "—";
    }

    cell.appendChild(topRow);
    cell.appendChild(nameDiv);

    if (dayInfo.is_workday && !dayInfo.is_past && dayInfo.member_id) {
      cell.addEventListener("click", () => handleCalendarDayClick(dayInfo));
    }

    grid.appendChild(cell);
  });
}

function handleCalendarDayClick(dayInfo) {
  triggerHaptic("selection");
  const sel = appState.selectedSwapDay;

  if (!sel) {
    appState.selectedSwapDay = dayInfo;
    renderCalendar();
    return;
  }

  if (sel.date === dayInfo.date) {
    appState.selectedSwapDay = null;
    renderCalendar();
    return;
  }

  if (sel.member_id === dayInfo.member_id) {
    showToast("Bir xil navbatchining kunlarini almashtirib bo'lmaydi", "error");
    return;
  }

  appState.pendingSwapTarget = dayInfo;
  const summaryEl = document.getElementById("cal-swap-summary");
  if (summaryEl) {
    summaryEl.innerHTML =
      `<div class="cal-swap-row"><b>${escapeHtml(sel.member_name)}</b><span class="cal-swap-date">${escapeHtml(sel.date)}</span></div>` +
      `<div class="cal-swap-divider">⇄</div>` +
      `<div class="cal-swap-row"><b>${escapeHtml(dayInfo.member_name)}</b><span class="cal-swap-date">${escapeHtml(dayInfo.date)}</span></div>` +
      `<div class="cal-swap-note">Tasdiqlangach guruhga ham bildirishnoma yuboriladi.</div>`;
  }
  document.getElementById("modal-cal-swap")?.classList.remove("hidden");
}

document.getElementById("btn-cal-prev")?.addEventListener("click", async () => {
  if (!appState.calYear || !appState.calMonth) return;
  let y = appState.calYear;
  let m = appState.calMonth - 1;
  if (m < 1) { m = 12; y -= 1; }
  await loadMonthlySchedule(y, m, true);
});

document.getElementById("btn-cal-next")?.addEventListener("click", async () => {
  if (!appState.calYear || !appState.calMonth) return;
  let y = appState.calYear;
  let m = appState.calMonth + 1;
  if (m > 12) { m = 1; y += 1; }
  await loadMonthlySchedule(y, m, true);
});

document.getElementById("btn-cal-cancel-swap")?.addEventListener("click", () => {
  appState.selectedSwapDay = null;
  appState.pendingSwapTarget = null;
  renderCalendar();
});

document.getElementById("btn-cal-reset-date")?.addEventListener("click", async () => {
  const sel = appState.selectedSwapDay;
  if (!sel) return;
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/reset-duty-date", {
      method: "POST",
      headers,
      body: JSON.stringify({ chat_id: appState.chatId, duty_date: sel.date }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    appState.selectedSwapDay = null;
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

document.getElementById("btn-confirm-cal-swap")?.addEventListener("click", async () => {
  const sel = appState.selectedSwapDay;
  const target = appState.pendingSwapTarget;
  if (!sel || !target) return;

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const swappedBy = tg?.initDataUnsafe?.user?.first_name || "";
    const res = await fetch("/api/swap-duty-dates", {
      method: "POST",
      headers,
      body: JSON.stringify({
        chat_id: appState.chatId,
        date1: sel.date,
        date2: target.date,
        swapped_by: swappedBy,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Almashtirishda xatolik");

    closeModals();
    appState.selectedSwapDay = null;
    appState.pendingSwapTarget = null;
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// ==================== SAFAR / UYDA YO'QLIK MODALI ====================

window.openAwayModal = function (memberId) {
  const member = appState.members.find((m) => m.id === memberId);
  if (!member) return;
  appState.activeAwayMember = member;

  document.getElementById("away-member-name").textContent = member.name;
  const statusEl = document.getElementById("away-current-status");
  const clearBtn = document.getElementById("btn-clear-member-away");
  const fromInput = document.getElementById("input-away-from");
  const untilInput = document.getElementById("input-away-until");

  if (isMemberAway(member)) {
    statusEl.textContent = `${formatShortDate(member.away_from)} — ${formatShortDate(member.away_until)} yo'q`;
    clearBtn.classList.remove("hidden");
    fromInput.value = member.away_from || getLocalTodayStr();
    untilInput.value = member.away_until || getLocalTodayStr();
  } else {
    statusEl.textContent = "Faol";
    clearBtn.classList.add("hidden");
    setAwayPresetDays(7);
  }

  document.getElementById("modal-member-away")?.classList.remove("hidden");
};

window.setAwayPresetDays = function (days) {
  triggerHaptic("selection");
  const start = new Date();
  const end = new Date(start);
  end.setDate(start.getDate() + Math.max(1, days) - 1);

  const fmt = (dt) => {
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, "0");
    const d = String(dt.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };
  document.getElementById("input-away-from").value = fmt(start);
  document.getElementById("input-away-until").value = fmt(end);
};

document.getElementById("btn-confirm-member-away")?.addEventListener("click", async () => {
  const member = appState.activeAwayMember;
  if (!member) return;
  const awayFrom = document.getElementById("input-away-from").value.trim();
  const awayUntil = document.getElementById("input-away-until").value.trim();

  if (!awayFrom || !awayUntil) {
    showToast("Boshlanish va tugash sanalarini tanlang", "error");
    return;
  }

  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/set-member-away", {
      method: "POST",
      headers,
      body: JSON.stringify({
        chat_id: appState.chatId,
        member_id: member.id,
        away_from: awayFrom,
        away_until: awayUntil,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Saqlashda xatolik");

    closeModals();
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

document.getElementById("btn-clear-member-away")?.addEventListener("click", async () => {
  const member = appState.activeAwayMember;
  if (!member) return;
  try {
    const headers = { "Content-Type": "application/json" };
    if (tg?.initData) headers["X-Telegram-Init-Data"] = tg.initData;

    const res = await fetch("/api/clear-member-away", {
      method: "POST",
      headers,
      body: JSON.stringify({
        chat_id: appState.chatId,
        member_id: member.id,
      }),
    });
    const data = await res.json();
    if (!res.ok || !data.success) throw new Error(data.error || "Xatolik");

    closeModals();
    showToast(data.message, "success");
    await loadAllData();
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Modal tashqarisiga bosish, Escape va Bozorlik Enter tugmasi
document.querySelectorAll(".modal-overlay").forEach((overlay) => {
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModals();
  });
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") closeModals();
});

document.getElementById("input-shopping-title")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    document.getElementById("btn-add-shopping")?.click();
  }
});

// Boshlang'ich yuklash
document.addEventListener("DOMContentLoaded", loadAllData);
