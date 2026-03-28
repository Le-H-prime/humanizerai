require("dotenv").config();
const express   = require("express");
const cors      = require("cors");
const Anthropic = require("@anthropic-ai/sdk");
const bcrypt    = require("bcryptjs");
const jwt       = require("jsonwebtoken");
const path      = require("path");
const db        = require("./db");

const app        = express();
const PORT       = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "humanizer-change-this-secret";

let stripe = null;
if (process.env.STRIPE_SECRET_KEY) {
  stripe = require("stripe")(process.env.STRIPE_SECRET_KEY);
}

app.use("/api/credits/webhook", express.raw({ type: "application/json" }));
app.use(cors());
app.use(express.json({ limit: "50kb" }));
app.use(express.static(path.join(__dirname, "public")));

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// ── AUTH MIDDLEWARE ────────────────────────────────────────────────────────────
function auth(req, res, next) {
  const token = req.headers.authorization?.split(" ")[1];
  if (!token) return res.status(401).json({ error: "Non authentifié.", code: "UNAUTH" });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: "Session expirée, veuillez vous reconnecter.", code: "UNAUTH" });
  }
}

// ── AUTH ROUTES ────────────────────────────────────────────────────────────────
app.post("/api/auth/register", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password)  return res.status(400).json({ error: "Email et mot de passe requis." });
  if (password.length < 6)  return res.status(400).json({ error: "Mot de passe trop court (min. 6 caractères)." });
  if (!email.includes("@")) return res.status(400).json({ error: "Email invalide." });

  try {
    const hash = await bcrypt.hash(password, 10);
    const user = db.users.insert(email.toLowerCase().trim(), hash);
    const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
    res.json({ token, email: user.email, credits: 10 });
  } catch (err) {
    if (err.message.includes("UNIQUE")) return res.status(409).json({ error: "Cet email est déjà utilisé." });
    res.status(500).json({ error: "Erreur serveur." });
  }
});

app.post("/api/auth/login", async (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email et mot de passe requis." });

  const user = db.users.findByEmail(email.toLowerCase().trim());
  if (!user) return res.status(401).json({ error: "Email ou mot de passe incorrect." });

  const valid = await bcrypt.compare(password, user.password_hash);
  if (!valid) return res.status(401).json({ error: "Email ou mot de passe incorrect." });

  const token = jwt.sign({ id: user.id, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, email: user.email, credits: user.credits });
});

app.get("/api/auth/me", auth, (req, res) => {
  const user = db.users.findById(req.user.id);
  if (!user) return res.status(404).json({ error: "Introuvable." });
  res.json({ id: user.id, email: user.email, credits: user.credits });
});

// ── CREDIT PACKS ──────────────────────────────────────────────────────────────
const PACKS = [
  { id: "starter",  label: "Starter",  credits: 100,  price_cents: 300,  popular: false },
  { id: "standard", label: "Standard", credits: 350,  price_cents: 800,  popular: true  },
  { id: "pro",      label: "Pro",      credits: 1000, price_cents: 1800, popular: false },
];

app.get("/api/credits/packs", (_req, res) => res.json(PACKS));

app.post("/api/credits/checkout", auth, async (req, res) => {
  if (!stripe) return res.status(503).json({ error: "Paiements non configurés (clé Stripe manquante)." });

  const pack = PACKS.find(p => p.id === req.body.packId);
  if (!pack) return res.status(400).json({ error: "Pack invalide." });

  try {
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [{
        price_data: {
          currency: "usd",
          product_data: { name: `HumanizerAI — Pack ${pack.label}`, description: `${pack.credits} crédits` },
          unit_amount: pack.price_cents,
        },
        quantity: 1,
      }],
      mode: "payment",
      success_url: `${process.env.BASE_URL || "http://localhost:3000"}/?success=1&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url:  `${process.env.BASE_URL || "http://localhost:3000"}/#pricing`,
      metadata: { user_id: String(req.user.id), pack_id: pack.id, credits: String(pack.credits) },
    });

    db.purchases.insert(req.user.id, session.id, pack.credits, pack.price_cents);
    res.json({ url: session.url });
  } catch (err) {
    console.error("Stripe error:", err.message);
    res.status(500).json({ error: "Erreur lors de la création du paiement." });
  }
});

app.get("/api/credits/verify/:sessionId", auth, async (req, res) => {
  if (!stripe) return res.status(503).json({ error: "Stripe non configuré." });

  const purchase = db.purchases.findBySession(req.params.sessionId, req.user.id);
  if (!purchase) return res.status(404).json({ error: "Session introuvable." });
  if (purchase.status === "completed") {
    const u = db.users.findById(req.user.id);
    return res.json({ already: true, credits: u.credits });
  }

  try {
    const session = await stripe.checkout.sessions.retrieve(req.params.sessionId);
    if (session.payment_status !== "paid") return res.status(400).json({ error: "Paiement non complété." });

    db.users.addCredits(req.user.id, purchase.credits);
    db.purchases.complete(purchase.id);

    const u = db.users.findById(req.user.id);
    res.json({ success: true, credits: u.credits, added: purchase.credits });
  } catch (err) {
    console.error("Verify error:", err.message);
    res.status(500).json({ error: "Erreur de vérification." });
  }
});

