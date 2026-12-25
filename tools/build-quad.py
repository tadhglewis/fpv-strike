"""Builds the 5-inch freestyle quad from nothing: public/fly/quad.glb
  blender -b --factory-startup -P tools/build-quad.py [-- preview.png]
Metres, nose along -Z in the file (+Y here), the origin where the physics has the centre of mass. Materials carry the names the game's own
materials go by (kit.ts) and are swapped for those on load. Nodes: body, front (what its own camera can see), bell_0..3 and prop_0..3 in the
order the physics counts rotors: front right, front left, back right, back left."""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'fly', 'quad.glb')
DROP = .0125                                          # the physics lands on feet 45 mm under its origin, so the whole build hangs a little low
TAU, A = math.tau, 0.225 / 2 / math.sqrt(2)          # A: motor offset along x and y
ARM, LOW, TOP = -0.0245, -0.0290, 0.0040             # heights of the arms, bottom plate and top plate
COLOURS = {'carbon': (.02, .02, .022), 'zinc': (.6, .62, .64), 'dark': (.03, .03, .033), 'copper': (.6, .22, .06), 'pcb': (.01, .02, .03), 'mount': (.9, .19, .02), 'wrap': (.02, .05, .16), 'white': (.7, .7, .68), 'red': (.5, .02, .015), 'glass': (.01, .012, .02), 'rubber': (.012, .012, .012), 'blades': (.03, .32, .62), 'yellow': (.8, .5, .02), 'anod': (.75, .16, .02)}
bpy.ops.wm.read_factory_settings(use_empty=True)
scene, groups, M0 = bpy.context.scene, {}, Matrix()

def mat(n):
    m = bpy.data.materials.get(n)
    if not m:
        m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*COLOURS[n], 1)
        b.inputs['Metallic'].default_value = .95 if n in ('zinc', 'copper', 'anod') else .1; b.inputs['Roughness'].default_value = .12 if n == 'glass' else .35
    return m
def put(o, name, group, at=(0, 0, 0), rot=(0, 0, 0), bevel=0, seg=2, base=None):
    """Finish a part: place it, soften its edges, smooth it, and file it under a group."""
    from mathutils import Euler
    if o.name not in scene.collection.objects: scene.collection.objects.link(o)
    o.data.materials.clear(); o.data.materials.append(mat(name)); o.matrix_world = (base or M0) @ Matrix.Translation(at) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = seg; b.limit_method = 'ANGLE'; b.angle_limit = math.radians(38); b.harden_normals = False
    groups.setdefault(group, []).append(o); return o
def mesh(bm): me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); return bpy.data.objects.new('p', me)
def box(n, g, size, at, rot=(0, 0, 0), bevel=.0004, seg=2, base=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts); return put(mesh(bm), n, g, at, rot, bevel, seg, base)
def cyl(n, g, r, h, at, rot=(0, 0, 0), r2=None, seg=28, bevel=0, base=None):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=h); return put(mesh(bm), n, g, at, rot, bevel, 2, base)
def lathe(n, g, pts, at, rot=(0, 0, 0), seg=36, base=None):
    """Turned part from (radius, height) pairs."""
    bm = bmesh.new(); rings = [[bm.verts.new((r * math.cos(i / seg * TAU), r * math.sin(i / seg * TAU), z)) for i in range(seg)] if r > 1e-6 else [bm.verts.new((0, 0, z))] for r, z in pts]
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            q = [a[i % len(a)], a[(i + 1) % len(a)], b[(i + 1) % len(b)], b[i % len(b)]]; q = [v for k, v in enumerate(q) if v not in q[:k]]
            if len(q) > 2: bm.faces.new(q)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return put(mesh(bm), n, g, at, rot, 0, 2, base)
def plate(n, g, outer, holes, thick, z, bevel=.00035, base=None):
    """Sheet cut to an outline with real holes in it."""
    c = bpy.data.curves.new('c', 'CURVE'); c.dimensions = '2D'; c.fill_mode = 'BOTH'; c.extrude = thick / 2 - bevel; c.bevel_depth = bevel; c.bevel_resolution = 1; c.offset = -bevel
    for loop in [outer, *holes]:
        s = c.splines.new('POLY'); s.points.add(len(loop) - 1); s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, loop): p.co = (x, y, 0, 1)
    o = bpy.data.objects.new('p', c); scene.collection.objects.link(o); d = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(d)); bpy.data.objects.remove(o); return put(bpy.data.objects.new('p', me), n, g, (0, 0, z), base=base)
