"""Builds public/audio/bank.bin (+ bank.json): recorded engine and cabin loops, synthesised cockpit sounds and speech.

usage: python tools/bake_audio.py <cache>
  ONLY=c.,r.klax   keep the present bank and make only the sounds whose names start like this
  <cache>/raw/*.ogg        recordings listed in docs/CREDITS.md
  <cache>/voices/*.onnx    Piper voices "ljspeech" and "norman" (trained on public-domain speech)
needs: numpy scipy piper-tts faster-whisper, ffmpeg
"""
import difflib, json, os, re, subprocess, sys, tempfile
import numpy as np
from scipy.signal import butter, sosfilt, sosfiltfilt, welch, resample_poly

CACHE = sys.argv[1]
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'audio')
SR = 32000
rng = np.random.default_rng(7)
bank = {}
ONLY = tuple(x for x in os.environ.get('ONLY', '').split(',') if x)
if ONLY:
    _old, _bin = json.load(open(f'{OUT}/bank.json')), open(f'{OUT}/bank.bin', 'rb').read()
    bank = {k: (_bin[v['at']:v['at'] + v['n']], {a: b for a, b in v.items() if a not in ('at', 'n')}) for k, v in _old.items()}
wanted = lambda name: not ONLY or name.startswith(ONLY)


def rec(name, a, b, sr=SR):
    """part of a recording, mono"""
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-ss', str(a), '-t', str(b - a), '-i', f'{CACHE}/raw/{name}.ogg',
                          '-ac', '1', '-ar', str(sr), '-f', 'f32le', '-'], capture_output=True, check=True).stdout
    return np.frombuffer(raw, np.float32).astype(np.float64)


def band(x, lo=None, hi=None, order=2):
    if lo and hi: s = butter(order, [lo, hi], 'band', fs=SR, output='sos')
    elif lo: s = butter(order, lo, 'high', fs=SR, output='sos')
    else: s = butter(order, hi, 'low', fs=SR, output='sos')
    return sosfilt(s, x)


def level(x, db=-20):
    return x * 10 ** (db / 20) / (np.sqrt((x ** 2).mean()) + 1e-12)


def steady(x, tau=0.6):
    """even out slow loudness changes so a loop does not pump"""
    e = np.sqrt(sosfiltfilt(butter(1, 1 / tau, 'low', fs=SR, output='sos'), x ** 2).clip(1e-9))
    return x * (e.mean() / np.maximum(e, e.mean() * .5))


def like(x, secs):
    """endless texture with the spectrum of x: random phases make it exactly periodic"""
    f, p = welch(x, SR, nperseg=2048)
    n = int(secs * SR)
    ff = np.fft.rfftfreq(n, 1 / SR)
    m = np.sqrt(np.interp(ff, f, p))
    return np.fft.irfft(m * np.exp(2j * np.pi * rng.random(len(ff))), n)


def noise(n): return rng.standard_normal(n)
def t(secs): return np.arange(int(secs * SR)) / SR
def env(x, a, d):
    k = np.arange(len(x)) / SR
    return x * np.minimum(1, k / a) * np.exp(-k / d)


def put(name, x, kbps=64, loop=False, base=None, peak=None):
    if not wanted(name): return
    x = np.asarray(x, np.float64)
    if peak: x = x / np.abs(x).max() * peak
    x = np.tanh(x * 0.9) / 0.9 if np.abs(x).max() > 0.95 else x
    with tempfile.TemporaryDirectory() as d:
        subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-',
                        '-c:a', 'libmp3lame', '-b:a', f'{kbps}k', f'{d}/o.mp3'],
                       input=x.astype(np.float32).tobytes(), check=True)
        data = open(f'{d}/o.mp3', 'rb').read()
    bank[name] = (data, {'loop': loop, **({'base': base} if base else {})})
    print(f'{name:14s} {len(x) / SR:5.1f}s {len(data) / 1000:6.0f} kB')


def loop(name, x, base=None, kbps=80, db=-20): put(name, level(steady(x), db), kbps, True, base)


# ---------- recorded loops; "base" is the engine speed at which they were recorded ----------
loop('pistonLow', rec('saab', 528, 538), 2260)
loop('pistonMid', rec('saab', 245, 255), 2430)
loop('pistonHigh', rec('saab', 58, 68), 2680)
loop('pistonOut', rec('c172ext', 7.6, 11.2), 1910)
put('pistonStart', level(rec('saab', 0.6, 4.2), -19), 64)

