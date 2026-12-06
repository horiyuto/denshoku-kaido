# 電飾街道

初代PS『爆走デコトラ伝説 ～男一匹夢街道～』の遊び方を参考にした、オリジナルのデコトラ街道レースです。

**遊ぶ：https://horiyuto.github.io/denshoku-kaido/**

PC・スマホのブラウザーで開くだけで遊べます。スマホは横向きがおすすめです。セーブは端末のブラウザーに保存されます。

## 操作

| 操作 | PC | スマホ |
|---|---|---|
| 車線変更 | ← → を2回（1回目でウインカー） | ◀ ▶ を2回 |
| 合図の取り消し | 反対側を1回 | 反対側を1回 |
| ブレーキ | ↓ / S | ブレーキ |
| ホーン（前の車に加速を促す） | H | ホーン |
| 外線マイク（車線を譲ってもらう） | B | 外線マイク |
| ポーズ | Esc / P | Ⅱ |

街道勝負はアクセル自動です。ポーズ画面から手動アクセルに切り替えられます。

## 開発

```
npm install
npm test
node build.mjs
```

`dist/dekotora.html` が単一ファイルのゲームです。`main` に push すると GitHub Actions がテスト・ビルドして GitHub Pages に公開します。

使用ライブラリ：[three.js](https://github.com/mrdoob/three.js)（MIT License）
