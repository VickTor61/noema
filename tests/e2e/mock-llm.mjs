import http from 'http';
import { appendFileSync } from 'fs';
// A tiny OpenAI-compatible streaming server for tests. Say ERROR for a 401, STALL to hang.
const LOG = process.argv[2] ?? '/dev/null';
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', async () => {
    const j = JSON.parse(body || '{}');
    const last = j.messages?.filter((m) => m.role === 'user').pop()?.content ?? '';
    appendFileSync(LOG, JSON.stringify({ t: Date.now(), model: j.model, stream: j.stream, user: last, n: j.messages?.length }) + '\n');
    if (/ERROR/.test(last)) { res.writeHead(401, { ...cors, 'Content-Type': 'application/json' }); return res.end('{"error":{"message":"bad key"}}'); }
    res.writeHead(200, { ...cors, 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
    if (/STALL/.test(last)) { res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hmm' } }] })}\n\n`); return; }
    const reply = `I heard you say: ${last.replace(/[?.!]+$/, '')}. Standing on Mars, you would feel lighter, about a third of your weight. The sky would glow a dusty butterscotch, and the silence would be absolute.`;
    for (const tok of reply.match(/\S+\s*/g)) {
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: tok } }] })}\n\n`);
      await new Promise((r) => setTimeout(r, 35));
    }
    res.write('data: [DONE]\n\n');
    res.end();
  });
}).listen(8787, () => console.log('mock on 8787'));
