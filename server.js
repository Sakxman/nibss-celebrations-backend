// ===== NIBSS CELEBRATIONS HUB — BACKEND SERVER =====
require('dotenv').config();
const express = require('express');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json());

// ===== IN-MEMORY STORE with environment variable persistence =====
// Since Render free plan wipes files on restart, we store data in memory
// and use environment variables for critical settings.
// For production, connect a free database like MongoDB Atlas or Supabase.

let STORE = {
  employees: [],
  logs: [],
  settings: {
    gmail_user: process.env.GMAIL_USER || '',
    gmail_pass: process.env.GMAIL_PASS || '',
    org_name: process.env.ORG_NAME || 'NIBSS',
    sender_name: process.env.SENDER_NAME || 'NIBSS HR Team',
    send_time_hour: parseInt(process.env.SEND_HOUR || '8'),
    send_time_minute: 0
  },
  templates: null,
  eid_dates: {}
};

// Try load from env backup
try {
  if (process.env.EMPLOYEES_BACKUP) {
    STORE.employees = JSON.parse(process.env.EMPLOYEES_BACKUP);
    console.log(`Loaded ${STORE.employees.length} employees from backup`);
  }
} catch(e) { console.log('No employee backup found'); }

// ===== EMAIL SENDER =====
async function sendEmail(to, subject, body, settings) {
  const user = settings.gmail_user || process.env.GMAIL_USER;
  const pass = settings.gmail_pass || process.env.GMAIL_PASS;
  if (!user || !pass) return { ok: false, error: 'Gmail not configured in Render environment variables' };
  if (!to) return { ok: false, error: 'No email address for employee' };

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass }
    });
    await transporter.sendMail({
      from: `"${settings.sender_name || 'NIBSS HR'}" <${user}>`,
      to,
      subject,
      text: body,
      html: formatEmailHtml(body, settings)
    });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

function formatEmailHtml(body, settings) {
  const lines = body.split('\n').map(l => `<p style="margin:0 0 10px;font-family:Arial,sans-serif;font-size:15px;color:#1e2a38">${l || '&nbsp;'}</p>`).join('');
  return `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f5f6fa;padding:20px">
    <div style="background:#1a3c5e;padding:24px 32px;border-radius:12px 12px 0 0">
      <h1 style="color:white;margin:0;font-size:22px">${settings.org_name || 'NIBSS'}</h1>
      <p style="color:rgba(255,255,255,0.7);margin:4px 0 0;font-size:13px">Celebrations Hub</p>
    </div>
    <div style="background:white;padding:32px;border-radius:0 0 12px 12px;border:1px solid #e0e6ef">${lines}</div>
    <p style="text-align:center;color:#999;font-size:12px;margin-top:16px">Sent by ${settings.org_name || 'NIBSS'} Celebrations Hub</p>
  </div>`;
}

// ===== HOLIDAY CALCULATOR =====
function getEaster(year) {
  const a = year % 19, b = Math.floor(year / 100), c = year % 100;
  const d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3), h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31) - 1;
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month, day);
}

function getHolidaysForDate(date, eidDates) {
  const y = date.getFullYear(), m = date.getMonth(), d = date.getDate();
  const holidays = [];
  const fixed = [
    { key: 'new_year', month: 0, day: 1 },
    { key: 'workers_day', month: 4, day: 1 },
    { key: 'democracy', month: 5, day: 12 },
    { key: 'independence', month: 9, day: 1 },
    { key: 'christmas', month: 11, day: 25 }
  ];
  fixed.forEach(h => { if (h.month === m && h.day === d) holidays.push(h.key); });

  const easter = getEaster(y);
  const easterMon = new Date(easter); easterMon.setDate(easter.getDate() + 1);
  if (easterMon.getMonth() === m && easterMon.getDate() === d) holidays.push('easter');

  const yearEids = eidDates[y] || {};
  if (yearEids.fitr) { const f = new Date(yearEids.fitr + 'T00:00:00'); if (f.getMonth() === m && f.getDate() === d) holidays.push('eid_fitr'); }
  if (yearEids.adha) { const a = new Date(yearEids.adha + 'T00:00:00'); if (a.getMonth() === m && a.getDate() === d) holidays.push('eid_adha'); }

  return holidays;
}

function fillTemplate(text, employee, settings) {
  return text
    .replace(/\{name\}/g, employee.name)
    .replace(/\{org\}/g, settings.org_name || 'NIBSS')
    .replace(/\{sender\}/g, settings.sender_name || 'NIBSS HR Team');
}

