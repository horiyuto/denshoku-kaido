// 『カミオン』2027年1月号の掲載車を手本にした完成見本。写真・固有の絵・屋号・ナンバーは使わず、
// 共通部品（data.js の PARTS）の組み合わせだけで各車の車格・軸配置・荷台・顔・飾り・塗り分け・灯火を再現する。
// 見本はプレイヤーの試着とライバルで共用する。page は手本にした誌面の頁、miss は部品で表せていない特徴。
import { DEFAULT_CONFIG } from './data.js';
import { CHASSIS, CARGO_TYPES, isHeadOnly } from './vehicleSpec.js';

// 'ch4 pt6 ...' の略記を設定に直す（書かない部品は 0＝純正）
const KEYS = {
  ch: 'chassis', cab: 'cab', cg: 'cargo', bc: 'bodyColor', pt: 'paint', lv: 'livery', ac: 'accent', gr: 'grille', hd: 'head',
  bp: 'bumper', mr: 'mirror', vs: 'visor', an: 'andon', rf: 'roof', fr: 'frame', to: 'torii', sb: 'sideBumper', mk: 'markers',
  ba: 'boxArt', re: 'rear', wh: 'wheel', cr: 'chrome', un: 'under', st: 'stack', hn: 'horn', mf: 'mudflap', ld: 'load', in: 'interior',
  fg: 'fog', rz: 'reefer',
};
function cfgOf(s) {
  const c = {};
  for (const t of s.trim().split(/\s+/)) {
    const m = /^([a-z]+)(\d+)$/.exec(t);
    if (!m || !KEYS[m[1]]) throw new Error('bad preset token ' + t);
    c[KEYS[m[1]]] = Number(m[2]);
  }
  return c;
}
const V = (id, page, name, cfg, extra = {}) => ({ id, page, name, cfg: cfgOf(cfg), ...extra });