def ring(x, y, r, n=18): return [(x + r * math.cos(i / n * TAU), y + r * math.sin(i / n * TAU)) for i in range(n)]
def rounded(pts, r, n=5):
    """Outline with its corners rounded off."""
    out = []
    for i, p in enumerate(pts):
        p, a, b = Vector(p), Vector(pts[i - 1]), Vector(pts[(i + 1) % len(pts)]); u, v = (a - p), (b - p); k = min(r, u.length * .45, v.length * .45); s, e = p + u.normalized() * k, p + v.normalized() * k
        out += [tuple((1 - t) ** 2 * s + 2 * t * (1 - t) * p + t * t * e) for t in (j / n for j in range(n + 1))]
    return out
def slot(x0, y0, x1, y1, r): return rounded([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], r, 4)
def wire(n, g, r, pts, base=None, res=8, sides=3):
    c = bpy.data.curves.new('w', 'CURVE'); c.dimensions = '3D'; c.bevel_depth = r; c.bevel_resolution = sides; c.use_fill_caps = True; s = c.splines.new('BEZIER'); s.bezier_points.add(len(pts) - 1); s.resolution_u = res
    for p, co in zip(s.bezier_points, pts): p.co = co; p.handle_left_type = p.handle_right_type = 'AUTO'
    o = bpy.data.objects.new('p', c); scene.collection.objects.link(o); d = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(d)); bpy.data.objects.remove(o); return put(bpy.data.objects.new('p', me), n, g, base=base)
def words(n, g, s, size, at, rot):
    c = bpy.data.curves.new('t', 'FONT'); c.body = s; c.size = size; c.extrude = .00012; c.align_x = 'CENTER'; c.align_y = 'CENTER'; c.resolution_u = 3
    o = bpy.data.objects.new('p', c); scene.collection.objects.link(o); d = bpy.context.evaluated_depsgraph_get(); me = bpy.data.meshes.new_from_object(o.evaluated_get(d)); bpy.data.objects.remove(o); return put(bpy.data.objects.new('p', me), n, g, at, rot)
def bolt(g, x, y, z, base=None, r=.0027): cyl('dark', g, r, .0022, (x, y, z), seg=18, bevel=.0004, base=base); cyl('zinc', g, r * .5, .0004, (x, y, z + .0011), seg=6, base=base)

# ---- Frame: two clamping plates, four separate arms, a slotted top plate on turned standoffs
def body_outline(w, l, waist): return rounded([(-w * .62, l), (w * .62, l), (w, l * .72), (w * waist, l * .3), (w * waist, -l * .3), (w, -l * .72), (w * .62, -l), (-w * .62, -l), (-w, -l * .72), (-w * waist, -l * .3), (-w * waist, l * .3), (-w, l * .72)], .006)
POSTS = [(x * .0145, y) for x in (-1, 1) for y in (.068, .028, -.028, -.068)]
plate('carbon', 'body', body_outline(.0215, .078, .86), [ring(x, y, .0016) for x, y in POSTS] + [slot(-.009, -.052, .009, -.036, .004), slot(-.009, .036, .009, .052, .004)], .0022, LOW)
plate('carbon', 'body', body_outline(.0215, .044, .9), [slot(-.006, -.008, .006, .008, .003)], .002, ARM + .0036)
plate('carbon', 'body', body_outline(.0205, .080, .82), [ring(x, y, .0016) for x, y in POSTS] + [slot(-.0045, -.062, .0045, -.034, .004), slot(-.0045, .034, .0045, .058, .004), slot(-.0145, -.021, -.0115, .021, .0014), slot(.0115, -.021, .0145, .021, .0014)], .0022, TOP)
for x, y in POSTS:
    h = TOP - LOW - .0022; lathe('anod', 'body', [(0, 0), (.0024, 0), (.0024, .0045), (.0019, .0058), (.0019, h - .0058), (.0024, h - .0045), (.0024, h), (0, h)], (x, y, LOW + .0011), seg=20); bolt('body', x, y, TOP + .0021); cyl('dark', 'body', .0027, .0018, (x, y, LOW - .0019), seg=18, bevel=.0004)

