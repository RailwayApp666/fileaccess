/*
 * =====================================================================
 *  server.js  :  COMMON FILE - the same for EVERY website project
 * =====================================================================
 *
 *  Put this file (and package.json) next to your index.html in the
 *  website's GitHub repo. You do NOT change anything in this file.
 *  What is different per project is set in Railway > Variables.
 *
 *  WHAT IT DOES (plain English)
 *    1. Shows your website: index.html and any other files in the repo
 *       (other .html pages, pictures, .css files ...).
 *    2. When a visitor clicks Save, the browser sends the form to /submit
 *       on THIS website. Visitors never see the save-api address and no
 *       ".php" appears anywhere.
 *    3. This file passes the form on to save-api (address in API_URL) and
 *       tells save-api which project it is (PROJECT_NAME).
 *    4. It sends the visitor back to the form page with
 *         ?saved=1  -> the message script shows the green "Saved" text
 *                      (or, if the project has a 'redirect' address in
 *                      save-api's index.php, to that address instead)
 *         ?error=1  -> the message script shows the red error text
 *
 *  RAILWAY VARIABLES  (Railway > this website's service > Variables)
 *    API_URL       https://save-api-production-1c90a719.up.railway.app/submit
 *                  (the same for every project)
 *    PROJECT_NAME  your project's name, e.g. my-project
 *                  It must be EXACTLY the same as the project name in the
 *                  "YOUR PROJECTS" section of save-api's index.php.
 *
 *  WHAT YOUR HTML NEEDS  (see form-snippet.html, it has all 3 parts)
 *    1. the form tag:     <form method="post" action="/submit">
 *    2. every box has a name="..." that is also in the project's
 *       'fields' list in save-api's index.php
 *    3. optional: the small message script for the green / red message
 *
 *  TO ADD A FIELD    : add the box to the HTML form AND its name to the
 *                      'fields' list in save-api's index.php. Not here.
 *  AUTOMATIC FIELDS (added here, the visitor does not type them)
 *    user_agent  : the visitor's browser and device, e.g.
 *                  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) ... Chrome/..."
 *    ip_address  : the visitor's IP address
 *    They are added to EVERY form this file sends. If a form has a box with
 *    the same name, the box is replaced, so a visitor cannot fake them.
 *    To SAVE them for a project, add 'user_agent', 'ip_address' to that
 *    project's 'fields' list in save-api's index.php (each becomes its own
 *    column). If they are not in the list, save-api simply ignores them.
 *    Do NOT add boxes for them in your HTML.
 *    (They must be taken here, not in save-api: save-api only sees this
 *    server, not the visitor.)
 *
 *  GO TO ANOTHER WEBSITE AFTER SAVING
 *    Set it in save-api's index.php, NOT here: add a line like
 *        'redirect' => 'https://www.example.com',
 *    to the project's block. After a successful Save this file sends the
 *    visitor there. If saving fails, the visitor returns to the form with
 *    ?error=1 as usual.
 *
 *  TO ADD A PAGE     : put another .html file in the repo. After Save the
 *                      visitor returns to the same page the form was on.
 *  TO ADD A PROJECT  : new repo with your index.html + this file +
 *                      package.json, new Railway service, set the 2
 *                      variables, and add a block in save-api's index.php.
 *
 *  Never shown to visitors: server.js, package.json, package-lock.json,
 *  node_modules and files starting with a dot.
 *  Not supported: file uploads (<input type="file">).
 * =====================================================================
 */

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

// ---------- 1. Saving: POST /submit ----------
function handleSubmit(req, res) {
  const back = backPage(req);
  // ok = saved or not. goTo = optional address from save-api ('redirect' in
  // save-api's index.php). Without goTo the visitor returns to the form page.
  const done = (ok, goTo) => {
    res.writeHead(303, { Location: (ok && goTo) ? goTo : back + (ok ? '?saved=1' : '?error=1') });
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
  if (req.method === 'POST' && pathname === '/submit') return handleSubmit(req, res);
  if (req.method === 'GET' || req.method === 'HEAD') return handleFile(req, res);
  res.writeHead(404);
  res.end('Not found');
}).listen(process.env.PORT || 3000, () => {
  console.log('Website running. Project name:', PROJECT_NAME || '(none, save-api default will be used)');
});