export const PRESETS = [
  // ---- 表紙・巻頭 ----
  V('cover', '表紙', '葡萄の中型キャリア車', 'ch4 pt6 lv11 ac4 gr0 bp9 vs2 an2 rf6 sb1 to2 mk3 ba1 re8 wh1 cr1 hn2 mf1 in1', { star: true }),
  V('p9', 'P9', '紺水色V帯の銀ウイング', 'ch2 pt7 lv1 ac1 gr1 hd0 bp1 vs1 an1 mk1 re1 wh1'),
  V('p10a', 'P10', '青銀3軸ウイングと梯子', 'ch1 pt10 lv2 ac4 gr2 bp2 vs1 fr7 re3 wh1 mk1'),
  V('p10b', 'P10', 'ミントの曲線ハイルーフ平トレーラ', 'ch7 cab5 pt11 lv2 ac0 cg5 gr4 hd3 bp7 mr1 st3'),
  V('p11a', 'P11', 'ミント白3軸の緑シート掛け', 'ch1 pt11 lv6 cg7 bc6 gr1 bp1 vs1 mr1'),
  V('p11b', 'P11', 'シャンパンの欧州型白箱牽引', 'ch7 cab2 pt16 cg3 bc1 gr4 hd3 bp7 mr1 st3'),
  V('p13a', 'P13', '暗青の船形・背高前立て', 'ch1 pt26 cg25 gr2 bp4 mr4 vs2 an1 fr3 sb2 mk2 re2 wh1 cr1'),
  V('p13b', 'P13', '黒箱に赤菱の側灯', 'ch1 pt1 bc2 mk4 bp4 mr4 fr3 vs2 an1 re1 wh1'),
  V('p13c', 'P13', '空色ぼかし箱と長い筒飾り', 'ch1 pt9 bc8 rf1 bp4 mr4 fr3 vs2 mk2 re2 wh1'),
  V('p14a', 'P14', '黒銀の袖付き角バンパー2軸', 'ch2 pt1 lv9 ac4 gr2 bp2 vs1 sb1 mk1 re1 wh1'),
  V('p14b', 'P14', '素の黒い大型2軸', 'ch2 pt1 gr1 bp1 mr1'),
  V('p15', 'P15', '紺の大型3軸', 'ch1 pt7 gr2 bp2 vs1 an1 sb1 mk1 re1 wh1'),
  V('p16a', 'P16', '黒い標準キャブの中型', 'ch4 pt1 gr1 bp1 vs1 re1 mr1'),
  V('p16b', 'P16', '黒いハイルーフの中型', 'ch4 cab1 pt1 gr1 bp1 vs5 re1 mr1'),
  V('p17a', 'P17', '赤帽濃紺の欧州牽引（縦マフラー）', 'ch7 cab2 pt7 lv7 ac2 gr4 hd3 bp7 mr1 st3'),
  V('p17b', 'P17', '赤帽濃紺の欧州牽引（スカート）', 'ch8 cab3 pt7 lv7 ac2 cg2 gr4 hd3 bp7 mr1 sb5'),
  V('p18', 'P18', '紺のトラクターヘッド・左右煙突', 'ch9 cg20 pt7 gr2 bp2 st2 un2 vs1 wh1'),
  V('p20a', 'P20', '臙脂の3軸ウイング', 'ch1 pt17 gr2 bp2 vs1 an1 sb1 mk1 re1 wh1'),
  V('p20b', 'P20', '黒赤3軸の三面絵箱・二段キャリア', 'ch1 pt1 lv2 ac2 ba3 an8 vs2 bp3 sb2 mk2 re2 wh1 cr1 fr3 in1 hn2'),
  V('p21', 'P21', '黒赤4軸の黄灯と桃の輪郭', 'ch0 pt1 lv4 ac2 mk5 an3 vs2 bp3 sb2 re2 wh1 cr1 to2 ba1 hn2'),
  V('p22a', 'P22', '赤帽黒の控えめウイング', 'ch1 pt1 lv7 ac2 gr1 bp1 vs1 mr1'),
  V('p22b', 'P22', '赤帽黒の冷凍トレーラ', 'ch8 cab2 pt1 lv7 ac2 cg2 bc1 gr4 bp7 mr1'),
  V('p23a', 'P23', '鏡面顔の4軸', 'ch0 pt1 gr2 bp1 vs2 an1 sb1 mk1 re1 wh1 cr1'),
  V('p23b', 'P23', '黒顔の白ウイング', 'ch1 pt0 lv8 gr3 bp1 vs1 mr1 bc1'),
  V('p24a', 'P24', '白い欧州箱トレーラ', 'ch8 cab3 pt0 cg3 bc1 gr4 hd3 bp7 mr1 sb5'),
  V('p24b', 'P24', '灰黒の低床4軸シート掛け', 'ch3 pt21 lv8 cg7 bc9 gr3 bp1 mr1'),
  V('p25', 'P25', '黒赤の軽平・赤ホイール', 'ch6 pt1 lv2 ac2 cg5 wh2 bp1 vs1 mr1'),
  V('p26a', 'P26', '空色赤帯・昭和顔の3軸絵箱', 'ch1 cab4 pt9 lv2 ac2 gr1 hd1 ba2 bp3 vs2 an1 mk2 re2 sb2 wh1 cr1'),
  V('p26b', 'P26', '面一の白い冷凍箱', 'ch1 pt0 cg2 bc1 gr1 bp1 mr1 vs1'),
  V('p27a', 'P27', '鏡面4軸の冷凍箱', 'ch0 pt25 cg2 bc4 gr2 bp2 vs2 sb1 mk1 re1 wh1 cr1'),
  V('p27b', 'P27', '黒顔の欧州トレーラ', 'ch7 cab2 pt0 lv8 gr4 hd3 bp7 mr1'),
  V('p27c', 'P27', '大型ミラーの中型白箱', 'ch4 pt0 cg3 bc1 mr4 bp1 vs1'),
  // ---- 活魚車・チップ車 ----
  V('p28a', 'P28', '赤紫白ラインの欧州活魚トレーラ', 'ch8 cab2 pt20 lv2 ac0 cg12 gr4 hd1 bp8 mr1 st3'),
  V('p28b', 'P28', 'ワインの活魚車', 'ch1 pt18 cg12 gr2 bp2 vs1 sb1 mk1 re1'),
  V('p28c', 'P29', '深赤の活魚車', 'ch1 pt19 cg12 gr1 bp2 vs2 an1 re1 mk1 wh1'),
  V('p28d', 'P29', '臙脂の活魚車', 'ch1 pt17 cg12 gr0 bp3 vs1 re3 sb1'),
  V('p28e', 'P29', '赤銀の活魚車', 'ch1 pt2 lv9 ac4 cg12 gr2 bp2 vs1 re1 wh1 cr1'),
  V('p30a', 'P30', '緑黒斜線・丸灯5の欧州チップトレーラ', 'ch8 cab2 pt12 lv4 ac5 cg13 gr4 hd1 rf3 bp7 mr1'),
  V('p30b', 'P30', '白ヘッドのチップトレーラ', 'ch8 pt0 cg13 gr1 bp1 mr1 vs1'),
  V('p30c', 'P31', '緑黒顔のチップ3軸', 'ch1 pt12 lv8 cg13 gr3 bp1 mr1 vs1'),
  V('p30d', 'P31', '深緑黒帯のチップ3軸', 'ch1 pt13 lv2 ac5 cg13 gr2 bp2 vs1 mr1'),
  // ---- 仕事車・冷凍 ----
  V('p32a', 'P32', '黒銀・後二軸を覆うフェンダー', 'ch1 pt1 lv9 ac4 gr2 bp2 vs1 sb4 wh1 re1'),
  V('p32b', 'P33', '黒銀の低床4軸', 'ch3 pt1 lv9 ac4 gr2 bp2 vs1 sb1 wh1 cr1 re1'),
  V('p32c', 'P34', '黒銀のハイルーフ', 'ch1 cab1 pt1 gr2 bp2 vs5 wh1 sb1'),
  V('p32d', 'P34', '黒銀の冷蔵箱', 'ch1 pt1 cg2 bc4 gr2 bp2 vs1 wh1'),
  V('p32e', 'P35', '赤屋根と2本煙突', 'ch1 pt1 lv7 ac2 st2 gr2 bp2 vs1 wh1'),
  V('p35a', 'P35', '臙脂のウイングトレーラ', 'ch8 pt17 gr2 bp2 vs1'),
  V('p36a', 'P36', '青白3軸の冷凍ウイング', 'ch1 pt10 lv6 ac0 cg2 bc1 gr1 bp1 vs1'),
  V('p36b', 'P36', '水色赤帯4軸の冷凍ウイング', 'ch0 pt8 lv2 ac2 cg2 bc1 gr1 bp2 vs1 mk1'),
  V('p37', 'P37', '紫の小型・花の絵箱', 'ch5 pt20 ba5 an3 bp4 mr4 vs2 mk1 re2 wh1 cr1 sb2 fr3'),
  V('p38a', 'P38', '紫白の中型クレーン平', 'ch4 pt20 lv6 ac0 cg16 re6 bp2 vs1'),
  V('p38b', 'P38', '紺紫ギザ裾の軽平・金ホイール', 'ch6 pt7 lv5 ac0 cg5 wh3'),
  V('p39a', 'P39', '紫白の小型クレーン平', 'ch5 pt20 lv6 ac0 cg16 an2 re7 bp2 mr4 vs2'),
  V('p39b', 'P39', '紫の深あおり脱着コンテナ', 'ch1 pt20 cg15 gr2 bp2 vs1'),
  V('p40a', 'P40', '白銀煙突ヘッドと青い海コン', 'ch7 pt0 lv9 ac4 cg14 bc5 st2 gr2 bp2 vs1'),
  V('p40b', 'P40', '白紺の冷凍箱', 'ch1 pt0 lv2 ac11 cg2 bc1 gr1 bp1 vs1'),
  V('p40c', 'P40', '青鏡面のダンプトレーラ', 'ch8 pt10 cg11 ld5 gr2 bp2 vs1 wh1 cr1'),
  // ---- 特集の主要4台 ----
  V('p42', 'P42', '黒2軸・銀コルゲート箱と長い筒', 'ch2 pt1 cg3 rf1 fr1 mr0 sb3 re3 bp2 vs2 gr2 wh1 mk1', { star: true }),
  V('p44', 'P44', '黒い小型ダンプ・高いプロテクタ', 'ch5 pt1 cg10 bc2 fr4 un1 sb8 re10 bp2 vs1 mr0', { star: true }),
  V('p46', 'P46', '黒銀小型・白い深あおり平', 'ch5 pt1 lv9 ac4 cg6 bc1 bp6 fr2 mr3 re4 vs1 wh1', { star: true }),
  V('p48', 'P48', '緑紺レトロの2軸絵箱', 'ch4 cab4 pt13 lv2 ac11 gr7 hd4 mr2 bp5 un1 sb9 re5 ba1 vs1', { star: true }),
  // ---- 後半：読者・林業・養蜂 ----
  V('p60', 'P60', '銀の中型箱・琥珀の内装', 'ch4 pt25 gr2 bp1 vs1 in2'),
  V('p62', 'P62', '黄橙に黒帯の白箱', 'ch1 pt27 lv2 ac5 bc1 in3 gr1 bp1 vs1'),
  V('p64', 'P64', '黒銀3軸の低い平・赤い内装', 'ch1 pt1 lv9 ac4 cg5 in4 gr2 bp2 vs1 wh1'),
  V('p67a', 'P67', '白の丸太車・三段サイドパイプ', 'ch1 pt0 cg17 ld4 hn3 rf2 sb6 gr1 bp1 vs1 mr1'),
  V('p67b', 'P67', '白横桟・深いバイザーの丸太車', 'ch1 pt0 ac0 cg17 ld4 gr1 vs3 rf4 bp1 mr1'),
  V('p67c', 'P68', '銀黒逆台形顔の丸太車', 'ch1 pt25 lv8 gr0 rf3 cg17 ld4 bp1 mr1'),
  V('p67d', 'P68', '鏡面顔の丸太車', 'ch1 pt0 gr2 bp2 fg1 cg17 ld4 mr1 vs1'),
  V('p67e', 'P68', '低床4軸・前クレーンの杭の平', 'ch3 pt0 cg24 ld4 gr1 bp1 mr1'),
  V('p67f', 'P68', '白い欧州ヘッドの灰銀チップ台車', 'ch8 cab2 pt0 cg13 bc14 gr4 hd3 bp7 mr1'),
  V('p67g', 'P69', '白銀黒グリルの低床深箱', 'ch3 pt0 lv9 ac4 gr3 cg13 bc14 bp2 mr1'),
  V('p67h', 'P69', '白ハイルーフの深い平と継ぎ枠', 'ch1 cab1 pt0 cg22 gr1 bp1 mr1'),
  V('p67i', 'P69', '白黒顔の深い縦リブ箱', 'ch1 pt0 lv8 cg13 bc1 gr3 bp1 mr1'),
  V('p67j', 'P69', '白3軸の茶色い高枠・黒クレーン', 'ch1 pt0 ac5 cg23 gr1 bp1 mr1'),
  V('p67k', 'P69', '茶黒キャブ赤天蓋の小型ダンプ', 'ch5 pt23 lv7 ac2 cg10 bp1 mr1'),
  V('p70', 'P70', '黒V顔の深ダンプトレーラ', 'ch8 pt1 gr3 hd0 cg11 bc2 un1 bp2 vs1'),
  V('p71a', 'P71', '黒茶鏡面の養蜂トレーラ', 'ch7 pt22 lv9 ac4 cg8 un3 sb7 gr2 bp2 vs1', { miss: '幌の縦ロープの本数（誌面で数えられず、縦ロープ掛けまでの表現）' }),
  V('p71b', 'P72', '養蜂の大型3軸', 'ch1 pt22 lv9 ac4 cg8 un3 gr2 bp2 vs1'),
  V('p71c', 'P72', '養蜂の中型2軸', 'ch4 pt22 lv9 ac4 cg8 un3 gr2 bp2 vs1'),
  V('p71d', 'P74', '先代の銀白丸幌', 'ch1 pt25 lv6 ac0 cg9 gr2 bp1 vs1'),
  V('p71e', 'P75', '白い角目とラッパの平', 'ch1 pt0 hd0 hn1 cg5 gr1 bp1'),
  V('p78a', 'P78', '赤キャブの小型黒平', 'ch5 pt2 cg5 bc2 bp1', { far: true }),
  V('p78b', 'P80', '黒の大張り出し・4段梯子', 'ch1 pt1 lv2 ac6 fr7 bp4 vs2', { far: true }),
  V('p78c', 'P82', '黒銀の対の箱', 'ch1 pt1 lv9 ac4 bc4 gr2 bp2 vs2', { far: true }),
  V('p78d', 'P82', '赤銀の対の箱', 'ch1 pt2 lv9 ac4 bc4 gr2 bp2 vs2', { far: true }),
  V('p92a', 'P92', '冠型琥珀灯と丸パイプの絵箱', 'ch1 pt6 an3 ba2 rf1 bp3 vs2 mk1 re2 sb2 wh1 cr1'),
  V('p92b', 'P92', '緑に光る平', 'ch1 pt12 cg5 mk6 an4 bp2 vs2'),
  V('p92c', 'P92', '薄紫の角灯の平', 'ch1 pt20 cg5 an7 bp2 vs1'),
  V('p93a', 'P93', '金黒の近代ヘッド', 'ch9 cg20 cab3 pt1 lv2 ac3 gr4 bp7 st3'),
  V('p93b', 'P93', '金黒のハイルーフウイング', 'ch1 cab1 pt1 lv2 ac3 gr6 bp7'),
  V('p93c', 'P93', '金黒のダンプ', 'ch1 pt1 lv2 ac3 gr6 cg11 bp7'),
  V('p94', 'P94', '白い六角グリルの仕事車', 'ch1 pt0 gr5 bp1 mr1'),
  V('p98', 'P98', '黒銀に赤行灯の銀ウイング', 'ch1 pt1 lv9 ac4 an5 gr2 bp2 vs1'),
  V('p103a', 'P103', '軽のパネルバン', 'ch6 pt0 cg21 mr1'),
  V('p103b', 'P103', '荷掛けシートの軽平', 'ch6 pt0 cg7 bc9 mr1'),
  // ---- 投稿写真 P131–134 ----
  V('p131a', 'P131', '緑キャブ3軸の深ダンプ・船形', 'ch1 pt12 cg11 sb2 bp4 fr1 gr2 vs2 mk1 wh1 cr1'),
  V('p131b', 'P131', '深緑の緑幌平', 'ch1 pt13 cg8 bc6 gr1 bp1 vs1'),
  V('p131c', 'P131', '黒の銀ウイング', 'ch1 pt1 gr2 bp2 vs1'),
  V('p132a', 'P132', '黒2軸レトロ単ヘッド・金天板', 'ch9 cg20 cab4 pt1 rf8 fr7 gr1 hd1 bp1'),
  V('p132b', 'P132', '緑3軸の白あおり平・緑行灯', 'ch1 pt12 cg6 bc1 an4 gr1 bp2 vs1'),
  V('p132c', 'P132', '黄緑の銀箱2軸・橙灯', 'ch2 pt14 bc4 mk1 gr1 bp1 vs1'),
  V('p132d', 'P132', '赤銀横桟・屋根行灯の絵箱', 'ch1 pt2 lv9 ac4 gr1 fg1 an1 ba1 bp2 vs1 mk1'),
  V('p132e', 'P132', '薄緑銀レトロ・赤線のアルミ箱', 'ch4 cab4 pt15 lv10 ac6 an4 gr1 hd1 bp1 vs3'),
  V('p132f', 'P132', '墨色の丸太トレーラ', 'ch8 pt22 cg24 ld4 gr1 bp1 mr1'),
  V('p132g', 'P132', '黒ハイルーフ赤帯の銀ウイング', 'ch1 cab1 pt1 lv2 ac2 gr2 bp2 vs5'),
  V('p132h', 'P132', '濃緑のシンプルな単ヘッド', 'ch9 cg20 pt13 gr1 bp1 mr1'),
  V('p133a', 'P133', 'クリームの小型クレーン平', 'ch5 pt24 cg16 bp5 mr1'),
  V('p133b', 'P133', '濃青銀のロングダンプ', 'ch0 pt26 lv9 ac4 cg11 gr2 bp3 vs1'),
  V('p133c', 'P133', '深緑白・縦角目のウイング', 'ch1 pt13 lv6 ac0 hd2 gr1 bp1 vs1'),
  V('p133d', 'P133', '白の高あおりダンプ・青側灯', 'ch1 pt0 cg11 bc1 mk7 gr1 bp1 fg2'),
  V('p133e', 'P133', '白黒顔のシート掛けトレーラ', 'ch7 pt0 lv8 cg7 gr3 bp1'),
  V('p133f', 'P133', '赤キャブ・赤角行灯の白箱', 'ch1 pt2 an5 bc1 gr1 bp1 vs1'),
  V('p134a', 'P134', '緑3軸・緑幌で高く包む', 'ch1 pt12 fr3 cg8 bc6 un3 gr1 bp2 vs1'),
  V('p134b', 'P134', '黒銀箱の角バンパー', 'ch1 pt1 bc4 bp2 gr2 vs1'),
  V('p134c', 'P134', 'ワインのダンプ・黄色い前立て行灯', 'ch1 pt18 cg11 fr5 gr2 bp2 vs1'),
  V('p134d', 'P134', '白銀2軸の縞鋼板積載車', 'ch2 pt0 lv9 ac4 cg18 ld1 bp1'),
  V('p134e', 'P134', '濃青3軸のダンプ', 'ch1 pt26 cg11 gr1 bp1'),
  V('p134f', 'P134', '濃紺レトロの重機積載車', 'ch4 cab4 pt7 un1 an4 cg18 ld3 gr1 hd1 bp1'),
  V('p134g', 'P134', '銀に赤の斜線の3軸ウイング', 'ch1 pt25 lv12 ac2 gr2 bp2 vs1'),
  V('p134h', 'P134', '白紅4軸の大型冷蔵箱', 'ch0 pt0 lv2 ac2 cg2 bc1 gr1 bp2 vs1'),
  // ---- 特集後半 ----
  V('p136', 'P136', '白水色の欧州単ヘッド・グリルガード', 'ch9 cg20 cab2 pt0 lv3 ac1 vs3 an7 bp8 hd1 fr7 un4 re4 mf2 gr4', { star: true }),
  V('p138', 'P138', '赤白の欧州ハイルーフトレーラ', 'ch8 cab3 pt2 lv3 ac0 rf2 hd1 gr4 bp7 bc1'),
  V('p139', 'P139', '墨に緑縁のヘッド', 'ch9 cg20 pt22 lv2 ac6 gr2 bp2 vs1'),
  V('p140', 'P140', '銀3軸の白波絵箱・大型行灯', 'ch1 pt25 ba6 an2 bp3 vs2 mk2 sb2 re2 wh1 cr1'),
  V('p144', 'P144', '黒一色のハイルーフ冷蔵ウイング', 'ch1 cab1 pt1 gr6 hd3 vs5 rf7 sb7 cg4 bc2 rz2', { star: true }),
  V('p146a', 'P146', '黒小型の黒平・星形泥除け', 'ch5 pt1 cg5 bc2 an4 un1 re9 mf3 bp1'),
  V('p146b', 'P146', '黒銀の積載車と軽バン', 'ch1 pt1 lv9 ac4 cg18 ld1 vs4 hn2 bp2'),
  V('p146c', 'P146', '黒3軸ダンプ・黒スカート', 'ch1 pt1 cg11 bc2 ld5 sb5 bp1 gr2'),
  V('p147a', 'P147', '赤い中型・下側だけの絵', 'ch4 pt2 ba7 bp1 vs1'),
  V('p147b', 'P147', '赤い中型・小ぶりの行灯', 'ch4 pt2 bc1 an1 rf7 bp1 vs1'),
  V('p147c', 'P147', 'ワイン黒の低床冷凍箱', 'ch3 pt18 lv8 cg2 bc11 rz3 vs1 bp1'),
  V('p147d', 'P147', '白黒小型の積載車とクーペ', 'ch5 pt0 lv8 ac0 cg18 ld2 vs3 bp1'),
  V('p148a', 'P148', '白い3軸ミキサー（青帯）', 'ch1 pt0 lv2 ac9 cg19 gr1 bp1 mr1'),
  V('p148b', 'P148', '白い3軸ミキサー（赤斜線）', 'ch1 pt0 lv4 ac2 cg19 gr2 bp1 mr1'),
  V('p149', 'P149', '白橙の小型配送箱', 'ch5 pt0 lv2 ac8 cg21 mr1'),
];

