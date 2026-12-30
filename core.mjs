// 書庫（kiwix-serve）を引いて、質問に関係する段落だけを短く返す部品。
// 外部ライブラリは使わない。通信先は config.json の server（このPCの中）だけ。

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', minus: '−', times: '×', deg: '°' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
  if (e[0] !== '#') return ENTITIES[e.toLowerCase()] ?? m;
  const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
  return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '';
});
const unescapeUrl = (s) => { try { return decodeURIComponent(s); } catch { return s; } };
const clean = (s) => decode(s).replace(/\[(?:\d+|注釈? ?\d+|要出典|編集)\]/g, '').replace(/[\s\u00a0\uE000\uE001]+/g, ' ').trim();
const norm = (s) => s.normalize('NFKC').toLowerCase();
const SUP = Object.fromEntries([...'0123456789+-−–n'].map((c, i) => [c, '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻⁻⁻ⁿ'[i]]));
const superscript = (s) => { const t = clean(s); return t && [...t].every((c) => SUP[c]) ? [...t].map((c) => SUP[c]).join('') : /^[\d.,+\-−–/a-z]{1,8}$/i.test(t) && !/^(st|nd|rd|th|tm|r)$/i.test(t) ? `^(${t})` : t; };
const tex = (s) => ' ' + clean(s).replace(/\\(displaystyle|textstyle|mathrm|text|,|;|!|quad)\s*/g, '').replace(/^\{([\s\S]*)\}$/, '$1').trim() + ' ';

