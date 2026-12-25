"""Builds our own vehicle parts from scratch into public/vehicles: the weapons that ride on the scanned truck, the APC's gun and the wheeled troop carrier.
   blender -b --factory-startup -P tools/build-vehicles.py [-- flak rockets mg carrier]
Units are metres in three.js axes: x right, y up, nose along -z, wheels on the ground at y 0. Nodes: bed (truck space), turret, gun inside it, muzzle, and `mark` for the white marks only our side carries.
Two materials: `paint` takes the game's painted-metal photo through UVs in metres; `kit` picks a plain colour from a small palette, see PAL.
Vertex colours carry what makes it look used: red is baked shade in corners, green is bare edges, blue is a slightly different tone for each plate."""
import bpy, bmesh, sys, os, math, random
from mathutils import Vector, Matrix, noise
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'public', 'vehicles'); PI = math.pi; TAU = 2 * PI
PAL = ['gun', 'steel', 'bag', 'wood', 'canvas', 'rubber', 'soot', 'brass', 'white', 'glass', 'red', 'shell', 'copper', 'amber']  # same order as PALETTE in src/vehicle-guns.ts
YUP = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1))); R = random.Random(4)
turn = lambda n, a0=0.0: [a0 + i / n * TAU for i in range(n)]

class Kit:
    """Collects bevelled pieces into one mesh."""
    def __init__(s, name, at=(0, 0, 0), parent=None):
        s.name, s.at, s.parent = name, at, parent; s.bm = bmesh.new(); s.uv = s.bm.loops.layers.uv.new('UVMap'); s.wear = s.bm.faces.layers.float.new('w'); s.tone = s.bm.faces.layers.float.new('t')
    def add(s, b, m, M=None, bev=0.005, seg=2, wear=0.0, angle=38, tone=None):
        if M is not None: b.transform(M)
        b.normal_update(); lay = b.faces.layers.float.new('w'); seg = seg if bev >= 0.01 else 1
        for f in b.faces: f[lay] = wear; f.smooth = True
        es = [e for e in b.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > math.radians(angle)] if bev else []
        if es:
            r = bmesh.ops.bevel(b, geom=es, offset=bev, segments=seg, profile=0.6, affect='EDGES', clamp_overlap=True)
            for f in r['faces']: f[lay] = 1.0; f.smooth = True
        b.normal_update(); tone, ox, oy = R.random() if tone is None else tone, R.random() * 2, R.random() * 2; me = {v: s.bm.verts.new(v.co) for v in b.verts}
        for f in b.faces:
            if f.calc_area() < 1e-9: continue
            try: g = s.bm.faces.new([me[v] for v in f.verts])
            except ValueError: continue
            g.smooth = True; g[s.wear] = f[lay]; g[s.tone] = tone; a = [abs(c) for c in f.normal]; g.material_index = 0 if m == 'paint' else 1
            for l in g.loops:
                c = l.vert.co
                if m != 'paint': l[s.uv].uv = ((PAL.index(m) + 0.5) / 16, 0.5)
                elif a[1] > a[0] and a[1] > a[2]: l[s.uv].uv = (c.x + ox, c.z + oy)
                elif a[0] > a[2]: l[s.uv].uv = (c.z + ox, c.y + oy)
                else: l[s.uv].uv = (c.x + ox, c.y + oy)
        b.free(); return s
    @staticmethod
    def M(x, y, z, rx=0, ry=0, rz=0): return Matrix.Translation((x, y, z)) @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X') @ Matrix.Rotation(rz, 4, 'Z')
    def box(s, m, w, h, d, x, y, z, rx=0, ry=0, rz=0, bev=0.006, cut=0):
        b = bmesh.new(); bmesh.ops.create_cube(b, size=1); b.transform(Matrix.Diagonal((w, h, d, 1)))
        if cut:  # finer mesh on big plates, so baked shade has somewhere to go
            for ax, L in enumerate((w, h, d)):
                n = int(L / cut)
                for i in range(1, n): co = [0, 0, 0]; no = [0, 0, 0]; co[ax] = -L / 2 + i * L / n; no[ax] = 1; bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], plane_co=co, plane_no=no)
        return s.add(b, m, s.M(x, y, z, rx, ry, rz), min(bev, min(w, h, d) * 0.3))
    def lathe(s, m, pts, x, y, z, axis='z', seg=20, bev=0.0, wear=0.0, rx=0, ry=0, rz=0, closed=False, tone=None):
        """pts are (radius, distance along the axis). closed joins last to first, for pipes with a wall."""
        b = bmesh.new(); rows = [[b.verts.new((0, 0, d))] if r < 1e-6 else [b.verts.new((math.cos(a) * r, math.sin(a) * r, d)) for a in turn(seg)] for r, d in pts]
        for A, B in list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else []):
            for i in range(seg):
                j = (i + 1) % seg; u = list(dict.fromkeys([A[i % len(A)], A[j % len(A)], B[j % len(B)], B[i % len(B)]]))
                if len(u) > 2: b.faces.new(u)
        bmesh.ops.recalc_face_normals(b, faces=b.faces); T = {'z': Matrix(), 'y': Matrix.Rotation(-PI / 2, 4, 'X'), 'x': Matrix.Rotation(PI / 2, 4, 'Y')}[axis]
        return s.add(b, m, s.M(x, y, z, rx, ry, rz) @ T, bev, 1, wear, 50, tone)
    def cyl(s, m, r, L, x, y, z, axis='y', seg=20, r2=None, bev=0.003, **k):
        r2 = r if r2 is None else r2; return s.lathe(m, [(0, -L / 2), (r, -L / 2), (r2, L / 2), (0, L / 2)], x, y, z, axis, seg, min(bev, r * 0.3, L * 0.3), **k)
    def pipe(s, m, r, wall, L, x, y, z, axis='z', seg=20, bev=0.0, **k): return s.lathe(m, [(r, -L / 2), (r, L / 2), (r - wall, L / 2), (r - wall, -L / 2)], x, y, z, axis, seg, bev, closed=True, **k)
    def ring(s, m, r, t, x, y, z, axis='z', seg=24, n=8, **k): return s.lathe(m, [(r + math.cos(a) * t, math.sin(a) * t) for a in turn(n)], x, y, z, axis, seg, 0, closed=True, **k)
    def prof(s, m, pts, w, x=0, y=0, z=0, bev=0.006, rx=0, ry=0, rz=0):
        """Side outline in (z, y), w thick across x."""
        b = bmesh.new(); A, B = ([b.verts.new((q * w / 2, v, u)) for u, v in pts] for q in (-1, 1)); b.faces.new(A); b.faces.new(B[::-1])
        for i in range(len(pts)): j = (i + 1) % len(pts); b.faces.new((A[i], B[i], B[j], A[j]))
        bmesh.ops.recalc_face_normals(b, faces=b.faces); return s.add(b, m, s.M(x, y, z, rx, ry, rz), min(bev, w * 0.35))
    def plate(s, m, pts, t, bev=0.003, cut=0, tone=None):
        """Flat plate through points in space, t thick to the outside of their winding."""
        b = bmesh.new(); V = [Vector(p) for p in pts]; n = (V[1] - V[0]).cross(V[2] - V[0]).normalized() * t; A = [b.verts.new(p) for p in V]; B = [b.verts.new(p + n) for p in V]; b.faces.new(A[::-1]); b.faces.new(B)
        for i in range(len(V)): j = (i + 1) % len(V); b.faces.new((A[i], A[j], B[j], B[i]))
        bmesh.ops.recalc_face_normals(b, faces=b.faces)
        if cut:  # finer mesh, so the shade baked in where plates meet stays near the seam
            for ax in range(3):
                lo, hi = (f(v.co[ax] for v in b.verts) for f in (min, max)); c = math.ceil(lo / cut) * cut
                while c < hi:
                    no = [0, 0, 0]; no[ax] = 1; co = [0, 0, 0]; co[ax] = c; c += cut
                    if c - cut - lo > 0.03 and hi - c + cut > 0.03: bmesh.ops.bisect_plane(b, geom=b.verts[:] + b.edges[:] + b.faces[:], dist=0.004, plane_co=co, plane_no=no)
        return s.add(b, m, None, bev, tone=tone)
    def sheet(s, m, grid, t, bev=0.0, wear=0.0):
        """Bent sheet from rows of points, t thick."""
        b = bmesh.new(); V = [[b.verts.new(p) for p in r] for r in grid]; [b.faces.new((A[i], A[i + 1], B[i + 1], B[i])) for A, B in zip(V, V[1:]) for i in range(len(A) - 1)]
        bmesh.ops.recalc_face_normals(b, faces=b.faces); bmesh.ops.solidify(b, geom=b.faces[:], thickness=t); bmesh.ops.recalc_face_normals(b, faces=b.faces); return s.add(b, m, None, bev, wear=wear)
    def tube(s, m, r, pts, n=8, fine=4, bend=0.05):
        """Bent rod through the points, with rounded corners."""
        P = [Vector(p) for p in pts]; Q = [P[0]]
        for a, c, e in zip(P, P[1:], P[2:]):
            u, w = (c + (q - c).normalized() * min(bend, (q - c).length * 0.45) for q in (a, e)); Q += [u.lerp(c, i / fine).lerp(c.lerp(w, i / fine), i / fine) for i in range(fine + 1)]
        Q.append(P[-1]); b = bmesh.new(); up = Vector((0.13, 0.97, 0.21)); prev = None; rows = []
        for i, q in enumerate(Q):
            d = (Q[min(i + 1, len(Q) - 1)] - Q[max(i - 1, 0)]).normalized(); u = up if prev is None else prev; u = u - d * u.dot(d)
            if u.length < 0.05: u = Vector((1, 0, 0)) - d * d.x
            prev = u = u.normalized(); w = d.cross(u); rows.append([b.verts.new(q + (u * math.cos(a) + w * math.sin(a)) * r) for a in turn(n)])
        for A, B in zip(rows, rows[1:]): [b.faces.new((A[k], A[(k + 1) % n], B[(k + 1) % n], B[k])) for k in range(n)]
        b.faces.new(rows[0][::-1]); b.faces.new(rows[-1]); bmesh.ops.recalc_face_normals(b, faces=b.faces); return s.add(b, m, None, 0)
    def bolts(s, pts, r=0.011, h=0.01, axis='y', m='paint'):
        for x, y, z in pts: s.lathe(m, [(r, -h / 2), (r, h / 2), (0, h / 2)], x, y, z, axis, 6, 0, wear=0.55); 
    def bag(s, x, y, z, ry=0, rx=0, rz=0, k=1.0):
        """Filled sandbag resting on y: pillow shape, flat underneath, a sewn end and creases."""
        b = bmesh.new(); seed = Vector((R.random() * 50, R.random() * 50, 0)); q = lambda v, e: math.copysign(abs(v) ** e, v)
        bmesh.ops.create_cube(b, size=2); bmesh.ops.subdivide_edges(b, edges=b.edges[:], cuts=3, use_grid_fill=True)
        for v in b.verts:
            d = v.co.normalized(); t = d.x; p = Vector((q(d.x, 0.62) * 0.255, q(d.y, 0.8) * 0.084, q(d.z, 0.7) * 0.155)); p *= 1 + noise.noise(p * 9 + seed) * 0.09 + noise.noise(p * 24 + seed) * 0.05 * (0.4 + abs(t))
            if t > 0.86: p.y *= 0.45; p.x += 0.012
            p.y = max(p.y, -0.066) + 0.066; v.co = p * k
        return s.add(b, 'bag', s.M(x, y, z, rx, ry, rz), 0)
    def ammo(s, x, y, z, w, h, d, ry=0, m='paint'):
        """Pressed steel ammunition box: ribs, lid, latch."""
        T = lambda a, u, c: (x + a * math.cos(ry) + c * math.sin(ry), y + u, z + c * math.cos(ry) - a * math.sin(ry)); s.box(m, w, h, d, *T(0, h / 2, 0), ry=ry, bev=0.01); s.box(m, w + 0.014, 0.035, d + 0.014, *T(0, h - 0.012, 0), ry=ry, bev=0.006)
        for f in (-0.28, 0.28): s.box(m, w + 0.012, h * 0.8, 0.022, *T(0, h * 0.44, d * f), ry=ry, bev=0.004)
        s.box('steel', 0.012, 0.06, 0.035, *T(w / 2 + 0.006, h - 0.04, 0), ry=ry, bev=0.002)
    def wheel(s, m, r, x, y, z, sx, spokes=0):
        """Hand wheel facing along z"""
        s.ring(m, r, r * 0.09, x, y, z, seg=20, n=6); s.cyl(m, r * 0.26, 0.035, x, y, z, 'z', 12); [s.tube(m, 0.007, [(x, y, z), (x + math.cos(a) * r, y + math.sin(a) * r, z)], 6) for a in turn(3, 0.4)]
        s.lathe('wood', [(0, 0), (0.013, 0), (0.017, 0.035), (0.013, 0.08), (0, 0.082)], x + sx * r * 0.7, y + r * 0.7, z + 0.005, seg=9)
    def done(s):
        me = bpy.data.meshes.new(s.name); s.bm.transform(YUP); bmesh.ops.triangulate(s.bm, faces=[f for f in s.bm.faces if len(f.verts) > 4]); s.bm.normal_update()
        for n in ('paint', 'kit'): me.materials.append(mat(n))
        W = [f[s.wear] for f in s.bm.faces]; T = [f[s.tone] for f in s.bm.faces]; s.bm.to_mesh(me); s.bm.free(); o = bpy.data.objects.new(s.name, me); bpy.context.scene.collection.objects.link(o); o.location = YUP @ Vector(s.at)
        if s.parent: o.parent = s.parent
        m = o.modifiers.new('n', 'WEIGHTED_NORMAL'); m.weight = 60; bpy.context.view_layer.objects.active = o; o.select_set(True); bpy.ops.object.modifier_apply(modifier='n'); o.select_set(False); LOOKS[o.name] = (W, T); return o
