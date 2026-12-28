// すべてオリジナルの設定・人物・台詞です。

export const CLOCK_SCALE = 30; // 実時間1秒 = ゲーム内30秒
export const PERIOD_NAMES = { day: '昼', dusk: '夕方', night: '夜' };
export function departurePeriod(start) {
  if (start >= 6 * 60 && start < 16 * 60) return 'day';
  if (start >= 16 * 60 && start < 19 * 60) return 'dusk';
  return 'night';
}

export const PAINTS = [
  { name: '純白', color: 0xf0f0ec, metal: 0.25 },
  { name: '漆黒', color: 0x08090c, metal: 0.4 },
  { name: '紅', color: 0x8c0c10, metal: 0.35 },
  { name: '群青', color: 0x0f2a66, metal: 0.4 },
  { name: '金', color: 0xb08a2c, metal: 0.85 },
  { name: 'パールピンク', color: 0xe2b4c4, metal: 0.3 },
  { name: '葡萄', color: 0x1c0714, metal: 0.45 },
];

export const PARTS = [
  {
    key: 'bumper', name: 'バンパー', options: [
      { name: '純正バンパー', price: 0, deco: 0 },
      { name: 'ステンレス角バンパー', price: 120000, deco: 10, desc: '低い鏡面の角型。段と小さな袖、マーカー6灯' },
      { name: '大型角バンパー', price: 280000, deco: 22, desc: '袖を立ち上げた厚い角型。額・埋め込み角灯・弾丸ランプ' },
      { name: 'ロングバンパー', price: 520000, deco: 38, desc: '前へ突き出す角型。角の縦長灯と流れる琥珀灯' },
    ],
  },
  {
    key: 'sideBumper', name: 'サイドバンパー', options: [
      { name: '純正サイドガード', price: 0, deco: 0 },
      { name: 'ステンレスサイドバンパー', price: 160000, deco: 12, desc: '低い鏡面板に横長の発光窓と桃色のアーチ' },
      { name: '二段ウロコサイドバンパー', price: 300000, deco: 22, desc: 'ウロコ張りの背高。発光窓と七色2段' },
    ],
  },
  {
    key: 'visor', name: 'サンバイザー', options: [
      { name: 'なし', price: 0, deco: 0 },
      { name: 'ステンレス平バイザー', price: 60000, deco: 6, desc: '窓の上へ飛び出す平らな庇。マーカー6灯' },
      { name: '二段平バイザー', price: 150000, deco: 15, desc: '角形ラッパ灯8連と灯列12灯' },
    ],
  },
  {
    key: 'andon', name: '行灯', options: [
      { name: 'なし', price: 0, deco: 0 },
      { name: '小型行灯', price: 80000, deco: 8, desc: '屋根に屋号を灯す' },
      { name: '大型シートキャリア', price: 200000, deco: 18, desc: '角灯6段を前と左右へ回し、屋号の行灯とトラス枠' },
    ],
  },
  {
    key: 'torii', name: '鳥居', options: [
      { name: 'なし', price: 0, deco: 0 },
      { name: 'ステンレス鳥居', price: 150000, deco: 12, desc: '箱の前端に立つ鏡面の門' },
      { name: '電飾鳥居', price: 320000, deco: 24, desc: '緑白の縦行灯と笠木の灯列' },
    ],
  },
  {
    key: 'markers', name: 'マーカーランプ', options: [
      { name: 'なし', price: 0, deco: 0 },
      { name: 'アンバー一列', price: 50000, deco: 8, desc: '箱の下に琥珀色の列' },
      { name: '七色二列', price: 140000, deco: 18, desc: '七色を色の帯でそろえ、顔のグリルも灯る' },
      { name: '流れるマーカー', price: 300000, deco: 30, desc: '光が流れ、箱の縁を緑白で縁取る' },
    ],
  },
  {
    key: 'boxArt', name: '箱絵', options: [
      { name: 'アルミ無地', price: 0, deco: 0 },
      { name: '富士と大波', price: 250000, deco: 25, desc: '手描き風の大絵。左右と後ろで構図が違う' },
      { name: '夜桜吹雪', price: 320000, deco: 30, desc: '手描き風の大絵。左右と後ろで構図が違う' },
      { name: '紅蓮の炎', price: 380000, deco: 32, desc: '手描き風の大絵。左右と後ろで構図が違う' },
      { name: '鏡面ステンレス', price: 600000, deco: 45, desc: '箱全体が鏡になる' },
    ],
  },
  {
    key: 'horn', name: 'ホーン', options: [
      { name: '純正ホーン', price: 0, deco: 0 },
      { name: 'ヤンキーホーン3連', price: 90000, deco: 6, desc: 'Gキーで節を鳴らす' },
      { name: 'ヤンキーホーン5連', price: 180000, deco: 12, desc: '長い節を高らかに' },
    ],
  },
  {
    key: 'stack', name: '煙突マフラー', options: [
      { name: '純正マフラー', price: 0, deco: 0 },
      { name: '煙突マフラー（片側）', price: 70000, deco: 6, desc: 'キャブ脇に立つメッキ煙突' },
      { name: '煙突マフラー（左右）', price: 130000, deco: 12, desc: '左右2本出し' },
    ],
  },
  {
    key: 'interior', name: '内装', options: [
      { name: '純正', price: 0, deco: 0 },
      { name: '金華山カーテンとシャンデリア', price: 120000, deco: 12 },
    ],
  },
  {
    key: 'chrome', name: 'メッキ・ウロコ', options: [
      { name: 'なし', price: 0, deco: 0 },
      { name: 'メッキホイールとウロコパネル', price: 180000, deco: 16 },
    ],
  },
  {
    key: 'rear', name: 'リア', options: [
      { name: '純正テール', price: 0, deco: 0 },
      { name: '丸テール8連', price: 60000, deco: 6, desc: '横一線に並ぶ丸テール' },
      { name: 'リア電飾フル', price: 160000, deco: 15, desc: '後部行灯・灯列と鏡面の角枠' },
    ],
  },
  {
    key: 'mudflap', name: '泥除け', options: [
      { name: '純正', price: 0, deco: 0 },
      { name: 'ロング泥除け', price: 30000, deco: 4, desc: '屋号入り' },
    ],
  },
  {
    key: 'paint', name: 'キャブ塗装', options: PAINTS.map((p, i) => ({
      name: p.name, price: i === 0 ? 0 : i === 4 ? 200000 : i === 6 ? 150000 : 100000, deco: i === 0 ? 0 : i === 4 ? 10 : i === 6 ? 8 : 5,
    })),
  },
];