loop('cabinAir', rec('b737', 64, 78))
loop('fans', like(rec('b737', 505, 530), 7))  # texture only: passengers talk here
loop('fanIdle', rec('b737', 441, 453))
loop('gearAir', band(rec('b737', 268, 280), hi=900))
loop('rollout', band(rec('b737', 386, 397), hi=1500))
loop('thrust', band(rec('cit', 368.5, 378), hi=2600))
loop('jetIdle', rec('dstart', 74, 86))
loop('jetPower', rec('dstart', 105, 117))
put('jetStart', level(rec('dstart', 8, 20), -20), 64)
loop('flyover', like(rec('a320ext', 29.5, 33.5), 6))

# ---------- synthesised loops ----------
def pistons(rpm, secs, rough):
    """four cylinders, each a little different, through the colour of the recorded cabin"""
    n = int(secs * SR)
    x = np.zeros(n)
    fire = 60 / rpm * 2 / 4
    cyl = 1 + rough * np.array([0.5, -0.35, 0.2, -0.45])
    k = 0
    pulse = env(noise(int(.035 * SR)) * .35 + np.sin(2 * np.pi * 95 * t(.035)) + .6 * np.sin(2 * np.pi * 190 * t(.035)), .002, .009)
    for i in range(int(secs / fire)):
        j = int((i * fire + rng.normal(0, rough * .0016)) * SR) % n
        a = cyl[i % 4] * (1 + rng.normal(0, rough * .35))
        idx = (j + np.arange(len(pulse))) % n
        x[idx] += pulse * a
    air = like(rec('saab', 100, 110), secs)
    return level(band(x, 25, 2600), -19) + level(air, -31)
def whole(rpm, about):
    """length holding a whole number of engine cycles"""
    c = 120 / rpm
    return round(about / c) * c
loop('pistonIdle', pistons(700, whole(700, 8), 1.0), 700)
loop('pistonFast', pistons(1450, whole(1450, 7), .55), 1450)

w = like(rec('b737', 64, 78), 7)
loop('wind', band(w, 250, 5200) * (1 + .3 * np.sin(2 * np.pi * t(7) / 3.5) * np.sin(2 * np.pi * t(7) / 7)))
b = band(noise(int(6 * SR)), 9, 46)
loop('buffet', b * (1 + .6 * np.sin(2 * np.pi * 11 * t(6))))
# afterburner: low roar with the sharp one-sided pressure steps heard as crackle
n = int(7 * SR)
r = band(noise(n), 28, 420)
c = np.zeros(n)
for j in rng.integers(0, n - 900, 900):
    m = rng.integers(180, 800)
    c[j:j + m] += rng.gamma(2, .5) * np.exp(-np.arange(m) / (m / 4))
loop('burner', level(r, -18) + level(band(c, 40, 3500), -22))
x = np.zeros(int(4 * SR))
for h, a in ((1, 1), (2, .6), (3, .35), (5, .2), (8, .12)): x += a * np.sin(2 * np.pi * 212 * h * t(4) + .8 * np.sin(2 * np.pi * 7 * t(4)))
loop('motor', level(x, -20) + level(band(noise(len(x)), 500, 3000), -30), kbps=48)
# reed stall horn of a light aircraft
x = sum(np.sin(2 * np.pi * 640 * h * t(3) + .35 * np.sin(2 * np.pi * 5 * t(3))) / h ** .8 for h in range(1, 14))
loop('reed', band(x, 500, 5000), kbps=48)
# "cricket" of the airliner stall warning
x = np.zeros(int(1.2 * SR))
for i in range(24):
    j = int(i * .05 * SR); k = t(.032); x[j:j + len(k)] += np.sign(np.sin(2 * np.pi * 2350 * k)) * np.hanning(len(k))
loop('cricket', x, kbps=48)

# ---------- single sounds ----------
def ring(f, d, parts=((1, 1), (2.01, .35), (3.02, .12), (4.2, .06)), secs=1.6):
    k = t(secs)
    return env(sum(a * np.sin(2 * np.pi * f * h * k) * np.exp(-k * h * .8) for h, a in parts), .002, d)
def join(*items):
    n = max(int(a * SR) + len(x) for a, x in items); o = np.zeros(n)
    for a, x in items: o[int(a * SR):int(a * SR) + len(x)] += x
    return o
def knock(f, d, secs=.25, bright=.4):
    k = t(secs)
    return env(np.sin(2 * np.pi * f * k * (1 - .3 * k / secs)) + bright * band(noise(len(k)), 300, 6000), .0008, d)

