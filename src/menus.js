import { PARTS, CARGO, STAGES, PERIOD_NAMES, departurePeriod, decoScore, titleFor } from './data.js';
import { yen, fmtClock } from './hud.js';
import { YEN_PER_BP, formatBP, cargoLamps, SPLITS, SPLIT_BP } from './battle.js';
import { DEFAULT_RADIO, RADIO_TRACKS } from './radio.js';
import { tryOnInfo, presetTryOn, stepOption, freeArea } from './tryon.js';
import { PRESETS, PRESET_FILTERS, presetById } from './presets.js';
import { CHASSIS, CARGO_TYPES } from './vehicleSpec.js';

const h = (tag, cls, parent, html) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  if (parent) parent.appendChild(e);
  return e;
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const stars = (n, max = 5) => '★'.repeat(n) + '☆'.repeat(max - n);
const departure = (stage) => `${PERIOD_NAMES[departurePeriod(stage.start)]}・${fmtClock(stage.start)}発`;

export class Menus {
  constructor(root, sfx) {
    this.root = root;
    this.sfx = sfx || (() => {});
    this.cur = null;
  }

  _screen(cls) {
    this.hide();
    const s = h('div', 'screen ' + cls, this.root);
    this.cur = s;
    this.root.style.display = 'block';
    return s;
  }

  hide() {
    if (this.cur) this.cur.remove();
    this.cur = null;
    this.root.style.display = 'none';
    if (this._key) { window.removeEventListener('keydown', this._key); this._key = null; }
    if (this._off) { this._off(); this._off = null; }
  }

  _onKey(fn) {
    if (this._key) window.removeEventListener('keydown', this._key);
    this._key = (e) => fn(e);
    window.addEventListener('keydown', this._key);
  }

  _btn(parent, label, fn, cls = '') {
    const b = h('button', 'btn ' + cls, parent, label);
    b.addEventListener('click', (e) => { e.stopPropagation(); this.sfx('ui'); fn(); });
    return b;
  }

