"""Mix and master the stems of 「街道ロック」 and write the looping game asset."""
import os, sys, json
import numpy as np, soundfile as sf
sys.path.insert(0, os.path.dirname(__file__))
from synth import *
from score import sec

HERE = os.path.dirname(__file__)
STEMS = os.path.join(HERE, 'stems')
OUT = os.path.join(HERE, 'out')
os.makedirs(OUT, exist_ok=True)

LOOP_START = sec(24)            # after intro + turnaround
LOOP_END = sec(24 + 248)        # end of the 62-bar body
PAD = 1.0                       # extra seconds after loopEnd (decoder offsets stay inside identical audio)


def load(name):
    x, sr = sf.read(os.path.join(STEMS, name + '.wav'), always_2d=False)
    assert sr == SR
    return x.T if x.ndim == 2 else x


def mono(x):
    return x.mean(axis=0) if x.ndim == 2 else x


def active_rms(x, floor_db=-45):
    m = np.abs(mono(x))
    win = int(0.4 * SR)
    k = len(m) // win
    blocks = np.sqrt(np.mean(m[:k * win].reshape(k, win) ** 2, axis=1) + 1e-20)
    top = blocks.max()
    act = blocks[blocks > top * 10 ** (floor_db / 20)]
    return float(np.sqrt(np.mean(act ** 2)))


def level(x, target_db):
    return x * 10 ** (target_db / 20) / active_rms(x)


def stereo(x, p=0.0):
    return pan(x, p) if x.ndim == 1 else x


def delay_line(x, t, fb, n):
    d = int(t * SR)
    y = np.zeros_like(x)
    tap = x.copy()
    g = 1.0
    for k in range(1, n + 1):
        g *= fb if k > 1 else 1.0
        sh = np.zeros_like(x)
        sh[d * k:] = tap[:len(x) - d * k]
        y += sh * g
    return y


def limiter(x, ceiling_db=-1.2, look=0.004, rel=0.08):
    c = 10 ** (ceiling_db / 20)
    peak = np.abs(x).max(axis=0)
    L = int(look * SR)
    # running max over the lookahead window
    from scipy.ndimage import maximum_filter1d
    pk = maximum_filter1d(peak, size=2 * L + 1, origin=0)
    need = np.minimum(1.0, c / np.maximum(pk, 1e-9))
    g = np.empty_like(need)
    a = np.exp(-1 / (rel * SR))
    cur = 1.0
    for i in range(len(need)):  # release smoothing
        cur = need[i] if need[i] < cur else a * cur + (1 - a) * need[i]
        g[i] = cur
    return x * g


# section fader rides (dB); a tuple ramps across the section. T/A1 values are shared by both
# occurrences so the loop seam stays identical.
SECTIONS = [('intro', 0, 4), ('T', 4, 6), ('A1', 6, 14), ('A2', 14, 22), ('B', 22, 30), ('C1', 30, 38),
            ('C2', 38, 46), ('S', 46, 54), ('K', 54, 58), ('C3', 58, 66), ('T', 66, 68), ('A1', 68, 76)]
RIDES = {
    'drums': {'A1': -2.5, 'A2': -2.0, 'B': (-2.0, -0.5), 'S': -0.5, 'K': -1.0, 'C3': 0.5},
    'bass': {'A1': -1.5, 'A2': -1.5, 'B': (-1.5, -0.5), 'C3': 0.5},
    'rgtr': {'A1': -3.0, 'A2': -2.5, 'B': (-2.0, -0.5), 'S': -1.0, 'K': -1.0, 'C3': 0.3},
    'lead': {'A1': -1.5, 'A2': -1.5, 'B': (-1.5, -0.3), 'C1': 0.5, 'S': 1.0, 'C3': 0.5},
    'brass': {'A1': -2.0, 'A2': -2.0, 'B': (-1.5, 0.0), 'C2': 0.5, 'S': -1.0, 'K': 1.5, 'C3': 1.0},
    'tamb': {'C3': 0.5},
    'organ': {'C3': 0.5},
    'strings': {'C3': 0.5},
}


def fader(bus, n):
    rides = RIDES.get(bus, {})
    pts = []
    for name, a, b in SECTIONS:
        g = rides.get(name, 0.0)
        g0, g1 = g if isinstance(g, tuple) else (g, g)
        pts += [(a * 1.6 + 0.02, g0), (b * 1.6 - 0.05, g1)]
    t = np.arange(n) / SR
    tt, gg = zip(*pts)
    return 10 ** (np.interp(t, tt, gg) / 20)


