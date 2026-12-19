"""Render the stems of 「街道ロック」 from score.py. Output: stems/*.wav (48 kHz float)."""
import os, sys, time
import numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
from score import *
from synth import *

HERE = os.path.dirname(__file__)
STEMS = os.path.join(HERE, 'stems')
os.makedirs(STEMS, exist_ok=True)

TL, TOTAL_BEATS = timeline()
TOTAL = sec(TOTAL_BEATS) + 4.0
N = int(TOTAL * SR)


def rng_for(*k):
    return np.random.default_rng(seed(*k))


def bass_root(chord):
    r = chord_root(chord)
    while r >= 40:
        r -= 12
    while r < 28:
        r += 12
    return r


def gtr_root(chord):
    r = chord_root(chord)
    while r >= 52:
        r -= 12
    while r < 40:
        r += 12
    return r


def kind(chord):
    if chord.endswith('7'):
        return 'dom'
    if chord.endswith('m'):
        return 'min'
    return 'maj'


def bar_chords(chart, bar):
    return chart[bar]


def next_chord(sections_idx, chart, bar):
    if bar + 1 < len(chart):
        return chart[bar + 1][0][1]
    if sections_idx + 1 < len(TL):
        return TL[sections_idx + 1][3][0][0][1]
    return chart[bar][0][1]


# ================================================================ event generation
def lead_events():
    ev = []
    for si, name, start, chart in TL:
        notes, _ = parse(LEAD[name])
        for k, (pos, dur, m, fl) in enumerate(notes):
            if m is None:
                continue
            r = rng_for(name, 'lead', k)
            t = sec(start + pos) + r.normal(0, 0.006)
            d = sec(start + pos + dur) - sec(start + pos)
            if 'x' in fl:
                d *= 0.45
            vib = 0.5 if 'V' in fl else 0.28 if 'v' in fl else (0.08 if dur >= 1 else 0.0)
            bend = flag(fl, 'b', 2.0)
            accent = 1.0 if (pos % 1) == 0 else 0.9
            ev.append(dict(t=t, d=d, m=m, v=float(np.clip(0.78 * accent + r.normal(0, 0.04), 0.4, 1)),
                           leg='h' in fl, bend=bend, bt=0.13 if bend >= 2 else 0.09, vib=vib,
                           vibrate=5.4 if 'V' in fl else 5.8, seed=seed(name, 'lead-pluck', k)))
    return ev


BRASS_VOICES = ['tp1', 'tp2', 'sax', 'tb']
DETUNE = {'tp1': 0.0, 'tp2': -0.06, 'sax': 0.05, 'tb': -0.03}


def brass_events():
    ev = []
    for si, name, start, chart in TL:
        for li, (mode, line) in enumerate(BRASS.get(name, [])):
            notes, _ = parse(line)
            for k, (pos, dur, top, fl) in enumerate(notes):
                if top is None:
                    continue
                chord = chord_at(chart, pos)
                if mode == 'h':
                    vs = harmonize(top, chord)
                elif mode == 'u':
                    vs = [top, top, top - 12, top - 24 if top - 24 >= 40 else top - 12]
                else:
                    vs = [None] + voicing(chord, top, 3)
                art = 'stab' if 'x' in fl else 'acc' if 'a' in fl else 'fall' if 'f' in fl else 'swell' if 'w' in fl else 'ten'
                span = sec(start + pos + dur) - sec(start + pos)
                if art in ('stab', 'acc'):
                    d = min(span, 0.5 * BEAT) * (0.55 if art == 'stab' else 0.7)
                elif art == 'fall':
                    d = span * 0.8
                else:
                    d = span * 0.93
                base_v = 0.45 if mode == 'p' else 0.92 if art == 'acc' else 0.82
                for vi, (voice, m) in enumerate(zip(BRASS_VOICES, vs)):
                    if m is None:
                        continue
                    r = rng_for(name, 'brass', li, k, voice)
                    ev.append(dict(voice=voice, t=sec(start + pos) + r.normal(0.003, 0.005), d=d, m=m,
                                   v=float(np.clip(base_v + r.normal(0, 0.03), 0.2, 1.0)), art=art,
                                   detune=DETUNE[voice] + r.normal(0, 0.02), seed=seed(name, 'brass-n', li, k, voice)))
    return ev