export function decoScore(cfg) {
  let s = 0;
  for (const p of PARTS) s += p.options[cfg[p.key] || 0].deco;
  return s;
}

export const DEFAULT_CONFIG = {
  bumper: 0, sideBumper: 0, visor: 0, andon: 0, torii: 0, markers: 0, boxArt: 0, horn: 0, stack: 0,
  interior: 0, chrome: 0, rear: 0, mudflap: 0, paint: 0,
};

export const CARGO = [
  { name: '鮮魚', mass: 8000, fragile: 0.6, rush: 1.22, pay: 1.25, note: '鮮度が命。とにかく急げ' },
  { name: '精密機器', mass: 4000, fragile: 1.7, rush: 0.95, pay: 1.2, note: '衝撃厳禁。急ハンドル・急ブレーキに注意' },
  { name: '鋼材', mass: 14000, fragile: 0.15, rush: 0.85, pay: 1.0, note: '重い。登り坂とカーブの横転に注意' },
  { name: '青果', mass: 9000, fragile: 0.7, rush: 1.05, pay: 1.0, note: '朝の市場に間に合わせたい' },
  { name: 'ビール瓶', mass: 11000, fragile: 1.3, rush: 0.95, pay: 1.18, note: '重くて割れ物。腕の見せどころ' },
  { name: '引越し荷物', mass: 5000, fragile: 0.9, rush: 0.9, pay: 0.92, note: 'お客さんの大事な家財' },
  { name: '生花', mass: 2500, fragile: 1.0, rush: 1.18, pay: 1.05, note: '萎れる前に届けよう' },
  { name: '古紙', mass: 10000, fragile: 0.05, rush: 0.8, pay: 0.75, note: '気楽な荷。安いが楽' },
];

