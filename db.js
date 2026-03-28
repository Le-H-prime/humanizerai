/**
 * Lightweight JSON-based database (no native compilation required).
 * Data is stored in humanizer_db.json in the project root.
 */
const fs   = require("fs");
const path = require("path");

const DB_FILE = path.join(__dirname, "humanizer_db.json");

// ── Schema ────────────────────────────────────────────────────────────────────
let _data = { users: [], purchases: [], usage_log: [], _nextId: { users: 1, purchases: 1, usage_log: 1 } };

if (fs.existsSync(DB_FILE)) {
  try { _data = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); }
  catch { /* use defaults */ }
}

function save() {
  fs.writeFileSync(DB_FILE, JSON.stringify(_data, null, 2));
}

function nextId(table) {
  const id = _data._nextId[table]++;
  save();
  return id;
}

// ── Users ─────────────────────────────────────────────────────────────────────
const users = {
  insert(email, password_hash) {
    if (_data.users.find(u => u.email === email)) {
      const err = new Error("UNIQUE constraint failed: users.email");
      err.message = "UNIQUE";
      throw err;
    }
    const user = { id: nextId("users"), email, password_hash, credits: 10, created_at: new Date().toISOString() };
    _data.users.push(user);
    save();
    return user;
  },
  findByEmail(email) {
    return _data.users.find(u => u.email === email) || null;
  },
  findById(id) {
    return _data.users.find(u => u.id === id) || null;
  },
  addCredits(id, amount) {
    const u = _data.users.find(u => u.id === id);
    if (u) { u.credits += amount; save(); }
  },
  deductCredits(id, amount) {
    const u = _data.users.find(u => u.id === id);
    if (u) { u.credits = Math.max(0, u.credits - amount); save(); }
  },
};

// ── Purchases ─────────────────────────────────────────────────────────────────
const purchases = {
  insert(user_id, stripe_session_id, credits, amount_cents) {
    const p = { id: nextId("purchases"), user_id, stripe_session_id, credits, amount_cents, status: "pending", created_at: new Date().toISOString() };
    _data.purchases.push(p);
    save();
    return p;
  },
  findBySession(stripe_session_id, user_id) {
    return _data.purchases.find(p => p.stripe_session_id === stripe_session_id && p.user_id === user_id) || null;
  },
  findBySessionAny(stripe_session_id) {
    return _data.purchases.find(p => p.stripe_session_id === stripe_session_id) || null;
  },
  complete(id) {
    const p = _data.purchases.find(p => p.id === id);
    if (p) { p.status = "completed"; save(); }
  },
};

// ── Usage Log ─────────────────────────────────────────────────────────────────
const usage_log = {
  insert(user_id, action, credits_used) {
    const entry = { id: nextId("usage_log"), user_id, action, credits_used, created_at: new Date().toISOString() };
    _data.usage_log.push(entry);
    save();
    return entry;
  },
};

module.exports = { users, purchases, usage_log };
