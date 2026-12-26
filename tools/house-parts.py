"""The shared parts of Kesten's streets, run by build-houses.py. Each stands at the middle of the foot of its opening, on the face of the wall, and leaves two colours open: A_ (joinery, cloth, car paint) and B_ (stone or render round it)."""
F0 = Frame((0, 0, 0), (1, 0, 0), (0, -1, 0)); KIT = {}
WHITE, IRON, DARK = 0xe4e1d8, 0x232527, 0x2b2e30
def hole(u0, u1, v0, v1, g=6.): # the wall round an opening, only there to throw shade
    p = lambda u, v: (u, -.0, v); return [[p(-g, -g), p(u0, -g), p(u0, g), p(-g, g)], [p(u1, -g), p(g, -g), p(g, g), p(u1, g)], [p(u0, v1), p(u1, v1), p(u1, g), p(u0, g)], [p(u0, -g), p(u1, -g), p(u1, v0), p(u0, v0)]]
def kit(name, ctx=(), ground=False, **o):
    def add(f): KIT[name] = (f, {'ctx': ctx, 'ground': ground, **o}); return f
    return add
def lining(m, F, q, d, col=B_, surf='render'):
    u0, u1, v0, v1 = q
    if m.L == 2: return
    for p, r, n in (((u0, v0), (u0, v1), (1, 0, 0)), ((u1, v0), (u1, v1), (-1, 0, 0)), ((u0, v1), (u1, v1), (0, -1, 0)), ((u0, v0), (u1, v0), (0, 1, 0))): m.poly([F.at(*p), F.at(*r), F.at(*r, -d), F.at(*p, -d)], F.dir(*n), surf, col, None, .2)
def leaf(m, F, w, h, col, bars=0, s=.058, handle=0):
    """One sash in its own frame, foot at u = 0"""
    s = s if m.L == 0 else .09
    for q in ((0, w, 0, s), (0, w, h - s, h), (0, s, s, h - s), (w - s, w, s, h - s)): box(m, F, *q, -.055, .014, 'paint', col, 0, '' if m.L == 0 else 'lrbtk')
    pane(m, F, s, w - s, s, h - s, -.016)
    for k in range(1, bars + 1) if m.L == 0 else (): y = s + (h - 2 * s) * k / (bars + 1); box(m, F, s, w - s, y - .012, y + .012, -.032, .0, 'paint', col, .003, 'lr')
    if handle and m.L == 0: u = w - s / 2 if handle > 0 else s / 2; box(m, F, u - .009, u + .009, h * .45, h * .45 + .1, .014, .036, 'metal', 0xb8b6ae, .003)
def veil(m, q, n, kind):
    """Further off the glass is solid: what hangs behind it is laid on it, darkened"""
    if m.L != 1: return
    u0, u1, v0, v1 = q; w = u1 - u0; put = lambda a, b, c, d, t: m.poly([F0.at(a, c, n), F0.at(b, c, n), F0.at(b, d, n), F0.at(a, d, n)], F0.N, 'glass', t); cl = rgb(0x4a4945)
    if kind == 'drapes': put(u0, u0 + w * .13, v0, v1, cl); put(u1 - w * .13, u1, v0, v1, cl)
    elif kind == 'net': put(u0, u1, v0 + (v1 - v0) * .5, v1, cl)
def sashes(m, w, h, rows, leaves, col, rev, bars=0, swing=None, tilt=None, veiled='drapes'):
    """A window of several leaves. rows: heights of the rows from below; swing, tilt: which leaf stands open"""
    F = F0; u0, u1, f = -w / 2, w / 2, .055; n = -rev; lining(m, F, (u0, u1, 0, h), rev + .02)
    if m.L == 2:
        m.poly([F.at(u0, 0, -.03), F.at(u1, 0, -.03), F.at(u1, h, -.03), F.at(u0, h, -.03)], F.N, 'paint', col * .8); y = 0
        for r in rows:
            for i in range(leaves): a = u0 + w * i / leaves; pane(m, F, a + .07, a + w / leaves - .07, y + .08, y + r - .06, -.025)
            y += r
        return
    if m.L == 0:
        for q in ((u0, u1, 0, f), (u0, u1, h - f, h), (u0, u0 + f, f, h - f), (u1 - f, u1, f, h - f)): box(m, F, *q, n - .07, n, 'paint', col)
    y = 0; lw = (w - 2 * f) / leaves
    for j, r in enumerate(rows):
        a, b = max(f, y + (.03 if j else 0)), min(h - f, y + r - (.03 if j < len(rows) - 1 else 0))
        if j: box(m, F, u0 + f, u1 - f, y - .034, y + .034, n - .07, n + .016, 'paint', col, .004)
        for i in range(leaves):
            x = u0 + f + lw * i; L = F.move(x, a, n)
            if swing == (j, i): t = .75; L = Frame(L.at(0, 0, -.03), F.dir(math.cos(t), 0, -math.sin(t)), F.dir(math.sin(t), 0, math.cos(t)))
            if tilt == (j, i): t = .13; L = Frame(L.o, F.U, F.dir(0, math.sin(t), math.cos(t)), F.dir(0, math.cos(t), -math.sin(t)))
            leaf(m, L, lw, b - a, col, bars if j == 0 else 0, handle=(1 if i < leaves - 1 or leaves == 1 else -1) if j == 0 else 0)
        if leaves == 2 and m.L == 0 and not swing: box(m, F, -.026, .026, a, b, n + .012, n + .024, 'paint', col)
        y += r
    veil(m, (u0 + .14, u1 - .14, .14, h - .14), n - .012, veiled)
H = lambda w, h: hole(-w / 2, w / 2, 0, h)
kit('win-old', H(1.08, 1.9))(lambda m: sashes(m, 1.08, 1.9, (1.32, .58), 2, A_, .17))
kit('win-old-open', H(1.08, 1.9))(lambda m: sashes(m, 1.08, 1.9, (1.32, .58), 2, A_, .17, swing=(0, 1), veiled=''))
kit('win-bars', H(1., 1.5))(lambda m: sashes(m, 1., 1.5, (1.5,), 2, A_, .13, 2, veiled='net'))
kit('win-one', H(1.1, 1.55))(lambda m: sashes(m, 1.1, 1.55, (1.55,), 1, A_, .15, veiled=''))
kit('win-one-tilt', H(1.1, 1.55))(lambda m: sashes(m, 1.1, 1.55, (1.55,), 1, A_, .15, tilt=(0, 0), veiled=''))
kit('win-two', H(1.7, 1.55))(lambda m: sashes(m, 1.7, 1.55, (1.55,), 2, A_, .15))
kit('win-door', H(1.1, 2.35))(lambda m: sashes(m, 1.1, 2.35, (2.35,), 2, A_, .16, 1))
@kit('win-wide', H(2.5, 2.35))
def _(m):
    sashes(m, 2.5, 2.35, (2.35,), 3, A_, .24, veiled='drapes')
    if m.L < 2: box(m, F0, -1.25, 1.25, 1.02, 1.06, -.06, -.02, 'metal', DARK, .004); [box(m, F0, u - .02, u + .02, 0, 1.03, -.06, -.02, 'metal', DARK, .003) for u in (-1.22, 1.22)]
    if m.L == 0: m.poly([F0.at(-1.2, .06, -.04), F0.at(1.2, .06, -.04), F0.at(1.2, 1.02, -.04), F0.at(-1.2, 1.02, -.04)], F0.N, 'glass', 0xaab8b4, None, 0, 'glass')

# what hangs and stands behind the glass, for an opening of 1.08 x 1.9
def inside(kind):
    def f(m):
        if m.L: return
        room(m, F0, -.54, .54, 0, 1.9, -.26, 1 if kind == 'net' else 0)
    return f
