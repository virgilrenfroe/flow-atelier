/**
 * Harbor perf path. Rerun from the repo root:
 *
 *   node harbor/perf-baseline.mjs
 *
 * Serves this directory, opens harbor.html?bench=1 in headless Chrome, and
 * walks one fixed camera path at two viewports. Prints JSON. The numbers
 * checked in beside this file are the run that produced them.
 *
 * Desktop is 1280×800 at deviceScaleFactor 1. Phone is 390×844 at 1.5,
 * which is also the phone pixel-ratio cap. The path is the same both times.
 * Chrome: google-chrome, google-chrome-stable, or CHROME_PATH.
 * No extra packages. Uses the DevTools protocol and Node's WebSocket.
 */
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome-stable';

// Five-second sweep. Starts on the default orbit, drops to the quay props,
// crosses the street, then climbs back. Same poses for every later lane.
export const PATH = [
  { p: [16.5, 10.5, 20.5], t: [0, 1.6, -2.5] },
  { p: [9.2, 4.4, 10.2], t: [1.2, 0.55, 2.6] },
  { p: [2.4, 2.15, 6.4], t: [-0.6, 0.32, 2.5] },
  { p: [-4.8, 2.6, 7.6], t: [-2.2, 0.45, 1.4] },
  { p: [-7.5, 5.2, 12.4], t: [-1.0, 1.1, -1.5] },
  { p: [6.5, 8.4, 16.0], t: [0.5, 1.4, -3.0] },
];

export const VIEWPORTS = [
  { id: 'desktop', width: 1280, height: 800, dpr: 1 },
  { id: 'phone', width: 390, height: 844, dpr: 1.5 },
];

const DURATION_MS = 5000;
const WARMUP = 24;

const MIME = {
  '.html': 'text/html',
  '.js': 'text/javascript',
  '.mjs': 'text/javascript',
  '.css': 'text/css',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.woff2': 'font/woff2',
};

function startServer() {
  return new Promise((resolve) => {
    const server = createServer(async (req, res) => {
      try {
        const url = new URL(req.url, 'http://127.0.0.1');
        let rel = decodeURIComponent(url.pathname);
        if (rel.endsWith('/')) rel += 'index.html';
        const file = normalize(join(ROOT, rel));
        if (!file.startsWith(ROOT)) {
          res.writeHead(403);
          res.end();
          return;
        }
        const body = await readFile(file);
        res.writeHead(200, { 'content-type': MIME[extname(file)] || 'application/octet-stream' });
        res.end(body);
      } catch {
        res.writeHead(404);
        res.end();
      }
    });
    server.listen(0, '127.0.0.1', () => {
      resolve({ server, port: server.address().port });
    });
  });
}

function launchChrome() {
  return new Promise((resolve, reject) => {
    const proc = spawn(CHROME, [
      '--headless=new',
      '--remote-debugging-port=0',
      '--enable-precise-memory-info',
      '--use-gl=angle',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
      '--user-data-dir=/tmp/harbor-perf-chrome',
    ], { stdio: ['ignore', 'pipe', 'pipe'] });
    let buf = '';
    const timer = setTimeout(() => reject(new Error('chrome did not open a devtools port')), 20000);
    const onData = (chunk) => {
      buf += chunk.toString();
      const m = buf.match(/DevTools listening on ws:\/\/127\.0\.0\.1:(\d+)\//);
      if (!m) return;
      clearTimeout(timer);
      proc.stderr.off('data', onData);
      proc.stdout.off('data', onData);
      resolve({ proc, port: Number(m[1]) });
    };
    proc.stderr.on('data', onData);
    proc.stdout.on('data', onData);
    proc.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error('chrome exited ' + code));
    });
  });
}

class Cdp {
  constructor(ws) {
    this.ws = ws;
    this.id = 0;
    this.pending = new Map();
    this.ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || 'cdp'));
        else resolve(msg.result);
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
}

async function openPage(chromePort, url) {
  const created = await fetch(`http://127.0.0.1:${chromePort}/json/new?${encodeURIComponent(url)}`, {
    method: 'PUT',
  });
  const tab = await created.json();
  const ws = new WebSocket(tab.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('devtools socket failed')));
  });
  const cdp = new Cdp(ws);
  await cdp.send('Runtime.enable');
  await cdp.send('Page.enable');
  return { cdp, ws, tab };
}

async function evaluate(cdp, expression, timeout = 60000) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
    timeout,
  });
  if (result.exceptionDetails) {
    const text = result.exceptionDetails.text
      || (result.exceptionDetails.exception && result.exceptionDetails.exception.description)
      || 'evaluate failed';
    throw new Error(text);
  }
  return result.result && result.result.value;
}