def kime_bar(name, bar):
    beats = KIME.get(name, [])
    return [b - bar * 4 for b in beats if bar * 4 <= b < bar * 4 + 4]


def bass_events():
    ev = []
    for si, name, start, chart in TL:
        style = STYLE[name]
        for bar in range(len(chart)):
            r = rng_for(name, 'bass', bar)
            b0 = start + bar * 4
            chords = bar_chords(chart, bar)
            nxt = bass_root(next_chord(si, chart, bar))
            notes = []
            kb = kime_bar(name, bar)
            if name == 'T' and bar == 0:
                for j, m in enumerate([33, 36, 38, 39, 40, 43, 40, 38]):
                    notes.append((j * 0.5, 0.45, m, 1.0 if j % 2 == 0 else 0.8))
            elif name == 'T' and bar == 1:
                notes += [(0, 0.4, 28, 1.0), (1.5, 0.4, 28, 0.95), (2.5, 0.45, 32, 0.85), (3, 0.45, 35, 0.9), (3.5, 0.5, 38, 0.95)]
            elif name == 'intro' and bar < 3:
                for b in kb:
                    notes.append((b, 0.45 if b % 1 else 0.9, bass_root(chord_at(chart, bar * 4 + b)), 1.0))
                if bar > 0:
                    notes.append((2, 2, bass_root(chords[0][1]), 0.6))
            elif name == 'intro' and bar == 3:
                for j in range(8):
                    notes.append((j * 0.5, 0.45, 28, 0.5 + 0.5 * j / 7))
            elif kb:
                for b in kb:
                    notes.append((b, 0.45, bass_root(chord_at(chart, bar * 4 + b)), 1.0))
                if name == 'B' and bar == 7:
                    notes.append((2, 2, 28, 0.85))
                if name == 'K':
                    notes += [(2, 0.45, 32, 0.85), (2.5, 0.45, 35, 0.9), (3, 1.0, 38, 0.95)]
            elif style == 'pre':
                c = chords[0][1]; R = bass_root(c)
                notes += [(0, 1.4, R, 0.95), (1.5, 0.45, R, 0.7), (2, 0.9, R + 7, 0.85), (3, 0.45, R + 12, 0.75), (3.5, 0.45, nxt - 1, 0.7)]
            else:
                halves = [(0, chords[0][1], 8)] if len(chords) == 1 else [(0, chords[0][1], 4), (2, chords[1][1], 4)]
                for h0, c, cnt in halves:
                    R = bass_root(c)
                    if kind(c) == 'dom':
                        iv = [0, 0, 4, 4, 7, 7, 9, 10] if cnt == 8 else [0, 4, 7, 10]
                    elif kind(c) == 'min':
                        iv = [0, 0, 7, 7, 8, 8, 7, 7] if cnt == 8 else [0, 0, 7, 7]
                    else:
                        iv = [0, 0, 7, 7, 9, 9, 7, 7] if cnt == 8 else [0, 0, 7, 7]
                    for j in range(cnt):
                        m = R + iv[j]
                        if style == 'chorus' and cnt == 8 and j == 1:
                            m = R + 12
                        notes.append((h0 + j * 0.5, 0.42, m, [1, .72, .9, .72, .95, .72, .9, .78][j % 8]))
                last = notes[-1]
                if nxt != bass_root(chords[-1][1]) and kind(chords[-1][1]) != 'dom':
                    notes[-1] = (last[0], last[1], nxt - 1 if abs(nxt - 1 - last[2]) < 7 else nxt + 1, last[3])
            for k, (b, d, m, v) in enumerate(notes):
                t = sec(b0 + b) + r.normal(0.002, 0.004)
                dd = sec(b0 + b + d) - sec(b0 + b)
                ev.append(dict(t=t, d=dd, m=m, v=float(np.clip(v * 0.85 + r.normal(0, 0.03), 0.3, 1)),
                               seed=seed(name, 'bass-n', bar, k)))
    return ev


def power(R):
    return [R, R + 7, R + 12]


def full_chord(c):
    R = gtr_root(c)
    pcs = chord_pcs(c)
    out = [R, R + 7, R + 12]
    third = [x for x in range(R + 13, R + 18) if x % 12 in pcs]
    out.append(third[0] if third else R + 16)
    out.append(R + 19)
    return out