ROOM = {'room-a': 'drapes', 'room-b': 'drapes', 'room-c': 'net', 'room-d': 'drapes'}
for k, v in ROOM.items(): kit(k, H(1.08, 1.9))(inside(v))
@kit('blind')
def _(m): # 1 m wide and 1 m of drop, hung from the origin
    if m.L == 0:
        for i in range(18): y = -(i + .5) / 18; m.poly([F0.at(-.5, y - .02, -.01), F0.at(.5, y - .02, -.01), F0.at(.5, y + .024, -.03), F0.at(-.5, y + .024, -.03)], F0.dir(0, .4, 1), 'paint', A_ * rnd(.93, 1.))
        box(m, F0, -.5, .5, -1.02, -.99, -.03, -.0, 'metal', A_)
    else: m.poly([F0.at(-.5, -1, 0), F0.at(.5, -1, 0), F0.at(.5, 0, 0), F0.at(-.5, 0, 0)], F0.N, 'glass', A_ * .5)

# frames of stone round a window of 1.08 x 1.9
Q = (-.54, .54, 0, 1.9)
kit('sur-flat', H(1.08, 1.9))(lambda m: surround(m, F0, Q, B_, 0))
kit('sur-hood', H(1.08, 1.9))(lambda m: surround(m, F0, Q, B_, 1))
kit('sur-ped', H(1.08, 1.9))(lambda m: surround(m, F0, Q, B_, 2))
@kit('sur-band', H(1.08, 1.9))
def _(m):
    for q in ((-.69, -.54, -.12, 2.05), (.54, .69, -.12, 2.05), (-.54, .54, 1.9, 2.05)): box(m, F0, *q, -.03 if m.L == 0 else 0, .028, 'render', B_, .006, 'k', .1)
    if m.L < 2: moulding(m, F0, -.72, .72, [(-.1, -.12), (.07, -.12), (.07, -.05), (-.1, .012)], 'stone', B_, dirt=.25)
@kit('sur-sill', H(1.08, 1.9))
def _(m):
    if m.L < 2: moulding(m, F0, -.6, .6, [(-.16, -.035), (.055, -.05), (.055, -.015), (-.16, .014)], 'metal', 0x9da1a2, dirt=.2)
@kit('sur-brick', H(1.08, 1.9))
def _(m):
    n = 15 if m.L == 0 else 1
    for i in range(n): a, b = -.62 + 1.24 * i / n, -.62 + 1.24 * (i + 1) / n; box(m, F0, a + (.005 if n > 1 else 0), b - (.005 if n > 1 else 0), 1.9, 2.14, 0, .02, 'clay', B_ * rnd(.75, 1.), .004, 'k', .1)
    if m.L < 2: moulding(m, F0, -.62, .62, [(-.16, -.09), (.06, -.09), (.06, -.05), (-.16, .012)], 'stone', 0xa7a196, dirt=.3)
@kit('shutter', ground=False)
def _(m):
    for e in (-1, 1): # louvred, folded back on the wall beside an opening 1 m wide
        a = .53 if e > 0 else -1.04; b = a + .51; box(m, F0, a, b, -.02, 1.52, .02, .055, 'wood', A_ * .8, .005)
        if m.L == 0:
            [m.poly([F0.at(a + .06, y, .072), F0.at(b - .06, y, .072), F0.at(b - .06, y + .05, .053), F0.at(a + .06, y + .05, .053)], F0.dir(0, .4, 1), 'paint', A_) for y in np.arange(.08, 1.38, .055)]
            for q in ((a, a + .06, -.02, 1.52), (b - .06, b, -.02, 1.52), (a, b, -.02, .07), (a, b, 1.42, 1.52), (a, b, .72, .8)): box(m, F0, *q, .05, .078, 'wood', A_, .005, 'k')
@kit('flowers', H(1.08, 1.9))
def _(m):
    if m.L == 2: return m.poly([F0.at(-.45, .0, .2), F0.at(.45, .0, .2), F0.at(.45, .3, .2), F0.at(-.45, .3, .2)], F0.N, 'cloth', 0x54653a)
    box(m, F0, -.46, .46, .02, .19, .05, .23, 'wood', 0x4d4238, .008, 't', .2)
    for i in range([46, 13][m.L]):
        u = rnd(-.45, .45); d = V((rnd(-.4, .4), -1, rnd(-.2, 1.))); p = F0.at(u, .22 + rnd(-.1, .17), .15 + rnd(-.05, .13)); twig(m, p, d, rnd(.13, .19) * [1, 2.][m.L], greens((0x55763a, 0x48692f, 0x668646)), rnd(0, .45))
        if rnd() < .7: q = p + V((0, -.05, .05)); r = rnd(.022, .036) * [1, 1.7][m.L]; m.poly([q + V((math.cos(e) * r, -.01, math.sin(e) * r)) for e in (0, 1.26, 2.5, 3.8, 5.)], (0, -1, .6), 'paint', A_ * rnd(.75, 1.))
def railing(m, F, a, b, h, step=.11, r=.008):
    t = IRON
    box(m, F, a, b, h - .03, h, -.02, .02, 'metal', t, .006); box(m, F, a, b, .06, .08, -.01, .01, 'metal', t)
    if m.L == 0:
        n = max(1, round((b - a) / step))
        for i in range(1, n): u = a + (b - a) * i / n; tube(m, [F.at(u, .08, 0), F.at(u, h - .03, 0)], r, 'metal', t, 5); (i % 2 and turned(m, F.at(u, h * .55, 0), [(.0, -.05), (.022, -.02), (.022, .02), (0, .05)], 'metal', t, 6))
    elif m.L == 1: [box(m, F, a + (b - a) * i / 8 - .008, a + (b - a) * i / 8 + .008, .08, h - .03, -.004, .004, 'metal', t, 0, 'bt') for i in range(1, 8)]
@kit('balcony-iron')
def _(m): # 2.4 wide, 1 deep; the origin is at floor level
    box(m, F0, -1.2, 1.2, -.16, 0, 0, 1., 'stone', B_, .012, 'k', .35); m.L < 2 and moulding(m, F0.move(n=1.), -1.22, 1.22, [(0, -.16), (.04, -.12), (.04, -.05), (0, -.03)], 'stone', B_)
    for u in (-.85, .85): # scrolled brackets
        if m.L < 2: P = [(.02, -.75), (.1, -.72), (.18, -.55), (.34, -.4), (.62, -.3), (.8, -.16), (.0, -.16)]; [m.poly([F0.at(u + e * .08, v, n) for n, v in P], F0.dir(e, 0, 0), 'stone', B_) for e in (-1, 1)]; [m.poly([F0.at(u - .08, a[1], a[0]), F0.at(u + .08, a[1], a[0]), F0.at(u + .08, b[1], b[0]), F0.at(u - .08, b[1], b[0])], F0.dir(0, -1, .7), 'stone', B_, None, .2) for a, b in zip(P[:5], P[1:6])]
    railing(m, F0.move(n=.95), -1.16, 1.16, 1.02); [railing(m, Frame(F0.at(u, 0, 0), F0.N, F0.dir(e, 0, 0)), .0, .95, 1.02) for u, e in ((-1.16, -1), (1.16, 1))]
@kit('balcony-new')
def _(m): # a slab with glass sides, 2.8 wide, 1.3 deep
    box(m, F0, -1.4, 1.4, -.2, 0, 0, 1.3, 'render', 0xc9c6be, .01, 'k', .2); box(m, F0, -1.38, 1.38, 1.03, 1.07, 1.24, 1.28, 'metal', DARK, .005)
    for a, F in ((1.38, F0.move(n=1.26)),): [m.poly([F.at(x, .05, 0), F.at(x + .9, .05, 0), F.at(x + .9, 1.03, 0), F.at(x, 1.03, 0)], F.N, 'glass', 0xaab8b4 if m.L == 0 else 0x4a5558, None, 0, 'glass' if m.L == 0 else 'solid') for x in (-1.37, -.45, .47)]
    for e in (-1, 1):
        S = Frame(F0.at(e * 1.37, 0, 0), F0.N, F0.dir(e, 0, 0)); m.poly([S.at(.02, .05), S.at(1.25, .05), S.at(1.25, 1.03), S.at(.02, 1.03)], S.N, 'glass', 0xaab8b4 if m.L == 0 else 0x4a5558, None, 0, 'glass' if m.L == 0 else 'solid'); m.L < 2 and box(m, S, 0, 1.28, 1.03, 1.07, -.02, .02, 'metal', DARK)
    if m.L < 2: [box(m, F0, u - .02, u + .02, 0, 1.05, 1.24, 1.28, 'metal', DARK, .003) for u in (-1.36, -.46, .46, 1.36)]
    if m.L == 0: P = F0.at(.9, .02, .7); turned(m, P, [(.12, 0), (.16, .26), (.14, .26), (0, .22)], 'clay', 0x8b6350, 12); shrub(m, P + V((0, 0, .3)), .22, .3, (0x5f7f42, 0x6e8c4c), .16)