put('switch', join((0, knock(1900, .006, .08, 1.1)), (.028, .55 * knock(1300, .009, .08, .9))), 64, peak=.6)
put('button', join((0, .7 * knock(900, .007, .08, .6)), (.05, .4 * knock(1500, .005, .06, .7))), 64, peak=.5)
put('tick', knock(2600, .004, .05, .8), 64, peak=.4)
put('detent', join((0, knock(420, .018, .15, .5)), (.03, .5 * knock(900, .01, .1, .8))), 64, peak=.7)
put('clunk', join((0, knock(58, .11, .7, .25)), (.02, .7 * knock(140, .05, .4, .5)), (.16, .5 * knock(75, .08, .4, .3))), 64, peak=.9)
put('thump', join((0, knock(46, .1, .6, .12)), (.03, .5 * knock(88, .05, .3, .3))), 64, peak=.9)
put('joint', join((0, knock(72, .035, .2, .1)), (.004, .3 * knock(210, .02, .1, .4))), 48, peak=.7)
k = t(.55)
sq = band(noise(len(k)), 700, 2600) * .8 + sum(np.sin(2 * np.pi * np.cumsum(f * (1 - .25 * k)) / SR + noise(len(k)) * .25) for f in (820, 1240, 1710)) * .5
put('chirp', env(sq, .012, .13), 64, peak=.8)
put('chime', ring(523, .5), 64, peak=.6)
put('dingdong', join((0, ring(587, .55)), (.62, ring(466, .7))), 64, peak=.55)
one = ring(1180, .11, ((1, 1), (2, .5), (3, .25)), .3)
put('crc', join(*[(i * .32, one) for i in range(6)]), 64, peak=.55)
cav = [784, 1046, 1318, 1568, 0, 1318, 1568]
put('cavalry', join(*[(i * .105, env(sum(np.sin(2 * np.pi * f * h * t(.1)) / h for h in (1, 2, 3)), .004, .12)) for i, f in enumerate(cav) if f]), 64, peak=.5)
k = t(.42)
wh = np.sin(2 * np.pi * np.cumsum(np.interp(k, [0, .42], [420, 1650])) / SR)
put('whoop', join((0, wh * np.minimum(1, (.42 - k) / .02)), (.5, wh * np.minimum(1, (.42 - k) / .02))), 64, peak=.55)
k = t(.34)
bark = env(np.sign(np.sin(2 * np.pi * np.cumsum(150 + 170 * np.exp(-k * 9)) / SR)) * .6 + band(noise(len(k)), 200, 1500), .01, .12)
put('ptu', join(*[(i * .52, bark) for i in range(5)]), 48, peak=.6)
k = t(1.3)
put('light', env(band(noise(len(k)), 25, 700) + 1.2 * np.sin(2 * np.pi * 38 * k), .03, .33), 64, peak=.9)
k = t(3)
x = band(noise(len(k)), 30, 5000) * np.exp(-k / .5) + band(noise(len(k)), 20, 160) * np.exp(-k / 1.1) * 3
for i in range(26):
    j = int(rng.random() ** 2 * 2 * SR); q = ring(rng.uniform(500, 3200), .09, secs=.4) * rng.uniform(.1, .5); x[j:j + len(q)] += q
put('crash', x, 80, peak=.95)
k = t(.9)
put('squeal', env(sum(np.sin(2 * np.pi * f * k + .6 * np.sin(2 * np.pi * 31 * k)) for f in (1460, 2190)) + band(noise(len(k)), 1200, 3000), .1, .35), 48, peak=.35)
put('static', env(band(noise(int(.16 * SR)), 500, 2800), .004, .06), 48, peak=.35)

# ---------- speech ----------
import warnings; warnings.filterwarnings('ignore')
from piper import PiperVoice, SynthesisConfig
V = {k: PiperVoice.load(f'{CACHE}/voices/{k}.onnx') for k in ('ljspeech', 'norman')}
from faster_whisper import WhisperModel
ear = WhisperModel('small.en', compute_type='int8')
HINT = ('Cockpit callouts: fifty, forty, thirty, twenty, ten, retard, minimum, hundred above, V1, rotate, positive climb, sink rate, '
        'glideslope, stall. Cessna 172 Sierra Foxtrot. Raptor 22. Skyforge 320. Los Angeles Tower, runway two five left. Oxnard Tower. Santa Ynez radio. Flaps, gear down, checklist complete.')
