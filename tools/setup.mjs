// 司書を使えるようにする。何度動かしてもよい（足りないものだけ入れる）。
//   入れる: setup.cmd をダブルクリック（中身は node tools/setup.mjs --apply）   調べるだけ: node tools/setup.mjs
//   --latest 配布中でいちばん新しい書庫を取る   --dev 直す人向け。Git の保存前に tools/check.mjs を走らせる
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os'; import crypto from 'node:crypto'; import { spawnSync } from 'node:child_process'; import { prompt, zims, NAME } from './prompt.mjs'; import { address } from '../address.mjs';
const on = (f) => process.argv.includes(f), apply = on('--apply'), root = path.resolve(import.meta.dirname, '..'), at = (...p) => path.join(root, ...p);
const lm = process.env.LMSTUDIO_HOME ?? path.join(os.homedir(), '.lmstudio'), kiwix = process.env.KIWIX_BASE ?? 'https://download.kiwix.org', V = JSON.parse(fs.readFileSync(at('tools/versions.json'), 'utf8')); let todo = 0;
const say = (ok, name, how = '') => { console.log(ok ? 'OK  ' : 'まだ', name, ok ? '' : '→ ' + how); if (!ok) todo++; return ok; };
const stop = (m) => { console.log('\n止めました: ' + m); process.exit(1); };
const sha = async (f) => { const h = crypto.createHash('sha256'); for await (const c of fs.createReadStream(f, { highWaterMark: 8388608 })) h.update(c); return h.digest('hex'); };
const run = (cmd, args) => { const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit' }); if (r.status !== 0) stop(`${path.basename(args[0] ?? cmd)} が失敗しました。もう一度動かすと、続きから始めます`); };
const get = async (url, opt) => { try { return await fetch(url, opt); } catch (e) { stop(`${new URL(url).host} につながりません（${e.cause?.code ?? e.message}）`); } };

if (process.platform !== 'win32') stop('この道具は Windows 用です。ほかの環境では README の「ほかの環境で使う」を見てください');
if (!fs.existsSync(lm)) stop('LM Studio が見つかりません。https://lmstudio.ai/ から入れて、一度開いてから、もう一度動かしてください');

if (apply && !zims().length && ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial'].map((k) => process.env[k]).some((d) => d && (root + path.sep).toLowerCase().startsWith(d.toLowerCase() + path.sep))) stop('ここは OneDrive が同期する場所です。18GBの書庫まで送ろうとするので、フォルダーごと C:\\shisho など OneDrive の外へ移してから、もう一度動かしてください');

// 1. node.exe（LM Studio 付属のものの写し。LM Studio の更新に影響されないようにするため）
const node = at('node.exe'), from = path.join(lm, '.internal/utils/node.exe');
if (!fs.existsSync(node) && apply) fs.copyFileSync(fs.existsSync(from) ? from : process.execPath, node);
if (say(fs.existsSync(node), 'node.exe', '--apply で入れる')) { const r = spawnSync(node, [at('tests/test.mjs')], { encoding: 'utf8' }); say(r.status === 0, `部品の試験（node ${spawnSync(node, ['-v'], { encoding: 'utf8' }).stdout.trim()}、確認した版は ${V.node.version}）`, (r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('OK')).join(' ').slice(0, 300)); }

// 2. 書庫のサーバー（kiwix-tools 公式の配布物。記録した照合値と合わなければ使わない）
const serve = at('kiwix/kiwix-serve.exe');
if (!fs.existsSync(serve) && apply) {
  const zip = at('download/kiwix-tools.zip'), tmp = at('download/kiwix-tmp'); fs.mkdirSync(at('download'), { recursive: true });
  if (!fs.existsSync(zip)) { console.log('     kiwix-tools を取っています'); const r = await get(kiwix + V.kiwix.path); if (!r.ok) stop('kiwix-tools を取れません: HTTP ' + r.status); fs.writeFileSync(zip, Buffer.from(await r.arrayBuffer())); }
  if (await sha(zip) !== V.kiwix.zipSha256) { fs.renameSync(zip, zip + '.bad'); stop('kiwix-tools の照合値が記録と違うので、使いません（download\\kiwix-tools.zip.bad）'); }
  fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true }); run(path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32/tar.exe'), ['-xf', path.relative(root, zip), '-C', path.relative(root, tmp)]);
  const dir = path.dirname(path.join(tmp, fs.readdirSync(tmp, { recursive: true }).map(String).find((f) => f.endsWith('kiwix-serve.exe')))); fs.mkdirSync(at('kiwix'), { recursive: true });
  for (const f of fs.readdirSync(dir)) fs.copyFileSync(path.join(dir, f), at('kiwix', f));
  fs.rmSync(tmp, { recursive: true });
}
if (say(fs.existsSync(serve), '書庫のサーバー（kiwix-serve ' + V.kiwix.version + '）', '--apply で入れる')) if (!say(await sha(serve) === V.kiwix.serveSha256, '書庫のサーバーの照合値', '記録と違います') && apply) stop('kiwix フォルダーを消してから、もう一度動かしてください（入れ直します）');

if (apply) address(JSON.parse(fs.readFileSync(at('config.json'), 'utf8')));   // 書庫のサーバーの合言葉を作っておく

// 3. 書庫（約18GB。download.mjs が公式の照合値で確かめる）
if (apply && (on('--latest') || !zims().length)) {
  const dir = kiwix + '/zim/wikipedia/'; let file = V.zim.file;
  if (on('--latest') || (await get(dir + file + '.meta4', { method: 'HEAD' })).status === 404) {
    const list = [...new Set([...(await (await get(dir)).text()).matchAll(/href="([^"/]+\.zim)"/g)].map((m) => m[1]).filter((f) => NAME.test(f)))].sort();
    if (!list.length) stop('配布中の書庫の一覧を読めません: ' + dir);
    if (list.at(-1) !== file) console.log(`     ${on('--latest') ? '新しい書庫' : '確認した版の配布が終わっているので、配布中の版'} ${list.at(-1)} を使います`); file = list.at(-1);
  }
  if (!zims().includes(file)) {
    const part = at('download', file + '.part'), disk = fs.statfsSync(root), free = disk.bavail * disk.bsize + (fs.existsSync(part) ? fs.statSync(part).size : 0);
    if (free < V.zim.bytes * 1.1) stop(`空きが足りません。書庫に約20GB要ります（いまの空き ${(free / 1e9).toFixed(0)}GB）`);
    fs.mkdirSync(at('zim'), { recursive: true }); fs.mkdirSync(at('download'), { recursive: true }); run(process.execPath, [at('tools/download.mjs'), 'wikipedia/' + file]);
  }
}
const have = zims(), zim = have.at(-1);
if (say(!!zim, '書庫 ' + (zim ?? V.zim.file), '--apply で取る（約18GB）') && zim === V.zim.file) say(fs.statSync(at('zim', zim)).size === V.zim.bytes, '書庫の大きさ', '記録と違います。zim フォルダーから出して、取り直してください');
if (have.length > 1) say(false, '書庫が1つだけ', `古い ${have.slice(0, -1).join('、')} を zim フォルダーの外へ出す（残すと古い記事も混ざる）`);

// 4. LM Studio への登録。ほかの登録には触らず、変える前の mcp.json を残す
const mcp = path.join(lm, 'mcp.json'), want = { command: node, args: [at('server.mjs')] }; let cur = {};
if (fs.existsSync(mcp)) try { cur = JSON.parse(fs.readFileSync(mcp, 'utf8').replace(/^\uFEFF/, '') || '{}'); } catch { stop(mcp + ' を読めません。書き方の誤りを直してから、もう一度動かしてください'); }
const old = cur.mcpServers?.library, script = String(old?.args?.[0] ?? ''), mine = !old || (path.basename(script) === 'server.mjs' && path.isAbsolute(script) && old.command === path.join(path.dirname(script), 'node.exe'));   // 自分が書いた形（同じ場所の node.exe と server.mjs）だけを書き換える
const same = () => JSON.stringify(cur.mcpServers?.library) === JSON.stringify(want);
if (!same() && mine && apply) { if (fs.existsSync(mcp) && !fs.existsSync(mcp + '.before-shisho')) fs.copyFileSync(mcp, mcp + '.before-shisho'); (cur.mcpServers ??= {}).library = want; fs.writeFileSync(mcp, JSON.stringify(cur, null, 2)); }
say(same(), 'LM Studio への登録（mcp.json の library）', mine ? '--apply で書く' : '同じ名前の、別の登録があります。そちらの名前を変えてから、もう一度動かす');

// 5. プリセット。指示文と「Think を使わない」設定（この設定が効くのは google/gemma-4-12b-qat だけ）
const pf = path.join(lm, 'config-presets/shisho.preset.json'), preset = { identifier: '@local:shisho', name: '司書（百科事典を引いて答える）', changed: false, operation: { fields: [{ key: 'llm.prediction.systemPrompt', value: prompt(zim) }, { key: 'ext.virtualModel.customField.google.gemma412bQat.enableThinking', value: false }] }, load: { fields: [] } };
const match = () => fs.existsSync(pf) && JSON.stringify(JSON.parse(fs.readFileSync(pf, 'utf8')).operation) === JSON.stringify(preset.operation);
if (!match() && apply) { fs.mkdirSync(path.dirname(pf), { recursive: true }); fs.writeFileSync(pf, JSON.stringify(preset, null, 2)); }
say(match(), 'LM Studio のプリセット「司書」', '--apply で書く。使用中のチャットでは、プリセットを選び直す');

if (on('--dev')) { const git = (...a) => spawnSync('git', ['config', '--local', 'core.hooksPath', ...a], { cwd: root, encoding: 'utf8' }).stdout?.trim(); if (git() !== 'tools/hooks' && apply) git('tools/hooks'); say(git() === 'tools/hooks', 'Git の保存前の検査', '--apply --dev で入れる'); }
console.log(todo ? `\n残り ${todo}件` : `\nすべてそろいました。LM Studio を開き直し、${V.model.name} を読み込んで、新しいチャットで\n「司書」のプリセットと mcp/library を選んでください（README の「使う」）。`); process.exitCode = todo && apply ? 1 : 0;
