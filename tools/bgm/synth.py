"""Offline instrument synthesis for the 電飾街道 BGM. Everything here is generated from scratch."""
import numpy as np
from numba import njit
from scipy import signal

SR = 48000


# ---------------------------------------------------------------- filters
def _biquad(kind, f, q=0.707, gain_db=0.0, sr=SR):
    A = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / sr
    cw, sw = np.cos(w), np.sin(w)
    alpha = sw / (2 * q)
    if kind == 'lp':
        b = [(1 - cw) / 2, 1 - cw, (1 - cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'hp':
        b = [(1 + cw) / 2, -(1 + cw), (1 + cw) / 2]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'bp':
        b = [alpha, 0, -alpha]; a = [1 + alpha, -2 * cw, 1 - alpha]
    elif kind == 'peak':
        b = [1 + alpha * A, -2 * cw, 1 - alpha * A]; a = [1 + alpha / A, -2 * cw, 1 - alpha / A]
    elif kind == 'ls':
        sq = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) - (A - 1) * cw + sq), 2 * A * ((A - 1) - (A + 1) * cw), A * ((A + 1) - (A - 1) * cw - sq)]
        a = [(A + 1) + (A - 1) * cw + sq, -2 * ((A - 1) + (A + 1) * cw), (A + 1) + (A - 1) * cw - sq]
    elif kind == 'hs':
        sq = 2 * np.sqrt(A) * alpha
        b = [A * ((A + 1) + (A - 1) * cw + sq), -2 * A * ((A - 1) + (A + 1) * cw), A * ((A + 1) + (A - 1) * cw - sq)]
        a = [(A + 1) - (A - 1) * cw + sq, 2 * ((A - 1) - (A + 1) * cw), (A + 1) - (A - 1) * cw - sq]
    else:
        raise ValueError(kind)
    b = np.array(b) / a[0]; a = np.array(a) / a[0]
    return b, a


def filt(x, kind, f, q=0.707, gain_db=0.0):
    b, a = _biquad(kind, f, q, gain_db)
    return signal.lfilter(b, a, x, axis=-1)


def eq(x, *bands):
    for band in bands:
        x = filt(x, *band)
    return x


def onepole_lp(x, f):
    a = np.exp(-2 * np.pi * f / SR)
    return signal.lfilter([1 - a], [1, -a], x)


def pan(mono, p):
    """p in [-1, 1]; constant-power."""
    th = (p + 1) * np.pi / 4
    return np.stack([mono * np.cos(th), mono * np.sin(th)])


def db(x):
    return 20 * np.log10(max(1e-12, x))


def rms(x):
    return float(np.sqrt(np.mean(np.square(x)) + 1e-20))


# ---------------------------------------------------------------- Karplus-Strong string
@njit(cache=True)
def _ks(freq, t60, exc, lpc, sr):
    n = freq.shape[0]
    L = 16384
    M = L - 1
    buf = np.zeros(L)
    out = np.zeros(n)
    s = 0.0
    for i in range(n):
        f = freq[i]
        a = lpc[i]
        w = 2 * np.pi * f / sr
        pd = np.arctan2(a * np.sin(w), 1 - a * np.cos(w)) / w
        N = sr / f - pd
        rp = i - N
        ip = int(np.floor(rp))
        d = rp - ip
        x0 = buf[(ip - 1) & M]; x1 = buf[ip & M]; x2 = buf[(ip + 1) & M]; x3 = buf[(ip + 2) & M]
        v = x1 + d * (0.5 * (x2 - x0) + d * ((x0 - 2.5 * x1 + 2 * x2 - 0.5 * x3) + d * (1.5 * (x1 - x2) + 0.5 * (x3 - x0))))
        g = 10.0 ** (-3.0 / (t60[i] * f))
        s = (1 - a) * v + a * s
        y = g * s + exc[i]
        buf[i & M] = y
        out[i] = y
    return out


def pluck_burst(f, vel, bright, pickpos, rng, soft=False):
    P = max(4, int(SR / f))
    e = rng.standard_normal(P)
    # brighter, harder picks keep more high end
    cut = 600 + 7000 * bright * (0.4 + 0.6 * vel)
    e = onepole_lp(e, cut)
    k = max(1, int(pickpos * P))
    e = e - np.concatenate([np.zeros(k), e[:-k]])
    e *= np.hanning(P * 2)[P:] ** 0.3 if soft else 1.0
    e = e / (np.max(np.abs(e)) + 1e-9)
    return e * vel