export const RIVALS = [
  {
    name: '疾風の銀次', truck: '銀河丸', speed: 0.94,
    config: { paint: 1, bumper: 1, visor: 1, andon: 1, markers: 1, boxArt: 0, chrome: 0, rear: 1, mudflap: 1, interior: 0, horn: 1, stack: 1 },
    andonText: '銀河丸',
    lines: {
      start: 'こちら銀河丸の銀次。新入りか？ 盛岡まで、お先に失礼するぜ。どうぞ。',
      pass: '遅ぇ遅ぇ！ アクセル踏んでんのか？',
      passed: 'ほう、やるじゃねえか…だが峠はこれからだ。',
      win: 'まだまだ青いな。出直してきな。',
      lose: '負けたよ。あんたの走り、なかなか様になってたぜ。',
    },
  },
  {
    name: '鬼瓦の権蔵', truck: '権現丸', speed: 0.97,
    config: { paint: 3, bumper: 2, visor: 1, andon: 1, markers: 2, boxArt: 1, chrome: 0, rear: 1, mudflap: 1, interior: 0, horn: 1, sideBumper: 1, torii: 1, stack: 2 },
    andonText: '権現丸',
    lines: {
      start: '権現丸の権蔵だ。銀次を抜いた若造ってのはお前か。仙台までは俺の庭よ。',
      pass: 'どけどけぇ！ 権現丸のお通りだ！',
      passed: 'ぬうっ…！ 図体の割に速えじゃねえか。',
      win: 'ガハハ！ 庭先で負けるわけにはいかねえのよ。',
      lose: '参った！ 今度一杯おごらせてくれ。',
    },
  },
  {
    name: '夜叉の美咲', truck: '紅蓮丸', speed: 1.0,
    config: { paint: 2, bumper: 2, visor: 2, andon: 2, markers: 2, boxArt: 3, chrome: 1, rear: 2, mudflap: 1, interior: 1, horn: 1, sideBumper: 1, torii: 2, stack: 2 },
    andonText: '紅蓮丸',
    lines: {
      start: '紅蓮丸の美咲よ。雨の夜は視界が悪いわ。せいぜい後ろでついてきなさい。',
      pass: 'お先に。ミラー越しの景色も悪くないでしょ？',
      passed: '…へえ。ちょっとは見直したわ。',
      win: '東京の灯りは、まだあなたには早いわね。',
      lose: 'ふふ、完敗。あなたの電飾、雨の中でも綺麗だったわ。',
    },
  },
  {
    name: '赤富士の哲', truck: '富嶽丸', speed: 1.02,
    config: { paint: 0, bumper: 2, visor: 2, andon: 2, markers: 2, boxArt: 1, chrome: 1, rear: 1, mudflap: 1, interior: 1, horn: 2, sideBumper: 2, torii: 1, stack: 2 },
    andonText: '富嶽丸',
    lines: {
      start: '富嶽丸の哲だ。この先の峠は荷を積んで攻めるもんじゃねえ。肝に銘じとけ。',
      pass: '峠は腕じゃねえ、ブレーキの使い方よ。',
      passed: '排気ブレーキの使い方、わかってるじゃねえか。',
      win: '焦りは禁物だ。名古屋の飯でも食って休みな。',
      lose: '若いのにいい腕だ。富士の神さんも見てたろうよ。',
    },
  },
  {
    name: '雷神の剛', truck: '雷電号', speed: 1.04,
    config: { paint: 4, bumper: 3, visor: 2, andon: 2, markers: 3, boxArt: 0, chrome: 1, rear: 2, mudflap: 1, interior: 1, horn: 2, sideBumper: 2, torii: 2, stack: 2 },
    andonText: '雷電号',
    lines: {
      start: '雷電号の剛！ 雨の峠で勝負といこうや！ 遠慮はいらねえぜ！',
      pass: 'ゴロゴロピシャーン！ 雷電号の雷だぁ！',
      passed: 'うおっ、雨でもその速さかよ！',
      win: '雷は落ちる場所を選ばねえのさ！',
      lose: 'くぅ～っ！ 完敗だ、兄弟！',
    },
  },
  {
    name: '瀬戸の弁天', truck: '弁天丸', speed: 1.05,
    config: { paint: 5, bumper: 3, visor: 2, andon: 2, markers: 3, boxArt: 2, chrome: 1, rear: 2, mudflap: 1, interior: 1, horn: 2, sideBumper: 2, torii: 2, stack: 1 },
    andonText: '弁天丸',
    lines: {
      start: '弁天丸よ。瀬戸内の夜は穏やかだけど、私の走りは荒れるわよ。',
      pass: '潮の流れには逆らえないのよ。',
      passed: 'あら…波に乗ってるわね、あなた。',
      win: '海は広いの。また挑みにいらっしゃい。',
      lose: '見事な航海だったわ。博多で龍王が待ってる。気をつけて。',
    },
  },
  {
    name: '玄界灘の龍王', truck: '龍王丸', speed: 1.08,
    config: { paint: 1, bumper: 3, visor: 2, andon: 2, markers: 3, boxArt: 4, chrome: 1, rear: 2, mudflap: 1, interior: 1, horn: 2, sideBumper: 2, torii: 2, stack: 2 },
    andonText: '龍王丸',
    lines: {
      start: '…龍王丸だ。北から下ってきた電飾の噂、聞いている。博多まで、見せてもらおう。',
      pass: '街道は甘くない。',
      passed: '…面白い。',
      win: '伝説を名乗るには、まだ早い。',
      lose: '見事だ。今日からこの街道は、お前のものだ。',
    },
  },
];