def rgtr_events(take):
    ev = []
    for si, name, start, chart in TL:
        style = STYLE[name]
        for bar in range(len(chart)):
            r = rng_for(name, 'rgtr', take, bar)
            b0 = start + bar * 4
            chords = bar_chords(chart, bar)
            kb = kime_bar(name, bar)
            hits = []   # (beat, dur, notes, vel, mute)
            if name == 'T' and bar == 0:
                for j, m in enumerate([45, 48, 50, 51, 52, 55, 52, 50]):
                    hits.append((j * 0.5, 0.45, [m, m + 12], 0.95 if j % 2 == 0 else 0.8, 'half'))
            elif name == 'T' and bar == 1:
                hits += [(0, 0.45, power(40), 1.0, False), (1.5, 0.45, power(40), 0.95, False),
                         (2.5, 0.45, [44, 56], 0.85, 'half'), (3, 0.45, [47, 59], 0.9, 'half'), (3.5, 0.5, [50, 62], 0.95, 'half')]
            elif name == 'intro' and bar == 3:
                for j in range(8):
                    hits.append((j * 0.5, 0.42, power(40), 0.45 + 0.5 * j / 7, True if j < 6 else False))
            elif kb:
                for b in kb:
                    c = chord_at(chart, bar * 4 + b)
                    hits.append((b, 0.5 if b % 1 else 0.9, power(gtr_root(c)), 1.0, False))
                if name == 'B' and bar == 7:
                    hits.append((2, 2, full_chord('E7'), 0.7, False))
            elif style == 'pre':
                c = chords[0][1]
                fc = full_chord(c)
                hits += [(0, 1.0, fc, 0.9, False), (1, 0.2, fc, 0.55, 'chop'), (1.5, 0.5, fc, 0.75, False),
                         (2, 1.0, fc, 0.85, False), (3, 0.2, fc, 0.55, 'chop'), (3.5, 0.5, fc, 0.75, False)]
            elif style == 'chorus':
                for h0, c, cnt in ([(0, chords[0][1], 8)] if len(chords) == 1 else [(0, chords[0][1], 4), (2, chords[1][1], 4)]):
                    pc = power(gtr_root(c))
                    if cnt == 8:
                        hits += [(0, 1.5, pc, 0.95, False), (1.5, 1.0, pc, 0.8, False), (2.5, 0.25, pc, 0.55, 'chop'),
                                 (3, 1.0, pc, 0.85, False)]
                    else:
                        hits += [(h0, 1.5, pc, 0.92, False), (h0 + 1.5, 0.5, pc, 0.75, False)]
            elif style == 'intro':
                pass
            else:
                halves = [(0, chords[0][1], 8)] if len(chords) == 1 else [(0, chords[0][1], 4), (2, chords[1][1], 4)]
                for h0, c, cnt in halves:
                    R = gtr_root(c)
                    six = 8 if kind(c) == 'min' else 9
                    seq = [7, 7, six, six, 7, 7, six, six] if kind(c) != 'dom' else [7, 7, 9, 9, 10, 10, 9, 9]
                    for j in range(cnt):
                        hits.append((h0 + j * 0.5, 0.42, [R, R + seq[j]], [0.95, 0.6, 0.85, 0.6, 0.9, 0.6, 0.85, 0.62][j], True))
            for k, (b, d, notes, v, mute) in enumerate(hits):
                t = sec(b0 + b) + r.normal(0.004, 0.006) + (0.003 if take else 0)
                dd = sec(b0 + b + d) - sec(b0 + b)
                down = (b % 1) == 0
                ev.append(dict(t=t, d=dd, notes=notes, v=float(np.clip(v + r.normal(0, 0.04), 0.2, 1)), mute=mute,
                               down=down, seed=seed(name, 'rgtr-n', take, bar, k)))
    return ev