class StringVoice:
    """One monophonic string. Notes: dicts with t (sec), d (sec), m (midi float), v (0..1),
    leg (legato from previous), bend (semitones up from below), bt (bend time), vib (semitones), slide (semis)."""

    def __init__(self, n, bright=0.6, lp=0.25, sustain=3.0, mute_t60=0.06, pickpos=0.18, seed=0):
        self.n = n
        self.freq = np.full(n, 110.0)
        self.t60 = np.full(n, mute_t60)
        self.exc = np.zeros(n)
        self.lpc = np.full(n, lp)
        self.bright = bright
        self.sustain = sustain
        self.mute_t60 = mute_t60
        self.pickpos = pickpos
        self.rng = np.random.default_rng(seed)

    def note(self, t, d, m, v=0.8, leg=False, bend=0.0, bt=0.12, vib=0.0, vibrate=5.6, slide=0.0, ring=None,
             sustain=None, hammer=0.35, vibdelay=0.22, release=None, bright=None, pickpos=None, seed=None):
        rng = self.rng if seed is None else np.random.default_rng(seed)
        t = max(0.0, t)
        i0 = int(t * SR)
        i1 = min(self.n, int((t + d) * SR))
        if i0 >= self.n:
            return
        L = i1 - i0
        tt = np.arange(L) / SR
        pitch = np.full(L, float(m))
        if bend:
            # crying bend: starts low, eases into the target
            pitch -= bend * np.exp(-np.maximum(0, tt) / max(1e-3, bt / 3)) * (tt < bt * 3)
            pitch = np.where(tt < bt * 3, pitch, m)
        if slide:
            sl = np.clip(tt / 0.07, 0, 1)
            pitch -= slide * (1 - sl) ** 2
        if release:
            # bend release at the end (r semitones down over last 0.15 s)
            rr = np.clip((tt - (d - 0.18)) / 0.15, 0, 1)
            pitch -= release * rr ** 1.5
        if vib:
            ramp = np.clip((tt - vibdelay) / 0.35, 0, 1)
            rate = vibrate * (1 + 0.04 * np.sin(2 * np.pi * 0.7 * tt))
            ph = 2 * np.pi * np.cumsum(rate) / SR
            pitch += vib * ramp * np.sin(ph) * (0.5 + 0.5 * ramp)
        f = 440.0 * 2 ** ((pitch - 69) / 12)
        self.freq[i0:i1] = f
        # hold the pitch after the note until the next note (so tails keep their pitch)
        tail = min(self.n, i1 + int(0.6 * SR))
        self.freq[i1:tail] = f[-1] if L else self.freq[i0]
        sus = sustain or self.sustain
        self.t60[i0:i1] = sus
        rel = self.mute_t60 if ring is None else ring
        self.t60[i1:tail] = rel
        if not leg:
            # pick contact damps the previous vibration
            a = max(0, i0 - int(0.004 * SR))
            self.t60[a:i0] = 0.015
            e = pluck_burst(f[0], v, self.bright if bright is None else bright,
                            (pickpos or self.pickpos) * (0.9 + 0.2 * rng.random()), rng)
            j = min(self.n, i0 + len(e))
            self.exc[i0:j] += e[:j - i0]
        elif hammer:
            e = pluck_burst(f[0], v * hammer, self.bright * 0.6, 0.5, rng, soft=True)
            j = min(self.n, i0 + len(e))
            self.exc[i0:j] += e[:j - i0]

    def render(self):
        return _ks(self.freq, self.t60, self.exc, self.lpc, float(SR))


def pickup(x, res=3200, q=1.6, gain=4.0, lp=7000):
    return eq(x, ('hp', 70, 0.7), ('peak', res, q, gain), ('lp', lp, 0.7))


# ---------------------------------------------------------------- additive brass
@njit(cache=True)
def _additive(phase, env, bright, amps, gamma):
    n = phase.shape[0]
    K = amps.shape[0]
    out = np.zeros(n)
    for i in range(n):
        b = bright[i]
        lb = np.log(max(b, 1e-6))
        acc = 0.0
        for k in range(K):
            if amps[k] == 0.0:
                continue
            acc += amps[k] * np.exp(k * gamma * lb) * np.sin((k + 1) * phase[i])
        out[i] = acc * env[i]
    return out


