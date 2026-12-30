// 保存（commit）の前に自動で走る検査。使い方: node tools/check.mjs
import fs from 'node:fs'; import path from 'node:path'; import { execFileSync, spawnSync } from 'node:child_process';
const root = path.resolve(import.meta.dirname, '..'), read = (f) => fs.readFileSync(path.join(root, f), 'utf8'); let bad = 0;
const t = (name, ok, got = '') => { console.log(ok ? 'OK ' : 'NG ', name, ok ? '' : '→ ' + got); if (!ok) bad++; };

// 載せてはいけないもの（見つけても中身は表示しない）
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter((f) => f && fs.existsSync(path.join(root, f)));
const big = files.filter((f) => fs.statSync(path.join(root, f)).size > 200000); t('大きいファイルがない', !big.length, big.join(', '));
const KEY = /gh[pousr]_\w{20,}|github_pat_\w{20,}|sk-[\w-]{20,}|AIza[\w-]{30,}|ya29\.[\w-]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[\w-]{10,}|BEGIN [A-Z ]*PRIVATE KEY/, MAIL = /[\w.%+-]+@(?!users\.noreply\.github\.com)[A-Za-z0-9-]+\.[A-Za-z]{2,}/;
const HOME = /[A-Za-z]:[\\/]+Users[\\/]+\w/, hit = files.filter((f) => [KEY, MAIL, HOME].some((x) => x.test(read(f)))); t('鍵・メールアドレス・個人のフォルダーの形がない', !hit.length, hit.join(', '));

// 通信はこのPCの中だけ
const src = read('server.mjs') + read('core.mjs') + read('address.mjs') + read('config.json');
t('通信はこのPCの中だけ', new URL(JSON.parse(read('config.json')).server).hostname === '127.0.0.1' && src.includes("'--address=127.0.0.1'") && src.includes('--urlRootLocation=${root}') && !/https?:\/\/(?!127\.0\.0\.1)[\w[]/.test(src));

const r = spawnSync(process.execPath, [path.join(root, 'tests/test.mjs')], { encoding: 'utf8' });
t('部品の試験', r.status === 0, (r.stdout + r.stderr).split('\n').filter((l) => !l.startsWith('OK')).join(' ').slice(0, 600));
if (bad) console.log('保存しない'); process.exit(bad ? 1 : 0);