def motor(i, sx, sy):
    """2207 outrunner on its arm, with everything along the arm. Built pointing along +x, then turned out to its corner."""
    g, turn = ('front' if sy > 0 else 'body'), Matrix.Rotation(math.atan2(sy, sx), 4, 'Z'); L = A * math.sqrt(2); at = Matrix.Translation((sx * A, sy * A, 0)) @ turn
    pad = [(L + .0165 * math.cos(a), .0165 * math.sin(a)) for a in (math.radians(d) for d in range(-128, 129, 16))]
    plate('carbon', g, [(.012, -.0085), (.032, -.0072), (L - .024, -.0058), *pad, (L - .024, .0058), (.032, .0072), (.012, .0085)], [ring(L, 0, .0035), *[ring(L + .008 * math.cos(a), .008 * math.sin(a), .0016, 12) for a in (.785, 2.356, 3.927, 5.498)], slot(.045, -.0022, L - .034, .0022, .0021)], .005, ARM, .0005, turn)
    for a in (.785, 2.356, 3.927, 5.498): cyl('dark', g, .0025, .002, (L + .008 * math.cos(a), .008 * math.sin(a), ARM - .0034), seg=14, base=turn)
    lathe('rubber', g, [(0, -.0050), (.0105, -.0050), (.0135, -.0032), (.0150, 0), (0, 0)], (L, 0, ARM - .0025), seg=30, base=turn)
    z = ARM + .0025
    lathe('dark', g, [(0, 0), (.0095, 0), (.0118, .0008), (.0122, .0022), (.0085, .0030), (.0058, .0034), (.0058, .0155), (0, .0155)], (0, 0, z), base=at)
    for k in range(12):                                # stator teeth with their windings, seen through the gap under the bell
        a = k / 12 * TAU; r = at @ Matrix.Rotation(a, 4, 'Z'); box('zinc', g, (.0062, .0014, .0072), (.0082, 0, z + .0078), bevel=0, base=r); box('zinc', g, (.0009, .0046, .0072), (.0111, 0, z + .0078), bevel=0, base=r)
        o = cyl('copper', g, .0021, .0046, (.0083, 0, z + .0078), (0, math.pi / 2, 0), r2=.0026, seg=10, base=r); o.scale = (1.95, .95, 1)
        for q in range(4): cyl('copper', g, .00285 - .0002 * abs(q - 1.5), .0007, (.0066 + q * .0011, 0, z + .0078), (0, math.pi / 2, 0), seg=10, base=r).scale = (1.62, .8, 1)
    b = f'bell_{i}'
    lathe('dark', b, [(.0129, .0046), (.0139, .0046), (.0141, .0052), (.0141, .0142), (.0135, .0158), (.0118, .0168), (.0118, .0160), (.0127, .0150), (.0129, .0140), (.0129, .0046)], (0, 0, z), seg=44, base=at); lathe('anod', b, [(.01395, .0062), (.0143, .0064), (.0143, .0072), (.01395, .0074)], (0, 0, z), seg=44, base=at)
    for k in range(14): a = k / 14 * TAU; box('zinc', b, (.0011, .0050, .0088), (.0125, 0, z + .0094), bevel=.0002, seg=1, base=at @ Matrix.Rotation(a, 4, 'Z'))
    for k in range(5): box('dark', b, (.0088, .0030, .0018), (.0082, 0, z + .0163), (0, .06, .32), .0005, base=at @ Matrix.Rotation(k / 5 * TAU, 4, 'Z'))
    lathe('dark', b, [(0, .0150), (.0056, .0150), (.0060, .0158), (.0060, .0182), (.0052, .0188), (0, .0188)], (0, 0, z), seg=28, base=at); cyl('zinc', b, .0024, .0135, (0, 0, z + .0245), seg=16, base=at)
    for k in range(6): cyl('zinc', b, .0026, .0003, (0, 0, z + .0262 + k * .0008), seg=14, base=at)
    lathe('anod', b, [(0, .0258), (.0058, .0258), (.0060, .0264), (.0060, .0270)], (0, 0, z), seg=24, base=at); cyl('anod', b, .0044, .0042, (0, 0, z + .0290), seg=6, bevel=.0004, base=at); cyl('dark', b, .0030, .0012, (0, 0, z + .0316), seg=16, base=at)
    for k, n in enumerate(('dark', 'dark', 'dark')):   # phase leads, flat along the arm under a wrap of tape
        y = (k - 1) * .0026; wire(n, g, .00105, [(.022, y, ARM + .0058), (.032, y, ARM + .0038), (.055, y, ARM + .0036), (L - .020, y, ARM + .0037), (L - .0115, y * .8, z + .0016)], base=turn, res=5, sides=2)
    for x in (.040, .056): plate('dark', g, slot(-.004, -.0076, .004, .0076, .001), [], .0068, ARM + .0008, .0004, turn @ Matrix.Translation((x, 0, 0)))
    return at, z + .0222

