// ===== NIBSS CELEBRATIONS HUB — BACKEND SERVER =====
require('dotenv').config();
const express = require('express');
const nodemailer = require('nodemailer');
const cron = require('node-cron');
const cors = require('cors');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(cors());
app.use(express.json());

const DATA_FILE = path.join(__dirname, 'data.json');

// ===== DATA HELPERS =====
function readData() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify({ employees: [], logs: [], settings: defaultSettings(), templates: null, eid_dates: {} }));
  }
  return JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
}

function writeData(data) {
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2));
}

function defaultSettings() {
  return {
    gmail_user: process.env.GMAIL_USER || '',
    gmail_pass: process.env.GMAIL_PASS || '',
    org_name: 'NIBSS',
    sender_name: 'NIBSS HR Team',
    send_time_hour: 8,
    send_time_minute: 0
  };
}

// ===== EMAIL SENDER =====
async function sendEmail(to, subject, body, settings) {
  const user = settings.gmail_user || process.env.GMAIL_USER;
  const pass = settings.gmail_pass || process.env.GMAIL_PASS;
  if (!user || !pass) return { ok: false, error: 'Gmail not configured' };

  try {
    const transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: { user, pass }
    });
    await transporter.sendMail({
      from: `"${settings.sender_name}" <${user}>`,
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
  const lines = body.split('\n').map(l => `<p style="margin:0 0 10px">${l}</p>`).join('');
  return `
    <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;background:#f5f6fa;padding:20px">
      <div style="background:#1a3c5e;padding:24px 32px;border-radius:12px 12px 0 0">
        <h1 style="color:white;margin:0;font-size:22px">${settings.org_name}</h1>
        <p style="color:rgba(255,255,255,0.7);margin:4px 0 0;font-size:13px">Celebrations Hub</p>
      </div>
      <div style="background:white;padding:32px;border-radius:0 0 12px 12px;border:1px solid #e0e6ef">
        ${lines}
      </div>
      <p style="text-align:center;color:#999;font-size:12px;margin-top:16px">
        Sent by ${settings.org_name} Celebrations Hub
      </p>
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
    { key: 'new_year',     month: 0,  day: 1  },
    { key: 'workers_day',  month: 4,  day: 1  },
    { key: 'democracy',    month: 5,  day: 12 },
    { key: 'independence', month: 9,  day: 1  },
    { key: 'christmas',    month: 11, day: 25 }
  ];

  fixed.forEach(h => { if (h.month === m && h.day === d) holidays.push(h.key); });

  // Easter Monday
  const easter = getEaster(y);
  const easterMon = new Date(easter); easterMon.setDate(easter.getDate() + 1);
  if (easterMon.getMonth() === m && easterMon.getDate() === d) holidays.push('easter');

  // Eid
  const yearEids = eidDates[y] || {};
  if (yearEids.fitr) {
    const fitr = new Date(yearEids.fitr + 'T00:00:00');
    if (fitr.getMonth() === m && fitr.getDate() === d) holidays.push('eid_fitr');
  }
  if (yearEids.adha) {
    const adha = new Date(yearEids.adha + 'T00:00:00');
    if (adha.getMonth() === m && adha.getDate() === d) holidays.push('eid_adha');
  }

  return holidays;
}

// ===== TEMPLATE FILLER =====
function fillTemplate(text, employee, settings) {
  return text
    .replace(/\{name\}/g, employee.name)
    .replace(/\{org\}/g, settings.org_name)
    .replace(/\{sender\}/g, settings.sender_name);
}

function getDefaultTemplates() {
  return {
    birthday: {
      subject: '🎂 Happy Birthday, {name}!',
      email: `Dear {name},\n\nOn behalf of everyone at {org}, we want to wish you a very Happy Birthday! 🎂🎉\n\nMay this special day bring you joy, laughter, and all the happiness you deserve. Your dedication and contributions to our team are truly appreciated.\n\nHere's to celebrating YOU today and always!\n\nWith warm regards,\n{sender}`
    },
    christmas: { subject: '🎄 Merry Christmas from {org}!', email: `Dear {name},\n\nMerry Christmas! 🎄\n\nAs the Christmas season fills the air with warmth and cheer, we at {org} want to extend our heartfelt wishes to you and your loved ones.\n\nMay your Christmas be filled with peace, love, and wonderful moments with family.\n\nWith warmest regards,\n{sender}` },
    new_year: { subject: '🎆 Happy New Year from {org}!', email: `Dear {name},\n\nHappy New Year! 🎆\n\nAs we step into a brand new year, {org} wishes you boundless opportunities, good health, and tremendous success.\n\nThank you for your incredible contributions. We look forward to achieving even greater milestones together!\n\n{sender}` },
    eid_fitr: { subject: '🌙 Eid Mubarak from {org}!', email: `Dear {name},\n\nEid Mubarak! 🌙\n\nOn this blessed occasion of Eid-ul-Fitr, {org} wishes you and your family a joyous celebration filled with peace and the blessings of Allah.\n\nTaqabbal Allahu Minna wa Minkum!\n\n{sender}` },
    eid_adha: { subject: '🐑 Eid-ul-Adha Mubarak from {org}!', email: `Dear {name},\n\nEid-ul-Adha Mubarak! 🌙\n\nMay Allah accept your prayers and reward your faith on this auspicious occasion.\n\nHave a blessed celebration!\n\n{sender}` },
    easter: { subject: '✝️ Happy Easter from {org}!', email: `Dear {name},\n\nHappy Easter! ✝️🌸\n\n{org} wishes you and your family a blessed Easter filled with hope, renewal, and peace.\n\nWith warm regards,\n{sender}` },
    independence: { subject: '🇳🇬 Happy Independence Day from {org}!', email: `Dear {name},\n\nHappy Independence Day! 🇳🇬\n\n{org} joins millions of Nigerians in celebrating our great nation. May we continue to build a Nigeria we are all proud of!\n\n{sender}` },
    democracy: { subject: '🗳️ Happy Democracy Day from {org}!', email: `Dear {name},\n\nHappy Democracy Day! 🗳️🇳🇬\n\n{org} celebrates Nigeria's democratic journey and the values of freedom and unity that bind us together.\n\n{sender}` },
    workers_day: { subject: '👷 Happy Workers Day from {org}!', email: `Dear {name},\n\nHappy Workers' Day! 👷🎉\n\nToday we celebrate YOU and every hardworking individual who contributes to building our nation and our organisation. Your efforts never go unnoticed.\n\nThank you for your dedication!\n\n{sender}` }
  };
}

