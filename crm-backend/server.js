/**
 * Lead CRM + Accounting - Backend (single file)
 * Stack: Node.js + Express, data stored in db.json (no database setup needed)
 *
 * Setup:
 *   npm init -y
 *   npm install express cors
 *   node server.js        -> http://localhost:5000
 *
 * ACCOUNTING FEATURES
 *  - Chart of Accounts (assets, liabilities, equity, income, expenses) with opening balances
 *  - Credit Voucher (money received), Debit Voucher (money paid), Journal Voucher (any entry)
 *  - Auto voucher numbers: CV-0001, DV-0001, JV-0001
 *  - View / Edit / Delete vouchers, search + filters (type, date range, account)
 *  - Ledger per account (cash book / bank book = ledger of Cash / Bank account)
 *  - Day book (vouchers list filtered to one date)
 *  - Trial Balance, Income Statement (Profit & Loss), Balance Sheet
 *  - Leads connect automatically: closed deal = sales invoice (Receivable),
 *    lead payment = receipt (Cash/Bank). These show as read-only system vouchers.
 *
 * LOGIN SYSTEM (no extra packages needed)
 *  - First run: create the admin account from the login screen (POST /api/auth/setup)
 *  - Login returns a signed token (7 days). Every other /api route needs:
 *        Authorization: Bearer <token>
 *  - Roles: admin = everything (Accounts, team members) | staff = Leads only
 *  - Passwords are hashed with scrypt; login is rate-limited (5 wrong tries = 15 min lock)
 *  - Optional: set JWT_SECRET in env (otherwise a secret is generated and kept in db.json)
 */

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 5000;
const DB_FILE = path.join(__dirname, 'db.json');

app.use(cors());
app.use(express.json());

/* ------------------------------ Basic helpers ------------------------------ */

const uid = () => crypto.randomUUID();
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;
const nowISO = () => new Date().toISOString();

function ymd(d) {
  const x = new Date(d);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
}
const isYMD = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

// Wrap routes so thrown validation errors become a clean 400 response
const wrap = (fn) => (req, res) => {
  try {
    fn(req, res);
  } catch (e) {
    res.status(400).json({ error: e.message || 'Something went wrong' });
  }
};

/* ----------------------------- Default accounts ---------------------------- */

const DEFAULT_ACCOUNTS = [
  ['acc-cash', '1001', 'Cash in Hand', 'asset', true],
  ['acc-bank', '1002', 'Bank Account', 'asset', true],
  ['acc-ar', '1100', 'Accounts Receivable', 'asset', true],
  ['acc-ap', '2001', 'Accounts Payable', 'liability', true],
  ['acc-capital', '3001', "Owner's Capital", 'equity', true],
  ['acc-drawings', '3002', "Owner's Drawings", 'equity', false],
  ['acc-sales', '4001', 'Service Income', 'income', true],
  ['acc-otherinc', '4002', 'Other Income', 'income', true],
  ['acc-exp-salary', '5001', 'Salary', 'expense', false],
  ['acc-exp-rent', '5002', 'Rent', 'expense', false],
  ['acc-exp-utilities', '5003', 'Utilities', 'expense', false],
  ['acc-exp-internet', '5004', 'Internet', 'expense', false],
  ['acc-exp-marketing', '5005', 'Marketing', 'expense', false],
  ['acc-exp-software', '5006', 'Software', 'expense', false],
  ['acc-exp-transport', '5007', 'Transport', 'expense', false],
  ['acc-exp-food', '5008', 'Food', 'expense', false],
  ['acc-exp-office', '5009', 'Office', 'expense', false],
  ['acc-exp-general', '5010', 'General Expense', 'expense', false],
];

const ACCOUNT_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];
const TYPE_PREFIX = { asset: 1, liability: 2, equity: 3, income: 4, expense: 5 };
const VOUCHER_PREFIX = { credit: 'CV', debit: 'DV', journal: 'JV' };
const VOUCHER_LABEL = {
  credit: 'Credit Voucher',
  debit: 'Debit Voucher',
  journal: 'Journal Voucher',
  sale: 'Sales Invoice',
};

// asset + expense accounts increase with DEBIT; the rest increase with CREDIT
const isDebitNature = (type) => type === 'asset' || type === 'expense';

function nextCode(db, type) {
  const base = TYPE_PREFIX[type] * 1000;
  const codes = db.accounts
    .filter((a) => a.type === type)
    .map((a) => Number(a.code))
    .filter((n) => Number.isFinite(n));
  return String(codes.length ? Math.max(...codes) + 1 : base + 1);
}

function createAccount(db, { name, type, code, opening }) {
  const acc = {
    id: uid(),
    code: code ? String(code) : nextCode(db, type),
    name: String(name).trim(),
    type,
    opening: type === 'income' || type === 'expense' ? 0 : r2(num(opening)),
    system: false,
  };
  db.accounts.push(acc);
  return acc;
}

/* ------------------------------ Tiny database ------------------------------ */

function saveDB(db) {
  fs.writeFileSync(DB_FILE, JSON.stringify(db, null, 2));
}