def prop(i, at, z, way):
    """5.1 x 4.3 three-blade: lens-shaped sections set at the angle a 4.3 inch pitch asks for at each radius, swept back towards a clipped tip."""
    R, P, N, C = .1295 / 2, .1092, 17, 6; bm = bmesh.new()
    for b in range(3):
        rows = []
        for i2 in range(N + 1):
            t = .085 + .915 * (i2 / N) ** .92; r = t * R; chord = (.0092 + .0072 * math.sin(min(1, t * 1.28) ** 1.1 * math.pi * .78)) * (1 if t < .955 else math.sqrt(max(.06, 1 - ((t - .955) / .047) ** 2))); tw = min(math.radians(42), math.atan2(P, TAU * r)); thick = .00205 - .00125 * t; sweep = -.0055 * max(0, t - .45) ** 1.6 * 2.2; row = []
            pts = [(-.5 + j / C, 1) for j in range(C + 1)] + [(.5 - j / C, -1) for j in range(1, C)]
            for u, side in pts:
                f = 1 - (2 * u) ** 2; nose = f ** .55 if u > 0 else f ** .8; h = side * thick / 2 * nose + .055 * chord * f; x = u * chord + sweep
                y, zz = x * math.cos(tw) - h * math.sin(tw), x * math.sin(tw) + h * math.cos(tw); a = b * TAU / 3; X, Y = r, y * way; row.append(bm.verts.new((X * math.cos(a) - Y * math.sin(a), X * math.sin(a) + Y * math.cos(a), zz)))
            rows.append(row)
        for p, q in zip(rows, rows[1:]):
            for j in range(len(p)): bm.faces.new([p[j], p[(j + 1) % len(p)], q[(j + 1) % len(p)], q[j]])
        bm.faces.new(rows[-1]); bm.faces.new(rows[0][::-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); put(mesh(bm), 'blades', f'prop_{i}', (0, 0, z), base=at)
    lathe('blades', f'prop_{i}', [(.0026, -.0034), (.0060, -.0034), (.0066, -.0028), (.0066, .0026), (.0060, .0034), (.0026, .0034), (.0026, -.0034)], (0, 0, z), seg=24, base=at)
for i, (sx, sy) in enumerate(((1, 1), (-1, 1), (1, -1), (-1, -1))): at, z = motor(i, sx, sy); prop(i, at, z, sx * sy)

# ---- Electronics between the plates
for z, s in ((-.0172, .0365), (-.0095, .0365)):
    plate('pcb', 'body', slot(-s / 2, -s / 2, s / 2, s / 2, .003), [ring(x * .01525, y * .01525, .0017, 12) for x in (-1, 1) for y in (-1, 1)], .0014, z, .0002)
    for k, (x, y, w, d, n) in enumerate(((0, 0, .0075, .0075, 'dark'), (-.010, .004, .004, .005, 'dark'), (.010, .004, .004, .005, 'dark'), (-.010, -.007, .003, .003, 'zinc'), (.010, -.007, .003, .003, 'zinc'), (0, .0115, .009, .0035, 'white'), (0, -.0115, .009, .0035, 'white'), (-.0135, 0, .002, .008, 'dark'), (.0135, 0, .002, .008, 'dark'))): box(n, 'body', (w, d, .0013 + (k % 3) * .0004), (x, y, z + .0014), bevel=.0002, seg=1)
for x in (-1, 1):
    for y in (-1, 1): cyl('rubber', 'body', .0024, .0066, (x * .01525, y * .01525, -.0133), seg=14, bevel=.0005); cyl('dark', 'body', .0013, .014, (x * .01525, y * .01525, -.0125), seg=10); bolt('body', x * .01525, y * .01525, -.0072, r=.0024)
box('zinc', 'body', (.028, .030, .0075), (0, -.049, -.0165), bevel=.0006)     # video transmitter and its fins
for k in range(8): box('zinc', 'body', (.028, .0010, .0040), (0, -.0365 - k * .0036, -.0112), bevel=.0002, seg=1)
cyl('dark', 'body', .0052, .020, (0, -.0255, -.0045), (0, math.pi / 2, 0), bevel=.0006); cyl('zinc', 'body', .0046, .0003, (.0101, -.0255, -.0045), (0, math.pi / 2, 0))   # capacitor
wire('red', 'body', .00065, [(0, -.018, -.0085), (-.012, -.026, -.006), (-.006, -.036, -.0085)]); wire('yellow', 'body', .00055, [(-.004, .017, -.0085), (-.007, .04, -.012), (-.004, .066, -.0115)]); wire('dark', 'body', .00055, [(-.002, .017, -.0085), (-.004, .04, -.0125), (-.001, .066, -.0115)]); wire('red', 'body', .00055, [(0, .017, -.0085), (-.002, .04, -.013), (.001, .066, -.0115)])

# ---- Flight camera in printed cheeks at the nose
CAM = Matrix.Translation((0, .0765, -.0115)) @ Matrix.Rotation(math.radians(28), 4, 'X')
for s in (-1, 1): plate('mount', 'body', rounded([(.060, -.0265), (.088, -.0265), (.0915, -.017), (.088, -.0005), (.060, .0015)], .004), [ring(.0765, -.0115, .0022, 14)], .0024, 0, .0004, Matrix.Translation((s * .0113, 0, 0)) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))); cyl('dark', 'body', .0026, .0016, (s * .0131, .0765, -.0115), (0, math.pi / 2, 0), seg=14)
box('dark', 'body', (.019, .013, .019), (0, -.002, 0), bevel=.0012, base=CAM); turnf = (-math.pi / 2, 0, 0)
lathe('dark', 'body', [(0, 0), (.0078, 0), (.0078, .0035), (.0071, .0042), (.0071, .0092), (.0083, .0098), (.0083, .0145), (.0074, .0152), (.0066, .0142), (0, .0128)], (0, .0045, 0), turnf, base=CAM); lathe('glass', 'body', [(.0068, 0), (.0062, .0016), (.0042, .0028), (.0018, .0033), (0, .0034)], (0, .0184, 0), turnf, base=CAM)

