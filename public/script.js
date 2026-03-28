/* ─── STATE ─────────────────────────────────────────────────────────────────── */
let currentMode = "standard";
let authToken   = localStorage.getItem("token") || null;
let userData    = null; // { email, credits }

/* ─── DOM HELPERS ───────────────────────────────────────────────────────────── */
const $ = id => document.getElementById(id);

/* ─── ELEMENTS ──────────────────────────────────────────────────────────────── */
// Tool
const inputText     = $("inputText"),   outputText   = $("outputText");
const inputCount    = $("inputCount"),  outputCount  = $("outputCount");
const humanizeBtn   = $("humanizeBtn"), copyOutputBtn= $("copyOutputBtn");
const clearInputBtn = $("clearInputBtn"),pasteBtn    = $("pasteBtn");
const detectText    = $("detectText"),  detectResult = $("detectResult");
const detectCount   = $("detectCount"), detectBtn    = $("detectBtn");
const clearDetectBtn= $("clearDetectBtn"),pasteBtnD  = $("pasteBtnD");
// Nav
const navGuest      = $("navGuest"),    navUser      = $("navUser");
const navCredits    = $("navCredits"),  creditCount  = $("creditCount");
const navInitial    = $("navInitial"),  navAvatar    = $("navAvatar");
const openLoginBtn  = $("openLoginBtn"),openRegisterBtn=$("openRegisterBtn");
const buyCreditsBtn = $("buyCreditsBtn");
// Modals
const authModal     = $("authModal"),   closeAuthModal=$("closeAuthModal");
const successModal  = $("successModal"),closeSuccessModal=$("closeSuccessModal");
const successMsg    = $("successMsg");
// Auth forms
const loginForm     = $("loginForm"),   registerForm = $("registerForm");
const loginEmail    = $("loginEmail"),  loginPassword= $("loginPassword");
const regEmail      = $("regEmail"),    regPassword  = $("regPassword");
const loginError    = $("loginError"),  registerError= $("registerError");
// Loading
const loadingOverlay= $("loadingOverlay"), loadingText=$("loadingText");
const toast         = $("toast");

/* ─── API HELPER ────────────────────────────────────────────────────────────── */
async function api(method, url, body) {
  const opts = {
    method,
    headers: { "Content-Type": "application/json" },
  };
  if (authToken) opts.headers["Authorization"] = `Bearer ${authToken}`;
  if (body)      opts.body = JSON.stringify(body);
  const res  = await fetch(url, opts);
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error || "Erreur"), { code: data.code, status: res.status });
  return data;
}

/* ─── AUTH STATE ────────────────────────────────────────────────────────────── */
function setUser(token, email, credits) {
  authToken = token;
  userData  = { email, credits };
  localStorage.setItem("token", token);
  updateNavUI();
}

function logout() {
  authToken = null;
  userData  = null;
  localStorage.removeItem("token");
  updateNavUI();
  showToast("Déconnecté.");
}

function updateNavUI() {
  if (userData) {
    navGuest.classList.add("hidden");
    navUser.classList.remove("hidden");
    creditCount.textContent = userData.credits;
    navInitial.textContent  = userData.email[0].toUpperCase();
  } else {
    navGuest.classList.remove("hidden");
    navUser.classList.add("hidden");
  }
}

function updateCredits(n) {
  if (userData) { userData.credits = n; creditCount.textContent = n; }
}

// Restore session on load
(async () => {
  if (!authToken) return;
  try {
    const me = await api("GET", "/api/auth/me");
    userData = { email: me.email, credits: me.credits };
    updateNavUI();
  } catch {
    localStorage.removeItem("token");
    authToken = null;
  }
})();

/* ─── NAV TABS ──────────────────────────────────────────────────────────────── */
document.querySelectorAll(".nav-tab[data-tab]").forEach(btn => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".nav-tab[data-tab]").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    $("tab-humanizer").classList.toggle("hidden", tab !== "humanizer");
    $("tab-detector").classList.toggle("hidden",  tab !== "detector");
    if (tab === "humanizer") {
      $("hero-title").textContent = "Humanisez vos textes en 1 clic";
      $("hero-sub").textContent   = "Transformez les textes générés par IA en prose naturelle et indétectable. 6 modes disponibles.";
    } else {
      $("hero-title").textContent = "Détectez les textes générés par IA";
      $("hero-sub").textContent   = "Analysez n'importe quel texte pour savoir s'il a été écrit par une IA ou un humain.";
    }
  });
});

