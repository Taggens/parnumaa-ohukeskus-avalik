// Run setup once in the owner's Apps Script editor.
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (!props.getProperty('sheet')) {
    const file = SpreadsheetApp.create('Pärnu Ilmakeskuse tagasiside');
    file.getSheets()[0].appendRow(['Aeg', 'Leht', 'Teema', 'Sõnum']);
    props.setProperty('sheet', file.getId());
  }
  if (!props.getProperty('reader')) props.setProperty('reader', Utilities.getUuid()+Utilities.getUuid());
}
// A shared, anonymous form cannot distinguish people safely. Bound writes globally
// without collecting IP addresses, cookies, or any other visitor identifiers.
const FEEDBACK_LIMITS = Object.freeze({
  bodyBytes: 48 * 1024, messageChars: 4000,
  burst: 12, burstMs: 10 * 60 * 1000, daily: 60, dayMs: 24 * 60 * 60 * 1000,
  duplicateMs: 10 * 60 * 1000, lockMs: 2000
});

function feedbackParams_(e) {
  const post = e && e.postData;
  // Accept the native HTML form encoding. Do not mix URL query parameters with
  // the posted fields or accept duplicate/unknown fields.
  if (!post || e.queryString || typeof post.contents !== 'string' ||
      typeof post.type !== 'string' || !/^application\/x-www-form-urlencoded(?:\s*;|$)/i.test(post.type) ||
      !Number.isInteger(post.length) || post.length <= 0 ||
      post.length > FEEDBACK_LIMITS.bodyBytes || post.contents.length > FEEDBACK_LIMITS.bodyBytes)
    return null;
  const fields = Object.create(null);
  const parts = post.contents.split('&');
  if (parts.length !== 3) return null;
  const decode = s => decodeURIComponent(s.replace(/\+/g, ' '));
  try {
    for (const part of parts) {
      const separator = part.indexOf('=');
      if (separator <= 0) return null;
      const key = decode(part.slice(0, separator));
      if (!['Leht', 'Teema', 'Sõnum'].includes(key) ||
          Object.prototype.hasOwnProperty.call(fields, key))
        return null;
      fields[key] = decode(part.slice(separator + 1));
    }
  } catch (_) { return null; }
  return fields;
}

function feedbackStoredMessage_(message) {
  // Prefix formula-like text to store it literally in Sheets.
  return /^[=+@-]/.test(message) ? "'" + message : message;
}

function doPost(e) {
  // Preserve the existing authenticated reader protocol and result shape.
  const p = e && e.parameter;
  if (p && p.mode === 'read') {
    const props = PropertiesService.getScriptProperties();
    if (!p.key || p.key !== props.getProperty('reader')) throw new Error('Ligipääs puudub');
    const rows = SpreadsheetApp.openById(props.getProperty('sheet')).getSheets()[0].getDataRange().getValues().slice(1);
    return ContentService.createTextOutput(JSON.stringify(rows)).setMimeType(ContentService.MimeType.JSON);
  }

  const fields = feedbackParams_(e);
  if (!fields) return feedbackPage('invalid');
  // The current public menu has Hetkeilm, Olukord ja hoiatused, and
  // Lumekaart; preserve the older Live-ilm value for cached clients as well.
  const pages=['Hetkeilm','Olukord ja hoiatused','Ilmaprognoos','Sajuradar','Lumekaart','Teeolud',
    'Jõeseire','Mereseire','Andmeallikad','Tagasiside','Live-ilm'];
  const topics=['Teata veast','Tee ettepanek','Muu'];
  const message=(fields['Sõnum'] || '').trim();
  if (!pages.includes(fields.Leht) || !topics.includes(fields.Teema) ||
      !message || message.length > FEEDBACK_LIMITS.messageChars ||
      /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(message))
    return feedbackPage('invalid');

  // Serialize the entire read/check/write/flush transaction; otherwise
  // parallel requests can all pass the check before any new row is visible.
  let lock;
  let acquired = false;
  try {
    lock = LockService.getScriptLock();
    acquired = lock.tryLock(FEEDBACK_LIMITS.lockMs);
    if (!acquired) return feedbackPage('busy');

    const props = PropertiesService.getScriptProperties();
    const sheet = SpreadsheetApp.openById(props.getProperty('sheet')).getSheets()[0];
    const now = Date.now();
    const lastRow = sheet.getLastRow();
    const count = Math.min(FEEDBACK_LIMITS.daily, Math.max(0, lastRow - 1));
    // The limit equals the maximum number of writes in a rolling day. Reading
    // only the newest at most 60 rows is sufficient and bounds each request's work.
    const recent = count ? sheet.getRange(lastRow-count+1, 1, count, 4).getValues() : [];
    const stored = feedbackStoredMessage_(message);
    let burst = 0, daily = 0;
    for (const row of recent) {
      const age = row[0] instanceof Date ? now - row[0].getTime() : NaN;
      if (!(age >= 0 && age < FEEDBACK_LIMITS.dayMs)) continue;
      daily++;
      if (age < FEEDBACK_LIMITS.burstMs) burst++;
      // Sheets can return formula-escaped text without its leading apostrophe.
      if (age < FEEDBACK_LIMITS.duplicateMs && row[1] === fields.Leht &&
          row[2] === fields.Teema && (row[3] === message || row[3] === stored))
        return feedbackPage('duplicate');
    }
    if (burst >= FEEDBACK_LIMITS.burst || daily >= FEEDBACK_LIMITS.daily)
      return feedbackPage('rate');

    sheet.appendRow([new Date(now),fields.Leht,fields.Teema,stored]);
    SpreadsheetApp.flush();
    return feedbackPage('saved');
  } catch (_) {
    // Do not leak internal exception details or say that an unconfirmed write
    // certainly failed (an append may already have reached the spreadsheet).
    return feedbackPage('unavailable');
  } finally {
    if (acquired) {
      try { lock.releaseLock(); } catch (_) { /* Apps Script also releases the lock on exit. */ }
    }
  }
}