function loadDB() {
  let db = {};
  if (fs.existsSync(DB_FILE)) db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  let changed = false;

  if (!db.leads) { db.leads = []; changed = true; }
  if (!db.vouchers) { db.vouchers = []; changed = true; }
  if (!db.counters) { db.counters = { credit: 0, debit: 0, journal: 0 }; changed = true; }
  if (!db.users) { db.users = []; changed = true; }
  if (!db.secret) { db.secret = crypto.randomBytes(32).toString('hex'); changed = true; }
  if (!db.accounts) {
    db.accounts = DEFAULT_ACCOUNTS.map(([id, code, name, type, system]) => ({
      id, code, name, type, opening: 0, system,
    }));
    changed = true;
  }

  // Migrate old simple "entries" (from the first version) into vouchers
  if (Array.isArray(db.entries)) {
    db.entries.forEach((e) => {
      const isIncome = e.type === 'income';
      let acc;
      if (isIncome) {
        acc = db.accounts.find((a) => a.id === 'acc-otherinc');
      } else {
        const name = String(e.category || 'General').trim();
        acc =
          name.toLowerCase() === 'general'
            ? db.accounts.find((a) => a.id === 'acc-exp-general')
            : db.accounts.find((a) => a.type === 'expense' && a.name.toLowerCase() === name.toLowerCase()) ||
              createAccount(db, { name, type: 'expense' });
      }
      const amount = r2(num(e.amount));
      if (amount <= 0) return;
      const type = isIncome ? 'credit' : 'debit';
      db.counters[type] += 1;
      db.vouchers.push({
        id: uid(),
        voucherNo: `${VOUCHER_PREFIX[type]}-${String(db.counters[type]).padStart(4, '0')}`,
        type,
        date: ymd(e.date || nowISO()),
        party: '',
        reference: '',
        narration: e.title + (e.note ? ` - ${e.note}` : ''),
        cashAccountId: 'acc-cash',
        lines: isIncome
          ? [
              { accountId: 'acc-cash', debit: amount, credit: 0, narration: e.title },
              { accountId: acc.id, debit: 0, credit: amount, narration: e.title },
            ]
          : [
              { accountId: acc.id, debit: amount, credit: 0, narration: e.title },
              { accountId: 'acc-cash', debit: 0, credit: amount, narration: e.title },
            ],
        createdAt: nowISO(),
        updatedAt: nowISO(),
      });
    });
    delete db.entries;
    changed = true;
  }

  if (changed) saveDB(db);
  return db;
}

/* ------------------------- Lead follow-up helper logic --------------------- */

function startOfDay(d) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

/**
 * Follow-up day counter. Day 1 = day lead was added. Sunday is skipped.
 * Lead added Monday: Mon=1, Tue=2 ... Sat=6, next Mon=7 ...
 */
function followUpDay(createdAt, today = new Date()) {
  const cur = startOfDay(createdAt);
  const end = startOfDay(today);
  let day = 0;
  while (cur <= end) {
    if (cur.getDay() !== 0) day++;
    cur.setDate(cur.getDate() + 1);
  }
  return Math.max(day, 1);
}

function sameDay(a, b) {
  return startOfDay(a).getTime() === startOfDay(b).getTime();
}

function decorate(lead) {
  const total = lead.services.reduce((s, x) => s + num(x.price), 0);
  const paid = lead.payments.reduce((s, p) => s + num(p.amount), 0);
  const today = new Date();
  return {
    ...lead,
    totalAmount: total,
    paid,
    pending: Math.max(total - paid, 0),
    followUpDay: followUpDay(lead.createdAt, today),
    followedUpToday: lead.followUps.some((f) => sameDay(f.date, today)),
    isSunday: today.getDay() === 0,
  };
}

const findLead = (db, id) => db.leads.find((l) => l.id === id);

/* =========================================================================== */
/*                               AUTHENTICATION                                */
/* =========================================================================== */

const TOKEN_TTL = 7 * 24 * 60 * 60; // seconds

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  try {
    const [salt, hash] = String(stored).split(':');
    const test = crypto.scryptSync(String(password), salt, 64);
    const known = Buffer.from(hash, 'hex');
    return known.length === test.length && crypto.timingSafeEqual(known, test);
  } catch {
    return false;
  }
}

const tokenSecret = (db) => process.env.JWT_SECRET || db.secret;

function signToken(payload, secret) {
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = enc({ alg: 'HS256', typ: 'JWT' });
  const body = enc({ ...payload, exp: Math.floor(Date.now() / 1000) + TOKEN_TTL });
  const sig = crypto.createHmac('sha256', secret).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

function verifyToken(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) return null;
  const expected = crypto.createHmac('sha256', secret).update(`${parts[0]}.${parts[1]}`).digest('base64url');
  const a = Buffer.from(parts[2]);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString());
    if (!payload.exp || payload.exp < Date.now() / 1000) return null;
    return payload;
  } catch {
    return null;
  }
}

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, createdAt: u.createdAt });

function validateUserInput({ name, email, password }) {
  if (!name || !String(name).trim()) throw new Error('Name is required');
  if (!email || !/^\S+@\S+\.\S+$/.test(String(email).trim())) throw new Error('Enter a valid email address');
  if (!password || String(password).length < 6) throw new Error('Password must be at least 6 characters');
}