NUM = {'2500': 'twentyfivehundred', '1000': 'onethousand', '500': 'fivehundred', '400': 'fourhundred', '300': 'threehundred',
       '200': 'twohundred', '172': 'onseventwo', '320': 'threetwenty', '100': 'onehundred', '50': 'fifty', '40': 'forty', '30': 'thirty',
       '20': 'twenty', '10': 'ten', '22': 'twotwo', '07': 'zeroseven', '08': 'zeroeight', '27': 'twoseven'}
def plain(q):
    q = q.lower().replace(',', '').replace('-', '')
    for a, b in NUM.items(): q = re.sub(rf'\b{a}\b', b, q)
    for a, b in (('one', 'on'), ('vee', 'v'), ('v1', 'von'), ('joo hoo', 'juhu'), ('gee', 'g'), ('takeoff', 'take off')): q = q.replace(a, b)
    return re.sub('[^a-z]', '', q)
def heard(x, sr, hint=HINT):
    y = np.concatenate([np.zeros(6000), resample_poly(x, 16000, sr), np.zeros(8000)]).astype(np.float32)
    return ' '.join(q.text for q in ear.transcribe(y, beam_size=3, initial_prompt=hint)[0])
def tighten(x, sr, keep=.09):
    """shorten pauses inside a line"""
    e = np.convolve(np.abs(x), np.ones(int(.02 * sr)) / int(.02 * sr), 'same') > .025 * np.abs(x).max()
    out, quiet = np.ones(len(x), bool), 0
    for i, v in enumerate(e):
        quiet = 0 if v else quiet + 1
        if quiet > keep * sr: out[i] = False
    return x[out]
