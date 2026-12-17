/* Interview Prep AI — vanilla JS single-page app (talks to the FastAPI backend at /api) */
"use strict";

// ---------- State & helpers ----------
const S = {
  token: localStorage.getItem("token"),
  user: JSON.parse(localStorage.getItem("user") || "null"),
  dark: localStorage.getItem("theme") === "dark",
};
let cleanup = null; // per-page teardown (timers)
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const app = () => $("#app");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fmtDate = (d) => new Date(d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
const fmtTime = (sec) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;
const pctClass = (p) => (p >= 70 ? "good" : p >= 40 ? "mid" : "bad");

function applyTheme() { document.documentElement.setAttribute("data-theme", S.dark ? "dark" : "light"); }
function toggleTheme() { S.dark = !S.dark; localStorage.setItem("theme", S.dark ? "dark" : "light"); applyTheme(); render(); }

function toast(msg, type = "success") {
  const el = document.createElement("div");
  el.className = `toast ${type}`; el.textContent = msg;
  $("#toasts").appendChild(el);
  setTimeout(() => el.remove(), 3200);
}

function setAuth(user, token) {
  S.user = user; S.token = token;
  if (token) localStorage.setItem("token", token);
  if (user) localStorage.setItem("user", JSON.stringify(user));
}
function logout() {
  S.user = null; S.token = null;
  localStorage.removeItem("token"); localStorage.removeItem("user");
  navigate("/");
}

async function api(method, path, body) {
  const opts = { method, headers: {} };
  if (S.token) opts.headers.Authorization = `Bearer ${S.token}`;
  if (body instanceof FormData) opts.body = body;
  else if (body !== undefined) { opts.headers["Content-Type"] = "application/json"; opts.body = JSON.stringify(body); }
  const res = await fetch(`/api${path}`, opts);
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (res.status === 401 && S.token && !path.startsWith("/auth/login")) {
    logout(); throw Object.assign(new Error("Session expired"), { status: 401 });
  }
  if (!res.ok) throw Object.assign(new Error(data?.message || "Something went wrong"), { status: res.status });
  return data;
}

function navigate(path) { history.pushState({}, "", path); render(); window.scrollTo(0, 0); }
window.addEventListener("popstate", render);
document.addEventListener("click", (e) => {
  const a = e.target.closest("[data-link]");
  if (a) { e.preventDefault(); navigate(a.getAttribute("data-link")); }
});

function setBusy(btn, busy, label) {
  if (!btn) return;
  btn.disabled = busy;
  if (busy) { btn.dataset.label = btn.innerHTML; btn.innerHTML = `<span class="spinner"></span> ${label || ""}`; }
  else if (btn.dataset.label) btn.innerHTML = btn.dataset.label;
}

function openModal(html, onMount) {
  closeModal();
  const ov = document.createElement("div");
  ov.className = "overlay"; ov.id = "modal-root";
  ov.innerHTML = `<div class="modal">${html}</div>`;
  ov.addEventListener("mousedown", (e) => { if (e.target === ov) closeModal(); });
  document.body.appendChild(ov);
  onMount && onMount(ov);
}
function closeModal() { $("#modal-root")?.remove(); }

function confirmModal(title, text, confirmLabel, onConfirm) {
  openModal(`<h2>${esc(title)}</h2><p class="muted" style="margin:10px 0 22px">${esc(text)}</p>
    <div class="row"><button class="btn" id="c-no">Cancel</button><button class="btn btn-danger" id="c-yes">${esc(confirmLabel)}</button></div>`,
    (m) => { $("#c-no", m).onclick = closeModal; $("#c-yes", m).onclick = async () => { closeModal(); await onConfirm(); }; });
}

// tiny markdown renderer for AI explanations
function md(text) {
  const blocks = String(text || "").split(/```/);
  return blocks.map((b, i) => {
    if (i % 2) return `<pre><code>${esc(b.replace(/^\w*\n/, ""))}</code></pre>`;
    let h = esc(b)
      .replace(/^#{1,6}\s*(.+)$/gm, "<h4>$1</h4>")
      .replace(/\*\*(.+?)\*\*/g, "<b>$1</b>")
      .replace(/`([^`]+)`/g, "<code>$1</code>")
      .replace(/^\s*[-*]\s+(.+)$/gm, "<li>$1</li>")
      .replace(/^\s*\d+\.\s+(.+)$/gm, "<li>$1</li>");
    h = h.replace(/(<li>[\s\S]*?<\/li>)(?=\n[^<]|\n*$)/g, "$1").replace(/((?:<li>.*<\/li>\n?)+)/g, "<ul>$1</ul>");
    return h.replace(/\n{2,}/g, "<br><br>").replace(/\n(?!<)/g, "<br>");
  }).join("");
}

// ---------- Shared UI ----------
function navbar(minimal = false) {
  const initial = esc((S.user?.name || "?")[0].toUpperCase());
  const avatar = S.user ? `<div class="avatar" data-link="/profile" title="Profile" id="nav-avatar">${initial}</div>` : "";
  return `<nav class="nav"><div class="container nav-inner">
    <div class="logo" data-link="${S.token ? "/dashboard" : "/"}">🎯 <span>Interview Prep AI</span></div>
    <div class="nav-actions">
      <button class="icon-btn" id="theme-btn" title="Toggle theme">${S.dark ? "☀️" : "🌙"}</button>
      ${minimal ? "" : S.token
        ? `<button class="btn btn-sm hide-sm" data-link="/dashboard">Dashboard</button>${avatar}<button class="btn btn-sm btn-ghost" id="logout-btn">Logout</button>`
        : `<button class="btn btn-sm" id="nav-login">Log in</button><button class="btn btn-sm btn-primary" id="nav-signup">Sign up</button>`}
    </div></div></nav>`;
}
function bindNav() {
  $("#theme-btn")?.addEventListener("click", toggleTheme);
  $("#logout-btn")?.addEventListener("click", logout);
  $("#nav-login")?.addEventListener("click", () => authModal("login"));
  $("#nav-signup")?.addEventListener("click", () => authModal("signup"));
  if (S.user?.id) api("GET", "/auth/profile").then((p) => {
    if (p.profilePhoto && $("#nav-avatar")) $("#nav-avatar").innerHTML = `<img src="${esc(p.profilePhoto)}" alt="">`;
  }).catch(() => {});
}
function loading(text = "Loading…") { return `<div class="center"><div class="spinner big-spinner"></div><p class="muted" style="margin-top:14px">${esc(text)}</p></div>`; }

// ---------- Auth modal ----------
function authModal(mode = "login") {
  const signup = mode === "signup";
  openModal(`<h2>${signup ? "Create your account" : "Welcome back"}</h2>
    <p class="muted small" style="margin-bottom:20px">${signup ? "Start preparing smarter today." : "Log in to continue your prep."}</p>
    <form id="auth-form">
      ${signup ? `<div class="field"><label>Full name</label><input class="input" name="name" required placeholder="Jane Doe"></div>` : ""}
      <div class="field"><label>Email</label><input class="input" type="email" name="email" required placeholder="you@example.com"></div>
      <div class="field"><label>Password</label><input class="input" type="password" name="password" required minlength="6" placeholder="At least 6 characters"></div>
      <button class="btn btn-primary" style="width:100%" id="auth-submit">${signup ? "Sign up" : "Log in"}</button>
    </form>
    <p class="small muted" style="text-align:center;margin-top:18px">${signup ? "Already have an account?" : "New here?"}
      <a href="#" id="auth-switch" style="color:var(--accent);font-weight:600">${signup ? "Log in" : "Create an account"}</a></p>`,
    (m) => {
      $("#auth-switch", m).onclick = (e) => { e.preventDefault(); authModal(signup ? "login" : "signup"); };
      $("#auth-form", m).onsubmit = async (e) => {
        e.preventDefault();
        const f = Object.fromEntries(new FormData(e.target));
        const btn = $("#auth-submit", m); setBusy(btn, true, "Please wait");
        try {
          const data = await api("POST", signup ? "/auth/signup" : "/auth/login", f);
          setAuth(data.user, data.token); closeModal();
          toast(signup ? "Account created!" : "Welcome back!"); navigate("/dashboard");
        } catch (err) { toast(err.message, "error"); setBusy(btn, false); }
      };
    });
}

// ---------- Landing ----------
function Landing() {
  const features = [
    ["🤖", "AI-Generated Questions", "Role-, difficulty- and experience-specific questions generated in seconds."],
    ["💡", "Deep Explanations", "Get a detailed breakdown of why a question is asked and how to answer it."],
    ["📌", "Pin & Organize", "Pin the questions that matter and keep every prep session in one place."],
    ["📝", "Quiz & Test Mode", "Turn your questions into timed multiple-choice mock tests."],
    ["📄", "Resume-Based Prep", "Upload your resume and get questions tailored to your own skills."],
    ["📈", "Track Progress", "See your scores, history and growth on your personal profile."],
  ];
  const steps = [["Create a session", "Pick a role, experience level and difficulty."], ["Generate questions", "Let AI craft targeted questions and model answers."], ["Practice & test", "Study, pin, explain, then take a timed quiz."]];
  app().innerHTML = `<div class="page">${navbar()}
    <header class="hero"><div class="container">
      <span class="badge">✨ AI-powered interview preparation</span>
      <h1>Master your next <span class="gradient-text">interview</span></h1>
      <p>Role-specific questions, detailed explanations and timed mock tests — everything you need to walk in confident.</p>
      <button class="btn btn-primary btn-lg" id="cta">Get started free →</button>
    </div></header>
    <section class="section alt"><div class="container"><h2 class="h2">Everything you need to prepare</h2><p class="muted" style="text-align:center;margin-bottom:34px">One focused workspace for serious interview prep.</p>
      <div class="grid">${features.map((f) => `<div class="card feature"><div class="ico">${f[0]}</div><h3>${f[1]}</h3><p class="muted small">${f[2]}</p></div>`).join("")}</div></div></section>
    <section class="section"><div class="container"><h2 class="h2">How it works</h2><div class="spacer"></div>
      <div class="grid">${steps.map((s, i) => `<div class="card"><div class="step-num">${i + 1}</div><h3>${s[0]}</h3><p class="muted small">${s[1]}</p></div>`).join("")}</div></div></section>
    <footer class="footer">© ${new Date().getFullYear()} Interview Prep AI · Built with Python &amp; FastAPI</footer></div>`;
  bindNav();
  $("#cta").onclick = () => (S.token ? navigate("/dashboard") : authModal("signup"));
}

// ---------- Dashboard ----------
async function Dashboard() {
  app().innerHTML = `<div class="page">${navbar()}<div class="container" style="padding-top:36px;padding-bottom:60px" id="dash">${loading("Loading your sessions…")}</div></div>`;
  bindNav();
  let sessions = [], search = "", filter = "all";
  try { sessions = await api("GET", "/session/all"); } catch (e) { return toast(e.message, "error"); }

  const draw = () => {
    const list = sessions.filter((s) => (filter === "all" || s.difficulty === filter) &&
      (s.role + " " + (s.description || "")).toLowerCase().includes(search.toLowerCase()));
    $("#dash").innerHTML = `
      <div class="row" style="justify-content:space-between;margin-bottom:24px">
        <div style="flex:2"><h1 class="title">Hello, ${esc((S.user?.name || "").split(" ")[0])} 👋</h1><p class="muted">${sessions.length} prep session${sessions.length === 1 ? "" : "s"}</p></div>
        <div style="flex:1;display:flex;gap:10px;justify-content:flex-end;flex-wrap:wrap">
          <button class="btn" id="resume-btn">📄 From resume</button><button class="btn btn-primary" id="new-btn">＋ New session</button></div></div>
      <div class="row" style="margin-bottom:22px"><input class="input" id="search" placeholder="Search sessions…" value="${esc(search)}" style="flex:2">
        <div class="chips" style="flex:2">${["all", "Easy", "Medium", "Hard"].map((f) => `<button class="chip ${filter === f ? "active" : ""}" data-f="${f}">${f === "all" ? "All" : f}</button>`).join("")}</div></div>
      ${list.length ? `<div class="grid">${list.map((s) => `
        <div class="card hover" data-link="/session/${s.id}">
          <div class="row" style="justify-content:space-between;margin-bottom:10px"><span class="badge ${s.difficulty}">${s.difficulty}</span>
            <button class="icon-btn del" data-id="${s.id}" title="Delete" style="flex:0 0 38px">🗑️</button></div>
          <h3 style="font-size:19px;margin-bottom:6px">${esc(s.role)}</h3>
          <p class="muted small" style="margin-bottom:12px;min-height:38px">${esc((s.description || "No description").slice(0, 100))}</p>
          <div class="small muted">🕑 ${esc(s.experience)} yr exp · ❓ ${s.questions.length} questions · 📌 ${s.questions.filter((q) => q.isPinned).length}</div>
          <div class="small muted" style="margin-top:6px">Created ${fmtDate(s.createdAt)}</div></div>`).join("")}</div>`
        : `<div class="empty"><div style="font-size:42px">🗂️</div><h3>${sessions.length ? "No sessions match" : "No sessions yet"}</h3>
           <p class="muted" style="margin:6px 0 16px">${sessions.length ? "Try a different search or filter." : "Create your first session to get started."}</p></div>`}`;
    $("#new-btn").onclick = newSessionModal;
    $("#resume-btn").onclick = resumeModal;
    $("#search").oninput = (e) => { search = e.target.value; const p = e.target.selectionStart; draw(); const i = $("#search"); i.focus(); i.setSelectionRange(p, p); };
    $$("[data-f]").forEach((b) => (b.onclick = () => { filter = b.dataset.f; draw(); }));
    $$(".del").forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      confirmModal("Delete session?", "This permanently removes the session and all its questions.", "Delete", async () => {
        try { await api("DELETE", `/session/${b.dataset.id}`); sessions = sessions.filter((s) => s.id !== b.dataset.id); draw(); toast("Session deleted"); }
        catch (err) { toast(err.message, "error"); }
      });
    }));
  };
  draw();
}