// Login throttle: 5 wrong attempts => locked for 15 minutes (per IP + email)
const loginFails = new Map();
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

// ---- Public routes (no token needed) ----

app.get('/api/auth/status', (req, res) => {
  res.json({ hasUsers: loadDB().users.length > 0 });
});

// First-run only: create the admin account
app.post('/api/auth/setup', wrap((req, res) => {
  const db = loadDB();
  if (db.users.length) return res.status(403).json({ error: 'Setup is already done. Please log in.' });
  validateUserInput(req.body);
  const user = {
    id: uid(),
    name: String(req.body.name).trim(),
    email: String(req.body.email).trim().toLowerCase(),
    passwordHash: hashPassword(req.body.password),
    role: 'admin',
    createdAt: nowISO(),
  };
  db.users.push(user);
  saveDB(db);
  res.status(201).json({ token: signToken({ sub: user.id }, tokenSecret(db)), user: publicUser(user) });
}));

app.post('/api/auth/login', wrap((req, res) => {
  const db = loadDB();
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  const key = `${req.ip}|${email}`;

  const entry = loginFails.get(key);
  if (entry && entry.until > Date.now()) {
    const mins = Math.ceil((entry.until - Date.now()) / 60000);
    return res.status(429).json({ error: `Too many wrong attempts. Try again in ${mins} minute(s).` });
  }

  const user = db.users.find((u) => u.email === email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    const lockExpired = entry && entry.until && entry.until <= Date.now();
    const count = (lockExpired ? 0 : entry?.count || 0) + 1;
    loginFails.set(key, { count, until: count >= MAX_FAILS ? Date.now() + LOCK_MS : 0 });
    return res.status(401).json({ error: 'Invalid email or password' });
  }

  loginFails.delete(key);
  res.json({ token: signToken({ sub: user.id }, tokenSecret(db)), user: publicUser(user) });
}));

// ---- Everything below this line needs a valid token ----

app.use('/api', (req, res, next) => {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  const db = loadDB();
  const payload = verifyToken(token, tokenSecret(db));
  const user = payload && db.users.find((u) => u.id === payload.sub);
  if (!user) return res.status(401).json({ error: 'Please log in again' });
  req.user = publicUser(user);
  next();
});

const requireAdmin = (req, res, next) =>
  req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required' });

// Accounts module is admin-only
app.use('/api/accounts', requireAdmin);

app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));

app.post('/api/auth/change-password', wrap((req, res) => {
  const db = loadDB();
  const user = db.users.find((u) => u.id === req.user.id);
  const { currentPassword, newPassword } = req.body;
  if (!verifyPassword(currentPassword || '', user.passwordHash)) throw new Error('Current password is incorrect');
  if (!newPassword || String(newPassword).length < 6) throw new Error('New password must be at least 6 characters');
  user.passwordHash = hashPassword(newPassword);
  saveDB(db);
  res.json({ success: true });
}));

// Team management (admin only)
app.get('/api/auth/users', requireAdmin, (req, res) => {
  res.json(loadDB().users.map(publicUser));
});

app.post('/api/auth/users', requireAdmin, wrap((req, res) => {
  const db = loadDB();
  validateUserInput(req.body);
  const email = String(req.body.email).trim().toLowerCase();
  if (db.users.some((u) => u.email === email)) throw new Error('A user with this email already exists');
  const user = {
    id: uid(),
    name: String(req.body.name).trim(),
    email,
    passwordHash: hashPassword(req.body.password),
    role: req.body.role === 'admin' ? 'admin' : 'staff',
    createdAt: nowISO(),
  };
  db.users.push(user);
  saveDB(db);
  res.status(201).json(publicUser(user));
}));

app.delete('/api/auth/users/:id', requireAdmin, wrap((req, res) => {
  const db = loadDB();
  if (req.params.id === req.user.id) throw new Error('You cannot delete your own account');
  const before = db.users.length;
  db.users = db.users.filter((u) => u.id !== req.params.id);
  if (db.users.length === before) return res.status(404).json({ error: 'User not found' });
  saveDB(db);
  res.json({ success: true });
}));

/* ---------------------------------- Leads ---------------------------------- */

