import { createPortal } from 'react-dom';
/**
 * Delta Tech Bridge Lead CRM + Accounting - Frontend (single file)
 * React + Tailwind CSS (v4). Talks to server.js (http://localhost:5000/api)
 *
 * Login:   first run -> "Create admin account", afterwards normal login
 * Roles:   admin = everything | staff = Leads only (no Accounts / Team)
 * Pages:   Dashboard | Leads | Projects | Accounts (admin) | Settings
 */
import { useState, useEffect, useCallback, useMemo } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';

/* ========================================================================== */
/*                          Auth token + API helper                            */
/* ========================================================================== */

const TOKEN_KEY = 'crm_token';
let authToken = '';
try {
  authToken = localStorage.getItem(TOKEN_KEY) || '';
} catch {
  /* storage not available */
}
const setAuthToken = (t) => {
  authToken = t || '';
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
};
let onUnauthorized = () => {};

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(API + path, {
      method: options.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(authToken ? { Authorization: `Bearer ${authToken}` } : {}),
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
  } catch {
    const err = new Error('Cannot reach the server. Make sure server.js is running.');
    err.network = true;
    throw err;
  }
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && authToken && !path.startsWith('/auth/login')) {
    onUnauthorized();
    const err = new Error('Session expired. Please log in again.');
    err.silent = true;
    throw err;
  }
  if (!res.ok) throw new Error(data.error || 'Something went wrong');
  return data;
}

/* ========================================================================== */
/*                       Toasts + confirm dialog (global)                      */
/* ========================================================================== */

let toastPush = () => {};
const notify = {
  error: (m) => toastPush(m, 'error'),
  success: (m) => toastPush(m, 'success'),
};
const fail = (e) => {
  if (!e || !e.silent) notify.error(e?.message || 'Something went wrong');
};

let confirmOpen = () => Promise.resolve(false);
const askConfirm = (message, opts = {}) => confirmOpen(message, opts);

/* ========================================================================== */
/*                               Helpers & tokens                              */
/* ========================================================================== */

const money = (n) => 'Rs ' + Number(n || 0).toLocaleString('en-PK');
const fmtDate = (d) =>
  new Date(d).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
const todayName = () => new Date().toLocaleDateString('en-US', { weekday: 'long' });
const todayLong = () =>
  new Date().toLocaleDateString('en-US', { weekday: 'long', day: 'numeric', month: 'long' });
const ymdLocal = (d) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayInput = () => ymdLocal(new Date());
const monthStart = () => {
  const d = new Date();
  return ymdLocal(new Date(d.getFullYear(), d.getMonth(), 1));
};
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : '');
const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const greeting = () => {
  const h = new Date().getHours();
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
};

// Design tokens (shared class strings)
const inputCls =
  'w-full rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-800 shadow-sm transition placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-4 focus:ring-indigo-500/10 disabled:bg-slate-50 disabled:text-slate-500';
const btnBase =
  'inline-flex items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50';
const btnPrimary = `${btnBase} bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-md shadow-indigo-500/25 hover:from-indigo-700 hover:to-violet-700 focus:ring-indigo-500/30`;
const btnGhost = `${btnBase} border border-slate-200 bg-white text-slate-700 shadow-sm hover:bg-slate-50 focus:ring-slate-200`;
const btnDanger = `${btnBase} bg-rose-600 text-white shadow-sm hover:bg-rose-700 focus:ring-rose-500/30`;
const btnSuccess = `${btnBase} bg-emerald-600 text-white shadow-sm hover:bg-emerald-700 focus:ring-emerald-500/30`;
const cardCls = 'rounded-2xl border border-slate-200/70 bg-white shadow-sm';
const thCls = 'px-3 py-3 text-left text-[11px] font-semibold uppercase tracking-wider text-slate-500';
const linkBtn = 'text-xs font-semibold hover:underline';

const STATUS_STYLE = {
  new: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  pitched: 'bg-amber-50 text-amber-700 ring-amber-600/20',
  closed: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  lost: 'bg-rose-50 text-rose-700 ring-rose-600/20',
};
const STATUS_DOT = { new: 'bg-blue-500', pitched: 'bg-amber-500', closed: 'bg-emerald-500', lost: 'bg-rose-500' };

const VOUCHER_BADGE = {
  credit: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  debit: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  journal: 'bg-indigo-50 text-indigo-700 ring-indigo-600/20',
  sale: 'bg-sky-50 text-sky-700 ring-sky-600/20',
};
const VOUCHER_SHORT = { credit: 'Credit', debit: 'Debit', journal: 'Journal', sale: 'Sales' };

const ACC_TYPES = ['asset', 'liability', 'equity', 'income', 'expense'];

const AVATAR_COLORS = [
  'from-indigo-500 to-violet-500',
  'from-emerald-500 to-teal-500',
  'from-amber-500 to-orange-500',
  'from-rose-500 to-pink-500',
  'from-sky-500 to-blue-500',
  'from-fuchsia-500 to-purple-500',
];

/* Inter font + small animations (injected once) */
if (typeof document !== 'undefined' && !document.getElementById('crm-font')) {
  const link = document.createElement('link');
  link.id = 'crm-font';
  link.rel = 'stylesheet';
  link.href = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap';
  document.head.appendChild(link);
}

const LOGO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAMAAAC8EZcfAAAAkFBMVEX//fL49+r09OX18+f28+b18+b08+f18+X18uXz8eXq6t/Hv6bWrlvOqFXPplDOplDOpk/Opk3LplDQpU/PpVHPpU/PpU7LpVLQo1DKpFKtlWOCc1BZTzwqLTMjJCURFyYNFiURFSUOFScMFSYMFSMPFCUNFCcNFCYNFCUMFCcOEygPEiEJECIGEB4GDBsDCBgCSPtjAAAOiElEQVR42u1ciXbiuhIEzJoAXrENYbFly5Zllv//u1ctQ2IBWWAI4Z5HDyeTG2YuZbW6u7rUmkb+4NZ4AnwCfAJ8AnwCfAJ8AnwCfAJ8Avx/AZgJkTNG3zwoQBmlbFswnkspHtPFRbZ5W65ZnmXZQwJM5XbeeNuxJBXyMQEW/LXxstiwNH1MgKvdW2PQeN3K5DEBsvXipdkfNOe7VfpoUSxzLrLV7rUxMAbN11UaPdoKSoVv3hi0jdYAcbJ6uCgWguUxLSAANl8Wa/ZgALmoIqTd7rY6iJMdE48WJGxDEdJptbqdXq+LOHksgFnOtnBwt0UADSxhyZLHWkEVIf0OmdHvqTgpxE3qyW0AMrF6aQwUPni4hzhBSU4eCOBqN2sMej0FsNUy4OQZlvBxXMy2i5dWdw+w1zHg5e58yxL+OAARIa1qC3ba7V4Lu/B1k0XiQQBShPSRACszALDT71NJfgSAFKvr5UtzHyEE0KCvKpAfw8WFihBDB9g3BosNfwSAnCKka/Q7ulEYs/wRXMxlRhFyhK+vEmH2CGlGKJLQOVlAtCZpnrE/BiiEiChCdAf3DMX7o1Qk61xkhfgjgEkiOABShIAhfFir10aEbFka5eWiTNGgiD90MdvOm91+q3e0gFToknizmC02cV7+GUD058maaHQdoKIKq4KlXG7fhm9b/J79HUAVIT2jp63goEF9XRpv50NnSNT1r1YwKyoarcGjCH7dsqiI18vZyBnNlus/24NFwqjRbPd6+zJCQLt96plQhWM4eOo6cDIjtUv8AUCkwHmz169vv17XUEU4zVebxcj33GAyQkDzPE35/dNMVpR6DTE6vTYcHOdRIvNyNnT80HOGs1KWJS+KuwMUjCLEqAME01I0C2R/Nx9OA9sNTRtxwiB3JXcHqCJkoJeQtuqJi4QjQsaeZ9thGJrT5RqIrw2VfwC4OyYJLaNSFYos3r0NfccNXS90pxQnqRR3BSgUjW72jZMagghJCjCwkR86Ljzs2NiG822UyTu6OMvTXIrVa5NSTH0PUseeRJIXiBB/crAQcYK/cFeAoqohbX0FqZcDTZUxIuQD32TiUz0psrsCpEaz3T8CqEhCwtGjTF27hi/0ptCF2T33YKLEyo7RrfMspSdEuSIJdg2gi134trk2UzeuxDcnLbDXax/R6FXBwcCGoVnzsOdVyfB+AAVLV0iBGkBVQ5BOMo4aMvJdDaBrj0EaJLauuAtArhrN+uJBFOwrGq0o7HCqAwxtz0cyjBJ+RaQ0rpNiBm0tR7c6beVgsQdoe14NoesEoQnSEMlE3gkgRUhXT9Gg0apYsAI8UAcYBrYXjkEaeHF5PWlcxbIgVna1KtxXNFp9OjFp363nQQSJPQpRT1bpPfYgU1KMUacxqobs9mIWwhiFuL4JLbAG0xuBNMSXnzJeAVA1mmBWh/igL0QSKoBJEW+WU8/zbXfvZx+cxrYtIg0xHSnnF/m5cUUNGbQ/aHSr9Z4CD0myxB4Yhhb2oTWpO5pIA7T1LE/SX1zBJNtoLKurGk3Q6PfjL/RzRBZCL3DqAF2XyHVaFIn4xRUUFY3WaT6sSQFw6H9TwTaIk9CzXQ2gTaQBbDYRv7cHU3YsxRjVAu5ksfdbJtMkpZbOD7H3tHoSeqPllroT/osAlZyva0XVoUNxKGMJT6gpnrrYhvVQtrCkiJMy+y2AhYqQebenSUXYhFUNOQAUCfhMsiLGMK4DtG2KbOXkLPoFgNjbeRZJajTbWpHrkqB/dPAl8iglUl0vJ1XGIaUhvqjDa/yc5gvJKhqte7hFRyIn0RShLXE89xghOTmWvxHFEulDnfmDptbxtRWNPvnELFX1xDoB6I8WG8l/BaBIKEJeen3Nqgg5XXBZknh0AnCMZPg7ALELGUhCUzNICU0iCWcqLC2h3jodsqEi1+LHclLj5yVEpq8vpzZDis7OaXNRBic7ruXWqVcYOkQaop9PrvwUIGqoWC1ObbkV2bnqn/KUbZYjb2J6Ov23ldJQIOTSWwNkYrPWbbPZrDmE1lOAAp16Qe0dioldc7SLdOgTuU5leluAwJAxxiLdWMQgVJ8FmEkOmXXmer5Za/F8P0BJnpV5xkVyc4CZJrBIZdknw4IFXKjixPZMq+5iCxWaeFcpi1vXYkU1P+wD+bm8jh0mU17pwNomtD3XGyNOfir+fw9QSqXfRuzYVmSxsvqPIyZXMecpPCiJXDu+DZvs2TVkYX/sK+X6VnsQnwWMbL2F7Wq2rRv+c/f+Nr5ZZwmcLITqoCBl+npGdMnJtwKIYUCZobTOL7ElMgkeK5FEGgIPqbDObHwi1wW/EUCSb8vtfDq8xKbooTj2hsSTDSc+krW2hCTWbNmNABap0oNsP5hOHfvDnBM7vDEF75vF2LlJir+stK5Q6+QnboB6smE3WkEOSXzq4eMdezy2YGN6jU0Pv+iFL5DY8KkT+rFlWxZQkuybFgIPR6QBcr+mhbgBnfBkN0ozGTGn0LJM0x2bH2bVzHRMelU/xztO4BIzFVlKIw0UJ6aebHxbNaFg4fLfARJ9963LzCZmyvi+UcaZjqlxV0S1OcQj8Pzb4Z/vAWJyER9wIUDLISfHvHrAxcj0vbqmacLlIA10qlz+O0BiTY53GT4cP1Am2ad6ihMtSkwvDH0X5Jplyb8CZKS0OJZ54Qr6zvRd9qVzp1HoagA9HKLgEcr4nwES7bQnFJsX7UF35FDFZYfZqaE91mihNamU6zj7B4AFpzN1EkzdMwDtLw3MlDKJTDh4H0/xlAH9bO9n+g3KtTlbbkp8SJIkVwHMoGGQdwILW/zCPRgikQSIE1kiYcsSp8emAljbia5J5JoL3J1IiqsA8iKlU8GpCS5yCtD80pDpbBoIkGkBZRoVD0oD5KM6QG8cOKM54iT/Kht+BVAUnJ4czrRM80IXm+p9ZBImswTklEhDaAX1dA3i5UC5Fqj2VwJEI0eEE/h0gGa98p63fXUOKJOg3qUFlnAUBkGdMqD+2aGKk+TaIGEUfc5JZQtGPyU1I2wy1HLQGqU0TB2N0oyriYESe/3iICGmlKWqztfhwXGhY41mbz+2eZkoIUGANExHVs3D2I+2aaNml19OT50HSCf4sowoQo6j0zOn87Lcfm+bzXaLP1cbcTg6wxv73pg6vBIfll0IEHlJ8ni9oBOZega0vRENE0nJTlsUyeSxYcAMxJofcgKRhrGmGIY+cZriGoDIr0WJGmJqKXpS6QJoe+GUWn/MlUUnlmIEbi/CCBzT4oFrUQL6Zlcqw1d3oBqfqKnoyih1ebZWQlAecDYdExqta8yUFTWrWlNaxv2hg8hipVzX04yHRCnY1/N75wHikTC5OB07oe2MtS1IB1pwCCKI14yAkAqLQwao+IcXCfpQRvYRimChYZU6JyTSGqOzlqvoQoDoNCuWZdnmgd9R0E1Hs5Xk6hMxYHls5zJp7fuiIOqLYRUUTuwcnw7itxEXaVTsUlVPsp9HMY4EFyNPc64HIh9QXpVXXakSaVJEJW1rCg4qe8GYGieMqK1Xb+q4+wKASckRcnWA+D/aI0QIBrGuu/KFeVIM/OCxQwdEwiOMIzRWBXpnCLcYav7kNP6TIOHkjHoj4toOTs7pkZHCxXUAEUeQ4Yfj4WiMX0Pgg+BPClOTJr4+uSLzyR6k7awBBHsa0VEWso+U149sMlm+zSp7W2w5AgdHe7jOiImgT2Syxqd9iB/W669HSRqHgaj7V07AFwmJY1mxLZdk5XYtsS+lmhDqVjNVPwGYgmRBlKIaorWaSKrWXq4QV09TAmDKEf4QZwWPY4xaJ3R21VKHBZ/cdWucXOFLk7jEZEkIHUFbQZUUbjH9zhKqjLmSjhk5GGdXdF61W7HvAaLmpBjeBssiNbm+BykprKM8v+mN7v1tPKPbahvN83fdGidSUUmqoxUEOkAUYdSQ5KYA9yNgPQUQd0JLwb4HmAAg1ZAg0F2smCWvehvGEnhJvfKEvtdeOTu8WX3/lbPVCFiLDp073fpYwVcrmFN/AynInmhtiEdZVQkpl46xZewzy9dqChYDVnQPqn8+Tk5WkFN746hGaQ+N2g/FsgSOFtJsWyKIfmocvz5ltHwx67b7Rm1CfMcY59mXACuxUpOBkGECdX7FcUsXAfR6M3tpGH2jfk0G9UTwr6NYDb1oJNCehJXOgtO1lO4HNW5mLdwDMPQJ0+K4DjSOKQc1X74G0DXVtHaK7jahsa2Xwa0M1wB6Jxd5xKcAMxX382Ggi4HAh9G1dQwWU1RH7q0bGU5zOxpCipPN0dVkHWCkGk1bUwPB8qmGREiR6n4QLun2bmTHV6GqOfHkE4A8L4q4crD9rr7QCqo7Fxw1ulBDKSdX1G5n3dZAxQmo2bveVQPICyIJY5Nklz3Ag5i7WxHhZer2g3H65DcE2HitBprPACQavXmjFKgrMTTCWxSSyrQaStFHk29qvf0se16bMWjUmho6WJueqFhjnD/H6L6rCMGVh18F2GtRnJwFiHtSq5nr2EdHINRbw8Fc3X5A3jc6v2cA2Fe86xQgQlsd7iop0HxP1GNLRQiyp6gmV49np2+8B7tgNupGysf9mMY+QUsMhC2mI62GmBauNBDLIqFA3X5od37djOpOjzhaQc5LVpLae3TaoWg02jFB1+zvAlAf53wHKDl1/cjQWqPkBi5dE6Cgqu4HGfcA2DeIdx2lGXSTK5pw18Q2V4knK9UuYnK119fuFvyqkz/+LY4DQDVA7uGOVD2AzdEszkndESpC2vcBiKnsxkd/sgcYIUJwkBEE4cmBIA3Fqt4G7OMuhg9Cf3Ig1xXAiMRKa3xkHkUIWCCuSC7BLZv3s15jttUAYovNpqf2tpQEkObyui93tcErKoO2B6PlGSvXpMQIUbDFvW2puxjd5vHgGBnWr4DCLTDdfe7tXzV5XIvP9oXvihO7uz3/eb8nwCfAJ8AnwCfAJ8AnwCfAJ8D/BMD/AV9NpHfp620kAAAAAElFTkSuQmCC';

function Logo({ className = 'h-10 w-10' }) {
  return <img src={LOGO} alt="Delta Tech Bridge" className={`shrink-0 rounded-xl ring-1 ring-white/15 ${className}`} />;
}

// CSV opens in Excel. Text starting with = + - @ is escaped so Excel never runs it as a formula.
const csvCell = (v) => {
  let t = v === null || v === undefined ? '' : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return `"${t.replace(/"/g, '""')}"`;
};