function feedbackPage(status) {
  const site = 'https://taggens.github.io/parnumaa-ohukeskus-avalik/';
  const messages = {
    saved: ['Aitäh tagasiside eest!', 'Sinu sõnum on salvestatud.'],
    duplicate: ['Aitäh tagasiside eest!', 'Samasugune sõnum on juba salvestatud. Uuesti seda ei lisatud.'],
    invalid: ['Kontrolli tagasisidet', 'Vali leht ja teema ning kirjuta kuni 4000 tähemärgi pikkune sõnum.'],
    rate: ['Tagasiside laekub praegu tavapärasest rohkem', 'Sinu uut sõnumit ei salvestatud. Palun proovi hiljem uuesti.'],
    busy: ['Tagasisidevorm on praegu hõivatud', 'Sinu sõnumit ei salvestatud. Palun proovi mõne hetke pärast uuesti.'],
    unavailable: ['Tagasisidevorm pole praegu saadaval', 'Salvestamist ei saanud kinnitada. Palun proovi mõne hetke pärast uuesti.']
  };
  const [title, detail] = messages[status] || messages.unavailable;
  const saved = status === 'saved' || status === 'duplicate';
  const link = saved ? 'Tagasi ilmakeskusesse' : 'Tagasi vormile';
  return HtmlService.createHtmlOutput(`<!doctype html>
<html lang="et"><head><style>
:root{color-scheme:dark;font-family:Inter,system-ui,-apple-system,"Segoe UI",sans-serif;color:#e8f1f7;background:#07111f}
*{box-sizing:border-box}
body{margin:0;padding:clamp(24px,8vh,88px) 16px}
main{max-width:520px;margin:auto;background:#101f30;border:1px solid #20384b;border-radius:15px;padding:clamp(22px,5vw,40px)}
header{display:flex;align-items:center;gap:10px;color:#b1c9cc;font-weight:650}
img{border-radius:10px}
h1{font-size:clamp(1.5rem,5vw,2rem);line-height:1.15;margin:32px 0 10px}
p{color:#b1c3d2;line-height:1.5;margin:0 0 26px}
a{display:inline-flex;align-items:center;min-height:46px;padding:10px 18px;border-radius:8px;background:#83e1ce;color:#103c3a;font-weight:700;text-decoration:none}
a:hover{background:#a0eddf}a:focus-visible{outline:2px solid #83e1ce;outline-offset:4px}
</style></head><body><main><header><img width="36" height="36" alt="" src="${site}icon-192.png">Pärnu Ilmakeskus</header>
<h1>${title}</h1><p>${detail}</p><a target="_top" href="${site}${saved?'#live':'#feedback'}">${link}</a>
</main></body></html>`).setTitle(title+' · Pärnu Ilmakeskus').addMetaTag('viewport','width=device-width, initial-scale=1');
}
