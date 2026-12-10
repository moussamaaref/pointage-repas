'use strict';
// Diffusion temps réel (Server-Sent Events) vers la supervision et les écrans de borne.
const clients = new Set();

function abonner(req, res, filtre) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 2000\n\n');
  const c = { res, filtre };
  clients.add(c);
  const ping = setInterval(() => res.write(': ping\n\n'), 20000);
  req.on('close', () => { clearInterval(ping); clients.delete(c); });
}

function diffuser(type, donnees) {
  const msg = `event: ${type}\ndata: ${JSON.stringify(donnees)}\n\n`;
  for (const c of clients) {
    if (c.filtre && !c.filtre(type, donnees)) continue;
    try { c.res.write(msg); } catch { /* client parti */ }
  }
}

module.exports = { abonner, diffuser };
