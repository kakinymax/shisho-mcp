// 引く部分の採点。答えになる文が返ってくるかを見る。LM Studio で一度引いて、書庫が動いているときに使う。使い方: node tests/eval.mjs [文字数] [何番から] [何問]
import { readFileSync } from 'node:fs'; import { Library } from '../core.mjs'; import { address } from '../address.mjs';
const [, , maxChars = '600', from = '0', count = '99', server = address(JSON.parse(readFileSync(new URL('../config.json', import.meta.url), 'utf8'))).url] = process.argv;
export const Q = [
  ['ラズベリーパイ', 'シングルボードコンピュータ 発売', /2012年/], ['ワシントン', '初代大統領 生年月日', /1732年/], ['光速', '数値 メートル 定義', /299[,， ]?792[,， ]?458/], ['日本', '面積 人口 首都', /37[78][,，]?\d{3}|37\.8万/],
  ['日銀', '設立 本店', /1882年/], ['東京スカイツリー', '高さ 開業', /634/], ['アボガドロ定数', '数値', /6\.02214076 ?× ?10²³/], ['スバル', '自動車メーカー 設立 本社', /1953年|渋谷区/],
  ['関ヶ原の戦い', '日付 年月日', /1600年10月21日/], ['ペニシリン', '発見者 発見 年', /フレミング/], ['ESP32', 'CPU クロック 周波数', /240 ?MHz/], ['琵琶湖', '面積 平方キロ', /66[79]|670/],
  ['アインシュタイン', 'ノーベル賞 受賞 年', /192[12]年/], ['源氏物語', '作者 成立 時期', /紫式部/], ['スペースシャトル', '初飛行 年月日', /1981年 ?4月12日/], ['錦帯橋', '架橋 創建 年', /1673年/],
  ['夏目漱石', '生年月日 出身地', /1867年2月9日/], ['八王子城', '落城 陥落 年月日', /1590年7月24日|天正18年6月23日/], ['青函トンネル', '全長', /53\.85/], ['低体温症', '応急処置 対処法', /濡れ|毛布/],
  ['タングステン', '融点', /3422|3380|3407|3695/], ['蒸気機関', '発明者 発明', /ニューコメン|ワット/], ['石川啄木', '死去 没 場所', /1912年.*4月13日/s], ['東海道新幹線', '開業 年月日', /1964年.*10月1日/s],
  ['明石海峡大橋', '中央支間長 メートル', /1[,，]?991/], ['一酸化炭素中毒', '症状 頭痛', /頭痛/], ['富士山', '標高 高さ', /3[,，]?77[56]/], ['紫式部', '生没年 父', /為時/],
  ['はやぶさ2', '打ち上げ 日付 小惑星', /リュウグウ/], ['ジャガイモ', '毒 ソラニン 芽', /ソラニン/], ['モールス信号', '考案者 発明', /モールス/], ['火の起こし方', '摩擦 道具', /きりもみ|弓|火打/],
];
if (process.argv[1].endsWith('eval.mjs')) {
  const lib = new Library({ server, maxChars: +maxChars, maxArticles: 2 }); let ok = 0, chars = 0, ms = 0; const set = Q.slice(+from, +from + +count);
  for (const [title, keywords, re] of set) {
    const t = Date.now(), r = await lib.lookup({ title, keywords }), hit = re.test(r); ok += hit; chars += r.length; ms += Date.now() - t;
    console.log(hit ? 'OK ' : 'NG ', title, '|', keywords, '|', r.length + '字', Date.now() - t + 'ms', '|', [...r.matchAll(/■(.*)/g)].map((m) => m[1]).join('、'), hit ? '' : '\n    ' + r.slice(0, 420).replace(/\n/g, '\n    '));
  }
  console.log(`\n${set.length}問中 ${ok}問で答えの文が取れた。平均 ${Math.round(chars / set.length)}字、${Math.round(ms / set.length)}ミリ秒`);
}