const difficultySelect = (val = "Medium") => `<select class="select" name="difficulty">${["Easy", "Medium", "Hard"].map((d) => `<option ${d === val ? "selected" : ""}>${d}</option>`).join("")}</select>`;

function newSessionModal() {
  openModal(`<h2>New prep session</h2><p class="muted small" style="margin-bottom:18px">Tell us about the role you're preparing for.</p>
    <form id="ns"><div class="field"><label>Role *</label><input class="input" name="role" required placeholder="e.g. Python Backend Developer"></div>
    <div class="row"><div class="field"><label>Experience (years) *</label><input class="input" type="number" min="0" max="50" name="experience" required placeholder="2"></div>
    <div class="field"><label>Difficulty</label>${difficultySelect()}</div></div>
    <div class="field"><label>Notes (optional)</label><textarea class="textarea" name="description" placeholder="Focus areas, company, tech stack…"></textarea></div>
    <div class="row"><button type="button" class="btn" id="ns-cancel">Cancel</button><button class="btn btn-primary" id="ns-go">Create</button></div></form>`,
    (m) => {
      $("#ns-cancel", m).onclick = closeModal;
      $("#ns", m).onsubmit = async (e) => {
        e.preventDefault(); const btn = $("#ns-go", m); setBusy(btn, true, "Creating");
        try { const s = await api("POST", "/session/create", Object.fromEntries(new FormData(e.target))); closeModal(); toast("Session created"); navigate(`/session/${s.id}`); }
        catch (err) { toast(err.message, "error"); setBusy(btn, false); }
      };
    });
}