# ---- Pack, under one strap with a buckle, on a rubber pad
bw, bl, bh, by, bz = .0375, .0760, .0455, -.0215, TOP + .0011 + .0020 + .0455 / 2
box('rubber', 'body', (.034, .070, .0020), (0, by, TOP + .0021), bevel=.0003); box('wrap', 'body', (bw, bl, bh), (0, by, bz), bevel=.0042, seg=5)
for k in range(1, 6): box('wrap', 'body', (bw + .0005, bl * .93, .0008), (0, by, bz - bh / 2 + k * bh / 6), bevel=.0004)   # edges of the six cells showing through the wrap
for s in (-1, 1):
    r = (math.pi / 2, 0, s * math.pi / 2); x = s * (bw / 2 + .0004); box('white', 'body', (.0004, bl * .52, bh * .50), (x, by - .008, bz + .001), bevel=0); box('mount', 'body', (.0005, .0050, bh * .50), (x, by - .008 + bl * .26, bz + .001), bevel=0)
    words('dark', 'body', '1300', .0135, (s * (bw / 2 + .0008), by - .008, bz + .0045), r); words('dark', 'body', '6S  22.2V  120C', .0044, (s * (bw / 2 + .0008), by - .008, bz - .0055), r)
box('dark', 'body', (bw * .9, .0012, bh * .88), (0, by - bl / 2, bz), bevel=.0005); sw, sy = .020, by + .001
plate('rubber', 'body', rounded([(-bw / 2 - .0013, TOP - .0024), (bw / 2 + .0013, TOP - .0024), (bw / 2 + .0013, bz + bh / 2 + .0013), (-bw / 2 - .0013, bz + bh / 2 + .0013)], .0048, 6), [rounded([(-bw / 2 - .0001, TOP - .0012), (bw / 2 + .0001, TOP - .0012), (bw / 2 + .0001, bz + bh / 2 + .0001), (-bw / 2 - .0001, bz + bh / 2 + .0001)], .0042, 6)], sw, 0, .0002, Matrix.Translation((0, sy, 0)) @ Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
box('rubber', 'body', (.027, sw, .0013), (-.002, sy, bz + bh / 2 + .0020), bevel=.0005); box('mount', 'body', (.0045, sw * .98, .0014), (.0085, sy, bz + bh / 2 + .0022), bevel=.0004)
for s in (-1, 1): wire('zinc', 'body', .0009, [(.0145, sy - s * .0118, bz + bh / 2 + .0022), (.0185, sy - s * .0118, bz + bh / 2 + .0016)], res=2)
wire('zinc', 'body', .0010, [(.0145, sy - .0118, bz + bh / 2 + .0024), (.0145, sy + .0118, bz + bh / 2 + .0024)], res=2)
ry = by - bl / 2                                      # leads: main to a yellow plug at the tail, balance tucked under the strap
wire('red', 'body', .0021, [(.007, ry, bz + .006), (.009, ry - .013, bz + .003), (.0085, ry - .019, bz - .012), (.0045, ry - .016, bz - .0225)]); wire('dark', 'body', .0021, [(-.004, ry, bz + .006), (-.002, ry - .014, bz + .004), (-.0035, ry - .021, bz - .012), (-.0032, ry - .016, bz - .0225)])
P = Matrix.Translation((.0006, ry - .0140, bz - .0285)) @ Matrix.Rotation(.25, 4, 'X'); box('yellow', 'body', (.0158, .0080, .0150), (0, 0, 0), bevel=.0014, base=P); box('yellow', 'body', (.0150, .0074, .0120), (0, .0002, -.0132), bevel=.0014, base=P)
for x in (-.0036, .0036): cyl('dark', 'body', .0029, .006, (x, 0, .009), seg=14, base=P)
wire('red', 'body', .0019, [(.0036, ry - .0125, bz - .0475), (.006, ry - .008, -.010), (.007, -.040, -.012), (.006, -.020, -.0145)]); wire('dark', 'body', .0019, [(-.0036, ry - .0125, bz - .0475), (-.007, ry - .006, -.011), (-.008, -.040, -.013), (-.006, -.020, -.0145)])
for k in range(7): x = -.0125 + k * .0012; wire('red' if k == 6 else 'white' if k % 2 else 'dark', 'body', .0005, [(x, ry, bz + .014), (x - .001, ry - .009, bz + .017), (x - .001, ry - .004, bz + .0215 + bh * .02), (x - .001, ry + .012, bz + bh / 2 + .0012)], res=5, sides=1)
box('white', 'body', (.0125, .0070, .0052), (-.0099, ry + .0150, bz + bh / 2 + .0030), bevel=.0004)

# ---- Action camera on a printed wedge, tipped up
GP = Matrix.Translation((0, .0415, TOP + .0011)) @ Matrix.Rotation(math.radians(20), 4, 'X')
box('mount', 'body', (.0400, .0400, .0040), (0, .0415, TOP + .0030), bevel=.0010)
for s in (-1, 1): plate('mount', 'body', rounded([(.022, .0012), (.0615, .0012), (.0600, .0200), (.0550, .0220), (.0220, .0075)], .0025), [slot(.040, .0040, .053, .0095, .002)], .0030, 0, .0005, Matrix.Translation((s * .0325, 0, 0)) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, TOP), (0, 0, 0, 1))))
box('mount', 'body', (.0680, .0360, .0030), (0, 0, .0092), bevel=.0010, base=GP); g0 = .0107
box('dark', 'body', (.0615, .0330, .0440), (0, .0005, g0 + .0220), bevel=.0048, seg=5, base=GP); box('rubber', 'body', (.0630, .0215, .0385), (0, -.0025, g0 + .0220), bevel=.0040, seg=4, base=GP)
for k in range(9): box('rubber', 'body', (.0008, .0200, .0010), (.0313, -.0025, g0 + .0075 + k * .0036), bevel=.0003, seg=1, base=GP); box('rubber', 'body', (.0008, .0200, .0010), (-.0313, -.0025, g0 + .0075 + k * .0036), bevel=.0003, seg=1, base=GP)
box('dark', 'body', (.0255, .0070, .0255), (.0155, .0195, g0 + .0285), bevel=.0030, seg=4, base=GP); lathe('zinc', 'body', [(.0108, 0), (.0112, .0006), (.0108, .0010), (.0096, .0010)], (.0155, .0230, g0 + .0285), turnf, base=GP); lathe('glass', 'body', [(.0098, .0004), (.0080, .0013), (.0040, .0019), (0, .0021)], (.0155, .0230, g0 + .0285), turnf, base=GP)
box('glass', 'body', (.0235, .0012, .0235), (-.0140, .0169, g0 + .0265), bevel=.0015, seg=3, base=GP); box('red', 'body', (.0012, .0006, .0012), (.0265, .0170, g0 + .0065), bevel=0, base=GP); box('zinc', 'body', (.0110, .0120, .0010), (-.0150, 0, g0 + .0442), bevel=.0004, base=GP)