/* ─── MODE PILLS ────────────────────────────────────────────────────────────── */
document.querySelectorAll(".pill").forEach(pill => {
  pill.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach(p => p.classList.remove("active"));
    pill.classList.add("active");
    currentMode = pill.dataset.mode;
  });
});

/* ─── WORD COUNT ────────────────────────────────────────────────────────────── */
const words = s => s.trim() === "" ? 0 : s.trim().split(/\s+/).length;
inputText.addEventListener("input",  () => { inputCount.textContent  = `${words(inputText.value)} mots`; });
detectText.addEventListener("input", () => { detectCount.textContent = `${words(detectText.value)} mots`; });

/* ─── PASTE / CLEAR ─────────────────────────────────────────────────────────── */
pasteBtn.addEventListener("click", async () => {
  try { const t = await navigator.clipboard.readText(); inputText.value = t; inputCount.textContent = `${words(t)} mots`; }
  catch { showToast("Impossible d'accéder au presse-papiers."); }
});
pasteBtnD.addEventListener("click", async () => {
  try { const t = await navigator.clipboard.readText(); detectText.value = t; detectCount.textContent = `${words(t)} mots`; }
  catch { showToast("Impossible d'accéder au presse-papiers."); }
});
clearInputBtn.addEventListener("click", () => { inputText.value = ""; inputCount.textContent = "0 mots"; resetOutput(); });
clearDetectBtn.addEventListener("click", () => { detectText.value = ""; detectCount.textContent = "0 mots"; resetDetect(); });

/* ─── COPY ──────────────────────────────────────────────────────────────────── */
copyOutputBtn.addEventListener("click", async () => {
  const t = (outputText.innerText || outputText.textContent).trim();
  if (!t) return;
  try { await navigator.clipboard.writeText(t); showToast("Texte copié !"); }
  catch { showToast("Impossible de copier."); }
});

/* ─── HUMANIZE ──────────────────────────────────────────────────────────────── */
humanizeBtn.addEventListener("click", async () => {
  if (!requireAuth()) return;
  const text = inputText.value.trim();
  if (!text || text.length < 10) { showToast("Texte trop court."); return; }

  showLoading("Humanisation en cours...");
  humanizeBtn.disabled = true;
  try {
    const data = await api("POST", "/api/humanize", { text, mode: currentMode });
    outputText.textContent = data.result;
    outputCount.textContent = `${words(data.result)} mots`;
    copyOutputBtn.disabled = false;
    updateCredits(data.credits);
    animateArrow();
  } catch (err) {
    if (err.code === "LOW_CREDITS") { showToast("Crédits insuffisants — rechargez votre compte."); openPricing(); }
    else if (err.code === "UNAUTH") { showToast("Veuillez vous connecter."); openAuth("login"); }
    else showToast(err.message);
    resetOutput();
  } finally { hideLoading(); humanizeBtn.disabled = false; }
});

/* ─── DETECT ────────────────────────────────────────────────────────────────── */
detectBtn.addEventListener("click", async () => {
  if (!requireAuth()) return;
  const text = detectText.value.trim();
  if (!text || text.length < 20) { showToast("Texte trop court (min. 20 caractères)."); return; }

  showLoading("Analyse en cours...");
  detectBtn.disabled = true;
  try {
    const data = await api("POST", "/api/detect", { text });
    renderDetectResult(data);
    updateCredits(data.credits);
  } catch (err) {
    if (err.code === "LOW_CREDITS") { showToast("Crédits insuffisants — rechargez votre compte."); openPricing(); }
    else if (err.code === "UNAUTH") { showToast("Veuillez vous connecter."); openAuth("login"); }
    else showToast(err.message);
  } finally { hideLoading(); detectBtn.disabled = false; }
});

/* ─── AUTH MODAL ────────────────────────────────────────────────────────────── */
function openAuth(tab = "login") {
  authModal.classList.remove("hidden");
  switchAuthTab(tab);
}
function closeAuth() { authModal.classList.add("hidden"); }
function requireAuth() {
  if (userData) return true;
  openAuth("login");
  return false;
}

openLoginBtn.addEventListener("click",    () => openAuth("login"));
openRegisterBtn.addEventListener("click", () => openAuth("register"));
closeAuthModal.addEventListener("click",  closeAuth);
authModal.addEventListener("click", e => { if (e.target === authModal) closeAuth(); });

