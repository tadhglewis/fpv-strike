"""Models the houses of Kesten and draws their surface textures.
   blender -b --factory-startup -P tools/build-houses.py -- [family] [terrace] [tex]
Output, in public/city: <house>-<0..2>.bin at three levels of detail (read by src/city-house.ts), surf.webp and bump.webp (one square per surface, stacked).
Space: metres, z up, the street front looks to -Y (that is +Z in the game). Every vertex carries its tint, how much sky it sees, how dirty it is and which surface it is."""
import bpy, sys, os, math, json, struct, zlib
import numpy as np
from mathutils import Vector as V
from mathutils.bvhtree import BVHTree
HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'city'); os.makedirs(OUT, exist_ok=True)
WANT = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []; WANT = WANT or ['family', 'terrace', 'kit', 'tex']
R = np.random.default_rng(7); rnd = lambda a=0., b=1.: float(R.uniform(a, b))
# Surfaces: number, and how many metres one square of texture covers
SURF = {'paint': (0, 1, 1), 'render': (1, 1.4, 1.4), 'clay': (2, .5, .5), 'brick': (3, 1.5, 1.5), 'wood': (4, .8, .8), 'metal': (5, 1, 1), 'paver': (6, 1.2, 1.2), 'tiles': (7, 1.92, 2.04), 'stone': (8, 1.1, 1.1), 'gravel': (9, .8, .8), 'leaf': (10, 1, 1), 'cloth': (11, .5, .5), 'glass': (12, 1, 1), 'lacquer': (13, 1, 1), 'soil': (14, .8, .8)}
rgb = lambda h: h if isinstance(h, np.ndarray) else np.array([(h >> 16 & 255), (h >> 8 & 255), h & 255], float) / 255

class Mesh:
    """Loose polygons; welded, shaded and written at the end."""
    def __init__(s, lod): s.L = lod; s.tri = {'solid': [], 'glass': []}
    def poly(s, pts, n, surf, tint, uv=None, dirt=0., part='solid', ns=None):
        """A flat convex polygon that looks towards n. uv in metres."""
        pts = [V(p) for p in pts]; n = V(n).normalized(); c = V((0, 0, 0))
        for i in range(1, len(pts) - 1): c += (pts[i] - pts[0]).cross(pts[i + 1] - pts[0])
        if c.length < 1e-9: return
        if uv is None: a = V((0, 0, 1)) if abs(n.z) < .7 else V((0, 1, 0)); t = a.cross(n).normalized(); b = n.cross(t); uv = [(p.dot(t), p.dot(b)) for p in pts]
        if c.dot(n) < 0: pts = pts[::-1]; uv = uv[::-1]; dirt = dirt[::-1] if isinstance(dirt, list) else dirt; ns = ns[::-1] if ns else ns
        k, su, sv = SURF[surf]; tint = rgb(tint) if isinstance(tint, int) else tint; d = dirt if isinstance(dirt, list) else [dirt] * len(pts); ns = ns or [n] * len(pts)
        for i in range(1, len(pts) - 1): s.tri[part].append([(*pts[j], *ns[j], uv[j][0] / su, uv[j][1] / sv, *tint, d[j], k) for j in (0, i, i + 1)])

class Frame:
    """A flat place to build on: u to the right as seen from outside, v up, n out."""
    def __init__(s, o, U, N, Vv=None): s.o = V(o); s.U = V(U).normalized(); s.N = V(N).normalized(); s.V = V(Vv).normalized() if Vv else V((0, 0, 1))
    def at(s, u, v, n=0.): return s.o + s.U * u + s.V * v + s.N * n
    def dir(s, u, v, n): return s.U * u + s.V * v + s.N * n
    def move(s, u=0, v=0, n=0): return Frame(s.at(u, v, n), s.U, s.N, s.V)

def box(m, F, u0, u1, v0, v1, n0, n1, surf, tint, bev=0., skip='', dirt=0.):
    """A box, its edges cut off by `bev` so that they catch the light. skip: faces l r b t k f"""
    if m.L or min(u1 - u0, v1 - v0, n1 - n0) < bev * 2.5: bev = 0
    a, b = (u0, v0, n0), (u1, v1, n1); names = ['lr', 'bt', 'kf']
    for ax in range(3):
        for e in (0, 1):
            if names[ax][e] in skip: continue
            i, j = [k for k in range(3) if k != ax]; q = []
            for x, y in ((0, 0), (1, 0), (1, 1), (0, 1)): c = [0, 0, 0]; c[ax] = (a, b)[e][ax]; c[i] = (b[i] - bev) if x else (a[i] + bev); c[j] = (b[j] - bev) if y else (a[j] + bev); q.append(c)
            n = [0, 0, 0]; n[ax] = 1 if e else -1; m.poly([F.at(*c) for c in q], F.dir(*n), surf, tint, [((c[2] if ax == 0 else c[0]), (c[2] if ax == 1 else c[1])) for c in q], dirt)
    if bev:
        for ax in range(3):
            i, j = [k for k in range(3) if k != ax]
            for x in (0, 1):
                for y in (0, 1):
                    q = []
                    for (dx, dy, end) in ((0, 1, 0), (0, 1, 1), (1, 0, 1), (1, 0, 0)):
                        c = [0, 0, 0]; c[ax] = (b[ax] - bev) if end else (a[ax] + bev); c[i] = (b[i] - bev * dx) if x else (a[i] + bev * dx); c[j] = (b[j] - bev * dy) if y else (a[j] + bev * dy); q.append(c)
                    n = [0, 0, 0]; n[i] = 1 if x else -1; n[j] = 1 if y else -1; m.poly([F.at(*c) for c in q], F.dir(*n), surf, tint, None, dirt)

def moulding(m, F, u0, u1, prof, surf, tint, ends=True, dirt=0., mitre=0.):
    """A profile [(n, v)...], from its foot up over its outside, drawn along u, worn round where it bends gently. mitre: how much longer each end gets per metre of n"""
    N = [V((b[1] - a[1], -(b[0] - a[0]))).normalized() if math.dist(a, b) > 1e-6 else V((1, 0)) for a, b in zip(prof, prof[1:])]
    def soft(i, k): # normal at point k of segment i: shared with the next segment unless the corner is a real edge
        j = i - 1 if k == i else i + 1
        if m.L or not 0 <= j < len(N): return N[i]
        return (N[i] + N[j] * (1 if N[i].dot(N[j]) > .2 else .3)).normalized()
    for i, ((n0, v0), (n1, v1)) in enumerate(zip(prof, prof[1:])): a, b = soft(i, i), soft(i, i + 1); A, B = F.dir(0, a[1], a[0]), F.dir(0, b[1], b[0]); m.poly([F.at(u0 - mitre * n0, v0, n0), F.at(u1 + mitre * n0, v0, n0), F.at(u1 + mitre * n1, v1, n1), F.at(u0 - mitre * n1, v1, n1)], F.dir(0, N[i][1], N[i][0]), surf, tint, None, dirt, 'solid', [A, A, B, B])
    if ends and not mitre:
        for u, e in ((u0, -1), (u1, 1)): m.poly([F.at(u, v, n) for n, v in prof], F.dir(e, 0, 0), surf, tint)
def block(m, F, u0, u1, v0, v1, n, tint, dirt=.1, r=.026):
    """A dressed stone standing n proud, its edges rounded by weather and here and there chipped"""
    if m.L: return box(m, F, u0, u1, v0, v1, 0, n, 'stone', tint, 0, 'k', dirt)
    c = [(u0, v0, -1, -1), (u1, v0, 1, -1), (u1, v1, 1, 1), (u0, v1, -1, 1)]; hit = int(rnd(0, 4)) if rnd() < .22 else -1; big = rnd(.02, .055); rings = []
    for off, h, tilt in ((r, n, .16), (r * .3, n * .62, .9), (0., 0., 1.9)):
        ring = []
        for i, (u, v, a, b) in enumerate(c): o = lambda: off + (big * h / n * rnd(.7, 1.2) if i == hit else 0) + rnd(0, .003); ring.append((F.at(u - a * o(), v - b * o(), h), F.dir(a * tilt, b * tilt, 1).normalized()))
        rings.append(ring)
    m.poly([p for p, _ in rings[0]], F.N, 'stone', tint, None, dirt, 'solid', [q for _, q in rings[0]])
    for A, B in zip(rings, rings[1:]):
        for i in range(4): j = (i + 1) % 4; a, b = c[i], c[j]; m.poly([A[i][0], A[j][0], B[j][0], B[i][0]], F.dir((a[2] + b[2]) / 2, (a[3] + b[3]) / 2, .5), 'stone', tint, None, dirt + .15, 'solid', [A[i][1], A[j][1], B[j][1], B[i][1]])
