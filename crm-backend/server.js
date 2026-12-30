/**
 * Delta Tech Bridge Lead CRM + Accounting - Backend (MongoDB + security hardening)
 *
 * Local run:  npm install  ->  create .env (see .env.example)  ->  npm start
 * Old data:    npm run migrate   (db.json -> MongoDB)
 *
 * NOTE: writes are queued inside this process, so run only ONE server instance.
 */

require('dotenv').config();
process.env.TZ = process.env.TZ || 'Asia/Karachi'; // follow-up days / voucher dates

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const { MongoClient } = require('mongodb');
const crypto = require('crypto');

const { MONGODB_URI, JWT_SECRET, CLIENT_URL } = process.env;
if (!MONGODB_URI) throw new Error('MONGODB_URI is missing');
if (!JWT_SECRET || JWT_SECRET.length < 32) throw new Error('JWT_SECRET must be at least 32 characters');
if (!CLIENT_URL) throw new Error('CLIENT_URL is missing (your frontend address)');

const app = express();
const PORT = process.env.PORT || 5000;

app.set('trust proxy', 1); // real client IP behind the hosting proxy
app.use(helmet());
app.use(cors({ origin: CLIENT_URL.split(',').map((s) => s.trim().replace(/\/$/, '')) }));
app.use(
  ['/api/auth/import', '/api/leads/import', '/api/accounts/vouchers/import', '/api/accounts/chart/import'],
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }),
  express.json({ limit: '10mb' })
);
app.use(express.json({ limit: '100kb' }));
app.use((req, res, next) => {
  if (!req.body || typeof req.body !== 'object') req.body = {};
  next();
});
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 1000 }));
app.use(['/api/auth/login', '/api/auth/setup', '/api/auth/reset-data'], rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }));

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

// 'YYYY-MM' => { from, to } as YYYY-MM-DD strings (null if not a valid month)
const monthRange = (m) => (/^\d{4}-(0[1-9]|1[0-2])$/.test(m || '') ? { from: `${m}-01`, to: `${m}-31` } : null);
const inRange = (iso, r) => !r || (ymd(iso) >= r.from && ymd(iso) <= r.to);

// Changes run one at a time, so two requests cannot overwrite each other
let queue = Promise.resolve();
const inQueue = (job) => {
  const run = queue.then(job);
  queue = run.catch(() => {});
  return run;
};