def drum_events():
    ev = []

    def hit(b, piece, v, key):
        ev.append((b, piece, v, key))

    for si, name, start, chart in TL:
        style = STYLE[name]
        nb = len(chart)
        for bar in range(nb):
            b0 = start + bar * 4
            r = rng_for(name, 'drums', bar)
            key = (name, bar)
            kb = kime_bar(name, bar)
            last = bar == nb - 1
            fill_from = None
            if last and style in ('verse', 'chorus', 'solo') and name not in ('T',):
                fill_from = 2.0 if name in ('A2', 'C2', 'S') else 3.0
            # ---------- special bars
            if name == 'intro':
                if bar == 0:
                    for b in [0, 2.5, 3.0, 3.5]:
                        hit(b0 + b, 'kick', 1.0, key); hit(b0 + b, 'snare', 0.9 if b else 0.0, key)
                    hit(b0, 'crash', 1.0, key); hit(b0 + 3.5, 'crash2', 0.8, key)
                elif bar in (1, 2):
                    hit(b0, 'crash', 0.95, key); hit(b0, 'kick', 1.0, key)
                    hit(b0 + 1.5, 'kick', 0.95, key); hit(b0 + 1.5, 'snare', 0.95, key); hit(b0 + 1.5, 'crash2', 0.7, key)
                    for b in [2, 2.5, 3, 3.5]:
                        hit(b0 + b, 'tom3', 0.45 + 0.1 * (b - 2), key)
                        if bar == 2:
                            hit(b0 + b, 'hat', 0.5, key)
                else:
                    for j in range(16):
                        ev.append((b0 + j * 0.25, 'roll', 0.25 + 0.75 * (j / 15) ** 1.5, key))
                    for b in [0, 1, 2, 3]:
                        hit(b0 + b, 'kick', 0.5 + 0.12 * b, key)
                continue
            if name == 'T':
                if bar == 0:
                    hit(b0, 'crash', 1.0, key); hit(b0, 'kick', 1.0, key)
                    for j in range(8):
                        hit(b0 + j * 0.5, 'hat', 0.7 if j % 2 == 0 else 0.45, key)
                    hit(b0 + 2, 'kick', 0.9, key); hit(b0 + 1, 'snare', 1.0, key); hit(b0 + 3, 'snare', 1.0, key)
                    hit(b0 + 3.5, 'kick', 0.6, key)
                else:
                    for b in [0, 1.5]:
                        hit(b0 + b, 'crash' if b == 0 else 'crash2', 1.0, key); hit(b0 + b, 'kick', 1.0, key); hit(b0 + b, 'snare', 0.95, key)
                    for b, p, v in [(2, 'snare', .7), (2.5, 'snare', .75), (2.75, 'snare', .6), (3, 'tom1', .85),
                                    (3.25, 'tom1', .7), (3.5, 'tom2', .9), (3.75, 'tom3', .95)]:
                        hit(b0 + b, p, v, key)
                    hit(b0 + 3.5, 'kick', 0.8, key)
                continue
            if kb:
                for b in kb:
                    hit(b0 + b, 'crash' if b == kb[0] else 'crash2', 1.0, key)
                    hit(b0 + b, 'kick', 1.0, key); hit(b0 + b, 'snare', 0.95, key)
                tail = max(kb) + 0.5
                if name in ('B', 'K') and bar == nb - 1:
                    fill = [(2, 'snare', .65), (2.5, 'snare', .7), (2.75, 'snare', .55), (3, 'tom1', .8), (3.25, 'tom1', .7),
                            (3.5, 'tom2', .85), (3.75, 'tom3', .95)]
                    for b, p, v in fill:
                        if b >= tail:
                            hit(b0 + b, p, v, key)
                    hit(b0 + 3.5, 'kick', 0.75, key)
                elif name == 'B' and bar == nb - 2:
                    hit(b0 + 3.5, 'snare', 0.5, key)
                continue
            # ---------- grooves
            first = bar == 0
            if first or (style in ('chorus', 'solo') and bar == 4):
                hit(b0, 'crash', 0.95, key)
            stop = 4 if fill_from is None else fill_from
            for j in range(8):
                b = j * 0.5
                if b >= stop:
                    break
                acc = j % 2 == 0
                if style == 'chorus':
                    if not (first and j == 0) and not (bar == 4 and j == 0):
                        hit(b0 + b, 'ride', 0.78 if acc else 0.5, key)
                elif style in ('pre', 'solo'):
                    hit(b0 + b, 'hato', 0.6 if acc else 0.42, key)
                else:
                    if not (first and j == 0):
                        op = (bar % 2 == 1 and j == 7)
                        hit(b0 + b, 'hato' if op else 'hat', 0.72 if acc else 0.46, key)
            if style == 'chorus':
                for b in [1, 3]:
                    if b < stop:
                        hit(b0 + b, 'hatp', 0.5, key)
            kicks = {'verse': [(0, 1), (2, .88)] + ([(3.5, .5)] if bar % 2 == 1 else []),
                     'pre': [(0, 1), (2, .9)] + ([(1.5, .6), (3.5, .6)] if bar >= 4 else []),
                     'chorus': [(0, 1), (1.5, .62), (2, .92), (3.5, .5)],
                     'solo': [(0, 1), (2, .9), (2.5, .5)],
                     'break': [(0, 1), (0.5, .7), (1.0, .6), (2, .9)]}[style]
            for b, v in kicks:
                if b < stop:
                    hit(b0 + b, 'kick', v, key)
            for b in [1, 3]:
                if b < stop:
                    hit(b0 + b, 'snare', 1.0 if b == 3 else 0.96, key)
            for b, v in [(2.5, 0.16), (3.5, 0.12)] if style in ('verse', 'chorus', 'solo') else []:
                if b < stop:
                    hit(b0 + b, 'ghost', v, key)
            if style == 'pre' and bar in (4, 5):
                for b in [0, 1, 2, 3]:
                    hit(b0 + b + 0.5, 'tom3', 0.35 + 0.1 * bar - 0.3, key)
            if fill_from is not None:
                fills = {2.0: [(2, 'snare', .7), (2.5, 'snare', .75), (3, 'tom1', .85), (3.25, 'tom1', .7), (3.5, 'tom2', .88), (3.75, 'tom3', .95)],
                         3.0: [(3, 'snare', .7), (3.25, 'snare', .55), (3.5, 'tom1', .85), (3.75, 'tom2', .9)]}[fill_from]
                for b, p, v in fills:
                    hit(b0 + b, p, v, key)
                hit(b0 + fill_from, 'kick', 0.7, key)
            # tambourine
            if style == 'chorus':
                for j in range(8):
                    hit(b0 + j * 0.5, 'tamb', [0.55, 0.3, 0.85, 0.3, 0.55, 0.3, 0.85, 0.32][j], key)
            elif style == 'solo':
                for b in [1, 3]:
                    hit(b0 + b, 'tamb', 0.6, key)
    # humanize with deterministic per-hit randomness
    out = []
    for k, (b, piece, v, key) in enumerate(ev):
        r = rng_for(*key, piece, round((b % 4) * 8))
        jit = {'kick': 0.003, 'snare': 0.004, 'ghost': 0.006, 'hat': 0.004, 'hato': 0.004, 'hatp': 0.004,
               'ride': 0.004, 'tamb': 0.007, 'roll': 0.002}.get(piece, 0.004)
        late = 0.006 if piece == 'snare' else 0.0   # laid-back backbeat
        t = sec(b) if piece != 'roll' else b * BEAT
        out.append(dict(t=t + late + r.normal(0, jit), piece=piece, v=float(np.clip(v * (1 + r.normal(0, 0.05)), 0.05, 1)),
                        var=int(r.integers(0, 1 << 30))))
    return out


