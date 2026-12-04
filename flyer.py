# 5MWD Founding Family voice flyers: render engine (1080x1920, 30fps)
# usage: python3 flyer.py plan.json out.mp4
import sys, json, math, random, subprocess, os
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter

W, H, FPS = 1080, 1920, 30
NAVY = (27, 42, 107); ORANGE = (232, 85, 31); GOLD = (255, 196, 46); CREAM = (255, 249, 238); WHITE = (255, 255, 255)
PLAN = json.load(open(sys.argv[1])); OUT = sys.argv[2]
QA = [float(x) for x in sys.argv[3:]]
FONT = 'Montserrat.ttf'
_fc = {}
def F(s, wt='ExtraBold'):
    k = (int(s), wt)
    if k not in _fc:
        f = ImageFont.truetype(FONT, int(s))
        try: f.set_variation_by_name(wt)
        except Exception: pass
        _fc[k] = f
    return _fc[k]
def clamp(x, a=0.0, b=1.0): return max(a, min(b, x))
def ease(x): x = clamp(x); return x * x * (3 - 2 * x)
def back(x): x = clamp(x); c = 1.7; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2

TOTAL = PLAN['total']
# ---------- images & camera ----------
IMGS = {}
def img(name):
    if name not in IMGS:
        im = Image.open(name).convert('RGB'); IMGS[name] = im.resize((im.width * 2, im.height * 2), Image.LANCZOS)
    return IMGS[name]
SHOTS = PLAN['shots']  # [{t0,t1,img,keys:[[t,z,cx,cy],...]}], keys t relative to shot start
def cam_at(keys, t):
    if t <= keys[0][0]: return keys[0][1:]
    for a, b in zip(keys, keys[1:]):
        if a[0] <= t <= b[0]:
            u = ease((t - a[0]) / max(1e-6, b[0] - a[0])); return [a[i] + (b[i] - a[i]) * u for i in (1, 2, 3)]
    return keys[-1][1:]
def render_shot(s, t):
    BIG = img(s['img']); SW, SH = BIG.size
    z, cx, cy = cam_at(s['keys'], t - s['t0'])
    vw = SW / z; vh = vw * H / W
    if vh > SH: vh = SH; vw = vh * W / H
    x0 = clamp(cx * SW - vw / 2, 0, SW - vw); y0 = clamp(cy * SH - vh / 2, 0, SH - vh)
    return BIG.crop((int(x0), int(y0), int(x0 + vw), int(y0 + vh))).resize((W, H), Image.BILINEAR)
def background(t):
    cur = [s for s in SHOTS if s['t0'] <= t < s['t1']] or [SHOTS[-1]]
    s = cur[0]; fr = render_shot(s, t)
    i = SHOTS.index(s)
    if i + 1 < len(SHOTS):  # crossfade into next shot
        n = SHOTS[i + 1]; xf = 0.5
        if t > n['t0'] - xf:
            fr = Image.blend(fr, render_shot(n, t), ease((t - (n['t0'] - xf)) / xf))
    return fr.convert('RGBA')

# ---------- particles / vignette ----------
random.seed(7)
PARTS = [(random.random(), random.random(), random.uniform(3, 9), random.uniform(.02, .06), random.random() * 6.28) for _ in range(38)]
VIG = Image.new('L', (W, H), 0); vd = ImageDraw.Draw(VIG)
for i in range(60):
    a = int(170 * (i / 60) ** 2.2); vd.rectangle((i * 9, i * 16, W - i * 9, H - i * 16), outline=None)
VIG = Image.radial_gradient('L').resize((W, H)).point(lambda v: int(clamp((v - 120) / 135) * 150))
DARK = Image.new('RGBA', (W, H), (10, 12, 30, 255))
def overlay_fx(fr, t):
    fr = Image.composite(DARK, fr, VIG)
    d = ImageDraw.Draw(fr, 'RGBA')
    for (x, y, r, sp, ph) in PARTS:
        yy = (y - t * sp) % 1.0; xx = x + 0.015 * math.sin(t * 0.8 + ph)
        al = int(70 + 60 * math.sin(t * 2 + ph))
        d.ellipse((xx * W - r, yy * H - r, xx * W + r, yy * H + r), fill=GOLD + (max(0, al),))
    return fr

