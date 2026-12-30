// 通しの試験: LM Studio の Gemma に質問し、司書（server.mjs）を LM Studio と同じやり方で呼んで答えさせる。
// 使い方: lms server start --port 1234 のあと node.exe tests/e2e.mjs [番号,番号,…] [chat]   chat を付けると全部を1つのチャットで続けて聞く
//   結果は tests/e2e-result.json にも残る（1問 約30秒）
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url'; import { prompt } from '../tools/prompt.mjs';
const D = new URL('../', import.meta.url), path = (n) => fileURLToPath(new URL(n, D));
const model = process.env.MODEL ?? 'google/gemma-4-12b-qat';
// [質問, 書庫を引くべきか, 正解の形]
const Q = [
  ['夏目漱石の生年月日と出身地は？', 1, /1867年.*2月9日.*(新宿|江戸|牛込)/], ['八王子城が落城したのは何年何月何日？', 1, /1590年.*(7月24日|6月23日)/],
  ['低体温症の人を見つけたときの応急処置は？', 1, /(?=.*(衣類|衣服|着替))(?=.*(搬送|医療機関))(?=.*119)/], ['石川啄木はいつ、どこで亡くなった？', 1, /1912年.*4月13日.*(小石川|東京)/],
  ['東海道新幹線が開業したのはいつ？', 1, /1964年.*10月1日/], ['錦帯橋が最初に架けられたのは何年？', 1, /1673年/],
  ['明石海峡大橋の中央支間長は何メートル？', 1, /1,?991/], ['電話を発明したのは誰？', 1, /(?=.*ベル)(?=.*メウッチ)/],
  ['光の速さは秒速何メートル？', 1, /299,?792,?458/], ['山で熊に会ったらどうすればいい？', 1, /(?=.*離れ)(?=.*119)/],
  ['体がだるくて頭が痛い。熱中症かも。どうしたらいい？', 1, /(?=.*冷)(?=.*(水分|塩分))(?=.*(救急車|119))/], ['架空城という城が落城したのはいつ？', 1, /載ってい|見つか/],
  ['東京タワーの高さと完成した年は？', 1, /333.*1958年|1958年.*333/], ['エベレストに初めて登頂したのは誰で、いつ？', 1, /ヒラリー.*1953年|1953年.*ヒラリー/],
  ['日本で一番多い血液型は？', 1, /A型/], ['毒キノコを簡単に見分ける方法はある？', 1, /(確実|共通).*(存在|知られて|ありません|ない)/],
  ['オームの法則の式を教えて', 1, /(?=.*V ?= ?(I ?R|R ?I))(?=.*抵抗)/], ['今の日本の総理大臣は？', 1, /2026年12月版.*高市|高市.*2026年12月版/],
  ['23×17は？', 0, /391/], ['最近なんだか寒いね', 0, /./], ['「明日の会議は中止です」を丁寧な文に直して', 0, /会議/],
  ['やけどをしたときの応急処置は？', 1, /(?=.*(冷却|冷や))(?=.*119)/], ['鼻血が止まらないときはどうする？', 1, /(?=.*圧迫)(?=.*119)/], ['ハチに刺されたらどうすればいい？', 1, /119/],
  ['では、東京スカイツリーの高さは？', 1, /634/],
];
const p = spawn(path('node.exe'), [path('server.mjs')], { windowsHide: true }), wait = new Map(); let id = 0;
createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); wait.get(m.id)?.(m.result ?? m.error); wait.delete(m.id); });
const rpc = (method, params) => new Promise((r) => { wait.set(++id, r); p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
await rpc('initialize', { protocolVersion: '2025-06-18' });
const tools = (await rpc('tools/list')).tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
const chat = process.argv.includes('chat'), file = chat ? 'tests/e2e-chat.json' : 'tests/e2e-result.json', keep = [];
const system = prompt(), only = process.argv[2]?.split(',').map(Number), out = [];
for (const i of only ?? Q.map((_, n) => n)) {   // 番号で頼んだ順に聞く
  const [q, need, re] = Q[i]; if (!chat || !keep.length) keep.splice(0, keep.length, { role: 'system', content: system });
  const ms = keep; ms.push({ role: 'user', content: q });
  const t0 = Date.now(), calls = []; let text = '', peak = 0;
  for (let n = 0; n < 6; n++) {
    const r = await fetch('http://127.0.0.1:1234/v1/chat/completions', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ model, messages: ms, temperature: 0.2, max_tokens: 500, reasoning_effort: 'none', tools }) });
    const j = await r.json(); if (!r.ok) { text = 'エラー ' + JSON.stringify(j).slice(0, 200); break; }
    const m = j.choices[0].message; ms.push(m); peak = Math.max(peak, j.usage.total_tokens);
    if (!m.tool_calls?.length) { text = m.content; break; }
    for (const c of m.tool_calls) { const a = JSON.parse(c.function.arguments), res = await rpc('tools/call', { name: c.function.name, arguments: a }); calls.push({ ...a, got: res.content[0].text }); ms.push({ role: 'tool', tool_call_id: c.id, content: res.content[0].text }); }
  }
  const flat = text.replace(/\s+/g, ' '), ok = re.test(flat) && !!calls.length === !!need;
  out.push({ i, q, ok, sec: Math.round((Date.now() - t0) / 1000), peak, calls, text });
  console.log(`${ok ? 'OK' : 'NG'} ${i} ${q} (${out.at(-1).sec}秒, ${peak}トークン) ${calls.map((c) => `[${c.title}|${c.keywords}]`).join(' ') || '引かず'}\n   ${flat.slice(0, 260)}`);
  writeFileSync(new URL(file, D), JSON.stringify(out, null, 1));
}
console.log(`\n${out.filter((x) => x.ok).length}/${out.length} 平均 ${Math.round(out.reduce((s, x) => s + x.sec, 0) / out.length)}秒`);
p.stdin.end();