# ---- Antennas: a stub for video at the tail, two whips for control along the back arms
T = Matrix.Translation((0, -.0785, -.0045)) @ Matrix.Rotation(math.radians(38), 4, 'X'); box('mount', 'body', (.030, .010, .0165), (0, -.0745, -.0125), bevel=.0018, seg=3)
lathe('mount', 'body', [(0, -.004), (.0058, -.004), (.0062, .004), (.0045, .012), (.0032, .014)], (0, 0, 0), base=T, seg=24); lathe('zinc', 'body', [(.0031, .013), (.0031, .019), (.0026, .0195)], (0, 0, 0), base=T, seg=6); cyl('dark', 'body', .0018, .024, (0, 0, .030), base=T, seg=12)
lathe('dark', 'body', [(0, .038), (.0072, .0385), (.0084, .0405), (.0084, .0530), (.0072, .0552), (0, .0558)], (0, 0, 0), base=T, seg=32); lathe('mount', 'body', [(.0085, .0445), (.0087, .0450), (.0087, .0485), (.0085, .0490)], (0, 0, 0), base=T, seg=32)
for s in (-1, 1): wire('dark', 'body', .0009, [(s * .006, -.076, -.0130), (s * .016, -.0815, -.0100), (s * .030, -.0900, .0010), (s * .052, -.1010, .0230)], res=8, sides=2); wire('mount', 'body', .0017, [(s * .008, -.0785, -.0128), (s * .016, -.0815, -.0100), (s * .022, -.0850, -.0068)], res=4)