# ---------- text helpers ----------
def wrap(d, words, f, maxw):
    lines, cur = [], []
    for w in words:
        tst = ' '.join([x[0] for x in cur + [w]])
        if cur and d.textlength(tst, font=f) > maxw: lines.append(cur); cur = [w]
        else: cur.append(w)
    if cur: lines.append(cur)
    return lines
def ctext(d, x, y, s, f, fill, stroke=0, sfill=NAVY):
    tw = d.textlength(s, font=f); d.text((x - tw / 2, y), s, font=f, fill=fill, stroke_width=stroke, stroke_fill=sfill); return tw
def pill(d, box, fill, r=None):
    r = r if r is not None else (box[3] - box[1]) // 2; d.rounded_rectangle(box, r, fill=fill)

# ---------- voice segments (word-timed) ----------
SEGS = PLAN['segs']  # [{start, file, speaker, words:[[w,s,e],...], dur}]
RMS = {}
def load_rms(path):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], capture_output=True).stdout
    a = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
    hop = 8000 // FPS; n = len(a) // hop
    r = np.array([np.sqrt(np.mean(a[i * hop:(i + 1) * hop] ** 2) + 1e-9) for i in range(n)])
    return r / (r.max() + 1e-6)
for s in SEGS: RMS[s['file']] = load_rms(s['file'])
SPK = {'ADINOYI': (ORANGE, 'ADINOYI'), 'PAPA': (NAVY, 'PAPA'), 'OMETERE': ((222, 160, 20), 'OMETERE')}

def caption(fr, t):
    act = [s for s in SEGS if s['start'] - 0.15 <= t <= s['start'] + s['dur'] + 0.35]
    if not act: return
    s = act[-1]; lt = t - s['start']
    d = ImageDraw.Draw(fr, 'RGBA')
    f = F(62)
    # group words into pages of <= 2 lines
    words = s['words']; pages, cur = [], []
    for w in words:
        cur.append(w)
        if len(cur) >= 7 or w[0].endswith(('.', '?', '!', '…')) and len(cur) >= 3: pages.append(cur); cur = []
    if cur: pages.append(cur)
    page = pages[0]
    for p in pages:
        if lt >= p[0][1] - 0.1: page = p
    lines = wrap(d, page, f, 900)
    lh = 80; y0 = 1180
    boxh = len(lines) * lh + 150
    a = clamp((lt + 0.15) / 0.2) * clamp((s['dur'] + 0.35 - lt) / 0.25)
    if a <= 0: return
    col, name = SPK[s['speaker']]
    # speaker chip + live waveform
    r = RMS[s['file']]; fi = int(clamp(lt, 0, s['dur']) * FPS)
    lvl = r[min(fi, len(r) - 1)] if len(r) else 0
    cw = d.textlength(name, font=F(36)) + 150
    pill(d, (W / 2 - cw / 2, y0 - 100, W / 2 + cw / 2, y0 - 30), col + (int(240 * a),))
    d.text((W / 2 - cw / 2 + 32, y0 - 92), name, font=F(36), fill=WHITE + (int(255 * a),))
    bx = W / 2 + cw / 2 - 100
    for k in range(5):
        hh = 8 + 40 * lvl * (0.55 + 0.45 * math.sin(t * 18 + k * 1.3)) if lt < s['dur'] else 8
        d.rounded_rectangle((bx + k * 14, y0 - 65 - hh / 2, bx + k * 14 + 8, y0 - 65 + hh / 2), 4, fill=WHITE + (int(255 * a),))
    for i, ln in enumerate(lines):
        txt = ' '.join(x[0] for x in ln); tw = d.textlength(txt, font=f)
        x = W / 2 - tw / 2; y = y0 + i * lh
        for w in ln:
            spoken = lt >= w[1]
            fill = (GOLD if spoken else WHITE) + (int(255 * a),)
            d.text((x, y), w[0], font=f, fill=fill, stroke_width=6, stroke_fill=(15, 20, 55, int(255 * a)))
            x += d.textlength(w[0] + ' ', font=f)