# ---- ground floors
def stonework(m, u0, u1, h, w=.2, n=.05): [box(m, F0, *q, -.03 if m.L == 0 else 0, n, 'stone', B_, .012, 'k', .25) for q in ((u0 - w, u0, 0, h + w), (u1, u1 + w, 0, h + w), (u0, u1, h, h + w))]
@kit('door-old', H(1.3, 2.95), True)
def _(m):
    q = (-.65, .65, 0, 2.95); lining(m, F0, q, .32, B_, 'stone'); stonework(m, -.65, .65, 2.95); n = -.26; box(m, F0, -.75, .75, -.02, .13, -.3, .3, 'stone', 0x8f8b82, .015, 'k', .4)
    if m.L == 2: box(m, F0, -.65, .65, .1, 2.35, n - .05, n, 'wood', A_, 0); pane(m, F0, -.6, .6, 2.42, 2.9, n); return
    box(m, F0, -.65, .65, 2.36, 2.48, n - .06, n + .05, 'wood', A_, .012); [box(m, F0, u - .035, u + .035, .13, 2.95, n - .06, n + .02, 'wood', A_, .006) for u in (-.615, .615)]; pane(m, F0, -.58, .58, 2.48, 2.9, n)
    if m.L == 0: [tube(m, [F0.at(0, 2.48, n + .012), F0.at(.62 * math.cos(t), 2.48 + .55 * math.sin(t), n + .012)], .011, 'wood', A_, 5) for t in np.linspace(.3, 2.84, 5)]
    for e in (-1, 1):
        a, b = sorted((e * .006, e * .58)); box(m, F0, a, b, .14, 2.36, n - .05, n, 'wood', A_ * .92, .004)
        for c, d in ((.26, .82), (.94, 1.24)): box(m, F0, a + .09, b - .09, c, d, n, n + .022, 'wood', A_, .014, 'k', .1)
        box(m, F0, a + .08, b - .08, 1.36, 2.22, n, n + .012, 'wood', A_ * .8, .004, 'k'); m.poly([F0.at(a + .11, 1.39, n + .014), F0.at(b - .11, 1.39, n + .014), F0.at(b - .11, 2.19, n + .014), F0.at(a + .11, 2.19, n + .014)], F0.N, 'glass', 0x20272b)
    if m.L == 0: box(m, F0, .03, .07, 1.05, 1.3, n, n + .01, 'metal', 0x8d7e58, .002); tube(m, [F0.at(.05, 1.1, n), F0.at(.05, 1.1, n + .05), F0.at(.05, 1.25, n + .05), F0.at(.05, 1.25, n)], .009, 'metal', 0x9a8a5e, 6)
@kit('door-new', H(1.5, 2.6), True)
def _(m):
    q = (-.75, .75, 0, 2.6); lining(m, F0, q, .4); F = F0.move(-.75, 0, -.35); box(m, F0, -.75, .75, -.02, .05, -.4, .25, 'stone', 0x8a8983, .01, 'k', .3)
    leaf(m, F, .45, 2.6, A_, 0, .05); leaf(m, F.move(.45), 1.05, 2.6, A_, 0, .09)
    if m.L == 0: tube(m, [F.at(.62, .5, .06), F.at(.62, 2., .06)], .014, 'metal', 0xb9bbba, 8); box(m, F0, .9, 1.05, 1.35, 1.72, 0, .02, 'metal', 0xb4b5b2, .004); [box(m, F0, .92, .95, 1.4 + i * .06, 1.43 + i * .06, .02, .026, 'metal', 0x55585a, .003) for i in range(5)]
    if m.L == 0: room(m, F0, -.75, .75, .1, 2.6, -.5, 0)
@kit('gate', H(2.7, 3.25), True)
def _(m):
    q = (-1.35, 1.35, 0, 3.25); lining(m, F0, q, .34, B_, 'stone'); stonework(m, -1.35, 1.35, 3.25, .26, .06); n = -.3; box(m, F0, -.17, .17, 3.25, 3.62, 0, .12, 'stone', B_, .02, 'k')
    if m.L == 2: box(m, F0, -1.35, 1.35, 0, 3.25, n - .05, n, 'wood', A_); return
    box(m, F0, -1.35, 1.35, 2.5, 2.62, n - .05, n + .06, 'wood', A_, .012); [pane(m, F0, a + .05, a + .85, 2.66, 3.2, n) for a in (-1.35, -.45, .45)]; [box(m, F0, u - .04, u + .04, 2.62, 3.25, n - .04, n + .03, 'wood', A_, .006) for u in (-1.31, -.45, .45, 1.31)]; box(m, F0, -1.35, 1.35, 3.18, 3.25, n - .04, n + .03, 'wood', A_)
    for e in (-1, 1):
        a, b = sorted((e * .008, e * 1.35)); box(m, F0, a, b, .03, 2.5, n - .05, n, 'wood', A_ * .85, .004)
        for c, d in ((.2, .8), (.95, 2.35)):
            for x, y in ((a + .1, (a + b) / 2 - .04), ((a + b) / 2 + .04, b - .1)): box(m, F0, x, y, c, d, n, n + .03, 'wood', A_, .02, 'k', .15)
        box(m, F0, a, b, .03, .17, n, n + .006, 'metal', 0x5b5548, 0, 'k', .4)
    for u in (-1.28, 1.28): m.L == 0 and turned(m, F0.at(u, 0, .02), [(.16, 0), (.15, .3), (.09, .42), (0, .46)], 'stone', 0x77736a, 10, dirt=.4)
# shops: 3.6 wide, 3.4 high to the top of the board, glazed between a low wall and the board that carries the name (at 2.72 to 3.12)
SHOP = hole(-1.8, 1.8, 0, 3.35)
@kit('shop-wood', SHOP, True)
def _(m):
    F = F0; T = 2.62
    for u in (-1.66, 1.66): box(m, F, u - .14, u + .14, 0, .34, -.1, .12, 'wood', A_ * .85, .01, 'k', .4); box(m, F, u - .12, u + .12, .34, T, -.1, .09, 'wood', A_, .008, 'k'); m.L == 0 and box(m, F, u - .07, u + .07, .5, T - .15, .09, .105, 'wood', A_ * .92, .01, 'k'); box(m, F, u - .15, u + .15, T, T + .58, -.1, .16, 'wood', A_, .015, 'k')
    box(m, F, -1.55, 1.55, T, T + .56, -.1, .07, 'wood', A_ * .95, .006, 'k'); moulding(m, F, -1.84, 1.84, [(0, 3.16), (.1, 3.18), (.14, 3.24), (.26, 3.28), (.26, 3.33), (0, 3.38)], 'wood', A_, dirt=.2); m.poly([F.at(-1.84, 3.335, .262), F.at(1.84, 3.335, .262), F.at(1.84, 3.385, 0), F.at(-1.84, 3.385, 0)], (0, 0, 1), 'metal', 0x7f8587, None, .3)
    d0, d1 = .42, 1.36; back = -.75
    for a, b, p in ((-1.54, d0 - .06, 2), (d1 + .06, 1.54, 1)): # window, low panelled wall under it
        box(m, F, a, b, 0, .62, -.1, .02, 'wood', A_ * .95, .006, 'k', .35); m.L == 0 and [box(m, F, x + .06, x + (b - a) / p - .06, .16, .5, .02, .04, 'wood', A_, .012, 'k', .3) for x in np.linspace(a, b, p + 1)[:-1]]
        if b - a > .4: leaf(m, F.move(a, .62, -.03), b - a, T - .62, A_, 0, .045); m.L == 0 and [box(m, F, x - .02, x + .02, .66, T - .04, -.07, -.0, 'wood', A_, .006) for x in np.linspace(a, b, p + 1)[1:-1]]; m.L < 2 and box(m, F, a, b, 2.12, 2.17, -.07, .0, 'wood', A_, .006)
        else: box(m, F, a, b, .62, T, -.1, 0, 'wood', A_, .006, 'k')
    if m.L < 2:
        for u, e in ((d0 - .06, 1), (d1 + .06, -1)): m.poly([F.at(u, 0, 0), F.at(u, T, 0), F.at(u, T, back), F.at(u, 0, back)], F.dir(e, 0, 0), 'wood', A_ * .9)
        m.poly([F.at(d0 - .06, T, 0), F.at(d1 + .06, T, 0), F.at(d1 + .06, T, back), F.at(d0 - .06, T, back)], (0, 0, -1), 'wood', WHITE); m.poly([F.at(d0 - .06, .04, .02), F.at(d1 + .06, .04, .02), F.at(d1 + .06, .04, back), F.at(d0 - .06, .04, back)], (0, 0, 1), 'paver', 0x8a8378, None, .3)
    D = F.move(d0 - .06, .04, back if m.L < 2 else 0); box(m, D, 0, d1 - d0 + .12, 2.1, T - .04, -.05, 0, 'wood', A_, .006); leaf(m, D, d1 - d0 + .12, 2.1, A_, 0, .11); m.L == 0 and tube(m, [D.at(.1, .9, .06), D.at(.1, 1.3, .06)], .013, 'metal', 0xa8996a, 8)
