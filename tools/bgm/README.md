# BGM「街道ロック」の制作スクリプト

`audio/kaido-rock.mp3` はこのフォルダーのスクリプトで一から作ったオリジナル曲です（既存曲・サンプル素材は不使用）。

- 曲：`score.py`（Aマイナー、150 BPM、シャッフル。イントロ → 本編 A1/A2/B/サビ×2/ギターソロ/ブラス・ブレイク/大サビ → ターンアラウンド）
- 音源：`synth.py`（物理モデルのギター・ベース、加算合成のブラス、ドラム、オルガン、ストリングス）
- 録音：`render.py`（パートごとに `stems/` へ書き出し。ギターとベースは AmpliTube 5 のアンプ／キャビネットを通す）
- ミックス：`mix.py`（バス処理、リバーブ、区間ごとのフェーダー、マスタリング、ループ継ぎ目の検査、`out/kaido-rock.mp3`）

## 作り直す手順（Windows）

必要なもの：Python 3.12、AmpliTube 5（VST3、付属プリセット Mini Plexy / Warm Crunch / Rock Bass）

```
python -m venv .venv
.venv\Scripts\pip install -r requirements.txt
.venv\Scripts\python render.py
.venv\Scripts\python mix.py
copy out\kaido-rock.mp3 ..\..\audio\kaido-rock.mp3
```

ループ位置は `mix.py` の `LOOP_START`（9.6 秒）と `LOOP_END`（108.8 秒）です。変えたときは `src/radio.js` の `song.loopStart` / `song.loopEnd` も合わせてください。イントロ後とループ末尾の直前2小節・直後1秒は同じ演奏なので、MP3 の先頭遅延があってもつなぎ目は変わりません。
