/**
 * Async database layer.
 * - On Netlify (production): uses Netlify Blobs (persistent KV store)
 * - Locally: uses humanizer_db.json file
 */

const IS_NETLIFY = !!(process.env.NETLIFY || process.env.NETLIFY_LOCAL);
const fs   = require("fs");
const path = require("path");

// ── ID generator ──────────────────────────────────────────────────────────────
function genId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// ── Netlify Blobs store ───────────────────────────────────────────────────────
function getStore() {
  const { getStore } = require("@netlify/blobs");
  return getStore({ name: "humanizer", consistency: "strong" });
}

// ── Local JSON file ───────────────────────────────────────────────────────────
const DB_FILE = path.join(__dirname, "humanizer_db.json");
let _cache = null;

function localRead() {
  if (_cache) return _cache;
  if (fs.existsSync(DB_FILE)) {
    try { _cache = JSON.parse(fs.readFileSync(DB_FILE, "utf8")); return _cache; }
    catch { /* fall through */ }
  }
  _cache = { users: {}, purchases: {} };
  return _cache;
}
function localWrite() {
  fs.writeFileSync(DB_FILE, JSON.stringify(_cache, null, 2));
}

// ── USERS ─────────────────────────────────────────────────────────────────────
const users = {
  async insert(email, password_hash) {
    if (IS_NETLIFY) {
      const s = getStore();
      if (await s.get(`ue:${email}`, { type: "json" })) {
        throw Object.assign(new Error("UNIQUE"), {});
      }
      const id   = genId();
      const user = { id, email, password_hash, credits: 10, created_at: new Date().toISOString() };
      await Promise.all([s.setJSON(`ue:${email}`, user), s.setJSON(`ui:${id}`, user)]);
      return user;
    } else {
      const d = localRead();
      if (d.users[`e:${email}`]) throw Object.assign(new Error("UNIQUE"), {});
      const id   = genId();
      const user = { id, email, password_hash, credits: 10, created_at: new Date().toISOString() };
      d.users[`e:${email}`] = user;
      d.users[`i:${id}`]    = user;
      localWrite();
      return user;
    }
  },

  async findByEmail(email) {
    if (IS_NETLIFY) {
      return (await getStore().get(`ue:${email}`, { type: "json" })) || null;
    }
    return localRead().users[`e:${email}`] || null;
  },

  async findById(id) {
    if (IS_NETLIFY) {
      return (await getStore().get(`ui:${id}`, { type: "json" })) || null;
    }
    return localRead().users[`i:${id}`] || null;
  },

  async _save(user) {
    if (IS_NETLIFY) {
      const s = getStore();
      await Promise.all([s.setJSON(`ue:${user.email}`, user), s.setJSON(`ui:${user.id}`, user)]);
    } else {
      const d = localRead();
      d.users[`e:${user.email}`] = user;
      d.users[`i:${user.id}`]    = user;
      localWrite();
    }
  },

  async addCredits(id, amount) {
    const u = await this.findById(id);
    if (!u) return;
    u.credits += amount;
    await this._save(u);
  },

  async deductCredits(id, amount) {
    const u = await this.findById(id);
    if (!u) return;
    u.credits = Math.max(0, u.credits - amount);
    await this._save(u);
  },
};

// ── PURCHASES ─────────────────────────────────────────────────────────────────
const purchases = {
  async insert(user_id, stripe_session_id, credits, amount_cents) {
    const p = { id: genId(), user_id, stripe_session_id, credits, amount_cents, status: "pending", created_at: new Date().toISOString() };
    if (IS_NETLIFY) {
      await getStore().setJSON(`purchase:${stripe_session_id}`, p);
    } else {
      localRead().purchases[stripe_session_id] = p;
      localWrite();
    }
    return p;
  },

  async findBySession(stripe_session_id, user_id) {
    const p = await this.findBySessionAny(stripe_session_id);
    return p && p.user_id === user_id ? p : null;
  },

  async findBySessionAny(stripe_session_id) {
    if (IS_NETLIFY) {
      return (await getStore().get(`purchase:${stripe_session_id}`, { type: "json" })) || null;
    }
    return localRead().purchases[stripe_session_id] || null;
  },

  async complete(stripe_session_id) {
    const p = await this.findBySessionAny(stripe_session_id);
    if (!p) return;
    p.status = "completed";
    if (IS_NETLIFY) {
      await getStore().setJSON(`purchase:${stripe_session_id}`, p);
    } else {
      localRead().purchases[stripe_session_id] = p;
      localWrite();
    }
  },
};

// ── USAGE LOG ─────────────────────────────────────────────────────────────────
const usage_log = {
  async insert(_user_id, _action, _credits_used) {
    // Lightweight — extend later for analytics if needed
  },
};

module.exports = { users, purchases, usage_log };