// Wrap async routes: validation errors => 400, internal/database errors => 500 (no details leaked)
const wrap = (fn) => async (req, res) => {
  try {
    if (req.method === 'GET') await fn(req, res);
    else await inQueue(() => fn(req, res));
  } catch (e) {
    if (e.constructor === Error) return res.status(400).json({ error: e.message });
    console.error(e);
    res.status(500).json({ error: 'Something went wrong' });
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

/* --------------------------------- MongoDB --------------------------------- */

const client = new MongoClient(MONGODB_URI);
let mongo;
const COLLECTIONS = ['users', 'accounts', 'leads', 'vouchers'];
const toDoc = ({ id, ...rest }) => ({ _id: id, ...rest });
const fromDoc = ({ _id, ...rest }) => ({ id: _id, ...rest });

async function loadDB() {
  const db = {};
  const snapshot = {};
  await Promise.all(
    COLLECTIONS.map(async (name) => {
      db[name] = (await mongo.collection(name).find().toArray()).map(fromDoc);
      snapshot[name] = new Map(db[name].map((d) => [d.id, JSON.stringify(d)]));
    })
  );
  const counters = await mongo.collection('meta').findOne({ _id: 'counters' });
  db.counters = { credit: 0, debit: 0, journal: 0, ...counters?.values };
  Object.defineProperty(db, 'snapshot', { value: snapshot });
  return db;
}

// Keeps a copy in the database before data is deleted or replaced
const backupData = (db, user) =>
  mongo.collection('backups').insertOne({
    createdAt: nowISO(),
    by: user.email,
    leads: db.leads,
    vouchers: db.vouchers,
    accounts: db.accounts,
    counters: db.counters,
  });

// Writes only what changed since loadDB()
async function saveDB(db) {
  await mongo.collection('meta').updateOne({ _id: 'counters' }, { $set: { values: db.counters } }, { upsert: true });
  for (const name of COLLECTIONS) {
    const old = db.snapshot[name];
    const ops = [];
    const ids = new Set();
    for (const d of db[name]) {
      ids.add(d.id);
      if (old.get(d.id) !== JSON.stringify(d)) {
        ops.push({ replaceOne: { filter: { _id: d.id }, replacement: toDoc(d), upsert: true } });
      }
    }
    for (const id of old.keys()) if (!ids.has(id)) ops.unshift({ deleteOne: { filter: { _id: id } } });
    if (ops.length) await mongo.collection(name).bulkWrite(ops);
  }
}

async function initDB() {
  await client.connect();
  mongo = client.db(process.env.DB_NAME || 'leadcrm');
  await mongo.collection('users').createIndex({ email: 1 }, { unique: true });
  await mongo.collection('vouchers').createIndex({ voucherNo: 1 }, { unique: true });
  if (!(await mongo.collection('accounts').countDocuments())) {
    await mongo.collection('accounts').insertMany(
      DEFAULT_ACCOUNTS.map(([id, code, name, type, system]) => ({ _id: id, code, name, type, opening: 0, system }))
    );
  }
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

const PROJECT_STATUSES = ['accepted', 'in-process', 'complete'];

// Production project of a closed lead. Every closed lead starts as "accepted".
function projectOf(lead) {
  const p = lead.project || {};
  return {
    status: PROJECT_STATUSES.includes(p.status) ? p.status : 'accepted',
    title: p.title || lead.services.map((s) => s.name).join(', '),
    dueDate: isYMD(p.dueDate) ? p.dueDate : '',
    notes: p.notes || '',
    startedAt: p.startedAt || null,
    completedAt: p.completedAt || null,
  };
}

function decorate(lead) {
  const total = lead.services.reduce((s, x) => s + num(x.price), 0);
  const paid = lead.payments.reduce((s, p) => s + num(p.amount), 0);
  const today = new Date();
  return {
    ...lead,
    project: lead.status === 'closed' ? projectOf(lead) : null,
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

const tokenSecret = () => JWT_SECRET;
const tokenFor = (user) => signToken({ sub: user.id, v: user.tokenVersion || 0 }, tokenSecret());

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
  if (!password || String(password).length < 8) throw new Error('Password must be at least 8 characters');
}

// Login throttle: 5 wrong attempts => locked for 15 minutes (per IP + email)
const loginFails = new Map();
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

// ---- Public routes (no token needed) ----

app.get('/api/auth/status', wrap(async (req, res) => {
  res.json({ hasUsers: (await mongo.collection('users').countDocuments()) > 0 });
}));

// First-run only: create the admin account
app.post('/api/auth/setup', wrap(async (req, res) => {
  const db = await loadDB();
  if (db.users.length) return res.status(403).json({ error: 'Setup is already done. Please log in.' });
  if (process.env.ALLOW_SETUP !== 'true') return res.status(403).json({ error: 'Setup is disabled on this server' });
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
  await saveDB(db);
  res.status(201).json({ token: tokenFor(user), user: publicUser(user) });
}));

app.post('/api/auth/login', wrap(async (req, res) => {
  const db = await loadDB();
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
  res.json({ token: tokenFor(user), user: publicUser(user) });
}));

// ---- Everything below this line needs a valid token ----

app.use('/api', async (req, res, next) => {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : '';
    const payload = verifyToken(token, tokenSecret());
    const user = payload && (await mongo.collection('users').findOne({ _id: String(payload.sub) }));
    if (!user || (user.tokenVersion || 0) !== payload.v) return res.status(401).json({ error: 'Please log in again' });
    req.user = publicUser(fromDoc(user));
    next();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Something went wrong' });
  }
});

const requireAdmin = (req, res, next) =>
  req.user.role === 'admin' ? next() : res.status(403).json({ error: 'Admin access required' });

// Accounts module is admin-only
app.use('/api/accounts', requireAdmin);

app.get('/api/auth/me', (req, res) => res.json({ user: req.user }));

app.post('/api/auth/change-password', wrap(async (req, res) => {
  const db = await loadDB();
  const user = db.users.find((u) => u.id === req.user.id);
  const { currentPassword, newPassword } = req.body;
  if (!verifyPassword(currentPassword || '', user.passwordHash)) throw new Error('Current password is incorrect');
  if (!newPassword || String(newPassword).length < 8) throw new Error('New password must be at least 8 characters');
  user.passwordHash = hashPassword(newPassword);
  user.tokenVersion = (user.tokenVersion || 0) + 1; // logs out all other devices
  await saveDB(db);
  res.json({ success: true, token: tokenFor(user) });
}));

// Team management (admin only)
app.get('/api/auth/users', requireAdmin, wrap(async (req, res) => {
  res.json((await loadDB()).users.map(publicUser));
}));

app.post('/api/auth/users', requireAdmin, wrap(async (req, res) => {
  const db = await loadDB();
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
  await saveDB(db);
  res.status(201).json(publicUser(user));
}));

app.delete('/api/auth/users/:id', requireAdmin, wrap(async (req, res) => {
  const db = await loadDB();
  if (req.params.id === req.user.id) throw new Error('You cannot delete your own account');
  const before = db.users.length;
  db.users = db.users.filter((u) => u.id !== req.params.id);
  if (db.users.length === before) return res.status(404).json({ error: 'User not found' });
  await saveDB(db);
  res.json({ success: true });
}));

/* ------------------------------ Export / Import ---------------------------- */

// Admin only. Users and passwords are never part of the file.
app.get('/api/auth/export', requireAdmin, wrap(async (req, res) => {
  const { leads, vouchers, accounts, counters } = await loadDB();
  res.json({ exportedAt: nowISO(), leads, vouchers, accounts, counters });
}));

// Checks the whole file before anything is changed
function readBackup(data) {
  const bad = (msg) => {
    throw new Error(`Invalid backup file: ${msg}`);
  };
  const list = (name) => {
    const items = data?.[name];
    if (!Array.isArray(items)) bad(`"${name}" is missing`);
    const ids = new Set();
    return items.map((item) => {
      if (!item || typeof item.id !== 'string' || !item.id || ids.has(item.id)) bad(`bad or repeated id in "${name}"`);
      ids.add(item.id);
      const { _id, ...rest } = item;
      return rest;
    });
  };
  const accounts = list('accounts');
  const leads = list('leads');
  const vouchers = list('vouchers');

  const accountIds = new Set(accounts.map((a) => a.id));
  if (!['acc-cash', 'acc-bank', 'acc-ar', 'acc-sales'].every((id) => accountIds.has(id))) bad('system accounts are missing');
  if (!accounts.every((a) => typeof a.name === 'string' && ACCOUNT_TYPES.includes(a.type))) bad('wrong account');
  if (!leads.every((l) => typeof l.name === 'string' && l.createdAt && [l.services, l.payments, l.followUps].every(Array.isArray)))
    bad('wrong lead');

  const numbers = new Set();
  const counters = { credit: 0, debit: 0, journal: 0 };
  vouchers.forEach((v) => {
    if (!VOUCHER_PREFIX[v.type] || !isYMD(v.date) || typeof v.voucherNo !== 'string' || numbers.has(v.voucherNo)) bad('wrong voucher');
    numbers.add(v.voucherNo);
    if (!Array.isArray(v.lines) || !v.lines.every((l) => l && accountIds.has(l.accountId))) bad(`wrong lines in ${v.voucherNo}`);
    const dr = r2(v.lines.reduce((s, l) => s + num(l.debit), 0));
    const cr = r2(v.lines.reduce((s, l) => s + num(l.credit), 0));
    if (dr !== cr) bad(`${v.voucherNo} is not balanced`);
    counters[v.type] = Math.max(counters[v.type], num(v.voucherNo.split('-')[1]), num(data.counters?.[v.type]));
  });
  return { accounts, leads, vouchers, counters };
}

// Admin only. Replaces leads, vouchers and accounts with the file. Users stay.
app.post('/api/auth/import', requireAdmin, wrap(async (req, res) => {
  const db = await loadDB();
  const user = db.users.find((u) => u.id === req.user.id);
  if (!verifyPassword(req.body.password || '', user.passwordHash)) throw new Error('Password is incorrect');
  const incoming = readBackup(req.body.data);
  await backupData(db, user);
  Object.assign(db, incoming);
  await saveDB(db);
  res.json({ success: true, leads: db.leads.length, vouchers: db.vouchers.length });
}));

/* ------------------------------- Reset data -------------------------------- */

// Admin only. Clears leads, vouchers and opening balances. Users and accounts stay.
app.post('/api/auth/reset-data', requireAdmin, wrap(async (req, res) => {
  const db = await loadDB();
  const user = db.users.find((u) => u.id === req.user.id);
  if (!verifyPassword(req.body.password || '', user.passwordHash)) throw new Error('Password is incorrect');
  if (req.body.confirm !== 'RESET') throw new Error('Type RESET to confirm');
  await backupData(db, user);
  db.leads = [];
  db.vouchers = [];
  db.accounts.forEach((a) => (a.opening = 0));
  db.counters = { credit: 0, debit: 0, journal: 0 };
  await saveDB(db);
  res.json({ success: true });
}));

/* --------------------- Closed client / project helpers --------------------- */

// 2026-02-31 passes the YYYY-MM-DD pattern but is not a real day
const validDay = (v) => isYMD(v) && ymd(`${v}T12:00:00`) === v;

// "Rs 50,000" / "50000" / "" -> number (NaN when it is not a number)
function amountOf(v) {
  const t = String(v ?? '').replace(/rs\.?|pkr|,|\s/gi, '');
  if (t === '') return 0;
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : NaN;
}

// Turns a new lead into a closed client: services, first payment and project details
// deal: { services: [{ name, price }], paid, accountId, project: { status, dueDate, title, notes } }
function makeClient(lead, deal, when = nowISO()) {
  const services = (Array.isArray(deal.services) ? deal.services : []).filter((x) => x?.name && String(x.name).trim());
  if (!services.length) throw new Error('Add at least one service');
  services.forEach((x) => lead.services.push({ id: uid(), name: text(x.name), price: Math.max(num(x.price), 0) }));

  const total = lead.services.reduce((a, x) => a + num(x.price), 0);
  const paid = num(deal.paid);
  if (paid < 0) throw new Error('Paid amount cannot be negative');
  if (total > 0 && paid > total) throw new Error('Paid amount is more than the total');
  if (paid > 0) {
    lead.payments.push({
      id: uid(),
      date: when,
      amount: paid,
      note: 'Initial payment',
      accountId: ['acc-cash', 'acc-bank'].includes(deal.accountId) ? deal.accountId : null,
    });
  }

  lead.status = 'closed';
  lead.closedAt = when;

  const p = deal.project || {};
  if (p.status && !PROJECT_STATUSES.includes(p.status)) throw new Error('Project status must be accepted, in-process or complete');
  if (p.dueDate && !validDay(p.dueDate)) throw new Error('Enter a valid due date');
  const status = PROJECT_STATUSES.includes(p.status) ? p.status : 'accepted';
  lead.project = {
    status,
    title: text(p.title, 200),
    dueDate: p.dueDate || '',
    notes: text(p.notes, 2000),
    startedAt: status === 'accepted' ? null : when,
    completedAt: status === 'complete' ? when : null,
  };
}

/* ---------------------------------- Leads ---------------------------------- */

app.get('/api/leads', wrap(async (req, res) => {
  const db = await loadDB();
  const { status, search, month } = req.query;
  let leads = db.leads;
  if (status) leads = leads.filter((l) => l.status === status);
  if (monthRange(month)) leads = leads.filter((l) => inRange(l.createdAt, monthRange(month)));
  if (search) {
    const q = String(search).toLowerCase();
    leads = leads.filter((l) =>
      [l.name, l.phone, l.email, l.company].some((v) => (v || '').toLowerCase().includes(q))
    );
  }
  res.json(leads.map(decorate).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt)));
}));

/* ------------------------------ Excel / CSV import ------------------------- */

const MAX_IMPORT_ROWS = 2000;

// Reads the rows sent by the app; all rows are checked first, nothing is saved if any row is wrong
function importRows(body) {
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (!rows.length) throw new Error('The file has no rows');
  if (rows.length > MAX_IMPORT_ROWS) throw new Error(`Import up to ${MAX_IMPORT_ROWS} rows at a time`);
  return rows.map((r, i) => ({ ...(r && typeof r === 'object' ? r : {}), row: Number(r?.row) || i + 2 }));
}

function failRows(errors) {
  if (!errors.length) return;
  const more = errors.length > 8 ? ` ...and ${errors.length - 8} more` : '';
  throw new Error(errors.slice(0, 8).join(' • ') + more);
}

const text = (v, max = 200) => String(v ?? '').trim().slice(0, max);
const phoneKey = (p) => {
  const d = String(p || '').replace(/\D/g, '');
  return d.length >= 7 ? d.slice(-10) : '';
};

// Words people type in the Status / Project Status columns
const LEAD_STATUS_WORDS = { new: 'new', fresh: 'new', pitched: 'pitched', pitch: 'pitched', closed: 'closed', won: 'closed', client: 'closed', lost: 'lost' };
const PROJECT_STATUS_WORDS = {
  accepted: 'accepted', accept: 'accepted', notstarted: 'accepted', todo: 'accepted',
  inprocess: 'in-process', inprogress: 'in-process', process: 'in-process', running: 'in-process', started: 'in-process', ongoing: 'in-process', wip: 'in-process',
  complete: 'complete', completed: 'complete', done: 'complete', delivered: 'complete', finished: 'complete',
};
const wordKey = (v) => text(v).toLowerCase().replace(/[^a-z]/g, '');

// "Website:50000; SEO:20000"  or  "Website; SEO" (+ Total)  or  "Website" (+ Total)
function servicesFromCell(cell, total) {
  const raw = text(cell, 1000);
  if (!raw) return [];
  let parts = raw.split(/[;|\n]+/).map((x) => x.trim()).filter(Boolean);
  if (parts.length === 1) parts = parts[0].split(/,(?!\d{3}(?:\D|$))/).map((x) => x.trim()).filter(Boolean);
  const parsed = parts.map((part) => {
    const m = part.match(/^(.*?)\s*[:=]\s*(?:rs\.?\s*)?([\d,]+(?:\.\d+)?)\s*$/i);
    return m && m[1].trim() ? { name: m[1].trim(), price: amountOf(m[2]) } : { name: part, price: null };
  });
  const priced = parsed.filter((x) => x.price !== null).length;
  if (priced && priced !== parsed.length) throw new Error('give a price for every service (Name:Price) or for none and use Total');
  if (priced) {
    const sum = parsed.reduce((a, x) => a + x.price, 0);
    if (total > 0 && r2(sum) !== r2(total)) throw new Error(`Total (${total}) does not match the service prices (${sum})`);
    return parsed;
  }
  if (parsed.length === 1) return [{ name: parsed[0].name, price: total }];
  return [{ name: parsed.map((x) => x.name).join(', '), price: total }];
}

// body: { rows: [{ row, name, phone, email, company, source, notes, date, status, services, total, paid,
//                  paidInto, projectStatus, dueDate, project, closedDate }] }
// Rows with a problem are skipped and reported; good rows are imported.
app.post('/api/leads/import', wrap(async (req, res) => {
  const rows = importRows(req.body);
  const db = await loadDB();
  const keysOf = (l) => [phoneKey(l.phone), String(l.email || '').toLowerCase()].filter(Boolean);
  const nameKey = (l) => `n:${String(l.name || '').toLowerCase()}|${String(l.company || '').toLowerCase()}`;
  const seen = new Set(db.leads.flatMap((l) => (keysOf(l).length ? keysOf(l) : [nameKey(l)])));
  const failed = [];
  const fresh = [];
  const duplicates = [];

  rows.forEach((r) => {
    try {
      const name = text(r.name);
      if (!name) throw new Error('name is required');

      const date = text(r.date);
      if (date && !validDay(date)) throw new Error(`date "${date}" is not valid (use DD/MM/YYYY)`);
      const closedDate = text(r.closedDate);
      if (closedDate && !validDay(closedDate)) throw new Error(`closed date "${closedDate}" is not valid (use DD/MM/YYYY)`);
      const dueDate = text(r.dueDate);
      if (dueDate && !validDay(dueDate)) throw new Error(`due date "${dueDate}" is not valid (use DD/MM/YYYY)`);

      const total = amountOf(r.total);
      const paid = amountOf(r.paid);
      if (Number.isNaN(total)) throw new Error(`total "${text(r.total)}" is not a number`);
      if (Number.isNaN(paid)) throw new Error(`paid "${text(r.paid)}" is not a number`);

      const explicit = text(r.status) ? LEAD_STATUS_WORDS[wordKey(r.status)] : '';
      if (text(r.status) && !explicit) throw new Error(`status "${text(r.status)}" must be New, Pitched, Closed or Lost`);
      const projStatus = text(r.projectStatus) ? PROJECT_STATUS_WORDS[wordKey(r.projectStatus)] : '';
      if (text(r.projectStatus) && !projStatus) throw new Error(`project status "${text(r.projectStatus)}" must be Accepted, In process or Complete`);

      const hasDeal = !!(text(r.services) || total > 0 || paid > 0 || projStatus || dueDate || text(r.project));
      const status = explicit || (hasDeal ? 'closed' : 'new');
      if (hasDeal && status !== 'closed') throw new Error('services / amounts / project need Status = Closed (or leave Status empty)');

      const keys = keysOf({ phone: r.phone, email: r.email });
      const dupKey = keys.length ? null : nameKey({ name, company: text(r.company) });
      if (keys.some((k) => seen.has(k)) || (dupKey && seen.has(dupKey))) {
        duplicates.push(`Row ${r.row}: ${name} already exists`);
        return;
      }

      const createdAt = date ? new Date(`${date}T09:00:00`).toISOString() : closedDate ? new Date(`${closedDate}T09:00:00`).toISOString() : nowISO();
      const lead = {
        id: uid(),
        name,
        phone: text(r.phone, 40),
        email: text(r.email),
        company: text(r.company),
        source: text(r.source),
        notes: text(r.notes, 2000),
        status: 'new',
        createdAt,
        followUps: [],
        pitch: null,
        services: [],
        payments: [],
        closedAt: null,
        lostReason: '',
      };

      if (status === 'closed') {
        let services = servicesFromCell(r.services, total);
        if (!services.length) {
          if (!(total > 0)) throw new Error('a closed client needs Services (or a Total)');
          services = [{ name: text(r.project) || 'Project', price: total }];
        }
        const when = closedDate ? new Date(`${closedDate}T12:00:00`).toISOString() : date ? new Date(`${date}T12:00:00`).toISOString() : nowISO();
        const into = wordKey(r.paidInto);
        makeClient(
          lead,
          {
            services,
            paid,
            accountId: into.includes('bank') || into.includes('easypaisa') || into.includes('jazz') ? 'acc-bank' : 'acc-cash',
            project: { status: projStatus || 'accepted', dueDate, title: text(r.project) },
          },
          when
        );
      } else if (status === 'pitched') {
        lead.status = 'pitched';
        lead.pitch = { date: createdAt, offer: '', note: 'Imported' };
      } else if (status === 'lost') {
        lead.status = 'lost';
      }

      keys.forEach((k) => seen.add(k));
      if (dupKey) seen.add(dupKey);
      fresh.push(lead);
    } catch (e) {
      if (e.constructor !== Error) throw e;
      failed.push({ row: r.row, reason: e.message });
    }
  });

  db.leads.push(...fresh);
  if (fresh.length) await saveDB(db);
  res.json({
    added: fresh.length,
    clients: fresh.filter((l) => l.status === 'closed').length,
    skipped: duplicates.length,
    skippedRows: duplicates.slice(0, 8),
    failed: failed.slice(0, 20),
    failedCount: failed.length,
  });
}));

app.get('/api/leads/:id', wrap(async (req, res) => {
  const lead = findLead(await loadDB(), req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  res.json(decorate(lead));
}));

app.post('/api/leads', wrap(async (req, res) => {
  const { name, phone, email, company, source, notes } = req.body;
  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Name is required' });
  const db = await loadDB();
  const lead = {
    id: uid(),
    name: String(name).trim(),
    phone: String(phone || ''),
    email: String(email || ''),
    company: String(company || ''),
    source: String(source || ''),
    notes: String(notes || ''),
    status: 'new',
    createdAt: nowISO(),
    followUps: [],
    pitch: null,
    services: [],
    payments: [],
    closedAt: null,
    lostReason: '',
  };
  const key = (v) => String(v || '').replace(/\D/g, '').replace(/^(0092|92|0)/, '');
  const phoneKey = key(lead.phone);
  const same = phoneKey.length >= 8 && db.leads.find((l) => key(l.phone) === phoneKey);
  if (same) return res.status(409).json({ error: `This phone number is already saved for ${same.name}` });
  // Optional: add the person straight away as a closed client with a project
  if (req.body.client && typeof req.body.client === 'object') makeClient(lead, req.body.client);
  db.leads.push(lead);
  await saveDB(db);
  res.status(201).json(decorate(lead));
}));

app.put('/api/leads/:id', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (req.body.name !== undefined && !String(req.body.name ?? '').trim()) throw new Error('Name is required');
  ['name', 'phone', 'email', 'company', 'source', 'notes'].forEach((k) => {
    if (req.body[k] !== undefined) lead[k] = String(req.body[k] ?? '');
  });
  await saveDB(db);
  res.json(decorate(lead));
}));