// 数式（MathML）を1行の文字に直す: 分数は a/b、累乗は x² や e^(…)、平方根は √(…)
function mathText(xml) {
  const root = { n: 'math', c: [] }, st = [root];
  for (const [, close, tag, attrs, text] of xml.matchAll(/<(\/?)([\w:]+)((?:"[^"]*"|[^>"])*)>|([^<]+)/g)) {
    if (text !== undefined) { const t = decode(text).replace(/[\s\u2061-\u2064]+/g, ''); if (t) st.at(-1).c.push(t); continue; }
    const n = tag.toLowerCase();
    if (close) { const i = st.map((x) => x.n).lastIndexOf(n); if (i > 0) st.length = i; }
    else { const e = { n, c: [] }; st.at(-1).c.push(e); if (!/\/$/.test(attrs)) st.push(e); }
  }
  const wrap = (t) => (/^[^\s+\-−=/×・]*$/.test(t) ? t : `(${t})`);
  const up = (t) => ([...t].every((c) => SUP[c]) ? superscript(t) : t.length > 1 ? `^(${t})` : '^' + t), down = (t) => (t.length > 1 ? `_(${t})` : '_' + t);
  const show = (e) => {
    if (typeof e === 'string') return e;
    if (/^(annotation|mspace|mphantom)/.test(e.n)) return '';
    const c = e.c.map(show), [a = '', b = '', d = ''] = c;
    switch (e.n) {
      case 'mfrac': return `${wrap(a)}/${wrap(b)}`;
      case 'msup': return b ? wrap(a) + up(b) : a;
      case 'msub': case 'munder': return b ? a + down(b) : a;
      case 'msubsup': case 'munderover': return a + (b && down(b)) + (d && up(d));
      case 'mover': return a;
      case 'msqrt': return `√(${c.join('')})`;
      case 'mroot': return `(${a})^(1/${b})`;
      case 'mtr': return c.filter(Boolean).join(' ');
      case 'mtable': return c.filter(Boolean).join('; ');
      case 'mo': return /^[=≈≒≠<>≤≥≦≧≡∝→+−\-±×]$/.test(c.join('')) ? ` ${c.join('')} ` : c.join('');
      case 'mtext': return ` ${c.join('')} `;
      default: return c.join('');
    }
  };
  return show(root).replace(/\s+/g, ' ').replace(/\( /g, '(').replace(/ \)/g, ')').trim();
}
const esc = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---- 記事のHTMLを「見出しつきの短い段落」に分ける ----
const VOID = new Set(['br', 'img', 'hr', 'meta', 'link', 'input', 'wbr', 'col', 'source', 'area', 'base']);
const SKIP_TAG = new Set(['script', 'style', 'figure', 'svg', 'noscript', 'head']);
const SKIP_CLASS = /^(navbox.*|metadata|mw-editsection.*|reference|references|reflist|noprint|thumbcaption|mw-empty-elt|ambox.*|sistersitebox|toc|navigation-box)$/;
const HAT_CLASS = /^(hatnote|dablink|rellink)$/;
const BLOCK = new Set(['p', 'li', 'dd', 'dt', 'blockquote', 'caption', 'summary']);
const SKIP_SECTION = /^(脚注|注釈|出典|参考文献|外部リンク|関連項目|関連文献|関連書籍|和書|洋書|References|External links|See also|Notes|Further reading)/i;
const attr = (attrs, name) => { const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(attrs); return m ? decode(m[1] ?? m[2] ?? m[3]) : ''; };
const NAMESPACE = /^(Help|ヘルプ|Wikipedia|WP|ファイル|File|画像|Category|カテゴリ|Template|テンプレート|特別|Special|Portal|プロジェクト|ノート|利用者)[:：]/i;
// 記事の中のリンクを、書庫の中の記事名に直す（外部サイトなどは空文字）
export function linkPath(href) {
  let h = href.replace(/^https?:\/\/[^/]+(?=\/(wiki|content)\/)/, '').replace(/#.*$/, '');
  if (/^[a-z]+:|^\/\//i.test(h) || /[?&]/.test(h)) return '';
  h = unescapeUrl(h.replace(/^(?:\/[^/]+)?\/content\/[^/]+\//, '').replace(/^\/wiki\//, '').replace(/^(\.{1,2}\/)+/, ''));
  return h.startsWith('/') || NAMESPACE.test(h) ? '' : h;
}

// 「毒キノコ → キノコ#毒キノコ」のような、転送だけのページの行き先
export function redirect(html) {
  const m = html.length < 3000 && /<meta[^>]*http-equiv="refresh"[^>]*URL='?([^'">]+)/i.exec(html);
  return m ? { path: linkPath(decode(m[1])), section: unescapeUrl(decode(m[1]).split('#')[1] ?? '').replace(/_/g, ' ') } : null;
}

export function toPassages(html) {
  html = html.replace(/<!doctype[^>]*>/i, '').replace(/<math\b((?:"[^"]*"|[^>"])*)>([\s\S]*?)<\/math>/gi, (m, at, inner) => { const alt = tex(attr(at, 'alttext')).trim(); return ` \uE000${esc(alt && !alt.includes('\\') ? alt : mathText(inner))}\uE001 `; });
  const passages = [], hats = [], choices = [];
  let section = '', heading = null, buf = '', links = [], skip = 0, hat = 0, sup = null;
  const rows = [], tables = [], stack = [];           // 入れ子の表に備えて積む
  const lists = []; let label = '';                   // 年表の「2020年」のような親の見出し。下にぶら下がる項目に付ける
  const add = (s) => {
    if (sup !== null) sup += s;
    else if (heading !== null) heading += s;
    else if (rows.length) rows.at(-1).text += s;
    else buf += s;
  };
  const emit = (text, row = false) => {
    text = clean(text);
    if (text.length < 6 || SKIP_SECTION.test(section)) return;
    let part = '';                                    // 長い段落は文の切れ目で分ける
    for (const s of text.match(/[^。]+(?:。[」』）)]*)?/g) ?? []) {
      if (part && part.length + s.length > 220) { passages.push({ section, text: part, row }); part = ''; }
      part += s;
    }
    if (part) passages.push({ section, text: part, row });
  };
  const flush = (item = false) => {
    const last = passages.at(-1), rest = buf.replace(/\uE000[^\uE001]*\uE001/g, '').trim();
    if (buf.includes('\uE000') && rest.length < 3 && last && !last.row && last.section === section && last.text.length < 400) { last.text += ' ' + clean(buf); last.math = true; }   // 式だけの行は、前の説明文につなぐ
    else if (last?.math && last.section === section && /^(と|で|の|を|が|に)/.test(rest) && clean(buf).length < 60) last.text += ' ' + clean(buf);
    else if (buf.trim()) {
      if (links.length && item) choices.push({ links, text: clean(buf) });
      emit((item ? [label, ...lists].filter(Boolean).join(' ') + ' ' : '') + buf);
    }
    buf = ''; links = [];
  };
  const short = (t) => (t.length <= 24 ? t : '');
  // 縦に結合されたセル（年の列など）は、下の行にも引き継ぐ
  const place = (r, c) => { c.left--; r.cells.push({ col: r.col, text: c.text, th: c.th }); };
  const carry = (r) => { const sp = tables.at(-1)?.spans; while (sp?.[r.col]?.left > 0) { place(r, sp[r.col]); r.col++; } };
  const endCell = (r) => {
    if (!r.open) return;
    const text = clean(r.text), { rowspan, colspan, th } = r.open, t = tables.at(-1); r.open = null; r.text = '';
    for (let i = 0; i < colspan; i++, r.col++) {
      const part = i && !th ? '' : text;              // 横に結合した見出しは、またいだ列すべての見出しにする
      if (rowspan > 1 && t) t.spans[r.col] = { left: rowspan - 1, text: part, th };
      r.cells.push({ col: r.col, text: part, th, copy: i > 0 });
    }
  };
  const endRow = (r) => {
    endCell(r); carry(r);
    const t = tables.at(-1);
    for (const [c, x] of Object.entries(t?.spans ?? {})) if (+c > r.col && x.left > 0) { r.col = +c; place(r, x); }
    if (r.cells.filter((c) => c.th && !c.copy).length > 1 && r.cells.every((c) => c.th)) {        // 列の見出しだけの行。2段なら上下をつなぐ
      if (t) { const up = t.headOpen ? t.head : {}; t.head = Object.fromEntries(r.cells.filter((c) => c.text).map((c) => [c.col, up?.[c.col] && up[c.col] !== c.text ? up[c.col] + ' ' + c.text : c.text])); t.headOpen = true; }
      return;
    }
    if (t) t.headOpen = false;
    const cells = r.cells.filter((c) => c.text && !c.copy);
    if (cells.length > 1) {
      const h = t?.head, named = h && Object.keys(h).length > 1;
      emit(named ? cells.map((c) => (h[c.col] && h[c.col] !== c.text ? `${h[c.col]}: ${c.text}` : c.text)).join(' / ') : cells[0].text + ': ' + cells.slice(1).map((c) => c.text).join(' / '), true);
    } else if (cells.length && cells[0].text.length > 20) emit(cells[0].text, true);
  };

  for (const [tok, close, rawName, attrs] of html.matchAll(/<!--[\s\S]*?-->|<(\/?)([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>|[^<]+|</g)) {
    if (!rawName) { if (!skip && !tok.startsWith('<!--')) add(tok); continue; }
    const name = rawName.toLowerCase();
    if (!close) {
      if (hat && name === 'a') { const p = linkPath(attr(attrs, 'href')); if (p) hats.push(p); }
      if (name === 'img') { if (!skip && /mwe-math/.test(attr(attrs, 'class'))) add(tex(attr(attrs, 'alt'))); continue; }
      if (name === 'br') { if (!skip) add(' '); continue; }
      if (VOID.has(name) || /\/$/.test(attrs)) continue;
      const cls = attr(attrs, 'class').split(/\s+/), isHat = cls.some((c) => HAT_CLASS.test(c));
      const skipped = isHat || SKIP_TAG.has(name) || cls.some((c) => SKIP_CLASS.test(c)) || /display\s*:\s*none/i.test(attr(attrs, 'style'));
      stack.push([name, skipped, isHat]);
      if (skipped) { skip++; if (isHat) hat++; continue; }
      if (skip) continue;
      if (/^h[1-6]$/.test(name)) { if (!rows.length) { flush(); heading = ''; label = ''; } }
      else if (name === 'sup') sup = '';
      else if (name === 'tr') { if (!rows.length) flush(); rows.push({ cells: [], text: '', col: 0, open: null }); }
      else if (name === 'td' || name === 'th') {
        const r = rows.at(-1);
        if (r) { endCell(r); carry(r); r.text = ''; r.open = { th: name === 'th' ? 1 : 0, rowspan: Math.min(+attr(attrs, 'rowspan') || 1, 200), colspan: Math.min(+attr(attrs, 'colspan') || 1, 50) }; }
      }
      else if (name === 'ul' || name === 'ol' || name === 'dl') {
        if (rows.length) add(' ');
        else { const inItem = stack.slice(0, -1).some(([n]) => n === 'li' || n === 'dd'), lead = inItem ? short(clean(buf)) : ''; flush(inItem); lists.push(lead); }
      }
      else if (name === 'a') { const p = rows.length ? '' : linkPath(attr(attrs, 'href')); if (p) links.push(p); }
      else if (BLOCK.has(name) || name === 'div' || name === 'table') { if (rows.length) add(' '); else if (name !== 'div') { if (name === 'p' && !lists.length) label = ''; flush(); } if (name === 'table') tables.push({ spans: {}, head: null, headOpen: false }); }
      continue;
    }
    const at = stack.map((x) => x[0]).lastIndexOf(name);
    if (at < 0) continue;
    for (const [n, skipped, isHat] of stack.splice(at).reverse()) {   // 内側のタグから順に閉じる
      if (skipped) { skip--; if (isHat) hat--; continue; }
      if (skip) continue;
      if (/^h[1-6]$/.test(n)) { if (heading !== null) { section = n === 'h1' ? '' : clean(heading); heading = null; } }
      else if (n === 'sup') { const s = superscript(sup ?? ''); sup = null; add(s); }
      else if ((n === 'td' || n === 'th') && rows.length) endCell(rows.at(-1));
      else if (n === 'tr' && rows.length) {
        endRow(rows.at(-1)); rows.pop();
      } else if (n === 'table') tables.pop();
      else if (n === 'ul' || n === 'ol' || n === 'dl') { if (rows.length) add(' '); else { flush(true); lists.pop(); } }
      else if (n === 'dt' && !rows.length) { const t = short(clean(buf)); flush(); label = t; }
      else if (BLOCK.has(n) || n === 'div') { if (rows.length) add(' '); else flush(n === 'li' || n === 'dd'); }
    }
  }
  flush();
  const ambiguous = /PageProp\/disambiguation|disambigbox|曖昧さ回避のためのページ/.test(html);
  return { passages, hats: [...new Set(hats)], choices: ambiguous ? choices : [], ambiguous };
}

// 長すぎる文を、数字や単語の途中を避けて短くする
export function cut(text, cap) {
  if (text.length <= cap) return text;
  const head = text.slice(0, cap), end = head.lastIndexOf('。');
  if (end > cap * 0.45) return head.slice(0, end + 1) + '…';
  const at = Math.max(...['。', '、', '）', ' '].map((c) => head.lastIndexOf(c)));
  return (at > cap * 0.5 ? head.slice(0, at + 1) : head.replace(/[\d.,０-９⁰-⁹]+$/, '')) + '…';
}

// 「熊との遭遇」→「熊」「遭遇」、「ハチ刺され」→「ハチ」
export const nouns = (t) => [...new Set(t.normalize('NFKC').split(/との|への|での|からの|による|について|における|された|され|した|する|[のとにがをでへはや・]/).map((w) => w.replace(/(?<=.)(刺|噛|咬|襲わ)$/, '')).filter((w) => (w.length > 1 || /[一-龠]/.test(w)) && !/^[ぁ-ん]+$/.test(w) && !/^(場合|時|方法|対処|対策|刺|噛|咬|会|遭)$/.test(w)))].slice(0, 3);

// ---- どの記事が本命か、どの段落が答えに近いかを決める ----
const bigrams = (s) => { const r = []; for (let i = 0; i < s.length - 1; i++) r.push(s.slice(i, i + 2)); return r; };
// AIが選んだ語と、記事の言い回しのずれを埋める
const SYNONYMS = {
  生年月日: ['生誕', '生まれ', '誕生日', '月'], 生年: ['生誕', '生まれ'], 出身地: ['生誕', '出身', '生まれ'], 出身: ['生誕', '生まれ'],
  没年: ['死没', '死去', '没'], 死亡: ['死没', '死去'], 死去: ['死没', '没'], 発明者: ['発明', '考案', '開発'], 開発者: ['開発', '発明'], 発見者: ['発見'],
  発売日: ['発売', '販売期間'], 長さ: ['全長', '総延長', 'km', 'メートル'], 高さ: ['標高', '全高', 'メートル'], 標高: ['高さ', 'メートル'], 面積: ['平方キロ', 'km2'], 人口: ['万人'],
  原因: ['要因', 'ため', 'によって'], 対処: ['処置', '治療', '手当'], 応急処置: ['対処', '処置', '治療', '手当', '救助'], 処置: ['対処', '治療', '手当'],
  数式: ['=', '等式'], 公式: ['=', '等式'], 年月日: ['年', '月', '日'], 日付: ['年', '月', '日'], 時期: ['年', '月'], 遭遇: ['出会', '出くわ', '出遭', '襲われ'], 対処法: ['対処', '処置', '措置', '治療', '手当'], 対策: ['対処', '予防', '回避', '防ぐ'], 電圧: ['電位差'], 予防: ['対策', '防ぐ', '避け'], 最多: ['最も多'], 初代: ['最初'], 秒速: ['m/s', '毎秒'], 時速: ['km/h', '毎時'], 速さ: ['速度', 'm/s', 'km/h'], 作者: ['著者', '作'], 設立: ['創立', '創業', '開業'],
  完成: ['竣工', '落成', '完工'], 竣工: ['完成', '落成', '完工'], 建設: ['築造', '竣工', '着工'], 架橋: ['創建', '架け'], 創建: ['建立', '築城', '架け'], 築造: ['竣工', '完成', '築城'], 開業: ['開通', '開場', 'オープン'], 開通: ['開業', '供用'], 発生: ['起き', '勃発'],
};
// 「完成年」→「完成」、「発見者」→「発見」
const stem = (w) => { const t = w.replace(/(年月日|年|日|者|人物|人|地|名|値|時期|場所)$/, ''); return t.length > 1 && t !== w ? t : ''; };
const alike = (w) => [...new Set([...(SYNONYMS[w] ?? []), ...(stem(w) ? [stem(w), ...(SYNONYMS[stem(w)] ?? [])] : [])])].map(norm);
// 基本情報の表で、項目名が知りたい語と合う行（「高さ: 333 m」など）
export function facts(article, title, keywords) {
  const rows = article.passages.filter((p) => p.row && !p.section && p.text.length < 160 && /^[^:]{1,30}: ./.test(p.text)), out = [];
  for (const w of splitWords(title, keywords)) {
    if (GENERIC.has(w)) continue;
    const label = (p) => norm(p.text.split(':')[0]), found = rows.filter((p) => label(p).includes(w)), more = found.length ? found : rows.filter((p) => alike(w).some((x) => x.length > 1 && label(p).includes(x)));
    out.push(...more.slice(0, 2));
  }
  return [...new Set(out)].slice(0, 5);
}
const GENERIC = new Set(['年', '月', '日', '年月日', '日付', '時期', 'いつ', '誰', 'どこ', '何', '場所', '理由', '情報', '詳細', '概要', '内容', 'メートル', '数値']);
// 日付や年を聞かれているときは、語ではなく「日付の形」で探す
const DATE = /\d{3,4}年[^。]{0,12}?\d{1,2}月\d{1,2}日|\d{1,2}月\d{1,2}日/, YEAR = /\d{3,4}年/;
const PATTERNS = [[/年月日|日付|いつ|発売日|没日|誕生日|月日/, DATE, 2.5], [/^年$|年代|時期|没年|生年|発見|発明|設立|創|完成|初/, YEAR, 1.2], [/高さ|標高|長さ|全長|距離|深さ|直径|半径|大きさ/, /\d ?(km|m|cm|mm|キロ|メートル|センチ|ミリ)/i, 1.5], [/面積/, /\d ?(km2|km²|㎢|平方キロ|ヘクタール|ha)/i, 1.5], [/人口|人数/, /\d万?人/, 1.5], [/温度|融点|沸点/, /\d ?(℃|°c|k\b)/i, 1.5], [/寿命|期間|時間/, /\d ?(年|歳|時間|日|分)/, 1.5], [/式/, /=/, 2.5], [/対処|処置|手当|対策|救助|遭遇/, /離れ|避け|伏せ|冷や|洗い?流|温め|暖め|呼ぶ|搬送|安静|補給/, 2], [/割合|比率|最多|何割|何パーセント/, /\d ?[%％]|\d割/, 1.5]];
const splitWords = (title, keywords) => { const t = norm(title); return [...new Set(norm(keywords).split(/[\s、,・]+/).filter((w) => w && w !== t))]; };

// 記事ごとに「知りたい語がどれだけ載っているか」を 0〜1 で出し、記事名の確かさと合わせて並べる
export function pick(articles, title, keywords) {
  const words = splitWords(title, keywords);
  for (const a of articles) {
    const n = norm(a.name + ' ' + a.passages.map((p) => p.section + ' ' + p.text).join(' '));
    let got = 0, all = 0;
    for (const w of words) {
      const k = GENERIC.has(w) ? 0.2 : 1, b = bigrams(w); all += k;
      got += k * (n.includes(w) ? 1 : alike(w).some((s) => n.includes(s)) ? 0.7 : b.length > 1 ? 0.4 * b.filter((x) => n.includes(x)).length / b.length : 0);
    }
    a.cover = all ? got / all : 1;
    const flat = (t) => norm(t).replace(/\s/g, '');
    a.near = !a.loose || flat([a.name, ...a.passages.filter((p) => !p.row && !p.section).slice(0, 3).map((p) => p.text), ...a.passages.map((p) => p.section)].join('|')).includes(flat(title));   // 全文検索で来て、題にも冒頭にも見出しにも名前が出てこない記事は、たまたま当たっただけ
    a.score = a.prior * (0.5 + a.cover) * (a.near ? 1 : 0.4);
  }
  // 題が合う記事があるときは、全文検索でたまたま語が多く当たった記事を本命にしない
  const top = Math.max(0, ...articles.filter((a) => !a.loose && !a.ambiguous && a.prior >= 0.8 && a.cover >= 0.3).map((a) => a.score));
  if (top) for (const a of articles) if (a.loose) a.score = Math.min(a.score, top * 0.99);
  return [...articles].sort((a, b) => b.score - a.score);
}

// 対処のしかたを聞かれたときは、手順の節を上から順に、多めに渡す（途中が抜けると危ないので）
const HOWTO = /対処|処置|手当|措置|救助|救護|遭遇|刺され|噛まれ|咬まれ|襲われ|避難|予防|対策/, HOWSEC = /対処|処置|措置|手当|救助|救護|回避|対応|予防|避難|対策|治療/, CORE = /対処|処置|措置|手当|救助|救護|応急/, CLINIC = /医療機関|病院|薬物|手術|外科|歴史|研究|法|職場|制度|行政/;
const ACTION = /離れ|(?<!忌)避け|伏せ|冷や|冷却|洗い?流|温め|暖め|呼ぶ|搬送|移動させ|安静|補給|近づ|てはいけない|てはならない|べきで|ないように|を第一とする/;
export function steps(article, ranked, ai, prevent = false) {
  const groups = new Map();
  article.passages.forEach((p) => { if (!p.row && HOWSEC.test(p.section) && p.text.length > 24) groups.set(p.section, [...(groups.get(p.section) ?? []), p]); });
  // その場でできる手当ての節があれば、それだけにする（予防や病院での治療は混ぜない）
  const all = [...groups.keys()], field = all.filter((k) => !CLINIC.test(k.replace(/対処法|治療法|予防法|方法/g, ''))), core = prevent ? [] : field.filter((k) => CORE.test(k)), keys = core.length ? core : field.length ? field : all;
  const score = new Map(ranked.filter((p) => p.ai === ai).map((p) => [p.src, p.score])), out = [];
  for (const k of keys) {
    let list = groups.get(k);
    // 短い節は書いてある順。長い節は、することが書いてある段落だけを関係の深い順
    if (list.length > 6) list = list.filter((p) => ACTION.test(p.text)).sort((a, b) => (score.get(b) ?? 0) - (score.get(a) ?? 0));
    list.forEach((p, i) => out.push({ p, i }));
  }
  return out.sort((a, b) => a.i - b.i).map((x) => x.p);   // どの節からも、まず1つずつ
}
const BACK = /(上記|上述|前述|以上)の(応急|処置|手当|方法|手順|対処|措置|とおり|通り)/;

// 前の文を打ち消したり、条件を付けたりする書き出し
const TURN = /^(ただし|しかし|だが|ところが|けれども|一方で|これらの|なお、これ|実際に?は|現在では|これは(誤|迷信|間違)|この(説|方法|言い伝え)は)/;
const LEN = 300, DECAY = 0.7;   // 長い段落の割引と、同じ語が重なったときの割引。72問で比べ、この前後では差が出なかった
export function rank(articles, title, keywords, lead = null) {   // lead: もう載せると決めた冒頭の段落
  const all = articles.flatMap((a, ai) => a.passages.map((p, pi) => ({ ...p, src: p, ai, pi, n: norm(p.text), sec: norm(p.section) })));
  const N = all.length || 1, base = new Map();
  const put = (w, k) => base.set(w, Math.max(base.get(w) ?? 0, k));   // 同じ語は1回だけ数える
  for (const w of splitWords(title, keywords)) {
    put(w, GENERIC.has(w) ? 1 : 3);
    for (const s of alike(w)) put(s, s.length > 1 ? 1.8 : 0.6);
    if (/^[一-龠]{4}$/.test(w)) { put(w.slice(0, 2), 1.5); put(w.slice(2), 1.5); }   // 「月面着陸」は「月面」「着陸」でも探す
    else if (w.length > 2) for (const b of bigrams(w)) put(b, 0.5);
  }
  const pats = PATTERNS.filter(([ask]) => splitWords(title, keywords).some((w) => ask.test(w)));
  const terms = [...[...base].map(([w, k]) => ({ w, k, hit: (p) => (p.n.includes(w) ? 1 : p.sec.includes(w) ? 0.4 : 0) })), ...pats.map(([, re, k]) => ({ w: '', k, hit: (p) => (re.test(p.n) ? 1 : 0) }))];
  for (const p of all) {
    p.hits = terms.map((t) => t.hit(p));
    // 日付や数値の形は、知りたい語と同じ段落にあるときだけ高く見る
    if (!terms.some(({ w, k }, i) => w && k >= 1.5 && p.hits[i])) terms.forEach((t, i) => { if (!t.w || GENERIC.has(t.w)) p.hits[i] *= 0.2; });
  }
  terms.forEach((t, i) => { t.v = t.k * Math.log(1 + N / (1 + all.filter((p) => p.hits[i] >= 0.4).length)); });
  for (const p of all) {
    p.weight = (p.ai ? (articles[p.ai].prior === 1 ? 0.9 : 0.55) : 1) * (p.row && !p.section ? 1.4 : 1) / (1 + p.text.length / LEN);   // 基本情報の表は高く。長い段落は場所を取るので低く
    if (!p.ai && terms.some(({ w, k }) => k >= 1.8 && w.length > 1 && p.sec.includes(w))) p.weight *= 1.3;
    if (!p.ai && articles[0].focus && p.sec.includes(articles[0].focus)) p.weight *= 1.5;   // 転送で指された節   // 見出しに語があれば、その節は本題
    if (/^「[^」]*」$/.test(p.text)) p.weight *= 0.2;   // 言い伝えなどの引用だけの行。正誤の説明が付かないので、単独では出さない
  }
  // 同じ語ばかりの段落が並ばないよう、もう出た語の点を下げながら1つずつ選ぶ
  const seen = terms.map(() => 1), points = (p) => p.weight * p.hits.reduce((x, h, i) => x + h * terms[i].v * seen[i], 0);
  const spend = (p) => p.hits.forEach((h, i) => { if (h >= 0.4) seen[i] *= 1 - (1 - DECAY) * h; });
  for (const p of all) if (lead && !p.ai && p.text === lead.text) { spend(p); break; }
  const pool = all.filter((p) => points(p) > 0), out = [];
  while (pool.length && out.length < 24) {
    let best = 0, at = 0;
    pool.forEach((p, i) => { const v = points(p); if (v > best) { best = v; at = i; } });
    const [p] = pool.splice(at, 1); p.score = best; out.push(p);
    spend(p);
  }
  return out;
}

// ---- kiwix-serve とのやりとり ----
export class Library {
  constructor(cfg) { this.cfg = cfg; this.base = cfg.server.replace(/\/$/, ''); }
  async get(path) {
    // 1つの問い合わせが失敗しても、残りの結果で答えられるようにする
    try {
      const r = await fetch(this.base + path, { signal: AbortSignal.timeout(this.cfg.timeoutMs ?? 8000) });
      return r.ok ? { url: unescapeUrl(r.url.replace(/[#?].*$/, '')), body: await r.text() } : null;
    } catch { return null; }
  }
  // 手元にある書庫の名前（ファイルを差し替えると自動で新しい名前になる）
  async books() {
    const r = await this.get('/catalog/v2/entries?count=100');
    return [...new Set([...(r?.body ?? '').matchAll(/href="(?:https?:\/\/[^"/]+)?(?:\/[^"/]+)?\/content\/([^"/]+)"/g)].map((m) => unescapeUrl(m[1])))];
  }
  async suggest(book, term) {
    const r = await this.get(`/suggest?content=${encodeURIComponent(book)}&term=${encodeURIComponent(term)}&count=5`);
    try { return JSON.parse(r.body).filter((x) => x.path).map((x) => unescapeUrl(decode(x.path)).replace(/^\//, '')); } catch { return []; }
  }
  async search(book, words) {
    const r = await this.get(`/search?books.name=${encodeURIComponent(book)}&pattern=${encodeURIComponent(words)}&format=xml&pageLength=5`);
    return [...(r?.body ?? '').matchAll(/<item>[\s\S]*?<link>([^<]*)<\/link>/g)]
      .map((m) => unescapeUrl(decode(m[1])).split(`/content/${book}/`)[1]).filter(Boolean);
  }
  async article(book, path, prior, loose = false) {
    const load = (p) => this.get(`/content/${encodeURIComponent(book)}/${p.split('/').map(encodeURIComponent).join('/')}`);
    let r = await load(path), focus = '';
    for (let i = 0, to; i < 3 && r && (to = redirect(r.body))?.path; i++) { path = to.path; focus = to.section; r = await load(path); }
    if (!r) return null;
    const a = toPassages(r.body), name = (r.url.split(`/content/${book}/`)[1] ?? path).replace(/_/g, ' ');
    return a.passages.length ? { ...a, name, book, loose, focus: norm(focus), prior: a.ambiguous ? 0.25 : prior } : null;
  }

  // 記事名そのもの・記事の頭の案内リンク・見出しの候補・全文検索から、候補の記事を集める
  async collect(book, title, keywords) {
    const words = keywords.split(/[\s、,・]+/).filter(Boolean), path = title.replace(/ /g, '_');
    let [exact, sug, full] = await Promise.all([this.article(book, path, 1), this.suggest(book, title), this.search(book, [title, ...words].join(' '))]);
    // 「火の起こし方」→「火起こし」のように、百科事典の題になりそうな形も試す
    const t2 = title.normalize('NFKC'), forms = [t2, t2.replace(/\s*\(.*\)$/, ''), t2.replace(/の(?=.*方$)/, '').replace(/(の?(仕方|やり方|方法)|方)$/, ''), t2.replace(/の.*$/, '')];
    for (const [i, x] of [...new Set(forms)].entries()) if (!exact && x && x !== title) exact = await this.article(book, x.replace(/ /g, '_'), i ? 0.8 : 1);
    // 全部の語を含む記事しか出ないので、0件なら語を減らして引き直す
    for (let n = words.length - 1; !full.length && n >= (exact ? 1 : 0); n--) full = await this.search(book, [title, ...words.slice(0, n)].join(' '));
    const want = new Map(), ask = (p, ...how) => { if (p && !want.has(p) && !NAMESPACE.test(p)) want.set(p, how); };
    if (exact?.ambiguous) {                           // 曖昧さ回避のページなら、説明に語が合う行き先を優先
      const score = (c) => splitWords(title, keywords).filter((w) => norm(c.text).includes(w)).length;
      for (const c of [...exact.choices].sort((a, b) => score(b) - score(a)).slice(0, 4)) ask(c.links.find((p) => norm(p).includes(norm(title))) ?? (/→/.test(c.text) ? c.links.at(-1) : c.links[0]), 0.8);
    }
    for (const p of exact?.hats.slice(0, 3) ?? []) ask(p, 0.6);
    const alikeName = (p) => norm(p).replace(/[\s_]/g, '').includes(norm(title).replace(/\s/g, ''));
    if (!exact && sug[0]) ask(sug[0], 0.9, !alikeName(sug[0]));
    full.slice(0, 3).forEach((p, i) => ask(p, exact ? 0.55 : 0.75 - i * 0.05, true));
    sug.slice(0, 3).forEach((p) => ask(p, 0.5, !alikeName(p)));
    const more = await Promise.all([...want].slice(0, 7).map(([p, how]) => this.article(book, p, ...how)));
    const seen = new Set();
    return [exact, ...more].filter((a) => a && !seen.has(a.name) && seen.add(a.name));
  }

  async lookup({ title = '', keywords = '' }) {
    title = String(title).trim(); keywords = String(keywords).trim();
    if (!title) title = keywords.split(/\s+/)[0] ?? '';
    if (!title) return '調べる項目の名前が空です。';
    const books = this.cfg.books?.length ? this.cfg.books : await this.books();
    if (!books.length) return '書庫が見つかりません。kiwix-serve と .zim ファイルを確認してください。';
    const attempt = async (t, k) => {
      const found = (await Promise.all(books.map((b) => this.collect(b, t, k)))).flat();
      return { title: t, keywords: k, order: pick(found, t, k) };
    };
    let best = await attempt(title, keywords);
    // 「世界遺産 屋久島」「ハチに刺された場合の対処」のような題は、中の名詞を記事名にして引き直し、いちばん合うものを使う
    if (!best.order[0]?.near) {
      const words = /\s/.test(title) ? title.split(/\s+/).slice(0, 3) : nouns(title);
      const tries = await Promise.all(words.map((p) => attempt(p, [...words.filter((x) => x !== p && !p.includes(x) && !x.includes(p)), keywords].join(' '))));
      best = tries.filter((t) => t.order[0]?.near && t.order.some((a) => a.prior === 1)).sort((x, y) => y.order[0].score - x.order[0].score)[0] ?? best;
    }
    const { order } = best, main = order[0];
    const near = order.filter((a) => a.name.length > 1 && (title.includes(a.name) || a.name.includes(title.slice(0, 2)))).slice(0, 3).map((a) => a.name);
    if (!main?.near) return `「${title}」にぴったりの記事が書庫に見つかりませんでした。${near.length ? `名前が近い記事: ${near.join('、')}。` : ''}別の呼び名か、もっと短い名前（2〜6文字ほどの名詞1つ）で引き直してください。それでもなければ、記憶で補わず「書庫に載っていない」と答えてください。`;
    ({ title, keywords } = best);
    // 本命に知りたい語が十分載っていれば、ほかの記事は混ぜない
    const exact = order.find((a) => a !== main && a.prior === 1 && !a.ambiguous && a.cover >= 0.3);   // 題がそのままの記事は、本命を譲っても2つ目に使う
    const use = (exact ? [main, exact] : main.cover >= (this.cfg.enough ?? 0.7) ? [main] : [main, ...order.filter((a) => a !== main && !a.ambiguous && a.near && a.cover > main.cover + 0.1)]).slice(0, this.cfg.maxArticles ?? 2);   // 2つ目は、本命にない語を補えるときだけ
    const howto = HOWTO.test(title + ' ' + keywords), limit = howto ? (this.cfg.maxCharsHowTo ?? 1100) : (this.cfg.maxChars ?? 600), picked = [], used = new Set();
    let size = use.reduce((s, a) => s + a.name.length + 2, 0);
    const cost = (p, text) => text.length + (p.section ? p.section.length + 3 : 0) + 1;
    const take = (ai, p, cap) => {
      p = p.src ?? p;
      if (used.has(p)) return;
      const list = use[ai].passages, at = list.indexOf(p), after = list[at + 1], before = list[at - 1];
      if (BACK.test(p.text) && before?.section === p.section && !used.has(before)) { take(ai, before, 220); if (!used.has(before)) return; }   // 「上記の処置」だけでは中身が分からない
      const next = at >= 0 && after?.section === p.section && !used.has(after) && TURN.test(after.text) ? after : null;
      // 「ただし」「しかし」などの続きが入らないときは、誤解を招くので元の文も載せない
      const tail = next ? cut(next.text, 140) : '', room = limit - size - (next ? cost(next, tail) : 0);
      let text = cut(p.text, cap);
      if (cost(p, text) > room) { if (room < 90) return; text = cut(p.text, room - cost(p, '') - 1); }
      used.add(p); size += cost(p, text); picked.push({ ai, at, section: p.section, text });
      if (next) { used.add(next); size += cost(next, tail); picked.push({ ai, at: at + 1, section: next.section, text: tail }); }
    };
    if (main.ambiguous) {
      for (const c of main.choices.slice(0, 10)) take(0, { section: '', text: c.text, row: false }, 80);
    } else {
      const lead = main.passages.find((p) => p.section === '' && !p.row && p.text.length > 30 && p.text.includes('。')) ?? main.passages[0];
      take(0, lead, 160);
      for (const p of facts(main, title, keywords)) take(0, p, 160);
      const ranked = rank(use, title, keywords, lead), floor = this.cfg.floor ?? 0.12, own = ranked.filter((p) => !p.ai);
      if (howto) for (const p of steps(main, ranked, 0, /予防|避難/.test(keywords) && !CORE.test(keywords))) if (picked.length < 10 && size < limit * (exact ? 0.7 : 0.9)) take(0, p, 230);
      for (const p of own) if (p.score >= own[0].score * floor && size < limit * (exact ? 0.45 : 0.75)) take(0, p, 240);
      if (exact) for (const p of ranked.filter((x) => x.ai).slice(0, 2)) take(p.ai, p, 200);
      for (const p of ranked) if (p.score >= ranked[0].score * floor && picked.length < 8) take(p.ai, p, 240);
      if (picked.length < 2) for (const p of main.passages.slice(0, 6)) take(0, p, 160);
    }
    const lines = [];
    use.forEach((a, ai) => {
      const mine = picked.filter((p) => p.ai === ai).sort((x, y) => x.at - y.at);
      if (mine.length) lines.push(`■${a.name}${a.ambiguous ? '（同じ名前のものが複数ある）' : ''}`, ...mine.map((p) => (p.section ? `[${p.section}] ` : '') + p.text));
    });
    const others = order.filter((a) => !use.includes(a) && a.score > main.score * 0.4 && (!a.loose || norm(a.name).includes(norm(title).slice(0, 4)))).slice(0, 3).map((a) => a.name);
    // 知りたい点があまり載っていない記事なら、先頭で知らせる
    if (main.cover < 0.5 && others.length) lines.unshift(`（注意: 知りたい点がこの記事に載っていないかもしれない。次の名前で引き直すとよい: ${others.join('、')}）`);
    else if (others.length) lines.push(`（上に答えがなければ、次の名前で引き直す: ${others.join("、")}）`);
    const stamp = /(\d{4})-(\d{2})/.exec(main.book);
    lines.push(`（出典: 手元の書庫${stamp ? ` ${stamp[1]}年${+stamp[2]}月版` : ''}）`);
    return lines.join('\n');
  }
}

export const TOOL = {
  name: 'search_library',
  description: '手元の百科事典（日本語版ウィキペディア）を引く。人物・地名・歴史・科学・製品などの事実、年号、数値を答える前に使う。結果の文を根拠に答え、数字と日付はそのまま写す。別の候補の記事のほうが合いそうなら、その名前で引き直す。',
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '調べる項目の名前を1つ。記事の題になりそうな短い名詞（例: 八王子城）' },
      keywords: { type: 'string', description: '知りたい点を表す単語と、その言い換えを空白区切りで2〜4語（例: 落城 陥落 年月日）' },
    },
    required: ['title', 'keywords'],
  },
};