function resumeModal() {
  openModal(`<h2>Questions from your resume</h2><p class="muted small" style="margin-bottom:18px">Upload a PDF (max 5MB) and AI will tailor questions to your skills.</p>
    <form id="rs"><div class="field"><label>Resume (PDF) *</label><input class="input" type="file" name="resume" accept="application/pdf" required></div>
    <div class="field"><label>Target role</label><input class="input" name="role" placeholder="Software Developer"></div>
    <div class="row"><div class="field"><label>Questions</label><input class="input" type="number" name="numberOfQuestions" min="1" max="30" value="10"></div>
    <div class="field"><label>Difficulty</label>${difficultySelect()}</div></div>
    <div class="row"><button type="button" class="btn" id="rs-cancel">Cancel</button><button class="btn btn-primary" id="rs-go">Generate</button></div></form>`,
    (m) => {
      $("#rs-cancel", m).onclick = closeModal;
      $("#rs", m).onsubmit = async (e) => {
        e.preventDefault(); const btn = $("#rs-go", m); setBusy(btn, true, "Analyzing resume…");
        const fd = new FormData(e.target); if (!fd.get("role")) fd.set("role", "Software Developer");
        try { const r = await api("POST", "/ai/generate-from-resume", fd); closeModal(); toast(r.message); navigate(`/session/${r.session.id}`); }
        catch (err) { toast(err.message, "error"); setBusy(btn, false); }
      };
    });
}

