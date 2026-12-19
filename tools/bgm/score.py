"""Score for 「街道ロック」 — an original 1970s kayō-rock instrumental in A minor, shuffle feel.

Everything is composed here; times are in beats (4/4), swing is applied at render time.
The turnaround T closes both the intro and the loop body, so the loop seam is musically identical.
"""
import re, zlib
import numpy as np

BPM = 150
SWING = 0.63
BEAT = 60 / BPM

CHORDS = {
    'Am': (45, [0, 3, 7]), 'Dm': (38, [0, 3, 7]), 'Em': (40, [0, 3, 7]),
    'F': (41, [0, 4, 7]), 'G': (43, [0, 4, 7]), 'C': (36, [0, 4, 7]),
    'E7': (40, [0, 4, 7, 10]), 'A7': (45, [0, 4, 7, 10]), 'G/B': (35, [8, 0, 3]),  # G/B: bass B, tones G B D
}


def chord_pcs(name):
    root, iv = CHORDS[name]
    if name == 'G/B':
        return {7, 11, 2}
    return {(root + i) % 12 for i in iv}


def chord_root(name):
    return CHORDS[name][0]


def swing(b):
    i = np.floor(b)
    x = b - i
    return i + np.where(x < 0.5, x * SWING / 0.5, SWING + (x - 0.5) * (1 - SWING) / 0.5)


def sec(b):
    return float(swing(b) * BEAT)


NOTE = {'C': 0, 'D': 2, 'E': 4, 'F': 5, 'G': 7, 'A': 9, 'B': 11}


def midi(name):
    m = re.fullmatch(r'([A-G])([#b]?)(-?\d)', name)
    n = NOTE[m.group(1)] + {'#': 1, 'b': -1, '': 0}[m.group(2)]
    return 12 * (int(m.group(3)) + 1) + n


def parse(line):
    """'A4:1.5b2V C5:.5x | ...' -> list of (beat, dur, midi|None, flags). '|' asserts a bar line."""
    out, pos = [], 0.0
    for tok in line.split():
        if tok == '|':
            assert abs(pos / 4 - round(pos / 4)) < 1e-9, f'bar check failed at {pos} in: {line}'
            continue
        m = re.fullmatch(r'([A-Gr][#b]?-?\d?):(\d*\.?\d+)(.*)', tok)
        assert m, tok
        name, dur, flags = m.group(1), float(m.group(2)), m.group(3)
        out.append((pos, dur, None if name == 'r' else midi(name), flags))
        pos += dur
    assert abs(pos / 4 - round(pos / 4)) < 1e-9, f'line does not end on a bar: {pos} {line}'
    return out, pos


def flag(flags, ch, default=0.0):
    m = re.search(re.escape(ch) + r'(\d*\.?\d*)', flags)
    if not m:
        return 0.0
    return float(m.group(1)) if m.group(1) else default


# ----------------------------------------------------------------- form
SECTIONS = [
    ('intro', ['Am', 'F', 'G', 'E7']),
    ('T', ['Am', 'E7']),
    # ---- loop body starts here
    ('A1', ['Am', 'Am', 'Dm', 'Am', 'F', 'G', 'E7', 'Am']),
    ('A2', ['Am', 'Am', 'Dm', 'Am', 'F', 'G', ('C', 'Am'), ('Dm', 'E7')]),
    ('B', ['F', 'G', 'Em', 'Am', 'Dm', 'G', ('C', 'G/B'), 'E7']),
    ('C1', ['F', 'G', 'Em', 'Am', 'Dm', 'G', 'E7', 'Am']),
    ('C2', ['F', 'G', 'Em', 'Am', 'Dm', 'G', 'E7', ('Am', 'A7')]),
    ('S', ['Dm', 'E7', 'Am', 'A7', 'Dm', 'G', 'C', 'E7']),
    ('K', ['Am', 'Am', 'F', 'E7']),
    ('C3', ['F', 'G', 'Em', 'Am', 'Dm', 'G', 'E7', 'Am']),
    ('T', ['Am', 'E7']),
    # ---- loop body ends; the next bars only pad the file / verify the seam
    ('A1', ['Am', 'Am', 'Dm', 'Am', 'F', 'G', 'E7', 'Am']),
]
LOOP_FROM = 2          # index of first body section
LOOP_TO = 11           # index after last body section