@kit('shop-steel', SHOP, True)
def _(m):
    F = F0; lining(m, F, (-1.8, 1.8, 0, 3.35), .3); box(m, F, -1.8, 1.8, 2.62, 3.35, -.3, -.12, 'metal', A_, .006, 'k'); box(m, F, -1.8, 1.8, 0, .12, -.3, -.12, 'stone', 0x55534f, .006, 'k', .4)
    for a, w in ((-1.8, 1.32), (-.48, 1.02), (.54, 1.26)): leaf(m, F.move(a, .12, -.17), w, 2.5, A_ * .9, 0, .05 if a != -.48 else .08)
    if m.L == 0: tube(m, [F.at(-.36, .7, -.09), F.at(-.36, 1.9, -.09)], .015, 'metal', 0xb9bbba, 8)
@kit('shop-fold', SHOP, True)
def _(m):
    F = F0; box(m, F, -1.8, 1.8, 2.66, 3.3, -.1, .05, 'wood', A_, .01, 'k'); moulding(m, F, -1.82, 1.82, [(0, 3.26), (.08, 3.28), (.14, 3.34), (.14, 3.38), (0, 3.4)], 'wood', A_); lining(m, F, (-1.8, 1.8, 0, 2.66), .16)
    for i in range(4):
        L = F.move(-1.8 + .9 * i, .03, -.12); box(m, L, 0, .9, 0, .74, -.05, 0, 'wood', A_, .004, 'k', .3); m.L == 0 and box(m, L, .1, .8, .12, .64, 0, .015, 'wood', A_ * .95, .01, 'k', .2); leaf(m, L.move(v=.74), .9, 1.89, A_, 2, .07)
def shelves(kind):
    def f(m):
        F = F0
        if m.L: return
        d = 3.4; x = 1.78; lit = 1. if kind == 'goods' else .8; wallc = rgb(0xcfc7b8 if kind == 'goods' else 0xa98f74) * .8 * lit
        for q, n, t, s in (([(-x, 0, -d), (x, 0, -d), (x, 3.2, -d), (-x, 3.2, -d)], (0, 0, 1), wallc, 'paint'), ([(-x, 0, -.35), (-x, 0, -d), (-x, 3.2, -d), (-x, 3.2, -.35)], (1, 0, 0), wallc, 'paint'), ([(x, 0, -.35), (x, 0, -d), (x, 3.2, -d), (x, 3.2, -.35)], (-1, 0, 0), wallc, 'paint'), ([(-x, .05, -.1), (x, .05, -.1), (x, .05, -d), (-x, .05, -d)], (0, 1, 0), rgb(0x7a5f45), 'wood'), ([(-x, 3.2, -.1), (x, 3.2, -.1), (x, 3.2, -d), (-x, 3.2, -d)], (0, -1, 0), rgb(0xd8d5cc) * lit, 'paint')): m.poly([F.at(*p) for p in q], F.dir(*n), s, t)
        cols = [0x85604f, 0xa88f66, 0x5b6b63, 0x54606c, 0xc9c1af, 0x6e5250, 0x858c74, 0xcfc8b9, 0x5a4a3f]
        if kind == 'goods':
            for v in (.55, 1.0, 1.45, 1.9, 2.35):
                box(m, F, -1.7, 1.7, v - .03, v, -d + .02, -d + .34, 'wood', 0x8a6c4d); u = -1.62
                while u < 1.6: w = rnd(.07, .24); box(m, F, u, u + w, v, v + rnd(.1, .33), -d + .05, -d + .28, 'paint', rgb(cols[int(rnd(0, 9))]) * rnd(.7, 1.), 0, 'kb'); u += w + rnd(.01, .07)
            box(m, F, -1.5, .15, .05, .72, -.95, -.35, 'wood', 0x8a6c4d, .01) # display behind the window
            for i in range(9): u = -1.4 + i * .17; box(m, F, u, u + rnd(.08, .15), .72, .72 + rnd(.1, .42), -.8 + rnd(-.1, .1), -.5 + rnd(-.05, .05), 'paint', rgb(cols[int(rnd(0, 9))]) * rnd(.8, 1.05), .008)
        else:
            box(m, F, -.2, 1.7, .05, 1.1, -2.6, -2., 'wood', 0x5f4632, .01); box(m, F, -.26, 1.74, 1.1, 1.15, -2.65, -1.93, 'stone', 0xcfcac0, .008); box(m, F, .5, 1.1, 1.15, 1.6, -2.55, -2.1, 'metal', 0xaeb1b0, .02)
            for v in (1.7, 2.1): box(m, F, -.3, 1.6, v - .03, v, -d + .02, -d + .24, 'wood', 0x6a5038); [turned(m, F.at(-.2 + i * .15, v, -d + .13), [(.035, 0), (.035, .14), (.012, .2), (.012, .25)], 'paint', cols[i % 5], 6) for i in range(12)]
            for u, n in ((-1.1, -.9), (-1.05, -2.1), (.9, -.95)): turned(m, F.at(u, .05, n), [(.2, 0), (.03, .03), (.03, .7), (.32, .71), (.32, .74), (0, .74)], 'wood', 0x7a5c40, 12); [box(m, F, u + e * .5 - .18, u + e * .5 + .18, .47, .5, n - .18, n + .18, 'wood', 0x4a382b, .01) or box(m, F, u + e * .66 - .02, u + e * .66 + .02, .05, .92, n - .17, n + .17, 'wood', 0x4a382b, .01) for e in (-1, 1)]
        for u in (-1., 0, 1.): tube(m, [F.at(u, 3.2, -1.3), F.at(u, 2.5, -1.3)], .008, 'cloth', 0x151515, 4); turned(m, F.at(u, 2.3, -1.3), [(.17, 0), (.05, .2), (.0, .21)], 'metal', 0x3b3a36, 12); turned(m, F.at(u, 2.28, -1.3), [(0, 0), (.06, .02), (.05, .08)], 'paint', 0xfff0cc, 8)
    return f
kit('shop-in-goods', SHOP, True)(shelves('goods')); kit('shop-in-cafe', SHOP, True)(shelves('cafe'))
@kit('awning')
def _(m): # 3.6 wide, hung from the origin, 1.25 out
    n = 12 if m.L < 2 else 1; r = 1.25; dr = .55
    for i in range(n):
        a, b = -1.8 + 3.6 * i / n, -1.8 + 3.6 * (i + 1) / n; t = A_ if i % 2 or n == 1 else rgb(0xdfd9ca); m.poly([F0.at(a, 0, .05), F0.at(b, 0, .05), F0.at(b, -dr, r), F0.at(a, -dr, r)], F0.dir(0, r, dr), 'cloth', t, None, .15); m.poly([F0.at(a, -dr, r)] + [F0.at(b, -dr, r)] + [F0.at(a + (b - a) * (1 - k / 4), -dr - .17 - .035 * math.sin(math.pi * k / 4), r) for k in range(5)], F0.N, 'cloth', t, None, .2)
    if m.L < 2: box(m, F0, -1.8, 1.8, -.06, .08, 0, .12, 'metal', 0x8b8f90, .01, 'k'); [tube(m, [F0.at(u, -.5, .03), F0.at(u, -dr, r - .02)], .013, 'metal', 0x8b8f90, 6) for u in (-1.74, 1.74)]; tube(m, [F0.at(-1.78, -dr, r - .01), F0.at(1.78, -dr, r - .01)], .016, 'metal', 0x8b8f90, 6)