// ---------- Session detail ----------
async function SessionDetail(id) {
  app().innerHTML = `<div class="page">${navbar()}<div class="container" style="padding:36px 24px 60px" id="sd">${loading("Loading session…")}</div></div>`;
  bindNav();
  let session, expanded = null, onlyPinned = false, explaining = null, generating = false, progress = 0, count = 10;
  try { session = await api("GET", `/session/${id}`); } catch (e) { toast(e.message, "error"); return navigate("/dashboard"); }

  async function generate() {
    generating = true; progress = 5; draw();
    const t = setInterval(() => { progress = Math.min(progress + 4, 92); const b = $("#gen-bar"); if (b) b.style.width = progress + "%"; }, 600);
    try {
      const r = await api("POST", "/ai/generate-questions", { role: session.role, experience: session.experience, sessionId: id, numberOfQuestions: count });
      session.questions.push(...r.questions); toast(r.message);
    } catch (e) { toast(e.message, "error"); }
    clearInterval(t); generating = false; draw();
  }

  function qCard(q, i) {
    const open = expanded === q.id;
    return `<div class="card q-card ${q.isPinned ? "pinned" : ""}" data-q="${q.id}">
      <div class="q-head" data-toggle="${q.id}"><div class="q-num">${i + 1}</div><div class="q-text">${esc(q.question)}</div>
        <span class="muted">${q.isPinned ? "📌" : ""} ${open ? "▲" : "▼"}</span></div>
      ${open ? `<div class="q-body"><div class="answer">${esc(q.answer)}</div>
        ${q.explanation ? `<div class="explain">${md(q.explanation)}</div>` : ""}
        <div class="q-actions"><button class="btn btn-sm" data-pin="${q.id}">${q.isPinned ? "Unpin" : "📌 Pin"}</button>
          <button class="btn btn-sm" data-read="${q.id}">${q.isRead ? "✓ Mastered" : "Mark as read"}</button>
          <button class="btn btn-sm btn-primary" data-explain="${q.id}" ${explaining === q.id ? "disabled" : ""}>
            ${explaining === q.id ? '<span class="spinner"></span> Explaining…' : q.explanation ? "🔄 Re-explain" : "💡 Explain"}</button></div></div>` : ""}</div>`;
  }

  function draw() {
    const qs = session.questions.filter((q) => !onlyPinned || q.isPinned);
    $("#sd").innerHTML = `
      <button class="btn btn-sm btn-ghost" data-link="/dashboard">← Back</button>
      <div class="row" style="justify-content:space-between;margin:14px 0 24px">
        <div style="flex:3"><span class="badge ${session.difficulty}">${session.difficulty}</span>
          <h1 class="title" style="margin-top:8px">${esc(session.role)}</h1>
          <p class="muted">${esc(session.experience)} years experience · ${session.questions.length} questions · ${session.questions.filter((q) => q.isPinned).length} pinned</p>
          ${session.description ? `<p class="muted small" style="margin-top:6px">${esc(session.description)}</p>` : ""}</div>
        <div style="flex:1;display:flex;justify-content:flex-end"><button class="btn btn-primary" data-link="/session/${id}/test" ${session.questions.length ? "" : "disabled"}>📝 Take a test</button></div></div>
      <div class="card" style="margin-bottom:22px"><div class="row">
        <div style="flex:0 0 150px"><label class="small muted">Number of questions</label>
          <select class="select" id="count">${[5, 10, 15, 20].map((n) => `<option ${n === count ? "selected" : ""}>${n}</option>`).join("")}</select></div>
        <div style="flex:3;display:flex;gap:10px;flex-wrap:wrap;align-items:flex-end;justify-content:flex-end">
          <button class="chip ${onlyPinned ? "active" : ""}" id="pin-filter">📌 Pinned only</button>
          <button class="btn btn-primary" id="gen" ${generating ? "disabled" : ""}>${generating ? '<span class="spinner"></span> Generating…' : session.questions.length ? "＋ Generate more" : "✨ Generate questions"}</button></div></div>
        ${generating ? `<div class="progress" style="margin-top:14px"><div id="gen-bar" style="width:${progress}%"></div></div><p class="small muted" style="margin-top:6px">AI is crafting your questions…</p>` : ""}</div>
      ${qs.length ? qs.map(qCard).join("") : `<div class="empty"><div style="font-size:42px">${onlyPinned ? "📌" : "✨"}</div>
        <h3>${onlyPinned ? "No pinned questions" : "No questions yet"}</h3><p class="muted">${onlyPinned ? "Pin questions to see them here." : "Hit “Generate questions” to start."}</p></div>`}`;
    $("#count").onchange = (e) => (count = +e.target.value);
    $("#gen").onclick = generate;
    $("#pin-filter").onclick = () => { onlyPinned = !onlyPinned; draw(); };
    $$("[data-toggle]").forEach((el) => (el.onclick = () => { expanded = expanded === el.dataset.toggle ? null : el.dataset.toggle; draw(); }));
    const find = (qid) => session.questions.find((q) => q.id === qid);
    const toggle = (attr, path) => $$(`[data-${attr}]`).forEach((b) => (b.onclick = async () => {
      try { Object.assign(find(b.dataset[attr]), await api("PATCH", path, { questionId: b.dataset[attr] })); draw(); } catch (e) { toast(e.message, "error"); }
    }));
    toggle("pin", "/question/pin"); toggle("read", "/question/read");
    $$("[data-explain]").forEach((b) => (b.onclick = async () => {
      explaining = b.dataset.explain; draw();
      try { const r = await api("POST", "/ai/explain", { questionId: explaining }); Object.assign(find(explaining), r.question); }
      catch (e) { toast(e.message, "error"); }
      explaining = null; draw();
    }));
  }
  draw();
}