app.delete('/api/leads/:id', wrap(async (req, res) => {
  const db = await loadDB();
  const before = db.leads.length;
  db.leads = db.leads.filter((l) => l.id !== req.params.id);
  if (db.leads.length === before) return res.status(404).json({ error: 'Lead not found' });
  await saveDB(db);
  res.json({ success: true });
}));

/* ------------------------------- Follow-ups -------------------------------- */

app.post('/api/leads/:id/followups', wrap(async (req, res) => {
  const db = await loadDB();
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
  await saveDB(db);
  res.status(201).json(decorate(lead));
}));

app.delete('/api/leads/:id/followups/:fid', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.followUps = lead.followUps.filter((f) => f.id !== req.params.fid);
  await saveDB(db);
  res.json(decorate(lead));
}));

/* ----------------------------------- Pitch --------------------------------- */

app.post('/api/leads/:id/pitch', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.pitch = { date: nowISO(), offer: req.body.offer || '', note: req.body.note || '' };
  if (lead.status === 'new') lead.status = 'pitched';
  await saveDB(db);
  res.json(decorate(lead));
}));

/* ----------------------------------- Close --------------------------------- */

// body: { services: [{ name, price }], paid: 5000, accountId?: 'acc-bank' }
app.post('/api/leads/:id/close', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });

  const services = (Array.isArray(req.body.services) ? req.body.services : []).filter(
    (s) => s?.name && String(s.name).trim()
  );
  if (!services.length) return res.status(400).json({ error: 'Add at least one service' });

  services.forEach((s) =>
    lead.services.push({ id: uid(), name: String(s.name).trim(), price: Math.max(num(s.price), 0) })
  );

  const paid = num(req.body.paid);
  if (paid > 0) {
    lead.payments.push({
      id: uid(),
      date: nowISO(),
      amount: paid,
      note: req.body.note || 'Initial payment',
      accountId: ['acc-cash', 'acc-bank'].includes(req.body.accountId) ? req.body.accountId : null,
    });
  }
  lead.status = 'closed';
  lead.closedAt = lead.closedAt || nowISO();
  await saveDB(db);
  res.json(decorate(lead));
}));