app.get('/api/leads', (req, res) => {
  const db = loadDB();
  const { status, search } = req.query;
  let leads = db.leads;
  if (status) leads = leads.filter((l) => l.status === status);
  if (search) {
    const q = String(search).toLowerCase();
    leads = leads.filter((l) =>
      [l.name, l.phone, l.email, l.company].some((v) => (v || '').toLowerCase().includes(q))
    );
  }
  res.json(leads.map(decorate).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
});

app.get('/api/leads/:id', (req, res) => {
  const lead = findLead(loadDB(), req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(decorate(lead));
});

app.post('/api/leads', (req, res) => {
  const { name, phone, email, company, source, notes } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
  const db = loadDB();
  const lead = {
    id: uid(),
    name: String(name).trim(),
    phone: phone || '',
    email: email || '',
    company: company || '',
    source: source || '',
    notes: notes || '',
    status: 'new',
    createdAt: nowISO(),
    followUps: [],
    pitch: null,
    services: [],
    payments: [],
    closedAt: null,
    lostReason: '',
  };
  db.leads.push(lead);
  saveDB(db);
  res.status(201).json(decorate(lead));
});

app.put('/api/leads/:id', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  ['name', 'phone', 'email', 'company', 'source', 'notes'].forEach((k) => {
    if (req.body[k] !== undefined) lead[k] = req.body[k];
  });
  saveDB(db);
  res.json(decorate(lead));
});

app.delete('/api/leads/:id', (req, res) => {
  const db = loadDB();
  const before = db.leads.length;
  db.leads = db.leads.filter((l) => l.id !== req.params.id);
  if (db.leads.length === before) return res.status(404).json({ error: 'Lead not found' });
  saveDB(db);
  res.json({ success: true });
});

/* ------------------------------- Follow-ups -------------------------------- */

app.post('/api/leads/:id/followups', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const now = new Date();
  lead.followUps.push({
    id: uid(),
    date: now.toISOString(),
    day: followUpDay(lead.createdAt, now),
    note: req.body.note || '',
    outcome: req.body.outcome || 'contacted',
  });
  saveDB(db);
  res.status(201).json(decorate(lead));
});

app.delete('/api/leads/:id/followups/:fid', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.followUps = lead.followUps.filter((f) => f.id !== req.params.fid);
  saveDB(db);
  res.json(decorate(lead));
});

/* ----------------------------------- Pitch --------------------------------- */

app.post('/api/leads/:id/pitch', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.pitch = { date: nowISO(), offer: req.body.offer || '', note: req.body.note || '' };
  if (lead.status === 'new') lead.status = 'pitched';
  saveDB(db);
  res.json(decorate(lead));
});

/* ----------------------------------- Close --------------------------------- */

// body: { services: [{ name, price }], paid: 5000, accountId?: 'acc-bank' }
app.post('/api/leads/:id/close', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const services = (Array.isArray(req.body.services) ? req.body.services : []).filter(
    (s) => s.name && String(s.name).trim()
  );
  if (!services.length) return res.status(400).json({ error: 'Add at least one service' });

  services.forEach((s) =>
    lead.services.push({ id: uid(), name: String(s.name).trim(), price: num(s.price) })
  );

  const paid = num(req.body.paid);
  if (paid > 0) {
    lead.payments.push({
      id: uid(),
      date: nowISO(),
      amount: paid,
      note: req.body.note || 'Initial payment',
      accountId: db.accounts.some((a) => a.id === req.body.accountId) ? req.body.accountId : null,
    });
  }
  lead.status = 'closed';
  lead.closedAt = lead.closedAt || nowISO();
  saveDB(db);
  res.json(decorate(lead));
});

app.post('/api/leads/:id/lost', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.status = 'lost';
  lead.lostReason = req.body.reason || '';
  saveDB(db);
  res.json(decorate(lead));
});

app.post('/api/leads/:id/reopen', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.status = lead.pitch ? 'pitched' : 'new';
  lead.lostReason = '';
  saveDB(db);
  res.json(decorate(lead));
});

/* --------------------------------- Services -------------------------------- */

app.post('/api/leads/:id/services', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!req.body.name) return res.status(400).json({ error: 'Service name is required' });
  lead.services.push({ id: uid(), name: String(req.body.name).trim(), price: num(req.body.price) });
  saveDB(db);
  res.status(201).json(decorate(lead));
});

app.delete('/api/leads/:id/services/:sid', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.services = lead.services.filter((s) => s.id !== req.params.sid);
  saveDB(db);
  res.json(decorate(lead));
});

/* --------------------------------- Payments -------------------------------- */

// body: { amount, note, date, accountId? }  accountId = acc-cash (default) or acc-bank
app.post('/api/leads/:id/payments', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const amount = num(req.body.amount);
  if (amount <= 0) return res.status(400).json({ error: 'Enter a valid amount' });
  lead.payments.push({
    id: uid(),
    date: req.body.date ? new Date(req.body.date).toISOString() : nowISO(),
    amount,
    note: req.body.note || '',
    accountId: db.accounts.some((a) => a.id === req.body.accountId) ? req.body.accountId : null,
  });
  saveDB(db);
  res.status(201).json(decorate(lead));
});

app.delete('/api/leads/:id/payments/:pid', (req, res) => {
  const db = loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.payments = lead.payments.filter((p) => p.id !== req.params.pid);
  saveDB(db);
  res.json(decorate(lead));
});

/* =========================================================================== */
/*                              ACCOUNTING ENGINE                              */
/* =========================================================================== */

/**
 * System vouchers generated from leads (read-only, edit them from Leads page):
 *  - Sales invoice : Dr Accounts Receivable / Cr Service Income (one line per service)
 *  - Receipt       : Dr Cash or Bank        / Cr Accounts Receivable
 */