def turned(m, c, prof, surf, tint, seg=12, axis=(0, 0, 1), dirt=0.):
    """Something round: [(radius, height)...] turned about an axis through c"""
    c = V(c); d = V(axis).normalized(); x = d.cross(V((0, 1, 0)) if abs(d.y) < .9 else V((1, 0, 0))).normalized(); y = d.cross(x); seg = seg if m.L == 0 else max(6, seg // 2); rd = lambda t: x * math.cos(t) + y * math.sin(t); N = [V((b[1] - a[1], a[0] - b[0])).normalized() for a, b in zip(prof, prof[1:])]
    at = lambda i, k: (N[i] + N[k]).normalized() if 0 <= k < len(N) and N[i].dot(N[k]) > .5 else N[i]; n = lambda q, t: rd(t) * q[0] + d * q[1]
    for i, ((r0, h0), (r1, h1)) in enumerate(zip(prof, prof[1:])):
        A, B = at(i, i - 1), at(i, i + 1)
        for k in range(seg): t0, t1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg; m.poly([c + rd(t0) * r0 + d * h0, c + rd(t1) * r0 + d * h0, c + rd(t1) * r1 + d * h1, c + rd(t0) * r1 + d * h1], n(N[i], (t0 + t1) / 2), surf, tint, None, dirt, 'solid', [n(A, t0), n(A, t1), n(B, t1), n(B, t0)])

def tube(m, pts, r, surf, tint, seg=8, half=False):
    """A round pipe through points; half: an open gutter"""
    if m.L == 2: return
    seg = seg if m.L == 0 else 4; pts = [V(p) for p in pts]; rings = []
    for i, p in enumerate(pts):
        d = ((pts[min(i + 1, len(pts) - 1)] - p).normalized() + (p - pts[max(0, i - 1)]).normalized()).normalized(); a = V((0, 0, 1)) if abs(d.z) < .9 else V((0, 1, 0)); x = d.cross(a).normalized(); y = x.cross(d)
        rings.append([((x * math.cos(t) + y * math.sin(t)), p) for t in [(math.pi + math.pi * k / seg if half else 2 * math.pi * k / seg) for k in range(seg + 1)]])
    for A, B in zip(rings, rings[1:]):
        for k in range(seg):
            q = [A[k], A[k + 1], B[k + 1], B[k]]; m.poly([p + n * r for n, p in q], sum((n for n, _ in q), V((0, 0, 0))), surf, tint, None, 0, 'solid', [n for n, _ in q])
            if half: m.poly([p + n * r * .93 for n, p in q], -sum((n for n, _ in q), V((0, 0, 0))), surf, tint * .7 if not isinstance(tint, int) else rgb(tint) * .6, None, .6, 'solid', [-n for n, _ in q])

def clip(poly, planes):
    """Cut a polygon in (u, v) by half planes a*u + b*v <= c"""
    for a, b, c in planes:
        out = []
        for i in range(len(poly)):
            p, q = poly[i], poly[(i + 1) % len(poly)]; dp, dq = a * p[0] + b * p[1] - c, a * q[0] + b * q[1] - c
            if dp <= 0: out.append(p)
            if (dp < 0) != (dq < 0) and abs(dp - dq) > 1e-9: t = dp / (dp - dq); out.append((p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t))
        poly = out
        if len(poly) < 3: return []
    return poly

def wall(m, F, w, h, holes, surf, tint, cut=(), reveal=.14, base=0., foot=True, inner=None):
    """A wall with openings [(u0, u1, v0, v1)]. Dirt gathers at the foot, below openings and under the top."""
    if m.L == 2: holes = [q for q in holes if q[2] - base < .2] # far windows lie on the wall
    step = [.62, 3., 99][m.L]; us, vs = {0., w}, {base, h}
    for u0, u1, v0, v1 in holes: us |= {u0, u1}; vs |= {v0, v1}; 
    if m.L == 0:
        for u0, u1, v0, v1 in holes: us |= {u0 - .1, u1 + .1}; vs |= {v0 - .12, v0 - .6, v1 + .12}
        vs |= {base + .12, base + .4, h - .15}
    def fill(s, hi, lo):
        s = sorted(x for x in s if lo <= x <= hi); o = [s[0]]
        for x in s[1:]:
            if x - o[-1] < .02 and x not in (hi,): continue
            k = max(1, math.ceil((x - o[-1]) / step)); o += [o[-1] + (x - o[-1]) * i / k for i in range(1, k + 1)]
        return o
    if m.L == 0: # keep opening edges exact: only drop helper lines that crowd them
        hard = {0., w} | {x for q in holes for x in q[:2]}; us = {x for x in us if x in hard or min(abs(x - y) for y in hard) > .03}; hard = {base, h} | {x for q in holes for x in q[2:]}; vs = {x for x in vs if x in hard or min(abs(x - y) for y in hard) > .03}
    us, vs = fill(us, w, 0.), fill(vs, h, base)
    def dirt(u, v):
        d = .62 * math.exp(-max(0, v - base) / .32) if foot else 0.; d += .3 * math.exp(-max(0, h - v) / .28)
        for u0, u1, v0, v1 in holes:
            if v <= v0 and u0 - .12 <= u <= u1 + .12: d += math.exp(-(v0 - v) / .55) * (.62 if min(abs(u - u0), abs(u - u1)) < .15 else .24)
        return min(1., d + .06)
    for a, b in zip(us, us[1:]):
        for c, d in zip(vs, vs[1:]):
            x, y = (a + b) / 2, (c + d) / 2
            if any(u0 < x < u1 and v0 < y < v1 for u0, u1, v0, v1 in holes): continue
            q = clip([(a, c), (b, c), (b, d), (a, d)], cut)
            if q: m.poly([F.at(u, v) for u, v in q], F.N, surf, tint, q, [dirt(u, v) for u, v in q])
    if m.L < 2:
        t = tint if inner is None else inner
        for u0, u1, v0, v1 in holes:
            for (p, q, n) in (((u0, v0), (u0, v1), (1, 0, 0)), ((u1, v0), (u1, v1), (-1, 0, 0)), ((u0, v1), (u1, v1), (0, -1, 0)), ((u0, v0), (u1, v0), (0, 1, 0))): m.poly([F.at(*p), F.at(*q), F.at(*q, -reveal), F.at(*p, -reveal)], F.dir(*n), surf, t, None, .25)

# Two colours a part leaves open, to be filled in by each house that uses it: written as pure magenta and pure cyan, times a shade
A_, B_ = np.array([1., 0., 1.]), np.array([0., 1., 1.])
GLASS = 0x20272b
def pane(m, F, u0, u1, v0, v1, n):
    if m.L: m.poly([F.at(u0, v0, n), F.at(u1, v0, n), F.at(u1, v1, n), F.at(u0, v1, n)], F.N, 'glass', rgb(GLASS) * rnd(.7, 1.5)); return
    a, b = rnd(-.012, .012), rnd(-.012, .012); k = .006 # every pane sits a little differently and is not quite flat, so reflections break from one to the next
    q = [(u0, v0, -1, -1), (u1, v0, 1, -1), (u1, v1, 1, 1), (u0, v1, -1, 1)]; m.poly([F.at(u, v, n) for u, v, _, _ in q], F.N, 'glass', 0xaab8b4, None, 0, 'glass', [F.dir(a + x * k, b + y * k, 1).normalized() for _, _, x, y in q])

def room(m, F, u0, u1, v0, v1, n, kind=0):
    """What is seen through the glass: a shallow room, curtains, something on the sill"""
    if m.L: return
    c = [0xb9ad9a, 0xc9c2b4, 0xa9a79c, 0xb79f86][int(rnd(0, 4))]; d = 1.7; x0, x1, y0, y1 = u0 - .5, u1 + .5, v0 - .6, v1 + .25
    for q, nn, t in (([(x0, y0, n - d), (x1, y0, n - d), (x1, y1, n - d), (x0, y1, n - d)], (0, 0, 1), c), ([(x0, y0, n), (x0, y0, n - d), (x0, y1, n - d), (x0, y1, n)], (1, 0, 0), c), ([(x1, y0, n), (x1, y0, n - d), (x1, y1, n - d), (x1, y1, n)], (-1, 0, 0), c), ([(x0, y0, n), (x1, y0, n), (x1, y0, n - d), (x0, y0, n - d)], (0, 1, 0), 0x6d5238), ([(x0, y1, n), (x1, y1, n), (x1, y1, n - d), (x0, y1, n - d)], (0, -1, 0), 0xd8d4ca)): m.poly([F.at(*p) for p in q], F.dir(*nn), 'paint', rgb(t) * .55)
    if rnd() < .7: a = rnd(x0 + .3, x1 - 1.); box(m, F, a, a + rnd(.5, .9), y0 + 1.1, y0 + 1.7, n - d + .01, n - d + .05, 'paint', [0x4a5a62, 0x7a4a36, 0x5e6b4a, 0x34302c][int(rnd(0, 4))])
    w = u1 - u0; cloth = [0xe9e6dc, 0xf0eee8, 0xd9d0bd, 0xe3ddd0][int(rnd(0, 4))]
    def drape(a, b, lo, amp=.025, t=cloth):
        k = max(6, int((b - a) / .035)); p = [(a + (b - a) * i / k, n - .12 + amp * math.sin(i * 1.9 + a * 9) * (.6 + .4 * math.sin(i * .7))) for i in range(k + 1)]
        for (ua, na), (ub, nb) in zip(p, p[1:]): m.poly([F.at(ua, lo, na), F.at(ub, lo, nb), F.at(ub, v1 + .05, nb), F.at(ua, v1 + .05, na)], F.dir(-(nb - na), 0, ub - ua), 'cloth', t)
    if kind == 1: drape(u0 - .05, u1 + .05, v1 - (v1 - v0) * rnd(.35, .5))
    else: s = w * rnd(.16, .27); drape(u0 - .05, u0 + s, v0 - .1); drape(u1 - s, u1 + .05, v0 - .1)
    if rnd() < .3: box(m, F, u0, u1, v1 - (v1 - v0) * rnd(.15, .45), v1, n - .07, n - .06, 'cloth', 0xd6d0c2)
    if rnd() < .5: a = rnd(u0 + .2, u1 - .3); box(m, F, a, a + .13, v0, v0 + .12, n - .24, n - .11, 'paint', [0xa5532f, 0xe6e2d8, 0x3f5560][int(rnd(0, 3))], .01); bush(m, F.at(a + .065, v0 + .22, n - .17), .1, .13, 26, .05, [0x4f6b35, 0x3f5a30])

def window(m, F, q, leaves=2, transom=0., bars=0, col=0xeceae4, reveal=.14, sill=0xcfccc3, sill_surf='metal', net=0):
    """A casement window in the opening q: frame, sashes, glazing bars, glass and sill"""
    u0, u1, v0, v1 = q; n = -reveal; f = .055
    if m.L == 2: m.poly([F.at(u0, v0, .012), F.at(u1, v0, .012), F.at(u1, v1, .012), F.at(u0, v1, .012)], F.N, 'paint', rgb(col) * .82); us = [u0 + (u1 - u0) * i / leaves for i in range(leaves + 1)]; [pane(m, F, a + .06, b - .06, v0 + .09, v1 - .09, .02) for a, b in zip(us, us[1:])]; return
    if m.L == 0:
        for a, b, c, d in ((u0, u1, v0, v0 + f), (u0, u1, v1 - f, v1), (u0, u0 + f, v0 + f, v1 - f), (u1 - f, u1, v0 + f, v1 - f)): box(m, F, a, b, c, d, n - .07, n, 'paint', col)
    t = v1 - f - (v1 - v0) * transom if transom else v1 - f; rows = [(v0 + f, t - (.03 if transom else 0))] + ([(t + .03, v1 - f)] if transom else [])
    if transom: box(m, F, u0 + f, u1 - f, t - .032, t + .032, n - .07, n + .012, 'paint', col)
    w = (u1 - u0 - 2 * f) / leaves; s = .058 if m.L == 0 else .1
    for a, b in rows:
        for i in range(leaves):
            x0 = u0 + f + w * i + 0; x1 = u0 + f + w * (i + 1)
            for q2 in ((x0, x1, a, a + s), (x0, x1, b - s, b), (x0, x0 + s, a + s, b - s), (x1 - s, x1, a + s, b - s)): box(m, F, *q2, n - .055, n + .014, 'paint', col, 0, '' if m.L == 0 else 'lrbtk')
            pane(m, F, x0 + s, x1 - s, a + s, b - s, n - .016)
            if m.L == 0 and bars and b - a > .6:
                for k in range(1, bars + 1): y = a + s + (b - a - 2 * s) * k / (bars + 1); box(m, F, x0 + s, x1 - s, y - .011, y + .011, n - .03, n - .004, 'paint', col, .003)
        if leaves == 2 and m.L == 0: c = (u0 + u1) / 2; box(m, F, c - .026, c + .026, a, b, n + .012, n + .024, 'paint', col); box(m, F, c - .008, c + .008, (a + b) / 2 - .06, (a + b) / 2 + .03, n + .024, n + .045, 'metal', 0xb8b6ae, .003)
    if net >= 0: room(m, F, u0, u1, v0, v1, n - .08, net)
    if sill is not None: moulding(m, F, u0 - .04, u1 + .04, [(-reveal, v0 - .035), (.05, v0 - .05), (.05, v0 - .02), (-reveal, v0 + .012)], sill_surf, sill, dirt=.2)

# ---- plants: twigs of real-sized leaves on small cards, each lit as the side of the plant it grows on. dirt carries how deep in the leaves a card is.
def greens(cols): c = rgb(cols[int(rnd(0, len(cols)))]); return np.clip(c * rnd(.72, 1.06) + np.array([rnd(-.015, .03), rnd(-.01, .02), 0]), 0, 1)
def twig(m, p, n, size, tint, deep):
    d = (V(n) * .7 + V(R.normal(size=3)) * .8).normalized(); a = d.cross(V((rnd(-.6, .6), rnd(-.6, .6), 1))).normalized(); b = a.cross(d); b = -b if b.z < 0 else b; h = size / 2; x, y = int(rnd(0, 2)) * .5, int(rnd(0, 2)) * .5; fl = rnd() < .5
    m.poly([p - a * h - b * h, p + a * h - b * h, p + a * h + b * h, p - a * h + b * h], d, 'leaf', tint, [(x + (.5 if (u > 0) != fl else 0), y + (.5 if v > 0 else 0)) for u, v in ((0, 0), (1, 0), (1, 1), (0, 1))], min(1., max(0., deep)), 'solid', [(V(n).normalized() + a * u * .55 + b * v * .55).normalized() for u, v in ((-1, -1), (1, -1), (1, 1), (-1, 1))])
def shrub(m, c, r, h, cols, size=.24, flower=None, thick=1.):
    """A loose clump: several uneven lumps, sparse at the foot, with stray shoots"""
    c = V(c); lumps = [(c + V((0, 0, h * .9)), r * .72, h * .8)] + [(c + V((r * .5 * math.cos(t), r * .5 * math.sin(t), h * rnd(.55, 1.05))), r * rnd(.42, .66), h * rnd(.45, .75)) for t in [rnd(0, 6.3) for _ in range(5)]]
    n = int(380 * thick * max(r, .25) * max(h, .25) * (.24 / size) ** 1.7); n = [n, int(n * .3), 3][m.L]; size = max(r, h) * 1.05 if m.L == 2 else size * [1, 1.7][m.L]
    for i in range(n):
        q, a, b = lumps[int(rnd(0, len(lumps)))]; d = V(R.normal(size=3)).normalized(); k = rnd(.35, 1.) ** .6 * (1.18 if rnd() < .06 else 1.); p = q + V((d.x * a * k, d.y * a * k, d.z * b * k)); p.z = max(p.z, c.z + size * .3); f = min(1., (p - c - V((0, 0, h * .8))).length / max(r, h)); up = min(1., (p.z - c.z) / (h * 1.5))
        twig(m, p, d + V((0, 0, .45)) + V(R.normal(size=3)) * .22, size * rnd(.75, 1.2), greens(cols) * (.8 + .25 * up), 1 - (.25 + .45 * f + .3 * up))
        if flower and m.L < 2 and f > .75 and up > .45 and rnd() < .5:
            for _ in range(3 if m.L == 0 else 1): t = p + d * size * .3 + V((rnd(-.05, .05), rnd(-.05, .05), 0)); m.poly([t + V((math.cos(e) * .032, math.sin(e) * .032, 0)) for e in (0, 1.26, 2.5, 3.8, 5.)], (0, 0, 1), 'paint', rgb(flower[int(rnd(0, len(flower)))]) * rnd(.85, 1.05), None, 0, 'solid', [(d + V((0, 0, 1))).normalized()] * 5)
def bush(m, c, r, h, count, size, cols):
    if m.L == 0:
        c = V(c)
        for _ in range(9): twig(m, c + V((rnd(-r, r) * .6, rnd(-r, r) * .4, rnd(-h, h) * .6)), (0, -1, .5), .15, greens(cols), .2)
def hedge(m, F, u0, u1, h, d, cols=(0x45602e, 0x4f6c36, 0x3b5529)):
    """Clipped once a year and grown out since: the faces wander and shoots stand up out of the top"""
    box(m, F, u0 + .16, u1 - .16, .1, h - .2, -d + .17, -.17, 'cloth', 0x34472a, 0, 'b'); k, size = [(105, .19), (18, .38), (1.1, 1.05)][m.L]
    for a, b, place, n in (((u1 - u0), h, lambda s, t: (u0 + s, t, 0), (0, 0, 1)), ((u1 - u0), h, lambda s, t: (u0 + s, t, -d), (0, 0, -1)), ((u1 - u0), d, lambda s, t: (u0 + s, h, -t), (0, 1, 0)), (d, h, lambda s, t: (u0, t, -s), (-1, 0, 0)), (d, h, lambda s, t: (u1, t, -s), (1, 0, 0))):
        for _ in range(int(a * b * k) + 1):
            s, t = rnd(0, a), rnd(0, b); p = place(s, t); wob = .07 * math.sin(p[0] * 2.1 + p[1] * 2.7) + .05 * math.sin(p[0] * 5.3 + 1); deep = rnd(0, .16); o = wob - deep - .04 + (rnd(.04, .16) if n[1] and rnd() < .16 else 0)
            twig(m, F.at(p[0] + n[0] * o, max(.1, p[1] + n[1] * o), p[2] + n[2] * o), F.dir(*n) + V((0, 0, .35)) + V(R.normal(size=3)) * .25, size * rnd(.75, 1.2), greens(cols) * (.75 + .25 * min(1, p[1] / .6)), .1 + deep * 2.6 + .3 * math.exp(-p[1] / .25))
def worn(m, pts, cover, tint=0x54462f):
    """Bare earth showing through the grass: most bare in the middle, none at the rim"""
    pts = [V(p) for p in pts]; c = sum(pts, V((0, 0, 0))) / len(pts)
    for a, b in zip(pts, pts[1:] + pts[:1]): m.poly([c, a, b], (0, 0, 1), 'soil', tint, None, [cover, 0., 0.])

# ---- roofs
def noise(x, y, k=0): return (math.sin(x * 1.7 + k * 3.1 + 1.3 * math.sin(y * .9 + k)) + math.sin(y * 1.3 + 2.1 * math.sin(x * .7 - k)) + math.sin((x + y) * 2.9 + k * 1.7)) / 3
def settle(x, w, v, k=0): return -(.055 * math.sin(math.pi * max(0, min(1, x / w))) + .022 * noise(x * .9, v * .8, k)) * min(1, v / 1.6) # how far an old roof has sunk between its walls
class Sunk(Frame):
    def __init__(s, F, w, k=0): Frame.__init__(s, F.o, F.U, F.N, F.V); s.w = w; s.k = k
    def at(s, u, v, n=0.): return Frame.at(s, u, v, n + settle(u, s.w, v, s.k))
def tiled(m, F, w, L, cols, holes=(), moss=.25, stain=None, wob=.004):
    """Pantiles on a slope: F lies in the slope, v runs up it. Every tile is a real one close up; further off, a texture of the same tiles"""
    F = Sunk(F, w); W, G = .24, .34; nu, nv = round(w / W), round(L / G); W, G = w / nu, L / nv; seg = 6; prof = [(k / seg, .032 * (math.sin(math.pi * min(1, k / seg / .62)) if k / seg < .62 else -.32 * math.sin(math.pi * (k / seg - .62) / .38))) for k in range(seg + 1)]
    mean = np.mean([rgb(c) for c in cols], 0)
    tone = (mean * .86 + mean.mean() * .14) * .9; e = m.L == 0; k = [.8, 1.6, 99][m.L]; us, vs = {W if e else 0., w - W if e else w}, {G if e else 0., L}
    for a, b, c, d in holes: us |= {max(0, a), min(w, b)}; vs |= {max(0, c), min(L, d)}
    spread = lambda s: sorted({x + (y - x) * i / max(1, math.ceil((y - x) / k)) for x, y in zip(sorted(s), sorted(s)[1:]) for i in range(max(1, math.ceil((y - x) / k)) + 1)}); us, vs = spread(us), spread(vs); mossy = lambda u, v: moss * max(0, .5 + noise(u, v)) * (1.2 - v / L)
    for a, b in zip(us, us[1:]):
        for c, d in zip(vs, vs[1:]):
            if any(h[0] < (a + b) / 2 < h[1] and h[2] < (c + d) / 2 < h[3] for h in holes): continue
            q = [(a, c), (b, c), (b, d), (a, d)]; dark = 1 - .3 * bool(stain and stain[0] < (a + b) / 2 < stain[1] and (c + d) / 2 < stain[2]); m.poly([F.at(u, v, .035) for u, v in q], F.N, 'tiles', tone * dark, [(u / W * .24, v / G * .34) for u, v in q], [mossy(u, v) for u, v in q])
    if not e: return
    for a, b, n in (((W, G), (w - W, G), (0, -1, 0)), ((W, G), (W, L), (-1, 0, 0)), ((w - W, G), (w - W, L), (1, 0, 0))): m.poly([F.at(*a, .036), F.at(*b, .036), F.at(*b, -.05), F.at(*a, -.05)], F.dir(*n), 'clay', tone * .45) # nothing shows through where the real tiles begin
    for j in range(nv):
        for i in range(nu):
            if j and 0 < i < nu - 1: continue
            u, v = i * W, j * G; cu, cv = u + W / 2, v + G / 2
            if any(a < cu < b and c < cv < d for a, b, c, d in holes): continue
            lift, sk = rnd(-wob, wob), rnd(-wob, wob); lo = [(u + p * W + sk, v - (.045 if j == 0 else 0), h + .05 + lift) for p, h in prof]; hi = [(u + p * W, v + G, h + .012 if i in (0, nu - 1) else .037) for p, h in prof]; mo = mossy(cu, cv)
            for k in range(seg): # the picture on them gives the shading, so they match the rest of the roof; only the outline is real
                m.poly([F.at(*lo[k]), F.at(*lo[k + 1]), F.at(*hi[k + 1]), F.at(*hi[k])], F.N, 'tiles', tone, [(x / W * .24, y / G * .34) for x, y in ((u + prof[k][0] * W, v + .004), (u + prof[k + 1][0] * W, v + .004), (u + prof[k + 1][0] * W, v + G - .004), (u + prof[k][0] * W, v + G - .004))], mo, 'solid', [F.N] * 4)
                m.poly([F.at(*lo[k]), F.at(*lo[k + 1]), F.at(lo[k + 1][0], lo[k + 1][1], lo[k + 1][2] - .045), F.at(lo[k][0], lo[k][1], lo[k][2] - .045)], F.dir(0, -1, 0), 'clay', tone * .8)
def ridge(m, a, b, cols, r=.125, pitch=1.):
    a, b = V(a), V(b); L = (b - a).length; d = (b - a).normalized(); s = d.cross(V((0, 0, 1))).normalized(); n = max(1, round(L / .38)) if m.L == 0 else 1; seg = 4 if m.L == 0 else 2
    for i in range(n):
        t = rgb(cols[int(rnd(0, len(cols)))]) * rnd(.85, 1.15) if m.L == 0 else np.mean([rgb(c) for c in cols], 0); p, q = a + d * (L * i / n - (.03 if i else 0)), a + d * (L * (i + 1) / n); p, q = p + V((0, 0, settle(L * i / n, L, 9) * 1.3 + rnd(-.006, .006))), q + V((0, 0, settle(L * (i + 1) / n, L, 9) * 1.3)); r0, r1 = r * 1.08, r
        for k in range(seg):
            A, B = [math.pi * (x / seg * .84 + .08) for x in (k, k + 1)]; f = lambda t2: s * math.cos(t2) + V((0, 0, 1)) * math.sin(t2); m.poly([p + f(A) * r0, p + f(B) * r0, q + f(B) * r1, q + f(A) * r1], f(A) + f(B), 'clay', t, None, .15, 'solid', [f(A), f(B), f(B), f(A)])
        if m.L == 0: m.poly([p + f2 * r0 for f2 in [s * math.cos(math.pi * (x / 4 * .84 + .08)) + V((0, 0, 1)) * math.sin(math.pi * (x / 4 * .84 + .08)) for x in range(5)]], -d, 'clay', t * .6)
def chimney(m, x, y, z0, z1, w, d, pots=2):
    F = Frame((x, y - d / 2, 0), (1, 0, 0), (0, -1, 0)); box(m, F, -w / 2, w / 2, z0, z1, -d, 0, 'brick', 0xa88f84, .006, 'bt', .25); box(m, F, -w / 2 - .035, w / 2 + .035, z1 - .3, z1 - .18, -d - .035, .035, 'brick', 0xa88f84, .006, '', .3); box(m, F, -w / 2 - .07, w / 2 + .07, z1, z1 + .09, -d - .07, .07, 'stone', 0x9b978e, .012, '', .5)
    for i in range(pots):
        if m.L == 2: break
        u = (i - (pots - 1) / 2) * .28; tube(m, [F.at(u, z1 + .08, -d / 2), F.at(u, z1 + .4, -d / 2)], .085, 'clay', 0x8a5a44, 10); tube(m, [F.at(u, z1 + .36, -d / 2), F.at(u, z1 + .42, -d / 2)], .105, 'clay', 0x8a5a44, 10); m.poly([F.at(u + .08 * math.cos(t), z1 + .4, -d / 2 + .08 * math.sin(t)) for t in np.linspace(0, 6.283, 9)[:-1]], (0, 0, 1), 'paint', 0x0c0b0a)
def gutter(m, a, b, down, tint=0x9a9fa1, brackets=True):
    """Half-round gutter from a to b with a fall pipe: down = [points]"""
    a, b = V(a), V(b); tube(m, [a, b], .075, 'metal', tint, 8, True); d = (b - a).normalized()
    if m.L == 0:
        for e in (a, b): tube(m, [e - d * .01, e + d * .01], .078, 'metal', tint, 8, True)
        for i in range(int((b - a).length / .8) + 1): p = a + d * min((b - a).length, .1 + i * .8); tube(m, [p - d * .012, p + d * .012], .083, 'metal', rgb(tint) * .8, 8, True)
    if down:
        tube(m, down, .05, 'metal', tint, 10)
        if m.L == 0:
            for i in range(1, 9): p = V(down[-2]).lerp(V(down[-1]), i / 9); tube(m, [p, p + V((0, 0, .035))], .058, 'metal', rgb(tint) * .75, 10)

def door(m, F, u, v, w, h, col, reveal=.2, glazed=True, frame=0xeceae4):
    n = -reveal; box(m, F, u, u + .08, v, v + h, n - .08, n, 'paint', frame, .006); box(m, F, u + w - .08, u + w, v, v + h, n - .08, n, 'paint', frame, .006); box(m, F, u + .08, u + w - .08, v + h - .08, v + h, n - .08, n, 'paint', frame, .006)
    a, b = u + .08, u + w - .08; top = v + h - .08; box(m, F, a, b, v + .015, top, n - .07, n - .02, 'wood', col, .004)
    if m.L == 2: return
    for i, (y0, y1) in enumerate(((.18, .62), (.74, 1.0))): box(m, F, a + .13, b - .13, v + y0, v + y1, n - .02, n - .004, 'wood', rgb(col) * 1.06, .012)
    c = (a + b) / 2
    for x0, x1 in ((a + .13, c - .03), (c + .03, b - .13)): box(m, F, x0 - .02, x1 + .02, v + 1.1, top - .13, n - .02, n - .006, 'wood', rgb(col) * 1.06, .006); (pane if m.L else lambda *q: m.poly([F.at(x0, v + 1.13, n), F.at(x1, v + 1.13, n), F.at(x1, top - .16, n), F.at(x0, top - .16, n)], F.N, 'glass', 0x39434a))(m, F, x0, x1, v + 1.13, top - .16, n - .004)
    box(m, F, b - .1, b - .065, v + .92, v + 1.16, n - .02, n - .008, 'metal', 0xb9b7b0, .003); box(m, F, b - .2, b - .07, v + 1.05, v + 1.07, n + .03, n + .05, 'metal', 0xb9b7b0, .005); box(m, F, a, b, v, v + .16, n - .02, n - .012, 'metal', 0x8f8c84)

def lamp(m, F, u, v): 
    if m.L == 0: box(m, F, u - .05, u + .05, v, v + .22, .0, .03, 'metal', 0x2c2e30, .004); box(m, F, u - .06, u + .06, v + .02, v + .2, .05, .16, 'glass', 0xd9d4c4, .008); box(m, F, u - .075, u + .075, v + .2, v + .225, .0, .175, 'metal', 0x2c2e30, .004)

# ---------------------------------------------------------------- the detached house
CLAY = [0x634840, 0x5c433c, 0x6a4d42, 0x56423b, 0x654a41, 0x6f564b, 0x4d3e39]
def family(m):
    w, d, base, eave = 10.6, 8.6, .45, 4.25; T = math.tan(math.radians(47)); wallc = 0xbdb39d; white = 0xd8d6d0; x0, y0 = -w / 2, -d / 2; over, verge = .52, .38; zr = eave + d / 2 * T
    front, back = Frame((x0, y0, 0), (1, 0, 0), (0, -1, 0)), Frame((-x0, -y0, 0), (-1, 0, 0), (0, 1, 0)); left, right = Frame((x0, -y0, 0), (0, -1, 0), (-1, 0, 0)), Frame((-x0, y0, 0), (0, 1, 0), (1, 0, 0))
    g0, g1 = base + .92, base + 2.3
    fw = [(1., 2.05, g0, g1), (3.15, 4.25, base, base + 2.32), (5.7, 6.8, g0, g1), (7.9, 9.8, g0 - .1, g1)]; wall(m, front, w, eave, fw, 'render', wallc, base=base)
    window(m, front, fw[0], 2, 0, 1); window(m, front, fw[2], 2, 0, 1, net=1); window(m, front, fw[3], 3); door(m, front, 3.15, base, 1.1, 2.32, 0x3f5148, .14)
    bw = [(1., 2.2, g0, g1), (3.2, 6., base, g1), (7.4, 8.5, g0, g1)]; wall(m, back, w, eave, bw, 'render', wallc, base=base); window(m, back, bw[0], 2); window(m, back, bw[1], 4, sill=None); window(m, back, bw[2], 2)
    s1, s2 = base + 2.8 + .8, base + 2.8 + 2.1; slope = [(-T, 1, eave), (T, 1, eave + d * T)]
    for F, q in ((left, [(1.6, 2.7, g0, g1), (5.5, 6.6, g0, g1), (2.2, 3.4, s1, s2), (5.2, 6.4, s1, s2)]), (right, [(2.2, 3.4, s1, s2), (5.2, 6.4, s1, s2), (6.6, 7.7, g0, g1)])):
        up = (d / 2 - .3, d / 2 + .3, base + 6.1, base + 6.75); q = q + [up]; wall(m, F, d, zr, q, 'render', wallc, slope, base=base); [window(m, F, k, 2 if k is not up else 1, 0, 1 if k is not up else 0) for k in q]
        if F is left: [shutters(m, F, k) for k in q[:4]]
    [shutters(m, front, fw[i]) for i in (0, 2)]
    for F, L in ((front, w), (back, w), (left, d), (right, d)): # plinth, set out 3 cm, with a sloping top; the ground splashes it
        holes = [(3., 4.4)] if F is front else []; edges = [-.03] + [x for h in holes for x in h] + [L + .03]
        for a, b in zip(edges[::2], edges[1::2]): moulding(m, F, a, b, [(.03, -.3), (.03, base - .03), (0, base)], 'render', 0x8f8c85, dirt=.6, ends=bool(holes))
    # roof: boards under the eaves, fascia, tiles, verge boards
    sl = math.hypot(d / 2 + over, (d / 2 + over) * T); cz = eave - over * T; dorm = (3.1, 7.5); dy = 1.05; z0d = eave + dy * T; dh = 1.45; run = dh / (T - .16)
    for s, F in ((1, front), (-1, back)):
        S = Frame(F.at(-verge, cz + .2, over), F.U, F.V * math.cos(math.atan(T)) + F.N * math.sin(math.atan(T)), F.V * math.sin(math.atan(T)) - F.N * math.cos(math.atan(T))); W = w + verge * 2; v2 = lambda y: (y + over) / math.cos(math.atan(T)); holes = []
        if s > 0: holes = [(dorm[0] + verge - .04, dorm[1] + verge + .04, v2(dy) - .05, v2(dy + run) - .1), (8.75 + verge, 9.53 + verge, v2(1.9), v2(1.9) + 1.18)]
        else: holes = [(2.9 + verge, 3.68 + verge, v2(1.6), v2(1.6) + 1.18), (6.3 + verge, 7.08 + verge, v2(1.6), v2(1.6) + 1.18)]
        tiled(m, S, W, sl, CLAY, holes, .3 if s > 0 else .55, (7.2 + verge, 8.3 + verge, sl) if s > 0 else None)
        m.poly([S.at(0, 0, -.12), S.at(W, 0, -.12), S.at(W, sl, -.12), S.at(0, sl, -.12)], -S.N, 'wood', 0xd9d6ce); box(m, F, -verge, w + verge, cz - .06, cz + .19, over - .03, over, 'wood', white, .004); k = .5
        m.poly([F.at(0, cz + .02, 0), F.at(w, cz + .02, 0), F.at(w, cz + .02, over - .03), F.at(0, cz + .02, over - .03)], (0, 0, -1), 'wood', 0xd9d6ce); m.poly([F.at(0, cz + .02, .002), F.at(w, cz + .02, .002), F.at(w, eave + .05, .002), F.at(0, eave + .05, .002)], F.N, 'render', wallc, None, .3)
        for e, u in ((-1, 0), (1, W)): box(m, S.move(u=u), -.028 if e < 0 else 0, 0 if e < 0 else .028, -.02, sl, -.2, .055, 'wood', white, .004)
        sk = [h for h in holes if h[1] - h[0] < 1]; [skylight(m, S, h) for h in sk]
        e0, e1 = F.at(-verge - .02, cz + .13, over + .08), F.at(w + verge + .02, cz + .13, over + .08); u = w - .16 if s > 0 else .16; gutter(m, e0, e1, [F.at(u, cz + .08, over + .08), F.at(u, cz - .1, over + .06), F.at(u, cz - .42, .13), F.at(u, cz - .62, .09), F.at(u, .02, .09)])
        if m.L == 0:
            for t in (.9, 2.1): tube(m, [S.at(.3, t, .13), S.at(W - .3, t, .13)], .014, 'metal', 0x6d5a50, 5) if s < 0 else None
    ridge(m, (x0 - verge, 0, zr + .21), (-x0 + verge, 0, zr + .21), CLAY)
    chimney(m, x0 + 7.75, -.75, zr - 2, zr + .95, .72, .5); A = Frame((x0 + 7.75, -1., 0), (1, 0, 0), (0, -1, 0)); ch = zr - .75 * T - .25 * T + .32
    if m.L < 2: box(m, A, -.4, .4, ch - .1, ch + .12, -.54, .02, 'metal', 0x7e8385, .004)
    # dormer: three windows under a low metal roof
    a, b = dorm; D = Frame((x0, y0 + dy, 0), (1, 0, 0), (0, -1, 0)); dw = [(a + .22 + i * 1.36, a + 1.46 + i * 1.36, z0d + .32, z0d + 1.32) for i in range(3)]; wall(m, D.move(u=a), b - a, z0d + dh, [(p - a, q - a, r, t) for p, q, r, t in dw], 'wood', 0x7b8182, base=z0d - .1, reveal=.06, foot=False); [window(m, D, q, 2, reveal=.06, sill=0x9a9fa1) for q in dw]
    for u, e in ((a, -1), (b, 1)): m.poly([D.at(u, z0d - .1, 0), D.at(u, z0d + dh, 0), D.at(u, z0d + dh + run * .16, -run)], (e, 0, 0), 'metal', 0x7e8385, None, .15)
    P = Frame(D.at(a - .22, z0d + dh, .28), (1, 0, 0), (0, -.16, 1), (0, 1, .16)); LL = (run + .35) * 1.013; box(m, P, 0, b - a + .44, 0, LL, 0, .09, 'metal', 0x8b9092, .006, '', .1); box(m, P, .02, b - a + .42, .02, .2, -.07, 0, 'wood', white)
    if m.L == 0: [box(m, P, .03 + i * .53, .055 + i * .53, 0, LL, .09, .125, 'metal', 0x8b9092, .004) for i in range(10)]
    # porch: two steps, slab roof on brackets
    c = 3.7; box(m, front, c - .95, c + .95, -.1, .15, 0, 1.55, 'stone', 0xa7a39a, .015, 'k', .4); box(m, front, c - .8, c + .8, .15, .3, 0, 1.2, 'stone', 0xaca89f, .015, 'kb', .3); box(m, front, c - .8, c + .8, .3, .45, 0, .85, 'stone', 0xaca89f, .015, 'kb', .25)
    if m.L == 0: box(m, front, c - .42, c + .42, .45, .47, .1, .6, 'cloth', 0x4a4038, .004)
    pz = base + 2.55; Q = Frame(front.at(c - .92, pz + .32, 0), (1, 0, 0), (0, -.32, 1), (0, -1, -.32)); box(m, Q, 0, 1.84, 0, 1.12, 0, .05, 'metal', 0x8b9092, .005); box(m, front, c - .9, c + .9, pz - .13, pz - .01, 1., 1.06, 'wood', white, .006)
    for u in (c - .8, c + .8) if m.L < 2 else (): box(m, front, u - .04, u + .04, pz - .75, pz + .2, 0, .08, 'wood', white, .008); box(m, front, u - .04, u + .04, pz - .1, pz - .01, .08, 1., 'wood', white, .008); B = Frame(front.at(u, pz - .68, .06), (1, 0, 0), (0, -.7, -.7), (0, -.7, .7)); box(m, B, -.03, .03, 0, .85, -.035, .035, 'wood', white, .006)
    lamp(m, front, 4.78, base + 1.7)
    if m.L == 0: box(m, front, 4.64, 4.92, base + 1.2, base + 1.5, 0, .09, 'metal', 0x4b5154, .008); box(m, front, 4.66, 4.9, base + 1.44, base + 1.46, .09, .094, 'paint', 0x17181a)
    tube(m, [(x0 + 1.4, 1.2, zr - 1.4), (x0 + 1.4, 1.2, zr + 1.5)], .02, 'metal', 0x8c9092, 6)
    if m.L == 0: [tube(m, [(x0 + 1.4 - q, 1.2 + k * .16, zr + 1.35), (x0 + 1.4 + q, 1.2 + k * .16, zr + 1.35)], .007, 'metal', 0x9aa0a2, 4) for k, q in ((-3, .5), (-2, .46), (-1, .42), (0, .4), (1, .36), (2, .33))]; tube(m, [(x0 + 1.4, .7, zr + 1.35), (x0 + 1.4, 1.55, zr + 1.35)], .01, 'metal', 0x9aa0a2, 4)
    # garage, set back
    G = Frame((-x0, y0 + 1.3, 0), (1, 0, 0), (0, -1, 0)); gw, gd, gh = 3.3, 6., 2.75; gq = (.4, 2.9, .03, 2.18); wall(m, G, gw, gh, [gq], 'render', wallc, base=0); GR = Frame((-x0 + gw, y0 + 1.3, 0), (0, 1, 0), (1, 0, 0)); rq = [(3.6, 4.6, 1.3, 1.9)]; wall(m, GR, gd, gh, rq, 'render', wallc); window(m, GR, rq[0], 1); wall(m, Frame(G.at(gw, 0, -gd), (-1, 0, 0), (0, 1, 0)), gw, gh, [], 'render', wallc)
    for i in range(5): y = .03 + i * .43; box(m, G, gq[0], gq[1], y + .006, y + .424, -.17, -.13, 'paint', 0xcfcdc6, .008, '', .12)
    box(m, G, -.0, gw + .06, gh, gh + .2, -gd - .06, .08, 'metal', 0x868b8d, .01); m.poly([G.at(.05, gh + .205, 0), G.at(gw, gh + .205, 0), G.at(gw, gh + .205, -gd), G.at(.05, gh + .205, -gd)], (0, 0, 1), 'gravel', 0xa19c92, None, .3); lamp(m, G, 3.1, 1.9)
    plot(m, front, G)
def shutters(m, F, q):
    if m.L == 2: return
    w = (q[1] - q[0]) / 2
    for a in (q[0] - w - .03, q[1] + .03):
        c = 0x56655a; box(m, F, a, a + w, q[2] - .02, q[3] + .02, .02, .05, 'wood', c, .005)
        if m.L == 0: n = int((q[3] - q[2] - .2) / .055); [m.poly([F.at(a + .06, y, .072), F.at(a + w - .06, y, .072), F.at(a + w - .06, y + .05, .053), F.at(a + .06, y + .05, .053)], F.dir(0, .4, 1), 'paint', c) for y in [q[2] + .09 + i * .055 for i in range(n)]]; [box(m, F, a + e[0], a + e[1], e[2], e[3], .05, .075, 'wood', c, .005) for e in ((0, .06, q[2] - .02, q[3] + .02), (w - .06, w, q[2] - .02, q[3] + .02), (.06, w - .06, q[2] - .02, q[2] + .08), (.06, w - .06, q[3] - .08, q[3] + .02))]
def skylight(m, S, h):
    a, b, c, d = h; box(m, S, a, b, c, d, -.05, .1, 'metal', 0x565b5d, .008); pane2 = [(a + .09, c + .09), (b - .09, c + .09), (b - .09, d - .09), (a + .09, d - .09)]; m.poly([S.at(u, v, .104) for u, v in pane2], S.N, 'glass', 0x2a3338)
    if m.L == 0: m.poly([S.at(a - .1, c - .25, .09), S.at(b + .1, c - .25, .09), S.at(b + .1, c, .06), S.at(a - .1, c, .06)], S.N, 'metal', 0x565b5d)
def bicycle(m, F):
    """Leaning on the wall: F has its back wheel at u = 0"""
    lean = lambda u, v, n=0.: F.at(u, v * .97, -.02 - v * .22 + n); blk, col, alu = 0x1d1e1f, 0x42586a, 0x9a9ea0
    for u in (0., 1.05):
        tube(m, [lean(u + .335 * math.cos(t), .345 + .335 * math.sin(t)) for t in np.linspace(0, 6.283, 21)], .018, 'cloth', blk, 6); tube(m, [lean(u + .31 * math.cos(t), .345 + .31 * math.sin(t)) for t in np.linspace(0, 6.283, 17)], .009, 'metal', alu, 4); turned(m, lean(u, .345), [(.022, -.05), (.022, .05)], 'metal', alu, 6, F.N)
        for t in np.arange(0, 6.28, .524): p, q, w = lean(u, .345), lean(u + .31 * math.cos(t), .345 + .31 * math.sin(t)), F.dir(-math.sin(t), math.cos(t), 0) * .0016; m.poly([p - w, p + w, q + w, q - w], F.N, 'metal', alu)
    for a, b, r, c in (((.42, .3), (.33, .78), .016, col), ((.33, .72), (.86, .78), .016, col), ((.42, .3), (.88, .7), .018, col), ((.0, .345), (.42, .3), .01, col), ((.0, .345), (.34, .7), .009, col), ((.85, .84), (.9, .62), .018, col), ((.9, .62), (1.05, .345), .013, col), ((.33, .78), (.31, .9), .012, alu), ((.85, .84), (.84, .96), .012, alu)): tube(m, [lean(*a), lean(*b)], r, 'lacquer' if c == col else 'metal', c, 6)
    tube(m, [lean(.74, .95, -.27), lean(.84, .97, -.18), lean(.86, .97), lean(.84, .97, .18), lean(.74, .95, .27)], .011, 'metal', alu, 6); turned(m, lean(.28, .91), [(.0, -.02), (.075, -.01), (.07, .025), (0, .035)], 'cloth', blk, 8); turned(m, lean(.42, .3), [(.0, -.04), (.09, -.04), (.09, -.03), (0, -.03)], 'metal', 0x6f7374, 12, F.N)
def plot(m, F, G):
    """Front garden, 6 m deep: path, drive, wall with pickets, hedge, planting, bins"""
    D = 6.; x1 = 14.4; grey = [0x827e76, 0x8d8980, 0x7d7972]
    for a, b, n0, n1 in ((2.95, 4.45, 1.56, D + .3), (10.9, 13.8, -1.28, D + .3)):
        cut = np.linspace(n0, n1, [9, 5, 2][m.L]) # in strips, or the shade under the steps would run its whole length
        for c, d in zip(cut, cut[1:]): m.poly([F.at(a, .03, c), F.at(b, .03, c), F.at(b, .03, d), F.at(a, .03, d)], (0, 0, 1), 'paver', grey[0], None, .25)
        m.L < 2 and [box(m, F, e, e + .07, -.1, .05, n0, n1, 'stone', grey[1], .01) for e in (a - .07, b)]
    m.poly([F.at(-.02, .035, 0), F.at(10.6, .035, 0), F.at(10.6, .035, .42), F.at(-.02, .035, .42)], (0, 0, 1), 'gravel', 0x9d968a, None, .2)
    N = F.move(n=D); spans = [(-1.6, 2.85), (4.55, 10.75)]
    for a, b in spans[:1]:
        box(m, N, a, b, -.1, .42, -.24, 0, 'render', 0xa19a8b, .01, '', .5); m.L < 2 and box(m, N, a - .02, b + .02, .42, .48, -.28, .04, 'stone', 0x9e9a91, .012, 'b', .4); hedge(m, N.move(n=-.36), a, b, 1.25, .6)
    a, b = spans[1]; box(m, N, a, b, -.1, .42, -.24, 0, 'render', 0xa19a8b, .01, '', .5); m.L < 2 and box(m, N, a - .02, b + .02, .42, .48, -.28, .04, 'stone', 0x9e9a91, .012, 'b', .4); posts = [-1.6, 2.85, 4.55, 7.55, 10.75, 13.95]
    for u in posts: box(m, N, u - .17, u + .17, -.1, 1.2, -.29, .05, 'render', 0xa9a293, .012, '' if m.L < 2 else 'bk', .4); m.L < 2 and box(m, N, u - .21, u + .21, 1.2, 1.27, -.33, .09, 'stone', 0x9e9a91, .015, '', .5)
    if m.L < 2:
        for a, b in ((4.72, 7.38), (7.72, 10.58), (3.02, 4.38)):
            low = .55 if a > 4.3 else .12; [box(m, N, a, b, z, z + .07, -.15, -.11, 'wood', 0xded9cd, .004) for z in (low + .08, 1.0)]; n = int((b - a) / .125)
            for i in range(n): u = a + .04 + (b - a - .08) * (i + .5) / n; box(m, N, u - .035, u + .035, low, 1.16, -.11, -.088, 'wood', rgb(0xded9cd) * rnd(.93, 1.02), .003, '', .12); m.poly([N.at(u - .035, 1.16, -.088), N.at(u + .035, 1.16, -.088), N.at(u, 1.2, -.088)], N.N, 'wood', 0xded9cd)
    for u, n, r, h, col, fl in ((5.35, 1.1, .62, .5, (0x54703a, 0x63803f), None), (6.35, .95, .4, .3, (0x5b7048, 0x71854f), (0xb9a6cf, 0x9c86ba)), (7.5, 1.15, .7, .42, (0x4b6a37, 0x5a7740), None), (9.0, 1.05, .6, .55, (0x44602f, 0x53703a), (0xd9c9d2, 0xb66d84)), (.15, 1.15, .7, .8, (0x506d38, 0x617d45), None), (1.55, 1.0, .5, .36, (0x5f7a45, 0x6d8650), (0xe4ddc6, 0xd9c26a)), (10.0, 4.9, .7, .7, (0x4b6734, 0x5d783f), None), (5.1, 5.15, .5, .4, (0x57733f, 0x48653a), None)):
        shrub(m, F.at(u, .02, n), r, h, col, .175 if r > .45 else .14, fl)
    m.poly([F.at(4.4, .04, .45), F.at(10.5, .04, .45), F.at(10.5, .04, 1.65), F.at(4.4, .04, 1.65)], (0, 0, 1), 'gravel', 0x4a3f33, None, .2)
    if m.L < 2: # trodden edges of the path and the way across to the drive; tufts nobody mows along walls and posts
        for c, a, b, k in (((4.75, 3.8), .5, 1.9, .95), ((2.6, 3.6), .5, 1.7, .8), ((7.6, 2.9), 3.2, .5, .72), ((10.55, 3.6), .45, 2.2, .85), ((8.7, 4.0), .9, .8, .6), ((.9, 3.3), 1.1, .7, .5)): worn(m, [F.at(c[0] + a * math.cos(t) * rnd(.8, 1.15), .045, c[1] + b * math.sin(t) * rnd(.8, 1.15)) for t in np.linspace(0, 6.283, 11)[:-1]], k)
        few = 1 if m.L == 0 else 4
        for u, n in [(rnd(4.7, 10.6), D - .32) for _ in range(26 // few)] + [(4.55 + rnd(-.04, .06), rnd(1.7, 5.6)) for _ in range(12 // few)] + [(10.75, rnd(.5, 5.5)) for _ in range(12 // few)]: twig(m, F.at(u, .1, n), (0, -.3, 1), rnd(.16, .28), greens((0x6d8243, 0x7f8c50, 0x59723a)), .25)
    if m.L == 0: # things somebody left out
        P = F.at(4.05, .47, .62); turned(m, P, [(.085, 0), (.12, .2), (.135, .2), (.135, .235), (.115, .235), (.105, .19), (0, .19)], 'clay', 0x9a6247, 12, dirt=.3); shrub(m, P + V((0, 0, .18)), .14, .14, (0x5f7f42, 0x6e8c4c), .13, (0xb3453f, 0xc96a58), 3.)
        can = 0x6f8078; P = F.at(5.0, .02, 2.3); turned(m, P, [(.1, 0), (.115, .23), (.09, .27), (.0, .28)], 'metal', can, 12, dirt=.3); tube(m, [P + V((.1, 0, .06)), P + V((.24, 0, .2)), P + V((.33, 0, .33))], .013, 'metal', can, 6); turned(m, P + V((.33, 0, .33)), [(.013, 0), (.04, .035), (0, .04)], 'metal', can, 8, (.8, 0, .6)); tube(m, [P + V((-.11, 0, .06)), P + V((-.21, 0, .2)), P + V((-.13, 0, .33)), P + V((.03, 0, .33)), P + V((.09, 0, .24))], .009, 'metal', can, 6)
        turned(m, F.at(8.9, .13, 3.3), [(.001, -.11)] + [(.11 * math.cos(t), .11 * math.sin(t)) for t in np.linspace(-1.2, 1.2, 7)] + [(.001, .11)], 'paint', 0xa4463a, 14, (.3, .2, 1), .35)
        B = F.move(u=5.7, n=3.9); old = rgb(0x8d8272) # a bench under the tree
        for i in range(4): box(m, B, 0, 1.5, .42, .445, -.05 - i * .1, .035 - i * .1, 'wood', old * rnd(.85, 1.1), .006, '', .25)
        for i in range(2): box(m, B, 0, 1.5, .56 + i * .13, .65 + i * .13, -.44 - i * .03, -.415 - i * .03, 'wood', old * rnd(.85, 1.1), .006, '', .2)
        for u in (.15, 1.3): box(m, B, u, u + .05, 0, .42, -.02, .02, 'metal', 0x3a403d, .004); box(m, B, u, u + .05, 0, .82, -.46, -.42, 'metal', 0x3a403d, .004); box(m, B, u, u + .05, .38, .42, -.42, .0, 'metal', 0x3a403d)
        for i in range(4): tube(m, [G.at(3.12 + .16 * math.cos(t) * (1 + i * .05), .95 + .2 * math.sin(t), .05 + i * .028) for t in np.linspace(0, 6.283, 13)], .011, 'paint', 0x5f7a52, 5)
        bicycle(m, F.move(u=9.35, n=.52))
    if m.L < 2:
        for i, c in enumerate((0x2f3438, 0x2c4a6a)): B = G.move(u=-1.05 + i * .68 if False else 3.45 + .0, n=-.6 - i * .75); box(m, B, 0, .58, .06, .95, -.6, 0, 'paint', c, .03, '', .2); box(m, B, -.02, .6, .95, 1.02, -.64, .03, 'paint', rgb(c) * .85, .02)

# ---------------------------------------------------------------- the old-town house
OLDCLAY = [0x5f4a40, 0x6a4f44, 0x524239, 0x6f5649, 0x5c463d, 0x4b3f39, 0x75604f]
def surround(m, F, q, col, hood=0):
    """Moulded stone frame round a window, with a ledge below and a cornice above"""
    u0, u1, v0, v1 = q; t = .17
    if m.L == 2: return box(m, F, u0 - t, u1 + t, v0 - .2, v1 + (.42 if hood else t), 0, .008, 'stone', col, 0, 'k')
    for a, b, c, d in ((u0 - t, u0 + .006, v0, v1 + t), (u1 - .006, u1 + t, v0, v1 + t), (u0, u1, v1 - .006, v1 + t)): box(m, F, a, b, c, d, -.04, .045, 'stone', col, .008, 'k', .12)
    if m.L == 0:
        for a, b, c, d in ((u0 - t - .03, u0 - t + .035, v0, v1 + t + .03), (u1 + t - .035, u1 + t + .03, v0, v1 + t + .03), (u0 - t + .035, u1 + t - .035, v1 + t - .035, v1 + t + .03)): box(m, F, a, b, c, d, 0, .075, 'stone', col, .012, 'k', .12)
    moulding(m, F, u0 - t - .07, u1 + t + .07, [(0, v0 - .19), (.05, v0 - .17), (.07, v0 - .11), (.13, v0 - .08), (.13, v0 - .02), (-.1, v0 + .012)], 'stone', col, dirt=.3)
    if m.L == 0: [box(m, F, u - .06, u + .06, v0 - .36, v0 - .18, 0, .07, 'stone', col, .015, 'k', .2) for u in (u0 - .05, u1 + .05)]
    if hood:
        z = v1 + t + .14; box(m, F, u0 - t, u1 + t, v1 + t + .03, z, 0, .03, 'stone', col, 0, 'k'); prof = [(0, z - .02), (.06, z), (.075, z + .05), (.17, z + .075), (.2, z + .13), (.2, z + .165), (0, z + .21)]; moulding(m, F, u0 - t - .16, u1 + t + .16, prof, 'stone', col, dirt=.15); m.poly([F.at(u0 - t - .16, z + .168, .202), F.at(u1 + t + .16, z + .168, .202), F.at(u1 + t + .16, z + .215, .0), F.at(u0 - t - .16, z + .215, .0)], (0, 0, 1), 'metal', 0x8a8f90, None, .2)
        if hood == 2: 
            c = (u0 + u1) / 2; h = .42; W = (u1 - u0) / 2 + t + .16
            for e in (-1, 1): d = V((e * W, h)).normalized(); B = Frame(F.at(c + e * W, z + .19, 0), F.dir(-d.x, d.y, 0), F.N, F.dir(d.y * e * 1, abs(d.x), 0)); moulding(m, B, 0, math.hypot(W, h) + .035, [(0, -.02), (.09, .0), (.17, .04), (.2, .09), (0, .13)], 'stone', col, dirt=.15)
            m.poly([F.at(c - W, z + .2, .035), F.at(c + W, z + .2, .035), F.at(c, z + .2 + h, .035)], F.N, 'stone', col, None, .2)
def terrace(m):
    w, d = 10.2, 11.; f = [0, 4.1, 7.45, 10.6, 13.3]; eave = f[4]; T = math.tan(math.radians(44)); zr = eave + .35 + d / 2 * T; paint = 0xbca882; stone = 0x8f8a80; brown = 0x3c2c22; x0, y0 = -w / 2, -d / 2; F = Frame((x0, y0, 0), (1, 0, 0), (0, -1, 0)); B = Frame((-x0, -y0, 0), (-1, 0, 0), (0, 1, 0))
    ax = [1.55, 3.92, 6.28, 8.65]; W = .54; rows = [(f[1] + .85, f[1] + 2.75, 1), (f[2] + .8, f[2] + 2.55, 1), (f[3] + .75, f[3] + 2.1, 0)]; dc, dw, spring, top = 3.92 - .1, 1.3, 2.15, 3.45
    g = [(6.28 - .6, 6.28 + .6, 1.15, 3.2), (8.65 - .6, 8.65 + .6, 1.15, 3.2), (1.55 - .6, 1.55 + .6, 1.15, 3.2)]; gate = (dc - dw, dc + dw, 0., top)
    up = [(x - W, x + W, a, b) for a, b, _ in rows for x in ax]; wall(m, F, w, eave, [q for q in up], 'render', paint, base=f[1], reveal=.2, foot=False, inner=stone); wall(m, F, w, f[1], g + [gate], 'stone', 0x6a665e, reveal=.24)
    for q in up: k = rows[[r[0] for r in rows].index(q[2])][2]; window(m, F, q, 2, .3 if k else 0, 1 if not k else 0, 0xe6e3da, .17, None, net=int(rnd() < .35)); surround(m, F, q, stone, (2 if q[2] == rows[0][0] else 1) if k else 0)
    for q in g: window(m, F, q, 2, .28, 1, brown, .2, 0x87827a, 'stone')
    # ground floor: wide flat stones with deep joints
    if m.L < 2:
        n = 8; y = .62; h = (f[1] - .25 - y) / n
        for j in range(n):
            a, b = y + j * h, y + (j + 1) * h; cuts = [(0., 0.)] + sorted([(q[0], q[1]) for q in g + [(dc - dw - .42, dc + dw + .42, 0, top + .42)] if q[2] < b - .03 and q[3] > a + .03]) + [(w, w)]
            for (_, p), (q, _) in zip(cuts, cuts[1:]):
                L = q - p
                if L < .08: continue
                k = max(1, round(L / .95)); off = .5 if j % 2 and k > 1 else 0; s = [p] + [p + L * (i + off) / k for i in range(1 if not off else 0, k)] + [q]
                for e, z in zip(s, s[1:]): block(m, F, e + (.004 if e > p else 0), z - (.004 if z < q else 0), a + .004, b - .004, .055, rgb(0x7d7870) * rnd(.8, 1.12) * np.array([1, rnd(.975, 1.01), rnd(.94, 1.02)]), .4 if j == 0 else .14)
    for a, b in ((0, gate[0] - .42), (gate[1] + .42, w)): moulding(m, F, a, b, [(.09, -.3), (.09, .55), (.0, .63)], 'stone', 0x605d57, dirt=.7)
    # arched gateway: the corners filled in over the arch, wedge stones round it, panelled doors
    seg = 14 if m.L == 0 else 6; arc = [(dc + dw * math.cos(t), spring + dw * math.sin(t)) for t in np.linspace(0, math.pi, seg + 1)]
    for (a, b), (c, e) in zip(arc, arc[1:]):
        m.poly([F.at(a, b, 0), F.at(a, top, 0), F.at(c, top, 0), F.at(c, e, 0)], F.N, 'stone', 0x74706a); mid = V((dc - (a + c) / 2, spring - (b + e) / 2)); m.poly([F.at(a, b, 0), F.at(c, e, 0), F.at(c, e, -.24), F.at(a, b, -.24)], F.dir(mid.x, mid.y, 0), 'stone', 0x74706a)
    st = 11
    for i in range(st):
        if m.L == 2: break
        t0, t1 = math.pi * (i + .02) / st, math.pi * (i + .98) / st; r0, r1 = dw - .005, dw + (.52 if i == st // 2 else .4); n1 = .09 if i == st // 2 else .06; c = rgb(0x85807a) * rnd(.9, 1.06); P = [(r0, t0), (r1, t0), (r1, (t0 + t1) / 2), (r1, t1), (r0, t1), (r0, (t0 + t1) / 2)]; pt = lambda r, t, n: F.at(dc + r * math.cos(t), spring + r * math.sin(t), n); rm, tm = (r0 + r1) / 2, (t0 + t1) / 2; In = [(rm + (r - rm) * .88, tm + (t - tm) * .84) for r, t in P]; m.poly([pt(r, t, n1) for r, t in In], F.N, 'stone', c, None, .1)
        for (ra, ta), (rb, tb), (rc, tc), (re, te) in zip(P, P[1:] + P[:1], In, In[1:] + In[:1]):
            out = (pt(ra, ta, 0) + pt(rb, tb, 0)) / 2 - pt(rm, tm, 0); out.normalize(); m.poly([pt(rc, tc, n1), pt(re, te, n1), pt(rb, tb, n1 * .55), pt(ra, ta, n1 * .55)], out + F.N, 'stone', c, None, .2, 'solid', [(F.N + out * .3).normalized()] * 2 + [(F.N * .5 + out).normalized()] * 2); m.poly([pt(ra, ta, n1 * .55), pt(rb, tb, n1 * .55), pt(rb, tb, 0), pt(ra, ta, 0)], out, 'stone', c, None, .3)
    for e in (-1, 1): u = dc + e * (dw + .2); [block(m, F, u - .2, u + .2, a, b, .065, rgb(0x85807a) * rnd(.84, 1.08), .4 if a < .3 else .15) for a, b in ((0, .7), (.712, 1.2), (1.212, 1.68), (1.692, 2.13))]
    n = -.2; arcd = lambda u: spring + math.sqrt(max(0, dw * dw - (u - dc) ** 2)); oak = rgb(0x3f2f26); iron = 0x232425
    for e in (-1, 1): # two leaves: a raised panel below, glass behind ironwork above; a fan light fills the arch
        k = 8; us = [dc + e * dw * i / k for i in range(k + 1)]; a, b = sorted((dc + e * .012, dc + e * dw)); m.poly([F.at(a, 0, n), F.at(b, 0, n), F.at(b, spring, n), F.at(a, spring, n)], F.N, 'wood', oak, None, .2)
        for a, b in zip(us, us[1:]): m.poly([F.at(a, spring, n), F.at(b, spring, n), F.at(b, arcd(b), n), F.at(a, arcd(a), n)], F.N, 'glass', 0x1d2326)
        if m.L == 2: continue
        a, b = sorted((dc + e * .012, dc + e * (dw - .02))); lo, mi, hi = .2, .92, 2.02; top_ = spring - .02
        for q in ((a, a + .13, .03, top_), (b - .13, b, .03, top_), (a + .13, b - .13, .03, lo), (a + .13, b - .13, mi - .06, mi + .06), (a + .13, b - .13, hi, top_)): box(m, F, *q, n, n + .05, 'wood', oak * rnd(.92, 1.1), .008, 'k', .35 if q[2] < .1 else .1)
        a += .13; b -= .13; c = (a + b) / 2; box(m, F, a + .02, b - .02, lo + .02, mi - .08, n, n + .018, 'wood', oak * .92, .006, 'k', .2); box(m, F, a + .08, b - .08, lo + .08, mi - .14, n, n + .042, 'wood', oak * 1.08, .022, 'k', .15)
        g0, g1 = mi + .06, hi; m.poly([F.at(a, g0, n + .008), F.at(b, g0, n + .008), F.at(b, g1, n + .008), F.at(a, g1, n + .008)], F.N, 'glass', 0x1b2124)
        for q in ((a, a + .03, g0, g1), (b - .03, b, g0, g1), (a, b, g0, g0 + .03), (a, b, g1 - .03, g1)): box(m, F, *q, n, n + .032, 'wood', oak * .85, .008, 'k')
        if m.L == 0:
            z = n + .038; r = .0085
            for i in range(1, 7): u = a + (b - a) * i / 7; tube(m, [F.at(u, g0, z), F.at(u, g1, z)], r, 'metal', iron, 5)
            for v in (g0 + .16, g1 - .16): tube(m, [F.at(a, v, z), F.at(b, v, z)], r, 'metal', iron, 5)
            cv = (g0 + g1) / 2; tube(m, [F.at(c + .13 * math.cos(t), cv + .13 * math.sin(t), z + .014) for t in np.linspace(0, 6.283, 15)], r, 'metal', iron, 5)
            for sx in (-1, 1):
                for sy in (-1, 1): tube(m, [F.at(c + sx * (.03 + (.24 - .017 * k2) - .0 - .13 + .1 * math.cos(k2 * .62)), cv + sy * (.24 + (.105 - .007 * k2) * math.sin(k2 * .62)), z + .014) for k2 in range(12)], .0065, 'metal', iron, 4)
            u = dc + e * .075; box(m, F, u - .022, u + .022, 1.0, 1.24, n + .05, n + .056, 'metal', 0x7d6f4e, .002, 'k'); tube(m, [F.at(u, 1.06, n + .056), F.at(u, 1.06, n + .1), F.at(u, 1.2, n + .1), F.at(u, 1.2, n + .056)], .009, 'metal', 0x8d7e58, 6); a, b = sorted((dc + e * .03, dc + e * (dw - .03))); box(m, F, a, b, .035, .17, n + .05, n + .054, 'metal', 0x5b5548, 0, 'k', .4)
    if m.L < 2:
        box(m, F, dc - .03, dc + .03, .03, spring - .02, n + .05, n + .066, 'wood', oak * .9, .008, 'k'); box(m, F, dc - dw, dc + dw, spring - .07, spring + .05, n, n + .085, 'wood', oak * .95, .02, 'k'); rim = lambda r: [F.at(dc + r * math.cos(t), spring + r * math.sin(t), n + .022) for t in np.linspace(0, math.pi, 15 if m.L == 0 else 7)]
        tube(m, rim(dw - .03), .036, 'wood', oak, 6); tube(m, rim(dw * .45), .02, 'wood', oak, 6)
        for t in np.linspace(0, math.pi, 7)[1:-1]: tube(m, [F.at(dc + r * math.cos(t), spring + r * math.sin(t), n + .022) for r in (dw * .45, dw - .03)], .017, 'wood', oak, 6)
    lamp(m, F.move(n=.045), .47, 2.75)
    if m.L == 0: box(m, F, .33, .61, 2.32, 2.52, .045, .06, 'paint', 0x2c3f5c, .004); box(m, F, dc + dw + .12, dc + dw + .27, 1.32, 1.6, .06, .08, 'metal', 0x99968c, .006)
    # courses across the front, and the big cornice on its blocks
    c1 = [(0, -.2), (.05, -.18), (.07, -.06), (.14, -.02), (.17, .05), (.17, .1), (0, .16)]; moulding(m, F.move(v=f[1]), 0, w, c1, 'stone', stone, dirt=.25); moulding(m, F.move(v=f[1] + .47), 0, w, [(0, 0), (.05, .02), (.05, .1), (0, .13)], 'stone', stone, dirt=.2); moulding(m, F.move(v=f[3] - .02), 0, w, [(0, -.12), (.05, -.09), (.09, -.01), (.09, .05), (0, .1)], 'stone', stone, dirt=.25)
    C = F.move(v=eave - .5); moulding(m, C, 0, w, [(0, -.12), (.05, -.08), (.05, .12), (.1, .2), (.1, .3), (.42, .34), (.46, .44), (.55, .52), (.58, .62), (.58, .7), (0, .8)], 'stone', stone, dirt=.15)
    if m.L == 0: [box(m, C, u - .07, u + .07, .13, .33, .05, .36, 'stone', stone, .012, 'k', .15) for u in np.arange(.2, w, .42)]
    # quoins either side
    if m.L < 2: [block(m, F, a, b, z, z + .37, .04, rgb(stone) * rnd(.86, 1.08), .15, .018) for i, z in enumerate(np.arange(f[1] + .7, eave - .95, .39)) for a, b in ((0, .5 if i % 2 else .34), (w - (.5 if i % 2 else .34), w))]
    # back: plain, with smaller windows and a door
    bq = [(x - .5, x + .5, z + .9, z + 2.3) for z in f[:4] for x in (1.6, 3.9, 6.3, 8.6)]; wall(m, B, w, eave, bq, 'render', 0xcfc5ae, reveal=.16); [window(m, B, q, 2, 0, 0, net=int(rnd() < .4)) for q in bq]
    # party walls stand a little over the roof, under a metal cap
    for u, e in ((x0, -1), (-x0, 1)):
        S = Frame((u, y0 if e > 0 else -y0, 0), (0, e, 0), (e, 0, 0)); wall(m, S, d, zr + .4, [], 'render', 0xb3aa98, [(-T, 1, eave + .65), (T, 1, eave + .65 + d * T)])
        for s in (-1, 1):
            a, b = V((u, s * d / 2, eave + .65)), V((u, 0, zr + .3)); Q = Frame(a, (b - a), V((0, s * T, 1)), (e, 0, 0)); L = (b - a).length; box(m, Q, 0, L, -.3, .05, 0, .035, 'metal', 0x7e8486, .005); m.poly([Q.at(0, -.28, 0), Q.at(L, -.28, 0), Q.at(L, -.28, -.4), Q.at(0, -.28, -.4)], (-e, 0, 0), 'render', 0xa79e8d, None, .5)
    # roof
    dm = [1.55, 5.1, 8.65]; al = math.atan(T); 
    for s, K in ((1, F), (-1, B)):
        out = .5 if s > 0 else .45; z = eave + .3 - (.0 if s > 0 else .12); S = Frame(K.at(.28, z - .15 * T + .02, .15), K.U, K.V * math.cos(al) + K.N * math.sin(al), K.V * math.sin(al) - K.N * math.cos(al)); L = (d / 2 + .15) / math.cos(al); holes = [(x - .28 - .72, x - .28 + .72, 1.0, 3.15) for x in dm] if s > 0 else [(2.2, 2.98, 2.5, 3.68), (6.4, 7.18, 2.5, 3.68)]
        tiled(m, S, w - .56, L, OLDCLAY, holes, .45 if s > 0 else .7, None, .009); m.poly([S.at(-.2, 0, -.1), S.at(w - .4, 0, -.1), S.at(w - .4, L, -.1), S.at(-.2, L, -.1)], -S.N, 'wood', 0x6b5a48)
        if s > 0: m.poly([K.at(0, eave + .3, .6), K.at(w, eave + .3, .6), K.at(w, eave + .42, -.05), K.at(0, eave + .42, -.05)], (0, 0, 1), 'metal', 0x858a8b, None, .3)
        else: [skylight(m, S, h) for h in holes]; moulding(m, K.move(v=eave - .1), 0, w, [(0, -.1), (.12, 0), (.12, .16), (.3, .24), (0, .3)], 'render', 0xcfc5ae)
        n0 = .64 if s > 0 else .34; zz = eave + (.33 if s > 0 else .2); gutter(m, K.at(.02, zz, n0), K.at(w - .02, zz, n0), [K.at(w - .22, zz - .06, n0), K.at(w - .22, zz - .3, n0), K.at(w - .22, zz - .95, .16), K.at(w - .22, zz - 1.2, .11), K.at(w - .22, .1, .13)] if s > 0 else [K.at(w - .2, zz - .05, n0), K.at(w - .2, zz - .7, .1), K.at(w - .2, .05, .1)], 0x8a8f90)
        if s > 0 and m.L == 0: [tube(m, [S.at(.1, .55, q), S.at(w - .66, .55, q)], .013, 'metal', 0x5d5249, 5) for q in (.12, .2, .28)]; [box(m, S, u, u + .02, .53, .57, .03, .3, 'metal', 0x5d5249) for u in np.arange(.5, w - .8, .9)]
    ridge(m, (x0 + .25, 0, zr + .2), (-x0 - .25, 0, zr + .2), OLDCLAY, .14)
    chimney(m, x0 + .75, 1.4, zr - 2.4, zr + 1.0, 1.15, .55, 3); chimney(m, -x0 - .7, -1.2, zr - 2.4, zr + 1.1, .95, .55, 2)
    for x in dm: # dormers with a small gable each
        y = .95; z = eave + .3 + y * T - .1; D = Frame((x0 + x, y0 + y, 0), (1, 0, 0), (0, -1, 0)); h = 1.62; hw = .68; q = (-.44, .44, z + .3, z + 1.42); wall(m, D.move(u=-hw), hw * 2, z + h, [(q[0] + hw, q[1] + hw, q[2], q[3])], 'wood', 0xd9d4c6, base=z - .15, reveal=.07, foot=False); window(m, D, q, 2, .3, 0, 0xe6e3da, .07, 0x858a8b); run = h / T + .1
        for e in (-1, 1): m.poly([D.at(e * hw, z - .15, 0), D.at(e * hw, z + h, 0), D.at(e * hw, z + h, -run)], (e, 0, 0), 'metal', 0x7a8082, None, .2)
        r = .5; back = run + r / T; m.poly([D.at(-hw - .1, z + h, .0), D.at(hw + .1, z + h, .0), D.at(0, z + h + r, .0)], D.N, 'wood', 0xd9d4c6)
        moulding(m, D, -hw - .14, hw + .14, [(0, z + h - .08), (.05, z + h - .05), (.12, z + h), (.12, z + h + .05), (0, z + h + .07)], 'wood', 0xd9d4c6)
        for e in (-1, 1):
            a, b, c, g2 = D.at(e * (hw + .2), z + h - .05, .16), D.at(0, z + h + r + .03, .16), D.at(0, z + h + r + .03, -back), D.at(e * (hw + .2), z + h - .05, -run + .1); nn = V((e * r, 0, hw + .15)); m.poly([a, b, c, g2], nn, 'metal', 0x7f8587, None, .15); o = nn.normalized() * -.07; m.poly([a, b, b + o, a + o], D.N, 'wood', 0xd9d4c6); m.poly([a, g2, g2 + o, a + o], (e, 0, 0), 'wood', 0xd9d4c6); m.poly([a + o, b + o, c + o, g2 + o], -nn, 'wood', 0xcfc9ba)
    if m.L == 0:
        for q in ((.9, 1.5), (8.2, 9.1)): box(m, F, q[0], q[1], .12, .42, .075, .1, 'metal', 0x3a3a38, .004); [box(m, F, u, u + .02, .13, .41, .1, .112, 'metal', 0x4a4a47) for u in np.arange(q[0] + .05, q[1], .07)]

# ---------------------------------------------------------------- a family estate car of about 1995, no make
def estate(m):
    """x runs from the nose to the tail, y out to one side, z up; built as skins over the side, the top and the two ends, with panels cut out of them"""
    L = 4.28; step = [.062, .15, .34][m.L]; paint, blk, grey = A_, 0x17181a, 0x3b3d3f; axles, ztyre, arch = (.80, 3.32), .285, .335
    W = lambda x: .838 - .135 * max(0, (.8 - x) / .8) ** 2.4 - .06 * max(0, (x - 3.3) / .95) ** 2; belt = lambda x: .915 + .012 * x
    def Y(x, z):
        b = belt(x); y = W(x) * (1 - .05 * ((min(z, b) - .6) / .4) ** 2 - .35 * max(0, .3 - z) ** 1.2) + .006 * math.tanh((.72 - z) * 40)
        return y if z <= b else y - .014 * min(1, (z - b) / .02) - .30 * (z - b) - .16 * (z - b) ** 2
    P = [(.045, .66), (.07, .715), (.15, .765), (.5, .848), (1.14, .945), (1.2, .97), (1.58, 1.205), (1.9, 1.372), (2.02, 1.413), (2.4, 1.442), (2.95, 1.45), (3.5, 1.43), (3.88, 1.395), (3.97, 1.35), (4.07, 1.16), (4.165, .955), (4.2, .88), (4.215, .75), (4.215, .60)]; D = [0.]
    for a, b in zip(P, P[1:]): D.append(D[-1] + math.dist(a, b))
    def prof(q): # a smooth curve through the points
        i = max(0, min(len(P) - 2, int(np.searchsorted(D, q)) - 1)); t = max(0, min(1, (q - D[i]) / (D[i + 1] - D[i]))); p0, p1, p2, p3 = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]; h = D[i + 1] - D[i]; m1 = [(p2[k] - p0[k]) / max(1e-6, D[i + 1] - D[max(0, i - 1)]) * h for k in (0, 1)]; m2 = [(p3[k] - p1[k]) / max(1e-6, D[min(len(P) - 1, i + 2)] - D[i]) * h for k in (0, 1)]
        return tuple((2 * t ** 3 - 3 * t * t + 1) * p1[k] + (t ** 3 - 2 * t * t + t) * m1[k] + (3 * t * t - 2 * t ** 3) * p2[k] + (t ** 3 - t * t) * m2[k] for k in (0, 1))
    line = [prof(D[-1] * i / 160) for i in range(161)]; drop = .05
    def under(x, z): # how far a point lies inside the outline seen from the side; negative outside
        best, sign = 9., 1
        for (ax, az), (bx, bz) in zip(line, line[1:]):
            ux, uz = bx - ax, bz - az; l = ux * ux + uz * uz; t = max(0, min(1, ((x - ax) * ux + (z - az) * uz) / l)); dx, dz = x - ax - ux * t, z - az - uz * t; q = math.hypot(dx, dz)
            if q < best: best = q; sign = 1 if dx * uz - dz * ux > 0 else -1
        return best * sign
    at = lambda x, y, z: V((y, L / 2 - x, z)); dr = lambda x, y, z: V((y, -x, z)).normalized()
    def nor(x, z): e = .004; return (-(Y(x + e, z) - Y(x - e, z)) / (2 * e), 1., -(Y(x, z + e) - Y(x, z - e)) / (2 * e))
    def side(x0, x1, z0, z1, cuts, surf, tint, out=0., k=1., part='solid', dirt=None):
        """Part of the side skin: a grid over the box, each cell trimmed by the curves cuts(x, z) <= 0"""
        nx, nz = max(1, round((x1 - x0) / (step * k))), max(1, round((z1 - z0) / (step * k)))
        for i in range(nx):
            for j in range(nz):
                a, b, c, d = x0 + (x1 - x0) * i / nx, x0 + (x1 - x0) * (i + 1) / nx, z0 + (z1 - z0) * j / nz, z0 + (z1 - z0) * (j + 1) / nz; mx, mz = (a + b) / 2, (c + d) / 2; r = max(b - a, d - c); pl = []; gone = False
                for g in cuts:
                    v = g(mx, mz)
                    if v > r * 1.5: gone = True; break
                    if v < -r * 1.5: continue
                    e = .003; gx, gz = (g(mx + e, mz) - g(mx - e, mz)) / (2 * e), (g(mx, mz + e) - g(mx, mz - e)) / (2 * e); pl.append((gx, gz, gx * mx + gz * mz - v))
                q = [] if gone else clip([(a, c), (b, c), (b, d), (a, d)], pl)
                if len(q) < 3: continue
                for sy in (-1, 1): N = [nor(x, z) for x, z in q]; m.poly([at(x, sy * (Y(x, z) + out), z) for x, z in q], (sy, 0, 0), surf, tint, q, [dirt(x, z) if dirt else 0. for x, z in q], part, [dr(n[0], n[1] * sy, n[2]) for n in N])
    def top(q0, q1, s0, s1, surf, tint, out=0., part='solid', k=1.4):
        """Part of the skin over bonnet, screen, roof and tailgate: q along the outline, s across from -1 to 1"""
        def pt(q, s): x, z = prof(q); e = .01; a, b = prof(max(0, q - e)), prof(min(D[-1], q + e)); tx, tz = b[0] - a[0], b[1] - a[1]; l = math.hypot(tx, tz) or 1; nx, nz = -tz / l, tx / l; w = Y(x - nx * drop, z - nz * drop); f = out - drop * abs(s) ** 4; bow = .035 * (1 - s * s) * (1 if nx > .3 or nx < -.3 else .25); return at(x + nx * (f + bow - .035 * 0), s * w, z + nz * (f + bow))
        nq, ns = max(1, round((q1 - q0) / (step * k))), max(2, round((s1 - s0) * .8 / (step * k)))
        def n_(q, s): e = .004; a = pt(min(D[-1], q + e), s) - pt(max(0, q - e), s); b = pt(q, min(1, s + e)) - pt(q, max(-1, s - e)); n = a.cross(b).normalized(); x, z = prof(q); c = pt(q, 0) - V((0, L / 2 - 2.2, .7)); return -n if n.dot(c) < 0 else n
        G = [[(pt(q, s), n_(q, s)) for s in np.linspace(s0, s1, ns + 1)] for q in np.linspace(q0, q1, nq + 1)]
        for A, B in zip(G, G[1:]):
            for i in range(ns): c = [A[i], A[i + 1], B[i + 1], B[i]]; m.poly([p for p, _ in c], sum((n for _, n in c), V((0, 0, 0))), surf, tint, None, .1, part, [n for _, n in c])
    def poly(pts, r): # signed distance to a polygon with rounded corners
        c = np.mean(pts, 0); inn = [(p[0] + (c[0] - p[0]) * r / max(.01, abs(c[0] - p[0])), p[1] + (c[1] - p[1]) * r / max(.01, abs(c[1] - p[1]))) for p in pts]
        def f(x, z):
            d, neg = 9., True
            for (ax, az), (bx, bz) in zip(inn, inn[1:] + inn[:1]):
                ux, uz = bx - ax, bz - az; t = max(0, min(1, ((x - ax) * ux + (z - az) * uz) / (ux * ux + uz * uz))); d = min(d, math.hypot(x - ax - ux * t, z - az - uz * t)); neg = neg and ux * (z - az) - uz * (x - ax) > 0
            return (-d if neg else d) - r
        return f
    wins = [poly([(1.43, .955), (2.36, .962), (2.32, 1.34), (1.98, 1.325)], .035), poly([(2.47, .965), (3.17, .975), (3.13, 1.35), (2.43, 1.345)], .035), poly([(3.29, .98), (4.0, .985), (3.87, 1.325), (3.25, 1.35)], .04)]
    no = lambda g, o=0.: (lambda x, z: o - g(x, z)); shell = lambda x, z: drop - under(x, z); wheel = lambda ax: (lambda x, z: arch - math.hypot(x - ax, z - ztyre)); low = lambda z0: (lambda x, z: z0 - z); fr = lambda x0: (lambda x, z: x0 - x); to = lambda x1: (lambda x, z: x - x1); mud = lambda x, z: .55 * math.exp(-max(0, z - .2) / .16); g = .0042; far = lambda x, z: arch + .055 - math.hypot(x - axles[1], z - ztyre)
    split = lambda x: (lambda px, z: px - x + .02 * (z - .9) * (z > .9)); no_ = lambda f: (lambda x, z: 2 * g - f(x, z)); A, B, C = split(1.33), split(2.415), split(3.215); body = [shell] + [no(w) for w in wins]
    side(.3, 1.34, .2, 1.05, body + [wheel(axles[0]), A, lambda x, z: .3 + .0 - x, lambda x, z: (.585 - z) if x < .46 else -1], 'lacquer', paint, 0, 1, 'solid', mud) # front wing
    side(1.3, 2.42, .235, 1.42, body + [no_(A), B], 'lacquer', paint, 0, 1, 'solid', mud); side(2.38, 3.26, .235, 1.45, body + [no_(B), C, far], 'lacquer', paint, 0, 1, 'solid', mud) # doors
    side(2.9, 4.22, .2, 1.45, body + [wheel(axles[1]), lambda x, z: min(2 * g - C(x, z), 2 * g + far(x, z) if x < axles[1] + .1 else 9), lambda x, z: (.595 - z) if x > 3.72 else -1, lambda x, z: x - 4.075 if .58 < z < .945 else -1], 'lacquer', paint, 0, 1, 'solid', mud) # rear wing
    side(1.05, 3.05, .165, .232, [wheel(axles[0]), wheel(axles[1])], 'cloth', blk) # sills
    side(.4, 4.1, .2, 1.4, [shell] + [no(w, .012) for w in wins] + [wheel(axles[0]), wheel(axles[1])], 'paint', 0x08090a, -.014, 2.) # the dark seen through the gaps
    for w, (a, b, c, d) in zip(wins, ((1.38, 2.42, .92, 1.38), (2.4, 3.22, .92, 1.39), (3.2, 4.06, .92, 1.39))):
        side(a, b, c, d, [w, no(w, .02)] if m.L == 0 else [w, no(w, .03)], 'paint', 0x111213, -.002, .7); side(a, b, c, d, [w], 'glass', 0x22292c if m.L else 0xaab8b4, -.009, .9, 'solid' if m.L else 'glass')
    side(1.16, 2.9, .495, .55, [no_(A), lambda x, z: math.hypot(x - 1e3, 0) * -1], 'cloth', 0x26282a, .011, 1); q = D[4]; F0 = lambda i: D[i]
    # bonnet, scuttle, screen, roof, back window, tailgate
    top(F0(1), F0(4) - .012, -1, 1, 'lacquer', paint); top(F0(4) - .012, F0(5) + .01, -1, 1, 'cloth', 0x141517, -.012); top(F0(5), F0(8) - .03, -.97, .97, 'paint', 0x0d0e10, -.006) if m.L else None
    if m.L == 0: top(F0(5) + .01, F0(5) + .05, -.96, .96, 'paint', 0x101113, -.002); top(F0(8) - .075, F0(8) - .03, -.96, .96, 'paint', 0x101113, -.002); [top(F0(5) + .05, F0(8) - .075, a, a + .05, 'paint', 0x101113, -.002) for a in (-.96, .91)]; top(F0(5) + .05, F0(8) - .075, -.91, .91, 'glass', 0xaab8b4, -.004, 'glass')
    for a in (-1, .96): top(F0(5) + .0, F0(8) - .03, a, a + .04, 'lacquer', paint, 0, 'solid', 1.4) if m.L < 2 else None
    top(F0(8) - .03, F0(13) - .0, -1, 1, 'lacquer', paint); q0, q1 = F0(13) + .012, F0(15) + .0
    if m.L == 0: top(q0, q0 + .045, -1, 1, 'lacquer', paint); top(q1 - .03, q1, -.98, .98, 'paint', 0x101113, -.002); [top(q0 + .045, q1 - .03, a, a + .07, 'paint', 0x101113, -.002) for a in (-.93, .86)]; [top(q0 + .045, q1, a, a + .07, 'lacquer', paint) for a in (-1, .93)]; top(q0 + .045, q1 - .03, -.86, .86, 'glass', 0xaab8b4, -.005, 'glass')
    else: top(q0, q1, -.95, .95, 'glass', 0x1c2225)
    top(q1 + .004, D[-1], -.8, .8, 'lacquer', paint)
    top(F0(13) - .03, q0 + .02, -.97, .97, 'paint', 0x0a0b0c, -.012)
    # lamps at the back corners, wrapped round the side; plate; badge-less
    top(F0(15) + .05, D[-1], -1, -.812, 'lacquer', 0x3f0d10, .004, 'solid', .8); top(F0(15) + .05, D[-1], .812, 1, 'lacquer', 0x3f0d10, .004, 'solid', .8); side(4.075, 4.22, .6, .94, [shell], 'lacquer', 0x3f0d10, .003, .6); side(4.08, 4.2, .74, .80, [shell], 'lacquer', 0x6f4420, .005, .6)
    T = Frame(at(L - .028, 0, 0), (1, 0, 0), (0, -1, 0)); box(m, T, -.27, .27, .665, .79, -.03, .0, 'cloth', 0x121314, 0, 'k'); box(m, T, -.255, .255, .675, .782, -.01, .008, 'paint', 0xc9c8c0, .003, 'k', .25)
    # bumpers, grille and head lamps: profiles swept round the ends
    def sweep(end, prof_, t0, t1, surf, tint, inset=0., n=26, part='solid'):
        n = [n, 8, 4][m.L]; R_ = .2; hw = .79; pts = []
        def path(t): # t from -1 to 1 round the end; past the corner it runs back along the side
            a = abs(t); sg = 1 if t > 0 else -1; run = .42; arcl = R_ * math.pi / 2; fl = hw - R_; tot = fl + arcl + run; u = a * tot
            if u < fl: x, y, nx, ny = .03 * (u / hw) ** 2, u, -1, .1 * u / hw
            elif u < fl + arcl: w = (u - fl) / R_; x, y, nx, ny = .02 + R_ - R_ * math.cos(w), fl + R_ * math.sin(w), -math.cos(w), math.sin(w)
            else: x, y, nx, ny = .02 + R_ + u - fl - arcl, hw + .045 * (u - fl - arcl) / run, -.05, 1
            return x, y * sg, nx, ny * sg
        def p_(t, o, z): x, y, nx, ny = path(t); x += nx * (o - inset); y += ny * (o - inset); return at(x if end < 0 else L - x, y, z)
        def d_(t, o, z): x, y, nx, ny = path(t); return dr(nx * o * (1 if end < 0 else -1), ny * o, z)
        N = [V((b[1] - a[1], a[0] - b[0])).normalized() for a, b in zip(prof_, prof_[1:])]
        for i, (a, b) in enumerate(zip(prof_, prof_[1:])):
            na = (N[i] + N[i - 1]).normalized() if i and N[i].dot(N[i - 1]) > .4 else N[i]; nb = (N[i] + N[i + 1]).normalized() if i + 1 < len(N) and N[i].dot(N[i + 1]) > .4 else N[i]
            for t, w in zip(np.linspace(t0, t1, n + 1), np.linspace(t0, t1, n + 1)[1:]): m.poly([p_(t, *a), p_(w, *a), p_(w, *b), p_(t, *b)], d_((t + w) / 2, N[i][0], N[i][1]), surf, tint, None, .3 if a[1] < .35 else .1, part, [d_(t, *na), d_(w, *na), d_(w, *nb), d_(t, *nb)])
    bump = [(-.06, .2), (.01, .215), (.035, .28), (.04, .37), (.06, .39), (.06, .49), (.035, .51), (.02, .57), (-.05, .585)]; sweep(-1, bump, -1, 1, 'cloth', grey); sweep(1, bump, -1, 1, 'cloth', grey)
    sweep(-1, [(0, .585), (0, .675)], -.33, .33, 'paint', 0x0c0d0e, .055, 12)
    if m.L == 0: [sweep(-1, [(0, z), (.022, z + .004), (.022, z + .012), (0, z + .016)], -.33, .33, 'paint', 0x222426, .05, 12) for z in (.598, .622, .646)]
    for a, b in ((-.66, -.335), (.335, .66)): sweep(-1, [(0, .588), (.0, .7)], a, b, 'metal', 0xc2c6c8, .06, 8); sweep(-1, [(.0, .588), (.012, .64), (-.012, .715)], a, b, 'glass' if m.L == 0 else 'lacquer', 0xaab8b4 if m.L == 0 else 0x8f979a, .03, 8, 'glass' if m.L == 0 else 'solid')
    for a, b in ((-.76, -.664), (.664, .76)): sweep(-1, [(0, .588), (.012, .64), (-.012, .715)], a, b, 'lacquer', 0xa8662c, .03, 4)
    sweep(-1, [(-.03, .66), (.0, .69), (-.05, .725)], -.68, .68, 'lacquer', paint, .03); N0 = Frame(at(0, 0, 0), (-1, 0, 0), (0, 1, 0)); box(m, N0, -.255, .255, .4, .5, .05, .07, 'paint', 0xc9c8c0, .003, 'k', .25)
    # wheels in their arches
    for ax in axles:
        for sy in (-1, 1):
            o = at(ax, 0, ztyre); X = V((sy, 0, 0)); yo = Y(ax, .55) - .035; c = o + X * (yo - .17); n = [22, 12, 8][m.L]
            turned(m, c, [(.2, 0), (.27, .004), (.285, .03), (.285, .14), (.27, .164), (.215, .17), (.19, .162)], 'cloth', 0x1a1b1c, n, X, .35)
            if m.L == 2: turned(m, c, [(.19, .16), (0, .165)], 'metal', 0x85898b, n, X); continue
            turned(m, c, [(.192, .162), (.18, .172), (.165, .152), (.1, .15), (.06, .166), (.0, .17)], 'metal', 0x8f9496, n, X, .3)
            if m.L == 0:
                rd = lambda t, r, h: c + V((0, math.cos(t) * r, math.sin(t) * r)) + X * h
                for k in range(7): t = k * math.tau / 7; m.poly([rd(t - .19, .158, .1555), rd(t + .19, .158, .1555), rd(t + .15, .105, .1535), rd(t - .15, .105, .1535)], X, 'paint', 0x0d0e0f)
                for k in range(4): t = k * math.tau / 4 + .4; turned(m, rd(t, .045, .164), [(.009, 0), (.008, .012), (0, .013)], 'metal', 0x6c7072, 6, X)
            sg = [18, 8, 5][m.L]; ts = np.linspace(-.35, math.pi + .35, sg + 1); r3 = lambda t, r, y: at(ax + math.cos(t) * r, sy * y, ztyre + math.sin(t) * r); yy = lambda t: Y(ax + math.cos(t) * arch, ztyre + math.sin(t) * arch)
            for a, b in zip(ts, ts[1:]):
                q = lambda t: dr(-math.cos(t), 0, -math.sin(t)); m.poly([r3(a, arch, yy(a)), r3(b, arch, yy(b)), r3(b, arch, .5), r3(a, arch, .5)], q((a + b) / 2), 'paint', 0x0b0c0d); m.poly([r3(a, 0, .5), r3(a, arch, .5), r3(b, arch, .5)], X, 'paint', 0x070808)
                if m.L == 0: m.poly([r3(a, arch, yy(a) + .009), r3(b, arch, yy(b) + .009), r3(b, arch + .022, yy(b) + .001), r3(a, arch + .022, yy(a) + .001)], X, 'lacquer', paint, None, .3)
    # what is inside and underneath
    U = Frame(at(0, 0, 0), (0, -1, 0), (1, 0, 0)); box(m, U, .35, 4.05, .16, .24, -.66, .66, 'paint', 0x0c0c0c)
    if m.L == 0:
        cab = 0x232528; box(m, U, 1.2, 4.0, .3, .34, -.7, .7, 'cloth', 0x1c1d1f); box(m, U, 1.2, 1.55, .6, .93, -.68, .68, 'cloth', 0x202224, .04)
        for x, n0, n1 in ((2.05, .12, .62), (2.05, -.62, -.12), (2.95, -.62, .62)):
            box(m, U, x, x + .5, .4, .56, n0, n1, 'cloth', cab, .05); S_ = Frame(at(x + .5, 0, .5), (0, -1, 0), (1, 0, 0), (0, -.22, 1)); box(m, S_, -.07, .07, 0, .6, n0, n1, 'cloth', cab, .05); [box(m, S_, -.05, .05, .63, .78, c - .12, c + .12, 'cloth', cab, .035) for c in ([(n0 + n1) / 2] if n1 - n0 < .8 else [-.38, .38])]
        tube(m, [at(1.68 + .06 * math.sin(t), -.37 + .18 * math.cos(t), .93 + .17 * math.sin(t)) for t in np.linspace(0, 6.283, 17)], .013, 'cloth', 0x141516, 6); tube(m, [at(1.5, 0, 1.3), at(1.56, 0, 1.27)], .012, 'cloth', 0x141516); box(m, U, 1.8, 1.83, 1.24, 1.3, -.12, .12, 'cloth', 0x141516, .01)
    if m.L < 2:
        for sy in (-1, 1):
            M_ = Frame(at(1.5, sy * (Y(1.5, .97) + .02), 0), (0, -1, 0), (sy, 0, 0)); box(m, M_, -.03, .07, .94, 1.06, .02, .19, 'cloth', 0x1d1f21, .025); box(m, M_, -.0, .04, .945, .98, -.03, .03, 'cloth', 0x1d1f21)
            m.poly([M_.at(.0715, .955, .04), M_.at(.0715, .955, .175), M_.at(.0715, 1.045, .175), M_.at(.0715, 1.045, .04)], (0, -1, 0), 'metal', 0x6b7276)
            for x in (2.2, 3.0): H_ = Frame(at(x, sy * Y(x, .81), 0), (0, -1, 0), (sy, 0, 0)); box(m, H_, 0, .15, .785, .835, -.01, .004, 'cloth', 0x0e0f10, 0, 'k'); box(m, H_, .012, .138, .81, .83, .0, .016, 'cloth', 0x1c1d1f, .004, 'k')
            rail = [(2.1, 1.36), (2.2, 1.42), (2.9, 1.445), (3.6, 1.425), (3.72, 1.35)]; tube(m, [at(x, sy * (Y(x, 1.35) - .03), z + .035) for x, z in rail], .015, 'cloth', 0x1a1b1c, 6)
        tube(m, [at(4.19, .02, .985), at(4.12, .3, 1.02)], .007, 'cloth', blk, 5); tube(m, [at(1.17, -.5, .985), at(1.27, .1, 1.02)], .008, 'cloth', blk, 5); tube(m, [at(1.17, .15, .985), at(1.27, .62, 1.02)], .008, 'cloth', blk, 5); tube(m, [at(4.05, -.45, .2), at(4.25, -.45, .2)], .022, 'metal', 0x4a4643, 8); tube(m, [at(3.8, 0, 1.4), at(3.95, 0, 1.6)], .004, 'cloth', blk, 4)

# ---------------------------------------------------------------- finishing: shade, weld, write
BODY = {'family': (5.3, 4.3, (.45, 3.25, 5.9), 4.25, 47), 'terrace': (5.1, 5.5, (4.1, 7.45, 10.6, 13.3), 13.65, 44)}
def pieces(name, tri):
    """Number of the piece each triangle belongs to: 0 the plot, 1 to 4 the roof by halves of each slope, then 8 for each storey: front, back, left and right, each in two halves. What is inside goes with the wall it stands behind."""
    if name not in BODY: return np.zeros(len(tri) // 3, int)
    hw, hd, floors, eave, pitch = BODY[name]; c = tri.reshape(-1, 3, 13)[:, :, :3].mean(1); x, y, z = c.T; out = (abs(x) > hw + .7) | (abs(y) > hd + .75) | (z < .02); top = z > eave + (hd - abs(y)) * math.tan(math.radians(pitch)) - .35; k = np.searchsorted(floors, z); dx, dy = hw - abs(x), hd - abs(y); side = np.where(dy <= dx, np.where(y < 0, 0, 1), np.where(x < 0, 2, 3)); half = np.where(side < 2, x > 0, y > 0); p = 5 + k * 8 + side * 2 + half; p = np.where(top, 1 + 2 * (y > 0) + (x > 0), p); return np.where(out, 0, p)
def pack(name, lod, build, ctx=(), ground=True, warp=None):
    """Finish one level of one thing. ctx: polygons that only throw shade, such as the wall round a window; warp: a last change of shape"""
    global R; R = np.random.default_rng(zlib.crc32(name.encode()) if name not in BODY else 7); m = Mesh(lod); build(m)
    if warp: m.tri = {k: [[(*warp(*v[:3]), *v[3:]) for v in t] for t in l] for k, l in m.tri.items()}
    solid, glass = [np.array(m.tri[k], float).reshape(-1, 13) for k in ('solid', 'glass')]; tags = [np.repeat(pieces(name, a), 3) if len(a) else [] for a in (solid, glass)]
    P = solid[:, :3]; g = 40; low = 0 if ground else -60; extra = [tuple(p) for q in ctx for p in q]; verts = [tuple(p) for p in P] + [(-g, -g, low), (g, -g, low), (g, g, low), (-g, g, low)] + extra; n = len(P); tree = BVHTree.FromPolygons(verts, [(i, i + 1, i + 2) for i in range(0, n, 3) if solid[i, 12] not in (10, 14)] + [(n, n + 1, n + 2), (n, n + 2, n + 3)] + [t for i in range(0, len(extra), 4) for t in ((n + 4 + i, n + 5 + i, n + 6 + i), (n + 4 + i, n + 6 + i, n + 7 + i))]); rays = [40, 48, 48][lod]; reach = 3.5
    dirs = []; 
    for i in range(rays): z = math.sqrt(1 - (i + .5) / rays); t = i * 2.399963; q = math.sqrt(1 - z * z); dirs.append((q * math.cos(t), q * math.sin(t), z))
    def sky(p, nn, surf):
        if surf in (10, 14): return 1.
        nn = V(nn); a = (V((0, 0, 1)) if abs(nn.z) < .9 else V((1, 0, 0))).cross(nn).normalized(); b = nn.cross(a); o = V(p) + nn * .012; s = 0.; o.z = max(o.z, .03) if ground else o.z
        for _ in range(4 if surf in (1, 4, 8) else 0): # a corner buried under a stone or a board takes the light of what covers it
            h = tree.ray_cast(o, nn, .8)
            if h[0] is None or h[1].dot(nn) <= .2: break
            o = h[0] + nn * .012
        for x, y, z in dirs: h = tree.ray_cast(o, a * x + b * y + nn * z, reach); s += 1. if h[0] is None else (h[3] / reach) ** 1.3 * .75
        return s / rays
    out = {}; head = {'parts': [], 'box': [P.min(0).tolist(), P.max(0).tolist()]}; blob = b''
    for part, a, tag in (('solid', solid, tags[0]), ('glass', glass, tags[1])):
        if not len(a): continue
        q = np.zeros((len(a), 14), np.int32); q[:, 13] = tag; q[:, :3] = np.round(a[:, :3] * 1000); q[:, 3:6] = np.round(a[:, 3:6] * 127); q[:, 6:8] = np.round(a[:, 6:8] * 1024); q[:, 8:11] = np.clip(np.round(a[:, 8:11] * 255), 0, 255); q[:, 11] = np.clip(np.round(a[:, 11] * 255), 0, 255); q[:, 12] = a[:, 12]
        lo = np.floor(q[:, 6:8].min(0) / 1024); u, inv = np.unique(q, axis=0, return_inverse=True); inv = inv.reshape(-1); keys, ki = np.unique(u[:, [0, 1, 2, 3, 4, 5, 12]], axis=0, return_inverse=True); ki = ki.reshape(-1); mid = np.repeat(a[:, :3].reshape(-1, 3, 3).mean(1), 3, 0); who = ki[inv]; pull = np.zeros((len(keys), 3)); np.add.at(pull, who, mid); pull = pull / np.bincount(who)[:, None] - keys[:, :3] / 1000; far = np.linalg.norm(pull, axis=1, keepdims=True) + 1e-9; pull *= np.minimum(.3, .05 / far); ao = np.array([sky(k[:3] / 1000 + o, k[3:6] / 127, k[6]) for k, o in zip(keys, pull)])[ki] if part == 'solid' else np.ones(len(u)); ao = np.clip(ao, 0, 1); ao = .3 + .7 * ao if lod else ao; ao = np.where(u[:, 12] == 10, 1 - u[:, 11] / 255, ao); c = len(u)
        pos = np.zeros((c, 4), np.int16); pos[:, 0] = u[:, 0]; pos[:, 1] = u[:, 2]; pos[:, 2] = -u[:, 1]; pos[:, 3] = u[:, 12] + 16 * u[:, 13]; nor = np.zeros((c, 4), np.int8); nor[:, 0] = u[:, 3]; nor[:, 1] = u[:, 5]; nor[:, 2] = -u[:, 4]; nor[:, 3] = u[:, 11] // 2; uv = np.clip(u[:, 6:8], -32768, 32767).astype(np.int16); col = np.zeros((c, 4), np.uint8); col[:, :3] = u[:, 8:11]; col[:, 3] = np.round(ao * 255)
        idx = inv.astype(np.uint16 if c < 65536 else np.uint32).tobytes(); idx += b'\0' * (-len(idx) % 4); at = len(blob); blob += pos.tobytes() + nor.tobytes() + uv.tobytes() + col.tobytes() + idx; head['parts'].append({'part': part, 'at': at, 'verts': c, 'index': len(inv)})
    print(name, lod, 'tris', len(solid) // 3, '+ glass', len(glass) // 3, 'KB', len(blob) // 1024, flush=True); return head, blob
def save(name, head, blob): h = json.dumps(head).encode(); h += b' ' * ((4 - (len(h) + 4) % 4) % 4); open(os.path.join(OUT, name + '.bin'), 'wb').write(struct.pack('<I', len(h)) + h + blob)
def write(name, lod, build): save(f'{name}-{lod}', *pack(name, lod, build))
def write_kit():
    """All shared parts in one file"""
    head, blob = {'parts': []}, b''
    for name, (f, o) in KIT.items():
        for lod in (0, 1, 2):
            t = Mesh(lod); f(t)
            if not t.tri['solid']: continue # too small to be drawn at that distance
            h, b = pack(name, lod, f, **o)
            for p in h['parts']: head['parts'].append({**p, 'at': p['at'] + len(blob), 'name': name, 'lod': lod})
            blob += b
    save('kit', head, blob); print('kit KB', len(blob) // 1024)

def textures():
    """Surface squares, 512 px: colour as a factor of the tint (mid grey is 1) with roughness in alpha; slopes in bump"""
    N = 512; fx = np.fft.fftfreq(N)[:, None] * N; fy = np.fft.rfftfreq(N)[None] * N; rr = np.hypot(fx, fy) + 1e-6; g = np.random.default_rng(5)
    def cloud(lo, hi, sx=1., sy=1., p=1.): r2 = np.hypot(fx * sy, fy * sx) + 1e-6; f = np.fft.rfft2(g.normal(size=(N, N))) * (r2 > lo) * (r2 < hi) / r2 ** p; f[0, 0] = 0; a = np.fft.irfft2(f, (N, N)); return a / a.std()
    yy, xx = np.mgrid[0:N, 0:N] / N; surf = np.ones((13, N, N, 4)); H = np.zeros((13, N, N)); size = [v[1] for v in sorted(SURF.values())][:13]; col = lambda i, v, rough, tint=(1, 1, 1): surf.__setitem__(i, np.dstack([np.clip(v * t, 0, 2) for t in tint] + [np.clip(np.ones((N, N)) * rough, 0, 1)]))
    col(0, 1 + .02 * cloud(1, 20), .5 + .04 * cloud(2, 40)); H[0] = .00012 * cloud(8, 60)
    grit = cloud(50, 220, p=.2); H[1] = .0013 * grit + .0005 * cloud(6, 26); col(1, 1 + .035 * grit + .035 * cloud(1, 14), .93)
    col(2, 1 + .06 * cloud(20, 200, p=.3) + .07 * cloud(2, 14), .84 + .05 * cloud(2, 20)); H[2] = .0005 * cloud(20, 200, p=.3)
    def photo(name, sz): im = bpy.data.images.load(os.path.join(HERE, '..', 'public', 'assets', 'tex', name)); im.scale(N, N); a = np.empty(N * N * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(N, N, 4)[::-1]
    b = photo('red_brick_03_diff.jpg', N)[..., :3]; lum = b.mean((0, 1)); surf[3] = np.dstack([np.clip(b / lum, 0, 2), np.full((N, N), .9)]); nb = photo('red_brick_03_nor.jpg', N)[..., :2] * 2 - 1
    ring = cloud(3, 200, 1, .06, .8); fibre = cloud(20, 240, 1, .04, .3); col(4, 1 + .09 * ring + .05 * fibre, .62 + .05 * ring); H[4] = .0003 * ring + .0002 * fibre
    col(5, 1 + .05 * cloud(1, 12) + .03 * cloud(20, 160, p=.3), .46 + .07 * cloud(1, 20)); H[5] = .0002 * cloud(2, 16)
    # pavers 20 x 10 cm in half bond
    pv, pu = yy * 12, xx * 6 + .5 * (np.floor(yy * 12) % 2); iv, iu = np.floor(pv).astype(int), np.floor(pu).astype(int) % 6; e = np.minimum(np.minimum(pu % 1, 1 - pu % 1) * .2, np.minimum(pv % 1, 1 - pv % 1) * .1); j = np.clip((e - .002) / .006, 0, 1); tone = g.normal(size=(12, 6))[iv, iu]; col(6, (.42 + .58 * j) * (1 + .1 * tone + .05 * grit), .92); H[6] = .006 * j + .0008 * grit
    # the pantiles of the near roof, seen as a picture: 8 across, 6 up
    tu, tv = xx * 8, yy * 6; fu, fv = tu % 1, tv % 1; prof = np.where(fu < .62, np.sin(np.pi * np.minimum(1, fu / .62)), -.32 * np.sin(np.pi * (fu - .62) / .38)) * .032; tint = g.normal(size=(6, 8))[np.floor(tv).astype(int) % 6, np.floor(tu).astype(int) % 8]; lip = .035 + .012 * np.sin(np.pi * np.minimum(1, fu / .62)); shade = (1 - .72 * np.exp(-((1 - fv) / lip) ** 2) - .2 * np.exp(-(1 - fv) / .14) + .1 * np.exp(-fv / .03)) * (1 - .42 * np.exp(-np.minimum(np.abs(fu - .78), .5) / .07)); col(7, shade * (1 + .1 * tint + .08 * cloud(20, 200, p=.3) + .07 * cloud(3, 20)), .86); H[7] = prof + .045 * (1 - fv) + .0006 * cloud(20, 160, p=.3)
    pit = np.clip(cloud(26, 110, p=.4) - 1.5, 0, 1.4); big = cloud(1, 10); col(8, 1 + .06 * grit + .11 * big + .05 * cloud(8, 40) - .28 * pit, .9); H[8] = .0009 * grit + .0012 * cloud(5, 30) - .004 * pit
    def leaves(): # four twigs, seen flat; the second channel says where there is leaf
        L_, cov, h = np.ones((N, N)), np.zeros((N, N)), np.zeros((N, N)); q = N // 2; Y_, X_ = np.mgrid[0:q, 0:q] / q
        for k in range(4):
            lum, c, hh = np.ones((q, q)) * .8, np.zeros((q, q)), np.zeros((q, q)); shoots = [(.5, .02, .0, .9)] + [(.5, y, s_ * g.uniform(.55, 1.2), g.uniform(.28, .5) * (1.1 - y * .6)) for y, s_ in ((.1, 1), (.17, -1), (.27, 1), (.36, -1), (.47, 1), (.55, -1), (.66, 1), (.73, -1))]; todo = []
            for x, y, a, ln in shoots:
                dx, dy = math.sin(a), math.cos(a); t = np.clip((X_ - x) * dx + (Y_ - y) * dy, 0, ln); on = np.hypot(X_ - x - dx * t, Y_ - y - dy * t) < .006; c[on] = 1; lum[on] = .55
                for i, w in enumerate(np.arange(.07, ln + .01, .06)): todo += [(x + dx * w, y + dy * w, a + e * g.uniform(.6, 1.25)) for e in (-1, 1)]
                todo.append((x + dx * ln, y + dy * ln, a))
            todo = [todo[i] for i in g.permutation(len(todo))][:62]
            for z, (x, y, a) in enumerate(todo): # the first ones lie deepest and are darkest
                ln = g.uniform(.095, .14); dx, dy = math.sin(a), math.cos(a); t = ((X_ - x) * dx + (Y_ - y) * dy) / ln; w = ((X_ - x) * dy - (Y_ - y) * dx) / ln; edge = .27 * np.sin(np.pi * np.clip(t, 0, 1) ** .85) ** .8; on = (t > 0) & (t < 1) & (np.abs(w) < edge) & (np.minimum(X_, 1 - X_) > .01) & (np.minimum(Y_, 1 - Y_) > .01); c[on] = 1; v = g.uniform(.8, 1.15) * (.42 + .85 * z / len(todo)) * (1 + .13 * np.sign(w) * g.choice([-1, 1])) * (1 - .25 * np.exp(-np.abs(w) / .02)) * (.8 + .25 * t); lum[on] = v[on]; hh[on] = (.012 * np.abs(w) + g.uniform(-.05, .05) * t + g.uniform(-.05, .05) * w)[on]
            r0, c0 = (k // 2) * q, (k % 2) * q; L_[r0:r0 + q, c0:c0 + q] = lum; cov[r0:r0 + q, c0:c0 + q] = c; h[r0:r0 + q, c0:c0 + q] = hh
        surf[10] = np.dstack([L_, cov * 2, L_, np.full((N, N), .58)]); H[10] = h
    peb = cloud(22, 60, p=.2); col(9, .95 + .22 * np.clip(peb, -1.6, 1.6) + .08 * grit, .95); H[9] = .006 * np.clip(peb, -1, 2)
    leaves(); col(11, 1 + .06 * np.sin(xx * N * 1.2) * np.sin(yy * N * 1.2) + .03 * grit, .95); col(12, 1 + 0 * grit, .04)
    def slope(h, sz): d = sz / N; return (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / (2 * d), (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / (2 * d) # u right, v up: the first row is v = 0
    bump = np.zeros((13, N, N, 4)); bump[..., 2:] = 1
    for i in range(13): sx, sy = slope(H[i], size[i]); n = np.sqrt(1 + sx * sx + sy * sy); bump[i, ..., 0] = -sx / n * .5 + .5; bump[i, ..., 1] = -sy / n * .5 + .5
    bump[3, ..., 0] = nb[..., 0] * .5 + .5; bump[3, ..., 1] = .5 - nb[..., 1] * .5
    rough = surf[..., 3].copy(); surf[..., 3] = 1; surf[..., :3] *= .5; bump[..., 2] = rough # roughness rides with the slopes: pictures with holes in them lose colour
    for name, a, q in (('surf', surf, 84), ('bump', bump, 90)):
        im = bpy.data.images.new(name, N, N * 13); im.colorspace_settings.name = 'Non-Color'; im.pixels.foreach_set(np.clip(a.reshape(N * 13, N, 4)[::-1], 0, 1).astype(np.float32).ravel()); im.file_format = 'WEBP'; s = bpy.context.scene.render.image_settings; im.filepath_raw = os.path.join(OUT, name + '.webp'); im.save(quality=q); print(name, os.path.getsize(im.filepath_raw) // 1024, 'KB', flush=True)

if 'tex' in WANT: textures()
if 'kit' in WANT: exec(open(os.path.join(HERE, 'house-parts.py')).read()); write_kit()
for name, f in (('family', family), ('terrace', terrace)):
    if name in WANT: [write(name, k, f) for k in (0, 1, 2)]