app.post('/api/leads/:id/lost', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.status = 'lost';
  lead.lostReason = req.body.reason || '';
  await saveDB(db);
  res.json(decorate(lead));
}));

app.post('/api/leads/:id/reopen', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.status = lead.pitch ? 'pitched' : 'new';
  lead.lostReason = '';
  await saveDB(db);
  res.json(decorate(lead));
}));

/* --------------------------------- Services -------------------------------- */

app.post('/api/leads/:id/services', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!req.body.name) return res.status(400).json({ error: 'Service name is required' });
  lead.services.push({ id: uid(), name: String(req.body.name).trim(), price: Math.max(num(req.body.price), 0) });
  await saveDB(db);
  res.status(201).json(decorate(lead));
}));

app.put('/api/leads/:id/services/:sid', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const service = lead.services.find((s) => s.id === req.params.sid);
  if (!service) return res.status(404).json({ error: 'Service not found' });
  if (!String(req.body.name || '').trim()) throw new Error('Service name is required');
  service.name = String(req.body.name).trim();
  service.price = Math.max(num(req.body.price), 0);
  await saveDB(db);
  res.json(decorate(lead));
}));

// Change the date the deal was closed (the sales invoice follows this date)
app.put('/api/leads/:id/deal', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (!isYMD(req.body.closedAt)) throw new Error('Enter a valid date');
  lead.closedAt = new Date(`${req.body.closedAt}T12:00:00`).toISOString();
  await saveDB(db);
  res.json(decorate(lead));
}));

