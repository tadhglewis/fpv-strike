// Small dependency-free (apart from ws) Chrome DevTools Protocol helper for the offline video pipeline.
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import WebSocket from 'ws';

const chromePath = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function getJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        try { resolve(JSON.parse(data)); } catch (error) { reject(error); }
      });
    }).on('error', reject);
  });
}

export async function launch({ port = 9333, profile, url = 'about:blank', width = 1920, height = 1080, fresh = true, secure = false } = {}) {
  profile = profile ?? path.resolve('.tmp/chrome-profile');
  if (fresh) rmSync(profile, { recursive: true, force: true });
  mkdirSync(profile, { recursive: true });
  const args = [
    '--headless=new', '--no-sandbox', '--disable-crash-reporter', '--disable-breakpad',
    `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`,
    `--window-size=${width},${height}`, '--force-device-scale-factor=1', '--hide-scrollbars',
    '--no-first-run', '--no-default-browser-check', '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows',
    '--autoplay-policy=no-user-gesture-required', '--use-angle=metal', '--enable-gpu',
    '--ignore-gpu-blocklist', '--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessRespectPreflightResults',
    ...(secure ? [] : ['--disable-web-security']), '--mute-audio', 'about:blank',
  ];
  const proc = spawn(chromePath, args, { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  proc.stderr.on('data', (c) => (stderr += c));
  let target;
  for (let i = 0; i < 100; i++) {
    await sleep(200);
    try {
      const list = await getJson(`http://127.0.0.1:${port}/json/list`);
      target = list.find((x) => x.type === 'page');
      if (target) break;
    } catch {}
  }
  if (!target) {
    proc.kill('SIGKILL');
    throw new Error(`Chrome did not expose a page on ${port}:\n${stderr.slice(-2000)}`);
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl, { perMessageDeflate: false, maxPayload: 512 * 1024 * 1024 });
  await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
  let nextId = 0;
  const pending = new Map();
  const events = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString());
    if (msg.id) {
      const p = pending.get(msg.id);
      if (!p) return;
      pending.delete(msg.id);
      if (msg.error) p.reject(new Error(JSON.stringify(msg.error)));
      else p.resolve(msg.result);
    } else events.push(msg);
  });
  ws.on('close', () => {
    for (const p of pending.values()) p.reject(new Error('Chrome connection closed'));
    pending.clear();
  });
  function send(method, params = {}) {
    const id = ++nextId;
    return new Promise((resolve, reject) => {
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  }
  await send('Page.enable');
  await send('Runtime.enable');
  await send('Log.enable');
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
  if (url !== 'about:blank') await send('Page.navigate', { url });
  let ready = url === 'about:blank';
  for (let i = 0; !ready && i < 100; i++) {
    await sleep(200);
    try {
      const r = await send('Runtime.evaluate', { expression: 'document.readyState', returnByValue: true, timeout: 5000 });
      if (r.result?.value === 'complete') ready = true;
    } catch {}
  }
  if (!ready) throw new Error('Timed out waiting for page readyState=complete');

  async function evaluate(expression, { awaitPromise = true, timeout = 0 } = {}) {
    // Do not send timeout: 0 alongside awaitPromise: Chrome 159 rejects that combination with "Internal error".
    const params = { expression, awaitPromise, returnByValue: true, userGesture: true };
    if (timeout > 0) params.timeout = timeout;
    const r = await send('Runtime.evaluate', params);
    if (r.exceptionDetails) {
      const e = r.exceptionDetails;
      const text = e.exception?.description || e.text || JSON.stringify(e);
      throw new Error(text);
    }
    return r.result?.value;
  }
  async function screenshot(out) {
    const r = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    const data = Buffer.from(r.data, 'base64');
    if (out) writeFileSync(out, data);
    return data;
  }
  async function close() {
    try { ws.close(); } catch {}
    await sleep(250);
    if (!proc.killed) proc.kill('SIGTERM');
    await sleep(350);
    if (proc.exitCode === null) proc.kill('SIGKILL');
  }
  return { proc, send, evaluate, screenshot, close, events, get stderr() { return stderr; } };
}
