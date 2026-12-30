// 部品の試験。書庫がなくても動く。使い方: node test.mjs
import * as core from '../core.mjs';
let bad = 0; const t = (name, ok, got) => { console.log(ok ? 'OK ' : 'NG ', name, ok ? '' : '→ ' + JSON.stringify(got)); if (!ok) bad++; };
const P = (h) => { const r = core.toPassages(h); return Array.isArray(r) ? r : r.passages; }, all = (h) => P(h).map((p) => p.text).join('｜');
let x = P('<h1>東京スカイツリー</h1><p>東京スカイツリーは、東京都墨田区にある高さ634メートルの電波塔である。</p>'); t('h1の下でも冒頭の段落と分かる', x[0].section === '', x);
x = all('<table><tr><th>国の面積</th><td><table><tr><td>総計</td><td>377,975 km<sup>2</sup></td></tr></table></td></tr><tr><th>首都となる都市</th><td>東京都</td></tr></table>'); t('入れ子の表で値が残る', /総計: 377,975 km²/.test(x) && /首都となる都市: 東京都/.test(x), x);
x = all('<table><tr><th>最初の開業日付</th><td><a>1990年</a><a>6月23日</a> <b>10</b><sup>6</sup></td></tr></table>'); t('表の中の日付と指数', x.includes('1990年6月23日 10⁶'), x);
x = all('<p>光速は約3×10<sup>8</sup> m/s で、電荷は10<sup>−19</sup>の程度<sup class="reference">[1]</sup>である。</p>'); t('本文の指数', x.includes('10⁸ m/s') && x.includes('10⁻¹⁹') && !x.includes('[1]'), x);
x = all('<p>質量とエネルギーの関係は <math alttext="{\\displaystyle E=mc^{2}}"><mi>E</mi></math> と表される。</p>'); t('数式が残る', x.includes('E=mc^{2}'), x);
x = all('<div class=navbox><p>これは案内なので出してはいけない文です。</p></div><p data-class="reference">これは本文なので残る文章です。</p>'); t('class の読み取り', !x.includes('案内') && x.includes('本文なので'), x);
x = all('<p>この製品の発売日（2020-03-11）は (2020-03-11) と書かれている。<span style="display:none">(<span class="bday">1999-01-01</span>)</span></p>'); t('日付は残し、隠し文字は消す', x.includes('(2020-03-11)') && !x.includes('1999'), x);
x = all('<table><tr><th>主な材料</th><td>小麦粉<br>砂糖<ul><li>卵</li><li>牛乳</li></ul></td></tr></table>'); t('表の中の改行と箇条書きは区切る', /小麦粉 砂糖 卵 牛乳/.test(x), x);
x = all('<ul><li><a href="2020%E5%B9%B4">2020年</a>（令和2年）\n<ul><li>2月10日 - 日本国内で新型車を発売。</li><li>3月10日 - 受注台数を発表した。</li></ul></li><li>2021年<ul><li>5月1日 - 一部改良を行った。</li></ul></li></ul>'); t('年表で親の年が残る', /2020年（令和2年） 2月10日 - 日本/.test(x) && /2020年（令和2年） 3月10日/.test(x) && /2021年 5月1日/.test(x), x);
x = all('<dl><dt>1984年</dt></dl><ul><li>8月30日 - ディスカバリーが初飛行。</li></ul><p>その後の話を述べる段落である。</p>'); t('見出し語の下の箇条書きに年が付く', x.includes('1984年 8月30日') && x.includes('｜その後'), x);
x = all('<table><tr><th>年</th><th>月日</th><th>出来事</th></tr><tr><td rowspan="2">1590年</td><td>7月24日</td><td>八王子城が落城</td></tr><tr><td>8月4日</td><td>小田原城が開城</td></tr></table>'); t('結合セルの年と列の見出し', x.includes('年: 1590年 / 月日: 8月4日 / 出来事: 小田原城が開城'), x);
x = all('<p>この関係を数式で表せば</p><p><math><mrow><mi>I</mi><mo>=</mo><mfrac><mi>V</mi><mi>R</mi></mfrac></mrow></math></p><p>となる。</p>'); t('MathMLの分数が前の文につながる', x.includes('表せば I = V/R となる。'), x);
x = all('<p>三辺の関係は<math><mrow><msup><mi>a</mi><mn>2</mn></msup><mo>+</mo><msup><mi>b</mi><mn>2</mn></msup><mo>=</mo><msup><mi>c</mi><mn>2</mn></msup></mrow></math>である。</p>'); t('MathMLの累乗', x.includes('a² + b² = c²'), x);
{ const ps = (x) => [{ section: '', text: x, row: false }], o = core.pick([{ name: '光速', prior: 1, passages: ps('光速は299792458 m/sである。') }, { name: '宇宙船の計画', prior: 0.55, loose: true, passages: ps('光速の8%（秒速2万6820キロメートル）で飛ぶ。') }], '光速', '光速 メートル 秒速'); t('題が合う記事を、語が多いだけの記事より優先', o[0].name === '光速', JSON.stringify(o.map((a) => a.name))); }
{ const a = core.toPassages('<p>東京タワーは港区にある総合電波塔である。</p><table><tr><th>高さ</th><td>333 m</td></tr><tr><th>竣工</th><td>1958年12月23日</td></tr><tr><th>用途</th><td>電波塔</td></tr></table>'), r = core.facts(a, '東京タワー', '高さ 完成年').map((p) => p.text).join('｜'); t('基本情報の表から、知りたい項目の行を選ぶ', r === '高さ: 333 m｜竣工: 1958年12月23日', r); }
// ---- 評価②の指摘を再現する試験
x = all('<p>値は10<sup>-3.5</sup>で、2<sup>1/2</sup>倍の量、e<sup>x</sup>に比例し、出典つき<sup>[1]</sup>である。</p>'); t('変換できない指数に ^ が付く', x.includes('10^(-3.5)') && x.includes('2^(1/2)') && x.includes('e^(x)') && x.includes('出典つきである'), x);
x = all('<table><tr><th rowspan="2">国</th><th colspan="3">血液型</th></tr><tr><th>A型</th><th>B型</th><th>O型</th></tr><tr><td>日本</td><td>40%</td><td>20%</td><td>30%</td></tr></table>'); t('2段の見出しの表', /国: 日本/.test(x) && /A型: 40%/.test(x) && /O型: 30%/.test(x), x);
x = all('<table><tr><th>年</th><th>月</th><th>日</th><th>事</th></tr><tr><td rowspan="2" colspan="2">不明の時期</td><td>5日</td><td>開始した</td></tr><tr><td>6日</td><td>終了した</td></tr><tr><td>1999年</td><td>7月</td><td>8日</td><td>再開した</td></tr></table>'); t('縦横に結合したセルで列がずれない', /日: 6日 \/ 事: 終了した/.test(x) && /年: 1999年 \/ 月: 7月 \/ 日: 8日/.test(x), x);
x = all('<div class="navbox"><p>隠れた文章がここにある</div><table><tr><td>高さ</td><td>333メートル</td></tr></table><p>表のあとに続く普通の文章である。</p>'); t('閉じ忘れのタグがあっても隠し部分が出ない', !x.includes('隠れた') && x.includes('高さ: 333メートル') && x.includes('普通の文章'), x);
{ const a = core.toPassages('<meta property="mw:PageProp/disambiguation"><ul><li><a href="%E6%97%A5%E6%9C%AC">日本</a>の企業 → <a href="SUBARU">SUBARU</a></li></ul>'); t('曖昧さ回避で行き先のリンクを全部覚える', (a.choices[0]?.links ?? []).includes('SUBARU'), JSON.stringify(a.choices)); }
{ const ps = [['見分け方', '昔からの言い伝えでは縦に裂けるキノコは食べられるとされる。'], ['見分け方', 'しかし、これは誤りであり、裂けても毒のあるものは多い。']].map(([section, text]) => ({ section, text, row: false }));
  class Fake extends core.Library { async books() { return ['b_2026-12']; } async collect() { return [{ name: 'キノコ', book: 'b_2026-12', prior: 1, passages: [{ section: '', text: 'キノコは、菌類のうち比較的大型の子実体を作るものの総称として使われる言葉である。', row: false }, ...ps], choices: [], hats: [] }]; } }
  let bad = 0; for (let n = 60; n <= 200; n += 5) { const r = await new Fake({ server: 'http://x', maxChars: n }).lookup({ title: 'キノコ', keywords: '見分け方 言い伝え' }); if (r.includes('言い伝え') && !r.includes('誤り')) bad++; } t('否定の続きが入らないなら、元の文も出さない', bad === 0, bad + '通りで否定だけ欠けた'); }
{ const r = core.redirect("<html><head><title>毒キノコ</title><meta http-equiv=\"refresh\" content=\"0;URL='./%E3%82%AD%E3%83%8E%E3%82%B3#毒キノコ'\" /></head></html>"); t('転送だけのページの行き先と節', r?.path === 'キノコ' && r?.section === '毒キノコ', JSON.stringify(r)); }
t('質問の形の題から名詞を取り出す', core.nouns('熊との遭遇').join() === '熊,遭遇' && core.nouns('ハチに刺された場合の対処')[0] === 'ハチ' && core.nouns('ハチ刺され')[0] === 'ハチ', [core.nouns('熊との遭遇'), core.nouns('ハチに刺された場合の対処'), core.nouns('ハチ刺され')].map((x) => x.join()).join(' / '));
{ const P = (section, text) => ({ section, text, row: false }), long = 'この段落は二十四字より長くなるように書いた文です。';
  const a = { name: '例', passages: [P('', '基本情報'), P('予防', '予防その1。' + long), P('対処法・軽度', '軽度その1。' + long), P('対処法・軽度', '軽度その2。' + long), P('対処法・重度', '重度その1。' + long), P('医療機関における治療', '病院その1。' + long)] };
  const got = core.steps(a, [], 0).map((p) => p.text.slice(0, 5)).join();
  t('対処の節はどれも1つ目から渡し、予防や病院の節は混ぜない', got === '軽度その1,重度その1,軽度その2', got);
  const f = core.facts({ passages: [{ section: '', row: true, text: '発売に先駆け、箱根駅伝に登場した車' }, { section: '', row: true, text: '発売: 2020年' }] }, '車', '発売').map((p) => p.text).join();
  t('表の写真の説明は、項目として扱わない', f === '発売: 2020年', f); }
if (core.cut) { const s = core.cut('面積は約377,975平方キロメートルで、人口は1億2000万人である、とされる。'.repeat(4), 60); t('切るときに数字の途中で切らない', /[、。]…$/.test(s), s); }
if (core.pick) {
  const A = (name, prior, ...ps) => ({ name, prior, passages: ps.map((text) => ({ section: '', text })) });
  const r = core.pick([A('ラズベリーパイ', 1, 'ラズベリーを使ったパイである。'), A('Raspberry Pi', 0.7, 'シングルボードコンピュータで、2012年2月に発売された。')], 'ラズベリーパイ', 'コンピュータ 発売'); t('同名の別物より、語の合う記事を本命にする', r[0].name === 'Raspberry Pi', r.map((a) => a.name));
}
console.log(bad ? `${bad}件 NG` : 'すべてOK'); process.exitCode = bad ? 1 : 0;