// 区間定義（長さはメートル）
export const STAGES = [
  {
    from: '青森', to: '盛岡', road: '国道4号', realKm: 180, start: 10 * 60 + 30, weather: 'clear', seed: 1101, rival: 0,
    zones: [['town', 600], ['rural', 1300], ['mountain', 900], ['tunnel', 450], ['mountain', 900], ['rural', 1000], ['town', 500]],
    towns: ['浅虫', '野辺地', '十和田', '三戸', '二戸', '盛岡'],
    story: '亡き親方から譲り受けた一台のトラック。名前は「{name}」。\n北の港町から、伝説への旅が始まる。',
  },
  {
    from: '盛岡', to: '仙台', road: '国道4号', realKm: 185, start: 16 * 60 + 30, weather: 'clear', seed: 2203, rival: 1,
    zones: [['town', 500], ['bypass', 1600], ['rural', 1200], ['bridge', 380], ['rural', 1200], ['bypass', 1200], ['town', 500]],
    towns: ['花巻', '北上', '水沢', '一関', '古川', '仙台'],
    story: '盛岡で積み荷を替え、南へ。\n無線の向こうで、太い声が笑っている。',
  },
  {
    from: '仙台', to: '東京', road: '国道4号', realKm: 350, start: 21 * 60, weather: 'rain', seed: 3307, rival: 2,
    zones: [['town', 600], ['bypass', 1800], ['rural', 1100], ['bridge', 420], ['bypass', 1500], ['rural', 800], ['town', 800]],
    towns: ['白石', '福島', '郡山', '宇都宮', '古河', '東京'],
    story: '冷たい雨が路面を濡らす。\nワイパーの向こうに、紅い電飾がにじんで見えた。',
  },
  {
    from: '東京', to: '名古屋', road: '国道1号', realKm: 350, start: 12 * 60, weather: 'clear', seed: 4409, rival: 3,
    zones: [['town', 600], ['coast', 1400], ['mountain', 1100], ['tunnel', 420], ['mountain', 900], ['coast', 1100], ['bypass', 1000], ['town', 500]],
    towns: ['横浜', '小田原', '箱根', '沼津', '静岡', '浜松', '名古屋'],
    story: '海沿いを抜け、険しい峠へ。\n重い荷を積んで下る坂は、ブレーキとの勝負だ。',
  },
  {
    from: '名古屋', to: '大阪', road: '国道1号', realKm: 190, start: 16 * 60, weather: 'rain', seed: 5511, rival: 4,
    zones: [['town', 500], ['rural', 1000], ['mountain', 1300], ['tunnel', 600], ['mountain', 900], ['bypass', 1300], ['town', 600]],
    towns: ['四日市', '亀山', '鈴鹿峠', '草津', '京都', '大阪'],
    story: '雨の峠に、雷のような排気音が響く。\n濡れた路面ではタイヤも頼りない。',
  },
  {
    from: '大阪', to: '広島', road: '国道2号', realKm: 330, start: 21 * 60 + 30, weather: 'clear', seed: 6613, rival: 5,
    zones: [['town', 600], ['bypass', 1500], ['coast', 1600], ['bridge', 420], ['coast', 1200], ['rural', 900], ['town', 500]],
    towns: ['神戸', '姫路', '岡山', '倉敷', '福山', '広島'],
    story: '瀬戸内の穏やかな海。月明かりが波に揺れる。\n街道の噂は、もう西の果てまで届いている。',
  },
  {
    from: '広島', to: '博多', road: '国道2号・3号', realKm: 280, start: 22 * 60, weather: 'clear', seed: 7717, rival: 6,
    zones: [['town', 500], ['coast', 1400], ['mountain', 1000], ['tunnel', 700], ['coast', 1200], ['bypass', 1300], ['town', 700]],
    towns: ['岩国', '徳山', '下関', '小倉', '博多'],
    story: '最後の便。海峡の向こうに、龍が待つ。\n親方、見ていてくれ。',
  },
];

export const TITLES = [
  { fame: 0, name: '駆け出し' },
  { fame: 40, name: '一人前' },
  { fame: 100, name: '街道の顔' },
  { fame: 180, name: '電飾の星' },
  { fame: 260, name: '街道の伝説' },
];

export function titleFor(fame) {
  let t = TITLES[0].name;
  for (const x of TITLES) if (fame >= x.fame) t = x.name;
  return t;
}