# ---- Join each group into one node and write it out
deps = bpy.context.evaluated_depsgraph_get(); done = []
for name, parts in groups.items():
    bm, mats = bmesh.new(), []; origin = Vector()
    if '_' in name: k = int(name[-1]); origin = Vector((A * (1, -1, 1, -1)[k], A * (1, 1, -1, -1)[k], 0 if name[0] == 'b' else ARM + .0025 + .0222))
    bpy.context.view_layer.update(); deps = bpy.context.evaluated_depsgraph_get()
    for o in parts:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(deps)); me.transform(Matrix.Translation(-origin) @ o.matrix_world); m = o.data.materials[0].name
        if m not in mats: mats.append(m)
        for p in me.polygons: p.material_index = mats.index(m); p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(40 if m != 'blades' else 60)); bm.from_mesh(me); bpy.data.objects.remove(o)
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free(); o = bpy.data.objects.new(name, out); o.location = origin - Vector((0, 0, DROP)); scene.collection.objects.link(o); done.append(o)
    for m in mats: out.materials.append(mat(m))
    out.calc_loop_triangles(); print(f'{name}: {len(out.loop_triangles)} triangles, {mats}')
os.makedirs(os.path.dirname(OUT), exist_ok=True); bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_texcoords=False, export_tangents=False, export_animations=False, export_draco_mesh_compression_enable=False)
print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')

if '--' in sys.argv:
    from mathutils import Euler
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 24; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = 1100, 720
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
    s = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); s.data.energy = 3.5; s.data.angle = .02; s.rotation_euler = Euler((.7, .3, .5)); scene.collection.objects.link(s); bpy.ops.mesh.primitive_plane_add(size=4, location=(0, 0, -.0445))
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.lens = 60; cam.data.clip_start = .01; scene.collection.objects.link(cam); scene.camera = cam
    for i, p in enumerate(((.26, .36, .20), (-.30, -.30, .16))): cam.location = p; cam.rotation_euler = (Vector((0, 0, -.002)) - Vector(p)).to_track_quat('-Z', 'Y').to_euler(); scene.render.filepath = sys.argv[-1].replace('.png', f'-{i}.png'); bpy.ops.render.render(write_still=True)
