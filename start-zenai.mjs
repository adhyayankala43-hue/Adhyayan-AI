#!/usr/bin/env node
/**
 * start-zenai.mjs — Fast zero-dependency local bridge for Adhyayan AI + OpenCode Zen FREE models
 *
 * Optimizations:
 *  1. Starts & reuses the warm persistent `opencode service` (no per-message cold boot!)
 *  2. Invokes the native `opencode.exe` directly on Windows (no cmd.exe wrapper overhead)
 *  3. Reuses OpenCode sessions per chatId for prompt caching (saves ~32K cold tokens/turn)
 *  4. Only passes `--thinking` when requested by the UI's Think toggle
 *  5. Streams SSE immediately as tokens arrive
 *
 * Run:  node start-zenai.mjs
 * Open: http://127.0.0.1:8787
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const HTML_FILE = fs.existsSync(path.join(__dirname, 'index.html'))
  ? path.join(__dirname, 'index.html')
  : path.join(__dirname, 'ZenAI-Studio.html');
const HOST = '127.0.0.1';
const PORT = Number(process.env.PORT || 8787);
const IS_WIN = process.platform === 'win32';
const SAFE_MODEL_RE = /^[a-z0-9._-]+$/i;

// Resolve native opencode executable directly (skips cmd.exe shell overhead on Windows)
function resolveOpenCodeBin() {
  if (IS_WIN && process.env.APPDATA) {
    const nativeExe = path.join(process.env.APPDATA, 'npm', 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
    if (fs.existsSync(nativeExe)) return { cmd: nativeExe, shell: false };
  }
  return { cmd: IS_WIN ? 'opencode.cmd' : 'opencode', shell: IS_WIN };
}
const OC_BIN = resolveOpenCodeBin();

// Map frontend chat IDs -> warm OpenCode session IDs (enables prompt cache reuse!)
const sessionMap = new Map();
let warmServiceUrl = null;

function ensureWarmService() {
  try {
    const out = execFileSync(OC_BIN.cmd, ['service', 'start'], {
      shell: OC_BIN.shell,
      windowsHide: true,
      encoding: 'utf8',
      timeout: 12000
    }).trim();
    const match = out.match(/https?:\/\/127\.0\.0\.1:\d+/);
    warmServiceUrl = match ? match[0] : null;
    if (warmServiceUrl) console.log(`  Warm OpenCode service: ${warmServiceUrl}`);
  } catch (err) {
    console.warn(`  Note: could not pre-start opencode service (${err.message}). CLI will auto-connect.`);
  }
}

function buildTurnPrompt(messages = [], hasExistingSession = false) {
  if (!Array.isArray(messages) || messages.length === 0) return 'Hello';
  const toText = m => Array.isArray(m.content)
    ? m.content.filter(p => p.type === 'text').map(p => p.text).join('\n')
    : String(m.content ?? '');

  // If reusing a warm session, send ONLY the latest user message (huge speedup!)
  if (hasExistingSession) {
    for (let i = messages.length - 1; i >= 0; i--) {
      if (messages[i].role === 'user') return toText(messages[i]).trim() || 'Continue.';
    }
  }

  const sys = [];
  const turns = [];
  for (const m of messages) {
    const text = toText(m).trim();
    if (!text) continue;
    if (m.role === 'system') sys.push(text);
    else turns.push(`${m.role === 'assistant' ? 'Assistant' : 'User'}: ${text}`);
  }
  // Keep prompt compact on turn 1 when only system + single user message exist
  if (turns.length === 1) {
    const userTxt = turns[0].replace(/^User:\s*/, '');
    return sys.length ? `${sys.join('\n')}\n\n${userTxt}` : userTxt;
  }
  let out = '';
  if (sys.length) out += `${sys.join('\n')}\n\n`;
  out += turns.join('\n\n') + '\n\nRespond directly to the latest User message.';
  return out;
}

function sendCors(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Api-Key');
}