BRASS_TONE = {
    #        attack  gamma  slope  vib   vibrate breath  eq
    'tp':  dict(att=0.016, gamma=0.42, slope=0.55, vib=0.10, rate=5.3, breath=0.035,
                eq=[('hp', 180, 0.7), ('peak', 1350, 0.9, 5.0), ('peak', 2900, 1.4, 2.5), ('lp', 9000, 0.7)]),
    'sax': dict(att=0.022, gamma=0.30, slope=0.75, vib=0.16, rate=5.0, breath=0.07,
                eq=[('hp', 110, 0.7), ('peak', 520, 1.0, 3.0), ('peak', 1600, 1.2, 4.0), ('peak', 2900, 2.0, 2.0), ('lp', 7000, 0.7)]),
    'tb':  dict(att=0.024, gamma=0.50, slope=0.60, vib=0.06, rate=5.0, breath=0.03,
                eq=[('hp', 70, 0.7), ('peak', 560, 0.9, 4.5), ('peak', 1250, 1.2, 2.0), ('lp', 5200, 0.7)]),
}


def brass_note(kind, m, d, v, art='ten', rng=None, detune=0.0):
    """Returns mono buffer and the sample offset of the note start inside it (for pre-onset scoops)."""
    P = BRASS_TONE[kind]
    rng = rng or np.random.default_rng()
    f0 = 440.0 * 2 ** ((m - 69) / 12)
    stab = art in ('stab', 'acc')
    rel = 0.045 if stab else 0.09
    extra = 0.45 if art == 'fall' else 0.0
    T = d + rel + extra
    n = int(T * SR)
    t = np.arange(n) / SR
    att = P['att'] * (0.75 if stab else 1.0)
    # amplitude: quick rise, bite overshoot, then sustain (optional swell)
    rise = 1 - np.exp(-t / att)
    bite = 1 + (0.55 if stab else 0.3) * np.exp(-t / 0.05)
    if art == 'swell':
        sus = 0.35 + 0.75 * np.clip(t / max(0.05, d), 0, 1) ** 1.6
        bite = 1 + 0.15 * np.exp(-t / 0.05)
    elif art == 'fp':
        sus = 0.4 + 0.6 * np.clip((t - 0.15) / max(0.05, d - 0.15), 0, 1) ** 2
        sus = np.where(t < 0.15, 1 - 0.6 * t / 0.15, sus)
    elif stab:
        sus = np.exp(-t / (0.35 if art == 'acc' else 0.6))
    else:
        sus = 1 - 0.12 * np.clip(t / 1.2, 0, 1)
    env = rise * bite * sus
    off = np.clip((t - d) / rel, 0, 1)
    env *= np.where(t > d, (1 - off) ** 2, 1.0)
    # pitch: lip scoop at onset, delayed vibrato, slow drift, optional fall/doit
    pitch = np.full(n, float(m)) + detune
    pitch -= (0.45 if kind != 'sax' else 0.6) * np.exp(-t / 0.022)
    if not stab and d > 0.35:
        ramp = np.clip((t - 0.28) / 0.3, 0, 1)
        pitch += P['vib'] * ramp * np.sin(2 * np.pi * P['rate'] * t + rng.random() * 6)
    drift = np.cumsum(rng.standard_normal(n // 480 + 2))[:n // 480 + 2]
    drift = np.interp(t, np.arange(len(drift)) * 0.01, drift - drift.mean()) * 0.004
    pitch += drift
    if art == 'fall':
        ft = np.clip((t - d * 0.6) / (0.42 + d * 0.3), 0, 1)
        pitch -= 7 * ft ** 1.7
        env *= np.where(t > d * 0.6, 1 - ft ** 1.2, 1)
        env[t > d * 0.6] *= 1.0
    f = 440.0 * 2 ** ((pitch - 69) / 12)
    phase = 2 * np.pi * np.cumsum(f) / SR + rng.random() * 6
    K = int(min(40, 11000 / f0))
    k = np.arange(1, K + 1)
    amps = k ** (-P['slope']) * (1 - 0.15 * (k % 2 == 0) * (kind == 'tb'))
    amps = amps / amps.sum()
    vel = 0.35 + 0.65 * v
    bright = np.clip(env / (1.0 + 0.55) * vel * (1.15 if stab else 1.0), 1e-4, 1.0)
    y = _additive(phase, env * vel, bright, amps.astype(np.float64), P['gamma'])
    # breath / air: strongest at the onset
    nz = rng.standard_normal(n)
    nz = filt(nz, 'bp', min(9000, max(800, f0 * 4)), 0.8)
    air = P['breath'] * (np.exp(-t / 0.03) * 2.5 + 0.4) * env * vel
    y = y + nz * air
    for band in P['eq']:
        y = filt(y, *band)
    return y.astype(np.float64)


# ---------------------------------------------------------------- organ (tonewheel + rotary)
def organ_chord(midis, d, v, drawbars=(8, 8, 8, 6, 0, 0, 0, 0, 0)):
    n = int((d + 0.06) * SR)
    t = np.arange(n) / SR
    ratios = [0.5, 1.5, 1, 2, 3, 4, 5, 6, 8]
    y = np.zeros(n)
    for m in midis:
        f = 440.0 * 2 ** ((m - 69) / 12)
        for r, dbv in zip(ratios, drawbars):
            if dbv and f * r < 12000:
                y += 10 ** ((dbv - 8) * 3 / 20) * np.sin(2 * np.pi * f * r * t + np.random.random() * 6)
    env = np.clip(t / 0.006, 0, 1) * np.where(t > d, np.clip(1 - (t - d) / 0.05, 0, 1), 1)
    click = np.random.standard_normal(n) * np.exp(-t / 0.003) * 0.15
    return (y * env / (len(midis) * 3) + filt(click, 'bp', 2500, 0.7)) * v


def leslie(x, speed_curve):
    """speed_curve: per-sample rotor speed in Hz (horn). Returns stereo."""
    n = len(x)
    horn_ph = 2 * np.pi * np.cumsum(speed_curve) / SR
    drum_ph = 2 * np.pi * np.cumsum(speed_curve * 0.86) / SR
    lo = filt(x, 'lp', 800, 0.7)
    hi = x - lo
    out = np.zeros((2, n))
    idx = np.arange(n)
    for c, off in enumerate([0, np.pi / 2]):
        dh = 0.00035 * SR * (1 + np.sin(horn_ph + off))
        dd = 0.0002 * SR * (1 + np.sin(drum_ph + off + 1))
        hh = np.interp(idx - dh - 40, idx, hi) * (0.72 + 0.28 * np.sin(horn_ph + off))
        ll = np.interp(idx - dd - 40, idx, lo) * (0.85 + 0.15 * np.sin(drum_ph + off + 1))
        out[c] = hh + ll
    return np.tanh(out * 1.6) / 1.6


# ---------------------------------------------------------------- string ensemble
@njit(cache=True)
def _saw_blep(freq, sr, ph0):
    n = freq.shape[0]
    out = np.zeros(n)
    ph = ph0
    for i in range(n):
        dt = freq[i] / sr
        ph += dt
        if ph >= 1.0:
            ph -= 1.0
        v = 2 * ph - 1
        if ph < dt:
            x = ph / dt
            v -= x + x - x * x - 1
        elif ph > 1 - dt:
            x = (ph - 1) / dt
            v -= x * x + x + x + 1
        out[i] = v
    return out


def string_note(m, d, v, rng, voices=5, att=0.28, rel=0.45):
    n = int((d + rel) * SR)
    t = np.arange(n) / SR
    y = np.zeros(n)
    f0 = 440.0 * 2 ** ((m - 69) / 12)
    for k in range(voices):
        cents = (k - (voices - 1) / 2) * 7 + rng.normal(0, 2)
        vib = 0.06 * np.sin(2 * np.pi * (5.2 + rng.random() * 0.6) * t + rng.random() * 6) * np.clip((t - 0.3) / 0.4, 0, 1)
        f = f0 * 2 ** ((cents / 100 + vib / 12))
        y += _saw_blep(f, float(SR), rng.random())
    y /= voices
    env = (1 - np.exp(-t / (att / 3))) * np.where(t > d, np.exp(-(t - d) / (rel / 3)), 1)
    y = eq(y * env * v, ('lp', 3600, 0.6), ('lp', 6000, 0.7), ('hp', 160, 0.7), ('peak', 1200, 1.0, 2.0))
    return y


# ---------------------------------------------------------------- drums
def _env(t, dec):
    return np.exp(-t / dec)


def kick(v, rng):
    n = int(0.55 * SR); t = np.arange(n) / SR
    f = 50 + 75 * np.exp(-t / 0.016) + 10 * np.exp(-t / 0.09)
    ph = 2 * np.pi * np.cumsum(f) / SR
    body = np.sin(ph) * _env(t, 0.20) * (1 + 0.3 * _env(t, 0.03))
    shell = filt(rng.standard_normal(n), 'bp', 95, 3) * _env(t, 0.09) * 0.8
    beater = filt(rng.standard_normal(n), 'bp', 2200, 0.8) * _env(t, 0.004) * (0.5 + 0.6 * v)
    y = body + shell + beater * 0.9
    y = np.tanh(y * 1.4) / np.tanh(1.4)
    return eq(y, ('peak', 3200, 1.2, 2.5), ('peak', 380, 1.2, -4)) * (0.55 + 0.45 * v)


def snare(v, rng, tune=1.0):
    n = int(0.45 * SR); t = np.arange(n) / SR
    f0 = 192 * tune * (1 + 0.006 * rng.standard_normal())
    ratios = [1, 1.59, 2.14, 2.30, 2.65, 2.92, 3.16, 3.50]
    amps = [1, .55, .42, .35, .28, .22, .18, .14]
    decs = [.11, .07, .05, .045, .04, .035, .03, .025]
    body = np.zeros(n)
    bend = 1 + 0.07 * _env(t, 0.012)
    for r, a, dc in zip(ratios, amps, decs):
        body += a * np.sin(2 * np.pi * np.cumsum(f0 * r * bend) / SR + rng.random() * 6) * _env(t, dc)
    hard = 0.3 + 0.7 * v
    wires = rng.standard_normal(n)
    wires = eq(wires, ('hp', 1400 - 500 * v, 0.7), ('peak', 4800, 0.8, 3), ('lp', 6500 + 5000 * v, 0.7))
    wires *= (1 - np.exp(-t / 0.0015)) * _env(t, 0.06 + 0.13 * v)
    stick = filt(rng.standard_normal(n), 'hp', 2500) * _env(t, 0.0012) * hard
    y = body * 0.75 + wires * (0.55 + 0.6 * v) + stick * 0.6
    y = np.tanh(y * 1.2)
    return y * (0.25 + 0.75 * v) ** 1.3


def tom(v, rng, f0):
    n = int(0.8 * SR); t = np.arange(n) / SR
    bend = 1 + 0.12 * _env(t, 0.05)
    y = np.zeros(n)
    for r, a, dc in [(1, 1, .32), (1.5, .35, .16), (1.98, .2, .1), (2.44, .12, .07)]:
        y += a * np.sin(2 * np.pi * np.cumsum(f0 * r * bend) / SR) * _env(t, dc * (1 + 0.3 * (110 / f0)))
    y += filt(rng.standard_normal(n), 'bp', 2500, 0.8) * _env(t, 0.003) * 0.4
    return np.tanh(y * 1.3) * (0.35 + 0.65 * v)


_HAT_F = [3205, 4157, 5113, 6239, 7425, 8740, 10123, 11590]


def hat(v, rng, open_=0.0, pedal=False):
    dec = 0.035 + 0.06 * open_ + (0.35 * open_ ** 2) if not pedal else 0.025
    n = int(min(1.2, dec * 7 + 0.02) * SR); t = np.arange(n) / SR
    nz = rng.standard_normal(n)
    metal = np.zeros(n)
    for f in _HAT_F:
        metal += filt(nz, 'bp', f * (0.98 + 0.04 * rng.random()), 9)
    sq = np.zeros(n)
    for f in [205.3, 304.4, 369.6, 522.7, 540.0, 800.0]:
        sq += np.sign(np.sin(2 * np.pi * f * 1.37 * t + rng.random() * 6))
    sq = filt(sq, 'hp', 7000, 0.7)
    air = filt(nz, 'hp', 6500, 0.7)
    y = metal * 0.55 + air * 0.6 + sq * 0.05
    env = (1 - np.exp(-t / 0.0008)) * _env(t, dec)
    y = y * env
    if pedal:
        y = filt(y, 'lp', 7000)
    y = eq(y, ('hp', 3000 if not pedal else 1500, 0.7), ('hs', 9000, 0.7, -2 + 3 * v))
    return y * (0.2 + 0.8 * v) ** 1.2


def cymbal(v, rng, kind='crash'):
    dur = 3.2 if kind == 'crash' else 2.2
    n = int(dur * SR); t = np.arange(n) / SR
    y = np.zeros(n)
    nparts = 70
    fr = np.exp(rng.uniform(np.log(380), np.log(9500), nparts))
    for f in fr:
        dc = (1.6 if kind == 'crash' else 1.2) * (500 / f) ** 0.35 * rng.uniform(0.6, 1.3)
        a = rng.uniform(0.3, 1.0) * (f / 1000) ** -0.25
        fm = f * (1 + 0.002 * np.sin(2 * np.pi * rng.uniform(1, 6) * t))
        y += a * np.sin(2 * np.pi * np.cumsum(fm) / SR + rng.random() * 6) * _env(t, dc)
    y /= nparts ** 0.5
    wash = filt(rng.standard_normal(n), 'hp', 3500 if kind == 'crash' else 5000, 0.7)
    wash *= _env(t, 1.1 if kind == 'crash' else 0.7) * (1 - np.exp(-t / 0.004))
    y = y * 0.45 + wash * (0.55 if kind == 'crash' else 0.3)
    if kind == 'ride':
        bell = sum(np.sin(2 * np.pi * f * t) * _env(t, dc) for f, dc in [(612, 1.0), (1490, .7), (2410, .5), (3550, .35)])
        y += bell * 0.18 * (0.5 + v)
        y += filt(rng.standard_normal(n), 'bp', 6000, 1.2) * _env(t, 0.006) * 0.5
    # darker as it decays
    y_dark = filt(y, 'lp', 5000)
    mix = np.clip(t / 1.5, 0, 1)
    y = y * (1 - mix * 0.5) + y_dark * mix * 0.5
    y = filt(y, 'hp', 300, 0.7)
    return y * (0.3 + 0.7 * v)


def tambourine(v, rng):
    n = int(0.35 * SR); t = np.arange(n) / SR
    y = np.zeros(n)
    for k in range(6):
        off = int(rng.uniform(0, 0.014) * SR)
        nz = rng.standard_normal(n - off)
        tt = t[:n - off]
        j = sum(filt(nz, 'bp', f * rng.uniform(0.95, 1.05), 14) for f in (5600, 7900, 10400, 12600))
        y[off:] += j * _env(tt, 0.07 + 0.05 * rng.random()) * rng.uniform(0.5, 1)
    y = filt(y, 'hp', 4000)
    return y * (0.25 + 0.75 * v) / 3


# ---------------------------------------------------------------- reverbs
def make_ir(seconds, rt60, predelay=0.012, lp=6000, er=None, seed=1, damp_hi=0.5):
    rng = np.random.default_rng(seed)
    n = int(seconds * SR)
    t = np.arange(n) / SR
    out = np.zeros((2, n))
    for c in range(2):
        nz = rng.standard_normal(n)
        env = 10 ** (-3 * t / rt60)
        tail = nz * env * (1 - np.exp(-t / 0.01))
        bright = filt(tail, 'lp', lp)
        dark = filt(tail, 'lp', lp * 0.35)
        mix = np.clip(t / rt60, 0, 1) * damp_hi
        tail = bright * (1 - mix) + dark * mix
        if er:
            for (dt, g) in er:
                k = int((dt * (1 + 0.07 * (c * 2 - 1))) * SR)
                if k < n:
                    tail[k] += g * (1 if rng.random() > 0.5 else -1)
        out[c] = np.concatenate([np.zeros(int(predelay * SR)), tail])[:n]
    out /= np.sqrt(np.sum(out ** 2) / 2)
    return out


def convolve(x, ir):
    if x.ndim == 1:
        x = np.stack([x, x])
    n = x.shape[1]
    return np.stack([signal.fftconvolve(x[c], ir[c])[:n] for c in range(2)])


def tape(x, drive=1.4):
    return np.tanh(x * drive) / np.tanh(drive)


@njit(cache=True)
def _comp_gain(det, sr, thr_db, ratio, att, rel, knee):
    n = det.shape[0]
    g = np.zeros(n)
    ga = np.exp(-1.0 / (att * sr)); gr = np.exp(-1.0 / (rel * sr))
    env = 0.0
    for i in range(n):
        x = det[i]
        coef = ga if x > env else gr
        env = coef * env + (1 - coef) * x
        lvl = 20 * np.log10(env + 1e-9)
        over = lvl - thr_db
        if over < -knee / 2:
            red = 0.0
        elif over > knee / 2:
            red = over * (1 - 1 / ratio)
        else:
            red = (1 - 1 / ratio) * (over + knee / 2) ** 2 / (2 * knee)
        g[i] = 10 ** (-red / 20)
    return g


def compress(x, thr_db=-18, ratio=3, att=0.01, rel=0.12, knee=6, makeup=0.0):
    det = np.abs(x).max(axis=0) if x.ndim == 2 else np.abs(x)
    g = _comp_gain(det.astype(np.float64), float(SR), thr_db, ratio, att, rel, knee)
    return x * g * 10 ** (makeup / 20)