def main(final=True):
    n = None
    plate = make_ir(2.6, 1.9, predelay=0.022, lp=7000, seed=11, damp_hi=0.6)
    room = make_ir(1.2, 0.55, predelay=0.004, lp=9000, seed=5, damp_hi=0.4,
                   er=[(0.011, 0.9), (0.017, 0.7), (0.023, 0.6), (0.031, 0.5), (0.042, 0.4), (0.055, 0.3)])
    buses = {}

    # ---------------- drums
    kick = eq(load('dr_kick'), ('hp', 32, 0.7), ('peak', 62, 1.0, 2.5), ('peak', 330, 1.2, -3.5), ('peak', 3500, 1.0, 2.0))
    snare = eq(load('dr_snare'), ('hp', 90, 0.7), ('peak', 210, 1.2, 2.5), ('peak', 900, 1.5, -2.0), ('peak', 5000, 0.9, 2.0))
    hats = eq(load('dr_hats'), ('hp', 400, 0.7), ('hs', 9000, 0.7, 1.5))
    toms = eq(load('dr_toms'), ('hp', 60, 0.7), ('peak', 400, 1.0, -3))
    ride = eq(load('dr_ride'), ('hp', 300, 0.7))
    crash = eq(load('dr_crash'), ('hp', 350, 0.7))
    crash2 = eq(load('dr_crash2'), ('hp', 350, 0.7))
    tamb = load('dr_tamb')
    n = len(kick)
    dr = (stereo(level(kick, -17.5)) + stereo(level(snare, -18.5), 0.0) + stereo(level(hats, -27), 0.35)
          + stereo(level(toms, -21), -0.2) + stereo(level(ride, -26.5), 0.4) + stereo(level(crash, -26), -0.45)
          + stereo(level(crash2, -27), 0.5))
    shells = stereo(level(snare, -18.5)) + stereo(level(toms, -21), -0.2) + 0.25 * stereo(level(kick, -17.5))
    dr = dr + 0.22 * eq(convolve(shells, room), ('hp', 200, 0.7)) + 0.05 * eq(convolve(dr, plate), ('hp', 300, 0.7))
    dr = compress(dr, -16, 2.5, 0.008, 0.12, 6, 2.0)
    dr = tape(dr * 0.9, 1.3) / 0.9
    buses['drums'] = dr
    buses['tamb'] = stereo(level(eq(tamb, ('hp', 3000, 0.7)), -31), 0.55)

    # ---------------- bass
    bass = mono(load('bass'))
    bass = eq(bass, ('hp', 35, 0.7), ('peak', 85, 0.9, 2.0), ('peak', 260, 1.0, -2.5), ('peak', 850, 1.2, 1.5), ('lp', 5000, 0.7))
    bass = compress(level(bass, -16), -20, 4, 0.006, 0.1, 6, 0)
    buses['bass'] = stereo(level(bass, -16.5))

    # ---------------- rhythm guitars (double tracked, wide)
    g0 = eq(mono(load('rgtr0')), ('hp', 110, 0.7), ('peak', 320, 1.0, -2.5), ('peak', 3000, 1.0, 1.0), ('lp', 8500, 0.7))
    g1 = eq(mono(load('rgtr1')), ('hp', 110, 0.7), ('peak', 320, 1.0, -2.5), ('peak', 3000, 1.0, 1.0), ('lp', 8500, 0.7))
    rg = stereo(level(g0, -23.5), -0.72) + stereo(level(g1, -23.5), 0.72)
    buses['rgtr'] = rg + 0.06 * eq(convolve(rg, room), ('hp', 300, 0.7))

    # ---------------- lead guitar (the voice of the song)
    lead = mono(load('lead'))
    lead = eq(lead, ('hp', 140, 0.7), ('peak', 750, 1.0, 1.0), ('peak', 2600, 1.2, 1.5), ('lp', 9000, 0.7))
    lead = compress(level(lead, -16), -20, 2.5, 0.01, 0.15, 6, 0)
    lead = level(lead, -15.5)
    beat = 60 / 150
    dl = delay_line(eq(lead, ('hp', 400, 0.7), ('lp', 3500, 0.7)), beat * 1.0, 0.3, 4)
    lead_st = stereo(lead, -0.06)
    lead_st = lead_st + 0.16 * np.stack([dl * 1.0, np.roll(dl, int(0.012 * SR))]) * np.array([[0.6], [1.0]])
    lead_st = lead_st + 0.20 * eq(convolve(lead, plate), ('hp', 300, 0.7))
    buses['lead'] = lead_st

    # ---------------- brass section
    tp1, tp2, sax, tb = (load('brass_' + v) for v in ['tp1', 'tp2', 'sax', 'tb'])
    br = (stereo(level(tp1, -21), 0.18) + stereo(level(tp2, -23), 0.38) + stereo(level(sax, -23), -0.22)
          + stereo(level(tb, -24.5), -0.42))
    br = eq(br, ('hp', 110, 0.7), ('peak', 3200, 1.0, 1.0))
    br = compress(br, -18, 2.5, 0.004, 0.1, 6, 1.0)
    br = br + 0.24 * eq(convolve(br, plate), ('hp', 300, 0.7)) + 0.12 * eq(convolve(br, room), ('hp', 250, 0.7))
    buses['brass'] = br

    # ---------------- keys / strings
    org = eq(load('organ'), ('hp', 160, 0.7), ('lp', 6500, 0.7), ('peak', 2500, 1.0, -2))
    org = level(org, -28)
    buses['organ'] = org + 0.15 * eq(convolve(org, plate), ('hp', 300, 0.7))
    st = mono(load('strings'))
    st = level(st, -27)
    st2 = np.stack([st, np.concatenate([np.zeros(int(0.013 * SR)), st[:-int(0.013 * SR)]])])
    buses['strings'] = st2 * 0.8 + 0.35 * eq(convolve(st, plate), ('hp', 300, 0.7))

    for k in buses:
        buses[k] = buses[k] * fader(k, buses[k].shape[-1])
    for k, v in buses.items():
        print(f'  bus {k:8s} active rms {db(active_rms(v)):6.1f} dBFS  peak {db(np.abs(v).max()):5.1f}')

    mix = sum(buses.values())
    np.save(os.path.join(OUT, 'premaster.npy'), mix.astype(np.float32))
    return master(mix, final)