def organ_events():
    ev = []
    for si, name, start, chart in TL:
        style = STYLE[name]
        for bar in range(len(chart)):
            if not (style in ('pre', 'chorus', 'solo') or (name == 'A2' and bar >= 4)):
                continue
            if kime_bar(name, bar):
                continue
            for b, c in bar_chords(chart, bar):
                dur = 4 - b if len(bar_chords(chart, bar)) == 1 else 2
                v = 0.5 if style == 'chorus' else 0.38
                ev.append(dict(t=sec(start + bar * 4 + b), d=sec(start + bar * 4 + b + dur) - sec(start + bar * 4 + b) - 0.03,
                               notes=voicing(c, 72, 4), v=v, fast=style in ('chorus', 'solo')))
    return ev


def string_events():
    ev = []
    for si, name, start, chart in TL:
        for bar in range(len(chart)):
            top = None
            if name == 'B' and bar < 6:
                top, v = 76 + bar, 0.32 + 0.06 * bar
            elif name in ('C2', 'C3'):
                top, v = 81, 0.42 if name == 'C2' else 0.5
            elif name == 'S':
                top, v = 76, 0.3
            elif name == 'intro' and bar == 3:
                top, v = 80, 0.55
            if top is None:
                continue
            for b, c in bar_chords(chart, bar):
                dur = 4 - b if len(bar_chords(chart, bar)) == 1 else 2
                t = sec(start + bar * 4 + b)
                for k, m in enumerate(voicing(c, top, 3)):
                    ev.append(dict(t=t, d=sec(start + bar * 4 + b + dur) - t, m=m, v=v, seed=seed(name, 'str', bar, b, k)))
    return ev