export const presetById = (id) => PRESETS.find((p) => p.id === id);
export const presetConfig = (p) => ({ ...DEFAULT_CONFIG, ...p.cfg });
// 見本に実際に載っている荷台（ヘッド単体は「荷台なし」）と、車格・荷台の説明
const presetCargo = (p) => (isHeadOnly(p.cfg) ? 20 : p.cfg.cargo || 0);
export function presetSpec(p) {
  const ch = CHASSIS[p.cfg.chassis || 0];
  return isHeadOnly(p.cfg) ? `${ch.name}単体（荷台なし）` : `${ch.name}・${CARGO_TYPES[presetCargo(p)].name}`;
}

// 見本の絞り込み（スマホで探しやすいよう、車格と荷台で分ける）
export const PRESET_FILTERS = [
  { key: 'all', name: 'すべて', test: () => true },
  { key: 'star', name: '表紙・特集', test: (p) => !!p.star },
  { key: 'big', name: '大型', test: (p) => [0, 1, 2, 3].includes(p.cfg.chassis || 0) },
  { key: 'mid', name: '中型・小型・軽', test: (p) => [4, 5, 6].includes(p.cfg.chassis || 0) },
  { key: 'trailer', name: 'トレーラ・ヘッド', test: (p) => (p.cfg.chassis || 0) >= 7 },
  { key: 'box', name: '箱・ウイング', test: (p) => [0, 1, 2, 3, 4, 14, 21, 25].includes(presetCargo(p)) },
  { key: 'flat', name: '平・幌・ダンプ', test: (p) => [5, 6, 7, 8, 9, 10, 11, 15, 22, 23].includes(presetCargo(p)) },
  { key: 'special', name: '特装', test: (p) => [12, 13, 16, 17, 18, 19, 24].includes(presetCargo(p)) },
];