function getDefaultTemplates() {
  return {
    birthday:    { subject: '🎂 Happy Birthday, {name}!', email: 'Dear {name},\n\nOn behalf of everyone at {org}, we want to wish you a very Happy Birthday! 🎂🎉\n\nMay this special day bring you joy, laughter, and all the happiness you deserve. Your dedication and contributions to our team are truly appreciated.\n\nHere\'s to celebrating YOU today and always!\n\nWith warm regards,\n{sender}' },
    christmas:   { subject: '🎄 Merry Christmas from {org}!', email: 'Dear {name},\n\nMerry Christmas! 🎄\n\nAs the Christmas season fills the air with warmth and cheer, we at {org} want to extend our heartfelt wishes to you and your loved ones.\n\nMay your Christmas be filled with peace, love, and wonderful moments with family and friends.\n\nWith warmest regards,\n{sender}' },
    new_year:    { subject: '🎆 Happy New Year from {org}!', email: 'Dear {name},\n\nHappy New Year! 🎆\n\nAs we step into a brand new year, {org} wishes you boundless opportunities, good health, and tremendous success.\n\nThank you for your incredible contributions!\n\n{sender}' },
    eid_fitr:    { subject: '🌙 Eid Mubarak from {org}!', email: 'Dear {name},\n\nEid Mubarak! 🌙\n\nOn this blessed occasion of Eid-ul-Fitr, {org} wishes you and your family a joyous celebration filled with peace and the blessings of Allah.\n\nTaqabbal Allahu Minna wa Minkum!\n\n{sender}' },
    eid_adha:    { subject: '🐑 Eid-ul-Adha Mubarak from {org}!', email: 'Dear {name},\n\nEid-ul-Adha Mubarak! 🌙\n\nMay Allah accept your prayers and reward your faith on this auspicious occasion.\n\nHave a blessed celebration!\n\n{sender}' },
    easter:      { subject: '✝️ Happy Easter from {org}!', email: 'Dear {name},\n\nHappy Easter! ✝️🌸\n\n{org} wishes you and your family a blessed Easter filled with hope, renewal, and peace.\n\nWith warm regards,\n{sender}' },
    independence:{ subject: '🇳🇬 Happy Independence Day from {org}!', email: 'Dear {name},\n\nHappy Independence Day! 🇳🇬\n\n{org} joins millions of Nigerians in celebrating our great nation. May we continue to build a Nigeria we are all proud of!\n\n{sender}' },
    democracy:   { subject: '🗳️ Happy Democracy Day from {org}!', email: 'Dear {name},\n\nHappy Democracy Day! 🗳️🇳🇬\n\n{org} celebrates Nigeria\'s democratic journey and the values of freedom and unity.\n\n{sender}' },
    workers_day: { subject: '👷 Happy Workers Day from {org}!', email: 'Dear {name},\n\nHappy Workers\' Day! 👷🎉\n\nToday we celebrate YOU and every hardworking individual who contributes to building our organisation. Your efforts never go unnoticed.\n\nThank you for your dedication!\n\n{sender}' }
  };
}

function alreadySentToday(employeeId, eventKey) {
  const today = new Date().toISOString().slice(0, 10);
  return STORE.logs.some(l => l.employee_id === employeeId && l.event_key === eventKey && l.timestamp.slice(0, 10) === today);
}

