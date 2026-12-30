// 書庫（.zim）を公式の配布先リストから取り、公式の照合値(sha256)で確かめてから zim フォルダーに置く。
// 使い方: node tools/download.mjs wikipedia/wikipedia_ja_all_nopic_2026-12.zim
// 途中で止まっても、同じ命令で続きから再開する。
import fs from 'node:fs'; import path from 'node:path'; import crypto from 'node:crypto';
const rel = process.argv[2], name = path.basename(rel), here = path.resolve(import.meta.dirname, '..');
const part = path.join(here, 'download', name + '.part'), state = part + '.json', dest = path.join(here, 'zim', name);
if (fs.existsSync(dest)) { console.log('すでにあります', dest); process.exit(0); }
const res = await fetch(`${process.env.KIWIX_BASE ?? 'https://download.kiwix.org'}/zim/${rel}.meta4`); if (!res.ok) { console.log('書庫の情報を取れません: HTTP', res.status); process.exit(1); }
const meta = await res.text();
const size = Number(/<size>(\d+)/.exec(meta)[1]), sha = /type="sha-256">([0-9a-f]{64})/.exec(meta)[1];
const V = JSON.parse(fs.readFileSync(path.join(here, 'tools/versions.json'), 'utf8')).zim;
if (name === V.file && sha !== V.sha256) { console.log('配布元の照合値が、確認した版の記録（tools/versions.json）と違います。取らずに止めました'); process.exit(1); }
const urls = [...meta.matchAll(process.env.KIWIX_BASE ? /<url[^>]*>(https?:[^<]+)</g : /<url[^>]*>(https:[^<]+)</g)].map((m) => m[1]).sort((a, b) => /wikimedia/.test(b) - /wikimedia/.test(a));
const CH = 64 * 1048576, total = Math.ceil(size / CH);
let saved = []; try { if (fs.existsSync(part)) saved = JSON.parse(fs.readFileSync(state, 'utf8')); } catch {}   // 記録がないか壊れていれば、最初から取る
const done = new Set(saved), save = () => { fs.writeFileSync(state + '.tmp', JSON.stringify([...done])); fs.renameSync(state + '.tmp', state); };
const fd = fs.openSync(part, fs.existsSync(part) ? 'r+' : 'w+');
const todo = [...Array(total).keys()].filter((i) => !done.has(i)); const t0 = Date.now(); let got = 0, last = 0;
console.log(`${name} ${(size / 1e9).toFixed(1)}GB 残り ${todo.length}/${total} 個 from ${new URL(urls[0]).host}`);
async function worker() {                       // 相手に負担をかけないよう、同時に2本まで
  for (let i; (i = todo.shift()) !== undefined;) for (let n = 0; ; n++) {
    const ac = new AbortController(); let timer; const beat = () => { clearTimeout(timer); timer = setTimeout(() => ac.abort(new Error('1分間、何も届かない')), 60000); };
    try {
      beat(); const a = i * CH, b = Math.min(size, a + CH) - 1; let pos = a;
      const r = await fetch(urls[n % urls.length], { headers: { range: `bytes=${a}-${b}` }, signal: ac.signal });
      if (r.status !== 206) throw new Error('HTTP ' + r.status);
      for await (const c of r.body) { beat(); fs.writeSync(fd, c, 0, c.length, pos); pos += c.length; }
      if (pos !== b + 1) throw new Error('short');
      done.add(i); got += pos - a; save();
      if (Date.now() - last > 60000) { last = Date.now(); const v = got / (Date.now() - t0) * 1000; console.log(`${new Date().toLocaleTimeString('ja-JP')} ${(done.size / total * 100).toFixed(1)}% ${(v / 1e6).toFixed(1)}MB/s 残り約${Math.round((total - done.size) * CH / v / 60)}分`); }
      break;
    } catch (e) { if (n > 20) throw e; console.log('再試行', i, e.message); await new Promise((z) => setTimeout(z, Math.min(60, 3 * (n + 1)) * 1000)); } finally { clearTimeout(timer); }
  }
}
await Promise.all([worker(), worker()]); fs.closeSync(fd);
console.log('照合中…'); const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(part, { highWaterMark: 8388608 })) h.update(c);
const real = h.digest('hex'); if (real !== sha) { fs.rmSync(part); fs.rmSync(state); console.log('公式の照合値と合わないので捨てました。もう一度動かすと、最初から取り直します', real); process.exit(1); }
fs.renameSync(part, dest); fs.rmSync(state); console.log('完了。公式の照合値と一致しました', dest);