LOOKS = {}
def mat(n):
    m = bpy.data.materials.get(n)
    if not m: m = bpy.data.materials.new(n); m.use_nodes = True
    return m
def empty(name, at, parent): e = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(e); e.location = YUP @ Vector(at); e.parent = parent; return e
def start(): bpy.ops.wm.read_factory_settings(use_empty=True); R.seed(4); LOOKS.clear()
def finish(name, blocks=(), post=None):
    """Bakes shade into the vertex colours and exports. Blocks (w, h, d, x, y, z) stand in for the truck while baking."""
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 64; sc.world = bpy.data.worlds.new('w'); sc.world.light_settings.distance = 0.6
    for w, h, d, x, y, z in blocks: bpy.ops.mesh.primitive_cube_add(size=1); o = bpy.context.object; o.scale = (w, d, h); o.location = YUP @ Vector((x, y, z)); o.name = '_block'
    n = 0
    for o in [o for o in sc.objects if o.name in LOOKS]:
        me = o.data; a = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER'); me.color_attributes.active_color = a; bpy.ops.object.select_all(action='DESELECT'); o.select_set(True); bpy.context.view_layer.objects.active = o; bpy.ops.object.bake(type='AO', target='VERTEX_COLORS'); a = me.color_attributes['Col']; W, T = LOOKS[o.name]
        # one shade per corner point, so neighbouring faces agree and the mesh stays small
        sums = {}
        for l in me.loops: q = sums.setdefault(l.vertex_index, [0, 0]); q[0] += a.data[l.index].color[0]; q[1] += 1
        for f in me.polygons:
            for l in f.loop_indices: q = sums[me.loops[l].vertex_index]; a.data[l].color = (round(q[0] / q[1] * 32) / 32, W[f.index], round(T[f.index] * 16) / 16, 1)
        n += sum(len(f.vertices) - 2 for f in me.polygons)
    if post: post(); bpy.context.view_layer.update()
    bpy.ops.object.select_all(action='DESELECT'); [o.select_set(not o.name.startswith('_')) for o in sc.objects]
    p = os.path.abspath(os.path.join(OUT, name + '.glb')); bpy.ops.export_scene.gltf(filepath=p, export_format='GLB', use_selection=True, export_yup=True, export_animations=False, export_extras=False, export_vertex_color='ACTIVE', export_materials='EXPORT', export_tangents=False)
    print('BUILT', name, n, 'tris', os.path.getsize(p) // 1000, 'kB')

# ---- Twin 23 mm autocannon on the flat bed, whose floor is at y 1.49 ----
def flak():
    start(); F = 1.49; b = Kit('bed')
    for s in (-1, 1):  # welded I-beams under a chequered plate
        for w, h, y in ((0.13, 0.016, 0.008), (0.012, 0.25, 0.14), (0.13, 0.016, 0.27)): b.box('paint', w, h, 1.86, s * 0.66, F + y, 1.9, bev=0.003); b.box('paint', 1.2, h, w, 0, F + y, 1.9 + s * 0.78, bev=0.003)
        for i in range(4): b.box('paint', 0.05, 0.24, 0.01, s * 0.69, F + 0.14, 1.25 + i * 0.43, bev=0.002)
        for z in (1.02, 2.78): b.box('paint', 0.2, 0.014, 0.12, s * 0.78, F + 0.007, z, bev=0.003); b.bolts([(s * 0.82, F + 0.02, z)], 0.016, 0.014, m='steel')
    b.box('paint', 1.62, 0.022, 1.9, 0, F + 0.29, 1.9, bev=0.004, cut=0.3); b.bolts([(q * 0.75, F + 0.306, 1.03 + i * 0.29) for q in (-1, 1) for i in range(7)], 0.013, 0.012)
    [b.box('paint', 0.07, 0.004, 0.012, -0.72 + i * 0.18, F + 0.302, 1.05 + j * 0.19, ry=0.785 if (i + j) % 2 else -0.785, bev=0) for i in range(9) for j in range(10)]; u = R.uniform
    for s in (-1, 1):
        for r in range(6): [b.bag(s * (1.24 - r * 0.012 + u(-.015, .015)), F + r * 0.122, 0.62 + (i + (r % 2) * 0.5) * 0.49 + u(-.02, .02), PI / 2 + u(-.09, .09), u(-.03, .03), u(-.05, .05)) for i in range(6 if r % 2 == 0 else 5)]
    for r in range(7): [b.bag(-0.98 + (i + (r % 2) * 0.5) * 0.49 + u(-.02, .02), F + r * 0.122, 0.16 + u(-.015, .015), u(-.09, .09), u(-.03, .03), u(-.05, .05)) for i in range(5 if r % 2 == 0 else 4)]
    for i in range(34):  # spent cases underfoot
        x, z = u(-0.98, 0.98), u(0.42, 3.5); b.lathe('brass', [(0, -0.075), (0.017, -0.075), (0.017, 0.045), (0.0125, 0.06), (0.0125, 0.075), (0, 0.06)], x, F + (0.32 if abs(x) < 0.78 and 0.98 < z < 2.82 else 0.02), z, seg=8, ry=u(0, 6.3))
    b.ammo(-0.98, F, 3.4, 0.3, 0.36, 0.42, 1.62); b.ammo(0.98, F, 3.4, 0.3, 0.36, 0.42, 1.5); b.ammo(0.45, F, 3.42, 0.3, 0.36, 0.42, 1.58)
    b.done(); t = Kit('turret', (0, F + 0.301, 1.9))
    t.lathe('paint', [(0.42, 0), (0.62, 0), (0.62, 0.03), (0.575, 0.05), (0.575, 0.085), (0.42, 0.085)], 0, 0, 0, 'y', 40, 0.004, closed=True); t.lathe('steel', [(0.40, 0.088), (0.555, 0.088), (0.555, 0.112), (0.40, 0.112)], 0, 0, 0, 'y', 40, 0.002, closed=True); t.bolts([(math.cos(a) * 0.598, 0.045, math.sin(a) * 0.598) for a in turn(18)], 0.012, 0.018, m='steel')
    t.prof('paint', [(-0.52, 0.115), (0.52, 0.115), (0.52, 0.17), (0.4, 0.215), (-0.4, 0.215), (-0.52, 0.17)], 0.6, bev=0.01); t.box('paint', 0.18, 0.07, 1.42, 0, 0.18, 0.12, bev=0.01)
    for s in (-1, 1):
        # Cheek plate with welded edges, stiffeners, a bearing and its cap bolts
        P = [(-0.4, 0.18), (0.42, 0.18), (0.2, 0.84), (0.13, 0.96), (-0.13, 0.96), (-0.19, 0.84)]; t.prof('paint', P, 0.03, s * 0.31, bev=0.005); [t.tube('paint', 0.012, [(s * 0.328, p[1], p[0]), (s * 0.328, q[1], q[0])], 6) for p, q in zip(P, P[1:] + P[:1])]
        t.box('paint', 0.02, 0.5, 0.05, s * 0.334, 0.48, 0.02, bev=0.004); t.box('paint', 0.02, 0.04, 0.42, s * 0.334, 0.44, 0.02, bev=0.004); q = 0 if s > 0 else PI
        t.lathe('paint', [(0, 0), (0.1, 0), (0.1, 0.03), (0.075, 0.05), (0.075, 0.075), (0.045, 0.085), (0, 0.085)], s * 0.326, 0.86, 0, 'x', 24, 0.003, ry=q); t.bolts([(s * 0.364, 0.86 + math.cos(a) * 0.087, math.sin(a) * 0.087) for a in turn(6)], 0.009, 0.014, 'x', 'steel')
        # Pressed steel seat on a sprung bar, pads, back rest and foot rails
        X = s * 0.54; t.tube('paint', 0.021, [(s * 0.28, 0.2, 0.44), (s * 0.4, 0.2, 0.6), (X, 0.27, 0.74), (X, 0.45, 0.8)]); N = 10
        def pan(i, j): a, c = i / N * 2 - 1, j / N * 2 - 1; px, pz = a * math.sqrt(1 - 0.5 * c * c) * 0.19, c * math.sqrt(1 - 0.5 * a * a) * 0.17; return (X + px, 0.46 + 0.055 * (px / 0.19) ** 2 + 0.06 * max(0, pz / 0.17) ** 2, 0.8 + pz)
        t.sheet('paint', [[pan(i, j) for j in range(N + 1)] for i in range(N + 1)], 0.01, wear=0.25); t.box('canvas', 0.3, 0.035, 0.25, X, 0.49, 0.78, bev=0.016)
        t.tube('paint', 0.012, [(X - 0.12, 0.46, 0.94), (X - 0.13, 0.62, 1.0), (X - 0.12, 0.84, 1.03), (X + 0.12, 0.84, 1.03), (X + 0.13, 0.62, 1.0), (X + 0.12, 0.46, 0.94)]); t.box('canvas', 0.26, 0.17, 0.035, X, 0.73, 1.0, rx=0.13, bev=0.016)
        t.tube('paint', 0.016, [(s * 0.3, 0.19, 0.36), (s * 0.7, 0.13, 0.3), (s * 0.72, 0.13, -0.08), (s * 0.32, 0.19, -0.14)]); [t.box('paint', 0.36, 0.008, 0.03, s * 0.53, 0.146, z, bev=0) for z in (0.02, 0.1, 0.18)]
        t.box('paint', 0.13, 0.15, 0.2, s * 0.4, 0.64, 0.22, bev=0.014); t.cyl('steel', 0.016, 0.2, s * 0.46, 0.66, 0.39, 'z', 10); t.wheel('steel', 0.105, s * 0.46, 0.66, 0.47, s)
        # Ammunition box on its bracket, and the belt curving over into the feed
        t.ammo(s * 0.635, 0.56, -0.05, 0.23, 0.38, 0.56); t.box('paint', 0.32, 0.03, 0.5, s * 0.52, 0.545, -0.05, bev=0.006); t.box('paint', 0.05, 0.26, 0.04, s * 0.42, 0.42, -0.05, rz=-s * 0.6, bev=0.006); t.tube('steel', 0.008, [(s * 0.752, 0.74, -0.13), (s * 0.79, 0.74, -0.12), (s * 0.79, 0.74, 0.02), (s * 0.752, 0.74, 0.03)], 7, bend=0.015)
        for a in [0.1 + i / 8 * 2.45 for i in range(9)]: x, y = s * (0.415 + math.cos(a) * 0.17), 0.93 + math.sin(a) * 0.115; t.lathe('brass', [(0, -0.09), (0.0165, -0.09), (0.0165, 0.02), (0.012, 0.035), (0.0115, 0.08), (0, 0.125)], x, y, -0.05, seg=8, rx=PI); t.box('steel', 0.03, 0.012, 0.05, x, y, -0.02, rz=s * a, bev=0.002)
        # Splinter shield: two bent plates and their stays
        for w, x, z, ry in ((0.4, 0.42, -0.56, 0.0), (0.36, 0.775, -0.49, 0.42)): t.box('paint', w, 0.82, 0.012, s * x, 0.68, z, rx=0.12, ry=-s * ry, bev=0.003, cut=0.2)
        t.bolts([(s * x, y, -0.568 + (y - 0.68) * 0.12) for x in (0.27, 0.42, 0.57) for y in (0.34, 1.02)], 0.012, 0.016, 'z', 'steel'); t.tube('paint', 0.015, [(s * 0.33, 0.36, -0.3), (s * 0.42, 0.42, -0.44), (s * 0.45, 0.48, -0.57)], 7); t.tube('paint', 0.015, [(s * 0.33, 0.78, -0.12), (s * 0.46, 0.84, -0.36), (s * 0.48, 0.9, -0.52)], 7)
    # Sight at the left gunner's eye
    t.tube('paint', 0.017, [(-0.31, 0.9, 0.12), (-0.44, 0.98, 0.22), (-0.44, 1.12, 0.22)]); t.box('paint', 0.12, 0.13, 0.2, -0.44, 1.19, 0.18, bev=0.014); t.lathe('gun', [(0.026, 0), (0.03, 0), (0.034, 0.05), (0.04, 0.085), (0.034, 0.085), (0.026, 0.04)], -0.44, 1.19, 0.28, seg=16, closed=True); t.cyl('glass', 0.027, 0.01, -0.44, 1.19, 0.3, 'z', 16); t.box('glass', 0.085, 0.085, 0.006, -0.44, 1.2, 0.077, bev=0); t.tube('gun', 0.006, [(-0.44, 1.26, 0.14), (-0.44, 1.31, 0.1), (-0.44, 1.31, -0.24)], 6)
    [t.ring('gun', r, 0.0032, -0.44, 1.31, -0.24, seg=20, n=5) for r in (0.025, 0.06)]; [t.tube('gun', 0.0025, [(-0.44 - x, 1.31 - y, -0.24), (-0.44 + x, 1.31 + y, -0.24)], 4) for x, y in ((0.06, 0), (0, 0.06))]
    to = t.done(); g = Kit('gun', (0, 0.86, 0), to); g.box('paint', 0.5, 0.06, 0.42, 0, -0.1, 0.04, bev=0.012); g.cyl('steel', 0.036, 0.62, 0, 0, 0, 'x', 18); g.box('paint', 0.07, 0.07, 0.62, 0, -0.06, -0.36, bev=0.01); g.box('paint', 0.42, 0.06, 0.05, 0, -0.035, -0.64, bev=0.01); g.box('paint', 0.4, 0.02, 0.1, 0, 0.13, 0.1, bev=0.005)
    for s in (-1, 1):
        x, y = s * 0.145, 0.01; g.prof('gun', [(-0.28, -0.07), (0.56, -0.07), (0.6, -0.045), (0.6, 0.06), (0.5, 0.085), (-0.22, 0.085), (-0.28, 0.05)], 0.112, x, y, 0, bev=0.009); g.prof('gun', [(-0.15, 0.08), (0.42, 0.08), (0.38, 0.115), (-0.1, 0.115)], 0.085, x, y, 0, bev=0.007); g.box('gun', 0.13, 0.075, 0.18, x, y + 0.02, -0.04, bev=0.008); g.box('steel', 0.014, 0.022, 0.34, x + s * 0.058, y + 0.01, 0.32, bev=0.003); g.tube('steel', 0.009, [(x + s * 0.06, y + 0.01, 0.4), (x + s * 0.1, y + 0.01, 0.4), (x + s * 0.1, y - 0.04, 0.41)], 7, bend=0.015)
        [g.box('gun', 0.12, 0.105, 0.01, x, y, 0.24 + i * 0.055, bev=0.002) for i in range(5)]; g.lathe('gun', [(0, 0), (0.042, 0), (0.046, 0.02), (0.046, 0.05), (0.034, 0.06), (0.034, 0.16), (0.026, 0.175), (0, 0.175)], x, y, 0.59, seg=18, bev=0.002); g.bolts([(x + q * 0.04, y + 0.088, z) for q in (-1, 1) for z in (-0.18, 0.46)], 0.007, 0.012, m='steel')
        # Barrel: recoil spring, clamp collars, long taper, carrying handle, flared flash hider you can see into
        g.lathe('gun', [(0, 0), (0.05, 0), (0.054, 0.012), (0.054, 0.05), (0.042, 0.06), (0.036, 0.4), (0.044, 0.405), (0.046, 0.43), (0.044, 0.455), (0.0345, 0.465), (0.0325, 0.78), (0.039, 0.785), (0.039, 0.82), (0.032, 0.83), (0.0265, 1.74), (0.032, 1.745), (0.034, 1.775), (0.034, 1.8), (0.029, 1.81)], x, y, -0.27, seg=18, rx=PI); [g.ring('steel', 0.0445, 0.0052, x, y, -0.345 - i * 0.0185, seg=14, n=5) for i in range(17)]
        g.lathe('gun', [(0.029, 0), (0.033, 0.01), (0.036, 0.06), (0.056, 0.19), (0.057, 0.215), (0.052, 0.217), (0.03, 0.06), (0.0125, 0.045), (0.0125, 0.0)], x, y, -2.07, seg=20, rx=PI, closed=True, wear=0.15); g.cyl('soot', 0.0125, 0.01, x, y, -2.09, 'z', 10, bev=0); [g.box('soot', 0.007, 0.003, 0.05, x + math.sin(a) * 0.046, y + math.cos(a) * 0.046, -2.2, rz=-a, rx=0, bev=0) for a in turn(8)]
        g.tube('gun', 0.009, [(x, y + 0.03, -1.0), (x, y + 0.1, -1.02), (x, y + 0.11, -1.15), (x, y + 0.03, -1.17)], 7); g.lathe('wood', [(0, 0), (0.015, 0.003), (0.017, 0.05), (0.015, 0.095), (0, 0.1)], x, y + 0.106, -1.135, seg=10)
    go = g.done(); empty('muzzle', (0, 0.01, -2.3), go); k = Kit('mark', (0, 0, 0), to); [k.box('white', 0.24, 0.24, 0.003, s * 0.42, 0.74, -0.5615, rx=0.12, bev=0) for s in (-1, 1)]; k.done()
    finish('flak', [(3.0, 0.1, 3.9, 0, F - 0.05, 1.83), (0.08, 0.7, 3.8, 1.45, F + 0.3, 1.83), (0.08, 0.7, 3.8, -1.45, F + 0.3, 1.83)])

# ---- 40 launch tubes, four rows of ten ----
def rockets():
    start(); b = Kit('bed'); b.box('paint', 2.36, 0.05, 3.7, 0, 1.31, 1.85, bev=0.008, cut=0.3)
    for s in (-1, 1):
        for w, h, y in ((0.1, 0.014, 1.12), (0.012, 0.16, 1.2), (0.1, 0.014, 1.28)): b.box('gun', w, h, 3.7, s * 0.42, y, 1.85, bev=0.003)
        b.prof('paint', [(0, 1.23), (3.7, 1.23), (3.7, 1.335), (0, 1.335)], 0.035, s * 1.19, bev=0.008); b.bolts([(s * 1.212, 1.285, 0.12 + i * 0.29) for i in range(13)], 0.011, 0.01, 'x')
        # Rolled edge guard over the rear wheels, rubber flaps, lockers beside the launcher
        b.box('paint', 0.26, 0.02, 3.1, s * 1.31, 1.27, 2.0, bev=0.005, cut=0.4); b.prof('paint', [(0.45, 1.27), (0.45, 1.19), (3.55, 1.19), (3.55, 1.27)], 0.012, s * 1.435, bev=0.003); b.tube('paint', 0.009, [(s * 1.436, 1.19, 0.45), (s * 1.436, 1.19, 3.55)], 6); b.box('rubber', 0.46, 0.5, 0.012, s * 1.2, 1.0, 3.56, rx=-0.05, bev=0.002); b.box('steel', 0.46, 0.05, 0.02, s * 1.2, 1.24, 3.565, bev=0.003)
        b.box('paint', 0.42, 0.34, 1.0, s * 0.965, 1.505, 0.68, bev=0.014, cut=0.25); b.box('paint', 0.445, 0.022, 1.03, s * 0.965, 1.685, 0.68, bev=0.006); b.prof('paint', [(0.24, 1.38), (1.12, 1.38), (1.12, 1.62), (0.24, 1.62)], 0.014, s * 1.18, bev=0.005); [b.box('steel', 0.022, 0.07, 0.04, s * 1.19, 1.655, z, bev=0.003) for z in (0.38, 0.98)]; b.tube('steel', 0.008, [(s * 1.185, 1.5, 0.6), (s * 1.22, 1.5, 0.61), (s * 1.22, 1.5, 0.75), (s * 1.185, 1.5, 0.76)], 6, bend=0.015)
        b.tube('steel', 0.014, [(s * 0.62, 1.29, 3.71), (s * 0.62, 1.05, 3.76), (s * 0.62, 0.72, 3.76), (s * 1.02, 0.72, 3.76), (s * 1.02, 1.05, 3.76), (s * 1.02, 1.29, 3.71)]); b.box('steel', 0.4, 0.02, 0.1, s * 0.82, 0.98, 3.76, bev=0.004); b.box('paint', 0.3, 0.12, 0.05, s * 0.3, 1.2, 3.72, bev=0.012); b.cyl('red', 0.038, 0.02, s * 0.36, 1.2, 3.75, 'z', 14); b.cyl('amber', 0.03, 0.02, s * 0.25, 1.2, 3.75, 'z', 14)
    [b.box('steel', 0.075, 0.004, 0.011, (i - 9) * 0.115, 1.337, 1.02 + j * 0.115, ry=0.785 if (i + j) % 2 else -0.785, bev=0) for i in range(19) for j in range(4)]; b.prof('paint', [(1.55, 1.335), (3.2, 1.335), (3.05, 1.47), (1.7, 1.47)], 1.42, bev=0.014)
    # Blast plate behind the cab: ribs, tube frame and stays
    b.box('paint', 2.16, 1.14, 0.014, 0, 1.9, 0.05, bev=0.003, cut=0.22); [b.prof('paint', [(0.055, 1.36), (0.115, 1.36), (0.085, 2.44), (0.055, 2.44)], 0.045, x, bev=0.006) for x in (-0.8, -0.27, 0.27, 0.8)]; b.tube('paint', 0.02, [(-1.08, 1.35, 0.05), (-1.08, 2.48, 0.05), (1.08, 2.48, 0.05), (1.08, 1.35, 0.05)]); [b.tube('paint', 0.018, [(s * 0.98, 2.2, 0.08), (s * 0.98, 1.7, 0.42)], 7) for s in (-1, 1)]
    b.done(); t = Kit('turret', (0, 1.47, 2.36)); t.lathe('paint', [(0.4, 0), (0.66, 0), (0.66, 0.035), (0.61, 0.055), (0.61, 0.1), (0.4, 0.1)], 0, 0, 0, 'y', 44, 0.004, closed=True); t.lathe('steel', [(0.4, 0.103), (0.585, 0.103), (0.585, 0.13), (0.4, 0.13)], 0, 0, 0, 'y', 44, 0.002, closed=True); t.bolts([(math.cos(a) * 0.637, 0.045, math.sin(a) * 0.637) for a in turn(22)], 0.012, 0.018, m='steel'); t.box('paint', 1.2, 0.09, 1.36, 0, 0.175, 0.1, bev=0.012)
    for s in (-1, 1):
        t.prof('paint', [(-0.56, 0.2), (0.88, 0.2), (0.86, 0.52), (0.78, 0.655), (0.62, 0.655), (0.36, 0.42), (-0.56, 0.3)], 0.05, s * 0.52, bev=0.008); t.tube('paint', 0.012, [(s * 0.55, 0.31, -0.54), (s * 0.55, 0.43, 0.35), (s * 0.55, 0.65, 0.61)], 6); t.lathe('paint', [(0, 0), (0.1, 0), (0.1, 0.03), (0.06, 0.055), (0, 0.055)], s * 0.545, 0.56, 0.7, 'x', 22, 0.003, ry=0 if s > 0 else PI); t.bolts([(s * 0.58, 0.56 + math.cos(a) * 0.08, 0.7 + math.sin(a) * 0.08) for a in turn(6)], 0.009, 0.012, 'x', 'steel')
        t.lathe('paint', [(0, 0), (0.06, 0), (0.066, 0.02), (0.066, 0.8), (0.055, 0.83), (0, 0.83)], s * 0.3, 0.3, -0.5, seg=20, bev=0.002); t.cyl('steel', 0.034, 0.3, s * 0.3, 0.3, -0.62, 'z', 14); [t.ring('paint', 0.068, 0.007, s * 0.3, 0.3, z, seg=18, n=5) for z in (-0.4, 0.0, 0.25)]
    # Layer's station: gearbox, two hand wheels, panoramic sight, step
    t.box('paint', 0.28, 0.4, 0.34, -0.72, 0.41, 0.34, bev=0.018); t.box('paint', 0.2, 0.26, 0.02, -0.72, 0.42, 0.52, bev=0.006); t.cyl('steel', 0.015, 0.1, -0.7, 0.36, 0.56, 'z', 10); t.wheel('steel', 0.1, -0.7, 0.36, 0.6, -1); t.cyl('steel', 0.015, 0.14, -0.9, 0.46, 0.34, 'x', 10); t.ring('steel', 0.125, 0.0105, -0.95, 0.46, 0.34, 'x', 20, 6); [t.tube('steel', 0.007, [(-0.95, 0.46, 0.34), (-0.95, 0.46 + math.cos(a) * 0.12, 0.34 + math.sin(a) * 0.12)], 6) for a in turn(4, 0.3)]
    t.tube('gun', 0.022, [(-0.8, 0.6, 0.3), (-0.8, 0.86, 0.3)], 10); t.box('gun', 0.09, 0.13, 0.12, -0.8, 0.9, 0.3, bev=0.012); t.cyl('glass', 0.024, 0.02, -0.8, 0.92, 0.37, 'z', 14); t.box('steel', 0.3, 0.018, 0.42, -1.0, 0.05, 0.42, bev=0.004); [t.tube('paint', 0.012, [(-0.6, 0.17, z), (-0.86, 0.08, z), (-1.12, 0.05, z)], 6) for z in (0.24, 0.6)]
    to = t.done(); g = Kit('gun', (0, 0.56, 0.7), to); X, Y, y0, Z, L = 0.151, 0.158, 0.175, -0.95, 3.0; f, e = Z - L / 2, Z + L / 2
    for n in range(40):
        r, c = divmod(n, 10); x, y = (c - 4.5) * X, y0 + r * Y; tone = 0.35 + 0.3 * R.random(); g.lathe('paint', [(0.0665, f + 0.035), (0.0665, Z), (0.0665, e - 0.035)], x, y, 0, seg=14, tone=tone); [g.pipe('paint', 0.0725, 0.0125, 0.04, x, y, z, seg=14, bev=0) for z in (f + 0.018, e - 0.018)]
        bo = bmesh.new(); A = [[bo.verts.new((math.cos(a) * 0.0605, math.sin(a) * 0.0605, z)) for a in turn(12)] for z in (f + 0.01, f + 0.4, e - 0.4, e - 0.01)]
        for P, Q in zip(A, A[1:]): [bo.faces.new((P[i], Q[i], Q[(i + 1) % 12], P[(i + 1) % 12])) for i in range(12)]
        g.add(bo, 'soot', g.M(x, y, 0), 0)  # sooty bore, facing inwards
        if n % 13 == 5: continue
        q = f + 0.035 + (n * 7 % 5) * 0.014; g.lathe('shell', [(0.018, 0.05), (0.0225, 0.06), (0.036, 0.15), (0.048, 0.26), (0.0565, 0.4), (0.0575, 0.46)], x, y, q, seg=10); g.lathe('steel', [(0, -0.075), (0.007, -0.075), (0.011, -0.03), (0.021, 0.02), (0.024, 0.062), (0, 0.063)], x, y, q, seg=7); g.lathe('copper', [(0.0245, 0.062), (0.0265, 0.062), (0.0285, 0.075), (0.027, 0.075)], x, y, q, seg=7, closed=True)
        z = e - 0.09 - (n * 5 % 3) * 0.01; g.lathe('steel', [(0.0585, -0.05), (0.0585, 0.0), (0.05, 0.004), (0.046, -0.012), (0, -0.012)], x, y, z, seg=12); [g.lathe('soot', [(0.0115, 0.004), (0.0, 0.0)], x + math.cos(a) * d, y + math.sin(a) * d, z - 0.01, seg=5) for a, d in [(a, 0.031) for a in turn(6)] + [(0, 0)]]
    W, H, my = 5 * X + 0.03, 4 * Y, y0 + 1.5 * Y
    def clamp(k, m, z, grow=0.0, d=0.08): [(k.box(m, 0.022 + grow, H + 0.05, d, s * W, my, z, bev=0.005), k.box(m, W * 2 + 0.022, 0.022 + grow, d, 0, my + s * (H / 2 + 0.014), z, bev=0.005)) for s in (-1, 1)]
    for z in (f + 0.3, Z - 0.35, Z + 0.45, e - 0.3): clamp(g, 'paint', z); [g.box('paint', W * 2, 0.014, 0.06, 0, y0 + (r - 0.5) * Y, z, bev=0.002) for r in (1, 2, 3)]; [g.box('paint', 0.009, H, 0.06, (c - 5) * X, my, z, bev=0) for c in range(1, 10)]; g.bolts([(s * (W - 0.06), my + H / 2 + 0.03, z) for s in (-1, 1)], 0.014, 0.02, m='steel')
    for s in (-1, 1):
        for w, h, y in ((0.09, 0.012, -0.045), (0.012, 0.13, 0.02), (0.09, 0.012, 0.085)): g.box('paint', w, h, 2.7, s * 0.4, y, Z + 0.2, bev=0.003)
        g.tube('paint', 0.018, [(s * (W + 0.03), y0 - 0.02, f + 0.12), (s * (W + 0.03), y0 - 0.02, e - 0.12)], 8); g.box('paint', 0.1, 0.17, 0.18, s * 0.46, 0.0, 0.0, bev=0.012); g.cyl('steel', 0.05, 0.14, s * 0.46, 0, 0, 'x', 18)
    [g.box('paint', 0.86, 0.08, 0.07, 0, 0.02, z, bev=0.006) for z in (-0.35, -1.1, -1.95)]; g.prof('steel', [(-0.66, -0.03), (-0.2, -0.03), (-0.22, -0.16), (-0.34, -0.25), (-0.5, -0.25), (-0.62, -0.16)], 0.03, bev=0.004); g.box('paint', 0.1, 0.24, 0.34, W + 0.075, my, Z + 0.95, bev=0.016); g.tube('rubber', 0.013, [(W + 0.075, my - 0.1, Z + 0.95), (W + 0.07, y0 - 0.1, Z + 0.9), (0.45, -0.07, Z + 0.7), (0.4, -0.09, -0.05)], 7)
    [g.tube('rubber', 0.006, [(W + 0.04, my + H / 2 - 0.12 * i, Z + 1.0), (W + 0.03, my + H / 2 + 0.04 - 0.12 * i, Z + 1.25), (W * 0.9, my + H / 2 + 0.035, e - 0.2 + i * 0.03)], 5) for i in range(3)]
    go = g.done(); empty('muzzle', (0, my, f - 0.05), go); k = Kit('mark', (0, 0, 0), go); clamp(k, 'white', f + 0.3, 0.006, 0.075); k.done(); finish('rockets', [(0.9, 0.3, 3.7, 0, 1.1, 1.85)])

# ---- The APC's machine gun: mantlet, slotted jacket, heavy barrel ----
def machine_gun(g, k=1.0):
    g.lathe('paint', [(0, 0.1), (0.1, 0.1), (0.1, 0.0), (0.085, -0.08), (0.06, -0.135), (0.044, -0.14), (0, -0.14)], 0, 0, 0, seg=22, bev=0.003); g.box('paint', 0.2, 0.14, 0.12, 0, 0, 0.05, bev=0.016); g.bolts([(math.cos(a) * 0.083, math.sin(a) * 0.083, -0.082) for a in turn(8)], 0.008, 0.014, 'z', 'steel')
    g.lathe('gun', [(0.02, -0.13), (0.038, -0.13), (0.038, -0.17), (0.034, -0.175), (0.034, -0.56), (0.04, -0.565), (0.04, -0.6), (0.03, -0.61), (0.02, -0.61)], 0, 0, 0, seg=18, closed=True, bev=0.001); [g.box('soot', 0.012, 0.002, 0.046, math.sin(a) * 0.0342, math.cos(a) * 0.0342, -0.22 - i * 0.073, rz=-a, bev=0) for i in range(5) for a in turn(6, (i % 2) * 0.52)]
    e = -0.55 - 0.61 * k; g.lathe('gun', [(0, -0.55), (0.019 * k, -0.55), (0.0165 * k, e), (0.021 * k, e - 0.005), (0.021 * k, e - 0.03), (0.017 * k, e - 0.035), (0.017 * k, e - 0.05), (0.03 * k, e - 0.16), (0.0265 * k, e - 0.16), (0.009 * k, e - 0.06), (0, e - 0.06)], 0, 0, 0, seg=16)
    g.lathe('gun', [(0, -0.1), (0.024, -0.1), (0.024, -0.4), (0.03, -0.405), (0.03, -0.45), (0.025, -0.45), (0.025, -0.43), (0, -0.43)], 0.078, -0.012, 0, seg=14); g.cyl('glass', 0.024, 0.006, 0.078, -0.012, -0.432, 'z', 14, bev=0); g.box('gun', 0.03, 0.05, 0.05, 0.05, -0.006, -0.3, bev=0.004); return e - 0.17
def mg(): start(); g = Kit('gun'); e = machine_gun(g); go = g.done(); empty('muzzle', (0, 0, e), go); finish('mg')

# ---- 8x8 troop carrier: welded boat-shaped hull, small one-man turret, doors between the second and third axles ----
AXLES = (-2.25, -0.95, 0.8, 2.1); TYRE = 0.56
def carrier():
    start(); b = Kit('bed'); t = 0.018; Y0, Y1, Y2, YR = 0.48, 1.18, 1.29, 1.93; IN, OUTX, RX = 0.98, 1.4, 1.02; dz0, dz1 = -0.42, 0.32
    P = lambda s, x, y, z: (s * x, y, z)
    def side(pts, cut=0.32, m='paint', th=t):  # one plate on each side of the hull, facing out
        for s in (-1, 1): q = [P(s, *p) for p in pts]; n = (Vector(q[1]) - Vector(q[0])).cross(Vector(q[2]) - Vector(q[0])); b.plate(m, q if n.x * s >= 0 else q[::-1], th, cut=cut)
    def seam(*pts):
        for s in (-1, 1): [b.tube('paint', 0.0085, [P(s, *p), P(s, *q)], 5) for p, q in zip(pts, pts[1:])]
    slant = lambda y: OUTX + (RX - OUTX) * (y - Y2) / (YR - Y2); NU, NL, G, W, S0, S0b = (1.08, 1.13, -3.8), (1.05, 1.06, -3.8), (1.14, 1.5, -2.76), (0.96, YR, -2.32), (OUTX, Y2, -2.62), (OUTX, Y1, -2.62)
    # Upper sides, belt, sponson floor, lower sides
    for z0, z1 in ((-2.1, dz0), (dz1, 1.8), (1.8, 3.2)): side([(OUTX, Y2, z0), (RX, YR, z0), (RX, YR, z1), (OUTX, Y2, z1)])
    side([(slant(1.82), 1.82, dz0), (RX, YR, dz0), (RX, YR, dz1), (slant(1.82), 1.82, dz1)]); [side([(OUTX, Y1, z0), (OUTX, Y2, z0), (OUTX, Y2, z1), (OUTX, Y1, z1)]) for z0, z1 in ((-2.62, dz0), (dz1, 3.2))]
    side([(IN, Y0, -3.0), (IN, Y1, -2.62), (IN, Y1, 3.2), (IN, Y0, 3.2)]); [side([(IN, Y1, z0), (OUTX, Y1, z0), (OUTX, Y1, z1), (IN, Y1, z1)]) for z0, z1 in ((-2.62, dz0), (dz1, 3.2))]; [side([(IN, 0.62, z), (IN, Y1, z), (OUTX, Y1, z), (OUTX, 0.7, z)]) for z in (-0.35, 0.2)]
    # Bow: long glacis, windscreen plate, cheeks, underside
    side([NU, S0, G]); side([NL, S0b, S0, NU]); side([G, S0, W]); side([S0, (OUTX, Y2, -2.1), (RX, YR, -2.1), W]); side([NL, (IN, Y0, -3.0), (IN, Y1, -2.62), S0b]); L = lambda p: P(-1, *p); r = lambda p: P(1, *p)
    b.plate('paint', [L(NU), r(NU), r(G), L(G)], t, cut=0.32); b.plate('paint', [L(G), r(G), r(W), L(W)], t, cut=0.32); b.plate('paint', [r(NU), L(NU), L(NL), r(NL)], t, cut=0.32); b.plate('paint', [r(NL), L(NL), P(-1, IN, Y0, -3.0), P(1, IN, Y0, -3.0)], t, cut=0.32); b.plate('paint', [P(1, IN, Y0, -3.0), P(-1, IN, Y0, -3.0), P(-1, IN, Y0, 3.2), P(1, IN, Y0, 3.2)], t, cut=0.32)
    # Roof and stern
    for z0, z1 in ((-2.1, -0.2), (-0.2, 1.8), (1.8, 3.3)): b.plate('paint', [P(-1, RX, YR, z0), P(-1, RX, YR, z1), P(1, RX, YR, z1), P(1, RX, YR, z0)][::-1], t, cut=0.32)
    b.plate('paint', [L(W), r(W), P(1, RX, YR, -2.1), P(-1, RX, YR, -2.1)], t, cut=0.32); T1, T2, T3 = (RX, YR, 3.3), (1.24, 1.26, 3.82), (IN, 0.62, 3.42); side([(OUTX, Y2, 3.2), (RX, YR, 3.2), T1, T2]); side([(OUTX, Y1, 3.2), (OUTX, Y2, 3.2), T2, T3]); side([(IN, Y0, 3.2), (IN, Y1, 3.2), (OUTX, Y1, 3.2), T3])
    for q in ([T1, T2], [T2, T3], [T3, (IN, Y0, 3.2)]): b.plate('paint', [r(q[0]), L(q[0]), L(q[1]), r(q[1])][::-1], t, cut=0.32)
    seam(NU, G, W); seam(NU, S0, (OUTX, Y2, dz0)); seam((OUTX, Y2, dz1), (OUTX, Y2, 3.2), T2, T3); seam(W, (RX, YR, -2.1), T1, T2); seam(G, S0); seam(NL, (IN, Y0, -3.0)); seam(S0, W); [b.tube('paint', 0.0085, [L(p), r(p)], 5) for p in (NU, G, W, T1, T2, T3)]
    b.box('soot', 1.7, 1.25, 4.4, 0, 1.2, 0.6, bev=0); [b.box('canvas', 0.28, 0.06, 0.66, s * 1.0, 1.0, -0.05, bev=0.02) for s in (-1, 1)]  # dark inside, seen through the doors
    # Wheel arches on the belt, axles, hub reductions and dampers
    for z in AXLES:
        for s in (-1, 1):
            b.sheet('paint', [[(s * x, 0.58 + math.sin(a) * 0.68 * (1 if 0.25 < a < 2.9 else 1), z + math.cos(a) * 0.68) for a in [0.95 + i / 10 * 1.24 for i in range(11)]] for x in (1.36, 1.47)], 0.01, 0.0, 0.2); b.cyl('gun', 0.07, 0.5, s * 0.92, TYRE, z, 'x', 12); b.cyl('gun', 0.17, 0.1, s * 1.0, TYRE, z, 'x', 18); b.tube('gun', 0.034, [(s * 1.03, 0.6, z + 0.14), (s * 1.02, 1.17, z + 0.24)], 9); b.cyl('steel', 0.022, 0.62, s * 1.03, 0.86, z - 0.16, 'y', 9)
    # Windscreens with armoured shutters held open, periscopes, driver and commander hatches
    n = Vector(W) - Vector(G); tilt = math.atan2(-n.z, n.y) * -1; mid = lambda s, f, o=0.0: ((s * 0.52), G[1] + (W[1] - G[1]) * f + 0.7 * o, G[2] + (W[2] - G[2]) * f - 0.7 * o)
    for s in (-1, 1):
        x, y, z = mid(s, 0.5, 0.02); b.box('paint', 0.62, 0.36, 0.03, x, y, z, rx=-tilt, bev=0.01); b.box('glass', 0.5, 0.25, 0.012, *mid(s, 0.5, 0.045), rx=-tilt, bev=0); q = mid(s, 0.92, 0.05); b.box('paint', 0.6, 0.34, 0.022, q[0], q[1] + 0.06, q[2] - 0.17, rx=PI / 2 - 0.18, bev=0.008); [b.cyl('steel', 0.016, 0.1, q[0] + e, q[1] + 0.02, q[2] - 0.0, 'x', 8) for e in (-0.2, 0.2)]; [b.tube('steel', 0.007, [(q[0] + e, q[1] - 0.1, q[2] - 0.08), (q[0] + e, q[1] + 0.05, q[2] - 0.28)], 6) for e in (-0.26, 0.26)]
        b.lathe('paint', [(0.31, 0), (0.31, 0.035), (0.27, 0.06), (0.25, 0.085), (0, 0.1)], s * 0.5, YR + 0.015, -1.84, 'y', 26, 0.004); b.tube('steel', 0.009, [(s * 0.5 - 0.07, YR + 0.1, -1.78), (s * 0.5 - 0.07, YR + 0.14, -1.78), (s * 0.5 + 0.07, YR + 0.14, -1.78), (s * 0.5 + 0.07, YR + 0.1, -1.78)], 6, bend=0.02); [b.cyl('paint', 0.022, 0.07, s * 0.5 + e, YR + 0.05, -1.53, 'x', 10) for e in (-0.1, 0.1)]
        for dx, dz in ((-0.2, -2.19), (0.0, -2.22), (0.2, -2.19)): b.box('paint', 0.15, 0.09, 0.08, s * 0.5 + dx, YR + 0.05, dz, bev=0.01); b.box('glass', 0.12, 0.05, 0.006, s * 0.5 + dx, YR + 0.055, dz - 0.043, bev=0)
        # Roof hatches for the men, hinged outwards
        b.box('paint', 0.72, 0.035, 0.94, s * 0.46, YR + 0.03, 0.86, bev=0.012, cut=0.3); b.box('paint', 0.52, 0.016, 0.7, s * 0.46, YR + 0.054, 0.86, bev=0.006); [b.cyl('paint', 0.024, 0.13, s * 0.85, YR + 0.035, z, 'z', 10) for z in (0.56, 1.16)]; b.tube('steel', 0.009, [(s * 0.2, YR + 0.05, 0.78), (s * 0.2, YR + 0.09, 0.78), (s * 0.2, YR + 0.09, 0.94), (s * 0.2, YR + 0.05, 0.94)], 6, bend=0.02); b.cyl('steel', 0.026, 0.02, s * 0.46, YR + 0.066, 0.86, 'y', 10)
        # Engine deck louvres and filler caps
        b.box('paint', 0.66, 0.03, 0.72, s * 0.42, YR + 0.025, 2.4, bev=0.008); b.box('soot', 0.56, 0.004, 0.6, s * 0.42, YR + 0.041, 2.4, bev=0); [b.box('paint', 0.56, 0.012, 0.05, s * 0.42, YR + 0.052, 2.13 + i * 0.068, rx=0.5, bev=0) for i in range(9)]; b.lathe('paint', [(0.1, 0), (0.1, 0.03), (0.06, 0.045), (0, 0.045)], s * 0.75, YR + 0.015, 1.72, 'y', 16, 0.003)
        # Silencer along the upper rear side behind a heat shield
        sx = slant(1.62); b.lathe('gun', [(0, 0), (0.1, 0.0), (0.12, 0.03), (0.12, 0.88), (0.1, 0.91), (0.045, 0.92), (0.045, 1.05), (0.036, 1.05), (0.036, 0.9), (0, 0.9)], s * (sx + 0.09), 1.62, 2.3, seg=18); b.sheet('paint', [[(s * (sx + 0.09 + math.cos(a) * 0.15), 1.62 + math.sin(a) * 0.15, z) for a in [-0.6 + i / 8 * 2.4 for i in range(9)]] for z in (2.36, 2.62, 2.88, 3.14)], 0.006, 0.0, 0.1); [b.box('soot', 0.004, 0.02, 0.15, s * (sx + 0.247), 1.62 + (j - 1) * 0.055, 2.5 + i * 0.24, bev=0) for i in range(3) for j in range(3)]
        # Firing ports, vision blocks, grab rails, step, tools
        for z in (-1.6, -0.75, 0.72, 1.4): yy = 1.56; M = (s * (slant(yy) + 0.02), yy, z); b.lathe('paint', [(0, 0), (0.085, 0), (0.085, 0.015), (0.065, 0.035), (0.03, 0.045), (0, 0.045)], *M, axis='x', seg=18, bev=0.002, rz=s * 0.53 if s > 0 else 0, ry=0 if s > 0 else PI); b.box('paint', 0.05, 0.075, 0.16, s * (slant(1.76) + 0.03), 1.76, z, rz=s * 0.53, bev=0.01); b.box('glass', 0.006, 0.045, 0.12, s * (slant(1.76) + 0.057), 1.76 + 0.005, z, rz=s * 0.53, bev=0)
        [b.tube('steel', 0.01, [(s * (slant(1.44) + 0.01), 1.44, z), (s * (slant(1.44) + 0.07), 1.47, z), (s * (slant(1.44) + 0.07), 1.47, z + 0.42), (s * (slant(1.44) + 0.01), 1.44, z + 0.42)], 7, bend=0.03) for z in (-1.42, 0.9)]; b.box('steel', 0.1, 0.02, 0.3, s * 1.45, 0.98, -1.6, bev=0.004) if False else None
        # Head lamps with guards, tow hooks, tail lamps
        b.lathe('paint', [(0.0, 0.1), (0.07, 0.09), (0.095, 0.04), (0.1, 0), (0.09, 0), (0.0, 0.03)], s * 0.86, 1.32, -3.46, seg=18); b.lathe('glass', [(0.088, 0.0), (0.05, -0.012), (0, -0.016)], s * 0.86, 1.32, -3.455, seg=18); b.box('paint', 0.06, 0.1, 0.06, s * 0.86, 1.24, -3.4, bev=0.01); [b.tube('gun', 0.008, [(s * 0.86 + e, 1.2, -3.6), (s * 0.86 + e, 1.42, -3.6), (s * 0.86 + e, 1.45, -3.36), (s * 0.86 + e, 1.28, -3.3)], 6) for e in (-0.13, 0, 0.13)]; b.tube('gun', 0.008, [(s * 0.86 - 0.13, 1.34, -3.6), (s * 0.86 + 0.13, 1.34, -3.6)], 6)
        b.tube('gun', 0.024, [(s * 0.7, 0.98, -3.72), (s * 0.7, 0.9, -3.86), (s * 0.7, 0.78, -3.82), (s * 0.7, 0.78, -3.6)], 9); b.tube('gun', 0.024, [(s * 0.8, 0.98, 3.6), (s * 0.8, 0.94, 3.82), (s * 0.8, 0.82, 3.8), (s * 0.8, 0.82, 3.52)], 9); b.box('gun', 0.09, 0.15, 0.06, s * 1.08, 1.36, 3.76, bev=0.01); b.cyl('red', 0.034, 0.02, s * 1.08, 1.4, 3.795, 'z', 14); b.cyl('amber', 0.026, 0.02, s * 1.08, 1.32, 3.795, 'z', 14)
        b.tube('gun', 0.009, [(s * 1.1, 1.56, -2.68), (s * 1.42, 1.74, -2.72), (s * 1.42, 1.8, -2.72)], 6); b.box('gun', 0.17, 0.24, 0.035, s * 1.42, 1.86, -2.72, bev=0.014); b.box('glass', 0.14, 0.2, 0.004, s * 1.42, 1.86, -2.7, bev=0)
    # Wave plate folded on the bow, towing cable, tool, water-jet cover, aerials
    ga = math.atan2(G[1] - NU[1], -(NU[2] - G[2])); m0 = lambda f, o: (0, NU[1] + (G[1] - NU[1]) * f + o * math.cos(ga), NU[2] + (G[2] - NU[2]) * f - o * math.sin(ga)); b.box('paint', 1.9, 0.022, 0.52, *m0(0.32, 0.05), rx=-ga, bev=0.006, cut=0.25); [b.box('paint', 0.04, 0.03, 0.5, x, *m0(0.32, 0.07)[1:], rx=-ga, bev=0.006) for x in (-0.75, -0.25, 0.25, 0.75)]; [b.cyl('steel', 0.02, 0.12, x, *m0(0.08, 0.05)[1:], 'x', 9) for x in (-0.6, 0.6)]; b.box('paint', 0.62, 0.03, 0.4, 0.3, *m0(0.76, 0.03)[1:], rx=-ga, bev=0.01)
    b.tube('steel', 0.014, [(-0.95, YR + 0.05, 1.4), (-0.98, YR + 0.04, 0.3), (-0.9, YR + 0.04, -0.3), (-0.93, YR + 0.05, 1.95), (-0.95, YR + 0.04, 3.05)][0:2] + [(-0.99, YR + 0.03, -0.5), (-0.98, YR + 0.03, -1.35)], 8, bend=0.2); b.tube('wood', 0.018, [(1.0, YR + 0.045, 1.5), (1.0, YR + 0.045, 2.6)], 8); b.box('gun', 0.03, 0.02, 0.26, 1.0, YR + 0.045, 2.72, bev=0.006, rz=0.2)
    b.lathe('paint', [(0.0, 0.05), (0.3, 0.05), (0.33, 0.03), (0.33, 0)], 0, 0.95, 3.62, seg=26, rx=0.56); b.box('paint', 0.8, 0.44, 0.03, 0.0, 1.6, 3.575, rx=-0.66, bev=0.01); b.tube('gun', 0.006, [(0.85, YR, 1.62), (0.85, YR + 0.12, 1.62), (0.87, YR + 2.1, 1.78)], 5); b.lathe('gun', [(0, 0), (0.05, 0), (0.05, 0.05), (0.025, 0.13), (0, 0.13)], 0.85, YR + 0.015, 1.62, 'y', 12)
    # What crews tie on: tarpaulin roll, bags, boxes, a jerrycan
    b.lathe('canvas', [(0, 0), (0.1, 0.004), (0.125, 0.03), (0.13, 0.7), (0.12, 1.4), (0.1, 1.425), (0, 1.43)], -0.71, YR + 0.14, 3.04, 'x', 16); [b.ring('gun', 0.129, 0.006, x, YR + 0.14, 3.04, 'x', 16, 5) for x in (-0.4, 0.05, 0.45)]; [b.bag(x, YR + 0.015, z, ry, k=k) for x, z, ry, k in ((-0.5, 1.62, 0.3, 1.0), (-0.12, 1.66, -0.2, 0.9))]; b.ammo(0.5, YR + 0.015, 1.6, 0.2, 0.2, 0.36, 1.5)
    # Side: rolled net on the rack
    for s in (-1, 1): b.lathe('canvas', [(0, 0), (0.07, 0.01), (0.085, 0.05), (0.08, 0.4), (0.088, 0.75), (0.07, 0.8), (0, 0.81)], s * (slant(1.44) + 0.1), 1.45, -2.0, seg=12, rz=0) if s < 0 else b.ammo(s * 1.36, 1.42, -1.78, 0.16, 0.24, 0.34)
    body = b.done()
    # Doors: the upper leaf swings forward, the lower one drops as a step
    for s, tag in ((-1, 'l'), (1, 'r')):
        u = Kit('door_up_' + tag, (s * OUTX, Y2, dz0)); H = 0.51; dx = (slant(Y2 + H) - OUTX); A = [(0, 0.005, 0.008), (s * dx, H, 0.008), (s * dx, H, dz1 - dz0 - 0.008), (0, 0.005, dz1 - dz0 - 0.008)]; u.plate('paint', A if s > 0 else A[::-1], 0.03, bev=0.006); nrm = Vector((H, -dx, 0)).normalized(); nx, ny = s * nrm.x, nrm.y; c = lambda f, z, o: (s * dx * f + nx * o, H * f + ny * o, z)
        u.lathe('paint', [(0, 0), (0.08, 0), (0.08, 0.015), (0.06, 0.035), (0, 0.04)], *c(0.45, 0.42, 0.03), axis='x', seg=18, ry=0 if s > 0 else PI, rz=0.6 if s > 0 else 0.6); u.tube('steel', 0.01, [c(0.3, 0.6, 0.03), c(0.3, 0.6, 0.075), c(0.62, 0.6, 0.075), c(0.62, 0.6, 0.03)], 7, bend=0.02); [u.cyl('paint', 0.022, 0.12, *c(f, 0.0, 0.035), axis='y', seg=10, rz=s * 0.6) for f in (0.22, 0.78)]; u.done()
        d = Kit('door_low_' + tag, (s * 1.4, 0.72, -0.075)); d.box('paint', 0.032, 0.55, 0.52, 0, 0.28, 0, bev=0.008, cut=0.2); [d.box('paint', 0.014, 0.025, 0.42, s * 0.02, 0.12 + i * 0.13, 0, bev=0.004) for i in range(4)]; [d.cyl('steel', 0.018, 0.1, 0, 0, z, 'z', 9) for z in (-0.18, 0.18)]; d.done()
    # Turret: a low cone with a flat roof
    tu = Kit('turret', (0, YR + 0.018, -0.92)); tu.lathe('paint', [(0.6, 0), (0.7, 0), (0.7, 0.035), (0.645, 0.04), (0.645, 0.07), (0.46, 0.385), (0.43, 0.4), (0, 0.405)], 0, 0, 0, 'y', 40, 0.004); tu.bolts([(math.cos(a) * 0.67, 0.042, math.sin(a) * 0.67) for a in turn(24)], 0.011, 0.014, m='steel'); tu.lathe('paint', [(0.24, 0), (0.24, 0.03), (0.21, 0.05), (0, 0.055)], 0.08, 0.4, 0.14, 'y', 24, 0.003); tu.cyl('paint', 0.02, 0.2, 0.08, 0.425, 0.385, 'x', 10); tu.tube('steel', 0.008, [(0.02, 0.45, 0.02), (0.02, 0.49, 0.02), (0.14, 0.49, 0.02), (0.14, 0.45, 0.02)], 6, bend=0.02)
    tu.prof('paint', [(-0.72, 0.1), (-0.72, 0.28), (-0.6, 0.36), (-0.38, 0.36), (-0.4, 0.06), (-0.62, 0.06)], 0.36, bev=0.012); tu.box('paint', 0.2, 0.16, 0.26, -0.3, 0.44, -0.12, bev=0.02); tu.box('glass', 0.14, 0.09, 0.006, -0.3, 0.45, -0.252, bev=0); tu.box('paint', 0.22, 0.012, 0.14, -0.3, 0.528, -0.27, bev=0.003); [tu.box('glass', 0.1, 0.05, 0.006, x, 0.45, -0.2, bev=0) or tu.box('paint', 0.13, 0.08, 0.08, x, 0.44, -0.157, bev=0.01) for x in (0.0, 0.16)]
    for i in range(6): a = -1.05 + i * 0.42; X, Z = math.sin(a) * 0.63, math.cos(a) * 0.63; tu.lathe('paint', [(0, 0), (0.042, 0), (0.042, 0.2), (0.036, 0.2), (0.036, 0.04), (0, 0.04)], X, 0.2, Z, 'y', 14, 0.0, rx=0.75, ry=a); tu.box('paint', 0.05, 0.06, 0.12, X * 0.92, 0.18, Z * 0.92, ry=a, bev=0.006)
    [tu.tube('steel', 0.01, [(s * 0.5, 0.26, 0.1), (s * 0.585, 0.28, 0.1), (s * 0.585, 0.28, 0.4), (s * 0.45, 0.26, 0.38)], 7) for s in (-1, 1)]; to = tu.done()
    g = Kit('gun', (0, 0.22, -0.66), to); e = machine_gun(g, 1.7); go = g.done(); empty('muzzle', (0, 0, e), go)
    # One wheel at the origin, outer face towards +x; the game places eight of them
    w = Kit('wheel'); r, h = TYRE, 0.19; w.lathe('rubber', [(0.29, -h * 0.72), (0.33, -h * 0.92), (0.43, -h), (0.5, -h * 0.93), (0.527, -h * 0.72), (0.532, 0), (0.527, h * 0.72), (0.5, h * 0.93), (0.43, h), (0.33, h * 0.92), (0.29, h * 0.72)], 0, 0, 0, 'x', 32)
    for i in range(22):
        for q in (-1, 1): a = (i + (0.5 if q > 0 else 0)) / 22 * TAU; bm = bmesh.new(); L2 = [(0.0, 0.52, 0.0), (q * 0.1, 0.52, 0.035), (q * 0.175, 0.505, 0.05), (q * 0.186, 0.44, 0.055)]; row = [[bm.verts.new((x, y + o, z + d)) for x, y, z in L2] for o, d in ((0, -0.034), (0.034, -0.025), (0.034, 0.025), (0, 0.034))]; [bm.faces.new((A[k], A[k + 1], B[k + 1], B[k])) for A, B in zip(row, row[1:]) for k in range(3)]; bm.faces.new([row[k][3] for k in range(4)]); bm.faces.new([row[k][0] for k in range(4)]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); w.add(bm, 'rubber', Matrix.Rotation(a, 4, 'X'), 0, wear=0.35)
    w.lathe('paint', [(0.3, -0.15), (0.3, 0.13), (0.318, 0.15), (0.318, 0.165), (0.295, 0.17), (0.275, 0.12), (0.24, 0.06), (0.17, 0.05), (0.165, 0.11), (0.13, 0.135), (0.075, 0.14), (0.07, 0.175), (0, 0.18)], 0, 0, 0, 'x', 28, 0.002); w.bolts([(0.062, math.cos(a) * 0.205, math.sin(a) * 0.205) for a in turn(10)], 0.017, 0.03, 'x', 'steel'); w.bolts([(0.138, math.cos(a) * 0.105, math.sin(a) * 0.105) for a in turn(6)], 0.011, 0.016, 'x', 'steel'); w.tube('gun', 0.009, [(0.17, 0.02, 0.0), (0.185, 0.12, 0.02), (0.165, 0.27, 0.05)], 6); [w.box('soot', 0.004, 0.05, 0.075, 0.098, math.cos(a) * 0.257, math.sin(a) * 0.257, rx=a, rz=0, bev=0) for a in turn(8, 0.2)]; w.done()
    # Bar armour on stand-off brackets, for the variant that has it
    c = Kit('cage'); X = 1.74
    for s in (-1, 1):
        for z0, z1 in ((-2.55, -0.62), (0.42, 1.75), (1.8, 3.35)):
            [c.box('gun', 0.045, 0.008, z1 - z0, s * X, 0.86 + i * 0.105, (z0 + z1) / 2, rz=s * 0.25, bev=0) for i in range(10)]; [c.box('gun', 0.012, 1.0, 0.035, s * (X - 0.024), 1.33, z, bev=0) for z in (z0 + 0.02, (z0 + z1) / 2, z1 - 0.02)]; [c.tube('gun', 0.013, [(s * (slant(1.6)), 1.6, z), (s * (X - 0.02), 1.7, z)], 5) for z in (z0 + 0.1, z1 - 0.1)]; [c.tube('gun', 0.013, [(s * OUTX, 1.24, z), (s * (X - 0.02), 1.12, z)], 5) for z in (z0 + 0.1, z1 - 0.1)]
    [c.box('gun', 2.5, 0.008, 0.045, 0, 0.72 + i * 0.105, -4.12, rx=0.25, bev=0) for i in range(8)]; [c.box('gun', 0.035, 0.8, 0.012, x, 1.08, -4.1, bev=0) for x in (-1.22, -0.4, 0.4, 1.22)]; [c.tube('gun', 0.014, [(x, y, -3.78), (x, y, -4.1)], 5) for x in (-0.9, 0.9) for y in (0.98, 1.12)]
    [c.box('gun', 2.4, 0.008, 0.045, 0, 0.8 + i * 0.105, 4.16, rx=-0.25, bev=0) for i in range(10)]; [c.box('gun', 0.035, 1.0, 0.012, x, 1.27, 4.14, bev=0) for x in (-1.17, 0, 1.17)]; [c.tube('gun', 0.014, [(x, 1.24, 3.8), (x, 1.24, 4.14)], 5) for x in (-0.9, 0.9)]; c.done()
    k = Kit('mark'); [k.box('white', 0.003, 0.3, 0.3, s * (slant(1.6) + 0.024), 1.6, 1.08, rz=s * 0.53, bev=0) for s in (-1, 1)]; k.box('white', 1.9, 0.003, 0.2, 0, YR + 0.022, 0.25, bev=0); k.done()
    for n in ('wheel', 'cage'): bpy.data.objects[n].location.x += 40  # out of the way while the hull is baked
    finish('carrier', post=lambda: [setattr(bpy.data.objects[n].location, 'x', 0) for n in ('wheel', 'cage')])

ALL = {'flak': flak, 'rockets': rockets, 'mg': mg, 'carrier': carrier}
for n in sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else list(ALL): ALL[n]()