# ================================================================ renderers
def render_strings_voice(events, **kw):
    s = StringVoice(N, **kw)
    for e in sorted(events, key=lambda e: e['t']):
        s.note(e['t'], e['d'], e['m'], e['v'], leg=e.get('leg', False), bend=e.get('bend', 0), bt=e.get('bt', 0.12),
               vib=e.get('vib', 0), vibrate=e.get('vibrate', 5.6), seed=e.get('seed'), sustain=e.get('sustain'),
               bright=e.get('bright'), ring=e.get('ring'))
    return s.render()


def norm(x, peak=0.5):
    return x / (np.max(np.abs(x)) + 1e-9) * peak


def amp_process(di, preset):
    from amp import amplitube
    p, ok = amplitube(preset)
    assert ok, preset
    x = np.stack([di, di]).astype(np.float32)
    p(x[:, :SR], SR)  # warm the plugin up
    y = p(x, SR)
    return y.astype(np.float64)


def write(name, x):
    sf.write(os.path.join(STEMS, name + '.wav'), (x.T if x.ndim == 2 else x).astype(np.float32), SR, subtype='FLOAT')
    print(f'  {name}: peak {db(np.max(np.abs(x))):.1f} dBFS, rms {db(rms(x)):.1f} dBFS', flush=True)


def do_lead():
    ev = lead_events()
    di = render_strings_voice(ev, bright=0.72, lp=0.16, sustain=6.0, mute_t60=0.09, pickpos=0.16)
    di = norm(pickup(di, res=3000, q=1.4, gain=4.5), 0.55)
    write('lead_di', di)
    y = amp_process(di, r'AmpliTube 5\Mini Plexy.at5p')
    write('lead', y)


def do_bass():
    ev = bass_events()
    for e in ev:
        e['sustain'] = 1.4
    di = render_strings_voice(ev, bright=0.4, lp=0.42, sustain=1.4, mute_t60=0.05, pickpos=0.22)
    di = norm(eq(di, ('hp', 30, 0.7), ('lp', 4500, 0.7)), 0.5)
    write('bass_di', di)
    y = amp_process(di, r'AmpliTube 5\Rock Bass.at5p')
    write('bass', y)


def do_rgtr(take):
    ev = rgtr_events(take)
    strings = [StringVoice(N, bright=0.6, lp=0.22, sustain=2.5, mute_t60=0.05, pickpos=0.13, seed=s) for s in range(6)]
    for e in sorted(ev, key=lambda e: e['t']):
        notes = e['notes']
        order = notes if e['down'] else notes[::-1]
        spread = 0.007 if e['mute'] != 'chop' else 0.004
        for k, m in enumerate(order):
            si = notes.index(m)
            t = e['t'] + k * spread
            mute = e['mute']
            sus = 0.14 if mute is True else 0.45 if mute == 'half' else 0.05 if mute == 'chop' else 2.2
            v = e['v'] * (0.8 if mute == 'chop' else 1.0)
            strings[si].note(t, e['d'] - k * spread, m, v, seed=e['seed'] * 7 + k, sustain=sus,
                             bright=0.35 if mute is True else 0.5 if mute == 'half' else 0.65,
                             ring=0.05 if mute else 0.12)
    di = sum(s.render() for s in strings)
    di = norm(pickup(di, res=2800, q=1.2, gain=3.0), 0.55)
    write(f'rgtr{take}_di', di)
    y = amp_process(di, r'AmpliTube 5\Warm Crunch.at5p')
    write(f'rgtr{take}', y)