def master(mix, final=True):
    import pyloudnorm as pyln
    meter = pyln.Meter(SR)
    mix = eq(mix, ('hp', 28, 0.7))
    # glue compression: gentle, slow attack keeps drum transients
    lufs = meter.integrated_loudness(mix.T)
    mix = mix * 10 ** ((-20 - lufs) / 20)
    mix = compress(mix, -15, 2.0, 0.02, 0.25, 8, 1.0)
    mix = tape(mix * 1.1, 1.15) / 1.1
    mix = eq(mix, ('ls', 110, 0.7, 1.0), ('peak', 320, 0.8, -1.0), ('hs', 9500, 0.7, 1.5))
    lufs = meter.integrated_loudness(mix.T)
    mix = mix * 10 ** ((-14.0 - lufs) / 20)
    mix = limiter(mix, -1.3)
    lufs = meter.integrated_loudness(mix.T)
    print(f'  master: {lufs:.1f} LUFS, sample peak {db(np.abs(mix).max()):.2f} dBFS')
    i0, i1 = int(round(LOOP_START * SR)), int(round(LOOP_END * SR))
    pad = int(PAD * SR)
    # seam check: the audio around both loop points must be the same performance
    a = mix[:, i0 - int(0.4 * SR): i0 + pad]
    b = mix[:, i1 - int(0.4 * SR): i1 + pad]
    res = db(rms(a - b)) - db(rms(a))
    print(f'  seam residual {res:.1f} dB relative (lower is better)')
    song = mix[:, :i1 + pad]
    if final:
        sf.write(os.path.join(OUT, 'kaido-rock.wav'), song.T.astype(np.float32), SR, subtype='FLOAT')
        json.dump({'loopStart': LOOP_START, 'loopEnd': LOOP_END, 'length': song.shape[1] / SR, 'lufs': lufs,
                   'seam_residual_db': res}, open(os.path.join(OUT, 'loop.json'), 'w'), indent=1)
    return song, res


def mp3(song, kbps=192):
    import lameenc
    enc = lameenc.Encoder()
    enc.set_bit_rate(kbps); enc.set_in_sample_rate(SR); enc.set_channels(2); enc.set_quality(2)
    pcm = (np.clip(song.T, -1, 1) * 32767).astype('<i2').tobytes()
    data = enc.encode(pcm) + enc.flush()
    path = os.path.join(OUT, 'kaido-rock.mp3')
    open(path, 'wb').write(data)
    print(f'  mp3: {len(data) / 1e6:.2f} MB')
    return path


if __name__ == '__main__':
    song, res = main()
    mp3(song)