document.querySelectorAll(".auth-tab").forEach(btn => {
  btn.addEventListener("click", () => switchAuthTab(btn.dataset.auth));
});

function switchAuthTab(tab) {
  document.querySelectorAll(".auth-tab").forEach(b => b.classList.toggle("active", b.dataset.auth === tab));
  loginForm.classList.toggle("hidden",    tab !== "login");
  registerForm.classList.toggle("hidden", tab !== "register");
  loginError.classList.add("hidden");
  registerError.classList.add("hidden");
}

loginForm.addEventListener("submit", async e => {
  e.preventDefault();
  loginError.classList.add("hidden");
  const btn = loginForm.querySelector("button[type=submit]");
  btn.disabled = true; btn.textContent = "Connexion...";
  try {
    const d = await api("POST", "/api/auth/login", { email: loginEmail.value, password: loginPassword.value });
    setUser(d.token, d.email, d.credits);
    closeAuth();
    showToast(`Bienvenue ${d.email.split("@")[0]} ! (${d.credits} crédits)`);
  } catch (err) {
    loginError.textContent = err.message;
    loginError.classList.remove("hidden");
  } finally { btn.disabled = false; btn.textContent = "Se connecter"; }
});

registerForm.addEventListener("submit", async e => {
  e.preventDefault();
  registerError.classList.add("hidden");
  const btn = registerForm.querySelector("button[type=submit]");
  btn.disabled = true; btn.textContent = "Création...";
  try {
    const d = await api("POST", "/api/auth/register", { email: regEmail.value, password: regPassword.value });
    setUser(d.token, d.email, d.credits);
    closeAuth();
    showToast("Compte créé ! 🎁 10 crédits offerts.");
  } catch (err) {
    registerError.textContent = err.message;
    registerError.classList.remove("hidden");
  } finally { btn.disabled = false; btn.textContent = "Créer mon compte"; }
});

navAvatar.addEventListener("click", () => {
  if (confirm(`Déconnecter ${userData?.email} ?`)) logout();
});

/* ─── PRICING ───────────────────────────────────────────────────────────────── */
async function loadPricing() {
  try {
    const packs = await api("GET", "/api/credits/packs");
    const grid  = $("pricingGrid");
    grid.innerHTML = packs.map(p => `
      <div class="pricing-card ${p.popular ? "popular" : ""}">
        ${p.popular ? '<div class="popular-badge">⭐ Populaire</div>' : ""}
        <div class="pack-name">${p.label}</div>
        <div class="pack-price">$${(p.price_cents / 100).toFixed(0)}<span>/une fois</span></div>
        <div class="pack-credits">${p.credits} crédits</div>
        <ul class="pack-features">
          <li>${Math.floor(p.credits / 5)} humanisations</li>
          <li>${Math.floor(p.credits / 3)} détections IA</li>
          <li>Crédits sans expiration</li>
          <li>Tous les 6 modes</li>
        </ul>
        <button class="btn-primary pack-buy" data-pack="${p.id}">Acheter</button>
      </div>
    `).join("");

    grid.querySelectorAll(".pack-buy").forEach(btn => {
      btn.addEventListener("click", () => buyPack(btn.dataset.pack));
    });
  } catch { /* silent fail — Stripe may not be configured */ }
}

async function buyPack(packId) {
  if (!requireAuth()) return;
  showLoading("Redirection vers le paiement...");
  try {
    const d = await api("POST", "/api/credits/checkout", { packId });
    window.location.href = d.url;
  } catch (err) {
    hideLoading();
    showToast(err.message || "Paiement non disponible.");
  }
}

function openPricing() {
  document.getElementById("pricing").scrollIntoView({ behavior: "smooth" });
}
buyCreditsBtn.addEventListener("click", openPricing);

// Check Stripe success redirect
(async () => {
  const params    = new URLSearchParams(window.location.search);
  const sessionId = params.get("session_id");
  const success   = params.get("success");
  if (success === "1" && sessionId && authToken) {
    // Clean URL
    history.replaceState({}, "", "/");
    showLoading("Vérification du paiement...");
    try {
      const d = await api("GET", `/api/credits/verify/${sessionId}`);
      hideLoading();
      updateCredits(d.credits);
      successMsg.textContent = d.already
        ? `Crédits déjà crédités (${d.credits} crédits total).`
        : `${d.added} crédits ajoutés ! Vous avez maintenant ${d.credits} crédits.`;
      successModal.classList.remove("hidden");
    } catch (err) {
      hideLoading();
      showToast(err.message || "Impossible de vérifier le paiement.");
    }
  }
})();