def do_brass():
    ev = brass_events()
    bufs = {v: np.zeros(N) for v in BRASS_VOICES}
    kinds = {'tp1': 'tp', 'tp2': 'tp', 'sax': 'sax', 'tb': 'tb'}
    for e in ev:
        y = brass_note(kinds[e['voice']], e['m'], e['d'], e['v'], e['art'], np.random.default_rng(e['seed']), e['detune'])
        i0 = max(0, int(e['t'] * SR))
        j = min(N, i0 + len(y))
        bufs[e['voice']][i0:j] += y[:j - i0]
    for v, x in bufs.items():
        write('brass_' + v, x)


def do_drums():
    ev = drum_events()
    bank = {}
    pieces = {}
    for e in ev:
        pieces.setdefault(e['piece'], []).append(e)
    out = {}
    for piece, hits in pieces.items():
        buf = np.zeros(N)
        for e in hits:
            r = np.random.default_rng(e['var'])
            vq = round(e['v'] * 4) / 4
            kv = (piece, vq, e['var'] % 6)
            if kv not in bank:
                rr = np.random.default_rng(seed(*kv))
                if piece == 'kick':
                    bank[kv] = kick(vq, rr)
                elif piece in ('snare', 'roll'):
                    bank[kv] = snare(vq, rr)
                elif piece == 'ghost':
                    bank[kv] = snare(vq * 0.5, rr) * 0.6
                elif piece == 'hat':
                    bank[kv] = hat(vq, rr, 0.0)
                elif piece == 'hato':
                    bank[kv] = hat(vq, rr, 0.55)
                elif piece == 'hatp':
                    bank[kv] = hat(vq, rr, 0.0, pedal=True)
                elif piece == 'ride':
                    bank[kv] = cymbal(vq, rr, 'ride')
                elif piece in ('crash', 'crash2'):
                    bank[kv] = cymbal(vq, rr, 'crash')
                elif piece == 'tom1':
                    bank[kv] = tom(vq, rr, 172)
                elif piece == 'tom2':
                    bank[kv] = tom(vq, rr, 128)
                elif piece == 'tom3':
                    bank[kv] = tom(vq, rr, 92)
                elif piece == 'tamb':
                    bank[kv] = tambourine(vq, rr)
            y = bank[kv] * (e['v'] / max(vq, 0.05)) ** 0.5
            if piece == 'roll':
                y = y * 0.8
            i0 = max(0, int(e['t'] * SR))
            j = min(N, i0 + len(y))
            buf[i0:j] += y[:j - i0]
        out[piece] = buf
    groups = {'kick': ['kick'], 'snare': ['snare', 'ghost', 'roll'], 'hats': ['hat', 'hato', 'hatp'],
              'toms': ['tom1', 'tom2', 'tom3'], 'ride': ['ride'], 'crash': ['crash'], 'crash2': ['crash2'], 'tamb': ['tamb']}
    for g, ps in groups.items():
        x = sum((out[p] for p in ps if p in out), np.zeros(N))
        write('dr_' + g, x)


def do_organ():
    ev = organ_events()
    x = np.zeros(N)
    speed = np.full(N, 0.8)
    for e in ev:
        y = organ_chord(e['notes'], e['d'], e['v'])
        i0 = max(0, int(e['t'] * SR))
        j = min(N, i0 + len(y))
        x[i0:j] += y[:j - i0]
        speed[i0:j] = 6.4 if e['fast'] else 0.8
    speed = onepole_lp(speed, 0.6)
    write('organ', leslie(x, speed))


def do_strings():
    ev = string_events()
    x = np.zeros(N)
    for e in ev:
        y = string_note(e['m'], e['d'], e['v'], np.random.default_rng(e['seed']))
        i0 = max(0, int(e['t'] * SR))
        j = min(N, i0 + len(y))
        x[i0:j] += y[:j - i0]
    write('strings', x)


if __name__ == '__main__':
    which = sys.argv[1:] or ['lead', 'bass', 'rgtr', 'brass', 'drums', 'organ', 'strings']
    print(f'song: {TOTAL_BEATS} beats, {sec(TOTAL_BEATS):.2f} s')
    for w in which:
        t0 = time.time()
        print(w, flush=True)
        if w == 'rgtr':
            do_rgtr(0); do_rgtr(1)
        else:
            globals()['do_' + w]()
        print(f'  ({time.time() - t0:.1f} s)', flush=True)