# ---- roofs: these stand on the slope (v runs up it) unless said otherwise
TW, TG = .24, .34
@kit('eave')
def _(m): # five tiles of the lowest row, 1.2 m
    tint = A_ * .92; seg = 6; prof = [(k / seg, .032 * (math.sin(math.pi * min(1, k / seg / .62)) if k / seg < .62 else -.32 * math.sin(math.pi * (k / seg - .62) / .38))) for k in range(seg + 1)]
    if m.L: return m.poly([F0.at(0, -.04, -.02), F0.at(1.2, -.04, -.02), F0.at(1.2, -.04, .06), F0.at(0, -.04, .06)], F0.dir(0, -1, 0), 'clay', A_ * .55)
    for i in range(5):
        lift, sk = rnd(-.006, .007), rnd(-.005, .005); lo = [((i + p) * TW + sk, -.045, h + .05 + lift) for p, h in prof]; hi = [((i + p) * TW, TG, .037) for p, h in prof]
        for k in range(seg): m.poly([F0.at(*lo[k]), F0.at(*lo[k + 1]), F0.at(*hi[k + 1]), F0.at(*hi[k])], F0.N, 'tiles', tint, [(x * TW, y) for x, y in ((i + prof[k][0], .004), (i + prof[k + 1][0], .004), (i + prof[k + 1][0], .336), (i + prof[k][0], .336))], .2, 'solid', [F0.N] * 4); m.poly([F0.at(*lo[k]), F0.at(*lo[k + 1]), F0.at(lo[k + 1][0], -.045, lo[k + 1][2] - .045), F0.at(lo[k][0], -.045, lo[k][2] - .045)], F0.dir(0, -1, 0), 'clay', tint * .8)
@kit('ridge')
def _(m): # three caps along u, 1.14 m
    n = 3 if m.L == 0 else 1; seg = 5 if m.L == 0 else 2; f = lambda t: V((0, math.cos(t), math.sin(t)))
    for i in range(n):
        a, b = 1.14 * i / n - (.03 if m.L == 0 else 0), 1.14 * (i + 1) / n; t = A_ * rnd(.78, 1.); z = rnd(-.006, .006)
        for k in range(seg): x, y = [math.pi * (q / seg * .84 + .08) for q in (k, k + 1)]; m.poly([V((a, 0, z)) + f(x) * .145, V((a, 0, z)) + f(y) * .145, V((b, 0, 0)) + f(y) * .13, V((b, 0, 0)) + f(x) * .13], f(x) + f(y), 'clay', t, None, .2, 'solid', [f(x), f(y), f(y), f(x)])
def gable_dormer(m):
    """Upright; the origin is on the roof under its front. For slopes of 40 to 50 degrees"""
    T = 1.; h = 1.62; hw = .68; r = .5; run = h / T + .25; back = run + r / T; q = (-.44, .44, .3, 1.42); W = [(q[0] + hw, q[1] + hw, q[2], q[3])]
    wall(m, F0.move(u=-hw), hw * 2, h, W, 'wood', B_, base=-.25, reveal=.07, foot=False); window(m, F0, q, 2, .3, 0, A_, .07, 0x858a8b, net=0)
    for e in (-1, 1): m.poly([F0.at(e * hw, -.25, 0), F0.at(e * hw, h, 0), F0.at(e * hw, h, -run)], F0.dir(e, 0, 0), 'metal', 0x6f7577, None, .2)
    m.poly([F0.at(-hw - .1, h, 0), F0.at(hw + .1, h, 0), F0.at(0, h + r, 0)], F0.N, 'wood', B_); moulding(m, F0, -hw - .14, hw + .14, [(0, h - .08), (.05, h - .05), (.12, h), (.12, h + .05), (0, h + .07)], 'wood', B_)
    for e in (-1, 1): a, b, c, g = F0.at(e * (hw + .2), h - .05, .16), F0.at(0, h + r + .03, .16), F0.at(0, h + r + .03, -back), F0.at(e * (hw + .2), h - .05, -run + .1); nn = V((e * r, 0, hw + .15)); m.poly([a, b, c, g], nn, 'metal', 0x747a7c, None, .15); o = nn.normalized() * -.07; m.poly([a, b, b + o, a + o], F0.N, 'wood', B_); m.poly([a, g, g + o, a + o], F0.dir(e, 0, 0), 'wood', B_); m.poly([a + o, b + o, c + o, g + o], -nn, 'wood', B_ * .9)
kit('dormer-gable')(gable_dormer)
@kit('dormer-flat')
def _(m): # two windows under a flat metal lid, clad in standing seam
    hw, h = 1.25, 1.55; q = [(-1.05, -.06, .3, 1.35), (.06, 1.05, .3, 1.35)]; wall(m, F0.move(u=-hw), hw * 2, h, [(a + hw, b + hw, c, d) for a, b, c, d in q], 'metal', B_, base=-.25, reveal=.06, foot=False); [window(m, F0, k, 1, 0, 0, A_, .06, 0x6a6f71, net=i) for i, k in enumerate(q)]
    for e in (-1, 1): m.poly([F0.at(e * hw, -.25, 0), F0.at(e * hw, h, 0), F0.at(e * hw, h, -h - .4)], F0.dir(e, 0, 0), 'metal', B_ * .9, None, .15)
    box(m, F0, -hw - .12, hw + .12, h, h + .12, -h - .5, .2, 'metal', B_ * .85, .01)
@kit('skylight')
def _(m): skylight(m, F0, (-.39, .39, 0, 1.18))
@kit('chimney')
def _(m): chimney(m, 0, 0, -2.2, 1.1, 1.05, .52, 3)
@kit('chimney-slim')
def _(m): chimney(m, 0, 0, -2.2, .85, .6, .52, 2)
@kit('aerial')
def _(m):
    tube(m, [(0, 0, -1), (0, 0, 1.6)], .02, 'metal', 0x8c9092, 6)
    if m.L == 0: [tube(m, [(-q, k * .16, 1.45), (q, k * .16, 1.45)], .007, 'metal', 0x9aa0a2, 4) for k, q in ((-3, .5), (-2, .46), (-1, .42), (0, .4), (1, .36), (2, .33))]; tube(m, [(0, -.5, 1.45), (0, .35, 1.45)], .01, 'metal', 0x9aa0a2, 4)
@kit('dish')
def _(m):
    if m.L < 2: turned(m, (0, -.35, 0), [(.0, 0), (.15, .015), (.28, .055), (.36, .1), (.36, .115), (.15, .03), (0, .016)], 'metal', 0xb9bab6, 14, (.35, -1, .45)); tube(m, [(0, 0, -.1), (0, -.33, -.05)], .02, 'metal', 0x7f8486, 6); tube(m, [(0, -.38, -.3), (.12, -.75, .1)], .01, 'metal', 0x7f8486, 5)
kit('modillion')(lambda m: m.L == 2 or box(m, F0, -.07, .07, -.1, .1, 0, .34, 'stone', B_, .012, 'kt', .15))
kit('dentil')(lambda m: m.L == 2 or [box(m, F0, u - .045, u + .045, -.05, .05, 0, .09, 'stone', B_, .006, 'kt', .1) for u in np.arange(.08, 1., .167)])
for nm, w in (('quoin-long', .5), ('quoin-short', .34)): kit(nm)(lambda m, w=w: block(m, F0, 0, w, .005, .385, .04, B_ * .95, .15, .018) if m.L < 2 else None)
@kit('lantern')
def _(m): lamp(m, F0, 0, 0)
@kit('plate')
def _(m): m.L == 0 and (box(m, F0, -.09, .09, -.2, .2, 0, .025, 'metal', 0x9c9a90, .005), [box(m, F0, -.06, .04, -.16 + i * .055, -.125 + i * .055, .025, .031, 'metal', 0x44484a, .003) for i in range(6)])
@kit('grille')
def _(m):
    if m.L == 0: box(m, F0, -.35, .35, 0, .3, 0, .02, 'metal', 0x2a2b2a, .004); [box(m, F0, u, u + .02, .01, .29, .02, .032, 'metal', 0x4a4a47) for u in np.arange(-.32, .33, .07)]