/* --------------------------------- Projects -------------------------------- */
// Production list: every closed lead is a project (accepted -> in-process -> complete)

app.get('/api/projects', wrap(async (req, res) => {
  const db = await loadDB();
  const { status, search } = req.query;
  let list = db.leads.filter((l) => l.status === 'closed').map(decorate);
  if (PROJECT_STATUSES.includes(status)) list = list.filter((l) => l.project.status === status);
  if (search) {
    const q = String(search).toLowerCase();
    list = list.filter((l) =>
      [l.name, l.company, l.phone, l.project.title].some((v) => (v || '').toLowerCase().includes(q))
    );
  }
  list.sort((a, b) => new Date(b.closedAt || b.createdAt) - new Date(a.closedAt || a.createdAt));
  res.json(list);
}));

// body: { status?, title?, dueDate?, notes? }
app.put('/api/leads/:id/project', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  if (lead.status !== 'closed') throw new Error('Only closed clients have a project');

  const cur = projectOf(lead);
  const next = { ...cur };
  if (req.body.status !== undefined) {
    if (!PROJECT_STATUSES.includes(req.body.status)) throw new Error('Status must be accepted, in-process or complete');
    next.status = req.body.status;
  }
  if (req.body.title !== undefined) next.title = text(req.body.title, 200);
  if (req.body.notes !== undefined) next.notes = text(req.body.notes, 2000);
  if (req.body.dueDate !== undefined) {
    if (req.body.dueDate && !isYMD(req.body.dueDate)) throw new Error('Enter a valid due date');
    next.dueDate = req.body.dueDate || '';
  }

  if (next.status !== cur.status) {
    if (next.status === 'in-process' && !next.startedAt) next.startedAt = nowISO();
    if (next.status === 'complete') {
      next.startedAt = next.startedAt || nowISO();
      next.completedAt = nowISO();
    } else {
      next.completedAt = null;
    }
    if (next.status === 'accepted') next.startedAt = null;
  }

  lead.project = next;
  await saveDB(db);
  res.json(decorate(lead));
}));