async function measure(cdp, vp, url) {
  await cdp.send('Emulation.setDeviceMetricsOverride', {
    width: vp.width,
    height: vp.height,
    deviceScaleFactor: vp.dpr,
    mobile: vp.id === 'phone',
  });
  await cdp.send('Page.navigate', { url });
  await evaluate(cdp, `new Promise((resolve, reject) => {
    const t0 = performance.now();
    const tick = () => {
      if (window.__harborBench && window.__harborBench.ready) resolve(true);
      else if (performance.now() - t0 > 40000) reject(new Error('bench hook missing'));
      else requestAnimationFrame(tick);
    };
    tick();
  })`);
  await evaluate(cdp, `new Promise((resolve) => {
    const t0 = performance.now();
    const tick = () => {
      const atlas = window.__streetAtlas;
      const clutter = window.__streetClutter;
      const crates = window.__harborCrates;
      const atlasOk = atlas && atlas !== 'pending';
      const clutterOk = !clutter || clutter.atlas !== 'pending';
      const crateOk = !crates || crates.ready || crates.live;
      if ((atlasOk && clutterOk && crateOk) || performance.now() - t0 > 8000) {
        let last = -1;
        let stable = 0;
        const settle = () => {
          const n = window.__harborBench ? window.__harborBench.frame().geometries : 0;
          if (n === last && n > 0) stable++;
          else stable = 0;
          last = n;
          if (stable >= 3 || performance.now() - t0 > 12000) resolve(true);
          else setTimeout(settle, 150);
        };
        settle();
      } else setTimeout(tick, 100);
    };
    tick();
  })`);
  const pathJson = JSON.stringify(PATH);
  return evaluate(cdp, `(() => {
    const duration = ${DURATION_MS};
    const warmup = ${WARMUP};
    const path = ${pathJson};
    const bench = window.__harborBench;
    bench.hold();
    const lerp = (a, b, u) => a + (b - a) * u;
    const poseAt = (u) => {
      const n = path.length - 1;
      const x = Math.min(n - 1e-6, Math.max(0, u * n));
      const i = Math.floor(x);
      const f = x - i;
      const A = path[i];
      const B = path[i + 1];
      return {
        p: A.p.map((v, k) => lerp(v, B.p[k], f)),
        t: A.t.map((v, k) => lerp(v, B.t[k], f)),
      };
    };
    const place = (pose) => bench.place(pose.p[0], pose.p[1], pose.p[2], pose.t[0], pose.t[1], pose.t[2]);
    place(path[0]);
    for (let i = 0; i < warmup; i++) bench.frame();
    return new Promise((resolve) => {
      const samples = [];
      const t0 = performance.now();
      let prev = t0;
      function step(now) {
        const u = Math.min(1, (now - t0) / duration);
        place(poseAt(u));
        const info = bench.frame();
        samples.push({ dt: now - prev, ...info });
        prev = now;
        if (u < 1) requestAnimationFrame(step);
        else {
          const dts = samples.map((s) => s.dt).filter((dt) => dt > 0 && dt < 2000);
          const calls = samples.map((s) => s.calls);
          const tris = samples.map((s) => s.triangles);
          const last = samples[samples.length - 1] || {};
          const avg = (list) => list.reduce((a, b) => a + b, 0) / Math.max(list.length, 1);
          const elapsed = samples.reduce((a, s) => a + s.dt, 0);
          resolve({
            frames: samples.length,
            elapsed: Math.round(elapsed),
            fps: Math.round((samples.length / Math.max(elapsed / 1000, 0.001)) * 10) / 10,
            calls: Math.round(avg(calls)),
            callsMin: Math.min(...calls),
            callsMax: Math.max(...calls),
            triangles: Math.round(avg(tris)),
            trianglesMin: Math.min(...tris),
            trianglesMax: Math.max(...tris),
            geometries: last.geometries || 0,
            textures: last.textures || 0,
            heap: last.heap || 0,
            pixelRatio: last.pixelRatio || 0,
            buffer: [last.width || 0, last.height || 0],
            gpu: bench.gpu || '',
          });
        }
      }
      requestAnimationFrame(step);
    });
  })()`, 30000);
}

async function main() {
  const { server, port } = await startServer();
  const chrome = await launchChrome();
  const out = { viewports: {} };
  try {
    for (const vp of VIEWPORTS) {
      const page = await openPage(chrome.port, 'about:blank');
      try {
        const result = await measure(page.cdp, vp, `http://127.0.0.1:${port}/harbor.html?bench=1`);
        out.viewports[vp.id] = { css: [vp.width, vp.height], dpr: vp.dpr, ...result };
      } finally {
        page.ws.close();
        await fetch(`http://127.0.0.1:${chrome.port}/json/close/${page.tab.id}`).catch(() => {});
      }
    }
  } finally {
    chrome.proc.kill('SIGKILL');
    server.close();
  }
  process.stdout.write(JSON.stringify(out, null, 2) + '\n');
}

const invoked = process.argv[1] && process.argv[1].endsWith('perf-baseline.mjs');
if (invoked) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