function leadVouchers(db) {
  const out = [];
  db.leads.forEach((lead) => {
    const short = lead.id.slice(0, 4).toUpperCase();
    const services = lead.services.filter((s) => num(s.price) > 0);
    const total = r2(services.reduce((s, x) => s + num(x.price), 0));

    if (total > 0) {
      out.push({
        id: `lead-sale:${lead.id}`,
        voucherNo: `INV-${short}`,
        type: 'sale',
        date: ymd(lead.closedAt || lead.createdAt),
        party: lead.name,
        reference: '',
        narration: `Services sold to ${lead.name}`,
        cashAccountId: null,
        system: true,
        leadId: lead.id,
        lines: [
          { accountId: 'acc-ar', debit: total, credit: 0, narration: lead.name },
          ...services.map((s) => ({ accountId: 'acc-sales', debit: 0, credit: r2(num(s.price)), narration: s.name })),
        ],
      });
    }

    lead.payments.forEach((p, i) => {
      const amount = r2(num(p.amount));
      if (amount <= 0) return;
      const accId = db.accounts.some((a) => a.id === p.accountId) ? p.accountId : 'acc-cash';
      const narr = p.note || `Payment received from ${lead.name}`;
      out.push({
        id: `lead-pay:${lead.id}:${p.id}`,
        voucherNo: `RCT-${short}-${i + 1}`,
        type: 'credit',
        date: ymd(p.date),
        party: lead.name,
        reference: '',
        narration: narr,
        cashAccountId: accId,
        system: true,
        leadId: lead.id,
        lines: [
          { accountId: accId, debit: amount, credit: 0, narration: narr },
          { accountId: 'acc-ar', debit: 0, credit: amount, narration: lead.name },
        ],
      });
    });
  });
  return out;
}

const allVouchers = (db) => [...db.vouchers, ...leadVouchers(db)];

function enrichVoucher(db, v) {
  const acc = (id) => db.accounts.find((a) => a.id === id);
  const lines = v.lines.map((l) => ({
    ...l,
    accountName: acc(l.accountId)?.name || '(deleted account)',
    accountCode: acc(l.accountId)?.code || '',
  }));
  return {
    ...v,
    lines,
    items: v.cashAccountId ? lines.filter((l) => l.accountId !== v.cashAccountId) : lines,
    amount: r2(lines.reduce((s, l) => s + l.debit, 0)),
    cashAccountName: v.cashAccountId ? acc(v.cashAccountId)?.name || '' : '',
    typeLabel: VOUCHER_LABEL[v.type] || v.type,
    editable: !v.system,
  };
}

// Every voucher line flattened as a posting
function allPostings(db) {
  const out = [];
  allVouchers(db).forEach((v) =>
    v.lines.forEach((line) => out.push({ date: v.date, voucher: v, line }))
  );
  return out;
}

const openingSigned = (a) => (isDebitNature(a.type) ? num(a.opening) : -num(a.opening)); // signed: Dr +, Cr -
const natural = (a, signedNet) => r2(isDebitNature(a.type) ? signedNet : -signedNet);
const balanceInfo = (signedNet) => ({ amount: r2(Math.abs(signedNet)), side: signedNet >= 0 ? 'Dr' : 'Cr' });

// signed (Dr - Cr) net per account. Opening balance optional. from/to are 'YYYY-MM-DD'.
function netByAccount(db, { from, to, includeOpening = true } = {}) {
  const net = {};
  db.accounts.forEach((a) => (net[a.id] = includeOpening ? openingSigned(a) : 0));
  allPostings(db).forEach(({ date, line }) => {
    if (from && date < from) return;
    if (to && date > to) return;
    if (net[line.accountId] === undefined) return;
    net[line.accountId] += num(line.debit) - num(line.credit);
  });
  return net;
}

/* ------------------------------ Voucher builder ---------------------------- */

function buildVoucher(db, body, forcedType) {
  const type = forcedType || body.type;
  if (!['credit', 'debit', 'journal'].includes(type)) throw new Error('Voucher type must be credit, debit or journal');

  const date = isYMD(body.date) ? body.date : ymd(new Date());
  const items = Array.isArray(body.items) ? body.items : [];
  const getAcc = (id) => db.accounts.find((a) => a.id === id);
  const lines = [];
  let cashAccountId = null;

  if (type === 'journal') {
    items.forEach((i) => {
      const debit = r2(num(i.debit));
      const credit = r2(num(i.credit));
      if (debit === 0 && credit === 0) return;
      if (debit < 0 || credit < 0) throw new Error('Amounts cannot be negative');
      if (debit > 0 && credit > 0) throw new Error('A journal line cannot have both debit and credit');
      if (!getAcc(i.accountId)) throw new Error('Select a valid account on every line');
      lines.push({ accountId: i.accountId, debit, credit, narration: i.narration || '' });
    });
  } else {
    const cash = getAcc(body.cashAccountId);
    if (!cash) throw new Error(type === 'credit' ? 'Select the account money was received into' : 'Select the account money was paid from');
    if (cash.type !== 'asset') throw new Error('Cash / Bank account must be an asset account');
    cashAccountId = cash.id;

    let total = 0;
    items.forEach((i) => {
      const amount = r2(num(i.amount));
      if (amount <= 0) return;
      if (!getAcc(i.accountId)) throw new Error('Select a valid account on every line');
      if (i.accountId === cash.id) throw new Error('A line account cannot be the same as the Cash/Bank account');
      total += amount;
      lines.push(
        type === 'debit'
          ? { accountId: i.accountId, debit: amount, credit: 0, narration: i.narration || '' }
          : { accountId: i.accountId, debit: 0, credit: amount, narration: i.narration || '' }
      );
    });
    if (!lines.length) throw new Error('Add at least one line with an amount');
    total = r2(total);
    const cashLine =
      type === 'debit'
        ? { accountId: cash.id, debit: 0, credit: total, narration: body.narration || '' }
        : { accountId: cash.id, debit: total, credit: 0, narration: body.narration || '' };
    if (type === 'debit') lines.push(cashLine);
    else lines.unshift(cashLine);
  }

  if (lines.length < 2) throw new Error('A voucher needs at least two lines');
  const dr = r2(lines.reduce((s, l) => s + l.debit, 0));
  const cr = r2(lines.reduce((s, l) => s + l.credit, 0));
  if (dr <= 0) throw new Error('Voucher amount must be greater than zero');
  if (dr !== cr) throw new Error(`Voucher is not balanced: Debit ${dr} vs Credit ${cr}`);

  return {
    type,
    date,
    party: body.party || '',
    reference: body.reference || '',
    narration: body.narration || '',
    cashAccountId,
    lines,
  };
}