// ---------- Test mode ----------
async function TestMode(id) {
  app().innerHTML = `<div class="page">${navbar(true)}<div class="container" style="max-width:780px;padding:36px 24px 60px" id="tm">${loading()}</div></div>`;
  bindNav();
  let session;
  try { session = await api("GET", `/session/${id}`); } catch (e) { toast(e.message, "error"); return navigate("/dashboard"); }
  const T = { started: false, quiz: [], idx: 0, answers: {}, timer: false, minutes: 15, count: 0, left: 0, startAt: 0, busy: false, result: null };
  let tick = null;
  cleanup = () => clearInterval(tick);
  const root = () => $("#tm");

  function drawOptions() {
    const total = session.questions.length;
    T.count = T.count || total;
    root().innerHTML = `<button class="btn btn-sm btn-ghost" data-link="/session/${id}">← Back to session</button>
      <div class="card" style="margin-top:14px"><h1 class="title" style="font-size:28px">Mock test · ${esc(session.role)}</h1>
        <p class="muted" style="margin-bottom:22px">${total} question${total === 1 ? "" : "s"} available. AI builds multiple-choice options from your session answers.</p>
        <div class="field"><label>Number of questions</label><input class="input" type="number" id="t-count" min="1" max="${total}" value="${T.count}"></div>
        <div class="field"><label><input type="checkbox" id="t-timer" ${T.timer ? "checked" : ""}> Enable countdown timer</label></div>
        <div class="field" id="t-min-wrap" style="display:${T.timer ? "block" : "none"}"><label>Duration (minutes, max 120)</label><input class="input" type="number" id="t-min" min="1" max="120" value="${T.minutes}"></div>
        <button class="btn btn-primary btn-lg" id="t-start" style="width:100%" ${total ? "" : "disabled"}>Start test</button></div>`;
    $("#t-timer").onchange = (e) => { T.timer = e.target.checked; $("#t-min-wrap").style.display = T.timer ? "block" : "none"; };
    $("#t-start").onclick = start;
  }

  async function start() {
    T.count = Math.max(1, Math.min(+$("#t-count").value || 1, session.questions.length));
    T.minutes = +$("#t-min").value;
    if (T.timer && (T.minutes <= 0 || T.minutes > 120)) return toast("Duration must be between 1 and 120 minutes.", "error");
    const btn = $("#t-start"); setBusy(btn, true, "Generating quiz…");
    try {
      const r = await api("POST", "/ai/generate-quiz", { sessionId: id, numberOfQuestions: T.count });
      T.quiz = r.quiz; T.started = true; T.startAt = Date.now(); T.idx = 0; T.answers = {};
      if (T.timer) { T.left = T.minutes * 60; tick = setInterval(() => { T.left--; const el = $("#timer"); if (el) { el.textContent = "⏱ " + fmtTime(Math.max(T.left, 0)); el.classList.toggle("low", T.left <= 30); } if (T.left <= 0) { clearInterval(tick); submit(); } }, 1000); }
      drawQuiz();
    } catch (e) { toast(e.message, "error"); setBusy(btn, false); }
  }

  function drawQuiz() {
    const q = T.quiz[T.idx], last = T.idx === T.quiz.length - 1, sel = T.answers[q.questionId];
    root().innerHTML = `<div class="row" style="justify-content:space-between;margin-bottom:12px">
        <span class="muted">Question ${T.idx + 1} of ${T.quiz.length}</span>${T.timer ? `<span class="timer" id="timer" style="flex:0 0 auto">⏱ ${fmtTime(T.left)}</span>` : ""}</div>
      <div class="progress"><div style="width:${((T.idx + 1) / T.quiz.length) * 100}%"></div></div>
      <div class="card" style="margin-top:18px"><h2 style="font-size:20px;line-height:1.5;margin-bottom:20px">${esc(q.question)}</h2>
        ${q.options.map((o, i) => `<button class="option ${sel === i ? "selected" : ""}" data-opt="${i}"><b>${"ABCD"[i] || i + 1}.</b> ${esc(o)}</button>`).join("")}
        <div class="row" style="margin-top:14px"><button class="btn" id="prev" ${T.idx === 0 ? "disabled" : ""}>← Previous</button>
          ${last ? `<button class="btn btn-primary" id="submit" ${T.busy ? "disabled" : ""}>Submit test</button>` : `<button class="btn btn-primary" id="next">Next →</button>`}</div>
        <div class="dots">${T.quiz.map((x, i) => `<button class="dot ${i === T.idx ? "current" : T.answers[x.questionId] !== undefined ? "answered" : ""}" data-go="${i}">${i + 1}</button>`).join("")}</div></div>`;
    $$("[data-opt]").forEach((b) => (b.onclick = () => { T.answers[q.questionId] = +b.dataset.opt; drawQuiz(); }));
    $$("[data-go]").forEach((b) => (b.onclick = () => { T.idx = +b.dataset.go; drawQuiz(); }));
    $("#prev").onclick = () => { T.idx--; drawQuiz(); };
    $("#next")?.addEventListener("click", () => { T.idx++; drawQuiz(); });
    $("#submit")?.addEventListener("click", () => {
      const un = T.quiz.length - Object.keys(T.answers).length;
      un ? confirmModal("Submit test?", `${un} question${un > 1 ? "s are" : " is"} unanswered.`, "Submit", submit) : submit();
    });
  }

  async function submit() {
    if (T.busy || T.result) return; T.busy = true; clearInterval(tick);
    root().innerHTML = loading("Evaluating your answers…");
    const quizAnswers = T.quiz.map((q) => {
      const s = T.answers[q.questionId];
      return { questionId: q.questionId, selectedIndex: s ?? -1, correctIndex: q.correctIndex,
        selectedOption: s !== undefined ? q.options[s] : "Not answered", correctOption: q.options[q.correctIndex] };
    });
    try {
      const r = await api("POST", "/ai/evaluate-quiz", { sessionId: id, quizAnswers });
      T.result = r;
      try {
        await api("POST", "/auth/test-result", { sessionId: id, role: session.role, difficulty: session.difficulty,
          totalQuestions: r.totalQuestions, correctCount: r.correctCount, percentage: r.percentage,
          timeTaken: Math.round((Date.now() - T.startAt) / 1000), timerEnabled: T.timer, results: r.results });
      } catch { /* history save is best-effort */ }
      toast("Quiz completed!"); drawResult();
    } catch (e) { T.busy = false; toast(e.message, "error"); drawQuiz(); }
  }

  function drawResult() {
    const r = T.result, c = pctClass(r.percentage);
    root().innerHTML = `<div class="card" style="text-align:center"><div class="score-ring pct ${c}" style="background:conic-gradient(var(--${c === "good" ? "success" : c === "mid" ? "accent" : "error"}) ${r.percentage * 3.6}deg, var(--skeleton) 0)">
        <div style="background:var(--bg-elevated);width:122px;height:122px;border-radius:50%;display:flex;align-items:center;justify-content:center">${r.percentage}%</div></div>
      <h2 class="title" style="font-size:26px">${r.percentage >= 70 ? "Great job! 🎉" : r.percentage >= 40 ? "Good effort 💪" : "Keep practicing 📚"}</h2>
      <p class="muted">${r.correctCount} of ${r.totalQuestions} correct</p>
      <div class="row" style="margin-top:18px"><button class="btn" data-link="/session/${id}">Back to session</button><button class="btn btn-primary" id="retry">Retake</button></div></div>
      <h3 style="margin:26px 0 12px">Review</h3>
      ${r.results.map((x, i) => `<div class="card" style="margin-bottom:12px"><div style="font-weight:600;margin-bottom:10px">${i + 1}. ${esc(x.question)}</div>
        <div class="option ${x.isCorrect ? "correct" : "wrong"}" style="cursor:default">Your answer: ${esc(x.selectedOption)} ${x.isCorrect ? "✅" : "❌"}</div>
        ${x.isCorrect ? "" : `<div class="option correct" style="cursor:default">Correct: ${esc(x.correctOption)}</div>`}
        <details><summary class="small muted" style="cursor:pointer">Model answer</summary><div class="answer" style="margin-top:8px">${esc(x.correctAnswer)}</div></details></div>`).join("")}`;
    $("#retry").onclick = () => TestMode(id);
  }
  drawOptions();
}