def hook(fr, t):
    hk = PLAN.get('hook')
    if not hk: return
    t0, t1 = hk['t0'], hk['t1']
    if not (t0 <= t <= t1): return
    a = clamp((t - t0) / 0.3) * clamp((t1 - t) / 0.4)
    d = ImageDraw.Draw(fr, 'RGBA')
    y = 210
    for i, (txt, sz, col) in enumerate(hk['lines']):
        u = back((t - t0 - i * 0.25) / 0.45)
        if u <= 0: continue
        f = F(sz * (0.6 + 0.4 * u))
        ctext(d, W / 2, y, txt, f, tuple(col) + (int(255 * a * clamp(u)),), stroke=8, sfill=(15, 20, 55, int(230 * a)))
        y += sz * 1.18

def offer_bar(fr, t):
    if t > PLAN['end_card'] - 0.2: return
    d = ImageDraw.Draw(fr, 'RGBA')
    y = 1650; a = clamp(t / 0.6)
    d.rounded_rectangle((60, y, W - 60, y + 170), 34, fill=NAVY + (int(235 * a),))
    pulse = 1 + 0.04 * math.sin(t * 4)
    pw = 300 * pulse
    d.rounded_rectangle((90, y + 28, 90 + pw, y + 142), 26, fill=GOLD + (int(255 * a),))
    ctext(d, 90 + pw / 2, y + 36, '₦15,000', F(54 * pulse), NAVY + (int(255 * a),))
    ctext(d, 90 + pw / 2, y + 100, 'WHOLE YEAR', F(24), NAVY + (int(255 * a),))
    d.text((420, y + 30), 'BECOME A FOUNDING FAMILY', font=F(34), fill=WHITE + (int(255 * a),))
    d.text((420, y + 78), '52 weekly father-and-child sessions', font=F(28, 'SemiBold'), fill=CREAM + (int(255 * a),))
    d.text((420, y + 116), 'Price ends 27 December', font=F(28, 'Bold'), fill=GOLD + (int(255 * a),))
    # progress bar
    d.rectangle((0, 0, W * clamp(t / TOTAL), 10), fill=GOLD + (230,))

LOGO = Image.open('logo.png').convert('RGBA'); LOGO = LOGO.resize((560, int(560 * LOGO.height / LOGO.width)), Image.LANCZOS)
def end_card(fr, t):
    t0 = PLAN['end_card']
    if t < t0: return fr
    u = ease((t - t0) / 0.6)
    panel = Image.new('RGBA', (W, H), (0, 0, 0, 0)); d = ImageDraw.Draw(panel, 'RGBA')
    top = int(H - (H - 330) * u)
    d.rounded_rectangle((50, top, W - 50, top + PLAN.get('panel_h', 1340)), 60, fill=(255, 249, 238, 245))
    fr.alpha_composite(panel)
    d = ImageDraw.Draw(fr, 'RGBA')
    y = top + 20
    fr.alpha_composite(LOGO, (int(W / 2 - LOGO.width / 2), int(y)))
    y += LOGO.height + 10
    ec = PLAN.get('end_lines', [])
    for i, (txt, sz, col, wt) in enumerate(ec):
        k = back((t - t0 - 0.5 - i * 0.18) / 0.4)
        if k <= 0: y += sz * 1.45; continue
        ctext(d, W / 2, y, txt, F(sz * (0.7 + 0.3 * k), wt), tuple(col) + (int(255 * clamp(k)),))
        y += sz * 1.45
    # pulsing CTA
    p = 1 + 0.05 * math.sin(t * 5)
    bw, bh = 760 * p, 130 * p; by = y + 40
    d.rounded_rectangle((W / 2 - bw / 2, by, W / 2 + bw / 2, by + bh), int(bh / 2), fill=ORANGE + (255,))
    ctext(d, W / 2, by + bh / 2 - 34 * p, PLAN.get('cta', 'JOIN TODAY'), F(56 * p), WHITE + (255,))
    return fr

def frame(t):
    fr = background(t); fr = overlay_fx(fr, t)
    hook(fr, t); caption(fr, t); offer_bar(fr, t); fr = end_card(fr, t)
    return fr.convert('RGB')

if QA:
    for q in QA: frame(q).save(f'qa_{PLAN["name"]}_{q}.jpg', quality=80)
    sys.exit()
p = subprocess.Popen(['ffmpeg', '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{W}x{H}', '-r', str(FPS), '-i', '-', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', OUT + '.v.mp4'], stdin=subprocess.PIPE)
for i in range(int(TOTAL * FPS)):
    p.stdin.write(frame(i / FPS).tobytes())
p.stdin.close(); p.wait()
print('video done')