// ライバルの車：1周目は7人それぞれ決まった見本、2周目以降はほかの見本を順に巡る。
// 同じ周回・同じ区間なら必ず同じ車になるので、紹介・本番・再戦が一致する。
export const RIVAL_FIRST = ['p9', 'p131a', 'p20b', 'p140', 'p21', 'p28b', 'cover'];
export function rivalPresetId(rival, lap = 1) {
  if (lap <= 1) return RIVAL_FIRST[rival] || RIVAL_FIRST[0];
  const pool = PRESETS.filter((p) => !RIVAL_FIRST.includes(p.id));
  // 頁順に偏らないよう、周回ごとに飛び石で巡る（刻みは見本数と互いに素）
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let step = 37;
  while (gcd(step, pool.length) !== 1) step++;
  const n = (lap - 2) * RIVAL_FIRST.length + rival;
  return pool[(n * step) % pool.length].id;
}
export function rivalWithPreset(def, rival, lap = 1) {
  if (!def) return def;
  const preset = presetById(rivalPresetId(rival, lap));
  return { ...def, config: presetConfig(preset), preset };
}

// 誌面で見た車のうち、専用の見本を作らず部品の組み合わせで寄せたもの・個別には再現していないもの
export const COVERAGE_NOTES = {
  approx: [
    { page: 'P135', what: '夜の緑・青紫・緑の3台（屋号は3台とも桃色）', how: '個体が特定できないため、桃色の屋号行灯・緑の光・各色の組み合わせで寄せられる' },
    { page: 'P78–85', what: '集合写真の遠景の車', how: '個体が同定できないため、見本の部品を組み替えて寄せる' },
  ],
  none: [
    { what: '誌面の写真・手描きの絵・ロゴ・屋号・実在のナンバー', why: '権利と独自性のため複製しない（絵と屋号は独自の図案）' },
    { what: '模造品・絵だけの車・広告の表紙・見切れた車・黄色いバス・二輪', why: '実車の台数に数えない' },
  ],
};