@kit('scaffold', ground=False)
def _(m): # one bay, 2.5 by 2 m high, .85 deep, its inner legs 25 cm off the wall
    pole, plank = 0x9aa0a1, 0x9b8461; r = .024; P = lambda u, v, n: F0.at(u, v, n)
    for n in (.25, 1.1): tube(m, [P(0, 0, n), P(0, 2, n)], r, 'metal', pole, 8); m.L == 0 and tube(m, [P(0, .96, n), P(0, 1.04, n)], r * 1.35, 'metal', 0x74797a, 8)
    tube(m, [P(0, 1.95, .25), P(0, 1.95, 1.1)], r, 'metal', pole, 8)
    for v in (.55, 1.0): tube(m, [P(0, v, 1.1), P(2.5, v, 1.1)], r, 'metal', pole, 8)
    for i in range(3): box(m, F0, .0, 2.48, 1.98, 2.03, .3 + i * .27, .55 + i * .27, 'wood', rgb(plank) * rnd(.8, 1.05), .004, '', .3)
    box(m, F0, 0, 2.5, 2.03, 2.18, 1.1, 1.125, 'wood', 0xa88f5e, .003, '', .2)
@kit('scaffold-brace')
def _(m): tube(m, [F0.at(0, 0, 1.13), F0.at(2.5, 2, 1.13)], .022, 'metal', 0x9aa0a1, 8)
@kit('ladder')
def _(m):
    a, b = V((.0, -.42, 0)), V((1.5, -.42, 2.05)); n = (b - a).normalized()
    for y in (0, -.38): tube(m, [a + V((0, y, 0)), b + V((0, y, 0))], .02, 'metal', 0xb0b3b2, 6)
    if m.L == 0: [tube(m, [a.lerp(b, k / 8), a.lerp(b, k / 8) + V((0, -.38, 0))], .014, 'metal', 0xb0b3b2, 5) for k in range(1, 8)]

# ---- the street
@kit('street-lamp', ground=True)
def _(m):
    g = 0x2c3331; turned(m, (0, 0, 0), [(.17, 0), (.17, .12), (.12, .2), (.105, .75), (.12, .8), (.075, .9), (.055, 1.1), (.045, 3.7), (.07, 3.74), (.07, 3.8), (.035, 3.86), (.035, 4.05)], 'metal', g, 14, dirt=.2)
    for z, r in ((4.05, .13), (4.55, .21)): turned(m, (0, 0, z), [(0, 0), (r, 0), (r, .035), (0, .035)], 'metal', g, 8)
    if m.L < 2: [tube(m, [(math.cos(t) * .12, math.sin(t) * .12, 4.07), (math.cos(t) * .2, math.sin(t) * .2, 4.56)], .009, 'metal', g, 4) for t in np.arange(.4, 6.6, math.pi / 2)]
    turned(m, (0, 0, 4.085), [(.115, 0), (.19, .465)], 'paint', 0xcfcabb, 8); turned(m, (0, 0, 4.585), [(.23, 0), (.12, .16), (.05, .2), (.03, .3), (0, .33)], 'metal', g, 8)
@kit('bollard', ground=True)
def _(m): turned(m, (0, 0, 0), [(.075, 0), (.075, .08), (.055, .12), (.05, .8), (.065, .83), (.06, .88), (0, .94)], 'metal', 0x2c3331, 12, dirt=.25)
@kit('bin', ground=True)
def _(m): turned(m, (0, 0, .0), [(.05, 0), (.05, .25), (.2, .27), (.22, .85), (.235, .86), (.235, .9), (.2, .9), (.18, .7), (0, .68)], 'metal', 0x35423c, 16, dirt=.3); m.L == 0 and [box(m, Frame((math.cos(t) * .213, math.sin(t) * .213, 0), (-math.sin(t), math.cos(t), 0), (math.cos(t), math.sin(t), 0)), -.012, .012, .3, .84, 0, .012, 'metal', 0x2a3530) for t in np.arange(0, 6.28, .33)]
@kit('bench', ground=True)
def _(m):
    for i in range(4): box(m, F0, -.85, .85, .43, .465, -.4 + i * .115, -.3 + i * .115, 'wood', rgb(0x7d5d40) * rnd(.85, 1.1), .006, '', .2)
    for i in range(3): box(m, F0, -.85, .85, .56 + i * .12, .65 + i * .12, -.45 - i * .025, -.42 - i * .025, 'wood', rgb(0x7d5d40) * rnd(.85, 1.1), .006, '', .2)
    for u in (-.68, .68): box(m, F0, u - .025, u + .025, 0, .43, -.03, .02, 'metal', IRON, .005); box(m, F0, u - .025, u + .025, 0, .9, -.5, -.45, 'metal', IRON, .005); box(m, F0, u - .025, u + .025, .39, .43, -.46, .02, 'metal', IRON)
@kit('bicycle', ground=True)
def _(m):
    if m.L < 2: bicycle(m, F0)
@kit('hoop', ground=True)
def _(m): tube(m, [(0, -.35, 0), (0, -.35, .62), (0, -.28, .76), (0, -.1, .82), (0, .1, .82), (0, .28, .76), (0, .35, .62), (0, .35, 0)], .024, 'metal', 0x8d9394, 10)
@kit('sign', ground=True)
def _(m): # a round plate and a small one under it, no words
    tube(m, [(0, 0, 0), (0, 0, 2.95)], .03, 'metal', 0x8f9596, 10); S = Frame((0, -.035, 2.62), (1, 0, 0), (0, -1, 0)); c = lambda r, n: [S.at(r * math.cos(t), r * math.sin(t), n) for t in np.linspace(0, math.tau, 25 if m.L == 0 else 11)[:-1]]
    m.poly(c(.3, 0), S.N, 'metal', 0xa5382f); m.poly(c(.245, .002), S.N, 'metal', 0x31517f); m.poly(c(.3, -.004), -S.N, 'metal', 0x9da1a2); B = Frame(S.o, S.dir(.707, .707, 0), S.N, S.dir(-.707, .707, 0)); m.poly([B.at(-.245, -.028, .004), B.at(.245, -.028, .004), B.at(.245, .028, .004), B.at(-.245, .028, .004)], S.N, 'metal', 0xa5382f); box(m, S, -.2, .2, -.52, -.36, -.004, 0, 'metal', 0xd0cfc8)
@kit('drain', ground=True)
def _(m):
    box(m, F0, -.25, .25, -.05, .012, -.2, .2, 'metal', 0x3d3b38, 0, 'b', .3)
    if m.L == 0: [m.poly([F0.at(u, .014, -.16), F0.at(u + .028, .014, -.16), F0.at(u + .028, .014, .16), F0.at(u, .014, .16)], (0, 0, 1), 'paint', 0x0a0a0a) for u in np.arange(-.21, .2, .055)]
