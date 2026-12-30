// 書庫の版（年月）を .zim の名前から読み、system-prompt.txt の {{版}} に入れる。
import fs from 'node:fs'; import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..');
export const NAME = /^wikipedia_ja_all_nopic_(\d{4})-(\d{2})\.zim$/;
export const zims = () => (fs.existsSync(path.join(root, 'zim')) ? fs.readdirSync(path.join(root, 'zim')).filter((f) => NAME.test(f)).sort() : []);
export const prompt = (file) => { const m = NAME.exec(file ?? zims().at(-1) ?? ''); return fs.readFileSync(path.join(root, 'system-prompt.txt'), 'utf8').replaceAll('{{版}}', m ? `${m[1]}年${+m[2]}月版` : '手元の版'); };