// ===== ALREADY SENT CHECK =====
function alreadySentToday(logs, employeeId, eventKey) {
  const today = new Date().toISOString().slice(0, 10);
  return logs.some(l => l.employee_id === employeeId && l.event_key === eventKey && l.timestamp.slice(0, 10) === today);
}

// ===== MAIN SCHEDULER =====
async function runScheduler(manual = false) {
  const data = readData();
  const { employees, settings, eid_dates } = data;
  const templates = data.templates || getDefaultTemplates();
  const logs = data.logs || [];

  const today = new Date();
  const holidays = getHolidaysForDate(today, eid_dates || {});
  const todayMonth = today.getMonth() + 1;
  const todayDay = today.getDate();

  let sent = 0, skipped = 0, failed = 0;
  const newLogs = [];

  for (const emp of employees) {
    // Check birthday
    if (emp.birthday) {
      const [, bMonth, bDay] = emp.birthday.split('-');
      if (parseInt(bMonth) === todayMonth && parseInt(bDay) === todayDay) {
        if (!alreadySentToday(logs, emp.id, 'birthday')) {
          const tpl = templates.birthday;
          const subject = fillTemplate(tpl.subject, emp, settings);
          const body = fillTemplate(tpl.email, emp, settings);
          const result = await sendEmail(emp.email, subject, body, settings);
          newLogs.push({ id: Date.now().toString() + Math.random(), employee_id: emp.id, employee_name: emp.name, event_key: 'birthday', event_name: 'Birthday', email_status: result.ok ? 'sent' : 'failed', email_error: result.error || null, wa_status: 'skipped', wa_error: null, timestamp: new Date().toISOString() });
          result.ok ? sent++ : failed++;
        } else skipped++;
      }
    }

    // Check holidays
    for (const hKey of holidays) {
      if (!alreadySentToday(logs, emp.id, hKey)) {
        const tpl = templates[hKey];
        if (!tpl) continue;
        const subject = fillTemplate(tpl.subject, emp, settings);
        const body = fillTemplate(tpl.email, emp, settings);
        const result = await sendEmail(emp.email, subject, body, settings);
        newLogs.push({ id: Date.now().toString() + Math.random(), employee_id: emp.id, employee_name: emp.name, event_key: hKey, event_name: hKey.replace('_', ' '), email_status: result.ok ? 'sent' : 'failed', email_error: result.error || null, wa_status: 'skipped', wa_error: null, timestamp: new Date().toISOString() });
        result.ok ? sent++ : failed++;
      } else skipped++;
    }
  }

  // Save new logs
  data.logs = [...newLogs, ...logs].slice(0, 500);
  writeData(data);

  console.log(`[${new Date().toISOString()}] Scheduler ran — Sent: ${sent}, Skipped: ${skipped}, Failed: ${failed}`);
  return { sent, skipped, failed };
}

