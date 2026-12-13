const http = require('http');
const fs = require('fs');
const path = require('path');

const API_URL = process.env.API_URL;  // set in Railway Variables, never in the code
const PROJECT_NAME = process.env.PROJECT_NAME || process.env.RAILWAY_SERVICE_NAME || '';
const ROOT = __dirname;               // the folder with index.html
const MAX_BODY = 100 * 1024;          // biggest form we accept: 100 KB

// File types this server knows how to show. Add a line for a new type.
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css':  'text/css; charset=utf-8',
  '.js':   'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.png':  'image/png',
  '.jpg':  'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif':  'image/gif',
  '.svg':  'image/svg+xml',
  '.ico':  'image/x-icon',
  '.webp': 'image/webp',
  '.pdf':  'application/pdf',
  '.txt':  'text/plain; charset=utf-8'
};

// Files that must stay private.
const HIDDEN = ['server.js', 'package.json', 'package-lock.json', 'node_modules'];

if (!API_URL) {
  console.error('API_URL is not set. Add it in Railway > Variables, or saving will always fail.');
}

// Works out which page to send the visitor back to after saving:
// the page the form was on (if it was on this website), otherwise "/".
function backPage(req) {
  try {
    const ref = new URL(req.headers.referer || '');
    if (ref.host === req.headers.host) return ref.pathname;
  } catch (e) { /* no or odd referer: use "/" */ }
  return '/';
}

// Works out the visitor's IP address. On Railway the visitor's address is
// the FIRST one in the "X-Forwarded-For" header (Railway adds it); when that
// header is missing (e.g. on your own computer) the direct connection is used.
// Railway's advice (2026): use the leftmost X-Forwarded-For entry. It is good for
// record-keeping, but a clever visitor can fake it, so don't use it as a password.
function visitorIp(req) {
  const fwd = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = fwd || req.socket.remoteAddress || '';
  return ip.replace(/^::ffff:/, '').slice(0, 100);
}

// Works out the "go to this page on THIS website after saving" address from
// the form's action (?next=/some-page.html). For safety only a page on this
// same website is allowed: the address must start with a single "/" (so no
// "//other-site" and no address on another website).
function nextPage(req) {
  try {
    const q = new URL(req.url, 'http://x').searchParams.get('next') || '';
    if (/^\/(?!\/)[^\\\s]*$/.test(q)) return q;
  } catch (e) { /* no or odd next: ignore */ }
  return '';
}

// ---------- 1. Saving: POST /submit ----------
function handleSubmit(req, res) {
  const back = backPage(req);
  const next = nextPage(req);   // optional page on THIS website (?next=/...)
  // ok = saved or not. goTo = optional address from save-api ('redirect' in
  // save-api's index.php). On success: a ?next page on this website wins,
  // then save-api's address, otherwise back to the form page with ?saved=1.
  const done = (ok, goTo) => {
    const target = ok ? (next || goTo || back + '?saved=1') : back + '?error=1';
    res.writeHead(303, { Location: target });
    res.end();
  };

  // Only normal forms. A form with a file upload (enctype="multipart/form-data") is not supported.
  if (!(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) {
    console.error('Refused: the form must be a normal form without file uploads.');
    return done(false);
  }

  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_BODY) { tooBig = true; return; }
    chunks.push(chunk);
  });
  req.on('end', async () => {
    if (tooBig) { console.error('Refused: form bigger than 100 KB.'); return done(false); }

    // Add the AUTOMATIC FIELDS (see the comment at the top).
    // .set() replaces a form box with the same name, so they cannot be faked.
    const form = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
    form.set('user_agent', String(req.headers['user-agent'] || '').slice(0, 1000));
    form.set('ip_address', visitorIp(req));
    let ok = false;
    let goTo = '';
    try {
      const r = await fetch(API_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Project': PROJECT_NAME          // tells save-api which project this is
        },
        body: form.toString(),
        redirect: 'manual'                   // we only read save-api's answer, we do not follow it
      });
      ok = (r.headers.get('location') || '').includes('saved=1');
      // AFTER-SAVE ADDRESS: only taken from save-api's answer (never from the
      // form), and only if it is a normal http:// or https:// address.
      const red = (r.headers.get('x-redirect') || '').trim();
      if (ok && /^https?:\/\/[^\s]+$/i.test(red)) goTo = red;
      if (!ok) console.error('save-api did not save it. Check save-api Logs on Railway.');
    } catch (e) {
      console.error('Could not reach save-api:', e.message);
    }
    done(ok, goTo);
  });
}

// ---------- 1b. View Entries: POST /entries ----------
// The View Entries page (view.html) sends the password here. We pass it on to
// save-api's /entries read endpoint (adding the X-Project header), and hand
// save-api's JSON answer straight back. This keeps ".php" hidden: the page
// only ever talks to this website, never to save-api directly. READ ONLY.
function handleEntries(req, res) {
  const sendJson = (code, text) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(text);
  };

  if (!(req.headers['content-type'] || '').startsWith('application/x-www-form-urlencoded')) {
    return sendJson(400, '{"error":"bad request"}');
  }

  const chunks = [];
  let size = 0;
  let tooBig = false;
  req.on('data', chunk => {
    size += chunk.length;
    if (size > MAX_BODY) { tooBig = true; return; }
    chunks.push(chunk);
  });
  req.on('end', async () => {
    if (tooBig) { return sendJson(413, '{"error":"request too big"}'); }
    try {
      const url = new URL('/entries', API_URL).toString();   // save-api's read endpoint
      const r = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'X-Project': PROJECT_NAME          // tells save-api which project to read
        },
        body: Buffer.concat(chunks).toString('utf8')
      });
      const text = await r.text();
      sendJson(r.status, text);
    } catch (e) {
      console.error('Could not reach save-api /entries:', e.message);
      sendJson(502, '{"error":"could not reach save-api"}');
    }
  });
}

// ---------- 2. Showing pages: GET ----------
function handleFile(req, res) {
  let urlPath;
  try {
    urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  } catch (e) {
    res.writeHead(400); return res.end('Bad request');
  }
  if (urlPath.endsWith('/')) urlPath += 'index.html';

  const file = path.normalize(path.join(ROOT, urlPath));
  const parts = path.relative(ROOT, file).split(path.sep);
  const blocked = !file.startsWith(ROOT + path.sep)
    || parts.some(p => p.startsWith('.'))
    || HIDDEN.includes(parts[0]);
  const type = TYPES[path.extname(file).toLowerCase()];

  if (blocked || !type) { res.writeHead(404); return res.end('Not found'); }

  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': type });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(file).pipe(res);
  });
}

http.createServer((req, res) => {
  const pathname = req.url.split('?')[0];
  if (req.method === 'POST' && pathname === '/submit')  return handleSubmit(req, res);
  if (req.method === 'POST' && pathname === '/entries') return handleEntries(req, res);
  if (req.method === 'GET' || req.method === 'HEAD') return handleFile(req, res);
  res.writeHead(404);
  res.end('Not found');
}).listen(process.env.PORT || 3000, () => {
  console.log('Website running. Project name:', PROJECT_NAME || '(none, save-api default will be used)');
});