/* ----------------------------- Chart of accounts --------------------------- */

app.get('/api/accounts/chart', wrap((req, res) => {
  const db = loadDB();
  const net = netByAccount(db);
  const used = new Set(allPostings(db).map((p) => p.line.accountId));
  res.json(
    db.accounts
      .map((a) => ({ ...a, balance: natural(a, net[a.id]), used: used.has(a.id) }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }))
  );
}));

app.post('/api/accounts/chart', wrap((req, res) => {
  const db = loadDB();
  const { name, type, code, opening } = req.body;
  if (!name || !String(name).trim()) throw new Error('Account name is required');
  if (!ACCOUNT_TYPES.includes(type)) throw new Error('Type must be: ' + ACCOUNT_TYPES.join(', '));
  if (code && db.accounts.some((a) => a.code === String(code))) throw new Error('This account code already exists');
  if (db.accounts.some((a) => a.name.toLowerCase() === String(name).trim().toLowerCase()))
    throw new Error('An account with this name already exists');
  const acc = createAccount(db, { name, type, code, opening });
  saveDB(db);
  res.status(201).json(acc);
}));

app.put('/api/accounts/chart/:id', wrap((req, res) => {
  const db = loadDB();
  const acc = db.accounts.find((a) => a.id === req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  const { name, code, opening } = req.body;
  if (name !== undefined) {
    if (!String(name).trim()) throw new Error('Account name is required');
    if (db.accounts.some((a) => a.id !== acc.id && a.name.toLowerCase() === String(name).trim().toLowerCase()))
      throw new Error('An account with this name already exists');
    acc.name = String(name).trim();
  }
  if (code !== undefined && String(code) !== acc.code) {
    if (db.accounts.some((a) => a.id !== acc.id && a.code === String(code))) throw new Error('This account code already exists');
    acc.code = String(code);
  }
  if (opening !== undefined && acc.type !== 'income' && acc.type !== 'expense') acc.opening = r2(num(opening));
  saveDB(db);
  res.json(acc);
}));

app.delete('/api/accounts/chart/:id', wrap((req, res) => {
  const db = loadDB();
  const acc = db.accounts.find((a) => a.id === req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  if (acc.system) throw new Error('System accounts cannot be deleted');
  if (allPostings(db).some((p) => p.line.accountId === acc.id))
    throw new Error('This account has transactions. Delete or change those vouchers first.');
  db.accounts = db.accounts.filter((a) => a.id !== acc.id);
  saveDB(db);
  res.json({ success: true });
}));

/* --------------------------------- Vouchers -------------------------------- */

// List: ?type=credit|debit|journal|sale &from=YYYY-MM-DD &to=YYYY-MM-DD &accountId= &search=
// Day book = same list with from=to=<date>
app.get('/api/accounts/vouchers', wrap((req, res) => {
  const db = loadDB();
  const { type, from, to, accountId, search } = req.query;
  let list = allVouchers(db);
  if (type) list = list.filter((v) => v.type === type);
  if (from) list = list.filter((v) => v.date >= from);
  if (to) list = list.filter((v) => v.date <= to);
  if (accountId) list = list.filter((v) => v.lines.some((l) => l.accountId === accountId));
  if (search) {
    const q = String(search).toLowerCase();
    list = list.filter((v) =>
      [v.voucherNo, v.party, v.narration, v.reference].some((x) => (x || '').toLowerCase().includes(q))
    );
  }
  const out = list
    .map((v) => enrichVoucher(db, v))
    .sort((a, b) => (a.date === b.date ? b.voucherNo.localeCompare(a.voucherNo) : b.date.localeCompare(a.date)));
  res.json({
    vouchers: out,
    count: out.length,
    totalAmount: r2(out.reduce((s, v) => s + v.amount, 0)),
  });
}));

// View one voucher (full lines with account names)
app.get('/api/accounts/vouchers/:id', wrap((req, res) => {
  const db = loadDB();
  const v = allVouchers(db).find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Voucher not found' });
  res.json(enrichVoucher(db, v));
}));

/**
 * Create voucher.
 * Credit (receipt) / Debit (payment):
 *   { type:'credit'|'debit', date, party, reference, narration, cashAccountId:'acc-cash',
 *     items:[{ accountId, amount, narration }] }
 * Journal:
 *   { type:'journal', date, narration, items:[{ accountId, debit, credit, narration }] }
 */
app.post('/api/accounts/vouchers', wrap((req, res) => {
  const db = loadDB();
  const data = buildVoucher(db, req.body);
  db.counters[data.type] = (db.counters[data.type] || 0) + 1;
  const v = {
    id: uid(),
    voucherNo: `${VOUCHER_PREFIX[data.type]}-${String(db.counters[data.type]).padStart(4, '0')}`,
    ...data,
    createdAt: nowISO(),
    updatedAt: nowISO(),
  };
  db.vouchers.push(v);
  saveDB(db);
  res.status(201).json(enrichVoucher(db, v));
}));

// Edit voucher (type and voucher number stay the same)
app.put('/api/accounts/vouchers/:id', wrap((req, res) => {
  const db = loadDB();
  if (req.params.id.startsWith('lead-'))
    throw new Error('This voucher is generated from a lead. Edit it from the Leads page.');
  const v = db.vouchers.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Voucher not found' });
  const data = buildVoucher(db, req.body, v.type);
  Object.assign(v, data, { updatedAt: nowISO() });
  saveDB(db);
  res.json(enrichVoucher(db, v));
}));

app.delete('/api/accounts/vouchers/:id', wrap((req, res) => {
  const db = loadDB();
  if (req.params.id.startsWith('lead-'))
    throw new Error('This voucher is generated from a lead. Remove the service/payment from the Leads page.');
  const before = db.vouchers.length;
  db.vouchers = db.vouchers.filter((v) => v.id !== req.params.id);
  if (db.vouchers.length === before) return res.status(404).json({ error: 'Voucher not found' });
  saveDB(db);
  res.json({ success: true });
}));

/* ---------------------------------- Ledger --------------------------------- */
// Cash book = ledger of "Cash in Hand", Bank book = ledger of "Bank Account"

app.get('/api/accounts/ledger/:accountId', wrap((req, res) => {
  const db = loadDB();
  const acc = db.accounts.find((a) => a.id === req.params.accountId);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  const { from, to } = req.query;

  let running = openingSigned(acc);
  const posts = allPostings(db)
    .filter((p) => p.line.accountId === acc.id)
    .sort((a, b) =>
      a.date === b.date ? a.voucher.voucherNo.localeCompare(b.voucher.voucherNo) : a.date.localeCompare(b.date)
    );

  if (from) posts.filter((p) => p.date < from).forEach((p) => (running += num(p.line.debit) - num(p.line.credit)));
  const opening = balanceInfo(running);

  const rows = [];
  let totalDebit = 0;
  let totalCredit = 0;
  posts.forEach((p) => {
    if (from && p.date < from) return;
    if (to && p.date > to) return;
    const debit = num(p.line.debit);
    const credit = num(p.line.credit);
    running += debit - credit;
    totalDebit += debit;
    totalCredit += credit;
    rows.push({
      date: p.date,
      voucherId: p.voucher.id,
      voucherNo: p.voucher.voucherNo,
      type: p.voucher.type,
      system: !!p.voucher.system,
      party: p.voucher.party,
      narration: p.line.narration || p.voucher.narration,
      debit,
      credit,
      ...(() => {
        const b = balanceInfo(running);
        return { balance: b.amount, side: b.side };
      })(),
    });
  });

  res.json({
    account: acc,
    from: from || null,
    to: to || null,
    opening,
    rows,
    totalDebit: r2(totalDebit),
    totalCredit: r2(totalCredit),
    closing: balanceInfo(running),
  });
}));

/* ------------------------------ Financial reports -------------------------- */

app.get('/api/accounts/trial-balance', wrap((req, res) => {
  const db = loadDB();
  const asOf = isYMD(req.query.asOf) ? req.query.asOf : ymd(new Date());
  const net = netByAccount(db, { to: asOf });
  const rows = db.accounts
    .map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      debit: net[a.id] > 0 ? r2(net[a.id]) : 0,
      credit: net[a.id] < 0 ? r2(-net[a.id]) : 0,
    }))
    .filter((r) => r.debit || r.credit)
    .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  const totalDebit = r2(rows.reduce((s, r) => s + r.debit, 0));
  const totalCredit = r2(rows.reduce((s, r) => s + r.credit, 0));
  res.json({ asOf, rows, totalDebit, totalCredit, balanced: totalDebit === totalCredit, difference: r2(totalDebit - totalCredit) });
}));