app.delete('/api/leads/:id/services/:sid', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.services = lead.services.filter((s) => s.id !== req.params.sid);
  await saveDB(db);
  res.json(decorate(lead));
}));

/* --------------------------------- Payments -------------------------------- */

// body: { amount, note, date, accountId? }  accountId = acc-cash (default) or acc-bank
app.post('/api/leads/:id/payments', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const amount = num(req.body.amount);
  if (amount <= 0) return res.status(400).json({ error: 'Enter a valid amount' });
  const payment = {
    id: uid(),
    date: req.body.date ? new Date(req.body.date).toISOString() : nowISO(),
    amount,
    note: String(req.body.note || ''),
    accountId: ['acc-cash', 'acc-bank'].includes(req.body.accountId) ? req.body.accountId : null,
    createdAt: nowISO(),
  };
  // Same payment sent again within a minute (double click, slow network)
  const repeat = lead.payments.some((p) => p.createdAt && Date.now() - new Date(p.createdAt) < 60000
    && p.amount === amount && p.date.slice(0, 10) === payment.date.slice(0, 10)
    && p.accountId === payment.accountId && p.note === payment.note);
  if (repeat) return res.status(409).json({ error: 'This payment was just saved. To record another identical one, wait a minute or change the note.' });
  lead.payments.push(payment);
  await saveDB(db);
  res.status(201).json(decorate(lead));
}));

app.put('/api/leads/:id/payments/:pid', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  const payment = lead.payments.find((p) => p.id === req.params.pid);
  if (!payment) return res.status(404).json({ error: 'Payment not found' });
  const amount = num(req.body.amount);
  if (amount <= 0) throw new Error('Enter a valid amount');
  payment.amount = amount;
  if (isYMD(req.body.date)) payment.date = new Date(req.body.date).toISOString();
  payment.note = String(req.body.note || '');
  payment.accountId = ['acc-cash', 'acc-bank'].includes(req.body.accountId) ? req.body.accountId : null;
  await saveDB(db);
  res.json(decorate(lead));
}));

app.delete('/api/leads/:id/payments/:pid', wrap(async (req, res) => {
  const db = await loadDB();
  const lead = findLead(db, req.params.id);
  if (!lead) return res.status(404).json({ error: 'Lead not found' });
  lead.payments = lead.payments.filter((p) => p.id !== req.params.pid);
  await saveDB(db);
  res.json(decorate(lead));
}));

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