// ===== MAIN SCHEDULER =====
async function runScheduler() {
  const { employees, settings, eid_dates } = STORE;
  const templates = STORE.templates || getDefaultTemplates();

  if (employees.length === 0) {
    console.log('No employees to send to.');
    return { sent: 0, skipped: 0, failed: 0 };
  }

  const today = new Date();
  const holidays = getHolidaysForDate(today, eid_dates || {});
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  let sent = 0, skipped = 0, failed = 0;

  for (const emp of employees) {
    if (!emp.email) continue;

    // Birthday
    if (emp.birthday) {
      const [, bMonth, bDay] = emp.birthday.split('-');
      if (parseInt(bMonth) === todayMonth && parseInt(bDay) === todayDay) {
        if (!alreadySentToday(emp.id, 'birthday')) {
          const tpl = templates.birthday;
          const result = await sendEmail(emp.email, fillTemplate(tpl.subject, emp, settings), fillTemplate(tpl.email, emp, settings), settings);
          STORE.logs.unshift({ id: Date.now().toString() + Math.random(), employee_id: emp.id, employee_name: emp.name, event_key: 'birthday', event_name: 'Birthday', email_status: result.ok ? 'sent' : 'failed', email_error: result.error || null, wa_status: 'skipped', wa_error: null, timestamp: new Date().toISOString() });
          result.ok ? sent++ : failed++;
          console.log(`Birthday email to ${emp.name}: ${result.ok ? 'OK' : result.error}`);
        } else skipped++;
      }
    }

    // Holidays
    for (const hKey of holidays) {
      if (!alreadySentToday(emp.id, hKey)) {
        const tpl = templates[hKey];
        if (!tpl) continue;
        const result = await sendEmail(emp.email, fillTemplate(tpl.subject, emp, settings), fillTemplate(tpl.email, emp, settings), settings);
        STORE.logs.unshift({ id: Date.now().toString() + Math.random(), employee_id: emp.id, employee_name: emp.name, event_key: hKey, event_name: hKey.replace(/_/g, ' '), email_status: result.ok ? 'sent' : 'failed', email_error: result.error || null, wa_status: 'skipped', wa_error: null, timestamp: new Date().toISOString() });
        result.ok ? sent++ : failed++;
      } else skipped++;
    }
  }

  STORE.logs = STORE.logs.slice(0, 500);
  console.log(`[${new Date().toISOString()}] Sent: ${sent}, Skipped: ${skipped}, Failed: ${failed}`);
  return { sent, skipped, failed };
}

// Run every day at 8:00 AM Lagos time
cron.schedule('0 8 * * *', () => {
  console.log('Running daily scheduler...');
  runScheduler();
}, { timezone: 'Africa/Lagos' });

// ===== API ROUTES =====
app.get('/', (req, res) => res.json({ status: 'NIBSS Celebrations Hub is running!', employees: STORE.employees.length, time: new Date().toISOString() }));

app.post('/api/send-now', async (req, res) => {
  const result = await runScheduler();
  res.json(result);
});

// Employees
app.get('/api/employees', (req, res) => res.json(STORE.employees));
app.post('/api/employees', (req, res) => {
  const emp = { ...req.body, id: Date.now().toString() };
  STORE.employees.push(emp);
  console.log(`Employee added: ${emp.name}. Total: ${STORE.employees.length}`);
  res.json(emp);
});
app.put('/api/employees/:id', (req, res) => {
  STORE.employees = STORE.employees.map(e => e.id === req.params.id ? { ...e, ...req.body } : e);
  res.json({ ok: true });
});
app.delete('/api/employees/:id', (req, res) => {
  STORE.employees = STORE.employees.filter(e => e.id !== req.params.id);
  res.json({ ok: true });
});

// Logs
app.get('/api/logs', (req, res) => res.json(STORE.logs));
app.delete('/api/logs', (req, res) => { STORE.logs = []; res.json({ ok: true }); });

// Settings
app.get('/api/settings', (req, res) => {
  const s = { ...STORE.settings };
  delete s.gmail_pass;
  res.json(s);
});
app.post('/api/settings', (req, res) => {
  STORE.settings = { ...STORE.settings, ...req.body };
  res.json({ ok: true });
});

// Templates
app.get('/api/templates', (req, res) => res.json(STORE.templates || getDefaultTemplates()));
app.post('/api/templates', (req, res) => {
  STORE.templates = { ...(STORE.templates || getDefaultTemplates()), ...req.body };
  res.json({ ok: true });
});

// Eid dates
app.get('/api/eid-dates', (req, res) => res.json(STORE.eid_dates || {}));
app.post('/api/eid-dates', (req, res) => {
  STORE.eid_dates = { ...STORE.eid_dates, ...req.body };
  res.json({ ok: true });
});

// Export all data (for backup)
app.get('/api/backup', (req, res) => {
  res.json({ employees: STORE.employees, templates: STORE.templates, eid_dates: STORE.eid_dates });
});

// Import data (for restore)
app.post('/api/restore', (req, res) => {
  if (req.body.employees) STORE.employees = req.body.employees;
  if (req.body.templates) STORE.templates = req.body.templates;
  if (req.body.eid_dates) STORE.eid_dates = req.body.eid_dates;
  res.json({ ok: true, employees: STORE.employees.length });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`NIBSS Celebrations Hub running on port ${PORT}`));