// ===== CRON JOB — runs every day at 8:00 AM Nigeria time (UTC+1) =====
cron.schedule('0 7 * * *', () => {
  console.log('Running daily scheduler...');
  runScheduler();
}, { timezone: 'Africa/Lagos' });

// ===== API ROUTES =====

// Health check
app.get('/', (req, res) => res.json({ status: 'NIBSS Celebrations Hub is running!', time: new Date().toISOString() }));

// Run scheduler manually
app.post('/api/send-now', async (req, res) => {
  const result = await runScheduler(true);
  res.json(result);
});

// Employees
app.get('/api/employees', (req, res) => res.json(readData().employees));
app.post('/api/employees', (req, res) => {
  const data = readData();
  const emp = { ...req.body, id: Date.now().toString() };
  data.employees.push(emp);
  writeData(data);
  res.json(emp);
});
app.put('/api/employees/:id', (req, res) => {
  const data = readData();
  data.employees = data.employees.map(e => e.id === req.params.id ? { ...e, ...req.body } : e);
  writeData(data);
  res.json({ ok: true });
});
app.delete('/api/employees/:id', (req, res) => {
  const data = readData();
  data.employees = data.employees.filter(e => e.id !== req.params.id);
  writeData(data);
  res.json({ ok: true });
});

// Logs
app.get('/api/logs', (req, res) => res.json(readData().logs));
app.delete('/api/logs', (req, res) => {
  const data = readData(); data.logs = []; writeData(data);
  res.json({ ok: true });
});

// Settings
app.get('/api/settings', (req, res) => {
  const s = { ...readData().settings };
  delete s.gmail_pass; // never expose password
  res.json(s);
});
app.post('/api/settings', (req, res) => {
  const data = readData();
  data.settings = { ...data.settings, ...req.body };
  writeData(data);
  res.json({ ok: true });
});

// Templates
app.get('/api/templates', (req, res) => res.json(readData().templates || getDefaultTemplates()));
app.post('/api/templates', (req, res) => {
  const data = readData();
  data.templates = { ...(data.templates || getDefaultTemplates()), ...req.body };
  writeData(data);
  res.json({ ok: true });
});

// Eid dates
app.get('/api/eid-dates', (req, res) => res.json(readData().eid_dates || {}));
app.post('/api/eid-dates', (req, res) => {
  const data = readData();
  data.eid_dates = { ...(data.eid_dates || {}), ...req.body };
  writeData(data);
  res.json({ ok: true });
});

// Test email
app.post('/api/test-email', async (req, res) => {
  const { to } = req.body;
  const settings = readData().settings;
  const result = await sendEmail(to, '✅ NIBSS Celebrations Hub — Test Email', 'This is a test email. Your setup is working correctly!', settings);
  res.json(result);
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`NIBSS Celebrations Hub backend running on port ${PORT}`));