// Accounts allowed in each voucher type (journal has no restriction)
const allowedLine = (type, a) =>
  type === 'credit'
    ? a.type !== 'expense' && a.id !== 'acc-drawings'
    : type === 'debit'
      ? a.type !== 'income' && a.id !== 'acc-capital'
      : true;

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
    if (cash.id === 'acc-ar') throw new Error('Select a Cash or Bank account');
    if (cash.type !== 'asset') throw new Error('Cash / Bank account must be an asset account');
    cashAccountId = cash.id;

    let total = 0;
    items.forEach((i) => {
      const amount = r2(num(i.amount));
      if (amount <= 0) return;
      if (!getAcc(i.accountId)) throw new Error('Select a valid account on every line');
      const line = getAcc(i.accountId);
      if (!allowedLine(type, line)) throw new Error(`"${line.name}" cannot be used in a ${type} voucher`);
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

// Finds an account by name, code, id, or the "1001 - Cash in Hand" label
function findAccount(db, value) {
  const k = String(value ?? '').trim().toLowerCase();
  if (!k) return null;
  const code = k.split(/\s+-\s+/)[0];
  return db.accounts.find((a) => a.id === k || a.code === k || a.code === code || a.name.toLowerCase() === k) || null;
}

// body: { rows: [{ row, name, type, code, opening }] }   existing names / codes are skipped
app.post('/api/accounts/chart/import', wrap(async (req, res) => {
  const rows = importRows(req.body);
  const db = await loadDB();
  const errors = [];
  const fresh = [];
  let skipped = 0;
  rows.forEach((r) => {
    const name = text(r.name);
    const type = text(r.type).toLowerCase();
    const code = text(r.code, 20);
    if (!name) return errors.push(`Row ${r.row}: account name is required`);
    if (!ACCOUNT_TYPES.includes(type)) return errors.push(`Row ${r.row}: type must be one of ${ACCOUNT_TYPES.join(', ')}`);
    const opening = text(r.opening) ? Number(String(r.opening).replace(/,/g, '')) : 0;
    if (!Number.isFinite(opening)) return errors.push(`Row ${r.row}: opening balance is not a number`);
    const exists = db.accounts.some((a) => a.name.toLowerCase() === name.toLowerCase() || (code && a.code === code));
    if (exists) return skipped++;
    fresh.push(createAccount(db, { name, type, code, opening }));
  });
  failRows(errors);
  await saveDB(db);
  res.json({ added: fresh.length, skipped });
}));

app.get('/api/accounts/chart', wrap(async (req, res) => {
  const db = await loadDB();
  const net = netByAccount(db);
  const used = new Set(allPostings(db).map((p) => p.line.accountId));
  res.json(
    db.accounts
      .map((a) => ({ ...a, balance: natural(a, net[a.id]), used: used.has(a.id) }))
      .sort((a, b) => String(a.code).localeCompare(String(b.code), undefined, { numeric: true }))
  );
}));

app.post('/api/accounts/chart', wrap(async (req, res) => {
  const db = await loadDB();
  const { name, type, code, opening } = req.body;
  if (!name || !String(name).trim()) throw new Error('Account name is required');
  if (!ACCOUNT_TYPES.includes(type)) throw new Error('Type must be: ' + ACCOUNT_TYPES.join(', '));
  if (code && db.accounts.some((a) => a.code === String(code))) throw new Error('This account code already exists');
  if (db.accounts.some((a) => a.name.toLowerCase() === String(name).trim().toLowerCase()))
    throw new Error('An account with this name already exists');
  const acc = createAccount(db, { name, type, code, opening });
  await saveDB(db);
  res.status(201).json(acc);
}));

app.put('/api/accounts/chart/:id', wrap(async (req, res) => {
  const db = await loadDB();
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
  await saveDB(db);
  res.json(acc);
}));

app.delete('/api/accounts/chart/:id', wrap(async (req, res) => {
  const db = await loadDB();
  const acc = db.accounts.find((a) => a.id === req.params.id);
  if (!acc) return res.status(404).json({ error: 'Account not found' });
  if (acc.system) throw new Error('System accounts cannot be deleted');
  if (allPostings(db).some((p) => p.line.accountId === acc.id))
    throw new Error('This account has transactions. Delete or change those vouchers first.');
  db.accounts = db.accounts.filter((a) => a.id !== acc.id);
  await saveDB(db);
  res.json({ success: true });
}));

/* --------------------------------- Vouchers -------------------------------- */

// List: ?type=credit|debit|journal|sale &from=YYYY-MM-DD &to=YYYY-MM-DD &accountId= &search=
// Day book = same list with from=to=<date>
app.get('/api/accounts/vouchers', wrap(async (req, res) => {
  const db = await loadDB();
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

// Import credit / debit vouchers, one voucher per row.
// body: { rows: [{ row, date, type, party, reference, narration, cashAccount, account, amount }] }
app.post('/api/accounts/vouchers/import', wrap(async (req, res) => {
  const rows = importRows(req.body);
  const db = await loadDB();
  const kinds = { credit: 'credit', cr: 'credit', in: 'credit', receipt: 'credit', received: 'credit', debit: 'debit', dr: 'debit', out: 'debit', payment: 'debit', paid: 'debit' };
  const errors = [];
  const built = [];

  rows.forEach((r) => {
    try {
      const type = kinds[text(r.type).toLowerCase()];
      if (!type) throw new Error('type must be Credit (money in) or Debit (money out)');
      if (!isYMD(text(r.date))) throw new Error('date is missing or not valid (use DD/MM/YYYY)');
      const cash = text(r.cashAccount) ? findAccount(db, r.cashAccount) : db.accounts.find((a) => a.id === 'acc-cash');
      if (!cash) throw new Error(`cash/bank account "${text(r.cashAccount)}" was not found`);
      const account = findAccount(db, r.account);
      if (!account) throw new Error(`account "${text(r.account)}" was not found in the Chart of Accounts`);
      const amount = Number(String(r.amount ?? '').replace(/,/g, ''));
      if (!Number.isFinite(amount) || amount <= 0) throw new Error('amount must be a number greater than zero');
      built.push(
        buildVoucher(db, {
          type,
          date: text(r.date),
          party: text(r.party),
          reference: text(r.reference),
          narration: text(r.narration, 500),
          cashAccountId: cash.id,
          items: [{ accountId: account.id, amount, narration: text(r.narration, 500) }],
        })
      );
    } catch (e) {
      if (e.constructor !== Error) throw e;
      errors.push(`Row ${r.row}: ${e.message}`);
    }
  });
  failRows(errors);

  built.forEach((data) => {
    db.counters[data.type] = (db.counters[data.type] || 0) + 1;
    db.vouchers.push({
      id: uid(),
      voucherNo: `${VOUCHER_PREFIX[data.type]}-${String(db.counters[data.type]).padStart(4, '0')}`,
      ...data,
      createdAt: nowISO(),
      updatedAt: nowISO(),
    });
  });
  await saveDB(db);
  res.json({ added: built.length });
}));

// View one voucher (full lines with account names)
app.get('/api/accounts/vouchers/:id', wrap(async (req, res) => {
  const db = await loadDB();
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
app.post('/api/accounts/vouchers', wrap(async (req, res) => {
  const db = await loadDB();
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
  await saveDB(db);
  res.status(201).json(enrichVoucher(db, v));
}));

// Edit voucher (type and voucher number stay the same)
app.put('/api/accounts/vouchers/:id', wrap(async (req, res) => {
  const db = await loadDB();
  if (req.params.id.startsWith('lead-'))
    throw new Error('This voucher is generated from a lead. Edit it from the Leads page.');
  const v = db.vouchers.find((x) => x.id === req.params.id);
  if (!v) return res.status(404).json({ error: 'Voucher not found' });
  const data = buildVoucher(db, req.body, v.type);
  Object.assign(v, data, { updatedAt: nowISO() });
  await saveDB(db);
  res.json(enrichVoucher(db, v));
}));

app.delete('/api/accounts/vouchers/:id', wrap(async (req, res) => {
  const db = await loadDB();
  if (req.params.id.startsWith('lead-'))
    throw new Error('This voucher is generated from a lead. Remove the service/payment from the Leads page.');
  const before = db.vouchers.length;
  db.vouchers = db.vouchers.filter((v) => v.id !== req.params.id);
  if (db.vouchers.length === before) return res.status(404).json({ error: 'Voucher not found' });
  await saveDB(db);
  res.json({ success: true });
}));

/* ---------------------------------- Ledger --------------------------------- */
// Cash book = ledger of "Cash in Hand", Bank book = ledger of "Bank Account"

app.get('/api/accounts/ledger/:accountId', wrap(async (req, res) => {
  const db = await loadDB();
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

app.get('/api/accounts/trial-balance', wrap(async (req, res) => {
  const db = await loadDB();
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

app.get('/api/accounts/income-statement', wrap(async (req, res) => {
  const db = await loadDB();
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

app.get('/api/accounts/balance-sheet', wrap(async (req, res) => {
  const db = await loadDB();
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

app.get('/api/accounts/summary', wrap(async (req, res) => {
  const db = await loadDB();
  const range = monthRange(req.query.month);
  const net = netByAccount(db);
  const periodNet = range ? netByAccount(db, { ...range, includeOpening: false }) : net;
  const acc = (id) => db.accounts.find((a) => a.id === id);
  const bal = (id) => (acc(id) ? natural(acc(id), net[id]) : 0);

  const leads = db.leads.map(decorate);
  // With a month: deals closed in that month, and payments received in that month
  const dealLeads = leads.filter((l) => l.services.length && inRange(l.closedAt || l.createdAt, range));
  const totalSales = r2(dealLeads.reduce((s, l) => s + l.services.filter((x) => num(x.price) > 0).reduce((a, x) => a + num(x.price), 0), 0));
  const leadReceived = r2(leads.reduce((s, l) => s + l.payments.filter((p) => inRange(p.date, range)).reduce((a, p) => a + num(p.amount), 0), 0));
  const monthPending = r2(dealLeads.reduce((s, l) => s + l.pending, 0));

  const incomeAccs = db.accounts.filter((a) => a.type === 'income');
  const expenseAccs = db.accounts.filter((a) => a.type === 'expense');
  const totalIncome = r2(incomeAccs.reduce((s, a) => s + natural(a, periodNet[a.id]), 0));
  const expenses = r2(expenseAccs.reduce((s, a) => s + natural(a, periodNet[a.id]), 0));

  const byCategory = expenseAccs
    .map((a) => ({ category: a.name, amount: natural(a, periodNet[a.id]) }))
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
    totalPending: range ? monthPending : bal('acc-ar'),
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

app.get('/api/dashboard', wrap(async (req, res) => {
  const allLeads = (await loadDB()).leads.map(decorate);
  const range = monthRange(req.query.month);
  const leads = allLeads.filter((l) => inRange(l.createdAt, range)); // counts: leads added in that month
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
    dueToday: allLeads
      .filter((l) => (l.status === 'new' || l.status === 'pitched') && !l.followedUpToday)
      .map((l) => ({ id: l.id, name: l.name, phone: l.phone, status: l.status, followUpDay: l.followUpDay })),
  });
}));

app.get('/', (req, res) => res.send('Delta Tech Bridge Lead CRM + Accounting API is running'));

app.use((err, req, res, next) => {
  res.status(err.status || 500).json({ error: 'Invalid request' });
});

initDB()
  .then(() => app.listen(PORT, () => console.log(`Server running on port ${PORT}`)))
  .catch((e) => {
    console.error('Could not start:', e.message);
    process.exit(1);
  });