  // ---- タイトル ----
  title({ hasSave, saveInfo, defaultName, radio, muted }, { onNew, onContinue, onPreview }) {
    const s = this._screen('title');
    const box = h('div', 'title-box', s);
    h('div', 'title-sub', box, '― 列島の高速を駆ける一対一の街道勝負 ―');
    h('h1', 'title-logo', box, '電飾街道<span>夜を往く鋼の灯</span>');
    const form = h('div', 'title-form', box);
    h('label', '', form, '愛車の名前');
    const inp = h('input', 'name-input', form);
    inp.maxLength = 6; inp.value = defaultName; inp.placeholder = '北斗丸';
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    const row = h('div', 'title-btns', box);
    const start = () => onNew((inp.value || '北斗丸').trim().slice(0, 6) || '北斗丸');
    this._btn(row, 'はじめから', start, 'primary');
    if (hasSave) {
      const b = this._btn(row, 'つづきから', onContinue);
      h('div', 'save-info', b, esc(saveInfo));
    }
    const sound = h('div', 'title-audio', box);
    const song = RADIO_TRACKS[radio === 'off' ? DEFAULT_RADIO : radio].label;
    let preview = false;
    const audition = this._btn(sound, `♪ ${song}を試聴`, () => {
      preview = !preview;
      onPreview(preview);
      audition.textContent = preview ? '■ 試聴を止める' : `♪ ${song}を試聴`;
      audition.setAttribute('aria-pressed', String(preview));
    });
    audition.disabled = muted;
    audition.setAttribute('aria-pressed', 'false');
    h('small', '', sound, muted ? '消音中。走行中のポーズ画面で音量を変更できます。' :
      '走行中は「ラジオ」または M キーで選曲・OFF。音量はポーズ画面で。');
    const help = h('details', 'title-help', box);
    h('summary', '', help, '操作ガイド');
    h('div', '', help,
      '<b>街道勝負</b>　自動アクセル。ブレーキを離すと再加速。左右は1回で合図、同じ方向をもう1回で車線変更。逆方向で取り消し。<br>' +
      'ホーンは前の一般車に加速を促し、外線マイクは車線を譲るよう呼びかけます。無視する車もいます。<br>' +
      '<span class="touch-help">両手で同時に操作できます。横向きがおすすめ。Ⅱ で一時停止・設定。</span>' +
      '<span class="desktop-help">↑ 加速　↓ ブレーキ　H ホーン　B 外線マイク　C 視点　Esc ポーズ・設定　K ハンドル　V ミラー　M ラジオ<br>' +
      'パッド：十字キーで車線、左ボタンでブレーキ、右肩でホーン、右トリガーで外線マイク。</span>');
    h('div', 'title-note', s, 'この作品は往年のトラック・ゲームへのオマージュとして制作したオリジナル作品です。登場する人物・団体・楽曲はすべて架空のものです。');
    if (matchMedia('(hover: hover) and (pointer: fine)').matches) setTimeout(() => inp.focus(), 50);
    this._onKey((e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') start(); });
  }

  // ---- 物語 ----
  story(stageIdx, name, st, onDone) {
    const s = this._screen('story');
    h('div', 'story-stage', s, `第${stageIdx + 1}${st.classic ? '戦' : '便'}`);
    h('div', 'story-route', s, `${st.from} → ${st.to}`);
    h('div', 'story-road', s, `${st.road}　約${st.realKm}km　${st.weather === 'rain' ? '雨' : '晴れ'}　${departure(st)}`);
    const txt = h('div', 'story-text', s);
    const full = st.story.replace('{name}', name);
    let i = 0;
    const tm = setInterval(() => {
      i++;
      txt.innerHTML = esc(full.slice(0, i)).replace(/\n/g, '<br>');
      if (i >= full.length) clearInterval(tm);
    }, 55);
    const hint = h('div', 'story-hint', s, 'タップ / クリック / Enter で進む');
    const go = () => {
      if (i < full.length) { i = full.length - 1; return; }
      clearInterval(tm); onDone();
    };
    s.addEventListener('click', go);
    this._onKey((e) => { if (e.key === 'Enter' || e.key === ' ') go(); });
    void hint;
  }

  // ---- ガレージ ----
  garage(state, { onPreview, onTry, onHonk, onArea, onBuy, onBuySet, onEquip, onDepart, onMode, onRepair, onSave, onTitle }) {
    const s = this._screen('garage');
    const panel = h('div', 'garage-panel', s);
    const head = h('div', 'garage-head', panel);
    const tabs = h('div', 'garage-tabs', panel);
    const list = h('div', 'garage-list', panel);
    const foot = h('div', 'garage-foot', panel);
    const card = h('section', 'tryon', s);
    card.setAttribute('aria-label', '部品の試着');
    card.hidden = true;
    const info = h('div', 'garage-info', s);
    const classic = state.settings.classic;
    const price = classic ? (v) => formatBP(Math.floor(v / YEN_PER_BP)) : yen;
    // 見本（誌面の実車を手本にした完成車）を先頭に、部品は系統ごとにまとめる
    const groups = ['見本', ...new Set(PARTS.map((p) => p.group))];
    const partsOf = (g) => PARTS.filter((p) => p.group === g);
    let group = groups[0], tab = 0, filter = 'all', trial = null, ptrial = null;
    const shown = () => PRESETS.filter((PRESET_FILTERS.find((f) => f.key === filter) || PRESET_FILTERS[0]).test);
    const curPart = () => partsOf(group)[tab];
    const area = () => onArea(freeArea(innerWidth, innerHeight, (trial || ptrial ? card : panel).getBoundingClientRect()));
    const spec = (p) => `${CHASSIS[p.cfg.chassis || 0].name}・${CARGO_TYPES[p.cfg.cargo || 0].name}`;
    const rerender = () => {
      const deco = decoScore(state.config);
      head.innerHTML = `<div class="g-title">ガレージ・${classic ? '街道勝負' : '配送'}</div>
        <div class="g-money">${price(state.money)}</div>
        <div class="g-stats">電飾度 <b>${deco}</b>　名声 <b>${state.fame}</b>　称号「${titleFor(state.fame)}」</div>`;
      tabs.innerHTML = '';
      const gr = h('div', 'tab-row groups', tabs);
      groups.forEach((g) => {
        const t = h('div', 'tab grp' + (g === group ? ' on' : ''), gr, g);
        t.addEventListener('click', () => { group = g; tab = 0; this.sfx('ui'); rerender(); list.scrollTop = 0; });
      });
      if (group !== '見本') {
        const pr = h('div', 'tab-row', tabs);
        partsOf(group).forEach((p, i) => {
          const t = h('div', 'tab' + (i === tab ? ' on' : ''), pr, p.name);
          t.addEventListener('click', () => { tab = i; this.sfx('ui'); rerender(); });
        });
      }
      list.innerHTML = '';
      if (group === '見本') renderPresets();
      else renderParts();
      foot.innerHTML = '';
      if (!classic && state.damage > 0.5) {
        const cost = Math.round(state.damage) * 8000;
        const b = this._btn(foot, `修理 ${yen(cost)}（車体 ${Math.round(100 - state.damage)}%）`, () => { onRepair(); rerender(); });
        if (state.money < cost) b.disabled = true;
      }
      this._btn(foot, '保存', () => { onSave(); this.toast('保存しました'); });
      this._btn(foot, 'タイトルへ', onTitle);
      this._btn(foot, classic ? '配送モードへ' : '街道勝負へ', onMode);
      this._btn(foot, classic ? '対戦相手を見る ▶' : '仕事を選ぶ ▶', onDepart, 'primary');
    };
    const renderParts = () => {
      h('div', 'g-hint', list, '部品を選ぶと、買う前に愛車に付けて確かめられます（試着は無料）');
      const part = curPart();
      const owned = state.owned[part.key] || [0];
      part.options.forEach((opt, oi) => {
        const isOwned = owned.includes(oi);
        const eq = (state.config[part.key] || 0) === oi;
        const row = h('div', 'part' + (eq ? ' equipped' : ''), list);
        h('div', 'p-name', row, esc(opt.name) + (opt.desc ? `<small>${esc(opt.desc)}</small>` : ''));
        h('div', 'p-deco', row, `電飾度 +${opt.deco}` +
          (isOwned ? '' : `<span class="p-price${state.money < opt.price ? ' short' : ''}">${price(opt.price)}</span>`));
        const act = h('div', 'p-act', row);
        if (eq) h('span', 'p-tag', act, '装着中');
        else if (isOwned) this._btn(act, '装着', () => { onEquip(part.key, oi); rerender(); });
        else this._btn(act, '試着する', () => openTrial(oi), 'try');
        row.addEventListener('click', () => { this.sfx('ui'); openTrial(oi); });
        row.addEventListener('pointerenter', (e) => { if (e.pointerType === 'mouse') onPreview(part.key, oi); });
        row.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') onPreview(null); });
      });
    };
    const renderPresets = () => {
      h('div', 'g-hint', list, `誌面の実車を手本にした見本 ${PRESETS.length}台。丸ごと試着して、欲しい部品だけ選んで買えます（試着は無料）`);
      const fr = h('div', 'p-filters', list);
      PRESET_FILTERS.forEach((f) => {
        const c = h('button', 'chip' + (f.key === filter ? ' on' : ''), fr, `${esc(f.name)}<small>${PRESETS.filter(f.test).length}</small>`);
        c.addEventListener('click', (e) => { e.stopPropagation(); filter = f.key; this.sfx('ui'); rerender(); });
      });
      for (const p of shown()) {
        const t = presetTryOn(state, p.cfg);
        const row = h('div', 'part preset' + (t.rows.length ? '' : ' equipped'), list);
        h('div', 'p-name', row, `${esc(p.name)}<small>${esc(p.page)}・${esc(spec(p))}</small>`);
        h('div', 'p-deco', row, t.rows.length ? `違う部品 ${t.rows.length}点` +
          (t.price ? `<span class="p-price${t.affordable ? '' : ' short'}">全部で ${price(t.price)}</span>` : '<span class="p-price">買い足しなし</span>') : 'いまの愛車と同じ');
        const act = h('div', 'p-act', row);
        if (t.rows.length) this._btn(act, '試着する', () => openPreset(p.id), 'try');
        else h('span', 'p-tag', act, '装着中');
        row.addEventListener('click', () => { this.sfx('ui'); if (t.rows.length) openPreset(p.id); });
      }
    };

    // ---- 試着（お金もセーブも動かさない） ----
    const renderTrial = () => {
      const t = tryOnInfo(state, trial.key, trial.oi);
      const { part, option: opt } = t;
      card.innerHTML = '';
      const top = h('div', 'try-top', card);
      h('span', 'try-badge' + (trial.compare ? ' now' : ''), top, trial.compare ? 'いまの愛車を表示中' : '試着中');
      h('span', 'try-cat', top, `${esc(part.name)}　${trial.oi + 1} / ${part.options.length}`);
      const pick = h('div', 'try-pick', card);
      this._btn(pick, '◀', () => step(-1), 'try-step').setAttribute('aria-label', '前の部品');
      h('div', 'try-name', pick, esc(opt.name) + (opt.desc ? `<small>${esc(opt.desc)}</small>` : ''));
      this._btn(pick, '▶', () => step(1), 'try-step').setAttribute('aria-label', '次の部品');
      const facts = h('div', 'try-facts', card);
      const gain = t.decoGain > 0 ? `<em class="up">＋${t.decoGain}</em>` : t.decoGain < 0 ? `<em class="down">−${-t.decoGain}</em>` : '<em>変化なし</em>';
      h('div', '', facts, `<span>電飾度</span><b>${t.decoBefore} → ${t.decoAfter}</b>${gain}`);
      h('div', '', facts, t.equipped ? '<span>状態</span><b>いま装着中</b>'
        : t.owned ? '<span>状態</span><b>購入済み</b><em>無料で付け替え</em>'
        : `<span>価格</span><b>${price(opt.price)}</b>` +
          (t.affordable ? `<em>購入後 ${price(t.moneyAfter)}</em>` : `<em class="down">あと ${price(t.shortfall)}</em>`));
      const acts = h('div', 'try-acts', card);
      if (t.owned && !t.equipped) {
        this._btn(acts, 'これに付け替える', () => {
          onEquip(trial.key, trial.oi);
          closeTrial();
          this.toast(`${opt.name}に付け替えました`);
        }, 'primary');
      } else if (!t.owned) {
        const buy = this._btn(acts, `購入して装着（${price(opt.price)}）`, () => {
          if (!onBuy(trial.key, trial.oi)) return;
          closeTrial();
          this.toast(`${opt.name}を購入して装着しました`);
        }, 'primary');
        buy.disabled = !t.affordable;
      }
      const cmp = this._btn(acts, trial.compare ? '試着の見た目に戻す' : 'いまの愛車と比べる', () => {
        trial.compare = !trial.compare;
        showTrial();
      });
      cmp.setAttribute('aria-pressed', String(trial.compare));
      if (part.key === 'horn') {
        const honk = this._btn(acts, '♪ 鳴らしてみる', () => onHonk(trial.compare ? state.config.horn || 0 : trial.oi));
        if (!state.settings.volume) { honk.disabled = true; honk.textContent = '♪ 消音中'; }
      }
      this._btn(acts, '試着をやめる', closeTrial);
      h('small', 'try-note', card, '試着ではお金を使わず、セーブも変わりません。やめると元の見た目に戻ります。');
    };
    const showTrial = () => {
      onTry({ ...trial });
      renderTrial();
      area();
    };
    const openTrial = (oi) => {
      trial = { key: curPart().key, oi, compare: false };
      panel.hidden = true;
      card.hidden = false;
      showTrial();
    };
    const closeTrial = () => {
      trial = null;
      ptrial = null;
      onTry(null);
      card.hidden = true;
      panel.hidden = false;
      rerender();
      area();
    };
    const step = (dir) => {
      trial.oi = stepOption(curPart(), trial.oi, dir);
      trial.compare = false;
      showTrial();
    };

    // ---- 見本の試着：丸ごと着せてから、買う部品だけを選ぶ ----
    const renderPreset = () => {
      const all = shown(), i = Math.max(0, all.findIndex((p) => p.id === ptrial.id)), p = presetById(ptrial.id);
      const t = presetTryOn(state, p.cfg, ptrial.pick);
      card.innerHTML = '';
      const top = h('div', 'try-top', card);
      h('span', 'try-badge' + (ptrial.compare ? ' now' : ''), top, ptrial.compare ? 'いまの愛車を表示中' : '見本を試着中');
      h('span', 'try-cat', top, `見本　${i + 1} / ${all.length}`);
      const pick = h('div', 'try-pick', card);
      this._btn(pick, '◀', () => stepPreset(-1), 'try-step').setAttribute('aria-label', '前の見本');
      h('div', 'try-name', pick, `${esc(p.name)}<small>${esc(p.page)}を手本に・${esc(spec(p))}</small>`);
      this._btn(pick, '▶', () => stepPreset(1), 'try-step').setAttribute('aria-label', '次の見本');
      const facts = h('div', 'try-facts', card);
      const gain = t.decoGain > 0 ? `<em class="up">＋${t.decoGain}</em>` : t.decoGain < 0 ? `<em class="down">−${-t.decoGain}</em>` : '<em>変化なし</em>';
      h('div', '', facts, `<span>電飾度</span><b>${t.decoBefore} → ${t.decoAfter}</b>${gain}`);
      h('div', '', facts, `<span>選んだ部品</span><b>${t.chosen} / ${t.rows.length}点　${price(t.price)}</b>` +
        (t.affordable ? `<em>購入後 ${price(t.moneyAfter)}</em>` : `<em class="down">あと ${price(t.shortfall)}</em>`));
      const sel = h('div', 'try-sel', card);
      this._btn(sel, 'すべて選ぶ', () => { ptrial.pick = new Set(t.rows.map((r) => r.key)); showPreset(); });
      this._btn(sel, 'すべて外す', () => { ptrial.pick = new Set(); showPreset(); });
      const rows = h('div', 'try-parts', card);
      for (const r of t.rows) {
        const lab = h('label', 'tp' + (r.on ? ' on' : ''), rows);
        const cb = h('input', '', lab);
        cb.type = 'checkbox'; cb.checked = r.on;
        h('span', 'tp-name', lab, `${esc(r.part.name)}<b>${esc(r.option.name)}</b>`);
        h('span', 'tp-price', lab, r.owned || !r.price ? '購入済み' : price(r.price));
        cb.addEventListener('change', () => {
          this.sfx('ui');
          if (cb.checked) ptrial.pick.add(r.key); else ptrial.pick.delete(r.key);
          showPreset();
        });
      }
      if (p.miss) h('small', 'try-note', card, `部品で表せていない所：${esc(p.miss)}`);
      const acts = h('div', 'try-acts', card);
      const label = t.price ? `選んだ部品を購入して装着（${price(t.price)}）` : '選んだ部品に付け替える';
      const buy = this._btn(acts, label, () => {
        const items = t.rows.filter((r) => r.on).map((r) => ({ key: r.key, oi: r.oi }));
        if (!onBuySet(items)) return;
        closeTrial();
        this.toast(`${p.name}の部品${items.length}点を装着しました`);
      }, 'primary');
      buy.disabled = !t.chosen || !t.affordable;
      const cmp = this._btn(acts, ptrial.compare ? '試着の見た目に戻す' : 'いまの愛車と比べる', () => {
        ptrial.compare = !ptrial.compare;
        showPreset();
      });
      cmp.setAttribute('aria-pressed', String(ptrial.compare));
      this._btn(acts, '試着をやめる', closeTrial);
      h('small', 'try-note', card, '試着ではお金を使わず、セーブも変わりません。屋号はあなたの愛車のままです。');
    };
    const showPreset = () => {
      const p = presetById(ptrial.id);
      onTry({ preset: p.id, compare: ptrial.compare, config: presetTryOn(state, p.cfg, ptrial.pick).config });
      renderPreset();
      area();
    };
    const openPreset = (id) => {
      const p = presetById(id);
      ptrial = { id, pick: new Set(presetTryOn(state, p.cfg).rows.map((r) => r.key)), compare: false };
      panel.hidden = true;
      card.hidden = false;
      card.scrollTop = 0;
      showPreset();
    };
    const stepPreset = (dir) => {
      const all = shown(), i = all.findIndex((p) => p.id === ptrial.id);
      const next = all[(i + dir + all.length) % all.length];
      ptrial = { id: next.id, pick: new Set(presetTryOn(state, next.cfg).rows.map((r) => r.key)), compare: false };
      card.scrollTop = 0;
      showPreset();
    };

    info.innerHTML = 'ドラッグで回転・ホイールで拡大　見本や部品を選ぶと購入前に試着できます';
    rerender();
    area();
    window.addEventListener('resize', area);
    this._off = () => window.removeEventListener('resize', area);
    this.refreshGarage = rerender;
    this._onKey((e) => {
      if (trial || ptrial) {
        const mv = trial ? step : stepPreset;
        if (e.key === 'ArrowRight') mv(1);
        if (e.key === 'ArrowLeft') mv(-1);
        if (e.key === 'Escape') closeTrial();
        return;
      }
      if (group === '見本') return;
      const n = partsOf(group).length;
      if (e.key === 'ArrowRight') { tab = (tab + 1) % n; rerender(); }
      if (e.key === 'ArrowLeft') { tab = (tab + n - 1) % n; rerender(); }
    });
  }

  toast(text) {
    const t = h('div', 'toast', this.root, esc(text));
    setTimeout(() => t.remove(), 1600);
  }

  // ---- 仕事選択 ----
  jobs(stageIdx, offers, state, { onPick, onBack }) {
    const st = STAGES[stageIdx];
    const s = this._screen('jobs');
    h('div', 'jobs-head', s, `<b>配車センター</b>　${st.from} → ${st.to}（${st.road}・約${st.realKm}km）　${departure(st)}`);
    const wrap = h('div', 'jobs-list', s);
    offers.forEach((o) => {
      const c = CARGO[o.cargo];
      const card = h('div', 'job', wrap);
      h('div', 'j-name', card, esc(c.name));
      h('div', 'j-mass', card, `重量 ${(c.mass / 1000).toFixed(1)}t`);
      h('div', 'j-frag', card, `割れ物度 <span>${stars(Math.min(5, Math.max(1, Math.round(c.fragile * 3))))}</span>`);
      h('div', 'j-rush', card, `急ぎ度 <span>${stars(Math.min(5, Math.max(1, Math.round((c.rush - 0.7) * 9))))}</span>`);
      h('div', 'j-pay', card, `運賃 <b>${yen(o.pay)}</b>`);
      h('div', 'j-dead', card, `到着期限 ${fmtClock(o.deadline)}`);
      h('div', 'j-note', card, esc(c.note));
      card.addEventListener('click', () => { this.sfx('ui'); onPick(o); });
    });
    const foot = h('div', 'jobs-foot', s);
    this._btn(foot, '◀ ガレージへ戻る', onBack);
    if (state.rivalDef) h('div', 'jobs-rival', s, `今回の相手：<b>${esc(state.rivalDef.name)}</b>（${esc(state.rivalDef.truck)}）` +
      (state.rivalDef.preset ? `<small>車は${esc(state.rivalDef.preset.name)}（${esc(state.rivalDef.preset.page)}を手本）</small>` : ''));
  }

  // ---- 対戦前 ----
  challenge(stage, rival, best, onStart, onBack) {
    const s = this._screen('jobs');
    const box = h('div', 'result-box', s);
    h('h2', '', box, `${esc(stage.road)}　街道勝負`);
    h('div', 'r-time', box, `${esc(stage.from)} → ${esc(stage.to)}　${departure(stage)}`);
    h('div', 'r-rival win', box, `対戦相手　<b>${esc(rival.name)}「${esc(rival.truck)}」</b>` +
      (rival.preset ? `<small class="r-preset">車：${esc(rival.preset.name)}（${esc(rival.preset.page)}を手本）</small>` : ''));
    h('div', '', box, '先にゴールした方が勝ち。ライバルの真後ろにつくと加速が伸びます。');
    h('div', '', box, '積荷は5灯。消灯1つにつき −200 BP、全損するとその場で敗北。');
    h('div', '', box, `中間点は${SPLITS.length}か所。先に通過するたび、勝利時に＋${formatBP(SPLIT_BP)}。`);
    h('div', 'r-time', box, `狙え、全区間先着！${best != null ? `　自己ベスト ${best} / ${SPLITS.length}` : ''}`);
    h('div', 'r-money', box, `無傷で勝利：${formatBP(stage.prize)} ＋ 区間ボーナス`);
    this._btn(box, '勝負開始 ▶', onStart, 'primary');
    this._btn(box, 'ガレージへ', onBack);
    this._onKey((e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') onStart(); });
  }

  // ---- ポーズ ----
  pause(settings, { onResume, onSetting, onRetire, onTitle }) {
    const s = this._screen('pause');
    const box = h('div', 'pause-box', s);
    h('h2', '', box, 'ポーズ');
    this._btn(box, '再開', onResume, 'primary');
    const opt = h('div', 'pause-opts', box);
    const toggle = (label, key, fmt) => {
      const r = h('div', 'opt', opt);
      h('span', '', r, label);
      const b = this._btn(r, fmt(settings[key]), () => { onSetting(key); b.textContent = fmt(settings[key]); });
    };
    if (settings.classic) {
      toggle('アクセル', 'autoThrottle', (v) => v ? '自動（ブレーキ優先）' : '手動');
      toggle('ハンドル', 'simpleSteer', (v) => v ? 'シンプル（合図 → 車線変更）' : '手動');
    } else {
      toggle('ハンドル', 'autoSteer', (v) => (v ? 'オート（←→で車線変更）' : '手動'));
      toggle('変速', 'auto', (v) => (v ? 'オートマ (AT)' : 'マニュアル (MT)'));
      h('small', '', box, 'Space 排気ブレーキ　T AT/MT　Q/E シフト　R レッカー');
    }
    toggle('画質', 'quality', (v) => ['低', '中', '高'][v]);
    toggle('音量', 'volume', (v) => `${Math.round(v * 100)}%`);
    toggle('ラジオ', 'radio', (v) => RADIO_TRACKS[v].label);
    toggle('ミラー', 'mirror', (v) => (v ? '表示' : '非表示'));
    this._btn(box, settings.classic ? 'この勝負をやり直す' : 'この便をやり直す', onRetire);
    this._btn(box, 'タイトルへ戻る', onTitle);
    this._onKey((e) => { if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') onResume(); });
  }

  // ---- 結果 ----
  battleResult(stage, raw, award, money, previousBest, { onNext, onGarage }) {
    const won = raw.outcome === 'win';
    const s = this._screen('result');
    const box = h('div', 'result-box', s);
    h('h2', '', box, won ? '一着・勝利！' : '勝負あり・敗北');
    const lamps = cargoLamps(raw.cargoHealth);
    h('div', 'r-rival ' + (won ? 'win' : 'lose'), box,
      { win: `${esc(raw.rivalName)}より先に到着`, rival: `${esc(raw.rivalName)}が先に到着`, cargo: '積荷全損', time: '制限時間終了' }[raw.outcome]);
    h('div', 'r-time', box, `積荷 ${'●'.repeat(lamps)}${'○'.repeat(5 - lamps)}　${lamps} / 5`);
    h('div', 'r-time', box, `区間先着 ${raw.leads} / ${SPLITS.length}　ボーナス ＋${formatBP(won ? raw.leads * SPLIT_BP : 0)}`);
    const best = Math.max(raw.leads, previousBest);
    h('div', 'r-time', box, `区間自己ベスト ${best} / ${SPLITS.length}${raw.leads > previousBest ? '　記録更新！' : ''}`);
    if (won) h('div', 'r-time', box, `勝利報酬 ${formatBP(stage.prize)}　荷傷み −${formatBP((5 - lamps) * 200)}`);
    h('div', 'r-money', box, `獲得 ${formatBP(award)}　／　所持 ${formatBP(Math.floor(money / YEN_PER_BP))}`);
    this._btn(box, won ? '次へ ▶' : '同じ相手と再戦 ▶', onNext, 'primary');
    if (!won) this._btn(box, 'ガレージへ', onGarage);
    this._onKey((e) => { if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') onNext(); });
  }

  result(r, { onNext }) {
    const s = this._screen('result');
    const box = h('div', 'result-box', s);
    h('h2', '', box, r.arrived ? `${esc(r.to)} 到着` : '配送中止');
    h('div', 'r-time', box, `到着 ${fmtClock(r.clock)}（期限 ${fmtClock(r.deadline)}）${r.late > 0 ? `<span class="late">${Math.ceil(r.late)}分遅れ</span>` : '<span class="ok">期限内</span>'}`);
    const tbl = h('table', 'r-table', box);
    const row = (k, v, cls = '') => {
      const tr = h('tr', cls, tbl);
      h('td', '', tr, k); h('td', 'num', tr, v);
    };
    row(`運賃（${esc(r.cargo)}）`, yen(r.base));
    row('時間評価', `×${r.timeF.toFixed(2)}`);
    row(`荷物の状態 ${Math.round(r.health)}%`, `×${r.healthF.toFixed(2)}`);
    if (r.rivalBonus) row('ライバル勝利ボーナス', '+' + yen(r.rivalBonus), 'plus');
    row('燃料代', '−' + yen(r.fuel), 'minus');
    if (r.fines) row(`反則金（${r.finesN}件）`, '−' + yen(r.fines), 'minus');
    if (r.tow) row('レッカー代', '−' + yen(r.tow), 'minus');
    row('収支', (r.total >= 0 ? '+' : '−') + yen(Math.abs(r.total)), 'total');
    h('div', 'r-money', box, `所持金 ${yen(r.money)}　車体 ${Math.round(100 - r.damage)}%`);
    h('div', 'r-fame', box, `名声 +${r.fameGain}　→ ${r.fame}　称号「${esc(r.title)}」${r.newTitle ? '<span class="new">昇格！</span>' : ''}`);
    if (r.rivalName) {
      const rb = h('div', 'r-rival ' + (r.rivalWin ? 'win' : 'lose'), box);
      h('div', 'rr-head', rb, r.rivalWin ? `${esc(r.rivalName)} に勝利！` : `${esc(r.rivalName)} に敗北…`);
      h('div', 'rr-line', rb, `「${esc(r.rivalLine)}」`);
    }
    this._btn(box, '次へ ▶', onNext, 'primary');
    this._onKey((e) => { if (e.key === 'Enter') onNext(); });
  }

  // ---- エンディング ----
  ending(state, { onTitle }) {
    const s = this._screen('ending');
    const t = titleFor(state.fame);
    const legend = t === '街道の伝説';
    const lines = [
      '博多の港に朝日が昇る。',
      `北の港町を出た「${state.name}」は、ついに西の果てへ辿り着いた。`,
      legend ? '電飾の灯りは街道に語り継がれ、人はその名を「伝説」と呼んだ。' : '伝説への道は、まだ続いている。',
      '親方、見ていてくれたか。',
    ];
    const box = h('div', 'ending-box', s);
    lines.forEach((l, i) => {
      const p = h('p', '', box, esc(l));
      p.style.animationDelay = i * 1.6 + 's';
    });
    const st = h('div', 'ending-stats', box);
    st.style.animationDelay = lines.length * 1.6 + 's';
    const funds = state.settings.classic ? formatBP(Math.floor(state.money / YEN_PER_BP)) : yen(state.money);
    st.innerHTML = `称号「${esc(t)}」　名声 ${state.fame}<br>所持金 ${funds}　電飾度 ${decoScore(state.config)}<br>ライバル勝利 ${state.wins.filter(Boolean).length} / ${STAGES.length}`;
    const b = this._btn(box, 'タイトルへ', onTitle, 'primary');
    b.style.animationDelay = (lines.length + 1) * 1.6 + 's';
    b.classList.add('fadein');
  }

  // ---- 横転など ----
  confirm(text, yes, no) {
    const s = this._screen('pause');
    const box = h('div', 'pause-box', s);
    h('p', '', box, esc(text));
    this._btn(box, 'はい', yes, 'primary');
    this._btn(box, 'いいえ', no);
  }
}