// ---------- Profile ----------
async function Profile() {
  app().innerHTML = `<div class="page">${navbar()}<div class="container" style="max-width:860px;padding:36px 24px 60px" id="pf">${loading()}</div></div>`;
  bindNav();
  let stats, history, profile, tab = "overview";
  try { [stats, history, profile] = await Promise.all([api("GET", "/auth/stats"), api("GET", "/auth/test-history"), api("GET", "/auth/profile")]); }
  catch (e) { return toast(e.message, "error"); }

  const photo = () => profile.profilePhoto ? `<img src="${esc(profile.profilePhoto)}" alt="">` : esc(profile.name[0].toUpperCase());
  function draw() {
    const body = {
      overview: () => `<div class="stats">${[["Sessions", stats.totalSessions], ["Questions", stats.totalQuestions], ["Pinned", stats.pinnedQuestions],
        ["Explained", stats.explainedQuestions], ["Tests taken", stats.totalTests], ["Avg score", stats.avgScore + "%"]].map((s) => `<div class="card stat"><b>${s[1]}</b><span class="muted small">${s[0]}</span></div>`).join("")}</div>
        <div class="card"><h3 style="margin-bottom:10px">Roles explored (${stats.rolesExplored})</h3>
        <div class="chips">${stats.topRoles.length ? stats.topRoles.map((r) => `<span class="badge">${esc(r)}</span>`).join("") : '<span class="muted small">None yet</span>'}</div></div>`,
      history: () => `<div class="card">${history.length ? history.map((h) => `<div class="history-item" data-h="${h.id}"><div><b>${esc(h.role)}</b> <span class="badge ${h.difficulty}">${h.difficulty}</span>
        <div class="small muted">${fmtDate(h.createdAt)} · ${h.correctCount}/${h.totalQuestions} correct · ${fmtTime(h.timeTaken)}</div></div><div class="pct ${pctClass(h.percentage)}">${h.percentage}%</div></div>`).join("") : '<p class="muted center" style="padding:30px">No tests taken yet.</p>'}</div>`,
      settings: () => `<div class="card" style="margin-bottom:20px"><h3 style="margin-bottom:14px">Edit profile</h3>
        <form id="f-prof"><div class="row"><div class="field"><label>Name</label><input class="input" name="name" value="${esc(profile.name)}" required></div>
        <div class="field"><label>Email</label><input class="input" type="email" name="email" value="${esc(profile.email)}" required></div></div><button class="btn btn-primary">Save changes</button></form></div>
        <div class="card" style="margin-bottom:20px"><h3 style="margin-bottom:14px">Change password</h3>
        <form id="f-pass"><div class="row"><div class="field"><label>Current password</label><input class="input" type="password" name="currentPassword" required></div>
        <div class="field"><label>New password</label><input class="input" type="password" name="newPassword" minlength="6" required></div></div><button class="btn btn-primary">Update password</button></form></div>
        <div class="card danger-zone"><h3 style="margin-bottom:6px;color:var(--error)">Danger zone</h3><p class="muted small" style="margin-bottom:14px">Deleting your account permanently removes all sessions, questions and test history.</p>
        <button class="btn btn-danger" id="del-acc">Delete account</button></div>`,
    }[tab]();
    $("#pf").innerHTML = `<div class="card" style="text-align:center;margin-bottom:24px">
      <div class="avatar profile-photo">${photo()}</div><h1 class="title" style="font-size:28px">${esc(profile.name)}</h1>
      <p class="muted">${esc(profile.email)} · Member since ${fmtDate(stats.memberSince)}</p>
      <div class="row" style="justify-content:center;margin-top:14px"><label class="btn btn-sm" style="flex:0 0 auto;cursor:pointer">📷 Upload photo<input type="file" id="photo" accept="image/*" hidden></label>
      ${profile.profilePhoto ? '<button class="btn btn-sm btn-danger" id="rm-photo" style="flex:0 0 auto">Remove</button>' : ""}</div></div>
      <div class="tabs">${["overview", "history", "settings"].map((t) => `<button class="tab ${tab === t ? "active" : ""}" data-tab="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join("")}</div>${body}`;
    $$("[data-tab]").forEach((b) => (b.onclick = () => { tab = b.dataset.tab; draw(); }));
    $("#photo").onchange = (e) => {
      const f = e.target.files[0]; if (!f) return;
      if (f.size > 500 * 1024) return toast("Photo too large. Max 500KB.", "error");
      const rd = new FileReader();
      rd.onload = async () => { try { await api("PUT", "/auth/profile-photo", { photo: rd.result }); profile.profilePhoto = rd.result; toast("Photo updated"); draw(); } catch (er) { toast(er.message, "error"); } };
      rd.readAsDataURL(f);
    };
    $("#rm-photo")?.addEventListener("click", async () => { await api("DELETE", "/auth/profile-photo"); profile.profilePhoto = ""; toast("Photo removed"); draw(); });
    $$("[data-h]").forEach((el) => (el.onclick = () => historyDetail(el.dataset.h)));
    $("#f-prof")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { const r = await api("PUT", "/auth/profile", Object.fromEntries(new FormData(e.target))); Object.assign(profile, r.user); setAuth({ ...S.user, ...r.user }, S.token); toast("Profile updated"); draw(); }
      catch (er) { toast(er.message, "error"); }
    });
    $("#f-pass")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try { await api("PUT", "/auth/change-password", Object.fromEntries(new FormData(e.target))); toast("Password changed"); e.target.reset(); }
      catch (er) { toast(er.message, "error"); }
    });
    $("#del-acc")?.addEventListener("click", () => confirmModal("Delete account?", "This cannot be undone.", "Delete forever", async () => {
      try { await api("DELETE", "/auth/delete-account"); toast("Account deleted"); logout(); } catch (er) { toast(er.message, "error"); }
    }));
  }
  async function historyDetail(hid) {
    try {
      const d = await api("GET", `/auth/test-result/${hid}`);
      openModal(`<h2>${esc(d.role)}</h2><p class="muted small" style="margin-bottom:14px">${fmtDate(d.createdAt)} · <b class="pct ${pctClass(d.percentage)}" style="font-size:15px">${d.percentage}%</b> (${d.correctCount}/${d.totalQuestions})</p>
        ${d.results.map((x, i) => `<div style="margin-bottom:12px"><div style="font-weight:600;font-size:14px">${i + 1}. ${esc(x.question)}</div>
        <div class="small ${x.isCorrect ? "" : "muted"}">${x.isCorrect ? "✅" : "❌"} ${esc(x.selectedOption)}${x.isCorrect ? "" : ` — correct: <b>${esc(x.correctOption)}</b>`}</div></div>`).join("")}
        <button class="btn" id="close-h" style="width:100%;margin-top:8px">Close</button>`, (m) => ($("#close-h", m).onclick = closeModal));
    } catch (e) { toast(e.message, "error"); }
  }
  draw();
}

// ---------- Router ----------
function render() {
  cleanup && cleanup(); cleanup = null; closeModal(); applyTheme();
  const path = location.pathname.replace(/\/+$/, "") || "/";
  const protectedRoute = (fn) => (S.token ? fn() : navigate("/"));
  let m;
  if (path === "/") return Landing();
  if (path === "/login" || path === "/signup") { history.replaceState({}, "", "/"); Landing(); return authModal(path.slice(1)); }
  if (path === "/dashboard") return protectedRoute(Dashboard);
  if (path === "/profile") return protectedRoute(Profile);
  if ((m = path.match(/^\/session\/([\w-]+)\/test$/))) return protectedRoute(() => TestMode(m[1]));
  if ((m = path.match(/^\/session\/([\w-]+)$/))) return protectedRoute(() => SessionDetail(m[1]));
  history.replaceState({}, "", "/"); Landing();
}
render();