app.post("/api/credits/webhook", (req, res) => {
  if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET) return res.sendStatus(200);
  try {
    const event = stripe.webhooks.constructEvent(req.body, req.headers["stripe-signature"], process.env.STRIPE_WEBHOOK_SECRET);
    if (event.type === "checkout.session.completed") {
      const purchase = db.purchases.findBySessionAny(event.data.object.id);
      if (purchase && purchase.status !== "completed") {
        db.users.addCredits(purchase.user_id, purchase.credits);
        db.purchases.complete(purchase.id);
      }
    }
    res.sendStatus(200);
  } catch (err) {
    console.error("Webhook error:", err.message);
    res.sendStatus(400);
  }
});

// ── HUMANIZE ──────────────────────────────────────────────────────────────────
const MODES = {
  standard: "Rewrite this text naturally and clearly, keeping the same meaning but with a human, conversational touch. Vary sentence length.",
  fluency:  "Rewrite this text to flow naturally and smoothly, like a fluent native speaker. Fix awkward phrasing.",
  formal:   "Rewrite this text in a professional and formal tone, like a business executive or academic.",
  simple:   "Rewrite using simple everyday language. Short sentences. Easy words. Like explaining to a friend.",
  creative: "Rewrite with personality and flair. Add a creative spark and distinctive voice.",
  academic: "Rewrite in an academic style with precise language and scholarly phrasing.",
};
const COST_HUMANIZE = 5;
const COST_DETECT   = 3;

app.post("/api/humanize", auth, async (req, res) => {
  const { text, mode = "standard" } = req.body || {};
  if (!text?.trim() || text.length < 10) return res.status(400).json({ error: "Texte trop court." });

  const user = db.users.findById(req.user.id);
  if (user.credits < COST_HUMANIZE) {
    return res.status(402).json({ error: `Crédits insuffisants (${COST_HUMANIZE} requis).`, code: "LOW_CREDITS" });
  }

  try {
    const msg = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 2048,
      messages: [{
        role: "user",
        content: `${MODES[mode] || MODES.standard}\n\nRULES: Output ONLY the rewritten text. No preamble. Keep same length. Sound genuinely human.\n\nText:\n"""\n${text}\n"""`,
      }],
    });

    db.users.deductCredits(req.user.id, COST_HUMANIZE);
    db.usage_log.insert(req.user.id, "humanize", COST_HUMANIZE);

    const updated = db.users.findById(req.user.id);
    res.json({ result: msg.content[0].text.trim(), credits: updated.credits });
  } catch (err) {
    console.error("Humanize error:", err.message);
    res.status(500).json({ error: "Erreur lors de l'humanisation." });
  }
});

// ── DETECT ────────────────────────────────────────────────────────────────────
app.post("/api/detect", auth, async (req, res) => {
  const { text } = req.body || {};
  if (!text?.trim() || text.length < 20) return res.status(400).json({ error: "Texte trop court (min. 20 caractères)." });

  const user = db.users.findById(req.user.id);
  if (user.credits < COST_DETECT) {
    return res.status(402).json({ error: `Crédits insuffisants (${COST_DETECT} requis).`, code: "LOW_CREDITS" });
  }

  try {
    const msg = await anthropic.messages.create({
      model: "claude-haiku-4-5-20251001",
      max_tokens: 1024,
      messages: [{
        role: "user",
        content: `You are an expert AI text detector. Analyze the text and return ONLY a valid JSON object (no markdown):\n{\n  "score": <integer 0-100, where 0=definitely human, 100=definitely AI>,\n  "verdict": "<Très probablement humain|Probablement humain|Incertain|Probablement IA|Très probablement IA>",\n  "reasons": [<3-5 short strings>],\n  "highlights": [<2-4 exact short phrases from the text>]\n}\n\nText:\n"""\n${text}\n"""`,
      }],
    });

    db.users.deductCredits(req.user.id, COST_DETECT);
    db.usage_log.insert(req.user.id, "detect", COST_DETECT);

    const updated = db.users.findById(req.user.id);
    const raw = msg.content[0].text.trim();
    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) throw new Error("Invalid JSON from model.");
    const result = JSON.parse(jsonMatch[0]);
    res.json({ ...result, credits: updated.credits });
  } catch (err) {
    console.error("Detect error:", err.message);
    res.status(500).json({ error: "Erreur lors de la détection." });
  }
});

app.get("/api/health", (_req, res) => res.json({ status: "ok" }));

app.listen(PORT, () => console.log(`\n🚀  HumanizerAI → http://localhost:${PORT}\n`));