function downloadCSV(name, head, rows) {
  const text = '﻿' + [head, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}-${todayInput()}.csv`;
  link.click();
  URL.revokeObjectURL(url);
}

// Opens a clean printable page; choose "Save as PDF" in the print dialog
function printTable(title, head, rows) {
  const w = window.open('', '_blank', 'width=1000,height=900');
  if (!w) return notify.error('Please allow pop-ups to print');
  const cell = (v, th) => {
    const t = th ? 'th' : 'td';
    const isNum = typeof v === 'number';
    return `<${t}${isNum ? ' class="r"' : ''}>${esc(isNum ? Number(v).toLocaleString('en-PK') : v ?? '')}</${t}>`;
  };
  w.document.write(`<!doctype html><html><head><title>${esc(title)}</title>
  <style>
    body{font-family:Arial,sans-serif;padding:28px;color:#1e293b}
    h1{margin:0 0 4px;font-size:20px} .muted{color:#64748b;font-size:12px;margin-bottom:14px}
    table{width:100%;border-collapse:collapse}
    th,td{border:1px solid #cbd5e1;padding:6px 8px;font-size:11px;text-align:left}
    th{background:#f1f5f9} .r{text-align:right} tr{page-break-inside:avoid} thead{display:table-header-group}
  </style></head><body>
    <h1>Delta Tech Bridge - ${esc(title)}</h1>
    <div class="muted">Generated on ${esc(fmtDate(new Date()))}</div>
    <table><thead><tr>${head.map((h) => cell(h, true)).join('')}</tr></thead>
    <tbody>${rows.map((r) => `<tr>${r.map((v) => cell(v)).join('')}</tr>`).join('')}</tbody></table>
  </body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

function ExportButton({ name, head, rows }) {
  const title = name.replace(/-/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
  return (
    <span className="inline-flex gap-2">
      <button type="button" className={btnGhost} disabled={!rows.length} onClick={() => downloadCSV(name, head, rows)}>
        Export to Excel
      </button>
      <button type="button" className={btnGhost} disabled={!rows.length} onClick={() => printTable(title, head, rows)}>
        Export to PDF
      </button>
    </span>
  );
}

const thisMonth = () => todayInput().slice(0, 7);

function MonthPicker({ value, onChange }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input type="month" className={inputCls} style={{ width: 176 }} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Month" />
      <button type="button" className={btnGhost} onClick={() => onChange(thisMonth())}>This month</button>
      {value && (
        <button type="button" className={btnGhost} onClick={() => onChange('')}>All time</button>
      )}
    </div>
  );
}

// Phone number as digits with country code (Pakistan by default): 0300 1234567 -> 923001234567
function phoneDigits(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d.length >= 8 ? d : '';
}

function ContactButtons({ phone, className = '' }) {
  const digits = phoneDigits(phone);
  if (!digits) return null;
  const base = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition';
  return (
    <span className={`inline-flex flex-wrap gap-2 ${className}`}>
      <a href={`tel:+${digits}`} className={`${base} bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-200 hover:bg-indigo-100`}>
        <Icon name="phone" className="h-3.5 w-3.5" /> Call
      </a>
      <a href={`https://wa.me/${digits}`} target="_blank" rel="noopener noreferrer" className={`${base} bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200 hover:bg-emerald-100`}>
        <svg viewBox="0 0 24 24" fill="currentColor" className="h-3.5 w-3.5" aria-hidden="true">
          <path d="M12.04 2a9.9 9.9 0 0 0-8.4 15.1L2 22l5-1.6A9.9 9.9 0 1 0 12.04 2zm0 1.8a8.1 8.1 0 1 1-4.2 15l-.3-.2-3 .9.9-2.9-.2-.3A8.1 8.1 0 0 1 12.04 3.8zM8.6 7.5c-.2 0-.5.1-.7.3-.3.3-1 1-1 2.4s1 2.8 1.2 3c.1.2 2 3.1 4.9 4.2 2.4.9 2.9.7 3.4.7.5-.1 1.7-.7 1.9-1.4.2-.7.2-1.2.2-1.4l-.5-.3-1.8-.9c-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.5l-.8-1.9c-.2-.5-.4-.4-.6-.4z" />
        </svg>
        WhatsApp
      </a>
    </span>
  );
}

/* ---------------------------- Excel / CSV import ---------------------------- */

// Reads comma (or semicolon) separated text, including quoted cells
function parseCSV(input) {
  const text = input.replace(/^﻿/, '');
  const first = text.split(/\r?\n/)[0] || '';
  const sep = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ',';
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

async function readTable(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith('.csv')) return parseCSV(await file.text());
  if (name.endsWith('.xlsx')) {
    const { readSheet } = await import('read-excel-file/browser'); // loaded only when needed
    return readSheet(file);
  }
  throw new Error('Please choose an .xlsx or .csv file');
}

const cleanCell = (v) => {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  const t = String(v ?? '').trim();
  return /^'[=+\-@]/.test(t) ? t.slice(1) : t; // undo the Excel-safety quote added by our own export
};

// 2026-11-05, 5/11/2026 or 05-11-2026 (day first) -> 2026-11-05; anything else is left for the server to reject
function cleanDate(v) {
  const t = cleanCell(v);
  let m = t.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = t.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return t;
}

// What the file may contain, per import. Column titles are matched loosely (case, spaces and symbols ignored).
const realDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && ymdLocal(new Date(`${v}T12:00:00`)) === v;
const DATE_LABEL = { date: 'Date', dueDate: 'Due date', closedDate: 'Closed date' };

const IMPORTS = {
  leads: {
    title: 'Import leads and clients',
    path: '/leads/import',
    partial: true, // rows with a problem are skipped, the rest are imported
    required: ['name'],
    help: 'Only Name is required. Download the template, fill it in Excel and upload it here.',
    quick: true, // one line = "Company name, phone"
    simpleTemplate: {
      name: 'leads-simple-template',
      head: ['Company', 'Phone'],
      rows: [
        ['Khan Traders', '03001234567'],
        ['Ali Electronics', '0321-7654321'],
        ['Bilal Store', '+92 333 1112223'],
      ],
    },
    tips: [
      'Easiest: a file with only two columns, Company and Phone (use the simple template). A file without any titles also works: each row is "company, phone".',
      'New lead: fill Name (and Phone, Company...). Leave Status empty.',
      'Client with a project: also fill Services, Paid and Project Status. Services can be "Website:50000; SEO:20000" (name:price, separated by ;) or just names with the amount in Total.',
      'Status: New, Pitched, Closed or Lost. Project Status: Accepted, In process or Complete. Paid Into: Cash or Bank.',
      'Dates are DD/MM/YYYY. A person whose phone or email already exists is skipped, so importing the same file twice is safe.',
    ],
    columns: {
      name: ['name', 'leadname', 'fullname', 'client', 'clientname', 'customer', 'customername', 'contactname'],
      phone: ['phone', 'phoneno', 'phonenumber', 'mobile', 'mobileno', 'mobilenumber', 'whatsapp', 'whatsappnumber', 'contact', 'contactnumber', 'cell', 'cellno'],
      email: ['email', 'emailaddress', 'mail'],
      company: ['company', 'companyname', 'brand', 'business', 'businessname', 'organization'],
      source: ['source', 'leadsource'],
      notes: ['notes', 'note', 'remarks', 'remark', 'comments', 'comment', 'details'],
      date: ['date', 'added', 'addeddate', 'createdat', 'createddate', 'leaddate'],
      status: ['status', 'leadstatus'],
      services: ['services', 'service', 'servicestaken', 'package'],
      total: ['total', 'totalamount', 'amount', 'price', 'dealamount', 'dealvalue', 'projectamount', 'projectvalue', 'bill', 'billamount', 'value', 'cost'],
      paid: ['paid', 'paidamount', 'received', 'amountreceived', 'advance', 'advancepaid', 'payment', 'paidnow'],
      paidInto: ['paidinto', 'paymentmethod', 'paymentaccount', 'receivedin', 'cashbank', 'bankcash', 'cashorbank', 'paidvia', 'method', 'account'],
      projectStatus: ['projectstatus', 'productionstatus', 'production', 'projectstage', 'workstatus'],
      dueDate: ['duedate', 'deadline', 'deliverydate', 'due', 'delivery'],
      project: ['project', 'projecttitle', 'projectname', 'title'],
      closedDate: ['closeddate', 'dealdate', 'closedon', 'paiddate', 'paymentdate', 'closed'],
    },
    dates: ['date', 'dueDate', 'closedDate'],
    // Problems found in the preview (the server checks again)
    check: (r) => {
      if (!r.name) return 'name is missing';
      const digits = String(r.phone || '').replace(/\D/g, '');
      if (/^03/.test(digits) && digits.length !== 11) return `phone ${r.phone} looks incomplete (mobile numbers are 11 digits: 03XX XXXXXXX)`;
      const badDate = ['date', 'dueDate', 'closedDate'].find((f) => r[f] && !realDay(r[f]));
      return badDate ? `${DATE_LABEL[badDate]} "${r[badDate]}" is not a valid date (use DD/MM/YYYY)` : '';
    },
    template: {
      name: 'leads-template',
      head: ['Name', 'Phone', 'Email', 'Company', 'Source', 'Notes', 'Date', 'Status', 'Services', 'Total', 'Paid', 'Paid Into', 'Project Status', 'Due Date', 'Project'],
      rows: [
        ['Ali Khan', '03001234567', 'ali@example.com', 'Khan Traders', 'Facebook', 'Wants a website', '01/12/2026', '', '', '', '', '', '', '', ''],
        ['Sara Ahmed', '03111234567', '', 'Sara Boutique', 'Referral', '', '05/12/2026', 'Closed', 'Website:50000; SEO:20000', '', 30000, 'Bank', 'In process', '31/12/2026', 'Boutique website'],
        ['Bilal Traders', '03221234567', '', 'Bilal Traders', 'WhatsApp', '', '10/12/2026', '', 'Logo design', 15000, 15000, 'Cash', 'Complete', '', ''],
      ],
    },
  },
  vouchers: {
    title: 'Import vouchers',
    path: '/accounts/vouchers/import',
    required: ['date', 'type', 'account', 'amount'],
    help: 'One voucher per row. Type is Credit (money in) or Debit (money out). Account names or codes must match your Chart of Accounts. Cash/Bank is Cash in Hand when empty.',
    columns: {
      date: ['date'],
      type: ['type', 'vouchertype'],
      party: ['party', 'partyname'],
      reference: ['reference', 'ref', 'chequeno'],
      narration: ['narration', 'description', 'note', 'notes'],
      cashAccount: ['cashbankaccount', 'cashbank', 'cashaccount', 'bankaccount', 'paidfrom', 'receivedinto'],
      account: ['account', 'accountname', 'category'],
      amount: ['amount'],
    },
    dates: ['date'],
    template: { name: 'vouchers-template', head: ['Date', 'Type', 'Party', 'Reference', 'Narration', 'Cash/Bank Account', 'Account', 'Amount'], rows: [['01/12/2026', 'Debit', '', '', 'Office rent', 'Cash in Hand', 'Rent', 25000], ['02/12/2026', 'Credit', 'Ali Khan', '', 'Logo design', 'Bank Account', 'Service Income', 15000]] },
  },
  chart: {
    title: 'Import accounts',
    path: '/accounts/chart/import',
    required: ['name', 'type'],
    help: 'Type is asset, liability, equity, income or expense. Accounts that already exist are skipped. Opening balance is ignored for income and expense.',
    columns: {
      name: ['name', 'account', 'accountname'],
      type: ['type', 'accounttype'],
      code: ['code', 'accountcode'],
      opening: ['opening', 'openingbalance'],
    },
    dates: [],
    template: { name: 'accounts-template', head: ['Name', 'Type', 'Code', 'Opening balance'], rows: [['Petrol', 'expense', '', ''], ['Easypaisa', 'asset', '', 10000]] },
  },
};

// Turns the sheet into [{ row, name, phone, ... }] using the column titles.
// The titles may sit a few rows down (title or blank rows above them are fine).
function tableToRows(table, config) {
  const key = (h) => String(h ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const match = (cells) => {
    const keys = (cells || []).map(key);
    const found = {};
    Object.entries(config.columns).forEach(([field, names]) => {
      const i = keys.findIndex((h) => names.includes(h));
      if (i >= 0) found[field] = i;
    });
    return found;
  };
  let head = 0;
  let index = match(table[0]);
  for (let r = 1; r < Math.min(table.length, 10); r++) {
    const candidate = match(table[r]);
    if (Object.keys(candidate).length > Object.keys(index).length) {
      head = r;
      index = candidate;
    }
  }

  const titles = (table[head] || []).map((c, i) => [i, cleanCell(c)]).filter(([, c]) => c);
  const used = new Set(Object.values(index));
  const rows = [];
  table.slice(head + 1).forEach((cells, n) => {
    const obj = { row: head + n + 2 };
    Object.entries(index).forEach(([field, i]) => {
      const raw = cells[i];
      if (config.dates.includes(field)) obj[field] = cleanDate(raw);
      else if (field === 'phone' && typeof raw === 'number') obj[field] = /^3\d{9}$/.test(String(raw)) ? `0${raw}` : String(raw); // Excel drops the leading 0
      else obj[field] = cleanCell(raw);
    });
    if (Object.entries(obj).some(([k, v]) => k !== 'row' && v !== '')) rows.push(obj); // skip empty rows
  });
  return {
    rows,
    found: Object.keys(index),
    headers: titles.map(([, c]) => c),
    ignored: titles.filter(([i]) => !used.has(i)).map(([, c]) => c),
  };
}

// ---- Quick import: one line = "Company name, phone" (any order, any separator) ----
const PHONE_RE = /\+?\d[\d\s().-]{7,}\d/g;
const PHONE_LABEL_RE = /\b(?:phone|ph|mob|mobile|cell|tel|contact|whatsapp|no|number)\s*[:#.-]?\s*$/i;

function quickLine(line, row) {
  const text = String(line ?? '').replace(/^\s*\d{1,3}[.)]\s+/, '').trim(); // "1. " numbering
  if (!text) return null;

  const phones = [];
  for (const m of text.match(PHONE_RE) || []) {
    let raw = m;
    let digits = raw.replace(/\D/g, '');
    // "Shop 12 0300 1234567": a number glued in front of the phone belongs to the name
    if (!/^(\+|(00)?92)/.test(raw.replace(/\s/g, ''))) {
      while (digits.length > 11 && raw.includes(' ')) {
        raw = raw.slice(raw.indexOf(' ') + 1);
        digits = raw.replace(/\D/g, '');
      }
    }
    if (digits.length >= 10 && digits.length <= 15) phones.push({ raw, digits });
  }

  let name = text;
  phones.forEach((p) => {
    name = name.replace(p.raw, ' ');
  });
  name = name
    .replace(/\s+/g, ' ')
    .replace(/^[\s,;|:\-\u2013\u2014]+|[\s,;|:\-\u2013\u2014]+$/g, '')
    .replace(PHONE_LABEL_RE, '')
    .replace(/[\s,;|:\-\u2013\u2014]+$/g, '')
    .trim();

  let phone = '';
  let problem = '';
  if (phones.length) {
    const first = phones[0];
    const plus = first.raw.trim().startsWith('+');
    phone = (plus ? '+' : '') + first.digits;
    if (!plus && first.digits.length === 10 && first.digits.startsWith('3')) phone = `0${first.digits}`; // Excel drops the 0
    if (/^03/.test(first.digits) && first.digits.length !== 11) problem = `phone ${phone} looks incomplete (mobile numbers are 11 digits: 03XX XXXXXXX)`;
  } else if (/\d{7,}/.test(name.replace(/[\s().-]/g, ''))) {
    problem = 'the phone number looks incomplete or wrong';
  }
  if (!name) problem = problem || 'company name is missing';
  return { row, name, phone, problem };
}

// Pasted text (or a file without titles) -> same shape as tableToRows(), so the preview and import are shared
function quickTable(text) {
  const rows = [];
  const problems = [];
  String(text ?? '')
    .split(/\r?\n/)
    .forEach((line, i) => {
      const r = quickLine(line, i + 1);
      if (!r) return;
      rows.push({ row: r.row, name: r.name, phone: r.phone });
      if (r.problem) problems.push({ row: r.row, reason: r.problem });
    });
  return rows.length ? { rows, found: ['name', 'phone'], headers: [], ignored: [], problems } : null;
}

const quickFromTable = (table) => quickTable(table.map((cells) => cells.map(cleanCell).filter(Boolean).join(', ')).join('\n'));

// A file with a Company column but no Name column: the company is the lead's name
function companyAsName(table) {
  const rows = table.rows.map((r) => ({ ...r, name: r.company, company: '' }));
  return { ...table, rows, found: ['name', ...table.found.filter((f) => f !== 'company' && f !== 'name')] };
}

function ImportButton({ kind, onDone }) {
  const config = IMPORTS[kind];
  const [open, setOpen] = useState(false);
  const [parsed, setParsed] = useState(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [mode, setMode] = useState(config.quick ? 'list' : 'file');
  const [pasted, setPasted] = useState('');

  const close = () => {
    setOpen(false);
    setParsed(null);
    setFileName('');
    setError('');
    setResult(null);
    setPasted('');
  };

  const pick = async (e) => {
    const file = e.target.files[0];
    setParsed(null);
    setError('');
    if (!file) return;
    setFileName(file.name);
    try {
      const raw = await readTable(file);
      let table = tableToRows(raw, config);
      if (config.quick) {
        if (!table.found.length) table = quickFromTable(raw) || table; // no titles at all: each row is "company, phone"
        else if (!table.found.includes('name') && table.found.includes('company')) table = companyAsName(table);
      }
      const missing = (config.required || []).filter((f) => !table.found.includes(f));
      if (missing.length) {
        throw new Error(
          `Column not found: ${missing.map(cap).join(', ')}. Titles in your file: ${table.headers.join(', ') || 'none'}. Please use the titles from the template.`
        );
      }
      if (!table.rows.length) throw new Error('No data rows found below the column titles (see the template).');
      const problems = table.problems || (config.check ? table.rows.map((r) => ({ row: r.row, reason: config.check(r) })).filter((x) => x.reason) : []);
      setParsed({ ...table, problems });
    } catch (err) {
      setError(err.message || 'Could not read this file');
    }
  };

  const listView = useMemo(() => (config.quick ? quickTable(pasted) : null), [config.quick, pasted]);
  const view = mode === 'list' ? listView : parsed;
  const bad = new Set((view?.problems || []).map((x) => x.row));
  const ready = view ? (config.partial ? view.rows.filter((r) => !bad.has(r.row)) : view.rows) : [];

  const send = async () => {
    setBusy(true);
    setError('');
    try {
      const done = await api(config.path, { method: 'POST', body: { rows: ready } });
      onDone();
      if (done.failedCount || done.skipped) {
        setResult(done);
      } else {
        notify.success(`${done.added} added${done.clients ? ` (${done.clients} as clients with projects)` : ''}`);
        close();
      }
    } catch (err) {
      if (!err.silent) setError(err.message);
    }
    setBusy(false);
  };

  return (
    <>
      <button type="button" className={btnGhost} onClick={() => setOpen(true)}>
        Import from Excel
      </button>
      {open && (
        <Modal title={config.title} subtitle="Excel (.xlsx) or CSV file" onClose={close} wide>
          {result ? (
            <div className="space-y-3">
              <p className="rounded-xl bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-800 ring-1 ring-inset ring-emerald-200">
                {result.added} added{result.clients ? ` (${result.clients} as clients with projects)` : ''}
              </p>
              {result.skipped > 0 && (
                <div className="rounded-xl bg-slate-50 px-4 py-3 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
                  <p className="font-bold">{result.skipped} skipped (already exist)</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {result.skippedRows.map((t) => (
                      <li key={t}>{t}</li>
                    ))}
                  </ul>
                </div>
              )}
              {result.failedCount > 0 && (
                <div className="rounded-xl bg-rose-50 px-4 py-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                  <p className="font-bold">{result.failedCount} row(s) not imported</p>
                  <ul className="mt-1 list-disc space-y-0.5 pl-4">
                    {result.failed.map((f) => (
                      <li key={f.row}>
                        Row {f.row}: {f.reason}
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2">Fix these rows in your file and import again. Rows that were already imported will not be duplicated.</p>
                </div>
              )}
              <div className="flex justify-end">
                <button type="button" className={btnPrimary} onClick={close}>
                  Done
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {config.quick && (
                <Tabs
                  tabs={[
                    { id: 'list', label: 'Paste list (easiest)' },
                    { id: 'file', label: 'Excel / CSV file' },
                  ]}
                  value={mode}
                  onChange={(m) => {
                    setMode(m);
                    setError('');
                  }}
                />
              )}

              {mode === 'list' ? (
                <div className="space-y-2">
                  <p className="text-sm text-slate-600">
                    One lead per line: <b>company name, phone number</b>. Copy from Excel, WhatsApp or notes and paste here.
                  </p>
                  <textarea
                    rows={8}
                    className={`${inputCls} font-mono`}
                    value={pasted}
                    onChange={(e) => setPasted(e.target.value)}
                    placeholder={'Khan Traders, 0300 1234567\nAli Electronics 0321-7654321\n+92 333 1112223 Bilal Store'}
                  />
                  <p className="text-xs text-slate-400">The order does not matter, and you can separate with a comma, space, tab or dash. The company name becomes the lead name.</p>
                </div>
              ) : (
                <>
                  <p className="text-sm text-slate-600">{config.help}</p>
                  {config.tips && (
                    <ul className="list-disc space-y-1 rounded-xl bg-slate-50 py-3 pl-8 pr-4 text-xs text-slate-600 ring-1 ring-inset ring-slate-200">
                      {config.tips.map((t) => (
                        <li key={t}>{t}</li>
                      ))}
                    </ul>
                  )}
                  <div className="flex flex-wrap items-center gap-2">
                    {config.simpleTemplate && (
                      <button type="button" className={btnGhost} onClick={() => downloadCSV(config.simpleTemplate.name, config.simpleTemplate.head, config.simpleTemplate.rows)}>
                        Simple template (Company, Phone)
                      </button>
                    )}
                    <button type="button" className={btnGhost} onClick={() => downloadCSV(config.template.name, config.template.head, config.template.rows)}>
                      {config.simpleTemplate ? 'Full template' : 'Download template'}
                    </button>
                  </div>
                  <p className="text-xs text-slate-400">Full template columns: {config.template.head.join(', ')}</p>
                  <input type="file" accept=".xlsx,.csv" className={inputCls} onChange={pick} />
                </>
              )}

              {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-inset ring-rose-200">{error}</p>}

              {view && (
                <div className="space-y-3">
                  <p className="text-sm font-semibold text-slate-800">
                    {mode === 'list' ? 'Pasted list' : fileName}: {ready.length} row(s) ready to import
                    {config.partial && view.problems.length > 0 && <span className="text-rose-600"> · {view.problems.length} with problems (will be skipped)</span>}
                  </p>
                  <p className="text-xs text-slate-500">Columns found: {view.found.join(', ')}</p>
                  {view.ignored.length > 0 && (
                    <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-200">
                      Ignored columns (not in the template): {view.ignored.join(', ')}
                    </p>
                  )}
                  {view.problems.length > 0 && (
                    <ul className="list-disc space-y-0.5 rounded-lg bg-rose-50 py-2 pl-7 pr-3 text-xs text-rose-700 ring-1 ring-inset ring-rose-200">
                      {view.problems.slice(0, 8).map((x) => (
                        <li key={x.row}>
                          Row {x.row}: {x.reason}
                        </li>
                      ))}
                      {view.problems.length > 8 && <li>...and {view.problems.length - 8} more</li>}
                    </ul>
                  )}
                  <div className="overflow-x-auto rounded-xl border border-slate-200">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="px-2 py-2">#</th>
                          {view.found.map((f) => (
                            <th key={f} className="px-2 py-2 capitalize">{f}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {view.rows.slice(0, 5).map((r) => (
                          <tr key={r.row} className={bad.has(r.row) ? 'bg-rose-50/60' : ''}>
                            <td className="px-2 py-1.5 text-slate-400">{r.row}</td>
                            {view.found.map((f) => (
                              <td key={f} className="max-w-[160px] truncate px-2 py-1.5">{r[f]}</td>
                            ))}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {view.rows.length > 5 && <p className="text-xs text-slate-400">Showing the first 5 rows.</p>}
                  <div className="flex justify-end gap-2">
                    <button type="button" className={btnGhost} onClick={close}>Cancel</button>
                    <button type="button" className={btnPrimary} disabled={busy || !ready.length} onClick={send}>
                      {busy ? 'Importing...' : `Import ${ready.length} row(s)`}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      )}
    </>
  );
}

function GlobalStyles() {
  return (
    <style>{`
      /* Delta Tech Bridge brand colours */
      :root{--color-indigo-50:#fbf7ea;--color-indigo-100:#f6edd2;--color-indigo-200:#ecdcaa;--color-indigo-300:#e0c57c;--color-indigo-400:#d6b25f;--color-indigo-500:#cfa54f;--color-indigo-600:#1b2a4a;--color-indigo-700:#142038;--color-indigo-800:#111b31;--color-indigo-900:#0d1426;--color-indigo-950:#0d1426;--color-violet-50:#fbf7ea;--color-violet-100:#f6edd2;--color-violet-200:#ecdcaa;--color-violet-300:#e0c57c;--color-violet-400:#d6b25f;--color-violet-500:#cfa54f;--color-violet-600:#1b2a4a;--color-violet-700:#142038;--color-violet-800:#111b31;--color-violet-900:#0d1426;--color-violet-950:#0d1426;--color-slate-50:#f9f7f1;--color-slate-900:#0d1426;}
      body{font-family:'Inter',ui-sans-serif,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;background:#f9f7f1}
      @keyframes crmFade{from{opacity:0}to{opacity:1}}
      @keyframes crmPop{from{opacity:0;transform:translateY(14px) scale(.98)}to{opacity:1;transform:none}}
      @keyframes crmSlide{from{opacity:0;transform:translateX(18px)}to{opacity:1;transform:none}}
      .anim-fade{animation:crmFade .15s ease-out}
      .anim-pop{animation:crmPop .2s ease-out}
      .anim-slide{animation:crmSlide .22s ease-out}
      .tnum{font-variant-numeric:tabular-nums}
    `}</style>
  );
}

/* ========================================================================== */
/*                                   Icons                                     */
/* ========================================================================== */

const ICONS = {
  dashboard: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="2" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="2" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6" />
      <circle cx="17.5" cy="9" r="2.5" />
      <path d="M17 14.2c2.6.2 4.5 2 4.5 4.8" />
    </>
  ),
  book: (
    <>
      <path d="M4 6.5A2.5 2.5 0 0 1 6.5 4H20v16H6.5A2.5 2.5 0 0 1 4 17.5z" />
      <path d="M8 8h8M8 12h8" />
    </>
  ),
  settings: (
    <>
      <path d="M4 6h9M19 6h1M4 12h3M11 12h9M4 18h11M19 18h1" />
      <circle cx="16" cy="6" r="2" />
      <circle cx="9" cy="12" r="2" />
      <circle cx="17" cy="18" r="2" />
    </>
  ),
  logout: (
    <>
      <path d="M9 4H5.5A1.5 1.5 0 0 0 4 5.5v13A1.5 1.5 0 0 0 5.5 20H9" />
      <path d="M16 8l4 4-4 4M20 12H9" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4-4" />
    </>
  ),
  x: <path d="M6 6l12 12M18 6L6 18" />,
  phone: <path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z" />,
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="M3.5 7l8.5 6 8.5-6" />
    </>
  ),
  building: <path d="M4 20V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15M14 10h5a1 1 0 0 1 1 1v9M3 20h18M8 8h2M8 12h2M8 16h2" />,
  megaphone: <path d="M4 10v4a1 1 0 0 0 1 1h2l6 4V5L7 9H5a1 1 0 0 0-1 1zM17 9a4 4 0 0 1 0 6" />,
  note: (
    <>
      <path d="M6 3h9l4 4v14H6z" />
      <path d="M9 12h7M9 16h5" />
    </>
  ),
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6.5 7l1 13h9l1-13M10 11v6M14 11v6" />,
  edit: <path d="M4 20h4L19 9a2.1 2.1 0 0 0-4-4L4 16zM14 6l4 4" />,
  eye: (
    <>
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  eyeOff: <path d="M3 3l18 18M10.6 6.2A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.4 7.6A16 16 0 0 0 2 12s3.5 7 10 7a9.6 9.6 0 0 0 4-.9M9.9 9.9a3 3 0 0 0 4.2 4.2" />,
  printer: (
    <>
      <path d="M7 9V4h10v5M7 17H5a1 1 0 0 1-1-1v-5a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v5a1 1 0 0 1-1 1h-2" />
      <rect x="7" y="14" width="10" height="6" rx="1" />
    </>
  ),
  trend: <path d="M3 17l6-6 4 4 7-8M15 7h5v5" />,
  calendar: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 10h17M8 3v4M16 3v4" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="11" width="14" height="9" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 20c0-4 3.6-6 8-6s8 2 8 6" />
    </>
  ),
  clock: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  wallet: (
    <>
      <path d="M4 7a2 2 0 0 1 2-2h11v4" />
      <path d="M4 7v11a2 2 0 0 0 2 2h13a1 1 0 0 0 1-1v-9a1 1 0 0 0-1-1H6a2 2 0 0 1-2-2z" />
      <circle cx="16.5" cy="14.5" r="1" />
    </>
  ),
  bank: <path d="M3 9l9-5 9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18" />,
  inbox: <path d="M4 13l2-8h12l2 8M4 13v6h16v-6M4 13h5l1 2h4l1-2h5" />,
  receipt: (
    <>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" />
      <path d="M9 8h6M9 12h6" />
    </>
  ),
  shield: <path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" />,
  briefcase: (
    <>
      <rect x="3" y="7" width="18" height="13" rx="2" />
      <path d="M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M3 13h18" />
    </>
  ),
};

function Icon({ name, className = 'h-5 w-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

/* ========================================================================== */
/*                              UI building blocks                             */
/* ========================================================================== */

function Spinner({ small }) {
  return (
    <div className={`flex justify-center ${small ? 'py-4' : 'py-16'}`}>
      <div className={`animate-spin rounded-full border-indigo-100 border-t-indigo-600 ${small ? 'h-5 w-5 border-2' : 'h-9 w-9 border-4'}`} />
    </div>
  );
}

function Toaster() {
  const [items, setItems] = useState([]);
  useEffect(() => {
    toastPush = (msg, type) => {
      const id = Math.random().toString(36).slice(2);
      setItems((l) => [...l, { id, msg, type }]);
      setTimeout(() => setItems((l) => l.filter((x) => x.id !== id)), 3800);
    };
    return () => {
      toastPush = () => {};
    };
  }, []);
  return (
    <div className="pointer-events-none fixed right-4 top-4 z-[80] flex w-[min(92vw,360px)] flex-col gap-2">
      {items.map((t) => (
        <div
          key={t.id}
          className={`anim-slide pointer-events-auto flex items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg ${
            t.type === 'error' ? 'border-rose-200' : 'border-emerald-200'
          }`}
        >
          <span className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${t.type === 'error' ? 'bg-rose-100 text-rose-600' : 'bg-emerald-100 text-emerald-600'}`}>
            <Icon name={t.type === 'error' ? 'x' : 'check'} className="h-3.5 w-3.5" />
          </span>
          <p className="text-sm font-medium text-slate-700">{t.msg}</p>
        </div>
      ))}
    </div>
  );
}

function ConfirmHost() {
  const [state, setState] = useState(null);
  useEffect(() => {
    confirmOpen = (message, opts) => new Promise((resolve) => setState({ message, opts, resolve }));
    return () => {
      confirmOpen = () => Promise.resolve(false);
    };
  }, []);
  if (!state) return null;
  const close = (v) => {
    state.resolve(v);
    setState(null);
  };
  const { message, opts } = state;
  return (
    <div className="anim-fade fixed inset-0 z-[70] flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-sm" onClick={() => close(false)}>
      <div className="anim-pop w-full max-w-sm rounded-2xl bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-rose-100 text-rose-600">
          <Icon name="trash" />
        </div>
        <h3 className="text-lg font-semibold text-slate-900">{opts.title || 'Are you sure?'}</h3>
        <p className="mt-1 text-sm text-slate-500">{message}</p>
        <div className="mt-6 flex justify-end gap-2">
          <button className={btnGhost} onClick={() => close(false)}>
            Cancel
          </button>
          <button className={btnDanger} onClick={() => close(true)} autoFocus>
            {opts.confirmText || 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

function Modal({ title, subtitle, onClose, children, wide }) {
  useEffect(() => {
    const h = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [onClose]);
  return (
    <div className="anim-fade fixed inset-0 z-50 flex items-end justify-center bg-slate-900/50 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={`anim-pop max-h-[92vh] w-full overflow-y-auto rounded-t-3xl bg-white shadow-2xl sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white/95 px-6 py-4 backdrop-blur">
          <div className="min-w-0">
            <h2 className="truncate text-lg font-bold text-slate-900">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-slate-500">{subtitle}</p>}
          </div>
          <button onClick={onClose} className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700" aria-label="Close">
            <Icon name="x" className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children}</div>
      </div>
    </div>
  );
}

function Field({ label, children, hint }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-xs font-semibold text-slate-600">{label}</span>
      {children}
      {hint && <span className="mt-1 block text-xs text-slate-400">{hint}</span>}
    </label>
  );
}

function Avatar({ name = '?', size = 'md' }) {
  const initials = name
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0].toUpperCase())
    .join('') || '?';
  const color = AVATAR_COLORS[(name.charCodeAt(0) || 0) % AVATAR_COLORS.length];
  const sizes = { sm: 'h-8 w-8 text-xs', md: 'h-10 w-10 text-sm', lg: 'h-14 w-14 text-lg' };
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-bold text-white shadow-sm ${color} ${sizes[size]}`}>
      {initials}
    </span>
  );
}

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${STATUS_STYLE[status]}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[status]}`} />
      {status}
    </span>
  );
}

function StatCard({ label, value, tone = 'slate', icon, hint }) {
  const tones = {
    slate: ['text-slate-900', 'bg-slate-100 text-slate-600'],
    green: ['text-emerald-600', 'bg-emerald-100 text-emerald-600'],
    red: ['text-rose-600', 'bg-rose-100 text-rose-600'],
    amber: ['text-amber-600', 'bg-amber-100 text-amber-600'],
    indigo: ['text-indigo-600', 'bg-indigo-100 text-indigo-600'],
  };
  const [text, iconBg] = tones[tone];
  return (
    <div className={`${cardCls} p-4 transition hover:shadow-md`}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
        {icon && (
          <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${iconBg}`}>
            <Icon name={icon} className="h-4 w-4" />
          </span>
        )}
      </div>
      <p className={`tnum mt-2 text-xl font-bold sm:text-2xl ${text}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-400">{hint}</p>}
    </div>
  );
}

function DayBadge({ lead }) {
  if (lead.status === 'closed' || lead.status === 'lost') return null;
  const done = lead.followedUpToday;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${
        done ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-orange-50 text-orange-700 ring-orange-600/20'
      }`}
    >
      <Icon name={done ? 'check' : 'clock'} className="h-3 w-3" />
      Day {lead.followUpDay} · {done ? 'done' : 'due'}
    </span>
  );
}

function Empty({ text, icon = 'inbox', action }) {
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white/60 px-6 py-10 text-center">
      <span className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="text-sm text-slate-500">{text}</p>
      {action}
    </div>
  );
}

function VoucherBadge({ type }) {
  return (
    <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${VOUCHER_BADGE[type] || 'bg-slate-100 text-slate-600 ring-slate-300'}`}>
      {VOUCHER_SHORT[type] || type}
    </span>
  );
}

function BalancedBadge({ ok, difference }) {
  return ok ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20">
      <Icon name="check" className="h-3.5 w-3.5" /> Balanced
    </span>
  ) : (
    <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">
      Not balanced (difference {money(Math.abs(difference))})
    </span>
  );
}

function PageHeader({ title, subtitle, children }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h2 className="text-2xl font-extrabold tracking-tight text-slate-900">{title}</h2>
        {subtitle && <p className="mt-1 text-sm text-slate-500">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

function Tabs({ tabs, value, onChange }) {
  return (
    <div className="flex max-w-full gap-1 overflow-x-auto rounded-xl bg-slate-200/60 p-1">
      {tabs.map((t) => (
        <button
          key={t.id}
          onClick={() => onChange(t.id)}
          className={`whitespace-nowrap rounded-lg px-3.5 py-1.5 text-sm font-medium transition ${
            value === t.id ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-900'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );
}

function SubHeading({ children }) {
  return <p className="mb-2 text-sm font-bold text-slate-800">{children}</p>;
}

// Dropdown of accounts, grouped by type
// Accounts allowed in each voucher type (journal has no restriction)
const allowedLine = (type, a) =>
  type === 'credit'
    ? a.type !== 'expense' && a.id !== 'acc-drawings'
    : type === 'debit'
      ? a.type !== 'income' && a.id !== 'acc-capital'
      : true;

function AccountSelect({ accounts, value, onChange, exclude, voucherType, placeholder = 'Select account', className = '' }) {
  return (
    <select className={`${inputCls} ${className}`} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{placeholder}</option>
      {ACC_TYPES.map((t) => {
        const list = accounts.filter((a) => a.type === t && a.id !== exclude && allowedLine(voucherType, a));
        if (!list.length) return null;
        return (
          <optgroup key={t} label={cap(t)}>
            {list.map((a) => (
              <option key={a.id} value={a.id}>
                {a.code} - {a.name}
              </option>
            ))}
          </optgroup>
        );
      })}
    </select>
  );
}

/* ========================================================================== */
/*                               Login / Setup screen                          */
/* ========================================================================== */

function AuthScreen({ hasUsers, serverError, onRetry, onAuthed }) {
  const setup = !hasUsers;
  const [form, setForm] = useState({ name: '', email: '', password: '', confirm: '' });
  const [show, setShow] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    if (setup && form.password !== form.confirm) return setError('Passwords do not match');
    setLoading(true);
    try {
      const data = await api(setup ? '/auth/setup' : '/auth/login', {
        method: 'POST',
        body: setup ? { name: form.name, email: form.email, password: form.password } : { email: form.email, password: form.password },
      });
      setAuthToken(data.token);
      onAuthed(data.user);
      notify.success(setup ? 'Admin account created. Welcome!' : `Welcome back, ${data.user.name.split(' ')[0]}!`);
    } catch (err) {
      setError(err.message);
    }
    setLoading(false);
  };

  const features = [
    ['clock', 'Daily follow-up system', 'Day 1 to Day 6, Sunday off - never miss a lead'],
    ['trend', 'Pitch, close & payments', 'Services, totals, paid and pending in one place'],
    ['book', 'Full accounting', 'Vouchers, ledgers, trial balance and balance sheet'],
  ];

  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      {/* Brand panel */}
      <div className="relative hidden overflow-hidden bg-gradient-to-br from-slate-900 via-indigo-950 to-violet-900 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -right-24 -top-24 h-80 w-80 rounded-full bg-violet-500/30 blur-3xl" />
        <div className="absolute -bottom-32 -left-20 h-96 w-96 rounded-full bg-indigo-500/30 blur-3xl" />
        <div className="relative flex items-center gap-3">
          <Logo className="h-14 w-14" />
          <span className="leading-tight">
            <span className="block text-lg font-bold tracking-tight">Delta Tech Bridge</span>
            <span className="block text-xs font-semibold uppercase tracking-widest text-[#cfa54f]">Lead CRM</span>
          </span>
        </div>
        <div className="relative">
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight">
            Track leads.
            <br />
            Close deals.
            <br />
            Keep the books.
          </h1>
          <ul className="mt-10 space-y-5">
            {features.map(([icon, title, desc]) => (
              <li key={title} className="flex gap-4">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-white/15">
                  <Icon name={icon} className="h-5 w-5" />
                </span>
                <div>
                  <p className="font-semibold">{title}</p>
                  <p className="text-sm text-indigo-200/80">{desc}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-200/60">© {new Date().getFullYear()} Delta Tech Bridge Lead CRM</p>
      </div>

      {/* Form panel */}
      <div className="flex items-center justify-center bg-slate-50 p-6 sm:p-12">
        <div className="anim-pop w-full max-w-md">
          <div className="mb-8 flex items-center gap-3 lg:hidden">
            <Logo className="h-11 w-11" />
            <span className="leading-tight">
            <span className="block text-base font-bold text-slate-900">Delta Tech Bridge</span>
            <span className="block text-xs font-semibold uppercase tracking-widest text-[#cfa54f]">Lead CRM</span>
          </span>
          </div>

          {serverError ? (
            <div className={`${cardCls} p-8 text-center`}>
              <span className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-rose-100 text-rose-600">
                <Icon name="x" className="h-7 w-7" />
              </span>
              <h2 className="text-lg font-bold text-slate-900">Server not reachable</h2>
              <p className="mt-2 text-sm text-slate-500">
                Make sure <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">node server.js</code> is running on {API.replace('/api', '')}.
              </p>
              <button className={`${btnPrimary} mt-6`} onClick={onRetry}>
                Try again
              </button>
            </div>
          ) : (
            <>
              <h2 className="text-3xl font-extrabold tracking-tight text-slate-900">{setup ? 'Create admin account' : 'Welcome back'}</h2>
              <p className="mt-2 text-sm text-slate-500">
                {setup ? 'First time here? Set up the admin account to get started.' : 'Log in to continue to your dashboard.'}
              </p>

              <form onSubmit={submit} className="mt-8 space-y-4">
                {setup && (
                  <Field label="Full name">
                    <div className="relative">
                      <Icon name="user" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input className={`${inputCls} pl-10`} value={form.name} onChange={set('name')} placeholder="Your name" required autoFocus />
                    </div>
                  </Field>
                )}
                <Field label="Email">
                  <div className="relative">
                    <Icon name="mail" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input type="email" className={`${inputCls} pl-10`} value={form.email} onChange={set('email')} placeholder="you@company.com" required autoFocus={!setup} autoComplete="username" maxLength={254} />
                  </div>
                </Field>
                <Field label="Password" hint={setup ? 'At least 8 characters' : undefined}>
                  <div className="relative">
                    <Icon name="lock" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                    <input type={show ? 'text' : 'password'} className={`${inputCls} px-10`} value={form.password} onChange={set('password')} placeholder="••••••••" required autoComplete={setup ? 'new-password' : 'current-password'} maxLength={128} />
                    <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600" aria-label="Show password">
                      <Icon name={show ? 'eyeOff' : 'eye'} className="h-4 w-4" />
                    </button>
                  </div>
                </Field>
                {setup && (
                  <Field label="Confirm password">
                    <div className="relative">
                      <Icon name="lock" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input type={show ? 'text' : 'password'} className={`${inputCls} pl-10`} value={form.confirm} onChange={set('confirm')} placeholder="••••••••" required autoComplete="new-password" maxLength={128} />
                    </div>
                  </Field>
                )}

                {error && <p className="rounded-xl bg-rose-50 px-4 py-3 text-sm font-medium text-rose-700 ring-1 ring-inset ring-rose-200">{error}</p>}

                <button className={`${btnPrimary} w-full py-3`} disabled={loading}>
                  {loading ? <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : null}
                  {loading ? 'Please wait...' : setup ? 'Create account & continue' : 'Log in'}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

/* ========================================================================== */
/*                                    Leads                                    */
/* ========================================================================== */

function LeadFormModal({ lead, onClose, onSaved }) {
  const [form, setForm] = useState({
    name: lead?.name || '',
    phone: lead?.phone || '',
    email: lead?.email || '',
    company: lead?.company || '',
    source: lead?.source || '',
    notes: lead?.notes || '',
  });
  // "Already a client": the lead is closed straight away and shows up in Projects
  const [isClient, setIsClient] = useState(false);
  const [rows, setRows] = useState([{ name: '', price: '' }]);
  const [paid, setPaid] = useState('');
  const [accountId, setAccountId] = useState('acc-cash');
  const [project, setProject] = useState({ status: 'accepted', dueDate: '', title: '' });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const setRow = (i, k, v) => setRows(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const total = rows.reduce((s, r) => s + (Number(r.price) || 0), 0);
  const asClient = !lead && isClient;

  const submit = async (e) => {
    e.preventDefault();
    let body = form;
    if (asClient) {
      const services = rows.filter((r) => r.name.trim());
      if (!services.length) return notify.error('Add at least one service for the client');
      if (total > 0 && (Number(paid) || 0) > total) return notify.error('Paid amount is more than the total');
      body = { ...form, client: { services, paid: Number(paid) || 0, accountId, project } };
    }
    setSaving(true);
    try {
      if (lead) await api(`/leads/${lead.id}`, { method: 'PUT', body: form });
      else await api('/leads', { method: 'POST', body });
      notify.success(lead ? 'Lead updated' : asClient ? 'Client added to Projects' : 'Lead added');
      onSaved();
      onClose();
    } catch (err) {
      fail(err);
    }
    setSaving(false);
  };

  return (
    <Modal
      title={lead ? 'Edit lead' : 'Add new lead'}
      subtitle={lead ? undefined : asClient ? 'Added as a closed client with a project' : 'Follow-up Day 1 starts today'}
      onClose={onClose}
      wide={asClient}
    >
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name *">
          <input className={inputCls} value={form.name} onChange={set('name')} required autoFocus />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Phone">
            <input className={inputCls} value={form.phone} onChange={set('phone')} />
          </Field>
          <Field label="Email">
            <input type="email" className={inputCls} value={form.email} onChange={set('email')} />
          </Field>
          <Field label="Company">
            <input className={inputCls} value={form.company} onChange={set('company')} />
          </Field>
          <Field label="Source (Facebook, referral...)">
            <input className={inputCls} value={form.source} onChange={set('source')} />
          </Field>
        </div>
        <Field label="Notes">
          <textarea rows={3} className={inputCls} value={form.notes} onChange={set('notes')} />
        </Field>

        {!lead && (
          <div className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" className="mt-0.5 h-4 w-4 rounded border-slate-300" checked={isClient} onChange={(e) => setIsClient(e.target.checked)} />
              <span>
                <span className="block text-sm font-bold text-slate-800">Already a client? Add with project</span>
                <span className="block text-xs text-slate-500">The deal is closed straight away and the project appears on the Projects board.</span>
              </span>
            </label>

            {isClient && (
              <div className="mt-4 space-y-4 border-t border-slate-200 pt-4">
                <SubHeading>Services taken</SubHeading>
                {rows.map((r, i) => (
                  <div key={i} className="grid grid-cols-12 gap-2">
                    <input className={`${inputCls} col-span-7`} placeholder="Service name" value={r.name} onChange={(e) => setRow(i, 'name', e.target.value)} />
                    <input type="number" min="0" className={`${inputCls} col-span-4`} placeholder="Price" value={r.price} onChange={(e) => setRow(i, 'price', e.target.value)} />
                    <button type="button" className="col-span-1 rounded-lg text-slate-300 transition hover:bg-rose-50 hover:text-rose-600" onClick={() => setRows(rows.length > 1 ? rows.filter((_, idx) => idx !== i) : rows)}>
                      <Icon name="x" className="mx-auto h-4 w-4" />
                    </button>
                  </div>
                ))}
                <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline" onClick={() => setRows([...rows, { name: '', price: '' }])}>
                  <Icon name="plus" className="h-4 w-4" /> Add another service
                </button>

                <div className="grid grid-cols-1 gap-3 rounded-2xl bg-white p-4 ring-1 ring-inset ring-slate-200 sm:grid-cols-4">
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Total</p>
                    <p className="tnum text-lg font-bold text-slate-900">{money(total)}</p>
                  </div>
                  <Field label="Paid now">
                    <input type="number" min="0" className={inputCls} value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0" />
                  </Field>
                  <Field label="Paid into">
                    <PaidIntoSelect value={accountId} onChange={setAccountId} />
                  </Field>
                  <div>
                    <p className="text-xs font-semibold text-slate-500">Pending</p>
                    <p className="tnum text-lg font-bold text-amber-600">{money(Math.max(total - (Number(paid) || 0), 0))}</p>
                  </div>
                </div>

                <SubHeading>Project</SubHeading>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <Field label="Project status">
                    <select className={inputCls} value={project.status} onChange={(e) => setProject({ ...project, status: e.target.value })}>
                      {PROJECT_COLUMNS.map((c) => (
                        <option key={c.id} value={c.id}>{c.label}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Due date">
                    <input type="date" className={inputCls} value={project.dueDate} onChange={(e) => setProject({ ...project, dueDate: e.target.value })} />
                  </Field>
                </div>
                <Field label="Project title (optional)" hint="Empty = the service names are used">
                  <input className={inputCls} value={project.title} onChange={(e) => setProject({ ...project, title: e.target.value })} placeholder="e.g. Boutique website" />
                </Field>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button className={btnPrimary} disabled={saving}>
            {saving ? 'Saving...' : lead ? 'Save changes' : asClient ? 'Add client' : 'Add lead'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function LeadDetail({ id, onClose, onChanged }) {
  const [lead, setLead] = useState(null);
  const [tab, setTab] = useState('followups');
  const [showEdit, setShowEdit] = useState(false);

  const load = useCallback(async () => {
    try {
      setLead(await api(`/leads/${id}`));
    } catch (e) {
      fail(e);
      onClose();
    }
  }, [id]); // eslint-disable-line

  useEffect(() => {
    load();
  }, [load]);

  const act = async (path, method, body) => {
    try {
      const updated = await api(`/leads/${id}${path}`, { method, body });
      setLead(updated);
      onChanged();
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };

  const removeLead = async () => {
    if (!(await askConfirm('This lead and its invoice / receipts in Accounts will be removed permanently.', { title: 'Delete lead?' }))) return;
    try {
      await api(`/leads/${id}`, { method: 'DELETE' });
      notify.success('Lead deleted');
      onChanged();
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  if (!lead) {
    return (
      <Modal title="Loading..." onClose={onClose}>
        <Spinner small />
      </Modal>
    );
  }

  const tabs = [
    { id: 'followups', label: `Follow-ups (${lead.followUps.length})` },
    { id: 'pitch', label: 'Pitch' },
    { id: 'close', label: 'Close & Payments' },
  ];

  const info = [
    ['phone', lead.phone],
    ['mail', lead.email],
    ['building', lead.company],
    ['megaphone', lead.source],
  ];

  return (
    <Modal title={lead.name} subtitle={`Added ${fmtDate(lead.createdAt)}`} onClose={onClose} wide>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Avatar name={lead.name} size="lg" />
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={lead.status} />
          <DayBadge lead={lead} />
        </div>
        <ContactButtons phone={lead.phone} />
        <div className="ml-auto flex gap-1">
          <button className={`${btnGhost} px-3 py-2`} onClick={() => setShowEdit(true)}>
            <Icon name="edit" className="h-4 w-4" /> Edit
          </button>
          <button className={`${btnGhost} px-3 py-2 text-rose-600`} onClick={removeLead}>
            <Icon name="trash" className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        {info.map(([icon, val]) => (
          <p key={icon} className="flex items-center gap-2.5 text-slate-700">
            <Icon name={icon} className="h-4 w-4 shrink-0 text-slate-400" />
            {val || <span className="text-slate-400">—</span>}
          </p>
        ))}
        {lead.notes && (
          <p className="flex items-start gap-2.5 text-slate-700 sm:col-span-2">
            <Icon name="note" className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            {lead.notes}
          </p>
        )}
      </div>

      <div className="mb-5">
        <Tabs tabs={tabs} value={tab} onChange={setTab} />
      </div>

      {tab === 'followups' && <FollowUpsTab lead={lead} act={act} />}
      {tab === 'pitch' && <PitchTab lead={lead} act={act} />}
      {tab === 'close' && <CloseTab lead={lead} act={act} />}

      {showEdit && (
        <LeadFormModal
          lead={lead}
          onClose={() => setShowEdit(false)}
          onSaved={() => {
            load();
            onChanged();
          }}
        />
      )}
    </Modal>
  );
}

function FollowUpsTab({ lead, act }) {
  const [note, setNote] = useState('');
  const [outcome, setOutcome] = useState('contacted');
  const active = lead.status === 'new' || lead.status === 'pitched';

  const submit = async (e) => {
    e.preventDefault();
    if (await act('/followups', 'POST', { note, outcome })) {
      setNote('');
      notify.success(`Follow-up Day ${lead.followUpDay} logged`);
    }
  };

  const outcomeStyle = {
    contacted: 'bg-slate-100 text-slate-600',
    'no-answer': 'bg-rose-50 text-rose-600',
    interested: 'bg-emerald-50 text-emerald-600',
    callback: 'bg-amber-50 text-amber-600',
  };

  return (
    <div className="space-y-5">
      {lead.isSunday && (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600">
          Today is Sunday - the day counter is paused. Follow-up Day {lead.followUpDay} continues on Monday.
        </p>
      )}

      {active ? (
        <form onSubmit={submit} className="space-y-4 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/70 to-violet-50/50 p-5">
          <p className="text-sm font-bold text-slate-800">
            {todayName()} · Follow-up Day {lead.followUpDay}
            {lead.followedUpToday && <span className="ml-2 text-emerald-600">(already logged today)</span>}
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Outcome">
              <select className={inputCls} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                <option value="contacted">Contacted</option>
                <option value="no-answer">No answer</option>
                <option value="interested">Interested</option>
                <option value="callback">Call back later</option>
              </select>
            </Field>
            <div className="sm:col-span-2">
              <Field label="Note">
                <input className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} placeholder="What was discussed?" />
              </Field>
            </div>
          </div>
          <button className={btnPrimary}>
            <Icon name="check" className="h-4 w-4" /> Log follow-up (Day {lead.followUpDay})
          </button>
        </form>
      ) : (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-slate-600">This lead is {lead.status}, so no more follow-ups are needed.</p>
      )}

      {lead.followUps.length === 0 ? (
        <Empty text="No follow-ups logged yet." icon="clock" />
      ) : (
        <ol className="relative space-y-3 border-l-2 border-slate-100 pl-5">
          {[...lead.followUps].reverse().map((f) => (
            <li key={f.id} className="relative">
              <span className="absolute -left-[29px] top-1 flex h-4 w-4 items-center justify-center rounded-full border-2 border-indigo-500 bg-white" />
              <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/70 bg-white p-3.5 shadow-sm">
                <div>
                  <p className="flex flex-wrap items-center gap-2 text-sm font-bold text-slate-800">
                    Day {f.day}
                    <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${outcomeStyle[f.outcome] || outcomeStyle.contacted}`}>{f.outcome}</span>
                    <span className="text-xs font-normal text-slate-400">{fmtDate(f.date)}</span>
                  </p>
                  {f.note && <p className="mt-1 text-sm text-slate-600">{f.note}</p>}
                </div>
                <button
                  className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600"
                  onClick={async () => (await askConfirm('This follow-up entry will be removed.', { title: 'Delete follow-up?' })) && act(`/followups/${f.id}`, 'DELETE')}
                  aria-label="Delete follow-up"
                >
                  <Icon name="trash" className="h-4 w-4" />
                </button>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function PitchTab({ lead, act }) {
  const [offer, setOffer] = useState(lead.pitch?.offer || '');
  const [note, setNote] = useState(lead.pitch?.note || '');

  const submit = async (e) => {
    e.preventDefault();
    if (await act('/pitch', 'POST', { offer, note })) notify.success('Pitch saved');
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      {lead.phone && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 ring-1 ring-inset ring-slate-200">
          <span className="text-sm text-slate-600">
            Contact <b className="text-slate-800">{lead.name}</b> · {lead.phone}
          </span>
          <ContactButtons phone={lead.phone} />
        </div>
      )}
      {lead.pitch && (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          Pitched on {fmtDate(lead.pitch.date)}. You can update the details below.
        </p>
      )}
      <Field label="What did you offer / pitch?">
        <input className={inputCls} value={offer} onChange={(e) => setOffer(e.target.value)} placeholder="e.g. Website + SEO package" />
      </Field>
      <Field label="Pitch notes (client reaction, objections...)">
        <textarea rows={4} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />
      </Field>
      <button className={btnPrimary}>{lead.pitch ? 'Update pitch' : 'Save pitch'}</button>
    </form>
  );
}

function CloseTab({ lead, act }) {
  if (lead.status === 'lost') {
    return (
      <div className="space-y-3">
        <p className="rounded-xl bg-rose-50 p-4 text-sm text-rose-700 ring-1 ring-inset ring-rose-200">
          This lead was marked as lost. {lead.lostReason && `Reason: ${lead.lostReason}`}
        </p>
        <button className={btnGhost} onClick={() => act('/reopen', 'POST')}>
          Re-open lead
        </button>
      </div>
    );
  }
  if (lead.status === 'closed') return <ManageDeal lead={lead} act={act} />;
  return <CloseForm lead={lead} act={act} />;
}

function PaidIntoSelect({ value, onChange }) {
  return (
    <select className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="acc-cash">Cash in Hand</option>
      <option value="acc-bank">Bank Account</option>
    </select>
  );
}

function CloseForm({ lead, act }) {
  const [rows, setRows] = useState([{ name: '', price: '' }]);
  const [paid, setPaid] = useState('');
  const [accountId, setAccountId] = useState('acc-cash');
  const [reason, setReason] = useState('');

  const setRow = (i, k, v) => setRows(rows.map((r, idx) => (idx === i ? { ...r, [k]: v } : r)));
  const total = rows.reduce((s, r) => s + (Number(r.price) || 0), 0);

  const close = async (e) => {
    e.preventDefault();
    const services = rows.filter((r) => r.name.trim());
    if (!services.length) return notify.error('Add at least one service');
    if (await act('/close', 'POST', { services, paid: Number(paid) || 0, accountId })) notify.success('Deal closed 🎉');
  };

  return (
    <div className="space-y-6">
      <form onSubmit={close} className="space-y-4">
        <SubHeading>Which services did {lead.name} take?</SubHeading>
        {rows.map((r, i) => (
          <div key={i} className="grid grid-cols-12 gap-2">
            <input className={`${inputCls} col-span-7`} placeholder="Service name" value={r.name} onChange={(e) => setRow(i, 'name', e.target.value)} />
            <input type="number" min="0" className={`${inputCls} col-span-4`} placeholder="Price" value={r.price} onChange={(e) => setRow(i, 'price', e.target.value)} />
            <button type="button" className="col-span-1 rounded-lg text-slate-300 transition hover:bg-rose-50 hover:text-rose-600" onClick={() => setRows(rows.length > 1 ? rows.filter((_, idx) => idx !== i) : rows)}>
              <Icon name="x" className="mx-auto h-4 w-4" />
            </button>
          </div>
        ))}
        <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline" onClick={() => setRows([...rows, { name: '', price: '' }])}>
          <Icon name="plus" className="h-4 w-4" /> Add another service
        </button>

        <div className="grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 sm:grid-cols-4">
          <div>
            <p className="text-xs font-semibold text-slate-500">Total</p>
            <p className="tnum text-lg font-bold text-slate-900">{money(total)}</p>
          </div>
          <Field label="Paid now">
            <input type="number" min="0" className={inputCls} value={paid} onChange={(e) => setPaid(e.target.value)} placeholder="0" />
          </Field>
          <Field label="Paid into">
            <PaidIntoSelect value={accountId} onChange={setAccountId} />
          </Field>
          <div>
            <p className="text-xs font-semibold text-slate-500">Pending</p>
            <p className="tnum text-lg font-bold text-amber-600">{money(Math.max(total - (Number(paid) || 0), 0))}</p>
          </div>
        </div>
        <button className={btnSuccess}>
          <Icon name="check" className="h-4 w-4" /> Close deal
        </button>
      </form>

      <div className="border-t border-slate-100 pt-5">
        <SubHeading>Deal not happening?</SubHeading>
        <div className="flex flex-col gap-2 sm:flex-row">
          <input className={inputCls} placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <button className={`${btnDanger} shrink-0`} onClick={() => act('/lost', 'POST', { reason })}>
            Mark as lost
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------------------ Payment receipt ----------------------------- */

// Built from the saved payment, so a receipt never creates a second record
function receiptData(lead, payment) {
  if (!payment) {
    const got = lead.payments.reduce((s, p) => s + Number(p.amount || 0), 0);
    return { no: `DTB-DUE-${lead.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`, paid: got, total: lead.totalAmount, remaining: Math.max(lead.totalAmount - got, 0) };
  }
  const list = [...lead.payments].sort((a, b) => a.date.slice(0, 10).localeCompare(b.date.slice(0, 10)));
  const index = list.findIndex((p) => p.id === payment.id);
  const paid = list.slice(0, index + 1).reduce((s, p) => s + Number(p.amount || 0), 0);
  return {
    no: `DTB-${payment.id.replace(/-/g, '').slice(0, 8).toUpperCase()}`,
    index: index + 1,
    paid,
    total: lead.totalAmount,
    remaining: Math.max(lead.totalAmount - paid, 0),
  };
}

function drawReceipt(lead, payment) {
  const r = receiptData(lead, payment);
  const W = 800;
  const H = 850 + lead.services.length * 36;
  const c = document.createElement('canvas');
  c.width = W * 2;
  c.height = H * 2;
  const g = c.getContext('2d');
  g.scale(2, 2);
  const navy = '#1b2a4a', gold = '#cfa54f', grey = '#64748b';
  const box = (x, y, w, h, color) => { g.fillStyle = color; g.fillRect(x, y, w, h); };
  const text = (t, x, y, size = 18, color = navy, weight = 400, align = 'left', max) => {
    g.font = `${weight} ${size}px Inter, 'Segoe UI', Arial, sans-serif`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(String(t), x, y, max);
  };
  const row = (label, value, y, bold) => {
    text(label, 48, y, 18, bold ? navy : grey, bold ? 700 : 400, 'left', 500);
    text(value, W - 48, y, 18, navy, bold ? 700 : 500, 'right');
  };
  box(0, 0, W, H, '#ffffff');
  box(0, 0, W, 130, navy);
  box(0, 130, W, 6, gold);
  text('Delta Tech Bridge', 48, 68, 32, '#ffffff', 700);
  text('deltatechbridge.com', 48, 100, 16, gold);
  text(payment ? 'Payment receipt' : 'Pending payment', W - 48, 68, 24, '#ffffff', 600, 'right');
  text(r.no, W - 48, 100, 16, gold, 600, 'right');

  text(payment ? 'Received from' : 'Due from', 48, 185, 15, grey);
  text(lead.name, 48, 214, 24, navy, 700, 'left', 450);
  text([lead.company, lead.phone].filter(Boolean).join(', '), 48, 240, 16, grey, 400, 'left', 450);
  text('Date', W - 48, 185, 15, grey, 400, 'right');
  text(fmtDate(payment ? payment.date : new Date().toISOString()), W - 48, 214, 20, navy, 600, 'right');

  box(48, 270, W - 96, 110, '#fbf7ea');
  box(48, 270, 6, 110, gold);
  text(payment ? 'Amount received' : 'Amount pending', 76, 308, 16, grey);
  text(money(payment ? payment.amount : r.remaining), 76, 352, 38, navy, 700);
  const method = payment?.accountId === 'acc-bank' ? 'Bank' : 'Cash';
  text(payment ? `Paid by ${method}, payment ${r.index} of ${lead.payments.length}` : 'Not yet received', W - 72, 330, 16, grey, 400, 'right');

  let y = 430;
  text('Services', 48, y, 15, grey);
  lead.services.forEach((s) => row(s.name, money(s.price), (y += 36)));
  box(48, (y += 24), W - 96, 1, '#e2e8f0');
  row('Total amount', money(r.total), (y += 40), true);
  if (payment) {
    row('Paid before this receipt', money(r.paid - payment.amount), (y += 36));
    row('This payment', money(payment.amount), (y += 36));
  }
  row('Total paid', money(r.paid), (y += 36), true);
  box(48, (y += 24), W - 96, 64, r.remaining ? navy : '#047857');
  text(r.remaining ? 'Remaining balance' : 'Paid in full', 72, y + 41, 20, '#ffffff', 600);
  text(money(r.remaining), W - 72, y + 41, 24, '#ffffff', 700, 'right');
  y += 110;
  if (payment?.note) text(`Note: ${payment.note}`, 48, y, 16, grey, 400, 'left', W - 96);
  text('Thank you for your business.', W / 2, H - 56, 18, navy, 600, 'center');
  text(payment ? 'This is a computer generated receipt.' : 'This is a payment reminder, not a receipt.', W / 2, H - 30, 14, grey, 400, 'center');
  return c;
}

function ReceiptModal({ lead, payment, onClose, onSave }) {
  const [edit, setEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const r = receiptData(lead, payment);
  const url = edit ? '' : drawReceipt(lead, payment).toDataURL('image/png');
  const file = `receipt-${r.no}.png`;
  const digits = phoneDigits(lead.phone);
  const message = [
    `Assalam o Alaikum ${lead.name},`,
    payment
      ? `Delta Tech Bridge received your payment of ${money(payment.amount)} on ${fmtDate(payment.date)}.`
      : `This is a friendly reminder that ${money(r.remaining)} is pending with Delta Tech Bridge.`,
    `Reference: ${r.no}`,
    `Total: ${money(r.total)}`,
    `Paid: ${money(r.paid)}`,
    `Remaining: ${money(r.remaining)}`,
    'Thank you!',
  ].join('\n');

  useEffect(() => {
    const h = (e) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, [onClose]);

  // Phone: share sheet with the image. Computer: copy the image, open the chat, then paste
  const share = async () => {
    const bytes = Uint8Array.from(atob(url.split(',')[1]), (ch) => ch.charCodeAt(0));
    const image = new File([bytes], file, { type: 'image/png' });
    try {
      if (/Android|iPhone|iPad/i.test(navigator.userAgent) && navigator.canShare?.({ files: [image] })) {
        await navigator.share({ files: [image], text: message });
        return;
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': image })]);
      notify.success('Receipt copied. In the WhatsApp chat press Ctrl+V, then Send.');
      window.open(digits ? `https://wa.me/${digits}` : 'https://web.whatsapp.com', '_blank', 'noopener');
    } catch (e) {
      if (e.name === 'AbortError') return;
      const link = document.createElement('a');
      link.href = url;
      link.download = file;
      link.click();
      notify.success('Receipt downloaded. Attach it in the WhatsApp chat.');
    }
  };
  const print = () => {
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<title>${r.no}</title><img src="${url}" style="width:100%;max-width:700px">`);
    w.document.close();
    const img = w.document.querySelector('img');
    img.onload = () => w.print();
  };

  const startEdit = () => setEdit({
    amount: payment.amount,
    date: ymdLocal(new Date(payment.date)),
    accountId: payment.accountId || 'acc-cash',
    note: payment.note || '',
  });
  const saveEdit = async (e) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const ok = await onSave(edit);
    setBusy(false);
    if (ok) {
      setEdit(null);
      notify.success('Receipt updated. Send it to the client again.');
    }
  };
  const change = (key) => (e) => setEdit({ ...edit, [key]: e.target.value });

  if (edit) {
    return createPortal(
      <Modal title="Edit receipt" subtitle={r.no} onClose={onClose}>
        <form onSubmit={saveEdit} className="space-y-3">
          <Field label="Amount received">
            <input type="number" min="1" className={inputCls} value={edit.amount} onChange={change('amount')} required />
          </Field>
          <Field label="Date">
            <input type="date" className={inputCls} value={edit.date} onChange={change('date')} required />
          </Field>
          <Field label="Paid into">
            <select className={inputCls} value={edit.accountId} onChange={change('accountId')}>
              <option value="acc-cash">Cash</option>
              <option value="acc-bank">Bank</option>
            </select>
          </Field>
          <Field label="Note">
            <input className={inputCls} value={edit.note} onChange={change('note')} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" className={btnGhost} onClick={() => setEdit(null)}>Cancel</button>
            <button className={btnPrimary} disabled={busy}>{busy ? 'Saving...' : 'Save changes'}</button>
          </div>
        </form>
      </Modal>,
      document.body
    );
  }

  return createPortal(
    <Modal title={payment ? 'Receipt' : 'Pending payment slip'} subtitle={r.no} onClose={onClose}>
      <img src={url} alt={`Receipt ${r.no}`} className="w-full rounded-xl border border-slate-200" />
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button type="button" className={`${btnPrimary} col-span-2`} onClick={share}>Send receipt on WhatsApp</button>
        {digits ? (
          <a className={btnGhost} href={`https://wa.me/${digits}?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">Text only</a>
        ) : (
          <button type="button" className={btnGhost} disabled>No phone number</button>
        )}
        <a className={btnGhost} href={url} download={file}>Download</a>
        <button type="button" className={btnGhost} onClick={print}>Print</button>
        {payment && <button type="button" className={`${btnGhost} col-span-2`} onClick={startEdit}>Edit receipt</button>}
      </div>
    </Modal>,
    document.body
  );
}

function ManageDeal({ lead, act }) {
  const [receipt, setReceipt] = useState(null);
  const [saving, setSaving] = useState(false);
  const [svc, setSvc] = useState({ name: '', price: '' });
  const [pay, setPay] = useState({ amount: '', note: '', date: todayInput(), accountId: 'acc-cash' });
  const [editSvc, setEditSvc] = useState(null);
  const [editPay, setEditPay] = useState(null);
  const [closeDate, setCloseDate] = useState(lead.closedAt ? ymdLocal(new Date(lead.closedAt)) : '');

  const saveService = async (e) => {
    e.preventDefault();
    if (await act(`/services/${editSvc.id}`, 'PUT', editSvc)) {
      notify.success('Service updated');
      setEditSvc(null);
    }
  };
  const savePayment = async (e) => {
    e.preventDefault();
    if (await act(`/payments/${editPay.id}`, 'PUT', editPay)) {
      notify.success('Payment updated');
      setEditPay(null);
    }
  };
  const saveCloseDate = async () => {
    if (await act('/deal', 'PUT', { closedAt: closeDate })) notify.success('Close date updated');
  };

  const addService = async (e) => {
    e.preventDefault();
    if (await act('/services', 'POST', svc)) setSvc({ name: '', price: '' });
  };
  const addPayment = async (e) => {
    e.preventDefault();
    if (saving) return;
    setSaving(true);
    const ok = await act('/payments', 'POST', pay);
    setSaving(false);
    if (ok) {
      notify.success('Payment recorded');
      setPay({ amount: '', note: '', date: todayInput(), accountId: pay.accountId });
    }
  };

  const pct = lead.totalAmount ? Math.min(100, Math.round((lead.paid / lead.totalAmount) * 100)) : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Total" value={money(lead.totalAmount)} />
        <StatCard label="Paid" value={money(lead.paid)} tone="green" />
        <StatCard label="Pending" value={money(lead.pending)} tone={lead.pending > 0 ? 'amber' : 'green'} />
      </div>
      <div>
        <div className="mb-1 flex justify-between text-xs font-medium text-slate-500">
          <span>Payment progress</span>
          <span>{pct}%</span>
        </div>
        <div className="h-2.5 overflow-hidden rounded-full bg-slate-100">
          <div className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-emerald-600 transition-all" style={{ width: `${pct}%` }} />
        </div>
      </div>

      {lead.closedAt && (
        <div className="flex flex-wrap items-end gap-2">
          <div className="w-48">
            <Field label="Deal closed on">
              <input type="date" className={inputCls} value={closeDate} onChange={(e) => setCloseDate(e.target.value)} />
            </Field>
          </div>
          <button type="button" className={btnGhost} disabled={!closeDate || closeDate === ymdLocal(new Date(lead.closedAt))} onClick={saveCloseDate}>
            Save date
          </button>
        </div>
      )}

      <div>
        <SubHeading>Services taken</SubHeading>
        {lead.services.length === 0 ? (
          <Empty text="No services added." icon="receipt" />
        ) : (
          <ul className="space-y-2">
            {lead.services.map((s) =>
              editSvc?.id === s.id ? (
                <li key={s.id}>
                  <form onSubmit={saveService} className="grid grid-cols-12 gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                    <input className={`${inputCls} col-span-12 sm:col-span-5`} value={editSvc.name} onChange={(e) => setEditSvc({ ...editSvc, name: e.target.value })} required />
                    <input type="number" min="0" className={`${inputCls} col-span-6 sm:col-span-3`} value={editSvc.price} onChange={(e) => setEditSvc({ ...editSvc, price: e.target.value })} required />
                    <button className={`${btnPrimary} col-span-3 sm:col-span-2`}>Save</button>
                    <button type="button" className={`${btnGhost} col-span-3 sm:col-span-2`} onClick={() => setEditSvc(null)}>Cancel</button>
                  </form>
                </li>
              ) : (
                <li key={s.id} className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white px-4 py-2.5 text-sm shadow-sm">
                  <span className="font-medium text-slate-800">{s.name}</span>
                  <span className="flex items-center gap-3">
                    <b className="tnum">{money(s.price)}</b>
                    <button className="rounded-lg p-1 text-slate-300 transition hover:bg-indigo-50 hover:text-indigo-600" onClick={() => setEditSvc({ id: s.id, name: s.name, price: s.price })} aria-label="Edit service">
                      <Icon name="edit" className="h-4 w-4" />
                    </button>
                    <button className="rounded-lg p-1 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600" onClick={() => act(`/services/${s.id}`, 'DELETE')} aria-label="Remove service">
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              )
            )}
          </ul>
        )}
        <form onSubmit={addService} className="mt-3 grid grid-cols-12 gap-2">
          <input className={`${inputCls} col-span-12 sm:col-span-6`} placeholder="Service name" value={svc.name} onChange={(e) => setSvc({ ...svc, name: e.target.value })} required />
          <input type="number" min="0" className={`${inputCls} col-span-7 sm:col-span-3`} placeholder="Price" value={svc.price} onChange={(e) => setSvc({ ...svc, price: e.target.value })} required />
          <button className={`${btnPrimary} col-span-5 sm:col-span-3`}>Add service</button>
        </form>
      </div>

      <div>
        <SubHeading>Payments received</SubHeading>
        {lead.payments.length === 0 ? (
          <Empty text="No payments yet." icon="wallet" />
        ) : (
          <ul className="space-y-2">
            {[...lead.payments].reverse().map((p) =>
              editPay?.id === p.id ? (
                <li key={p.id}>
                  <form onSubmit={savePayment} className="grid grid-cols-12 gap-2 rounded-xl border border-indigo-200 bg-indigo-50/40 p-3">
                    <input type="number" min="1" className={`${inputCls} col-span-6 sm:col-span-3`} value={editPay.amount} onChange={(e) => setEditPay({ ...editPay, amount: e.target.value })} required />
                    <input type="date" className={`${inputCls} col-span-6 sm:col-span-3`} value={editPay.date} onChange={(e) => setEditPay({ ...editPay, date: e.target.value })} required />
                    <div className="col-span-12 sm:col-span-3">
                      <PaidIntoSelect value={editPay.accountId} onChange={(v) => setEditPay({ ...editPay, accountId: v })} />
                    </div>
                    <input className={`${inputCls} col-span-12 sm:col-span-3`} placeholder="Note" value={editPay.note} onChange={(e) => setEditPay({ ...editPay, note: e.target.value })} />
                    <button className={`${btnPrimary} col-span-6 sm:col-span-3`}>Save</button>
                    <button type="button" className={`${btnGhost} col-span-6 sm:col-span-3`} onClick={() => setEditPay(null)}>Cancel</button>
                  </form>
                </li>
              ) : (
                <li key={p.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/70 bg-white px-4 py-2.5 text-sm shadow-sm">
                  <span className="text-slate-600">
                    {fmtDate(p.date)}
                    <span className="mx-2 rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold text-slate-600">{p.accountId === 'acc-bank' ? 'Bank' : 'Cash'}</span>
                    {p.note}
                  </span>
                  <span className="flex items-center gap-3">
                    <b className="tnum text-emerald-600">{money(p.amount)}</b>
                    <button type="button" className="rounded-lg bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-indigo-700 hover:bg-indigo-100" onClick={() => setReceipt(p)}>
                      Receipt
                    </button>
                    <button
                      className="rounded-lg p-1 text-slate-300 transition hover:bg-indigo-50 hover:text-indigo-600"
                      onClick={() => setEditPay({ id: p.id, amount: p.amount, date: ymdLocal(new Date(p.date)), accountId: p.accountId || 'acc-cash', note: p.note || '' })}
                      aria-label="Edit payment"
                    >
                      <Icon name="edit" className="h-4 w-4" />
                    </button>
                    <button
                      className="rounded-lg p-1 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600"
                      onClick={async () => (await askConfirm('This payment will be removed from the lead and from Accounts.', { title: 'Delete payment?' })) && act(`/payments/${p.id}`, 'DELETE')}
                      aria-label="Delete payment"
                    >
                      <Icon name="trash" className="h-4 w-4" />
                    </button>
                  </span>
                </li>
              )
            )}
          </ul>
        )}
        <form onSubmit={addPayment} className="mt-3 grid grid-cols-12 gap-2">
          <input type="number" min="1" className={`${inputCls} col-span-6 sm:col-span-3`} placeholder="Amount" value={pay.amount} onChange={(e) => setPay({ ...pay, amount: e.target.value })} required />
          <input type="date" className={`${inputCls} col-span-6 sm:col-span-3`} value={pay.date} onChange={(e) => setPay({ ...pay, date: e.target.value })} />
          <div className="col-span-12 sm:col-span-3">
            <PaidIntoSelect value={pay.accountId} onChange={(v) => setPay({ ...pay, accountId: v })} />
          </div>
          <input className={`${inputCls} col-span-8 sm:col-span-2`} placeholder="Note" value={pay.note} onChange={(e) => setPay({ ...pay, note: e.target.value })} />
          <button className={`${btnPrimary} col-span-4 sm:col-span-1`} disabled={saving}>{saving ? '...' : 'Add'}</button>
        </form>
      </div>
      {receipt && (
        <ReceiptModal
          lead={lead}
          payment={lead.payments.find((p) => p.id === receipt.id) || receipt}
          onClose={() => setReceipt(null)}
          onSave={(form) => act(`/payments/${receipt.id}`, 'PUT', form)}
        />
      )}
    </div>
  );
}

/* ========================================================================== */
/*                             Dashboard & Leads pages                         */
/* ========================================================================== */

function Dashboard({ user, refreshKey, onOpen }) {
  const [data, setData] = useState(null);
  const [sum, setSum] = useState(null);
  const [month, setMonth] = useState(thisMonth());

  useEffect(() => {
    const q = month ? `?month=${month}` : '';
    api('/dashboard' + q).then(setData).catch(fail);
    if (user.role === 'admin') api('/accounts/summary' + q).then(setSum).catch(() => {});
  }, [refreshKey, user.role, month]);

  if (!data) return <Spinner />;

  return (
    <div className="space-y-8">
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 p-6 text-white shadow-lg shadow-indigo-500/20 sm:p-8">
        <div className="absolute -right-10 -top-10 h-48 w-48 rounded-full bg-white/10 blur-2xl" />
        <div className="absolute -bottom-16 right-24 h-40 w-40 rounded-full bg-violet-300/20 blur-2xl" />
        <p className="relative text-sm font-medium text-indigo-100">{todayLong()}</p>
        <h3 className="relative mt-1 text-2xl font-extrabold tracking-tight sm:text-3xl">
          {greeting()}, {user.name.split(' ')[0]} 👋
        </h3>
        <p className="relative mt-2 text-sm text-indigo-100">
          {data.isSunday
            ? 'It is Sunday - follow-ups are paused. Enjoy your day off!'
            : data.dueToday.length > 0
            ? `You have ${data.dueToday.length} follow-up${data.dueToday.length > 1 ? 's' : ''} waiting for today.`
            : 'All follow-ups are done for today. Great work!'}
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-base font-bold text-slate-900">
          {month ? new Date(`${month}-01T12:00:00`).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }) : 'All time'}
        </h3>
        <MonthPicker value={month} onChange={setMonth} />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard label={month ? 'Leads added' : 'Total leads'} value={data.counts.total} icon="users" />
        <StatCard label="New" value={data.counts.new} tone="indigo" icon="plus" />
        <StatCard label="Pitched" value={data.counts.pitched} tone="amber" icon="megaphone" />
        <StatCard label="Closed" value={data.counts.closed} tone="green" icon="check" />
        <StatCard label="Lost" value={data.counts.lost} tone="red" icon="x" />
      </div>

      {sum && (
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard label={month ? 'Sales (deals closed)' : 'Total sales'} value={money(sum.totalSales)} icon="trend" />
          <StatCard label="Received" value={money(sum.leadReceived)} tone="green" icon="wallet" />
          <StatCard label="Pending" value={money(sum.totalPending)} tone="amber" icon="clock" />
          <StatCard label="Net profit" value={money(sum.netProfit)} tone={sum.netProfit >= 0 ? 'green' : 'red'} icon="bank" />
        </div>
      )}

      <div>
        <h3 className="mb-3 flex items-center gap-2 text-base font-bold text-slate-900">
          <Icon name="calendar" className="h-5 w-5 text-indigo-600" /> Follow-ups due today
        </h3>
        {data.isSunday ? (
          <Empty text="Today is Sunday - no follow-ups. See you on Monday!" icon="calendar" />
        ) : data.dueToday.length === 0 ? (
          <Empty text="All follow-ups are done for today 🎉" icon="check" />
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {data.dueToday.map((l) => (
              <div key={l.id} className={`${cardCls} transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md`}>
              <button onClick={() => onOpen(l.id)} className="group flex w-full items-center gap-3 p-4 text-left">
                <Avatar name={l.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{l.name}</p>
                  <p className="truncate text-sm text-slate-500">{l.phone || 'No phone'}</p>
                </div>
                <div className="flex flex-col items-end gap-1.5">
                  <span className="rounded-full bg-orange-50 px-2.5 py-0.5 text-xs font-bold text-orange-700 ring-1 ring-inset ring-orange-600/20">Day {l.followUpDay}</span>
                  <StatusBadge status={l.status} />
                </div>
              </button>
              {l.phone && (
                <div className="border-t border-slate-100 px-4 py-2.5">
                  <ContactButtons phone={l.phone} />
                </div>
              )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Leads({ refreshKey, onOpen, onChanged }) {
  const [leads, setLeads] = useState([]);
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [showAdd, setShowAdd] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const t = setTimeout(() => {
      api('/leads?' + new URLSearchParams({ status, search, month }))
        .then(setLeads)
        .catch(fail)
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [status, search, month, refreshKey]);

  const filters = [
    { id: '', label: 'All' },
    { id: 'new', label: 'New' },
    { id: 'pitched', label: 'Pitched' },
    { id: 'closed', label: 'Closed' },
    { id: 'lost', label: 'Lost' },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-80">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-10`} placeholder="Search name, phone, company..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <div className="flex flex-wrap gap-2">
          <ImportButton kind="leads" onDone={onChanged} />
          <ExportButton
            name="leads"
            head={['Name', 'Company', 'Phone', 'Email', 'Source', 'Status', 'Added', 'Total', 'Paid', 'Pending', 'Notes']}
            rows={leads.map((l) => [l.name, l.company, l.phone, l.email, l.source, l.status, l.createdAt.slice(0, 10), l.totalAmount, l.paid, l.pending, l.notes])}
          />
          <button className={btnPrimary} onClick={() => setShowAdd(true)}>
            <Icon name="plus" className="h-4 w-4" /> Add lead
          </button>
        </div>
      </div>

      <MonthPicker value={month} onChange={setMonth} />

      <div className="flex gap-2 overflow-x-auto pb-1">
        {filters.map((f) => (
          <button
            key={f.id}
            onClick={() => setStatus(f.id)}
            className={`whitespace-nowrap rounded-full px-4 py-1.5 text-sm font-semibold transition ${
              status === f.id ? 'bg-slate-900 text-white shadow-sm' : 'bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {loading ? (
        <Spinner />
      ) : leads.length === 0 ? (
        <Empty
          text="No leads found. Add your first lead to start the follow-up system."
          icon="users"
          action={
            <button className={`${btnPrimary} mt-4`} onClick={() => setShowAdd(true)}>
              <Icon name="plus" className="h-4 w-4" /> Add lead
            </button>
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {leads.map((l) => (
            <div key={l.id} className={`${cardCls} transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md`}>
              <button onClick={() => onOpen(l.id)} className="block w-full p-4 text-left">
              <div className="flex items-start gap-3">
                <Avatar name={l.name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-slate-900">{l.name}</p>
                  <p className="truncate text-sm text-slate-500">{l.company || l.phone || '—'}</p>
                </div>
                <StatusBadge status={l.status} />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <DayBadge lead={l} />
                <span className="text-xs text-slate-400">Added {fmtDate(l.createdAt)}</span>
              </div>
              {l.status === 'closed' && (
                <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-50 p-3 text-xs">
                  <div>
                    <p className="text-slate-500">Total</p>
                    <p className="tnum font-bold text-slate-900">{money(l.totalAmount)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Paid</p>
                    <p className="tnum font-bold text-emerald-600">{money(l.paid)}</p>
                  </div>
                  <div>
                    <p className="text-slate-500">Pending</p>
                    <p className="tnum font-bold text-amber-600">{money(l.pending)}</p>
                  </div>
                </div>
              )}
              </button>
              {l.phone && (l.status === 'new' || l.status === 'pitched') && (
                <div className="border-t border-slate-100 px-4 py-2.5">
                  <ContactButtons phone={l.phone} />
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {showAdd && <LeadFormModal onClose={() => setShowAdd(false)} onSaved={onChanged} />}
    </div>
  );
}

/* ========================================================================== */
/*                               ACCOUNTS MODULE                               */
/* ========================================================================== */

function printVoucher(v) {
  const w = window.open('', '_blank', 'width=820,height=900');
  if (!w) return notify.error('Please allow pop-ups to print');
  const rows = v.lines
    .map(
      (l) =>
        `<tr><td>${esc(l.accountCode)} - ${esc(l.accountName)}</td><td>${esc(l.narration)}</td>` +
        `<td class="r">${l.debit ? money(l.debit) : ''}</td><td class="r">${l.credit ? money(l.credit) : ''}</td></tr>`
    )
    .join('');
  w.document.write(`<!doctype html><html><head><title>${esc(v.voucherNo)}</title>
  <style>
    body{font-family:Arial,sans-serif;padding:32px;color:#1e293b}
    h1{margin:0 0 4px;font-size:22px} .muted{color:#64748b;font-size:13px}
    table{width:100%;border-collapse:collapse;margin-top:18px}
    th,td{border:1px solid #cbd5e1;padding:8px;font-size:13px;text-align:left}
    th{background:#f1f5f9} .r{text-align:right} .meta{display:flex;justify-content:space-between;margin-top:16px;font-size:13px}
    .sign{display:flex;justify-content:space-between;margin-top:70px;font-size:12px}
    .sign div{border-top:1px solid #94a3b8;padding-top:6px;width:30%;text-align:center}
  </style></head><body>
    <h1>${esc(v.typeLabel)}</h1>
    <div class="muted">Voucher No: <b>${esc(v.voucherNo)}</b></div>
    <div class="meta"><div>Date: <b>${esc(fmtDate(v.date))}</b><br/>Party: <b>${esc(v.party || '-')}</b></div>
    <div>${v.cashAccountName ? 'Cash/Bank: <b>' + esc(v.cashAccountName) + '</b><br/>' : ''}Reference: <b>${esc(v.reference || '-')}</b></div></div>
    <table><thead><tr><th>Account</th><th>Narration</th><th class="r">Debit</th><th class="r">Credit</th></tr></thead>
    <tbody>${rows}<tr><th colspan="2" class="r">Total</th><th class="r">${money(v.amount)}</th><th class="r">${money(v.amount)}</th></tr></tbody></table>
    <p class="muted">Narration: ${esc(v.narration || '-')}</p>
    <div class="sign"><div>Prepared by</div><div>Approved by</div><div>Received by</div></div>
  </body></html>`);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
}

const blankSimple = () => [{ accountId: '', amount: '', narration: '' }];
const blankJournal = () => [
  { accountId: '', debit: '', credit: '', narration: '' },
  { accountId: '', debit: '', credit: '', narration: '' },
];

function VoucherFormModal({ voucher, initialType, accounts, onClose, onSaved }) {
  const editing = !!voucher;
  const [type, setType] = useState(voucher?.type || initialType || 'credit');
  const [date, setDate] = useState(voucher?.date || todayInput());
  const [party, setParty] = useState(voucher?.party || '');
  const [reference, setReference] = useState(voucher?.reference || '');
  const [narration, setNarration] = useState(voucher?.narration || '');
  const [cashAccountId, setCashAccountId] = useState(voucher?.cashAccountId || 'acc-cash');
  const [saving, setSaving] = useState(false);
  const [items, setItems] = useState(() => {
    if (!voucher) return initialType === 'journal' ? blankJournal() : blankSimple();
    if (voucher.type === 'journal')
      return voucher.lines.map((l) => ({ accountId: l.accountId, debit: l.debit || '', credit: l.credit || '', narration: l.narration || '' }));
    return voucher.items.map((l) => ({ accountId: l.accountId, amount: l.debit || l.credit || '', narration: l.narration || '' }));
  });

  const isJournal = type === 'journal';
  const assets = accounts.filter((a) => a.type === 'asset' && a.id !== 'acc-ar');

  const changeType = (t) => {
    setType(t);
    setItems(t === 'journal' ? blankJournal() : blankSimple());
  };
  const setItem = (i, patch) => setItems(items.map((it, idx) => (idx === i ? { ...it, ...patch } : it)));
  const addRow = () => setItems([...items, isJournal ? { accountId: '', debit: '', credit: '', narration: '' } : { accountId: '', amount: '', narration: '' }]);
  const removeRow = (i) => setItems(items.length > (isJournal ? 2 : 1) ? items.filter((_, idx) => idx !== i) : items);

  const total = items.reduce((s, it) => s + (Number(it.amount) || 0), 0);
  const dr = items.reduce((s, it) => s + (Number(it.debit) || 0), 0);
  const cr = items.reduce((s, it) => s + (Number(it.credit) || 0), 0);
  const diff = Math.round((dr - cr) * 100) / 100;

  const labels = {
    credit: { cash: 'Received into', line: 'Received from / Account credited', title: 'Credit Voucher (Money In)' },
    debit: { cash: 'Paid from', line: 'Paid to / Account debited', title: 'Debit Voucher (Money Out)' },
    journal: { title: 'Journal Voucher' },
  }[type];

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const body = isJournal
        ? { type, date, party, reference, narration, items }
        : { type, date, party, reference, narration, cashAccountId, items };
      if (editing) await api(`/accounts/vouchers/${encodeURIComponent(voucher.id)}`, { method: 'PUT', body });
      else await api('/accounts/vouchers', { method: 'POST', body });
      notify.success(editing ? 'Voucher updated' : 'Voucher saved');
      onSaved();
      onClose();
    } catch (err) {
      fail(err);
    }
    setSaving(false);
  };

  return (
    <Modal title={editing ? `Edit ${voucher.voucherNo}` : `New ${labels.title}`} onClose={onClose} wide>
      <form onSubmit={submit} className="space-y-5">
        {!editing && (
          <div className="grid grid-cols-3 gap-2 rounded-xl bg-slate-100 p-1">
            {[
              ['credit', 'Credit (In)', 'bg-emerald-600'],
              ['debit', 'Debit (Out)', 'bg-rose-600'],
              ['journal', 'Journal', 'bg-indigo-600'],
            ].map(([t, label, active]) => (
              <button key={t} type="button" onClick={() => changeType(t)} className={`rounded-lg py-2 text-sm font-semibold transition ${type === t ? `${active} text-white shadow-sm` : 'text-slate-600 hover:text-slate-900'}`}>
                {label}
              </button>
            ))}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="Date">
            <input type="date" className={inputCls} value={date} onChange={(e) => setDate(e.target.value)} required />
          </Field>
          <Field label="Party / Name">
            <input className={inputCls} value={party} onChange={(e) => setParty(e.target.value)} placeholder="Optional" />
          </Field>
          <Field label="Reference (cheque / slip no)">
            <input className={inputCls} value={reference} onChange={(e) => setReference(e.target.value)} placeholder="Optional" />
          </Field>
        </div>

        {!isJournal && (
          <Field label={labels.cash}>
            <select className={inputCls} value={cashAccountId} onChange={(e) => setCashAccountId(e.target.value)}>
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} - {a.name}
                </option>
              ))}
            </select>
          </Field>
        )}

        <div className="space-y-3">
          <SubHeading>{isJournal ? 'Journal lines' : labels.line}</SubHeading>
          {items.map((it, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-3">
              <div className="col-span-12 sm:col-span-5">
                <AccountSelect accounts={accounts} value={it.accountId} exclude={!isJournal ? cashAccountId : undefined} voucherType={type} onChange={(v) => setItem(i, { accountId: v })} />
              </div>
              {isJournal ? (
                <>
                  <input type="number" min="0" step="0.01" className={`${inputCls} col-span-6 sm:col-span-2`} placeholder="Debit" value={it.debit} onChange={(e) => setItem(i, { debit: e.target.value, credit: e.target.value ? '' : it.credit })} />
                  <input type="number" min="0" step="0.01" className={`${inputCls} col-span-6 sm:col-span-2`} placeholder="Credit" value={it.credit} onChange={(e) => setItem(i, { credit: e.target.value, debit: e.target.value ? '' : it.debit })} />
                </>
              ) : (
                <input type="number" min="0" step="0.01" className={`${inputCls} col-span-12 sm:col-span-4`} placeholder="Amount" value={it.amount} onChange={(e) => setItem(i, { amount: e.target.value })} />
              )}
              <input className={`${inputCls} col-span-10 sm:col-span-2`} placeholder="Note" value={it.narration} onChange={(e) => setItem(i, { narration: e.target.value })} />
              <button type="button" className="col-span-2 rounded-lg text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 sm:col-span-1" onClick={() => removeRow(i)}>
                <Icon name="x" className="mx-auto h-4 w-4" />
              </button>
            </div>
          ))}
          <button type="button" className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-600 hover:underline" onClick={addRow}>
            <Icon name="plus" className="h-4 w-4" /> Add line
          </button>
        </div>

        {isJournal ? (
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl bg-slate-50 p-4 text-sm">
            <span>
              Debit: <b className="tnum">{money(dr)}</b>
            </span>
            <span>
              Credit: <b className="tnum">{money(cr)}</b>
            </span>
            {dr === cr && dr > 0 ? <span className="font-semibold text-emerald-600">✓ Balanced</span> : <span className="font-semibold text-rose-600">Difference: {money(Math.abs(diff))}</span>}
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-50 p-4 text-sm">
            Total: <b className={`tnum text-base ${type === 'credit' ? 'text-emerald-600' : 'text-rose-600'}`}>{money(total)}</b>
          </div>
        )}

        {!isJournal &&
          items
            .map((it) => assets.find((a) => a.id === it.accountId))
            .filter(Boolean)
            .map((a, i) => {
              const cashName = assets.find((x) => x.id === cashAccountId)?.name;
              const [from, to] = type === 'credit' ? [a.name, cashName] : [cashName, a.name];
              return (
                <p key={i} className="rounded-xl bg-amber-50 px-4 py-3 text-sm font-medium text-amber-800 ring-1 ring-inset ring-amber-200">
                  Please note: money will move from <b>{from}</b> to <b>{to}</b>.
                </p>
              );
            })}

        <Field label="Narration / Description">
          <textarea rows={2} className={inputCls} value={narration} onChange={(e) => setNarration(e.target.value)} />
        </Field>

        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button className={btnPrimary} disabled={saving}>
            {saving ? 'Saving...' : editing ? 'Save changes' : 'Save voucher'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function VoucherViewModal({ id, onClose, onEdit, onChanged, onOpenLead }) {
  const [v, setV] = useState(null);

  useEffect(() => {
    api(`/accounts/vouchers/${encodeURIComponent(id)}`)
      .then(setV)
      .catch((e) => {
        fail(e);
        onClose();
      });
  }, [id]); // eslint-disable-line

  const remove = async () => {
    if (!(await askConfirm(`${v.voucherNo} will be deleted. This cannot be undone.`, { title: 'Delete voucher?' }))) return;
    try {
      await api(`/accounts/vouchers/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
      notify.success('Voucher deleted');
      onChanged();
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  if (!v) {
    return (
      <Modal title="Loading..." onClose={onClose}>
        <Spinner small />
      </Modal>
    );
  }

  return (
    <Modal title={v.voucherNo} subtitle={v.typeLabel} onClose={onClose} wide>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <VoucherBadge type={v.type} />
        {v.system && <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-500">Auto-generated from lead</span>}
      </div>

      <div className="mb-5 grid grid-cols-1 gap-3 rounded-2xl bg-slate-50 p-4 text-sm sm:grid-cols-2">
        <p><span className="text-slate-500">Date:</span> <b>{fmtDate(v.date)}</b></p>
        <p><span className="text-slate-500">Party:</span> <b>{v.party || '—'}</b></p>
        {v.cashAccountName && (
          <p><span className="text-slate-500">{v.type === 'credit' ? 'Received into:' : 'Paid from:'}</span> <b>{v.cashAccountName}</b></p>
        )}
        <p><span className="text-slate-500">Reference:</span> <b>{v.reference || '—'}</b></p>
        <p className="sm:col-span-2"><span className="text-slate-500">Narration:</span> {v.narration || '—'}</p>
      </div>

      <div className="overflow-x-auto rounded-2xl border border-slate-200/70">
        <table className="w-full min-w-[520px] text-left text-sm">
          <thead className="bg-slate-50">
            <tr>
              <th className={thCls}>Account</th>
              <th className={thCls}>Note</th>
              <th className={`${thCls} text-right`}>Debit</th>
              <th className={`${thCls} text-right`}>Credit</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {v.lines.map((l, i) => (
              <tr key={i}>
                <td className="px-3 py-2.5 text-slate-800"><span className="text-slate-400">{l.accountCode}</span> {l.accountName}</td>
                <td className="px-3 py-2.5 text-slate-500">{l.narration}</td>
                <td className="tnum px-3 py-2.5 text-right">{l.debit ? money(l.debit) : ''}</td>
                <td className="tnum px-3 py-2.5 text-right">{l.credit ? money(l.credit) : ''}</td>
              </tr>
            ))}
            <tr className="bg-slate-50 font-bold">
              <td className="px-3 py-2.5" colSpan={2}>Total</td>
              <td className="tnum px-3 py-2.5 text-right">{money(v.amount)}</td>
              <td className="tnum px-3 py-2.5 text-right">{money(v.amount)}</td>
            </tr>
          </tbody>
        </table>
      </div>

      {v.system && (
        <p className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          This voucher is created automatically from a lead, so it cannot be edited here. To change it, edit the service or payment on the lead.
        </p>
      )}

      <div className="mt-6 flex flex-wrap justify-end gap-2">
        <button className={btnGhost} onClick={() => printVoucher(v)}>
          <Icon name="printer" className="h-4 w-4" /> Print / PDF
        </button>
        {v.system && v.leadId && (
          <button className={btnGhost} onClick={() => { onClose(); onOpenLead(v.leadId); }}>
            Open lead
          </button>
        )}
        {v.editable && (
          <>
            <button className={btnGhost} onClick={() => onEdit(v)}>
              <Icon name="edit" className="h-4 w-4" /> Edit
            </button>
            <button className={btnDanger} onClick={remove}>
              <Icon name="trash" className="h-4 w-4" /> Delete
            </button>
          </>
        )}
      </div>
    </Modal>
  );
}

function VouchersTab({ accounts, refreshKey, onChanged, openView, openNew, openEdit }) {
  const [filters, setFilters] = useState({ type: '', from: '', to: '', accountId: '', search: '' });
  const [data, setData] = useState({ vouchers: [], count: 0, totalAmount: 0 });
  const [loading, setLoading] = useState(true);
  const setF = (patch) => setFilters({ ...filters, ...patch });
  const chip = 'rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-200';

  useEffect(() => {
    const params = new URLSearchParams();
    Object.entries(filters).forEach(([k, v]) => v && params.set(k, v));
    const t = setTimeout(() => {
      api('/accounts/vouchers?' + params)
        .then(setData)
        .catch(fail)
        .finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [filters, refreshKey]);

  const remove = async (v) => {
    if (!(await askConfirm(`${v.voucherNo} will be deleted. This cannot be undone.`, { title: 'Delete voucher?' }))) return;
    try {
      await api(`/accounts/vouchers/${encodeURIComponent(v.id)}`, { method: 'DELETE' });
      notify.success('Voucher deleted');
      onChanged();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        <button className={btnSuccess} onClick={() => openNew('credit')}>
          <Icon name="plus" className="h-4 w-4" /> Credit voucher
        </button>
        <button className={btnDanger} onClick={() => openNew('debit')}>
          <Icon name="plus" className="h-4 w-4" /> Debit voucher
        </button>
        <button className={btnPrimary} onClick={() => openNew('journal')}>
          <Icon name="plus" className="h-4 w-4" /> Journal voucher
        </button>
        <ImportButton kind="vouchers" onDone={onChanged} />
        <ExportButton
          name="vouchers"
          head={['Date', 'Voucher No', 'Type', 'Party', 'Reference', 'Narration', 'Account Code', 'Account', 'Debit', 'Credit']}
          rows={data.vouchers.flatMap((v) => v.lines.map((l) => [v.date, v.voucherNo, v.typeLabel, v.party, v.reference, l.narration || v.narration, l.accountCode, l.accountName, l.debit, l.credit]))}
        />
      </div>

      <div className={`${cardCls} grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5`}>
        <Field label="Type">
          <select className={inputCls} value={filters.type} onChange={(e) => setF({ type: e.target.value })}>
            <option value="">All types</option>
            <option value="credit">Credit vouchers</option>
            <option value="debit">Debit vouchers</option>
            <option value="journal">Journal vouchers</option>
            <option value="sale">Sales invoices</option>
          </select>
        </Field>
        <Field label="From">
          <input type="date" className={inputCls} value={filters.from} onChange={(e) => setF({ from: e.target.value })} />
        </Field>
        <Field label="To">
          <input type="date" className={inputCls} value={filters.to} onChange={(e) => setF({ to: e.target.value })} />
        </Field>
        <Field label="Account">
          <AccountSelect accounts={accounts} value={filters.accountId} onChange={(v) => setF({ accountId: v })} placeholder="All accounts" />
        </Field>
        <Field label="Search">
          <input className={inputCls} placeholder="No, party, narration..." value={filters.search} onChange={(e) => setF({ search: e.target.value })} />
        </Field>
        <div className="flex flex-wrap gap-2 sm:col-span-2 lg:col-span-5">
          <button className={chip} onClick={() => setF({ from: todayInput(), to: todayInput() })}>Day book (today)</button>
          <button className={chip} onClick={() => setF({ from: monthStart(), to: todayInput() })}>This month</button>
          <button className={chip} onClick={() => setFilters({ type: '', from: '', to: '', accountId: '', search: '' })}>Clear filters</button>
        </div>
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {loading ? (
          <Spinner small />
        ) : data.vouchers.length === 0 ? (
          <div className="p-6">
            <Empty text="No vouchers found." icon="receipt" />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Voucher #</th>
                  <th className={thCls}>Type</th>
                  <th className={thCls}>Party / Narration</th>
                  <th className={`${thCls} text-right`}>Amount</th>
                  <th className={`${thCls} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.vouchers.map((v) => (
                  <tr key={v.id} className="transition hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-3 text-slate-500">{fmtDate(v.date)}</td>
                    <td className="px-3 py-3">
                      <button className="font-bold text-indigo-600 hover:underline" onClick={() => openView(v.id)}>{v.voucherNo}</button>
                    </td>
                    <td className="px-3 py-3"><VoucherBadge type={v.type} /></td>
                    <td className="px-3 py-3 text-slate-700">
                      {v.party && <span className="font-medium">{v.party}</span>}
                      {v.narration && <span className="block max-w-xs truncate text-xs text-slate-400">{v.narration}</span>}
                    </td>
                    <td className="tnum px-3 py-3 text-right font-bold text-slate-900">{money(v.amount)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right">
                      <button className={`${linkBtn} mr-3 text-indigo-600`} onClick={() => openView(v.id)}>View</button>
                      <button className={`${linkBtn} mr-3 text-slate-600`} onClick={() => printVoucher(v)}>PDF</button>
                      {v.editable ? (
                        <>
                          <button className={`${linkBtn} mr-3 text-slate-600`} onClick={() => openEdit(v)}>Edit</button>
                          <button className={`${linkBtn} text-rose-600`} onClick={() => remove(v)}>Delete</button>
                        </>
                      ) : (
                        <span className="text-xs text-slate-400">auto</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="border-t border-slate-100 bg-slate-50 px-4 py-3 text-right text-sm text-slate-600">
              {data.count} voucher(s) · Total <b className="tnum">{money(data.totalAmount)}</b>
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

function LedgerTab({ accounts, ledgerId, setLedgerId, refreshKey, openView }) {
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [data, setData] = useState(null);
  const chip = 'rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-600 transition hover:bg-slate-200';

  useEffect(() => {
    if (!ledgerId) return;
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    api(`/accounts/ledger/${ledgerId}?` + params).then(setData).catch(fail);
  }, [ledgerId, from, to, refreshKey]);

  const bal = (b) => `${money(b.amount)} ${b.side}`;

  return (
    <div className="space-y-4">
      <div className={`${cardCls} grid grid-cols-1 gap-3 p-4 sm:grid-cols-4`}>
        <div className="sm:col-span-2">
          <Field label="Account">
            <AccountSelect accounts={accounts} value={ledgerId} onChange={setLedgerId} />
          </Field>
        </div>
        <Field label="From">
          <input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} />
        </Field>
        <Field label="To">
          <input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} />
        </Field>
        <div className="flex flex-wrap gap-2 sm:col-span-4">
          <button className={chip} onClick={() => setLedgerId('acc-cash')}>Cash book</button>
          <button className={chip} onClick={() => setLedgerId('acc-bank')}>Bank book</button>
          <button className={chip} onClick={() => setLedgerId('acc-ar')}>Receivables</button>
          <button className={chip} onClick={() => { setFrom(''); setTo(''); }}>Clear dates</button>
        </div>
        {data && (
          <div className="sm:col-span-4">
            <ExportButton
              name={`ledger-${data.account.code}`}
              head={['Date', 'Voucher No', 'Party', 'Description', 'Debit', 'Credit', 'Balance', 'Dr/Cr']}
              rows={[
                ['', '', '', 'Opening balance', '', '', data.opening.amount, data.opening.side],
                ...data.rows.map((r) => [r.date, r.voucherNo, r.party, r.narration, r.debit, r.credit, r.balance, r.side]),
                ['', '', '', 'Closing balance', data.totalDebit, data.totalCredit, data.closing.amount, data.closing.side],
              ]}
            />
          </div>
        )}
      </div>

      {!data ? (
        <Spinner />
      ) : (
        <div className={`${cardCls} overflow-hidden`}>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
            <h3 className="text-base font-bold text-slate-900">
              {data.account.code} - {data.account.name} <span className="ml-1 text-xs font-medium text-slate-400">({cap(data.account.type)})</span>
            </h3>
            <span className="text-sm text-slate-600">Closing balance: <b className="tnum text-slate-900">{bal(data.closing)}</b></span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className={thCls}>Date</th>
                  <th className={thCls}>Voucher #</th>
                  <th className={thCls}>Description</th>
                  <th className={`${thCls} text-right`}>Debit</th>
                  <th className={`${thCls} text-right`}>Credit</th>
                  <th className={`${thCls} text-right`}>Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                <tr className="bg-indigo-50/40 text-slate-600">
                  <td className="px-3 py-2.5 font-medium" colSpan={5}>Opening balance</td>
                  <td className="tnum px-3 py-2.5 text-right font-semibold">{bal(data.opening)}</td>
                </tr>
                {data.rows.length === 0 && (
                  <tr><td colSpan={6} className="py-8 text-center text-slate-400">No transactions in this period.</td></tr>
                )}
                {data.rows.map((r, i) => (
                  <tr key={i} className="transition hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-3 py-2.5 text-slate-500">{fmtDate(r.date)}</td>
                    <td className="px-3 py-2.5"><button className="font-bold text-indigo-600 hover:underline" onClick={() => openView(r.voucherId)}>{r.voucherNo}</button></td>
                    <td className="px-3 py-2.5 text-slate-700">{r.party && <span className="font-medium">{r.party} </span>}<span className="text-slate-500">{r.narration}</span></td>
                    <td className="tnum px-3 py-2.5 text-right">{r.debit ? money(r.debit) : ''}</td>
                    <td className="tnum px-3 py-2.5 text-right">{r.credit ? money(r.credit) : ''}</td>
                    <td className="tnum px-3 py-2.5 text-right font-semibold">{money(r.balance)} {r.side}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold">
                  <td className="px-3 py-3" colSpan={3}>Totals</td>
                  <td className="tnum px-3 py-3 text-right">{money(data.totalDebit)}</td>
                  <td className="tnum px-3 py-3 text-right">{money(data.totalCredit)}</td>
                  <td className="tnum px-3 py-3 text-right">{bal(data.closing)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

function AccountModal({ account, onClose, onSaved }) {
  const editing = !!account;
  const [form, setForm] = useState({ name: account?.name || '', type: account?.type || 'expense', code: account?.code || '', opening: account?.opening || '' });
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });
  const hasOpening = form.type !== 'income' && form.type !== 'expense';

  const submit = async (e) => {
    e.preventDefault();
    try {
      if (editing) await api(`/accounts/chart/${account.id}`, { method: 'PUT', body: { name: form.name, code: form.code, opening: form.opening } });
      else await api('/accounts/chart', { method: 'POST', body: form });
      notify.success(editing ? 'Account updated' : 'Account added');
      onSaved();
      onClose();
    } catch (err) {
      fail(err);
    }
  };

  return (
    <Modal title={editing ? 'Edit account' : 'Add account'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Account name *">
          <input className={inputCls} value={form.name} onChange={set('name')} required autoFocus />
        </Field>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Type">
            <select className={inputCls} value={form.type} onChange={set('type')} disabled={editing}>
              {ACC_TYPES.map((t) => <option key={t} value={t}>{cap(t)}</option>)}
            </select>
          </Field>
          <Field label="Code (auto if empty)">
            <input className={inputCls} value={form.code} onChange={set('code')} />
          </Field>
        </div>
        {hasOpening && (
          <Field label={`Opening balance (${form.type === 'asset' ? 'Debit' : 'Credit'} side)`}>
            <input type="number" step="0.01" className={inputCls} value={form.opening} onChange={set('opening')} placeholder="0" />
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" className={btnGhost} onClick={onClose}>Cancel</button>
          <button className={btnPrimary}>{editing ? 'Save changes' : 'Add account'}</button>
        </div>
      </form>
    </Modal>
  );
}

function ChartTab({ accounts, onChanged, openLedger }) {
  const [modal, setModal] = useState(null);
  const typeColor = { asset: 'bg-sky-500', liability: 'bg-amber-500', equity: 'bg-violet-500', income: 'bg-emerald-500', expense: 'bg-rose-500' };

  const remove = async (a) => {
    if (!(await askConfirm(`Account "${a.name}" will be deleted.`, { title: 'Delete account?' }))) return;
    try {
      await api(`/accounts/chart/${a.id}`, { method: 'DELETE' });
      notify.success('Account deleted');
      onChanged();
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-slate-500">Click an account name to open its ledger.</p>
        <div className="flex flex-wrap gap-2">
          <ImportButton kind="chart" onDone={onChanged} />
          <button className={btnPrimary} onClick={() => setModal({})}>
            <Icon name="plus" className="h-4 w-4" /> Add account
          </button>
        </div>
      </div>

      {ACC_TYPES.map((t) => {
        const list = accounts.filter((a) => a.type === t);
        if (!list.length) return null;
        return (
          <div key={t} className={`${cardCls} overflow-hidden`}>
            <h3 className="flex items-center gap-2 border-b border-slate-100 bg-slate-50 px-5 py-3 text-xs font-bold uppercase tracking-wider text-slate-500">
              <span className={`h-2.5 w-2.5 rounded-full ${typeColor[t]}`} /> {cap(t)}
            </h3>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[480px] text-left text-sm">
                <tbody className="divide-y divide-slate-100">
                  {list.map((a) => (
                    <tr key={a.id} className="transition hover:bg-slate-50/70">
                      <td className="w-20 px-5 py-3 text-slate-400">{a.code}</td>
                      <td className="px-3 py-3">
                        <button className="font-semibold text-indigo-600 hover:underline" onClick={() => openLedger(a.id)}>{a.name}</button>
                        {a.system && <span className="ml-2 rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-500">system</span>}
                      </td>
                      <td className="tnum px-3 py-3 text-right font-bold text-slate-900">{money(a.balance)}</td>
                      <td className="whitespace-nowrap px-5 py-3 text-right">
                        <button className={`${linkBtn} mr-3 text-slate-600`} onClick={() => setModal({ account: a })}>Edit</button>
                        {!a.system && !a.used && <button className={`${linkBtn} text-rose-600`} onClick={() => remove(a)}>Delete</button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        );
      })}

      {modal && <AccountModal account={modal.account} onClose={() => setModal(null)} onSaved={onChanged} />}
    </div>
  );
}

function ReportRows({ rows }) {
  if (!rows.length) return <p className="py-2 text-sm text-slate-400">Nothing to show.</p>;
  return (
    <table className="w-full text-sm">
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.id}>
            <td className="py-2 pr-3 text-slate-400">{r.code}</td>
            <td className="py-2 pr-3 text-slate-700">{r.name}</td>
            <td className="tnum py-2 text-right font-medium text-slate-900">{money(r.amount)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function TrialBalanceTab({ refreshKey }) {
  const [asOf, setAsOf] = useState(todayInput());
  const [data, setData] = useState(null);

  useEffect(() => {
    api(`/accounts/trial-balance?asOf=${asOf}`).then(setData).catch(fail);
  }, [asOf, refreshKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-48">
          <Field label="As of date">
            <input type="date" className={inputCls} value={asOf} onChange={(e) => setAsOf(e.target.value)} />
          </Field>
        </div>
        {data && <BalancedBadge ok={data.balanced} difference={data.difference} />}
        {data && (
          <ExportButton
            name="trial-balance"
            head={['Code', 'Account', 'Type', 'Debit', 'Credit']}
            rows={data.rows.length ? [...data.rows.map((r) => [r.code, r.name, r.type, r.debit, r.credit]), ['', 'Total', '', data.totalDebit, data.totalCredit]] : []}
          />
        )}
      </div>

      <div className={`${cardCls} overflow-hidden`}>
        {!data ? (
          <Spinner small />
        ) : data.rows.length === 0 ? (
          <div className="p-6"><Empty text="No balances yet. Add some vouchers first." icon="book" /></div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className={thCls}>Code</th>
                  <th className={thCls}>Account</th>
                  <th className={thCls}>Type</th>
                  <th className={`${thCls} text-right`}>Debit</th>
                  <th className={`${thCls} text-right`}>Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-3 py-2.5 text-slate-400">{r.code}</td>
                    <td className="px-3 py-2.5 font-medium text-slate-800">{r.name}</td>
                    <td className="px-3 py-2.5 text-slate-500">{cap(r.type)}</td>
                    <td className="tnum px-3 py-2.5 text-right">{r.debit ? money(r.debit) : ''}</td>
                    <td className="tnum px-3 py-2.5 text-right">{r.credit ? money(r.credit) : ''}</td>
                  </tr>
                ))}
                <tr className="bg-slate-50 font-bold">
                  <td className="px-3 py-3" colSpan={3}>Total</td>
                  <td className="tnum px-3 py-3 text-right">{money(data.totalDebit)}</td>
                  <td className="tnum px-3 py-3 text-right">{money(data.totalCredit)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function IncomeStatementTab({ refreshKey }) {
  const [from, setFrom] = useState(monthStart());
  const [to, setTo] = useState(todayInput());
  const [data, setData] = useState(null);

  useEffect(() => {
    api(`/accounts/income-statement?from=${from}&to=${to}`).then(setData).catch(fail);
  }, [from, to, refreshKey]);

  return (
    <div className="space-y-4">
      <div className="grid max-w-md grid-cols-2 gap-3">
        <Field label="From"><input type="date" className={inputCls} value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="To"><input type="date" className={inputCls} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>
      {data && (
        <ExportButton
          name="income-statement"
          head={['Section', 'Account', 'Amount']}
          rows={[
            ...data.income.map((r) => ['Income', r.name, r.amount]),
            ['Income', 'Total income', data.totalIncome],
            ...data.expenses.map((r) => ['Expenses', r.name, r.amount]),
            ['Expenses', 'Total expenses', data.totalExpenses],
            ['', 'Net profit / loss', data.netProfit],
          ]}
        />
      )}

      {!data ? (
        <Spinner />
      ) : (
        <div className={`${cardCls} max-w-3xl p-6`}>
          <h3 className="text-lg font-extrabold text-slate-900">Income Statement (Profit &amp; Loss)</h3>
          <p className="mb-5 text-xs text-slate-500">{fmtDate(data.from)} to {fmtDate(data.to)}</p>

          <p className="mb-1 text-sm font-bold text-emerald-700">Income</p>
          <ReportRows rows={data.income} />
          <div className="flex justify-between border-t-2 border-slate-200 py-2.5 text-sm font-bold">
            <span>Total income</span><span className="tnum text-emerald-600">{money(data.totalIncome)}</span>
          </div>

          <p className="mb-1 mt-5 text-sm font-bold text-rose-700">Expenses</p>
          <ReportRows rows={data.expenses} />
          <div className="flex justify-between border-t-2 border-slate-200 py-2.5 text-sm font-bold">
            <span>Total expenses</span><span className="tnum text-rose-600">{money(data.totalExpenses)}</span>
          </div>

          <div className={`mt-5 flex justify-between rounded-2xl p-4 text-base font-extrabold ${data.netProfit >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'}`}>
            <span>{data.netProfit >= 0 ? 'Net profit' : 'Net loss'}</span>
            <span className="tnum">{money(Math.abs(data.netProfit))}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function BalanceSheetTab({ refreshKey }) {
  const [asOf, setAsOf] = useState(todayInput());
  const [data, setData] = useState(null);

  useEffect(() => {
    api(`/accounts/balance-sheet?asOf=${asOf}`).then(setData).catch(fail);
  }, [asOf, refreshKey]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="w-48">
          <Field label="As of date"><input type="date" className={inputCls} value={asOf} onChange={(e) => setAsOf(e.target.value)} /></Field>
        </div>
        {data && <BalancedBadge ok={data.balanced} difference={data.difference} />}
        {data && (
          <ExportButton
            name="balance-sheet"
            head={['Section', 'Account', 'Amount']}
            rows={[
              ...data.assets.map((r) => ['Assets', r.name, r.amount]),
              ['Assets', 'Total assets', data.totalAssets],
              ...data.liabilities.map((r) => ['Liabilities', r.name, r.amount]),
              ['Liabilities', 'Total liabilities', data.totalLiabilities],
              ...data.equity.map((r) => ['Equity', r.name, r.amount]),
              ['Equity', 'Current period profit', data.currentProfit],
              ['Equity', 'Total equity', data.totalEquity],
              ['', 'Total liabilities & equity', data.totalLiabilitiesEquity],
            ]}
          />
        )}
      </div>

      {!data ? (
        <Spinner />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className={`${cardCls} p-6`}>
            <h3 className="mb-3 text-lg font-extrabold text-slate-900">Assets</h3>
            <ReportRows rows={data.assets} />
            <div className="mt-2 flex justify-between border-t-2 border-slate-200 py-2.5 text-sm font-bold">
              <span>Total assets</span><span className="tnum">{money(data.totalAssets)}</span>
            </div>
          </div>

          <div className={`${cardCls} p-6`}>
            <h3 className="mb-3 text-lg font-extrabold text-slate-900">Liabilities &amp; Equity</h3>
            <p className="mb-1 text-sm font-bold text-slate-600">Liabilities</p>
            <ReportRows rows={data.liabilities} />
            <div className="flex justify-between border-t border-slate-200 py-2 text-sm font-semibold">
              <span>Total liabilities</span><span className="tnum">{money(data.totalLiabilities)}</span>
            </div>

            <p className="mb-1 mt-4 text-sm font-bold text-slate-600">Equity</p>
            <ReportRows rows={data.equity} />
            <div className="flex justify-between py-2 text-sm">
              <span className="text-slate-700">Current period profit</span>
              <span className={`tnum font-medium ${data.currentProfit >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>{money(data.currentProfit)}</span>
            </div>
            <div className="flex justify-between border-t border-slate-200 py-2 text-sm font-semibold">
              <span>Total equity</span><span className="tnum">{money(data.totalEquity)}</span>
            </div>

            <div className="mt-2 flex justify-between border-t-2 border-slate-200 py-2.5 text-sm font-bold">
              <span>Total liabilities &amp; equity</span><span className="tnum">{money(data.totalLiabilitiesEquity)}</span>
            </div>
          </div>
        </div>
      )}
      {data && !data.balanced && (
        <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-800 ring-1 ring-inset ring-amber-200">
          The sheet is not balanced. This usually means the opening balances are incomplete (for example, assets have an opening balance but Owner&apos;s Capital does not). Set opening balances in Chart of Accounts.
        </p>
      )}
    </div>
  );
}

function OverviewTab({ refreshKey, openNew }) {
  const [sum, setSum] = useState(null);

  useEffect(() => {
    api('/accounts/summary').then(setSum).catch(fail);
  }, [refreshKey]);

  if (!sum) return <Spinner />;

  const maxMonth = Math.max(...sum.monthly.flatMap((m) => [m.income, m.expense]), 1);
  const totalExp = sum.byCategory.reduce((s, c) => s + c.amount, 0) || 1;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap gap-2">
        <button className={btnSuccess} onClick={() => openNew('credit')}><Icon name="plus" className="h-4 w-4" /> Credit voucher</button>
        <button className={btnDanger} onClick={() => openNew('debit')}><Icon name="plus" className="h-4 w-4" /> Debit voucher</button>
        <button className={btnPrimary} onClick={() => openNew('journal')}><Icon name="plus" className="h-4 w-4" /> Journal voucher</button>
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="Cash in hand" value={money(sum.cash)} tone={sum.cash >= 0 ? 'slate' : 'red'} icon="wallet" />
        <StatCard label="Bank" value={money(sum.bank)} tone={sum.bank >= 0 ? 'slate' : 'red'} icon="bank" />
        <StatCard label="Receivable" value={money(sum.receivable)} tone="amber" icon="clock" />
        <StatCard label="Payable" value={money(sum.payable)} tone="amber" icon="receipt" />
        <StatCard label="Total income" value={money(sum.totalIncome)} tone="green" icon="trend" />
        <StatCard label="Expenses" value={money(sum.expenses)} tone="red" icon="inbox" />
        <StatCard label="Net profit" value={money(sum.netProfit)} tone={sum.netProfit >= 0 ? 'green' : 'red'} icon="check" />
        <StatCard label="Lead sales" value={money(sum.totalSales)} icon="users" />
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <div className={`${cardCls} p-5`}>
          <p className="mb-4 text-sm font-bold text-slate-900">Last 6 months</p>
          <div className="flex h-44 items-end gap-3">
            {sum.monthly.map((m) => (
              <div key={m.month} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex h-36 w-full items-end justify-center gap-1">
                  <div className="w-1/2 rounded-t-md bg-gradient-to-t from-emerald-500 to-emerald-400" style={{ height: `${(m.income / maxMonth) * 100}%` }} title={`Income ${money(m.income)}`} />
                  <div className="w-1/2 rounded-t-md bg-gradient-to-t from-rose-500 to-rose-400" style={{ height: `${(m.expense / maxMonth) * 100}%` }} title={`Expense ${money(m.expense)}`} />
                </div>
                <span className="text-[10px] font-medium text-slate-500">{m.month.slice(2)}</span>
              </div>
            ))}
          </div>
          <div className="mt-3 flex gap-4 text-xs text-slate-500">
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-500" />Income</span>
            <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-rose-500" />Expense</span>
          </div>
        </div>

        <div className={`${cardCls} p-5`}>
          <p className="mb-4 text-sm font-bold text-slate-900">Expenses by category</p>
          {sum.byCategory.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-400">No expenses yet.</p>
          ) : (
            <div className="space-y-3.5">
              {[...sum.byCategory].sort((a, b) => b.amount - a.amount).map((c) => (
                <div key={c.category}>
                  <div className="mb-1 flex justify-between text-xs text-slate-600">
                    <span className="font-medium">{c.category}</span>
                    <span className="tnum font-bold">{money(c.amount)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full bg-gradient-to-r from-indigo-500 to-violet-500" style={{ width: `${(c.amount / totalExp) * 100}%` }} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

const ACC_TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'vouchers', label: 'Vouchers' },
  { id: 'ledger', label: 'Ledger' },
  { id: 'chart', label: 'Chart of Accounts' },
  { id: 'trial', label: 'Trial Balance' },
  { id: 'income', label: 'Income Statement' },
  { id: 'balance', label: 'Balance Sheet' },
];

function Accounts({ refreshKey, onChanged, onOpenLead }) {
  const [tab, setTab] = useState('overview');
  const [accounts, setAccounts] = useState([]);
  const [ledgerId, setLedgerId] = useState('acc-cash');
  const [viewId, setViewId] = useState(null);
  const [form, setForm] = useState(null);

  useEffect(() => {
    api('/accounts/chart').then(setAccounts).catch(fail);
  }, [refreshKey]);

  const openNew = (type) => setForm({ type });
  const openEdit = (voucher) => {
    setViewId(null);
    setForm({ voucher });
  };
  const openLedger = (id) => {
    setLedgerId(id);
    setTab('ledger');
  };

  return (
    <div className="space-y-6">
      <Tabs tabs={ACC_TABS} value={tab} onChange={setTab} />

      {tab === 'overview' && <OverviewTab refreshKey={refreshKey} openNew={openNew} />}
      {tab === 'vouchers' && <VouchersTab accounts={accounts} refreshKey={refreshKey} onChanged={onChanged} openView={setViewId} openNew={openNew} openEdit={openEdit} />}
      {tab === 'ledger' && <LedgerTab accounts={accounts} ledgerId={ledgerId} setLedgerId={setLedgerId} refreshKey={refreshKey} openView={setViewId} />}
      {tab === 'chart' && <ChartTab accounts={accounts} onChanged={onChanged} openLedger={openLedger} />}
      {tab === 'trial' && <TrialBalanceTab refreshKey={refreshKey} />}
      {tab === 'income' && <IncomeStatementTab refreshKey={refreshKey} />}
      {tab === 'balance' && <BalanceSheetTab refreshKey={refreshKey} />}

      {viewId && <VoucherViewModal id={viewId} onClose={() => setViewId(null)} onEdit={openEdit} onChanged={onChanged} onOpenLead={onOpenLead} />}
      {form && <VoucherFormModal voucher={form.voucher} initialType={form.type} accounts={accounts} onClose={() => setForm(null)} onSaved={onChanged} />}
    </div>
  );
}

/* ========================================================================== */
/*                                   Settings                                  */
/* ========================================================================== */

function Settings({ user }) {
  const isAdmin = user.role === 'admin';
  const [pw, setPw] = useState({ currentPassword: '', newPassword: '', confirm: '' });
  const [users, setUsers] = useState([]);
  const [member, setMember] = useState({ name: '', email: '', password: '', role: 'staff' });

  const loadUsers = useCallback(() => {
    if (isAdmin) api('/auth/users').then(setUsers).catch(fail);
  }, [isAdmin]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const changePassword = async (e) => {
    e.preventDefault();
    if (pw.newPassword !== pw.confirm) return notify.error('New passwords do not match');
    try {
      const data = await api('/auth/change-password', { method: 'POST', body: { currentPassword: pw.currentPassword, newPassword: pw.newPassword } });
      setAuthToken(data.token);
      notify.success('Password changed');
      setPw({ currentPassword: '', newPassword: '', confirm: '' });
    } catch (err) {
      fail(err);
    }
  };

  const [reset, setReset] = useState({ password: '', confirm: '' });
  const [resetting, setResetting] = useState(false);

  const resetData = async (e) => {
    e.preventDefault();
    if (!(await askConfirm('All leads, payments, vouchers and opening balances will be deleted.', { title: 'Reset all data?', confirmText: 'Reset' }))) return;
    setResetting(true);
    try {
      await api('/auth/reset-data', { method: 'POST', body: reset });
      notify.success('All data has been reset');
      setReset({ password: '', confirm: '' });
    } catch (err) {
      fail(err);
    }
    setResetting(false);
  };

  const [importFile, setImportFile] = useState(null);
  const [importPassword, setImportPassword] = useState('');
  const [importing, setImporting] = useState(false);

  const exportData = async () => {
    try {
      const data = await api('/auth/export');
      const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = `delta-tech-crm-backup-${todayInput()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      notify.success('Backup downloaded');
    } catch (err) {
      fail(err);
    }
  };

  const importData = async (e) => {
    e.preventDefault();
    const form = e.target;
    let data;
    try {
      data = JSON.parse(await importFile.text());
    } catch {
      return notify.error('This is not a valid JSON file');
    }
    if (!(await askConfirm('Current leads, vouchers and accounts will be replaced with the file.', { title: 'Import data?', confirmText: 'Import' }))) return;
    setImporting(true);
    try {
      const done = await api('/auth/import', { method: 'POST', body: { password: importPassword, data } });
      notify.success(`Imported ${done.leads} leads and ${done.vouchers} vouchers`);
      setImportFile(null);
      setImportPassword('');
      form.reset();
    } catch (err) {
      fail(err);
    }
    setImporting(false);
  };

  const addMember = async (e) => {
    e.preventDefault();
    try {
      await api('/auth/users', { method: 'POST', body: member });
      notify.success('Team member added');
      setMember({ name: '', email: '', password: '', role: 'staff' });
      loadUsers();
    } catch (err) {
      fail(err);
    }
  };

  const removeMember = async (u) => {
    if (!(await askConfirm(`${u.name} will no longer be able to log in.`, { title: 'Remove team member?', confirmText: 'Remove' }))) return;
    try {
      await api(`/auth/users/${u.id}`, { method: 'DELETE' });
      notify.success('Team member removed');
      loadUsers();
    } catch (err) {
      fail(err);
    }
  };

  return (
    <div className="grid max-w-5xl gap-6 lg:grid-cols-2">
      <div className={`${cardCls} p-6`}>
        <div className="mb-5 flex items-center gap-4">
          <Avatar name={user.name} size="lg" />
          <div>
            <p className="text-lg font-bold text-slate-900">{user.name}</p>
            <p className="text-sm text-slate-500">{user.email}</p>
            <span className={`mt-1 inline-block rounded-full px-2.5 py-0.5 text-xs font-semibold capitalize ring-1 ring-inset ${isAdmin ? 'bg-violet-50 text-violet-700 ring-violet-600/20' : 'bg-slate-100 text-slate-600 ring-slate-300'}`}>
              {user.role}
            </span>
          </div>
        </div>

        <SubHeading>Change password</SubHeading>
        <form onSubmit={changePassword} className="space-y-3">
          <Field label="Current password">
            <input type="password" className={inputCls} value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} required autoComplete="current-password" maxLength={128} />
          </Field>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="New password">
              <input type="password" className={inputCls} value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} required autoComplete="new-password" maxLength={128} />
            </Field>
            <Field label="Confirm new password">
              <input type="password" className={inputCls} value={pw.confirm} onChange={(e) => setPw({ ...pw, confirm: e.target.value })} required autoComplete="new-password" maxLength={128} />
            </Field>
          </div>
          <button className={btnPrimary}>Update password</button>
        </form>
      </div>

      {isAdmin && (
        <div className={`${cardCls} p-6`}>
          <SubHeading>Team members</SubHeading>
          <ul className="mb-5 space-y-2">
            {users.map((u) => (
              <li key={u.id} className="flex items-center gap-3 rounded-xl border border-slate-200/70 px-3 py-2.5">
                <Avatar name={u.name} size="sm" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-slate-800">{u.name}{u.id === user.id && <span className="ml-1 text-xs font-normal text-slate-400">(you)</span>}</p>
                  <p className="truncate text-xs text-slate-500">{u.email}</p>
                </div>
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-semibold capitalize text-slate-600">{u.role}</span>
                {u.id !== user.id && (
                  <button className="rounded-lg p-1.5 text-slate-300 transition hover:bg-rose-50 hover:text-rose-600" onClick={() => removeMember(u)} aria-label="Remove user">
                    <Icon name="trash" className="h-4 w-4" />
                  </button>
                )}
              </li>
            ))}
          </ul>

          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-slate-500">Add team member</p>
          <form onSubmit={addMember} className="space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Name"><input className={inputCls} value={member.name} onChange={(e) => setMember({ ...member, name: e.target.value })} required /></Field>
              <Field label="Email"><input type="email" className={inputCls} value={member.email} onChange={(e) => setMember({ ...member, email: e.target.value })} required /></Field>
              <Field label="Password"><input type="password" className={inputCls} value={member.password} onChange={(e) => setMember({ ...member, password: e.target.value })} required autoComplete="new-password" maxLength={128} /></Field>
              <Field label="Role">
                <select className={inputCls} value={member.role} onChange={(e) => setMember({ ...member, role: e.target.value })}>
                  <option value="staff">Staff (Leads only)</option>
                  <option value="admin">Admin (everything)</option>
                </select>
              </Field>
            </div>
            <button className={btnPrimary}><Icon name="plus" className="h-4 w-4" /> Add member</button>
          </form>
        </div>
      )}

      {isAdmin && (
        <div className={`${cardCls} p-6`}>
          <SubHeading>Export and import</SubHeading>
          <p className="mb-4 text-sm text-slate-500">Download a backup of all leads, vouchers and accounts, or restore one.</p>
          <button type="button" className={btnPrimary} onClick={exportData}>
            Export data
          </button>
          <form onSubmit={importData} className="mt-5 space-y-3 border-t border-slate-200 pt-5">
            <Field label="Backup file (.json)">
              <input type="file" accept=".json,application/json" className={inputCls} onChange={(e) => setImportFile(e.target.files[0] || null)} required />
            </Field>
            <Field label="Your password">
              <input type="password" className={inputCls} value={importPassword} onChange={(e) => setImportPassword(e.target.value)} required />
            </Field>
            <button className={btnPrimary} disabled={importing || !importFile}>
              {importing ? 'Importing...' : 'Import data'}
            </button>
          </form>
        </div>
      )}

      {isAdmin && (
        <div className={`${cardCls} p-6`}>
          <SubHeading>Reset data</SubHeading>
          <p className="mb-4 text-sm text-slate-500">
            Deletes all leads, payments, vouchers and opening balances. Users and the chart of accounts are kept.
          </p>
          <form onSubmit={resetData} className="space-y-3">
            <Field label="Your password">
              <input type="password" className={inputCls} value={reset.password} onChange={(e) => setReset({ ...reset, password: e.target.value })} required />
            </Field>
            <Field label="Type RESET to confirm">
              <input className={inputCls} value={reset.confirm} onChange={(e) => setReset({ ...reset, confirm: e.target.value })} required />
            </Field>
            <button className={btnDanger} disabled={resetting || reset.confirm !== 'RESET'}>
              {resetting ? 'Resetting...' : 'Reset all data'}
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/* ========================================================================== */
/*                         Projects (production board)                         */
/* ========================================================================== */

// Every closed client is a project: Accepted -> In process -> Complete
const PROJECT_COLUMNS = [
  { id: 'accepted', label: 'Accepted', hint: 'Deal closed, work not started', dot: 'bg-sky-500', badge: 'bg-sky-50 text-sky-700 ring-sky-600/20' },
  { id: 'in-process', label: 'In process', hint: 'Work is running', dot: 'bg-amber-500', badge: 'bg-amber-50 text-amber-700 ring-amber-600/20' },
  { id: 'complete', label: 'Complete', hint: 'Delivered to the client', dot: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' },
];

const btnSm = 'inline-flex items-center justify-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition focus:outline-none focus:ring-4 disabled:cursor-not-allowed disabled:opacity-50';

const projectDate = (ymd) => fmtDate(`${ymd}T12:00:00`);
const isOverdue = (lead) => !!lead.project.dueDate && lead.project.dueDate < todayInput() && lead.project.status !== 'complete';

function ProjectBadge({ status }) {
  const col = PROJECT_COLUMNS.find((c) => c.id === status) || PROJECT_COLUMNS[0];
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${col.badge}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${col.dot}`} />
      {col.label}
    </span>
  );
}

function ProjectModal({ lead, onClose, onSaved, onOpenLead }) {
  const p = lead.project;
  const [form, setForm] = useState({ status: p.status, title: p.title, dueDate: p.dueDate, notes: p.notes });
  const [saving, setSaving] = useState(false);
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api(`/leads/${lead.id}/project`, { method: 'PUT', body: form });
      notify.success('Project updated');
      onSaved();
      onClose();
    } catch (err) {
      fail(err);
    }
    setSaving(false);
  };

  return (
    <Modal title={lead.company || lead.name} subtitle={`Client: ${lead.name}`} onClose={onClose} wide>
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Avatar name={lead.name} size="lg" />
        <div className="flex flex-wrap items-center gap-2">
          <ProjectBadge status={p.status} />
          {isOverdue(lead) && (
            <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-600/20">Overdue</span>
          )}
        </div>
        <ContactButtons phone={lead.phone} className="ml-auto" />
      </div>

      <div className="mb-5 grid grid-cols-3 gap-3">
        <StatCard label="Total" value={money(lead.totalAmount)} />
        <StatCard label="Paid" value={money(lead.paid)} tone="green" />
        <StatCard label="Pending" value={money(lead.pending)} tone={lead.pending > 0 ? 'amber' : 'green'} />
      </div>

      {lead.services.length > 0 && (
        <div className="mb-5">
          <SubHeading>Services</SubHeading>
          <div className="flex flex-wrap gap-2">
            {lead.services.map((s) => (
              <span key={s.id} className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                {s.name} · {money(s.price)}
              </span>
            ))}
          </div>
        </div>
      )}

      {(p.startedAt || p.completedAt) && (
        <p className="mb-5 flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-500">
          {p.startedAt && <span>Started: <b className="text-slate-700">{fmtDate(p.startedAt)}</b></span>}
          {p.completedAt && <span>Completed: <b className="text-slate-700">{fmtDate(p.completedAt)}</b></span>}
        </p>
      )}

      <form onSubmit={submit} className="space-y-4">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="Status">
            <select className={inputCls} value={form.status} onChange={set('status')}>
              {PROJECT_COLUMNS.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </select>
          </Field>
          <Field label="Due date">
            <input type="date" className={inputCls} value={form.dueDate} onChange={set('dueDate')} />
          </Field>
        </div>
        <Field label="Project title">
          <input className={inputCls} value={form.title} onChange={set('title')} placeholder="e.g. Website + SEO package" />
        </Field>
        <Field label="Production notes">
          <textarea rows={4} className={inputCls} value={form.notes} onChange={set('notes')} placeholder="Progress, files, what the client approved..." />
        </Field>
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button type="button" className={btnGhost} onClick={() => { onClose(); onOpenLead(lead.id); }}>
            Open lead
          </button>
          <button type="button" className={btnGhost} onClick={onClose}>
            Cancel
          </button>
          <button className={btnPrimary} disabled={saving}>
            {saving ? 'Saving...' : 'Save project'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ProjectCard({ lead, onDetails, onMove, busy }) {
  const p = lead.project;
  const overdue = isOverdue(lead);
  return (
    <div className={`${cardCls} p-4 transition hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-md`}>
      <button type="button" onClick={() => onDetails(lead)} className="block w-full text-left">
        <div className="flex items-start gap-3">
          <Avatar name={lead.name} />
          <div className="min-w-0 flex-1">
            <p className="truncate font-semibold text-slate-900">{lead.company || lead.name}</p>
            <p className="truncate text-sm text-slate-500">{lead.company ? lead.name : lead.phone || '—'}</p>
          </div>
        </div>
        <p className="mt-3 line-clamp-2 text-sm font-medium text-slate-700">{p.title || 'No services added'}</p>
      </button>

      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {p.dueDate && (
          <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${overdue ? 'bg-rose-50 text-rose-700 ring-rose-600/20' : 'bg-slate-100 text-slate-600 ring-slate-300'}`}>
            <Icon name="calendar" className="h-3 w-3" />
            {overdue ? 'Overdue · ' : 'Due '}
            {projectDate(p.dueDate)}
          </span>
        )}
        <span className={`tnum inline-flex rounded-full px-2.5 py-0.5 font-semibold ring-1 ring-inset ${lead.pending > 0 ? 'bg-amber-50 text-amber-700 ring-amber-600/20' : 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'}`}>
          {lead.pending > 0 ? `Pending ${money(lead.pending)}` : 'Fully paid'}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {p.status === 'accepted' && (
          <button type="button" disabled={busy} onClick={() => onMove(lead, 'in-process')} className={`${btnSm} bg-indigo-600 text-white hover:bg-indigo-700 focus:ring-indigo-500/30`}>
            Start work
          </button>
        )}
        {p.status === 'in-process' && (
          <>
            <button type="button" disabled={busy} onClick={() => onMove(lead, 'complete')} className={`${btnSm} bg-emerald-600 text-white hover:bg-emerald-700 focus:ring-emerald-500/30`}>
              <Icon name="check" className="h-3.5 w-3.5" /> Mark complete
            </button>
            <button type="button" disabled={busy} onClick={() => onMove(lead, 'accepted')} className={`${btnSm} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 focus:ring-slate-200`}>
              Back
            </button>
          </>
        )}
        {p.status === 'complete' && (
          <button type="button" disabled={busy} onClick={() => onMove(lead, 'in-process')} className={`${btnSm} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 focus:ring-slate-200`}>
            Re-open
          </button>
        )}
        <button type="button" onClick={() => onDetails(lead)} className={`${btnSm} border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 focus:ring-slate-200`}>
          Details
        </button>
      </div>
    </div>
  );
}

function Projects({ refreshKey, onOpen, onChanged }) {
  const [list, setList] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState(null);
  const [selected, setSelected] = useState(null);

  useEffect(() => {
    const t = setTimeout(() => {
      api('/projects?' + new URLSearchParams({ search }))
        .then(setList)
        .catch(fail)
        .finally(() => setLoading(false));
    }, 200);
    return () => clearTimeout(t);
  }, [search, refreshKey]);

  const move = async (lead, status) => {
    setBusyId(lead.id);
    try {
      await api(`/leads/${lead.id}/project`, { method: 'PUT', body: { status } });
      notify.success(status === 'complete' ? 'Project marked complete' : status === 'in-process' ? 'Project is in process' : 'Moved to accepted');
      onChanged();
    } catch (e) {
      fail(e);
    }
    setBusyId(null);
  };

  const count = (id) => list.filter((l) => l.project.status === id).length;
  const overdue = list.filter(isOverdue).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative sm:w-80">
          <Icon name="search" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className={`${inputCls} pl-10`} placeholder="Search client, company, project..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <ExportButton
          name="projects"
          head={['Client', 'Company', 'Phone', 'Project', 'Status', 'Due date', 'Started', 'Completed', 'Total', 'Paid', 'Pending', 'Notes']}
          rows={list.map((l) => [
            l.name, l.company, l.phone, l.project.title, PROJECT_COLUMNS.find((c) => c.id === l.project.status)?.label,
            l.project.dueDate, l.project.startedAt ? l.project.startedAt.slice(0, 10) : '', l.project.completedAt ? l.project.completedAt.slice(0, 10) : '',
            l.totalAmount, l.paid, l.pending, l.project.notes,
          ])}
        />
      </div>

      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="All projects" value={list.length} icon="briefcase" />
        <StatCard label="Accepted" value={count('accepted')} tone="indigo" icon="inbox" />
        <StatCard label="In process" value={count('in-process')} tone="amber" icon="clock" />
        <StatCard label="Complete" value={count('complete')} tone="green" icon="check" hint={overdue ? `${overdue} overdue` : undefined} />
      </div>

      {loading ? (
        <Spinner />
      ) : list.length === 0 && !search ? (
        <Empty text="No projects yet. When a lead is closed, it appears here as Accepted." icon="briefcase" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
          {PROJECT_COLUMNS.map((col) => {
            const items = list.filter((l) => l.project.status === col.id);
            return (
              <section key={col.id} className="rounded-2xl bg-slate-100/70 p-3">
                <div className="mb-3 flex items-center justify-between px-1">
                  <div>
                    <h3 className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      <span className={`h-2.5 w-2.5 rounded-full ${col.dot}`} /> {col.label}
                    </h3>
                    <p className="text-xs text-slate-500">{col.hint}</p>
                  </div>
                  <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-bold text-slate-600 ring-1 ring-inset ring-slate-200">{items.length}</span>
                </div>
                <div className="space-y-3">
                  {items.length === 0 ? (
                    <p className="rounded-xl border border-dashed border-slate-300 py-8 text-center text-sm text-slate-400">Nothing here</p>
                  ) : (
                    items.map((l) => <ProjectCard key={l.id} lead={l} busy={busyId === l.id} onMove={move} onDetails={setSelected} />)
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      {selected && <ProjectModal lead={selected} onClose={() => setSelected(null)} onSaved={onChanged} onOpenLead={onOpen} />}
    </div>
  );
}

/* ========================================================================== */
/*                                  App shell                                  */
/* ========================================================================== */

/* ------------------------------ Receipts page ------------------------------- */

function Receipts({ refreshKey }) {
  const [leads, setLeads] = useState([]);
  const [search, setSearch] = useState('');
  const [month, setMonth] = useState('');
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState(null);
  const [view, setView] = useState('received');

  useEffect(() => {
    api('/leads')
      .then(setLeads)
      .catch(fail)
      .finally(() => setLoading(false));
  }, [refreshKey]);

  const q = search.trim().toLowerCase();
  const rows = leads
    .flatMap((lead) => lead.payments.map((payment) => ({ lead, payment, r: receiptData(lead, payment) })))
    .filter(({ lead, payment, r }) => (!month || ymdLocal(new Date(payment.date)).startsWith(month))
      && (!q || `${r.no} ${lead.name} ${lead.company} ${lead.phone}`.toLowerCase().includes(q)))
    .sort((a, b) => b.payment.date.localeCompare(a.payment.date));
  const received = rows.reduce((s, x) => s + Number(x.payment.amount || 0), 0);

  const due = leads.filter((l) => l.status === 'closed' && l.pending > 0
    && (!q || `${l.name} ${l.company} ${l.phone}`.toLowerCase().includes(q)));
  const toggle = (
    <div className="flex gap-2">
      {[['received', 'Received'], ['pending', `Pending (${due.length})`]].map(([id, label]) => (
        <button key={id} type="button" className={view === id ? btnPrimary : btnGhost} onClick={() => setView(id)}>{label}</button>
      ))}
    </div>
  );
  const current = selected && (leads.find((l) => l.id === selected.lead.id) || selected.lead);
  const saveSelected = async (form) => {
    try {
      const updated = await api(`/leads/${current.id}/payments/${selected.payment.id}`, { method: 'PUT', body: form });
      setLeads((all) => all.map((l) => (l.id === updated.id ? updated : l)));
      return true;
    } catch (e) {
      fail(e);
      return false;
    }
  };
  const modal = selected && (
    <ReceiptModal
      lead={current}
      payment={selected.payment && (current.payments.find((p) => p.id === selected.payment.id) || selected.payment)}
      onClose={() => setSelected(null)}
      onSave={saveSelected}
    />
  );

  if (view === 'pending') {
    return (
      <div className="space-y-4">
        {toggle}
        <input className={`${inputCls} sm:w-72`} placeholder="Search name or phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <p className="text-sm text-slate-500">{money(due.reduce((s, l) => s + l.pending, 0))} pending from {due.length} clients</p>
        {due.length === 0 ? (
          <Empty text="No pending payments found." icon="wallet" />
        ) : (
          <ul className="space-y-2">
            {due.map((lead) => (
              <li key={lead.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-3 text-sm shadow-sm">
                <div className="min-w-0">
                  <p className="font-semibold text-slate-900">{lead.name}</p>
                  <p className="text-xs text-slate-500">Total {money(lead.totalAmount)}, paid {money(lead.paid)}</p>
                </div>
                <b className="tnum ml-auto text-amber-600">{money(lead.pending)}</b>
                <button type="button" className={btnGhost} onClick={() => setSelected({ lead, payment: null })}>Pending slip</button>
              </li>
            ))}
          </ul>
        )}
        {modal}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {toggle}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <input className={`${inputCls} sm:w-72`} placeholder="Search name, phone, receipt no..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <input type="month" className={`${inputCls} sm:w-48`} value={month} onChange={(e) => setMonth(e.target.value)} aria-label="Month" />
        <div className="sm:ml-auto">
          <ExportButton
            name="receipts"
            head={['Receipt', 'Date', 'Client', 'Phone', 'Amount', 'Total', 'Paid to date', 'Remaining']}
            rows={rows.map(({ lead, payment, r }) => [r.no, ymdLocal(new Date(payment.date)), lead.name, lead.phone, payment.amount, r.total, r.paid, r.remaining])}
          />
        </div>
      </div>
      <p className="text-sm text-slate-500">{rows.length} receipts, {money(received)} received</p>
      {loading ? (
        <Spinner />
      ) : rows.length === 0 ? (
        <Empty text={q || month ? 'No receipt matches this search.' : 'No payments yet. Add a payment to a closed client and its receipt will appear here.'} icon="receipt" />
      ) : (
        <ul className="space-y-2">
          {rows.map(({ lead, payment, r }) => (
            <li key={`${lead.id}-${payment.id}`} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200/70 bg-white px-4 py-3 text-sm shadow-sm">
              <div className="min-w-0">
                <p className="font-semibold text-slate-900">{lead.name}</p>
                <p className="text-xs text-slate-500">{r.no}, {fmtDate(payment.date)}</p>
              </div>
              <div className="ml-auto text-right">
                <p className="tnum font-bold text-emerald-600">{money(payment.amount)}</p>
                <p className="tnum text-xs text-slate-500">Remaining {money(r.remaining)}</p>
              </div>
              <button type="button" className={btnGhost} onClick={() => setSelected({ lead, payment })}>Receipt</button>
            </li>
          ))}
        </ul>
      )}
      {modal}
    </div>
  );
}

const PAGES = {
  dashboard: { label: 'Dashboard', icon: 'dashboard', sub: "Overview of your leads and today's follow-ups" },
  leads: { label: 'Leads', icon: 'users', sub: 'Add leads, follow up daily, pitch and close' },
  projects: { label: 'Projects', icon: 'briefcase', sub: 'Production board: accepted, in-process and complete projects' },
  receipts: { label: 'Receipts', icon: 'receipt', sub: 'Every payment received, ready to send on WhatsApp' },
  accounts: { label: 'Accounts', icon: 'book', sub: 'Vouchers, ledgers and financial reports', adminOnly: true },
  settings: { label: 'Settings', icon: 'settings', sub: 'Your account and team' },
};

function Shell({ user, onLogout }) {
  const [page, setPage] = useState('dashboard');
  const [openLeadId, setOpenLeadId] = useState(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const onChanged = useCallback(() => setRefreshKey((k) => k + 1), []);

  const nav = Object.entries(PAGES).filter(([, p]) => !p.adminOnly || user.role === 'admin');

  const logout = async () => {
    if (await askConfirm('You will need to log in again to continue.', { title: 'Log out?', confirmText: 'Log out' })) onLogout();
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800">
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 hidden w-64 flex-col bg-gradient-to-b from-slate-900 via-slate-900 to-indigo-950 p-4 md:flex">
        <div className="mb-8 flex items-center gap-3 px-2 pt-2">
          <Logo className="h-11 w-11" />
          <span className="leading-tight">
            <span className="block text-sm font-extrabold tracking-tight text-white">Delta Tech Bridge</span>
            <span className="block text-xs font-semibold uppercase tracking-widest text-[#cfa54f]">Lead CRM</span>
          </span>
        </div>

        <nav className="space-y-1">
          {nav.map(([id, p]) => (
            <button
              key={id}
              onClick={() => setPage(id)}
              className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                page === id ? 'bg-white/10 text-white shadow-sm ring-1 ring-white/10' : 'text-slate-400 hover:bg-white/5 hover:text-white'
              }`}
            >
              <Icon name={p.icon} className={`h-5 w-5 ${page === id ? 'text-indigo-300' : ''}`} />
              {p.label}
            </button>
          ))}
        </nav>

        <div className="mt-auto rounded-2xl bg-white/5 p-3 ring-1 ring-white/10">
          <div className="flex items-center gap-3">
            <Avatar name={user.name} size="sm" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-white">{user.name}</p>
              <p className="truncate text-xs capitalize text-slate-400">{user.role}</p>
            </div>
            <button onClick={logout} className="rounded-lg p-2 text-slate-400 transition hover:bg-white/10 hover:text-white" aria-label="Log out" title="Log out">
              <Icon name="logout" className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-30 flex items-center justify-between bg-slate-900/95 px-4 py-3 backdrop-blur md:hidden">
        <div className="flex items-center gap-2.5">
          <Logo className="h-9 w-9" />
          <span className="leading-tight">
            <span className="block text-sm font-extrabold text-white">Delta Tech Bridge</span>
            <span className="block text-xs font-semibold uppercase tracking-widest text-[#cfa54f]">Lead CRM</span>
          </span>
        </div>
        <button onClick={logout} className="flex items-center gap-2 rounded-lg px-2 py-1 text-slate-300">
          <Avatar name={user.name} size="sm" />
          <Icon name="logout" className="h-4 w-4" />
        </button>
      </header>

      <main className="px-4 pb-28 pt-6 md:ml-64 md:px-10 md:pb-10 md:pt-10">
        <PageHeader title={PAGES[page].label} subtitle={PAGES[page].sub}>
          <span className="hidden items-center gap-2 rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-slate-600 shadow-sm ring-1 ring-slate-200 sm:inline-flex">
            <Icon name="calendar" className="h-3.5 w-3.5 text-indigo-500" /> {todayLong()}
          </span>
        </PageHeader>

        {page === 'dashboard' && <Dashboard user={user} refreshKey={refreshKey} onOpen={setOpenLeadId} />}
        {page === 'leads' && <Leads refreshKey={refreshKey} onOpen={setOpenLeadId} onChanged={onChanged} />}
        {page === 'receipts' && <Receipts refreshKey={refreshKey} />}
        {page === 'projects' && <Projects refreshKey={refreshKey} onOpen={setOpenLeadId} onChanged={onChanged} />}
        {page === 'accounts' && user.role === 'admin' && <Accounts refreshKey={refreshKey} onChanged={onChanged} onOpenLead={setOpenLeadId} />}
        {page === 'settings' && <Settings user={user} />}
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-30 grid border-t border-slate-200 bg-white/95 backdrop-blur md:hidden" style={{ gridTemplateColumns: `repeat(${nav.length}, minmax(0, 1fr))` }}>
        {nav.map(([id, p]) => (
          <button key={id} onClick={() => setPage(id)} className={`flex flex-col items-center gap-0.5 py-2.5 text-[10px] sm:text-[11px] font-semibold ${page === id ? 'text-indigo-600' : 'text-slate-400'}`}>
            <Icon name={p.icon} className="h-5 w-5" />
            {p.label}
          </button>
        ))}
      </nav>

      {openLeadId && <LeadDetail id={openLeadId} onClose={() => setOpenLeadId(null)} onChanged={onChanged} />}
    </div>
  );
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState(null);
  const [hasUsers, setHasUsers] = useState(true);
  const [serverError, setServerError] = useState(false);

  const boot = useCallback(async () => {
    setBooting(true);
    setServerError(false);
    try {
      if (authToken) {
        try {
          const me = await api('/auth/me');
          setUser(me.user);
          setBooting(false);
          return;
        } catch (e) {
          if (e.network) throw e;
          setAuthToken('');
        }
      }
      const s = await api('/auth/status');
      setHasUsers(s.hasUsers);
    } catch {
      setServerError(true);
    }
    setBooting(false);
  }, []);

  useEffect(() => {
    document.title = 'Delta Tech Bridge Lead CRM';
    const icon = document.querySelector("link[rel='icon']") || document.head.appendChild(document.createElement('link'));
    icon.rel = 'icon';
    icon.type = 'image/png';
    icon.href = LOGO;
  }, []);

  useEffect(() => {
    onUnauthorized = () => {
      setAuthToken('');
      setUser(null);
      setHasUsers(true);
      notify.error('Session expired. Please log in again.');
    };
    boot();
    return () => {
      onUnauthorized = () => {};
    };
  }, [boot]);

  const logout = () => {
    setAuthToken('');
    setUser(null);
    setHasUsers(true);
  };

  return (
    <>
      <GlobalStyles />
      <Toaster />
      <ConfirmHost />
      {booting ? (
        <div className="flex min-h-screen items-center justify-center bg-slate-50">
          <Spinner />
        </div>
      ) : user ? (
        <Shell user={user} onLogout={logout} />
      ) : (
        <AuthScreen hasUsers={hasUsers} serverError={serverError} onRetry={boot} onAuthed={setUser} />
      )}
    </>
  );
}