function handleChat(req, res) {
  const chunks = [];
  req.on('data', c => chunks.push(c));
  req.on('end', () => {
    let body = {};
    try { body = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Invalid JSON body' } }));
    }

    const rawModel = String(body.model || 'nemotron-3.5-lightning-free').replace(/^opencode\//, '');
    if (!SAFE_MODEL_RE.test(rawModel)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'Invalid model ID' } }));
    }

    const clientChatId = typeof body.session_id === 'string' && body.session_id.length <= 80 ? body.session_id : null;
    const messageCount = Array.isArray(body.messages) ? body.messages.length : 0;
    // Only reuse cached session on multi-turn continuations (not fresh chats or edits/retries that shortened history)
    let ocSessionId = null;
    if (clientChatId && sessionMap.has(clientChatId)) {
      const entry = sessionMap.get(clientChatId);
      if (messageCount > entry.msgCount && entry.model === rawModel) {
        ocSessionId = entry.ocSessionId;
      } else {
        sessionMap.delete(clientChatId);
      }
    }

    const wantThinking = body.think === true;
    const prompt = buildTurnPrompt(body.messages, !!ocSessionId);
    const stream = body.stream !== false;

    // Extract image data URLs from the latest user message and pass via --file
    const tempFiles = [];
    const lastUser = [...(body.messages || [])].reverse().find(m => m.role === 'user');
    if (lastUser && Array.isArray(lastUser.content)) {
      for (const part of lastUser.content) {
        if (part?.type !== 'image_url') continue;
        const url = typeof part.image_url === 'string' ? part.image_url : part.image_url?.url;
        if (!url || !url.startsWith('data:image/')) continue;
        const m = url.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
        if (!m) continue;
        const rawExt = m[1].toLowerCase().replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '') || 'png';
        const tmpPath = path.join(os.tmpdir(), `adhyayan_img_${Date.now()}_${tempFiles.length}.${rawExt}`);
        try {
          fs.writeFileSync(tmpPath, Buffer.from(m[2], 'base64'));
          tempFiles.push(tmpPath);
        } catch {}
      }
    }
    const removeTempFiles = () => {
      for (const f of tempFiles) {
        try { fs.unlinkSync(f); } catch {}
      }
    };

    const args = ['run', '--model', `opencode/${rawModel}`, '--format', 'json', '--archived'];
    if (wantThinking) args.push('--thinking');
    if (ocSessionId) args.push('--session', ocSessionId);
    for (const f of tempFiles) args.push('--file', f);

    const t0 = Date.now();
    const child = spawn(OC_BIN.cmd, args, {
      stdio: ['pipe', 'pipe', 'pipe'],
      shell: OC_BIN.shell,
      windowsHide: true
    });

    const id = `chatcmpl_zen_${t0}`;
    const created = Math.floor(t0 / 1000);
    let closed = false;
    let buf = '';
    let accText = '';
    let accReason = '';
    let discoveredSession = ocSessionId;
    let errText = '';
    let sentHeaders = false;

    const cleanup = () => {
      closed = true;
      try { child.kill(); } catch {}
      removeTempFiles();
    };
    res.on('close', () => { if (!res.writableEnded) cleanup(); });

    const emitChunk = (delta) => {
      if (closed || !stream) return;
      if (!sentHeaders) {
        sentHeaders = true;
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
          'Connection': 'keep-alive',
          'X-Accel-Buffering': 'no'
        });
        res.flushHeaders?.();
      }
      res.write(`data: ${JSON.stringify({
        id, object: 'chat.completion.chunk', created, model: rawModel,
        choices: [{ index: 0, delta, finish_reason: null }]
      })}\n\n`);
    };

    child.stdout.on('data', chunk => {
      buf += chunk.toString('utf8');
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('{')) continue;
        try {
          const ev = JSON.parse(trimmed);
          if (ev.sessionID && !discoveredSession) discoveredSession = ev.sessionID;
          const partType = ev.part?.type || ev.type;
          const text = ev.part?.text ?? ev.text ?? '';
          if ((ev.type === 'reasoning' || partType === 'reasoning') && text) {
            accReason += text;
            emitChunk({ reasoning_content: text });
          } else if ((ev.type === 'text' || partType === 'text') && text) {
            accText += text;
            emitChunk({ content: text });
          } else if (ev.type === 'error') {
            errText += (ev.error?.message || ev.message || JSON.stringify(ev));
          }
        } catch {}
      }
    });

    child.stderr.on('data', d => { errText += d.toString('utf8'); });

    child.on('error', err => {
      removeTempFiles();
      if (res.writableEnded) return;
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: { message: `Failed to start opencode CLI: ${err.message}` } }));
    });

    child.on('close', code => {
      removeTempFiles();
      if (closed || res.writableEnded) return;
      if (buf.trim().startsWith('{')) {
        try {
          const ev = JSON.parse(buf.trim());
          if (ev.sessionID && !discoveredSession) discoveredSession = ev.sessionID;
          if (ev.type === 'text' && ev.part?.text) accText += ev.part.text;
        } catch {}
      }

      if (clientChatId && discoveredSession && accText) {
        sessionMap.set(clientChatId, { ocSessionId: discoveredSession, model: rawModel, msgCount: messageCount });
        if (sessionMap.size > 100) sessionMap.delete(sessionMap.keys().next().value);
      }

      const elapsed = ((Date.now() - t0) / 1000).toFixed(2);
      console.log(`  [${rawModel}] ${ocSessionId ? 'warm-cache' : 'new-sess'} think=${wantThinking} ${elapsed}s`);

      if (code !== 0 && !accText) {
        if (clientChatId) sessionMap.delete(clientChatId);
        if (!sentHeaders) {
          res.writeHead(502, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({ error: { message: errText.trim() || `opencode exited with code ${code}` } }));
        }
        res.write(`data: ${JSON.stringify({ error: { message: errText.trim() || `exit ${code}` } })}\n\n`);
        return res.end('data: [DONE]\n\n');
      }

      if (stream) {
        if (!sentHeaders) {
          res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
        }
        res.write(`data: ${JSON.stringify({
          id, object: 'chat.completion.chunk', created, model: rawModel,
          choices: [{ index: 0, delta: {}, finish_reason: 'stop' }]
        })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({
          id, object: 'chat.completion', created, model: rawModel,
          choices: [{
            index: 0,
            message: { role: 'assistant', content: accText, ...(accReason ? { reasoning_content: accReason } : {}) },
            finish_reason: 'stop'
          }]
        }));
      }
    });

    child.stdin.write(prompt);
    child.stdin.end();
  });
}

const server = http.createServer((req, res) => {
  sendCors(res);
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  const url = (req.url || '/').split('?')[0];

  if (url === '/' || url === '/index.html' || url === '/ZenAI-Studio.html') {
    if (!fs.existsSync(HTML_FILE)) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('ZenAI-Studio.html not found next to start-zenai.mjs');
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return fs.createReadStream(HTML_FILE).pipe(res);
  }

  if (url === '/v1/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, bridge: 'opencode-cli', version: '2.0-fast', warmService: warmServiceUrl, nativeBin: !OC_BIN.shell }));
  }

  if (url === '/v1/models') {
    fetch('https://opencode.ai/zen/v1/models')
      .then(async r => {
        res.writeHead(r.status, { 'Content-Type': 'application/json' });
        res.end(await r.text());
      })
      .catch(err => {
        res.writeHead(502, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: { message: String(err) } }));
      });
    return;
  }

  if ((url === '/v1/chat/completions' || url === '/v1/responses') && req.method === 'POST') {
    return handleChat(req, res);
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: { message: `Not found: ${url}` } }));
});

ensureWarmService();
server.listen(PORT, HOST, () => {
  console.log(`\n  Adhyayan AI + OpenCode Zen FREE Bridge (v2.0 Fast) is LIVE!`);
  console.log(`  Open in browser: http://${HOST}:${PORT}`);
  console.log(`  API endpoint:    http://${HOST}:${PORT}/v1/chat/completions`);
  console.log(`  Native binary:   ${OC_BIN.cmd}\n`);
});
