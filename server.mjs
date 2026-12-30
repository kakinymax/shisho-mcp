// LM Studio から呼ばれる「司書」。標準入出力で MCP の会話をする。
// 書庫のサーバー（kiwix-serve）が動いていなければ立ち上げ、途中で落ちていても立ち上げ直す。
import { readFileSync, readdirSync, existsSync, appendFileSync, statSync, renameSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library, TOOL } from './core.mjs';
import { address } from './address.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const cfg = JSON.parse(readFileSync(process.env.LIBRARY_CONFIG ?? join(here, 'config.json'), 'utf8').replace(/^\uFEFF/, ''));
const { root, url } = address(cfg), lib = new Library({ ...cfg, server: url });
const logFile = join(here, 'library.log');
const log = (m) => {
  if (!cfg.log) return;
  try { if (existsSync(logFile) && statSync(logFile).size > 1e6) renameSync(logFile, logFile + '.old'); appendFileSync(logFile, `${new Date().toLocaleString('ja-JP')} ${m}\n`); } catch {}
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 'ok' = 書庫が動いている / 'other' = 別のアプリがその番号を使っている / 'none' = 何も動いていない
async function status(ms = 3000) {
  try {
    const r = await fetch(lib.base + '/catalog/v2/entries?count=1', { signal: AbortSignal.timeout(ms) });
    return r.ok && /<feed|<entry/.test(await r.text()) ? 'ok' : 'other';
  } catch (e) { return e.name === 'TimeoutError' ? 'busy' : 'none'; }
}
let child = null, starting = null;
async function start() {
  let s = await status();
  if (s === 'busy') s = await status(5000);           // 重いだけかもしれないので、もう一度だけ待つ
  if (s === 'ok') return;
  if (s === 'busy') {
    if (!child) throw new Error('書庫のサーバーが応答しません。LM Studio を開き直してください。');
    log('応答しないので立ち上げ直す'); child.kill(); await sleep(500);
  }
  const port = new URL(cfg.server).port || '80';
  if (s === 'other') throw new Error(`書庫が使う番号 ${port} を別のアプリが使っています。パソコンを再起動しても直らなければ、config.json の server の番号を、8091 などの空いている番号に変えてください。`);
  const exe = resolve(here, cfg.kiwixServe), dir = resolve(here, cfg.zimFolder);
  if (!existsSync(exe)) throw new Error('書庫のプログラム（kiwix-serve）が見つかりません。');
  const zims = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.zim')) : [];
  if (!zims.length) throw new Error('書庫のファイル（.zim）がありません。');
  // 書庫のフォルダーの中から名前だけで開く。場所に日本語があると、全部を書いた形では kiwix-serve が開けない
  // --address=127.0.0.1: このPCの外からは見えないようにする。司書が終わったら一緒に終わる
  const p = child = spawn(exe, ['--address=127.0.0.1', `--port=${port}`, `--urlRootLocation=${root}`, `--attachToProcess=${process.pid}`, '--skipInvalid', ...zims], { cwd: dir, windowsHide: true, stdio: 'ignore' });
  let gone = false; p.on('error', (e) => { gone = true; log('kiwix-serve ' + e.message); }); p.on('exit', (c) => { gone = true; if (child === p) child = null; log('kiwix-serve 終了 ' + c); });
  for (const t0 = Date.now(); Date.now() - t0 < 40000 && !gone; await sleep(250)) if (await status(1500) === 'ok') { log(`書庫を起動 ${Date.now() - t0}ms`); return; }
  p.kill(); throw new Error('書庫のサーバーが起動しませんでした。');
}
// 毎回、動いているかを確かめてから引く（同時に呼ばれても起動は1回だけ）
const ready = () => (starting ??= start().finally(() => { starting = null; }));
const stop = () => { child?.kill(); process.exit(0); };
process.on('SIGTERM', stop); process.on('SIGINT', stop);

// AIが同じ引き方をくり返すと終わらなくなるので、短い間の3回目からは引かずに答えを促す
const recent = new Map();
function repeated(args) {
  const key = JSON.stringify([args?.title, args?.keywords]), now = Date.now(), old = recent.get(key), n = old && now - old.at < 90000 ? old.n + 1 : 1;
  recent.set(key, { n, at: now }); if (recent.size > 50) recent.delete(recent.keys().next().value);
  return n;
}
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
async function handle({ id, method, params }) {
  if (method === 'initialize') return { protocolVersion: params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'library', version: '1.1.0' } };
  if (method === 'ping') return {};
  if (method === 'tools/list') return { tools: [TOOL] };
  if (method === 'tools/call') {
    if (params?.name !== TOOL.name) throw Object.assign(new Error('unknown tool'), { code: -32602 });
    const t0 = Date.now();
    try {
      await ready();
      const n = repeated(params.arguments);
      if (n > 2) { log(`くり返し ${n}回目 ${JSON.stringify(params.arguments)}`); return { content: [{ type: 'text', text: 'この引き方はもう済んでいます。前の結果に答えがあればそれで答え、なければ、記憶で補わず「書庫に載っていない」と答えてください。' }] }; }
      const text = (n > 1 ? '（前と同じ引き方です。答えがなければ、別の名前か別の語で引いてください）\n' : '') + await lib.lookup(params.arguments ?? {});
      log(`${JSON.stringify(params.arguments)} ${text.length}文字 ${Date.now() - t0}ms`);
      return { content: [{ type: 'text', text }] };
    } catch (e) {
      log(`失敗 ${e.message}`);
      return { isError: true, content: [{ type: 'text', text: `書庫を引けませんでした: ${e.message}` }] };
    }
  }
  if (id === undefined) return;
  throw Object.assign(new Error('method not found'), { code: -32601 });
}
createInterface({ input: process.stdin }).on('line', async (line) => {
  if (!line.trim()) return;
  let m; try { m = JSON.parse(line); } catch { return; }
  try { const result = await handle(m); if (m.id !== undefined) send({ id: m.id, result }); }
  catch (e) { if (m.id !== undefined) send({ id: m.id, error: { code: e.code ?? -32603, message: e.message } }); }
}).on('close', stop);
ready().catch((e) => log(e.message));