# ----------------------------------------------------------------- lead guitar (the singer of this song)
HOOK = 'A5:1.5 G5:.5 A5:1 C6:1 | B5:1.5v A5:.5 G5:2V | G5:1.5 F5:.5 G5:1 B5:1 | A5:3V E5:1 | F5:1.5 E5:.5 F5:1 A5:1 | G5:1.5 F5:.5 E5:1 D5:1 |'
LEAD = {
    'intro': 'r:.5 A5:5.5b2V G5:.5 F5:.5 E5:.5 D5:.5 | D5:2b2v r:.5 B4:.5 D5:.5 F5:.5 | E5:2v r:2',
    'T': 'r:4 | r:4',
    'A1': 'r:1 E4:.5 A4:.5 B4:.5h C5:1 B4:.5 | A4:2.5V r:1.5 | r:.5 D5:.5 F5:.5 E5:.5h D5:1 C5:.5 D5:.5 | E5:2.5b2V r:1.5 |'
          ' r:.5 C5:.5 F5:.5 E5:.5 D5:.5 C5:.5 A4:1 | B4:.5 C5:.5 D5:1.5v r:1.5 | r:.5 E5:.5 D5:.5 C5:.5 B4:1 G#4:1 | A4:3V r:1',
    'A2': 'r:1 E4:.5 A4:.5 B4:.5h C5:1 D5:.5 | E5:2b1V D5:.5h C5:.5 r:1 | r:.5 D5:.5 F5:.5 E5:.5h D5:1 C5:.5 D5:.5 | E5:2.5b2V r:1.5 |'
          ' r:.5 A5:.5 G5:.5 F5:.5 E5:.5 F5:.5 A5:1 | G5:1.5v F5:.5 E5:.5 D5:.5 B4:1 | C5:.5 E5:.5 G5:1 A5:1.5b2v G5:.5 | F5:1 E5:.5 D5:.5 B4:1 G#4:1',
    'B': 'A4:1.5 C5:.5 F5:2v | E5:1 D5:1 B4:2v | G4:1.5 B4:.5 E5:2v | D5:1 C5:1 A4:2v | F5:1.5 E5:.5 D5:1 F5:1 | G5:2b2V A5:1 B5:1 |'
         ' C6:.5x r:1 C6:.5x r:.5 B5:.5x r:1 | B5:.5x r:1 G#5:2.5b2V',
    'C1': HOOK + ' E5:.5 G#5:.5 B5:1 D6:1b2 C6:.5 B5:.5 | A5:4V',
    'C2': HOOK + ' B5:.5 C6:.5 B5:.5 A5:.5 G#5:1 E5:1 | A5:2V r:.5 E5:.5 G5:.5 C#6:.5',
    'S': 'D6:1.5b2V C6:.5 A5:.5 C6:.5 D6:1 | B5:.5 G#5:.5 E5:.5 F5:.5 G#5:1b1 B5:1 | C6:2b2V B5:.5 A5:.5 E5:1 |'
         ' E5:.5 G5:.5 A5:.5 C#6:.5 E6:2b2V | D6:1 C6:.5 A5:.5 F5:1 A5:1 | B5:1.5b1v A5:.5 G5:.5 F5:.5 D5:1 |'
         ' E5:.5 G5:.5 C6:1b2 B5:.5 C6:.5 E6:1 | D6:1b2 B5:.5 G#5:.5 E5:.5 F5:.5 G#5:1',
    'K': 'r:4 | r:.5 E5:.5 G5:.5 A5:.5h C6:2b2V | r:4 | r:4',
    'C3': HOOK + ' E5:.5 G#5:.5 B5:1 D6:1b2 C6:.5 B5:.5 | A5:4V',
}

