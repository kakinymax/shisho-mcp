// 書庫のサーバーの住所に、このフォルダーだけの合言葉を付ける（例: http://127.0.0.1:8090/3f…）。
// ブラウザで開いているほかのサイトが、書庫のサーバーを読んだり、検索画面の弱点を突いたりできないようにするため。
import { readFileSync, writeFileSync } from 'node:fs'; import { randomBytes } from 'node:crypto';
const file = new URL('address-key.txt', import.meta.url);
export function address(cfg) {
  try { writeFileSync(file, randomBytes(16).toString('hex'), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; }
  const root = '/' + readFileSync(file, 'utf8').trim(); if (!/^\/[0-9a-f]{32}$/.test(root)) throw new Error('address-key.txt が壊れています。消してから、もう一度引いてください。');
  return { root, url: new URL(cfg.server).origin + root };
}