app.get('/api/accounts/income-statement', wrap((req, res) => {
  const db = loadDB();
  const to = isYMD(req.query.to) ? req.query.to : ymd(new Date());
  const from = isYMD(req.query.from) ? req.query.from : to.slice(0, 8) + '01'; // default: this month
  const net = netByAccount(db, { from, to, includeOpening: false });
  const pick = (type) =>
    db.accounts
      .filter((a) => a.type === type)
      .map((a) => ({ id: a.id, code: a.code, name: a.name, amount: natural(a, net[a.id]) }))
      .filter((r) => r.amount !== 0)
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  const income = pick('income');
  const expenses = pick('expense');
  const totalIncome = r2(income.reduce((s, r) => s + r.amount, 0));
  const totalExpenses = r2(expenses.reduce((s, r) => s + r.amount, 0));
  res.json({ from, to, income, totalIncome, expenses, totalExpenses, netProfit: r2(totalIncome - totalExpenses) });
}));

app.get('/api/accounts/balance-sheet', wrap((req, res) => {
  const db = loadDB();
  const asOf = isYMD(req.query.asOf) ? req.query.asOf : ymd(new Date());
  const net = netByAccount(db, { to: asOf });
  const pick = (type) =>
    db.accounts
      .filter((a) => a.type === type)
      .map((a) => ({ id: a.id, code: a.code, name: a.name, amount: natural(a, net[a.id]) }))
      .filter((r) => r.amount !== 0)
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }));
  const assets = pick('asset');
  const liabilities = pick('liability');
  const equity = pick('equity');
  const incomeTotal = db.accounts.filter((a) => a.type === 'income').reduce((s, a) => s + natural(a, net[a.id]), 0);
  const expenseTotal = db.accounts.filter((a) => a.type === 'expense').reduce((s, a) => s + natural(a, net[a.id]), 0);
  const currentProfit = r2(incomeTotal - expenseTotal);

  const totalAssets = r2(assets.reduce((s, r) => s + r.amount, 0));
  const totalLiabilities = r2(liabilities.reduce((s, r) => s + r.amount, 0));
  const totalEquity = r2(equity.reduce((s, r) => s + r.amount, 0) + currentProfit);
  const totalLiabilitiesEquity = r2(totalLiabilities + totalEquity);

  res.json({
    asOf, assets, totalAssets, liabilities, totalLiabilities, equity, currentProfit, totalEquity,
    totalLiabilitiesEquity,
    balanced: totalAssets === totalLiabilitiesEquity,
    difference: r2(totalAssets - totalLiabilitiesEquity),
  });
}));