# ----------------------------------------------------------------- brass (top voice; h = 4-part close harmony,
# u = octave unison riff, p = soft pad)
HOOK_BRASS = 'A5:1.5 G5:.5x A5:1 C6:1 | B5:1.5 A5:.5x G5:2 | G5:1.5 F5:.5x G5:1 B5:1 | A5:3 E5:1 | F5:1.5 E5:.5x F5:1 A5:1 | G5:1.5 F5:.5x E5:1 D5:1 |'
BRASS = {
    'intro': [('h', 'A5:.5a r:2 E5:.5x G5:.5x A5:.5a | A5:.5a r:1 C6:.5x r:2 | B5:.5a r:1 D6:.5x r:2 | B5:4w')],
    'T': [('u', 'A4:.5a C5:.5x D5:.5x D#5:.5x E5:.5a G5:.5x E5:.5x D5:.5x | r:4'),
          ('h', 'r:4 | D5:.5a r:1 D5:.5a r:.5 G#4:.5x B4:.5x D5:.5a')],
    'A1': [('h', 'C5:.5a r:3.5 | r:2.5 E5:.5x G5:.5x A5:.5a | r:4 | r:2.5 A5:.5x A5:.5x G5:.5f | r:4 | r:2.5 B4:.5x D5:.5x G5:.5a | r:4 | r:3 E5:.5x E5:.5a')],
    'A2': [('h', 'A5:.5a r:3.5 | r:3 E5:.5x A5:.5a | r:4 | r:2.5 A5:.5x C6:.5x B5:.5f | r:4 | r:4 | r:4 | r:4'),
           ('p', 'r:4 | r:4 | r:4 | r:4 | C5:4 | D5:4 | E5:2 C5:2 | D5:2 D5:2')],
    'B': [('p', 'A4:4w | B4:4w | B4:4w | C5:4w | A4:4w | B4:4w | r:4 | r:4'),
          ('h', 'r:4 | r:4 | r:4 | r:4 | r:4 | r:4 | C6:.5a r:1 C6:.5a r:.5 B5:.5a r:1 | B5:.5a r:1 B5:2.5w')],
    'C1': [('h', 'F5:.5a r:3.5 | r:2.5 D5:.5x r:.5 G5:.5a | r:4 | r:1.5 C5:.5x D5:.5x E5:.5x r:1 | r:4 | r:4 | B4:.5a r:3.5 | r:2 E5:.5x D5:.5x C5:.5x B4:.5x')],
    'C2': [('h', HOOK_BRASS + ' r:4 | r:2.5 E5:.5x G5:.5x C#6:.5a')],
    'S': [('p', 'F4:4 | G#4:4 | A4:4 | G4:4 | F4:4 | G4:4 | G4:4 | G#4:4'),
          ('h', 'r:4 | r:3 B4:.5x D5:.5a | r:4 | r:3 C#5:.5x E5:.5a | r:4 | r:3 B4:.5x D5:.5a | r:4 | E5:.5a r:1 E5:.5a r:2')],
    'K': [('h', 'A4:.5x C5:.5x E5:.5x A5:1 G5:.5 E5:.5x r:.5 | r:4 | C6:.5x A5:.5x F5:.5x A5:1 G5:.5 F5:.5 r:.5 | E5:.5a r:.5 E5:.5a r:.5 G#5:.5x B5:.5x D6:1f')],
    'C3': [('h', HOOK_BRASS + ' E5:.5 G#5:.5 B5:1 D6:1 C6:.5 B5:.5 | r:2 E5:.5x D5:.5x C5:.5x B4:.5x')],
}

# kime (band hits) per section: list of beats (relative to section) where the whole band hits
KIME = {
    'intro': [0, 2.5, 3.0, 3.5, 4, 5.5, 8, 9.5],
    'B': [24, 25.5, 26.5, 28, 29.5],
    'K': [12, 13],
    'T': [4, 5.5],
}

# drum feel per section
STYLE = {'intro': 'intro', 'T': 'turn', 'A1': 'verse', 'A2': 'verse', 'B': 'pre', 'C1': 'chorus', 'C2': 'chorus',
         'S': 'solo', 'K': 'break', 'C3': 'chorus'}


def seed(*parts):
    return zlib.crc32('/'.join(map(str, parts)).encode())


def timeline():
    """Yields (section_index, name, start_beat, bars as list of [(beat_in_bar, chord)])."""
    out, pos = [], 0.0
    for i, (name, bars) in enumerate(SECTIONS):
        chart = []
        for b in bars:
            chart.append([(0.0, b[0]), (2.0, b[1])] if isinstance(b, tuple) else [(0.0, b)])
        out.append((i, name, pos, chart))
        pos += 4 * len(bars)
    return out, pos


def chord_at(chart, beat):
    bar = int(beat // 4)
    bar = min(bar, len(chart) - 1)
    c = chart[bar][0][1]
    for b0, name in chart[bar]:
        if beat - bar * 4 >= b0 - 1e-9:
            c = name
    return c


# ----------------------------------------------------------------- voicing helpers
SCALE_AM = [9, 11, 0, 2, 4, 5, 7]   # A natural minor pitch classes


def below_in(pcs, m):
    k = m - 1
    while k % 12 not in pcs:
        k -= 1
    return k


def diatonic_below(m, steps, chord):
    pcs = set(SCALE_AM)
    if 'E7' in chord:
        pcs = (pcs - {7}) | {8}
    if 'A7' in chord:
        pcs = (pcs - {0}) | {1}
    k = m
    for _ in range(steps):
        k = below_in(pcs, k)
    return k


def harmonize(top, chord):
    """4-part close voicing under a melody note: tp1, tp2, sax, tb."""
    pcs = chord_pcs(chord)
    if top % 12 in pcs:
        v2 = below_in(pcs, top)
        v3 = below_in(pcs, v2)
        v4 = below_in(pcs, v3)
        if len(pcs) == 3 and v4 % 12 == top % 12:
            v4 = top - 12
    else:
        v2 = diatonic_below(top, 2, chord)
        v3 = below_in(pcs, v2)
        v4 = below_in(pcs, v3)
    return [top, v2, v3, v4 - 12 if v4 > 58 else v4]


def voicing(chord, top_hint, n=4):
    pcs = chord_pcs(chord)
    k = top_hint
    while k % 12 not in pcs:
        k -= 1
    out = [k]
    while len(out) < n:
        out.append(below_in(pcs, out[-1]))
    return out