closeSuccessModal.addEventListener("click", () => successModal.classList.add("hidden"));
successModal.addEventListener("click", e => { if (e.target === successModal) successModal.classList.add("hidden"); });

/* ─── RENDER DETECT RESULT ──────────────────────────────────────────────────── */
function renderDetectResult(data) {
  const score = Math.min(100, Math.max(0, data.score ?? 50));
  let colorClass, barClass;
  if      (score <= 30) { colorClass = "score-human"; barClass = "bar-human"; }
  else if (score <= 65) { colorClass = "score-maybe"; barClass = "bar-maybe"; }
  else                  { colorClass = "score-ai";    barClass = "bar-ai";    }

  const reasons    = (data.reasons    || []).map(r => `<div class="reason-item">${esc(r)}</div>`).join("");
  const highlights = (data.highlights || []).map(h => `<span class="highlight-pill">"${esc(h)}"</span>`).join("");

  detectResult.innerHTML = `
    <div class="detect-card">
      <div class="score-block">
        <div class="score-header">
          <span class="score-verdict ${colorClass}">${esc(data.verdict ?? "Incertain")}</span>
          <span class="score-value ${colorClass}">${score}%</span>
        </div>
        <div class="score-bar-bg"><div class="score-bar-fill ${barClass}" style="width:0%" id="scoreFill"></div></div>
        <div class="score-legend"><span>Humain</span><span>IA</span></div>
      </div>
      ${reasons    ? `<div class="reasons-block"><div class="reasons-title">Indicateurs détectés</div>${reasons}</div>` : ""}
      ${highlights ? `<div class="highlights-block"><div class="highlights-title">Passages suspects</div><div>${highlights}</div></div>` : ""}
    </div>`;

  requestAnimationFrame(() => requestAnimationFrame(() => {
    const fill = $("scoreFill");
    if (fill) fill.style.width = score + "%";
  }));
}

/* ─── HELPERS ───────────────────────────────────────────────────────────────── */
function esc(s) {
  return String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;");
}

function resetOutput() {
  outputText.innerHTML = `<div class="output-placeholder"><svg viewBox="0 0 48 48" fill="none" width="40"><circle cx="24" cy="24" r="22" stroke="#e2e8f0" stroke-width="2"/><path d="M16 24c0-4.4 3.6-8 8-8s8 3.6 8 8-3.6 8-8 8" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="24" r="3" fill="#cbd5e1"/></svg><p>Le texte humanisé apparaîtra ici</p></div>`;
  outputCount.textContent = "0 mots";
  copyOutputBtn.disabled  = true;
}

function resetDetect() {
  detectResult.innerHTML = `<div class="output-placeholder"><svg viewBox="0 0 48 48" fill="none" width="40"><circle cx="24" cy="24" r="22" stroke="#e2e8f0" stroke-width="2"/><path d="M16 24c0-4.4 3.6-8 8-8s8 3.6 8 8-3.6 8-8 8" stroke="#cbd5e1" stroke-width="2" stroke-linecap="round"/><circle cx="24" cy="24" r="3" fill="#cbd5e1"/></svg><p>Les résultats apparaîtront ici</p></div>`;
}

function showLoading(msg = "Chargement...") { loadingText.textContent = msg; loadingOverlay.classList.remove("hidden"); }
function hideLoading() { loadingOverlay.classList.add("hidden"); }

let toastTimer;
function showToast(msg) {
  toast.classList.remove("hidden");
  toast.textContent = msg;
  void toast.offsetWidth;
  toast.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.remove("show");
    setTimeout(() => toast.classList.add("hidden"), 280);
  }, 2800);
}

function animateArrow() {
  const a = $("humanizeArrow");
  if (!a) return;
  a.style.transform = "scale(1.3)";
  a.style.borderColor = "var(--brand)";
  setTimeout(() => { a.style.transform = ""; a.style.borderColor = ""; }, 400);
}

/* ─── INIT ──────────────────────────────────────────────────────────────────── */
loadPricing();