@kit('manhole', ground=True)
def _(m): turned(m, (0, 0, 0), [(.36, 0), (.36, .008), (.33, .009), (.325, .004), (.3, .004), (.29, .009), (0, .009)], 'metal', 0x46433f, 24, dirt=.4); m.L == 0 and [box(m, F0, u, u + .03, .008, .013, v, v + .03, 'metal', 0x545049) for u in np.arange(-.21, .2, .075) for v in np.arange(-.21, .2, .075)]
@kit('wheelie', ground=True)
def _(m):
    for (a, b, z0, z1) in ((.24, .27, .06, .5), (.27, .3, .5, .94)): F = [V((x * (a if z == z0 else b), y * (a if z == z0 else b) * 1.15, z)) for z in (z0, z1) for x, y in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; [m.poly([F[i], F[(i + 1) % 4], F[(i + 1) % 4 + 4], F[i + 4]], [(0, -1, 0), (1, 0, 0), (0, 1, 0), (-1, 0, 0)][i], 'paint', A_, None, .25) for i in range(4)]
    box(m, F0, -.31, .31, .94, 1.0, -.38, .4, 'paint', A_ * .85, .02); [turned(m, (e * .24, .28, .1), [(0, -.03), (.1, -.03), (.1, .03), (0, .03)], 'cloth', 0x151617, 12, (1, 0, 0)) for e in (-1, 1)]
@kit('cabinet', ground=True)
def _(m): box(m, F0, -.55, .55, 0, .1, -.36, 0, 'stone', 0x8b8880, .01, 'k', .5); box(m, F0, -.53, .53, .1, 1.2, -.34, -.02, 'metal', 0x7f8781, .012, '', .3); m.L < 2 and (box(m, F0, -.56, .56, 1.2, 1.25, -.37, .02, 'metal', 0x747c76, .01), box(m, F0, -.003, .003, .14, 1.17, -.02, -.017, 'paint', 0x222422))
@kit('board', ground=True)
def _(m):
    for e in (-1, 1): S = Frame((0, 0, .98), (e, 0, 0), (0, -e * .97, .22), (0, e * .22, .97)); box(m, S, -.3, .3, -.98, 0, -.012, .012, 'wood', 0x5f4733, .004); m.poly([S.at(-.25, -.8, .014), S.at(.25, -.8, .014), S.at(.25, -.06, .014), S.at(-.25, -.06, .014)], S.N, 'paint', 0x23292a); m.L == 0 and [box(m, S, -.2 + rnd(0, .05), rnd(.02, .2), -.18 - i * .1, -.165 - i * .1, .014, .015, 'paint', 0xc9c6ba, 0, 'k') for i in range(6)]
@kit('cafe', ground=True)
def _(m): # a small table with two chairs
    turned(m, (0, 0, 0), [(.22, 0), (.03, .03), (.025, .7), (.33, .71), (.33, .735), (0, .735)], 'metal', 0x3c4040, 16)
    for e in (-1, 1):
        C = Frame((e * .58, 0, 0), (1, 0, 0), (0, -1, 0)); box(m, C, -.19, .19, .44, .47, -.19, .19, 'wood', 0x8c6a48, .01); [tube(m, [C.at(a, 0, b), C.at(a * .9, .45, b * .9)], .011, 'metal', IRON, 6) for a in (-.17, .17) for b in (-.17, .17)]
        [tube(m, [C.at(e * .18, .45, b), C.at(e * .24, .86, b)], .011, 'metal', IRON, 6) for b in (-.17, .17)]; B = Frame(C.at(e * .235, 0, 0), C.N, C.dir(e, 0, 0)); box(m, B, -.18, .18, .66, .86, -.01, .01, 'wood', 0x8c6a48, .006)
@kit('planter', ground=True)
def _(m):
    box(m, F0, -.45, .45, 0, .5, -.22, .22, 'wood', 0x5a5349, .012, 't', .3); m.poly([F0.at(-.43, .46, -.2), F0.at(.43, .46, -.2), F0.at(.43, .46, .2), F0.at(-.43, .46, .2)], (0, 0, 1), 'soil', 0x3a2f24, None, 1.); [shrub(m, (u, 0, .5), .24, .34, (0x4f6d38, 0x5f7d45), .17) for u in (-.24, .24)]
@kit('grate', ground=True)
def _(m):
    for i in range(6 if m.L == 0 else 1): r0, r1 = (.3 + i * .08, .355 + i * .08) if m.L == 0 else (.3, .76); [m.poly([V((math.cos(a) * r, math.sin(a) * r, .012)) for a, r in ((t, r0), (t, r1), (t + .3927, r1), (t + .3927, r0))], (0, 0, 1), 'metal', 0x37352f, None, .3) for t in np.arange(0, 6.28, .3927)]
    m.poly([(math.cos(t) * .78, math.sin(t) * .78, .006) for t in np.arange(0, 6.28, .3927)], (0, 0, 1), 'gravel', 0x2b251d)
kit('estate', ground=True)(estate)
def small(x, y, z): # the same skins pulled into a short, tall town car: only between and behind the wheels, which stay round
    q = 2.14 - y; q = q if q < 1.2 else 1.2 + (q - 1.2) * .8 if q < 2.9 else 2.56 + (q - 2.9) if q < 3.66 else 3.32 + (q - 3.66) * .62; up = max(0, z - .93); return (x * (1 + .05 * min(1, up * 4)), 1.85 - q, z + up * .17 + .03 * min(1, up * 8))
kit('hatch', ground=True, warp=small)(estate)

# ---- the ground between the blocks. Lengths run along x, through the middle; a hedge or fence is a run of these set end to end.
AT = lambda x=0, y=0, z=0: Frame((x, y, z), (1, 0, 0), (0, -1, 0))
STEEL, TIMBER = 0x8f9596, 0x8a6b4a
def bar(m, a, b, r=.03, col=STEEL, seg=8, surf='metal'): tube(m, [a, b], r, surf, col, [seg, 5, 3][m.L])
@kit('hedge', ground=True)
def _(m): hedge(m, AT(0, -.35), -1.5, 1.5, 1.3, .7)
@kit('hedge-low', ground=True)
def _(m): hedge(m, AT(0, -.3), -1.2, 1.2, .62, .6, (0x4d6334, 0x5a7140, 0x44582f))
@kit('shrub-a', ground=True)
def _(m): shrub(m, (0, 0, 0), .8, .62, (0x43592f, 0x506a3a, 0x3c5230), .22)
@kit('shrub-b', ground=True)
def _(m): shrub(m, (0, 0, 0), .95, .95, (0x5a6f3c, 0x6b7f49, 0x4e6337), .24, (0xd9d3c6, 0xc9a9b4))
@kit('shrub-c', ground=True)
def _(m): shrub(m, (0, 0, 0), .75, .32, (0x5d6a4c, 0x6f7a55, 0x55614a), .17, (0x8d7fa8, 0x9d92b4), .9)
@kit('fence', ground=True)
def _(m): # boards on two rails between posts, 2.5 m
    for u in (-1.25, 1.25): box(m, F0, u - .045, u + .045, 0, 1.62, -.045, .045, 'wood', rgb(TIMBER) * .8, .006 if m.L == 0 else 0, 'b', .4)
    if m.L == 2: return box(m, F0, -1.2, 1.2, .06, 1.5, -.012, .012, 'wood', rgb(TIMBER) * .92, 0, 'b', .3)
    for v in (.35, 1.2): box(m, F0, -1.2, 1.2, v, v + .07, -.045, -.012, 'wood', rgb(TIMBER) * .85, 0, 'k', .3)
    n = 17; [box(m, F0, -1.2 + i * 2.4 / n + .004, -1.2 + (i + 1) * 2.4 / n - .006, .05 + rnd(0, .012), 1.5 + rnd(-.008, .008), -.012, .01, 'wood', rgb(TIMBER) * rnd(.84, 1.08), .003 if m.L == 0 else 0, 'b', .3) for i in range(n)]
def wires(m, h, col, post=.03):
    for u in (-1.25, 1.25): box(m, F0, u - post, u + post, 0, h + .05, -post, post, 'metal', col, 0, 'b', .2)
    for v in ((.06, .26, h * .5, h - .2, h) if m.L == 0 else (.06, h * .5, h) if m.L == 1 else (h,)): bar(m, (-1.25, 0, v), (1.25, 0, v), .006 if m.L < 2 else .012, col, 5)
    if m.L < 2: [m.poly([F0.at(u - .004, .04, .0), F0.at(u + .004, .04, 0), F0.at(u + .004, h, 0), F0.at(u - .004, h, 0)], (0, -1, 0), 'metal', col) for u in np.arange(-1.2, 1.2, .1 if m.L == 0 else .2)]
kit('mesh', ground=True)(lambda m: wires(m, 1.2, 0x34473c))
kit('cage', ground=True)(lambda m: (wires(m, 3.0, 0x3c4a42, .035), m.L == 0 and [bar(m, (-1.25, 0, v), (1.25, 0, v), .006, 0x3c4a42, 5) for v in (.75, 1.1, 1.9, 2.3)]))
@kit('swing', ground=True)
def _(m): # two seats under one beam
    for e in (-1, 1): [bar(m, (e * 1.7, f * .95, 0), (e * 1.55, 0, 2.25), .045, TIMBER, 10, 'wood') for f in (-1, 1)]
    bar(m, (-1.75, 0, 2.27), (1.75, 0, 2.27), .055, STEEL, 12)
    for x, w in ((-.75, .12), (.75, -.05)):
        for e in (-.22, .22): bar(m, (x + e, 0, 2.24), (x + e, w, .5), .007 if m.L == 0 else .012, 0x9ea3a3, 5)
        box(m, AT(x, w, .45), -.24, .24, 0, .045, -.1, .1, 'cloth', 0x1d1e1f, .01 if m.L == 0 else 0)
@kit('slide', ground=True)
def _(m): # a small tower with a roof, steps and a steel slide
    red, grn = 0x9c4a35, 0x52705a
    for x in (-.6, .6):
        for y in (-.6, .6): box(m, AT(x, y), -.05, .05, 0, 2.75, -.05, .05, 'wood', TIMBER, .01 if m.L == 0 else 0, 'b', .3)
    box(m, F0, -.65, .65, 1.25, 1.32, -.65, .65, 'wood', TIMBER, 0, '', .2)
    for e in (-1, 1): R_ = Frame((e * .8, 0, 2.6), (0, e * 1., 0), V((e * .55, 0, .83)).normalized(), V((-e * .83, 0, .55)).normalized()); box(m, R_, -.8, .8, 0, .97, -.02, .02, 'paint', red, 0, '', .2)
    for y in (-.62, .62): box(m, AT(0, y), -.55, .55, 1.45, 2.0, -.015, .015, 'paint', grn, 0, '', .2)
    a, b = V((.62, 0, 1.3)), V((2.75, 0, .32)); d = (b - a).normalized(); up = V((-d.z, 0, d.x)); L = (b - a).length; C = Frame(a, (0, 1, 0), up, d)
    box(m, C, -.24, .24, 0, L, 0, .015, 'metal', 0xb9bdbd); [box(m, C, e * .25 - .015, e * .25 + .015, 0, L, 0, .17, 'metal', 0xa9adad) for e in (-1, 1)]; box(m, AT(3.05, 0, .3), -.32, .32, 0, .015, -.24, .24, 'metal', 0xb9bdbd); [bar(m, (2.8, e * .2, 0), (2.8, e * .2, .32), .02) for e in (-1, 1)]
    if m.L < 2: [bar(m, (-.72 - (4 - i) * .1, -.3, .25 + i * .25), (-.72 - (4 - i) * .1, .3, .25 + i * .25), .022, TIMBER, 8, 'wood') for i in range(5)]
    [bar(m, (-1.16, e * .32, 0), (-.62, e * .32, 1.5), .03) for e in (-1, 1)]
@kit('climber', ground=True)
def _(m): # an arch of bars to climb over
    N = 9; P = lambda t, y: (1.5 * math.cos(t), y, 1.75 * math.sin(t)); ts = [math.pi * i / N for i in range(N + 1)]
    for y in (-.6, .6): tube(m, [P(t, y) for t in ts], .028, 'metal', 0x9a4b36, [8, 5, 3][m.L])
    [bar(m, P(t, -.6), P(t, .6), .018, 0xa5a9a8, 6) for t in ts[1:-1:1 if m.L < 2 else 2]]
@kit('rider', ground=True)
def _(m): # an animal on a spring
    if m.L == 2: return
    bar(m, (0, 0, 0), (0, 0, .38), .075, 0x33383a, 10); box(m, F0, -.42, .3, .38, .62, -.1, .1, 'paint', 0xa8893f, .05 if m.L == 0 else 0); box(m, F0, .2, .48, .55, .92, -.07, .07, 'paint', 0xa8893f, .05 if m.L == 0 else 0); bar(m, (.22, -.24, .72), (.22, .24, .72), .014, STEEL)
@kit('sand-edge', ground=True)
def _(m): box(m, F0, -1.25, 1.25, -.05, .16, -.09, .09, 'wood', rgb(TIMBER) * .85, .015 if m.L == 0 else 0, 'b', .4)
@kit('ping-pong', ground=True)
def _(m): # cast in one, with a steel net
    box(m, F0, -1.37, 1.37, .7, .77, -.76, .76, 'stone', 0x8d948f, .012 if m.L == 0 else 0, '', .3); [box(m, F0, u - .09, u + .09, 0, .7, -.5, .5, 'stone', 0x9a9a94, 0, 'b', .5) for u in (-.85, .85)]; box(m, F0, -.012, .012, .77, .92, -.78, .78, 'metal', 0x767c7c)
    if m.L == 0: [m.poly([AT(0, 0, .772).at(*q) for q in ((a, 0, c), (b, 0, c), (b, 0, d), (a, 0, d))], (0, 0, 1), 'paint', 0xc9cbc6) for a, b, c, d in ((-1.37, 1.37, -.76, -.74), (-1.37, 1.37, .74, .76), (-1.37, -1.35, -.76, .76), (1.35, 1.37, -.76, .76))]
@kit('goal', ground=True)
def _(m): # the back of it to +y, with a board to throw at
    for e in (-1, 1): bar(m, (e * 1.5, 0, 0), (e * 1.5, 0, 2.), .045, 0xc9ccc9, 10); bar(m, (e * 1.5, 0, 2.), (e * 1.5, .9, 0), .03, 0xb9bdbb)
    bar(m, (-1.5, 0, 2.), (1.5, 0, 2.), .045, 0xc9ccc9, 10); bar(m, (0, .7, 0), (0, .7, 3.4), .06, 0x7d8484, 10); box(m, AT(0, .45, 2.75), -.75, .75, 0, .95, -.02, .02, 'paint', 0xc4c8c6, 0, '', .2)
    if m.L < 2: n = 14 if m.L == 0 else 10; tube(m, [(.225 * math.cos(math.tau * i / n), .18 + .225 * math.sin(math.tau * i / n), 3.0) for i in range(n + 1)], .012, 'metal', 0xa8512f, 5)
@kit('bin-store', ground=True)
def _(m): # slatted on three sides, open to the front, a flat roof
    for x in (-1.6, 1.6):
        for y in (-.75, .75): box(m, AT(x, y), -.05, .05, 0, 1.75, -.05, .05, 'metal', 0x3a4042, 0, 'b')
    box(m, F0, -1.72, 1.72, 1.75, 1.84, -.87, .87, 'metal', 0x5b6263, 0, '', .3); n = 14 if m.L < 2 else 1
    for F, a, b in ((AT(0, .75), -1.55, 1.55), (Frame((-1.6, 0, 0), (0, 1, 0), (-1, 0, 0)), -.7, .7), (Frame((1.6, 0, 0), (0, -1, 0), (1, 0, 0)), -.7, .7)): [box(m, F, a, b, .1 + i * 1.6 / n, .1 + (i + .8) * 1.6 / n, -.012, .012, 'wood', rgb(TIMBER) * rnd(.88, 1.05), 0, '', .25) for i in range(n)]
    for i, c in enumerate((0x2f3438, 0x2f3438, 0x2c4a6a, 0x5a4a2c)): x = -1.15 + i * .76; box(m, AT(x, .15), -.29, .29, .06, .98, -.35, .35, 'paint', rgb(c), .02 if m.L == 0 else 0); box(m, AT(x, .15), -.31, .31, .98, 1.05, -.38, .4, 'paint', rgb(c) * .85, 0)
@kit('path-lamp', ground=True)
def _(m): turned(m, (0, 0, 0), [(.075, 0), (.075, .9), (.05, .95), (.042, 3.6), (0, 3.6)], 'metal', 0x4a5051, [12, 8, 4][m.L], dirt=.2); turned(m, (0, 0, 3.6), [(.05, 0), (.17, .04), (.19, .3), (0, .3)], 'paint', 0xcfcdc2, [14, 8, 5][m.L]); turned(m, (0, 0, 3.9), [(.28, 0), (.28, .025), (.05, .08), (0, .08)], 'metal', 0x4a5051, [14, 8, 5][m.L])
@kit('bed-edge', ground=True)
def _(m): box(m, F0, -1.5, 1.5, -.05, .42, -.1, .1, 'stone', 0x9d9a92, .012 if m.L == 0 else 0, 'b', .3)
