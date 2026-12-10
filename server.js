const http = require('http');
const fs = require('fs');
const path = require('path');

const API_URL = process.env.API_URL; // set in Railway Variables, never in the code
const page = path.join(__dirname, 'index.html');

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url === '/submit') {
    let body = '';
    req.on('data', chunk => { body += chunk; if (body.length > 1e5) req.destroy(); });
    req.on('end', async () => {
      let ok = false;
      try {
        const r = await fetch(API_URL, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body,
          redirect: 'manual'
        });
        ok = (r.headers.get('location') || '').includes('saved=1');
      } catch (e) {
        console.error('Forward failed:', e.message);
      }
      res.writeHead(303, { Location: ok ? '/?saved=1' : '/?error=1' });
      res.end();
    });
    return;
  }
  if (req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(page).pipe(res);
    return;
  }
  res.writeHead(404);
  res.end('Not found');
}).listen(process.env.PORT || 3000);