/* ---------------------------- Summary (dashboard) -------------------------- */

app.get('/api/accounts/summary', wrap((req, res) => {
  const db = loadDB();
  const net = netByAccount(db);
  const acc = (id) => db.accounts.find((a) => a.id === id);
  const bal = (id) => (acc(id) ? natural(acc(id), net[id]) : 0);

  const leads = db.leads.map(decorate);
  const totalSales = r2(leads.reduce((s, l) => s + l.services.filter((x) => num(x.price) > 0).reduce((a, x) => a + num(x.price), 0), 0));
  const leadReceived = r2(leads.reduce((s, l) => s + l.paid, 0));

  const incomeAccs = db.accounts.filter((a) => a.type === 'income');
  const expenseAccs = db.accounts.filter((a) => a.type === 'expense');
  const totalIncome = r2(incomeAccs.reduce((s, a) => s + natural(a, net[a.id]), 0));
  const expenses = r2(expenseAccs.reduce((s, a) => s + natural(a, net[a.id]), 0));

  const byCategory = expenseAccs
    .map((a) => ({ category: a.name, amount: natural(a, net[a.id]) }))
    .filter((c) => c.amount > 0);

  const typeOf = {};
  db.accounts.forEach((a) => (typeOf[a.id] = a.type));
  const posts = allPostings(db);
  const monthly = [];
  const now = new Date();
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    let income = 0;
    let expense = 0;
    posts.forEach(({ date, line }) => {
      if (date.slice(0, 7) !== key) return;
      const t = typeOf[line.accountId];
      if (t === 'income') income += num(line.credit) - num(line.debit);
      if (t === 'expense') expense += num(line.debit) - num(line.credit);
    });
    monthly.push({ month: key, income: r2(income), expense: r2(expense), profit: r2(income - expense) });
  }

  res.json({
    cash: bal('acc-cash'),
    bank: bal('acc-bank'),
    receivable: bal('acc-ar'),
    payable: bal('acc-ap'),
    totalSales,
    leadReceived,
    totalPending: bal('acc-ar'),
    totalIncome,
    otherIncome: bal('acc-otherinc'),
    expenses,
    netProfit: r2(totalIncome - expenses),
    byCategory,
    monthly,
    voucherCount: db.vouchers.length,
  });
}));

/* -------------------------------- Dashboard -------------------------------- */

app.get('/api/dashboard', (req, res) => {
  const leads = loadDB().leads.map(decorate);
  const today = new Date();
  res.json({
    isSunday: today.getDay() === 0,
    counts: {
      total: leads.length,
      new: leads.filter((l) => l.status === 'new').length,
      pitched: leads.filter((l) => l.status === 'pitched').length,
      closed: leads.filter((l) => l.status === 'closed').length,
      lost: leads.filter((l) => l.status === 'lost').length,
    },
    dueToday: leads
      .filter((l) => (l.status === 'new' || l.status === 'pitched') && !l.followedUpToday)
      .map((l) => ({ id: l.id, name: l.name, phone: l.phone, status: l.status, followUpDay: l.followUpDay })),
  });
});

app.get('/', (req, res) => res.send('Lead CRM + Accounting API is running'));

app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));