def say(name, text, voice, radio=False, speed=1.0, kbps=48, tries=36, ways=()):
    if not wanted(name): return
    """speaks a line several times and keeps the take that a speech recogniser understands best"""
    best = None
    sr = V[voice].config.sample_rate
    for i in range(tries):
        said = (text, *ways)[i // 3 % (1 + len(ways))]
        end = ('', '!', ',')[i % 3] if len(text) < 14 else ''
        a = [c.audio_float_array for c in V[voice].synthesize((said.rstrip('.!,') + end) if end else said, SynthesisConfig(
            length_scale=(1 + .06 * (i % 4)) / speed, noise_scale=.3 + .08 * (i % 5), noise_w_scale=.3 + .1 * (i % 4)))]
        x = np.concatenate(a).astype(np.float64)
        if not radio: x = tighten(x, sr)
        q = heard(x, sr)
        same = lambda s: difflib.SequenceMatcher(None, plain(s), plain(text)).ratio()
        score = same(q)
        if not radio and score > .8: score = (score + same(heard(x, sr, None))) / 2  # also clear without knowing what to expect
        elif not radio: score /= 2
        score -= .5 * max(0, len(x) / sr / (.3 + .085 * len(text)) - 1.25)  # no long pauses
        if best is None or score > best[0] + .02: best = (score, x, q)
        if score > .97: break
    score, x, q = best
    print(f'  "{text}" -> "{q.strip()}" {score:.2f}')
    x = resample_poly(x, SR, sr)
    on = np.where(np.abs(x) > .05 * np.abs(x).max())[0]
    x = x[max(0, on[0] - 300):on[-1] + 1500]
    if radio:
        x = band(band(x, 420, order=3), hi=2700, order=3)
        x = np.tanh(level(x, -11) * 2.2) * .5
        x = x + band(noise(len(x)), 500, 2600) * .012
        k = np.minimum(1, np.arange(len(x)) / 200) * np.minimum(1, np.arange(len(x))[::-1] / 200)
        x *= k
    else:
        x = band(band(x, 170), hi=5200)
        x = np.tanh(level(x, -14) * 1.6) * .7
    put(name, level(x, -17), kbps)

for k, s in {'2500': 'twenty five hundred', '1000': 'one thousand', '500': 'five hundred', '400': 'four hundred', '300': 'three hundred',
             '200': 'two hundred', '100': 'one hundred', '50': 'fifty', '40': 'forty', '30': 'thirty', '20': 'twenty', '10': 'ten',
             'retard': 'retard.', 'above': 'hundred above.', 'minimum': 'minimums.', 'stall': 'stall! stall!',
             'kt100': 'one hundred knots.', 'v1': 'V one.', 'rotate': 'rotate.', 'climb': 'positive climb.'}.items():
    say('v.' + k, s, 'norman', speed=1.15, ways={'v1': ('Vee wun.', 'V1.', 'Vee. One.'), 'retard': ('re tard.', 'ree tard.')}.get(k, ()))
for k, s in {'sink': 'sink rate.', 'pullup': 'pull up!', 'terrain': 'terrain! terrain!', 'gear': 'too low. gear.', 'flaps': 'too low. flaps.',
             'dontsink': "don't sink.", 'glideslope': 'glide slope.', 'bank': 'bank angle. bank angle.', 'overg': 'over gee. over gee.',
             'altitude': 'altitude. altitude.', 'bingo': 'bingo fuel.'}.items():
    say('v.' + k, s, 'ljspeech', speed=1.1)
for k, s in {'c172': 'Cessna one seven two sierra foxtrot,', 'f22': 'Raptor, two two,', 'a320': 'Skyforge three twenty,'}.items():
    say('r.' + k, s, 'ljspeech', True, 1.15, 40)
for k, (n, r) in {'ksba': ('Santa Barbara tower', 'zero seven'), 'vabb': ('Mumbai tower', 'two seven'),
                  'klax': ('Los Angeles tower', 'two five left'), 'koxr': ('Oxnard tower', 'two five'),
                  'kiza': ('Santa Ynez radio', 'zero eight'), 'kcma': ('Camarillo tower', 'two six'),
                  'kvny': ('Van Nuys tower', 'one six right'), 'kbur': ('Burbank tower', 'zero eight'),
                  'ksmo': ('Santa Monica tower', 'two one'), 'klgb': ('Long Beach tower', 'three zero'),
                  'ksna': ('John Wayne tower', 'two zero right'), 'kpmd': ('Palmdale tower', 'two five')}.items():
    say(f'r.{k}.go', f'{n}. Runway {r}, cleared for take off.', 'ljspeech', True, 1.15, 40)
    say(f'r.{k}.land', f'{n}. Runway {r}, cleared to land.', 'ljspeech', True, 1.15, 40)
say('r.welcome', 'welcome. Taxi to parking when ready.', 'ljspeech', True, 1.15, 40)

# on the ground: ramp, tug crew and ground control; the words are in src/sim/ground.ts
for k, s, voice in (('push', 'Pushback approved.', 'ljspeech'), ('engines', 'Brakes released. Clear to start engines.', 'norman'),
                    ('taxi', 'Taxi to the runway. Follow the green lights.', 'ljspeech'),
                    ('stand', 'Welcome. Follow the green lights to your stand.', 'ljspeech'),
                    ('parked', 'Brakes set. Welcome.', 'norman')):
    say('g.' + k, s, voice, True, 1.15, 40)

# the copilot, as a woman and as a man; the words are in src/sim/copilot.ts
for k, s in {'hello': 'Good to go. I will handle gear, flaps, and calls.', 'mycontrol': 'I have control. Sit back and watch.',
             'before': 'Before take off checklist complete.', 'airspeed': 'Airspeed alive.', 'eighty': 'Eighty knots.', 'rotate': 'Rotate.',
             'gearup': 'Positive climb. Gear up.', 'geardown': 'Gear down.', 'flapsup': 'Flaps up.', 'flaps1': 'Flaps one.',
             'flaps2': 'Flaps two.', 'flaps3': 'Flaps three.', 'flapsfull': 'Flaps full.', 'flaps10': 'Flaps ten.',
             'flaps20': 'Flaps twenty.', 'flaps30': 'Flaps thirty.', 'autopilot': 'Autopilot engaged, following the route.',
             'cruise': 'Level at cruise altitude.', 'next': 'Next waypoint.', 'descent': 'Top of descent. Starting down.',
             'speedbrake': 'Speed brake.', 'turnfinal': 'Turning towards the final approach.', 'localizer': 'Lined up with the runway.',
             'landing': 'Landing checklist complete.', 'fast': 'Too fast. Reduce power.', 'slow': 'Too slow. Add power.',
             'low': 'We are low. Level off.', 'high': 'We are high. Descend a little faster.', 'touchdown': 'Touchdown. Brakes.',
             'welcome': 'Welcome to your destination. Nice flight.'}.items():
    for who, voice in (('f', 'ljspeech'), ('m', 'norman')):
        say(f'c.{k}.{who}', s, voice, speed=1.12, tries=14)

os.makedirs(OUT, exist_ok=True)
at, index = 0, {}
with open(f'{OUT}/bank.bin', 'wb') as f:
    for k, (d, m) in bank.items():
        index[k] = {'at': at, 'n': len(d), **{a: b for a, b in m.items() if b}}
        f.write(d); at += len(d)
json.dump(index, open(f'{OUT}/bank.json', 'w'), separators=(',', ':'))
print(f'{at / 1e6:.2f} MB, {len(index)} sounds')
