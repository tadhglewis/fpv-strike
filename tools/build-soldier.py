"""Builds the soldiers from nothing: clothes are sewn over a body and draped with a cloth simulation, kit is modelled here too.
   blender -b --factory-startup -P tools/build-soldier.py -- <cache folder> [stage ...]
Output, in public/soldier: soldiers.glb (every part at three levels of detail, on the bones of Soldier.glb), shade.webp, normal.webp, camo.webp.
Space: metres, feet at 0, facing +Y here, which is -Z in three.js. The arms hang half bent, since that is nearer to every pose than a T;
soldier-kit.ts turns the skeleton the same way (ARM below) before it binds."""
import bpy, bmesh, sys, os, math, time, copy
import numpy as np, openvdb
from mathutils import Vector, Matrix, Quaternion
from mathutils.bvhtree import BVHTree
from mathutils.kdtree import KDTree
argv = sys.argv[sys.argv.index('--') + 1:]; CACHE = argv[0]; STAGES = argv[1:] or ['cloth', 'kit', 'bake']; HERE = os.path.dirname(os.path.abspath(__file__)); OUT = os.path.join(HERE, '..', 'public', 'soldier')
os.makedirs(CACHE, exist_ok=True); os.makedirs(OUT, exist_ok=True); A = np.array; V = Vector

# ---------------------------------------------------------------- skeleton: joints of Soldier.glb, right side
SH, EL, WR = V((.2085, -.058, 1.4793)), V((.4401, -.058, 1.4793)), V((.6812, -.058, 1.4793)); HIP, KNEE, ANK, TOE = V((.0978, .0004, 1.0086)), V((.0988, .017, .5753)), V((.0978, -.0276, .1322)), V((.1238, .1315, .0141))
ARM = {'down': math.radians(60), 'fore': math.radians(16), 'bend': math.radians(48)}
def arm_turns(s=1):
    """Turns of upper arm and forearm from the T pose, right side for s=1."""
    up = Matrix.Rotation(s * ARM['fore'], 3, 'Z') @ Matrix.Rotation(s * ARM['down'], 3, 'Y'); d = up @ V((s, 0, 0)); ax = V((0, 1, 0)).cross(d) * -1; ax.normalize()
    return up, Matrix.Rotation(-ARM['bend'] if ax.cross(d).y < 0 else ARM['bend'], 3, ax) @ up
UP, LOW = arm_turns(); EL2 = SH + UP @ (EL - SH); WR2 = EL2 + LOW @ (WR - EL); DU, DL = (EL2 - SH).normalized(), (WR2 - EL2).normalized()

# ---------------------------------------------------------------- solid shapes as distance fields
class Field:
    """A distance field on a grid. Shapes are blended in one at a time."""
    def __init__(s, lo, hi, h):
        s.lo, s.h = A(lo, float), h; n = np.ceil((A(hi) - A(lo)) / h).astype(int) + 1; s.n = n; s.d = np.full(n, 1.0, np.float32); s.ax = [np.float32(lo[i] + h * np.arange(n[i])) for i in range(3)]
    def pts(s): return np.meshgrid(*s.ax, indexing='ij', sparse=True)
    def add(s, f, k=0.0, mirror=False):
        for m in ([1, -1] if mirror else [1]):
            x, y, z = s.pts(); e = f(x * m, y, z)
            if k > 0: h = np.clip(.5 + .5 * (s.d - e) / k, 0, 1); s.d = (s.d * (1 - h) + e * h - k * h * (1 - h)).astype(np.float32)
            else: s.d = np.minimum(s.d, e).astype(np.float32)
        return s
    def cut(s, f, k=0.0, mirror=False):
        for m in ([1, -1] if mirror else [1]):
            x, y, z = s.pts(); e = -f(x * m, y, z)
            if k > 0: h = np.clip(.5 - .5 * (s.d - e) / k, 0, 1); s.d = (s.d * (1 - h) + e * h + k * h * (1 - h)).astype(np.float32)
            else: s.d = np.maximum(s.d, e).astype(np.float32)
        return s
    def at(s, P):
        q = np.clip((P - s.lo) / s.h, 0, s.n - 1.001); i = q.astype(int); f = q - i; r = 0
        for c in range(8): o = A([c & 1, c >> 1 & 1, c >> 2 & 1]); j = i + o; r = r + s.d[j[:, 0], j[:, 1], j[:, 2]] * np.prod(np.where(o, f, 1 - f), axis=1)
        return r
    def mesh(s, name, iso=0.0, soft=1):
        g = openvdb.FloatGrid(1.0); g.copyFromArray(np.clip(s.d - iso, -4 * s.h, 4 * s.h)); g.transform = openvdb.createLinearTransform(voxelSize=s.h); p, q = g.convertToQuads(); p = p + s.lo; a, b, c, d = [p[q[:, i]] for i in range(4)]
        if (np.cross(c - a, d - b) * (a + c)).sum() < 0: q = q[:, ::-1]  # outside out, or the cloth falls into the body
        o = make(name, p, q); return smooth(o, soft) if soft else o
def make(name, v, f):
    m = bpy.data.meshes.new(name); m.from_pydata([tuple(map(float, p)) for p in v], [], [tuple(map(int, q)) for q in f]); m.update(); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
def cone(a, b, ra, rb, flat=None):
    """Tapered round limb from a to b. `flat`: (axis, factor) squashes it."""
    a, b = A(a, float), A(b, float); u = b - a; L = u @ u
    def f(x, y, z):
        px, py, pz = x - a[0], y - a[1], z - a[2]; t = np.clip((px * u[0] + py * u[1] + pz * u[2]) / L, 0, 1); qx, qy, qz = px - u[0] * t, py - u[1] * t, pz - u[2] * t
        if flat: n, k = A(flat[0], float), flat[1]; c = (qx * n[0] + qy * n[1] + qz * n[2]) * (1 / k - 1); qx, qy, qz = qx + n[0] * c, qy + n[1] * c, qz + n[2] * c
        return np.sqrt(qx * qx + qy * qy + qz * qz) - (ra + (rb - ra) * t)
    return f
def ball(c, r):
    r = A(r, float) * np.ones(3); m = r.min()
    return lambda x, y, z: (np.sqrt(((x - c[0]) / r[0]) ** 2 + ((y - c[1]) / r[1]) ** 2 + ((z - c[2]) / r[2]) ** 2) - 1) * m
def slab(c, h, r=0.0, R=None):
    """Box with rounded edges. R turns it."""
    R = A(R) if R is not None else np.eye(3)
    def f(x, y, z):
        px, py, pz = x - c[0], y - c[1], z - c[2]; q = [np.abs(px * R[0][i] + py * R[1][i] + pz * R[2][i]) - (h[i] - r) for i in range(3)]
        return np.sqrt(sum(np.maximum(a, 0) ** 2 for a in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
    return f
def stack(rings, p=2.4, grow=0.0):
    """Trunk through rings of (height, half width, front, back)."""
    R = A(sorted(rings), float)
    def f(x, y, z):
        w, a, b = [np.interp(z, R[:, 0], R[:, i]) for i in (1, 2, 3)]; w = w + grow; c, d = (a + b) / 2, (a - b) / 2 + grow
        q = ((np.abs(x) / w) ** p + (np.abs(y - c) / d) ** p) ** (1 / p); e = (q - 1) * np.minimum(w, d); return np.maximum(e, np.maximum(R[0, 0] - z, z - R[-1, 0]))
    return f

TRUNK = [(.80, .13, .07, -.10), (.90, .172, .082, -.135), (.97, .176, .088, -.142), (1.04, .163, .088, -.128), (1.12, .150, .09, -.115), (1.20, .158, .096, -.128), (1.30, .176, .102, -.152), (1.38, .182, .096, -.166), (1.45, .165, .066, -.158), (1.50, .115, .025, -.128), (1.535, .07, .0, -.105)]
P3 = lambda v: (v.x, v.y, v.z); mix = lambda a, b, t: a + (b - a) * t
def body_field(h=.006):
    f = Field((-.62, -.30, .02), (.62, .52, 1.62), h); f.add(stack(TRUNK), 0)
    f.add(cone((0, -.05, 1.46), (0, -.03, 1.60), .064, .058), .03).add(cone((.05, -.07, 1.495), P3(SH + V((-.03, 0, -.018))), .05, .05), .04, True)
    f.add(cone(P3(SH + V((-.010, 0, -.022))), P3(mix(SH, EL2, .5)), .055, .05), .025, True).add(cone(P3(mix(SH, EL2, .5)), P3(EL2), .05, .041), .02, True).add(cone(P3(EL2), P3(mix(EL2, WR2, .3)), .041, .043), .02, True).add(cone(P3(mix(EL2, WR2, .3)), P3(WR2), .043, .028), .02, True)
    f.add(cone((.092, -.01, .96), P3(mix(HIP, KNEE, .5) + V((0, .005, 0))), .092, .076), .03, True).add(cone(P3(mix(HIP, KNEE, .5) + V((0, .005, 0))), P3(KNEE), .076, .056), .02, True)
    f.add(cone(P3(KNEE), P3(mix(KNEE, ANK, .3) + V((0, -.02, 0))), .054, .056), .02, True).add(cone(P3(mix(KNEE, ANK, .3) + V((0, -.02, 0))), P3(ANK), .056, .045), .02, True); return f

# ---------------------------------------------------------------- meshes
def arr(o): v = np.empty(len(o.data.vertices) * 3, np.float32); o.data.vertices.foreach_get('co', v); return v.reshape(-1, 3).astype(float)
def put(o, v): o.data.vertices.foreach_set('co', np.asarray(v, np.float32).ravel()); o.data.update()
def active(o):
    for q in bpy.context.selected_objects: q.select_set(False)
    o.select_set(True); bpy.context.view_layer.objects.active = o
def apply(o, kind, **kw):
    m = o.modifiers.new('m', kind)
    for k, v in kw.items(): setattr(m, k, v)
    active(o); bpy.ops.object.modifier_apply(modifier=m.name); return o
def slice(o, co, no):
    """Cut away everything on the side the normal points to."""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=co, plane_no=no, clear_outer=True, dist=.0008); bm.to_mesh(o.data); bm.free(); return o
def slice_near(o, co, no, r):
    """The same, but only within r of the point, for one sleeve."""
    bm = bmesh.new(); bm.from_mesh(o.data); C, N = V(co), V(no); fs = [f for f in bm.faces if (f.calc_center_median() - C).length < r]; vs = list({v for f in fs for v in f.verts}); es = list({e for f in fs for e in f.edges}); bmesh.ops.bisect_plane(bm, geom=vs + es + fs, plane_co=C, plane_no=N, dist=.0008)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if (f.calc_center_median() - C).length < r * 1.05 and (f.calc_center_median() - C).dot(N) > 1e-4], context='FACES'); bm.to_mesh(o.data); bm.free(); return o
def smooth(o, n=5, f=.5): return apply(o, 'SMOOTH', factor=f, iterations=n)
def tris(o): return sum(len(p.vertices) - 2 for p in o.data.polygons)
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---------------------------------------------------------------- stage 1: clothes
def biggest(o, weld=1e-5):
    """Keep only the largest connected bit."""
    bm = bmesh.new(); bm.from_mesh(o.data); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=weld); todo = set(bm.verts); parts = []
    while todo:
        a = [todo.pop()]; c = set(a)
        while a:
            for e in a.pop().link_edges:
                for q in e.verts:
                    if q in todo: todo.remove(q); c.add(q); a.append(q)
        parts.append(c)
    parts.sort(key=len); bmesh.ops.delete(bm, geom=[v for c in parts[:-1] for v in c], context='VERTS'); bm.to_mesh(o.data); bm.free(); return o
def garment(kind, h=float(os.environ.get('CLOTH', .010))):
    f = Field((-.66, -.34, .05), (.66, .56, 1.62), h)
    if kind in ('jacket', 'shirt'):
        loose = 1 if kind == 'jacket' else .55; T = [(z, w + .012 + .013 * loose, a + .012 + .012 * loose, b - .012 - .010 * loose) for z, w, a, b in TRUNK if z > .85 and z < 1.52]
        T = [(.78, .186 + .010 * loose, .118, -.168)] + [(z, max(w, .170 + .010 * loose) if z < 1.25 else w, max(a, .108), min(b, -.150)) if z < 1.25 else (z, w, a, b) for z, w, a, b in T]
        f.add(stack(T, 2.5)); f.add(cone((0, -.055, 1.44), (0, -.04, 1.565), .092, .078), .02).add(cone((.05, -.07, 1.485), P3(SH + V((-.035, 0, -.022))), .060, .058), .03, True)
        r = [.070, .070, .063, .060, .048] if kind == 'jacket' else [.066, .064, .060, .058, .05]; e = .055 if kind == 'jacket' else 0
        f.add(cone(P3(SH + V((-.012, 0, -.024))), P3(mix(SH, EL2, .5)), r[0] - .003, r[1]), .018, True).add(cone(P3(mix(SH, EL2, .5)), P3(EL2), r[1], r[2]), .012, True).add(cone(P3(EL2), P3(mix(EL2, WR2, .5)), r[2], r[3]), .012, True).add(cone(P3(mix(EL2, WR2, .5)), P3(WR2 + DL * (.02 + e)), r[3], r[4]), .012, True)
        o = f.mesh(kind); slice(o, (0, 0, .845 if kind == 'jacket' else .90), (0, 0, -1)); slice_near(o, (0, -.03, 1.552), (0, .22, 1), .135)
        for s in (1, -1):
            E = WR2 + DL * (e - .012) if kind == 'jacket' else mix(EL2, WR2, .16); slice_near(o, (E.x * s, E.y, E.z), (DL.x * s, DL.y, DL.z), .16)
    else:
        T = [(z, w + .016, a + .014, b - .016) for z, w, a, b in TRUNK if .85 < z < 1.13]; f.add(stack([(.84, .15, .085, -.12)] + T, 2.4))
        B = V((ANK.x, ANK.y + .002, .20))
        f.add(cone((.094, -.008, .95), P3(mix(HIP, KNEE, .5) + V((.004, .004, 0))), .104, .094), .02, True).add(cone(P3(mix(HIP, KNEE, .5) + V((.004, .004, 0))), P3(KNEE), .094, .080), .012, True).add(cone(P3(KNEE), P3(mix(KNEE, ANK, .55)), .080, .078), .012, True).add(cone(P3(mix(KNEE, ANK, .55)), P3(B), .078, .064), .012, True)
        o = f.mesh(kind); slice(o, (0, 0, 1.09), (0, 0, 1)); slice(o, (0, 0, .200), (0, 0, -1))
    biggest(o, .0015); smooth(o, 4); return o

def drape(o, body, kind):
    """Give the cloth more length than it has room for, let it fall and settle."""
    P = arr(o); N = len(P); pin = np.zeros(N); move = np.zeros((N, 3)); ax = np.abs(P[:, 0]); S = np.sign(P[:, 0]); edge = np.zeros(N, bool)
    bm = bmesh.new(); bm.from_mesh(o.data)
    for v in bm.verts: edge[v.index] = v.is_boundary
    bm.free(); t = (np.c_[ax, P[:, 1:]] - A(EL2)) @ A(DL); L = (WR2 - EL2).length; arm = (np.c_[ax, P[:, 1:]] - A(SH)) @ A(DU) > .12
    if kind == 'jacket':
        cuff = arm & (t > L * .2); k = sm(L * .97, L * 1.12, t) * cuff; pin = np.maximum(pin, k); move -= (k * .05)[:, None] * np.c_[S * DL.x, np.full(N, DL.y), np.full(N, DL.z)]
        pin = np.maximum(pin, sm(1.50, 1.535, P[:, 2]) * ~arm); hem = sm(.875, .85, P[:, 2]) * ~arm; pin = np.maximum(pin, hem * .6); move[:, 2] += hem * .028
    elif kind == 'shirt':
        c = (arm & edge); pin[c] = 1; pin = np.maximum(pin, sm(1.50, 1.535, P[:, 2]) * ~arm); hem = sm(.96, .93, P[:, 2]) * ~arm; pin = np.maximum(pin, hem); move[:, 2] += hem * .02
    else: pin = np.maximum(sm(1.03, 1.055, P[:, 2]), sm(.245, .212, P[:, 2])); move[:, 2] += sm(.245, .212, P[:, 2]) * .068
    g = o.vertex_groups.new(name='pin')
    for i in np.nonzero(pin > .01)[0]: g.add([int(i)], float(pin[i]), 'REPLACE')
    o.shape_key_add(name='Basis'); K = o.shape_key_add(name='in', from_mix=False); K.data.foreach_set('co', (P + move).astype(np.float32).ravel()); F = 46
    K.value = 0; K.keyframe_insert('value', frame=1); K.value = 1; K.keyframe_insert('value', frame=30)
    c = o.modifiers.new('cloth', 'CLOTH'); s = c.settings; s.quality = 5; s.mass = .25; s.tension_stiffness = 25; s.compression_stiffness = 25; s.shear_stiffness = 6; s.bending_stiffness = {'jacket': .07, 'shirt': .04, 'trousers': .08}[kind]; s.air_damping = 2; s.vertex_group_mass = 'pin'; s.pin_stiffness = 1; s.shrink_min = {'jacket': -.085, 'shirt': -.06, 'trousers': -.08}[kind]
    c.collision_settings.use_collision = True; c.collision_settings.distance_min = .004; c.collision_settings.collision_quality = 2; c.collision_settings.use_self_collision = False; c.collision_settings.self_distance_min = .004; c.point_cache.frame_start = 1; c.point_cache.frame_end = F
    for b in body:
        if not any(m.type == 'COLLISION' for m in b.modifiers): b.modifiers.new('c', 'COLLISION'); b.collision.thickness_outer = .006; b.collision.cloth_friction = 12
    sc = bpy.context.scene; sc.gravity = (0, 0, -9.8 * (.8 if kind == 'trousers' else .55)); sc.frame_start = 1; sc.frame_end = F; t0 = time.time()
    for i in range(1, F + 1):
        sc.frame_set(i)
        if i % 8 == 1: print(kind, N, 'frame', i, round(time.time() - t0), 's', flush=True)
    ev = o.evaluated_get(bpy.context.evaluated_depsgraph_get()); m = bpy.data.meshes.new_from_object(ev); o.modifiers.clear(); o.shape_key_clear(); o.vertex_groups.clear(); o.data = m; sc.frame_set(1); print('draped', kind, N, 'verts', round(time.time() - t0), 's', 'moved', np.abs(arr(o) - P).max()); return o

def stage_cloth(which=('trousers', 'jacket', 'shirt')):
    bpy.ops.wm.read_factory_settings(use_empty=True); body = body_field(.010).mesh('body'); smooth(body, 2)
    for k in which:
        o = garment(k); drape(o, [body] + ([load('trousers')] if k != 'trousers' else []), k); o.data.materials.clear(); bpy.data.libraries.write(os.path.join(CACHE, k + '.blend'), {o}, fake_user=True)
    bpy.data.libraries.write(os.path.join(CACHE, 'body.blend'), {body}, fake_user=True)

def load(name):
    with bpy.data.libraries.load(os.path.join(CACHE, name + '.blend')) as (a, b): b.objects = [name]
    o = b.objects[0]; bpy.context.collection.objects.link(o); o.modifiers.clear(); return o

# ---------------------------------------------------------------- looking at the work
def render(objs, path, cams, res=(1200, 720), colors=None):
    sc = bpy.context.scene
    for o in bpy.context.scene.objects: o.hide_render = o not in objs
    for i, o in enumerate(objs):
        if colors: m = bpy.data.materials.new('p'); b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*colors[i % len(colors)], 1); b.inputs['Roughness'].default_value = .9; o.data.materials.clear(); o.data.materials.append(m)
        for p in o.data.polygons: p.use_smooth = True
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 4; sun.data.angle = .03; sun.rotation_euler = (.75, .25, 2.5); sc.collection.objects.link(sun); w = bpy.data.worlds.new('w'); sc.world = w; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .62, .72, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .7
    sc.render.engine = 'CYCLES'; sc.cycles.samples = 16; sc.cycles.use_denoising = True; sc.render.resolution_x, sc.render.resolution_y = res; sc.view_settings.view_transform = 'Standard'
    sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 5
    for i, (at, to, lens) in enumerate(cams):
        c = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); c.data.lens = lens; c.location = at; c.rotation_euler = (V(to) - V(at)).to_track_quat('-Z', 'Y').to_euler(); sc.collection.objects.link(c); sc.camera = c; sc.render.filepath = f'{path}-{i}.png'; bpy.ops.render.render(write_still=True)

# ---------------------------------------------------------------- bones and weights
FING = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky']
BONES = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head'] + [s + b for s in ('Left', 'Right') for b in ('Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot', 'ToeBase')] + [f'{s}Hand{f}{i}' for s in ('Left', 'Right') for f in FING for i in (1, 2, 3)]
BI = {b: i for i, b in enumerate(BONES)}
trunk0 = stack(TRUNK, 2.4); arm0 = [cone(P3(SH), P3(EL2), .062, .043), cone(P3(EL2), P3(WR2), .043, .03)]
def soft(P, arms=True, legs=True):
    """Weights for anything worn on the body, from where it sits. P in metres, bind pose."""
    x, y, z = P.T; W = np.zeros((len(P), len(BONES))); zh = z + np.clip(y, 0, .1) * .9 * (z > 1.5); s1, s2, s3, s4, s5 = sm(1.09, 1.20, z), sm(1.21, 1.32, z), sm(1.33, 1.45, z), sm(1.515, 1.57, zh), sm(1.555, 1.60, zh)
    W[:, 0] = 1 - s1; W[:, 1] = s1 * (1 - s2); W[:, 2] = s1 * s2 * (1 - s3); W[:, 3] = s1 * s2 * s3 * (1 - s4); W[:, 4] = s1 * s2 * s3 * s4 * (1 - s5); W[:, 5] = s1 * s2 * s3 * s4 * s5
    if legs:
        leg = sm(1.04, .87, z + np.clip(-y, 0, .12) * .5); lo, ft, to = sm(.645, .505, z), sm(.17, .10, z), sm(.10, .165, y) * (z < .12); right = sm(-.03, .03, x) if True else 0
        W *= (1 - leg)[:, None]
        for n, k in (('Right', right), ('Left', 1 - right)): w = leg * k; W[:, BI[n + 'UpLeg']] = w * (1 - lo); W[:, BI[n + 'Leg']] = w * lo * (1 - ft); W[:, BI[n + 'Foot']] = w * lo * ft * (1 - to); W[:, BI[n + 'ToeBase']] = w * lo * ft * to
    if arms:
        ax = np.abs(x); dt = np.broadcast_to(trunk0(ax, y, np.clip(z, .82, 1.53)), z.shape); da = np.minimum(arm0[0](ax, y, z), arm0[1](ax, y, z)); q = np.c_[ax, y, z]; t = (q - A(SH)) @ A(DU); up = sm(-.075, .07, t) * sm(-.02, .05, dt - da); up = np.where(t > .16, sm(-.012, .02, dt - da), up)
        fo = sm(-.05, .05, (q - A(EL2)) @ A((DU + DL).normalized())) * (t > .1); ha = sm(-.025, .012, (q - A(WR2)) @ A(DL)) * fo; W *= (1 - up)[:, None]
        for n, k in (('Right', x > 0), ('Left', x <= 0)): w = up * k; W[:, BI[n + 'Arm']] += w * (1 - fo); W[:, BI[n + 'ForeArm']] += w * fo * (1 - ha); W[:, BI[n + 'Hand']] += w * fo * ha
    return W / W.sum(1, keepdims=True)
def relax(o, W, n):
    """Spread weights over the surface so joints bend round."""
    e = np.empty(len(o.data.edges) * 2, np.int32); o.data.edges.foreach_get('vertices', e); e = e.reshape(-1, 2); c = np.bincount(e.ravel(), minlength=len(W)).clip(1)[:, None]
    for _ in range(n): S = np.zeros_like(W); np.add.at(S, e[:, 0], W[e[:, 1]]); np.add.at(S, e[:, 1], W[e[:, 0]]); W = W * .5 + S / c * .5
    return W

# ---------------------------------------------------------------- pieces and parts
SLOTS = ['cloth', 'carrier', 'web', 'pack', 'boot', 'rubber', 'glove', 'skin', 'hair', 'black', 'metal', 'cover', 'band', 'lens', 'wood', 'white', 'green', 'paint', 'mat', 'scarf', 'mask', 'eye', 'tan', 'lips']
PARTS = {}
class Piece:
    """One moulded thing: a fine version to read detail from, a coarse one to draw, and where its copies go."""
    def __init__(s, name, hi, slot, n, w='soft', at=None, lo=None, mirror=False, lod=(.36, .1), small=False, fuzz=.5):
        s.name, s.hi, s.slot, s.n, s.w, s.lod, s.small, s.fuzz = name, hi, slot, n, w, lod, small, fuzz; s.lo = lo; s.at = at or [Matrix()]
        if mirror: s.at = s.at + [Matrix.Diagonal((-1, 1, 1, 1)) @ m for m in s.at]
def part(name, *pieces): PARTS[name] = [p for p in pieces if p]; return PARTS[name]
_r = np.random.default_rng(5); WAVES = {}
def crumple(k, seed=0):
    """Smooth noise, about -1..1, with bumps roughly 1/k metres across."""
    if (k, seed) not in WAVES: g = np.random.default_rng(seed * 97 + int(k)); d = g.normal(size=(14, 3)); d /= np.linalg.norm(d, axis=1)[:, None]; WAVES[k, seed] = (d * k * 6.283 * g.uniform(.6, 1.4, (14, 1)), g.uniform(0, 6.283, 14))
    D, ph = WAVES[k, seed]; return lambda x, y, z: sum(np.sin(x * d[0] + y * d[1] + z * d[2] + p) for d, p in zip(D, ph)) / 5.3
def folds(k, seed=0):
    """Creases: thin ridges with soft valleys."""
    n = crumple(k, seed); return lambda x, y, z: 1 - 2 * np.sqrt(np.abs(n(x, y, z)) + .02)
def box_field(c, h, vox, pad=.02): return Field(A(c) - A(h) - pad, A(c) + A(h) + pad, vox)
def swell(f, g, amp): x, y, z = f.pts(); near = np.abs(f.d) < .04; f.d = np.where(near, f.d - amp * np.broadcast_to(g(x, y, z), f.d.shape), f.d).astype(np.float32); return f
def rows(z0, step, h, n, amp=.0016, x0=0, xstep=.038):
    """Woven webbing sewn on in rows, tacked down every 38 mm."""
    def g(x, y, z): return sum(sm(h / 2 + .0015, h / 2 - .0005, np.abs(z - z0 - i * step)) for i in range(n)) * (1 - .75 * sm(.004, .0015, np.abs((x - x0 + xstep / 2) % xstep - xstep / 2)))
    return lambda x, y, z: g(x, y, z) * (amp / amp)
def seam(axis, at, w=.0022): return lambda x, y, z: -sm(w, 0, np.abs((x, y, z)[axis] - at))
grow = lambda g: stack([(z, w + .02, a + .018, b - .016) for z, w, a, b in TRUNK if z > .85] + [(.80, .20, .12, -.17)], 2.5, g)
def shell(a, b): lo, hi = grow(a), grow(b); return lambda x, y, z: np.maximum(hi(x, y, z), -lo(x, y, z))
def both(*fs): return lambda x, y, z: np.maximum.reduce(np.broadcast_arrays(*[f(x, y, z) for f in fs]))
def front(x, z, g=.03, back=False):
    """Where the outside of the clothes is, on the chest or the back."""
    ys = np.linspace(-.35, .3, 1301); d = grow(g)(np.full(1301, float(x)), ys, np.full(1301, float(z))); i = np.nonzero(d < 0)[0]; return ys[i[0]] if back else ys[i[-1]]
def tilt(x, z, g=.03, back=False):
    """Frame on the chest or back, y pointing out of the body."""
    e = .012; y = front(x, z, g, back); a = V((2 * e, front(x + e, z, g, back) - front(x - e, z, g, back), 0)).normalized(); b = V((0, front(x, z + e, g, back) - front(x, z - e, g, back), 2 * e)).normalized(); n = b.cross(a).normalized() * (-1 if not back else 1)
    if (n.y < 0) != back: n = -n
    X = V((1, 0, 0)) - n * n.x; X.normalize(); Z = X.cross(n); return Matrix.Translation((x, y, z)) @ Matrix((X, n, Z)).transposed().to_4x4()
def side(ang, z, g=.03):
    """The same, but found by going round the waist: 0 is ahead, 90 the right hip."""
    a = math.radians(ang); d = V((math.sin(a), math.cos(a), 0)); rs = np.linspace(.02, .4, 1200); c = V((0, -.015, z)); D = grow(g)(rs * d.x, c.y + rs * d.y, np.full(1200, float(z))); r = rs[np.nonzero(D < 0)[0][-1]]; X = V((d.y, -d.x, 0)); return Matrix.Translation(c + d * r) @ Matrix((X, d, X.cross(d))).transposed().to_4x4()
def pouch(name, w, h, d, slot='web', n=90, flap=.45, at=None, vox=.0022, seed=1, **kw):
    """A sewn pouch with a flap and a strap. Its back sits on y=0, facing +y."""
    f = box_field((0, d / 2, 0), (w / 2, d / 2, h / 2), vox, .012); f.add(slab((0, d / 2, 0), (w / 2, d / 2, h / 2), min(w, h, d) * .24))
    if flap: f.add(slab((0, d / 2 + .003, h / 2 - h * flap / 2 + .003), (w / 2 + .002, d / 2 + .002, h * flap / 2), min(w, h * flap, d) * .3), .002)
    f.add(slab((0, d / 2 + .004, .0), (.0125, d / 2, h / 2 * .92), .002), .001); swell(f, crumple(22, seed), .0016); swell(f, folds(16, seed + 3), .0011); return Piece(name, f.mesh(name), slot, n, at=at, w='rigid', **kw)
def prims(name, slot, items, w='rigid', at=None, hard=True, **kw):
    """Machined things from boxes and tubes. items: ('box', centre, half size, turn) or ('tube', from, to, r0, r1, sides)."""
    def build(seg, bev):
        bm = bmesh.new()
        for it in items:
            if it[0] == 'box':
                _, c, h, *r = it; M = Matrix.Translation(c) @ (Matrix.Rotation(r[0], 4, 'X') if r else Matrix()) @ Matrix.Diagonal((h[0] * 2, h[1] * 2, h[2] * 2, 1)); g = bmesh.ops.create_cube(bm, size=1, matrix=M)
                if bev: bmesh.ops.bevel(bm, geom=list({e for v in g['verts'] for e in v.link_edges}), offset=min(.0022, min(h) * .5), segments=2, affect='EDGES', profile=.5)
            else:
                _, a, b, r0, *r = it; r1 = r[0] if r else r0; k = r[1] if len(r) > 1 else 8; a, b = V(a), V(b); u = b - a; M = Matrix.Translation((a + b) / 2) @ u.to_track_quat('Z', 'Y').to_matrix().to_4x4(); bmesh.ops.create_cone(bm, cap_ends=True, segments=k if not bev else 24, radius1=r0, radius2=r1, depth=u.length, matrix=M)
        m = bpy.data.meshes.new(name); bm.to_mesh(m); bm.free(); o = bpy.data.objects.new(name, m); bpy.context.collection.objects.link(o); return o
    return Piece(name, build(24, True), slot, 0, w=w, at=at, lo=build(8, False), **kw)

# ---------------------------------------------------------------- the man himself
def tee(f):
    """Turn something modelled on the straight right arm of the T pose into the bind pose."""
    P = arr(f); put(f, A(EL2) + (P - A(EL)) @ A(LOW).T); return f
FJ = {'Thumb': [(.7235, -.0443, 1.4589), (.7538, -.0268, 1.4415), (.7905, -.0056, 1.4202), (.812, .008, 1.407)], 'Index': [(.828, -.0282, 1.4751), (.8601, -.0282, 1.4751), (.8865, -.0282, 1.4751), (.913, -.0282, 1.4745)], 'Middle': [(.827, -.0575, 1.4790), (.8581, -.0575, 1.4790), (.8849, -.0575, 1.4790), (.914, -.0575, 1.4780)], 'Ring': [(.8093, -.0855, 1.4800), (.8344, -.0855, 1.4800), (.8564, -.0855, 1.4800), (.885, -.0855, 1.4790)], 'Pinky': [(.7991, -.1105, 1.4746), (.8159, -.1105, 1.4746), (.8305, -.1105, 1.4746), (.854, -.1105, 1.4738)]}
FR = {'Thumb': .0128, 'Index': .0102, 'Middle': .0106, 'Ring': .0101, 'Pinky': .009}
def finger_weights(P):
    q = P.copy(); left = q[:, 0] < 0; q[:, 0] = np.abs(q[:, 0]); q = A(EL) + (q - A(EL2)) @ A(LOW); W = np.zeros((len(P), len(BONES))); best = np.full(len(P), 1e9); who = np.zeros((len(P), 3), int); K = np.zeros((len(P), 4))
    for fi, n in enumerate(FING):
        J = [A(p) for p in FJ[n]]; d = np.minimum.reduce([cone(J[i], J[i + 1], .001, .001)(*q.T) for i in range(3)]); u = J[3] - J[0]; u /= np.linalg.norm(u); t = [(q - J[i]) @ u for i in range(3)]; w1, w2, w3 = sm(-.012, .008, t[0]), sm(-.006, .006, t[1]), sm(-.006, .006, t[2]); b = d < best; best = np.where(b, d, best); K[b] = np.c_[1 - w1, w1 * (1 - w2), w1 * w2 * (1 - w3), w1 * w2 * w3][b]; who[b] = A([BI[f'RightHand{n}{i}'] for i in (1, 2, 3)])
    fa = sm(.70, .672, q[:, 0]); off = BI['LeftHandThumb1'] - BI['RightHandThumb1']
    for i in range(len(P)):
        s = 'Left' if left[i] else 'Right'; W[i, BI[s + 'ForeArm']] = fa[i]; W[i, BI[s + 'Hand']] = K[i, 0] * (1 - fa[i])
        for j in range(3): W[i, who[i, j] + (off if left[i] else 0)] = K[i, j + 1] * (1 - fa[i])
    return W
def hand(gloved):
    e = .0012 if gloved else -.0006; f = Field((.635, -.15, 1.38), (.935, .035, 1.525), .0019)
    f.add(slab((.755, -.069, 1.476), (.062, .040, .0135), .0125)).add(cone((.655, -.058, 1.479), (.72, -.062, 1.478), .029, .03, ((0, 0, 1), .72)), .02).add(cone((.70, -.045, 1.468), FJ['Thumb'][1], .017, .0145), .016)
    for n in FING:
        J = FJ[n]; r = FR[n] + e
        for i in range(3): f.add(cone(J[i], J[i + 1], r * (1 - .06 * i), r * (.95 - .07 * i)), .004 if i else .010)
        for j in J[1:3]: f.add(ball((j[0], j[1], j[2] + .0012), r * 1.06), .003)
    if gloved:
        f.add(both(cone((.655, -.058, 1.479), (.70, -.06, 1.478), .034, .034, ((0, 0, 1), .8)), lambda x, y, z: np.abs(x - .672) - .02), .004); swell(f, lambda x, y, z: sm(.0025, 0, np.abs(x - .694)) * -1., .0022)
        f.add(slab((.812, -.07, 1.4925), (.013, .046, .0045), .0045), .006); swell(f, crumple(60, 4), .0007); swell(f, folds(38, 6), .0008)
    else: swell(f, crumple(80, 4), .0004)
    return Piece('glove' if gloved else 'hand', tee(f.mesh('hand')), 'glove' if gloved else 'skin', 420, w='hand', mirror=True, lod=(.4, .13))
def head_field(vox=.0021, grow=0.0, plain=False):
    f = Field((-.115, -.165, 1.44), (.115, .125, 1.825), vox); g = grow
    f.add(ball((0, -.032, 1.698), (.0765, .098, .0885))).add(cone((0, -.005, 1.625), (0, .036, 1.580), .060, .029), .035).add(cone((.03, -.02, 1.60), (.012, .04, 1.576), .030, .018), .02, True)
    f.add(ball((.037, .031, 1.643), (.021, .022, .02)), .02, True).add(cone((.034, .024, 1.635), (.020, .038, 1.585), .021, .016), .03, True).add(cone((0, .052, 1.655), (0, .045, 1.60), .028, .026), .02).add(cone((0, -.05, 1.46), (0, -.032, 1.60), .062, .056), .025)
    f.add(cone((-.030, .054, 1.688), (.030, .054, 1.688), .0125, .0125), .012).add(cone((0, .064, 1.676), (0, .083, 1.638), .0075, .0105), .010)
    if plain: f.add(cone((0, .02, 1.70), (0, .035, 1.60), .06, .045), .05)
    else:
        f.add(ball((.0105, .072, 1.6335), .0085), .005, True).cut(ball((.0325, .076, 1.6695), (.0165, .013, .0095)), .010, True)
        f.add(cone((.017, .0565, 1.6765), (.047, .043, 1.6745), .0058, .005), .004, True).add(cone((.019, .0565, 1.6630), (.045, .0445, 1.6635), .0050, .0045), .004, True)
        f.add(ball((0, .0665, 1.605), (.021, .0085, .0055)), .006).add(ball((0, .0655, 1.5955), (.018, .0085, .0055)), .006).cut(cone((-.024, .074, 1.6003), (.024, .074, 1.6003), .0028, .0028), .003).add(ball((0, .052, 1.572), (.017, .015, .014)), .014)
        f.add(ball((.0785, -.034, 1.655), (.0075, .017, .030)), .006, True).cut(ball((.087, -.030, 1.657), (.006, .009, .017)), .004, True)
    if grow: f.d -= grow
    return f
def eye_hole(x, y, z): return slab((0, .09, 1.6715), (.058, .05, .0185), .016)(x, y, z)
def around(f, inner, thick): f.d = np.maximum(f.d - thick, -(f.d - inner)).astype(np.float32); return f
def crop(f, g): f.d = np.maximum(f.d, np.broadcast_to(g(*f.pts()), f.d.shape)).astype(np.float32); return f

def cloth_piece(k, n):
    """The draped cloth, thickened at its edges and given seams, pockets and small creases."""
    o = load(k); P = arr(o); smooth(o, 1, .4); x, y, z = P.T; no = np.empty(len(P) * 3, np.float32); o.data.vertices.foreach_get('normal', no); arm = (np.c_[np.abs(x), y, z] - A(EL2)) @ A((DU + DL).normalized()); g = lambda v, c, w: np.exp(-((v - c) / w) ** 2)
    m = (g(z, .575, .085) * .9 + g(z, .86, .07) * .7 + g(z, .36, .08) * .6) if k == 'trousers' else g(arm, 0, .07) * (np.abs(x) > .24) * .9 + g(z, 1.08, .07) * (np.abs(x) < .2) * .6; put(o, arr(o) + no.reshape(-1, 3) * (m * .0065 * (folds(9, 61)(x * .45, y * .45, z * 1.25) + .3))[:, None]); lo = o.copy(); lo.data = o.data.copy(); bpy.context.collection.objects.link(lo)
    apply(o, 'SUBSURF', levels=2, render_levels=2); P = arr(o); no = np.empty(len(P) * 3, np.float32); o.data.vertices.foreach_get('normal', no); no = no.reshape(-1, 3); x, y, z = P.T; ax = np.abs(x); d = folds(24, 3)(x, y, z) * .0007 + folds(48, 8)(x, y, z) * .0003; line = lambda e, w=.0022: -np.exp(-(e / w) ** 2)
    q = np.c_[ax, y, z]; tu = (q - A(SH)) @ A(DU); armz = (tu > .05) & (ax > .19); height = np.zeros(len(P))
    def pocket(c, hx, hz, flap, ny, th=.006):
        """Sewn-on patch: c is where on the cloth, ny the way it faces."""
        r = q - A(c); Zs = V((0, 0, 1)); N = V(ny).normalized(); U = N.cross(Zs).normalized(); u, v = r @ A(U), r @ A(U.cross(N) * -1); u = u; ok = (no * np.where(x[:, None] < 0, [-1, 1, 1], [1, 1, 1])) @ A(N) > .1; e = np.maximum(np.abs(u) - hx, np.abs(v) - hz); H = sm(.003, -.004, e) * th * (1 + .25 * crumple(20, 9)(x, y, z)); H += line(np.abs(e + .006), .0012) * .0012
        s = np.sign((U.cross(N) * -1).z) or 1; e2 = np.maximum(np.abs(u) - hx - .003, np.abs(v * s - hz + flap / 2) - flap / 2 - .002); H = np.maximum(H, sm(.002, -.002, e2) * (th + .004)); H += line(np.abs(e2 + .005), .0012) * .001; return np.where(ok & (np.linalg.norm(r, axis=1) < .2), H, 0)
    if k == 'trousers': height += pocket((.205, .0, .70), .07, .09, .055, (1, .12, 0)) + line(np.where(ax > .1, y - .0, 1)) * .0015 * (ax > .12) + line(np.where(ax < .09, y + .01, 1)) * .0012 * (z < .8) + pocket((.10, .12, .575), .055, .085, .0, (0.05, 1, 0), .0035)
    else:
        height += line(np.where((y > 0) & (tu < .06), x - .004, 1)) * .0016 + sm(.022, .018, np.abs(x - .012)) * (y > .03) * (z < 1.5) * .0022 * (tu < .08) + line(np.where(tu < .1, (tu + .02 + .0), 1), .003) * .002 + pocket((.09, .13, 1.36), .055, .065, .05, (0, 1, 0)) * (tu < 0) + pocket((.10, .15, .95), .07, .075, .05, (0, 1, 0)) * (k == 'jacket')
        height += pocket((.305, -.03, 1.40), .05, .06, .04, (1, .1, .55)) * 1
    # hems: a doubled edge with stitching
    bm = bmesh.new(); bm.from_mesh(o.data); kd = KDTree(len(P)); eds = [v for v in bm.verts if v.is_boundary]
    for v in eds: kd.insert(v.co, v.index)
    kd.balance(); bd = A([kd.find(v.co)[2] for v in bm.verts]); bm.free(); w = .018 if k != 'jacket' else .03; height += sm(w, w - .002, bd) * .0014 + line(bd - w + .004, .0014) * .001
    put(o, P + no * (d + height)[:, None]); smooth(o, 1, .3)
    # edges turn inwards, so nobody looks into a paper-thin sleeve
    active(lo); bm = bmesh.new(); bm.from_mesh(lo.data); bm.normal_update(); lo2 = lo; ed = [e for e in bm.edges if e.is_boundary]; bm.to_mesh(lo.data); bm.free(); lo2 = lo; apply(lo2, 'DECIMATE', ratio=min(1, n * .93 / tris(lo2)))
    for q_ in (lo2, o):
        bm = bmesh.new(); bm.from_mesh(q_.data); bm.normal_update(); ed = [e for e in bm.edges if e.is_boundary]; g = bmesh.ops.extrude_edge_only(bm, edges=ed); nv = [v for v in g['geom'] if isinstance(v, bmesh.types.BMVert)]; base = {}
        for v in nv:
            m = [e.other_vert(v) for e in v.link_edges if e.other_vert(v) not in nv]; base[v] = m[0].normal.copy() if m else V()
        for v, nn in base.items(): v.co -= nn * .014
        bm.to_mesh(q_.data); bm.free()
    return Piece(k, o, 'cloth', n, lo=lo2, lod=(.33, .085), fuzz=1)

def the_man():
    part('jacket', cloth_piece('jacket', 2300)); part('shirt', cloth_piece('shirt', 1900)); part('trousers', cloth_piece('trousers', 1900))
def limbs():
    part('gloves', hand(True)); part('hands', hand(False))
    f = Field((.40, -.13, 1.40), (.72, .02, 1.55), .0028); f.add(cone(P3(EL), (.51, -.058, 1.479), .043, .0445), 0).add(cone((.51, -.058, 1.479), P3(WR), .0445, .0275, ((0, 0, 1), .85)), .02); swell(f, crumple(26, 2), .0012); part('forearms', Piece('forearms', tee(f.mesh('fa')), 'skin', 150, mirror=True, lod=(.4, .2)))
    # boots
    B = Field((.02, -.15, -.01), (.22, .24, .34), .0024); B.add(cone((.0978, -.026, .15), (.0978, -.022, .285), .050, .060)).add(ball((.099, -.055, .060), (.040, .045, .05)), .02).add(cone((.099, -.045, .075), (.121, .115, .046), .041, .040, ((0, 0, 1), .86)), .02).add(ball((.1235, .142, .044), (.043, .048, .032)), .015).add(cone((.0985, -.02, .15), (.113, .07, .075), .046, .040), .02); crop(B, lambda x, y, z: .024 - z)
    swell(B, lambda x, y, z: sum(sm(.004, .001, np.abs(z - (.085 + i * .024) + (y - .05) * -.55)) for i in range(8)) * sm(.034, .028, np.abs(x - .1)) * (y > .0) - .5 * sm(.003, 0, np.abs(np.abs(x - .104) - .036)) * (y > -.02) * (z > .07) - sm(.0025, 0, np.abs(y - .115 + (z - .04) * .4)) * (z < .1), .0024); swell(B, folds(24, 5), .0014); swell(B, lambda x, y, z: sm(.012, .008, np.abs(z - .278)), .004)
    foot = lambda x, y, z: np.minimum(cone((.0985, -.052, 0), (.111, .05, 0), .043, .040)(x, y, z * 0), cone((.111, .05, 0), (.1245, .142, 0), .042, .0485)(x, y, z * 0)); S = Field((.02, -.15, -.02), (.22, .24, .06), .0024); S.add(both(foot, lambda x, y, z: np.abs(z - .016) - .016)); swell(S, lambda x, y, z: ((np.sin(y * 420) > .2) * 1.) * (z < .014), .003)
    part('boots', Piece('boot', B.mesh('boot'), 'boot', 330, mirror=True, lod=(.35, .12)), Piece('sole', S.mesh('sole'), 'rubber', 110, mirror=True, lod=(.45, .22)))

def heads():
    f = head_field(); f.d = np.maximum(f.d, 1.465 - f.pts()[2]).astype(np.float32); part('head', Piece('head', f.mesh('head', 0, 4), 'skin', 1150, w='head', lod=(.34, .09)))
    f = Field((-.06, .02, 1.645), (.06, .08, 1.695), .0014); f.add(ball((.0325, .0462, 1.6695), .0125), 0, True); part('eyes', Piece('eyes', f.mesh('eyes'), 'eye', 90, w='head', small=True), prims('iris', 'black', [('tube', (s * .0325, .0556, 1.6695), (s * .0328, .0592, 1.6695), .0064, .0050, 8) for s in (1, -1)], w='head', small=True))
    f = Field((-.06, .03, 1.67), (.06, .09, 1.71), .0014); f.add(cone((.012, .0680, 1.6860), (.030, .0675, 1.6895), .0046, .0046), .002, True).add(cone((.030, .0675, 1.6895), (.047, .0545, 1.6875), .0046, .0030), .002, True); swell(f, crumple(160, 3), .0012); part('brows', Piece('brows', f.mesh('brows'), 'hair', 40, w='head', small=True))
    f = head_field(.0021, 0, True); swell(f, folds(24, 12), .0022); f.d -= .0055; f.cut(eye_hole, .003); crop(f, lambda x, y, z: 1.495 - z); swell(f, lambda x, y, z: sm(.0045, .002, np.abs(eye_hole(x, y, z) - .004)) * (y > .02), .0016); part('mask', Piece('mask', f.mesh('mask'), 'mask', 640, w='head', lod=(.36, .12)))
    f = head_field(); swell(f, lambda x, y, z: np.abs(crumple(130, 6)(x, y, z)), .0030); f.d -= .0030; mouth = ball((0, .075, 1.601), (.021, .03, .0075)); crop(f, lambda x, y, z: np.maximum(np.maximum(z - 1.6255 - np.abs(x) * .55, 1.548 - z), np.maximum(-.022 - y, -mouth(x, y, z)))); part('beard', Piece('beard', f.mesh('beard'), 'hair', 400, w='head', small=True))
    f = Field((-.115, -.165, 1.60), (.115, .09, 1.82), .0022); f.add(ball((0, -.034, 1.702), (.0795, .101, .089))); swell(f, lambda x, y, z: np.abs(crumple(150, 6)(x, y, z)), .0026); crop(f, lambda x, y, z: np.maximum(1.715 - z + np.clip(-y, 0, .06) * -1.1 + np.clip(.0 - y - .06, 0, 1) * .0, y - .055 + (z - 1.74) * .3)); part('hair', Piece('hair', f.mesh('hair'), 'hair', 260, w='head', small=True))
    # scarf wound round the neck; and the same pulled up over the nose
    for up in (False, True):
        f = Field((-.16, -.20, 1.43), (.16, .15, 1.68), .003); a = np.linspace(0, 2 * math.pi, 25)
        for j, (z, r, t) in enumerate([(1.505, .098, .024), (1.535, .088, .026), (1.56, .082, .022)]):
            for i in range(24): c = lambda q: (r * .92 * math.sin(q), -.042 + r * (1.0 + .12 * (math.cos(q) > 0)) * math.cos(q), z + .012 * math.sin(q * 2 + j) + (.0 if j else -.012 * max(0, math.cos(q)))); f.add(cone(c(a[i]), c(a[i + 1]), t, t), .012)
        if up: h = head_field(.003, .0, True); x, y, z = f.pts(); X = np.stack(np.broadcast_arrays(x, y, z), -1).reshape(-1, 3); e = h.at(X).reshape(f.d.shape) - .009; e = np.maximum(e, np.maximum(z - 1.652 + np.abs(x) * .12, 1.50 - z)); f.d = np.minimum(f.d, e).astype(np.float32)
        swell(f, folds(14, 21), .006); swell(f, folds(30, 22), .0025); part('wrap' if up else 'scarf', Piece('wrap' if up else 'scarf', f.mesh('scarf'), 'scarf', 460, w=(0, -.03, 1.585) if up else (0, -.03, 1.51), lod=(.35, .1)))
    # glasses and goggles sit on the face; the lens is its own piece
    for n, z0, h, t in (('glasses', 1.6695, .0165, .011), ('goggles', 1.672, .027, .020)):
        f = head_field(.002, 0, True); around(f, t - .0025 if h < .02 else .002, t); m = slab((0, .06, z0), (.062 if h < .02 else .066, .06, h), h * .6); l = copy.copy(f); crop(l, lambda x, y, z: m(x, y, z) + (.0 if h < .02 else .0045)); nose = cone((0, .02, 1.64), (0, .12, 1.655), .016, .012); l.cut(nose); L = Piece(n + '-lens', l.mesh('lens'), 'lens', 130, w='head', small=h < .02)
        r = head_field(.002, 0, True); around(r, .001, t + .003 if h > .02 else t + .0012); strap = slab((0, -.03, z0 + .004), (.12, .12, .004 if h < .02 else .013), .002); rim = lambda x, y, z: np.maximum(m(x, y, z) - .003, -(m(x, y, z) + (.002 if h < .02 else .005))); crop(r, lambda x, y, z: np.minimum(rim(x, y, z), np.maximum(strap(x, y, z), y - .045))); g = np.broadcast_to(r.pts()[1], r.d.shape); part(n, L, Piece(n + '-frame', r.mesh('frame'), 'black', 240 if h < .02 else 460, w='head', small=h < .02))

def rim(*pts): Y, Z = zip(*sorted(pts)); return lambda y: np.interp(y, Y, Z)
def helmets():
    C = (0, -.036, 1.703); LO, HI = (-.15, -.20, 1.56), (.15, .16, 1.86)
    def dome(r, cut, vox=.0024, inner=.011):
        f = Field(LO, HI, vox); f.add(ball(C, r)); f.cut(ball(C, tuple(q - inner for q in r)), 0); crop(f, lambda x, y, z: cut(y) - z); return f
    ha = rim((-.17, 1.640), (-.11, 1.648), (-.065, 1.700), (-.02, 1.716), (.02, 1.713), (.06, 1.705), (.10, 1.709)); f = dome((.112, .133, .112), ha); swell(f, folds(15, 31), .0019); swell(f, crumple(24, 32), .0012); swell(f, seam(0, .055), .0016); swell(f, seam(0, -.055), .0016); swell(f, lambda x, y, z: sm(.003, .0, np.abs(z - ha(y) - .012)) * -1., .0014)
    bits = prims('helmet_a-rail', 'black', [('box', (.1085, -.034, 1.735), (.0055, .040, .010)), ('box', (-.1085, -.034, 1.735), (.0055, .040, .010)), ('box', (0, .097, 1.742), (.020, .006, .020), .32), ('box', (0, .102, 1.752), (.012, .006, .010), .32)], w='head', small=True)
    batt = pouch('helmet_a-pack', .07, .045, .024, 'web', 50, 0, at=[Matrix.Translation((0, -.166, 1.722)) @ Matrix.Rotation(math.pi, 4, 'Z') @ Matrix.Rotation(-.35, 4, 'X')], small=True); batt.w = 'head'
    part('helmet_a', Piece('helmet_a', f.mesh('ha'), 'cover', 620, w='head', lod=(.36, .13)), bits, batt)
    f = Field((.03, -.12, 1.56), (.15, .13, 1.76), .002); f.add(slab((.092, -.030, 1.664), (.018, .029, .037), .014)); f.add(slab((.108, -.030, 1.664), (.004, .019, .026), .004), .003); f.add(cone((.100, -.012, 1.640), (.045, .092, 1.601), .0028, .0026), .002).add(cone((.052, .088, 1.601), (.030, .096, 1.600), .0058, .0058), .002); hs = Piece('headset-cup', f.mesh('cup'), 'paint', 170, w='head', lod=(.4, .16))
    f2 = Field((-.15, -.06, 1.56), (-.05, .0, 1.76), .002); f2.add(slab((-.092, -.030, 1.664), (.018, .029, .037), .014)).add(slab((-.108, -.030, 1.664), (.004, .019, .026), .004), .003); part('headset', hs, Piece('headset-cup2', f2.mesh('cup2'), 'paint', 110, w='head', lod=(.4, .16)))
    f = Field((-.13, -.10, 1.49), (.13, .16, 1.78), .003); f.add(cone((0, -.02, 1.76), (0, -.02, 1.76), .001, .001)); b = Field((-.115, -.165, 1.50), (.115, .125, 1.825), .0021); b.d = head_field(.0021, 0, True).d[:1].repeat(1, 0) if False else b.d; h = head_field(.0021, 0, True); around(h, .0055, .0090); crop(h, lambda x, y, z: np.minimum(np.maximum(np.abs(y - .012 - (1.70 - z) * .22) - .0085, z - 1.735), np.maximum(np.abs(y + .055 - (1.70 - z) * -.35) - .008, np.maximum(z - 1.735, 1.61 - z)))); part('strap', Piece('strap', h.mesh('strap'), 'black', 170, w='head', small=True))
    hb = rim((-.18, 1.632), (-.12, 1.636), (-.06, 1.650), (.0, 1.655), (.035, 1.668), (.06, 1.700), (.11, 1.712))
    f = dome((.116, .137, .113), hb); swell(f, lambda x, y, z: sm(.016, .0, z - hb(y)), .0035); swell(f, folds(13, 41), .0021); swell(f, seam(0, 0), .0018); g = Field(LO, HI, .0024); g.add(ball(C, (.1185, .1395, .1155))); g.cut(ball(C, (.114, .135, .111))); crop(g, lambda x, y, z: np.abs(z - 1.724 - y * .10) - .0105); part('helmet_b', Piece('helmet_b', f.mesh('hb'), 'cover', 640, w='head', lod=(.36, .13)), Piece('helmet_b-band', g.mesh('hband'), 'web', 150, w='head', small=True))
    hc = rim((-.2, 1.640), (-.10, 1.640), (0, 1.652), (.06, 1.690), (.12, 1.700)); f = dome((.121, .145, .118), hc); swell(f, lambda x, y, z: sm(.010, .0, z - hc(y)), .0070); part('helmet_steel', Piece('helmet_steel', f.mesh('hs'), 'paint', 460, w='head', lod=(.36, .15)))
    f = Field(LO, (.15, .22, 1.86), .0022); f.add(ball((0, -.034, 1.716), (.088, .110, .090))); crop(f, lambda x, y, z: 1.700 + np.clip(-y - .05, 0, 1) * -.15 - z); f.add(both(ball((0, .075, 1.69), (.075, .092, .03)), lambda x, y, z: .055 - y, lambda x, y, z: np.abs(z - 1.712 + (y - .06) * .28 + x * x * 3.2) - .0035), .004); swell(f, seam(0, 0), .0015); swell(f, seam(0, .05), .0012); swell(f, seam(0, -.05), .0012); swell(f, folds(18, 43), .0016); part('cap', Piece('cap', f.mesh('cap'), 'cover', 360, w='head', lod=(.4, .15)))
    f = Field(LO, HI, .0022); f.add(ball((0, -.036, 1.712), (.086, .108, .088))); fold = rim((-.15, 1.655), (-.03, 1.668), (.08, 1.700)); crop(f, lambda x, y, z: fold(y) - z); swell(f, lambda x, y, z: sm(.040, .036, z - fold(y)), .005); swell(f, lambda x, y, z: np.sin(np.arctan2(x, y + .036) * 90), .0011); swell(f, crumple(16, 44), .003); part('beanie', Piece('beanie', f.mesh('beanie'), 'mask', 320, w='head', lod=(.4, .15)))
    f = Field(LO, HI, .0022); f.add(ball((0, -.036, 1.705), (.095, .117, .099))); ht = rim((-.16, 1.62), (-.03, 1.60), (.03, 1.63), (.055, 1.700), (.1, 1.71)); crop(f, lambda x, y, z: ht(y) - z)
    for x0 in (-.062, -.021, .021, .062): f.add(both(ball((x0, -.036, 1.708), (.017, .127, .107)), lambda x, y, z: 1.70 - z), .005)
    f.add(slab((.094, -.028, 1.652), (.017, .034, .042), .015), .006, True); swell(f, folds(22, 45), .0014); part('helmet_tank', Piece('helmet_tank', f.mesh('ht'), 'black', 620, w='head', lod=(.38, .14)))
    # ragged hood and cape of netting with strips of cloth
    f = Field((-.36, -.32, 1.18), (.36, .22, 1.90), .005); f.add(ball((0, -.045, 1.712), (.128, .150, .125))).add(cone((0, -.08, 1.50), (0, -.06, 1.66), .15, .12), .05).add(cone((.05, -.075, 1.49), P3(SH + V((0, -.01, .02))), .105, .10), .05, True).add(both(shell(.045, .10), lambda x, y, z: y + .03, lambda x, y, z: 1.24 - z), .04); f.cut(ball((0, .10, 1.645), (.078, .15, .095)), .02); f.cut(ball((0, -.03, 1.655), (.085, .105, .115)), .0); swell(f, crumple(9, 51), .010); g = biggest(f.mesh('ghillie-lo', -.002, 2)); apply(g, 'DECIMATE', ratio=1500 / tris(g)); swell(f, lambda x, y, z: np.abs(crumple(30, 52)(x, y, z)) * 2 - .8, .009); part('ghillie', Piece('ghillie', biggest(f.mesh('ghillie', 0, 1)), 'cover', 1500, lo=g, lod=(.33, .1), fuzz=1.6))

def vests():
    LO, HI = (-.27, -.27, .90), (.27, .27, 1.60); zz = lambda a, b: (lambda x, y, z: np.maximum(a - z, z - b)); xx = lambda w: (lambda x, y, z: np.abs(x) - w)
    corner = lambda x, y, z: (np.abs(x) - .150) * .75 + (z - 1.345) * .75
    def carrier(name, slot, thick, w, lo, hi, cum, budget, seed, collar=False):
        f = Field(LO, HI, .0032); pl = both(shell(.004, thick), xx(w), zz(lo, hi), corner, lambda x, y, z: .02 - y); bk = both(shell(.004, thick), xx(w), zz(lo, hi + .02), corner, lambda x, y, z: y + .05); f.add(pl).add(bk); f.add(both(shell(.002, .016), zz(*cum)), .004)
        for a, b in (((.098, .128, 1.37), (.107, .050, 1.500)), ((.107, .050, 1.500), (.108, -.06, 1.540)), ((.108, -.06, 1.540), (.105, -.182, 1.41))): f.add(cone(a, b, .030, .030, ((0, .35, 1) if a[1] < .1 else (0, 1, .4), .42)), .008, True)
        if collar: f.add(both(cone((0, -.055, 1.47), (0, -.045, 1.60), .118, .108), lambda x, y, z: -cone((0, -.055, 1.45), (0, -.045, 1.62), .099, .09)(x, y, z), zz(1.50, 1.578), lambda x, y, z: y - .035), .008)
        web = rows(lo + .03, .0381, .025, 7); swell(f, lambda x, y, z: web(x, y, z) * (np.abs(x) < w - .012) * (z < 1.36), .0020); swell(f, lambda x, y, z: -sm(.0022, 0, np.abs(np.abs(x) - w + .008)), .0014); swell(f, crumple(9, seed), .0030); swell(f, folds(16, seed + 1), .0017); return Piece(name, f.mesh(name), slot, budget, lod=(.33, .1), w='trunk')
    part('carrier_a', carrier('carrier_a', 'carrier', .043, .142, 1.115, 1.425, (1.135, 1.245), 980, 61)); part('carrier_b', carrier('carrier_b', 'carrier', .050, .158, 1.075, 1.440, (1.10, 1.28), 1050, 71, True))
    # magazine pouches in two shapes, set along the front
    f = box_field((0, .02, .01), (.042, .025, .105), .0021, .01); f.add(slab((0, .018, -.012), (.037, .017, .066), .010)); f.add(slab((0, .018, .058), (.028, .011, .030), .004), .002); f.add(slab((0, .034, -.012), (.011, .006, .060), .003), .001); swell(f, crumple(26, 81), .0013); swell(f, lambda x, y, z: sm(.0035, .001, np.abs(z - .032)), .0014); M = f.mesh('mag'); row = lambda z, g, xs: [tilt(x, z, g) for x in xs]; J = lambda n, at, **k: Piece(n, M, 'web', 100, w='rigid', at=at, **k)
    part('mags_a', J('mags_a', row(1.165, .043, (-.088, 0, .088)))); part('mags_b', pouch('mags_b', .080, .150, .042, 'web', 90, .42, row(1.150, .050, (-.105, -.0, .105)), seed=5)); part('mags_side', pouch('mags_side', .078, .135, .040, 'web', 84, .4, [side(62, 1.165, .016), side(-62, 1.165, .016)], seed=8))
    # chest rig for those who travel light
    f = Field(LO, HI, .0032); f.add(both(shell(.002, .012), zz(1.115, 1.245), lambda x, y, z: -.055 - y)); f.add(both(shell(.002, .009), lambda x, y, z: np.abs(z - 1.19) - .013), .002)
    for s in (1, -1): f.add(both(shell(.002, .009), lambda x, y, z: np.abs((x * s - .095) + (1.42 - z) * -.02 * (y > 0) + np.where(y < 0, (1.46 - z) * .78, 0)) - .017, zz(1.18, 1.56)), .001)
    for a, b in (((.095, .10, 1.41), (.10, .03, 1.512)), ((.10, .03, 1.512), (.10, -.06, 1.540)), ((.10, -.06, 1.540), (.09, -.165, 1.45))): f.add(cone(a, b, .019, .019, ((0, .35, 1) if a[1] < .08 else (0, 1, .5), .35)), .004, True)
    part('rig', Piece('rig', f.mesh('rig'), 'web', 620, w='trunk', lod=(.36, .12)), pouch('rig-mags', .082, .140, .040, 'web', 90, .42, row(1.175, .010, (-.132, -.045, .045, .132)), seed=12))
    # extra armour: sides, shoulders, groin
    f = Field((.0, -.20, 1.05), (.33, .16, 1.62), .003); f.add(both(shell(.018, .040), slab((.21, -.015, 1.19), (.07, .080, .082), .02))); D0 = V((-.012, 0, -.024)); pad = both(cone(P3(SH + D0 + DU * -.01), P3(mix(SH, EL2, .55)), .097, .094), lambda x, y, z: -cone(P3(SH + D0), P3(mix(SH, EL2, .55)), .076, .076)(x, y, z), lambda x, y, z: -((x - SH.x) * .87 + (z - SH.z) * .5 + .012), lambda x, y, z: (x - SH.x) * DU.x + (y - SH.y) * DU.y + (z - SH.z) * DU.z - .165); f.add(pad); swell(f, rows(1.12, .038, .025, 11), .0015); swell(f, crumple(10, 91), .003)
    g = Field((-.13, .02, .80), (.13, .26, 1.10), .003); g.add(both(shell(.030, .044), lambda x, y, z: np.abs(x) - .098 + np.clip(.95 - z, 0, 1) * .55, zz(.845, 1.075), lambda x, y, z: .03 - y)); swell(g, crumple(9, 93), .004); swell(g, rows(.90, .038, .025, 5), .0015); part('armour', Piece('armour-side', f.mesh('armour'), 'carrier', 330, mirror=True, lod=(.35, .13)), Piece('armour-groin', g.mesh('groin'), 'carrier', 150, w='hang', lod=(.4, .2)))
    # belt and what hangs from it
    f = Field((-.27, -.27, .97), (.27, .27, 1.10), .003); f.add(both(shell(.004, .015), zz(1.012, 1.058))); swell(f, lambda x, y, z: sm(.004, .001, np.abs(np.abs(z - 1.035) - .010)), .0015); hip = lambda *a: [side(x, 1.02, .016) for x in a]
    part('belt', Piece('belt', f.mesh('belt'), 'web', 200, w=(0, 0, 1.035), lod=(.5, .3)), pouch('belt-kit', .125, .105, .058, 'web', 90, .4, hip(-118), seed=15), pouch('belt-small', .065, .095, .042, 'web', 70, .45, hip(78, -78), seed=16), pouch('belt-dump', .15, .15, .052, 'web', 100, .15, [side(128, .995, .016)], seed=17))
    part('mags_drum', pouch('mags_drum', .155, .150, .078, 'web', 110, .3, [tilt(-.075, 1.16, .043), side(70, 1.05, .016)], seed=19)); part('medic', pouch('medic', .155, .165, .062, 'green', 110, 0, [side(-72, 1.09, .016)], seed=21), prims('medic-mark', 'white', [('box', (0, .066, 0), (.044, .0016, .014)), ('box', (0, .066, 0), (.014, .0017, .044))], at=[side(-72, 1.09, .016)]))
    r = tilt(.088, 1.315, .043); part('radio', pouch('radio-pouch', .066, .115, .036, 'web', 64, 0, [r], seed=23), prims('radio', 'black', [('box', (0, .018, .070), (.024, .013, .030)), ('tube', (.015, .018, .09), (.017, .010, .30), .0048, .003, 6), ('box', (-.012, .018, .104), (.006, .006, .006))], at=[r], small=True)); part('radio_l', prims('radio_l', 'black', [('box', (0, .016, .0), (.025, .014, .062)), ('tube', (.015, .016, .06), (.018, .010, .27), .0048, .003, 6)], at=[tilt(-.100, 1.30, .012)]))
    b = tilt(0, 1.275, .052); part('binoculars', prims('binoculars', 'black', [('tube', (s * .034, .030, -.055), (s * .034, .030, .035), .025, .020, 10) for s in (1, -1)] + [('tube', (s * .034, .030, .035), (s * .034, .030, .070), .016, .016, 10) for s in (1, -1)] + [('box', (0, .030, .01), (.02, .010, .024))], at=[b]))
    part('tourniquet', prims('tourniquet', 'black', [('box', (0, .008, 0), (.020, .008, .052)), ('tube', (0, .020, -.045), (0, .020, .03), .0045, .0045, 6)], at=[tilt(-.085, 1.355, .044)], small=True), prims('tourniquet-tip', 'tan', [('box', (0, .010, .058), (.0205, .0085, .012))], at=[tilt(-.085, 1.355, .044)], small=True))
    f = Field((.0, -.02, .44), (.2, .2, .72), .0026); f.add(both(cone((.100, .012, .72), (.0995, .005, .46), .110, .102), lambda x, y, z: -cone((.100, .012, .72), (.0995, .005, .46), .096, .088)(x, y, z), slab((.10, .11, .585), (.066, .085, .088), .03))); f.add(slab((.10, .118, .585), (.040, .012, .055), .012), .01); swell(f, seam(2, .60, .003), .003); part('kneepads', Piece('kneepad', f.mesh('knee'), 'black', 120, w='knee', mirror=True, lod=(.45, .25)))

def packs():
    def bag(name, w, h, d, z, slot, seed, n=420, lid=True, at=None):
        y0 = front(0, z, .050, True); c = (0, y0 - d / 2 + .012, z); f = box_field(c, (w / 2, d / 2, h / 2), .0042, .05); f.add(slab(c, (w / 2, d / 2, h / 2), min(w, d) * .30)); f.add(slab((0, c[1] - d * .36, z - h * .20), (w * .39, d * .30, h * .25), .035), .008)
        if lid: f.add(slab((0, c[1] - .004, z + h * .43), (w * .515, d * .53, h * .10), .03), .006)
        swell(f, crumple(6, seed), .008); swell(f, folds(10, seed + 1), .0050); swell(f, folds(22, seed + 2), .0020); swell(f, rows(z - h * .32, .05, .024, 3), .002)
        for s in (1, -1): f.add(slab((s * w * .27, c[1] - .006, z + .02), (.013, d / 2 + .004, h / 2 * .93), .004), .001)
        swell(f, lambda x, y, z: -sm(.003, 0, np.abs(z - c[2] - h * .12)) * (y < c[1]), .003); return Piece(name, f.mesh(name), slot, n, w='pack', lod=(.34, .12)), c
    def straps(name, slot='pack'):
        f = Field((-.2, -.26, 1.05), (.2, .24, 1.66), .0036)
        for a, b in (((.158, .100, 1.17), (.128, .152, 1.34)), ((.128, .152, 1.34), (.122, .075, 1.505)), ((.122, .075, 1.505), (.120, -.05, 1.560)), ((.120, -.05, 1.560), (.11, -.19, 1.47))): f.add(cone(a, b, .025, .025, ((0, 1, .1) if a[1] > .09 and b[1] > .1 else (0, .45, 1), .34)), .008, True)
        return Piece(name, f.mesh(name), slot, 220, w='trunk', lod=(.4, .2))
    p, c = bag('pack', .29, .42, .15, 1.31, 'pack', 101); part('pack', p, straps('pack-straps'))
    p, c = bag('rucksack', .35, .54, .22, 1.29, 'pack', 111, 520); side_p = pouch('rucksack-side', .15, .24, .075, 'pack', 90, .25, [Matrix.Translation((s * .17, c[1], 1.22)) @ Matrix.Rotation(-s * math.pi / 2, 4, 'Z') for s in (1, -1)], seed=33, vox=.0036); side_p.w = 'pack'
    f = Field((-.30, c[1] - .12, 1.54), (.30, c[1] + .14, 1.76), .0036); f.add(cone((-.235, c[1], 1.645), (.235, c[1], 1.645), .062, .062)); swell(f, lambda x, y, z: np.sin(np.arctan2(y - c[1], z - 1.645) * 1.0 + np.hypot(y - c[1], z - 1.645) * 420) * (np.abs(x) > .225), .005); swell(f, lambda x, y, z: -sm(.012, .008, np.abs(np.abs(x) - .13)), .006); swell(f, crumple(12, 115), .004); mat = Piece('rucksack-mat', f.mesh('mat'), 'mat', 130, w='pack', lod=(.5, .3)); part('rucksack', p, side_p, mat, PARTS['pack'][1])
    p, c = bag('pack_medic', .33, .44, .19, 1.31, 'green', 121); y = c[1] - .19 / 2 - .036; part('pack_medic', p, prims('pack_medic-mark', 'white', [('box', (0, y, 1.225), (.075, .010, .026)), ('box', (0, y, 1.225), (.026, .0102, .075))], w='pack'), PARTS['pack'][1])
    p, c = bag('pack_radio', .27, .40, .13, 1.30, 'pack', 131); X = .115; part('pack_radio', p, prims('pack_radio-set', 'paint', [('box', (.02, c[1], 1.525), (.105, .045, .035)), ('tube', (X, c[1], 1.54), (X, c[1], 1.62), .009, .007, 8), ('tube', (X, c[1], 1.62), (X + .03, c[1] - .05, 2.42), .0055, .0030, 6), ('box', (-.07, c[1] - .01, 1.575), (.018, .02, .016)), ('tube', (-.03, c[1], 1.56), (-.03, c[1], 1.578), .010, .010, 8)], w='pack'), PARTS['pack'][1])
    y = front(0, 1.3, .050, True) - .075; f = Field((-.19, y - .13, 1.0), (.19, y + .12, 1.56), .004); f.add(slab((0, y, 1.27), (.135, .066, .225), .04)); swell(f, crumple(8, 141), .006); swell(f, folds(12, 142), .004); swell(f, lambda x, y, z: sm(.016, .012, np.abs(z - 1.18)) + sm(.016, .012, np.abs(z - 1.38)), .003); tubes = []; tips = []
    for x, dy, h in ((-.078, 0, 1.52), (0, -.012, 1.56), (.078, .004, 1.50)): tubes += [('tube', (x, y + dy, h - .16), (x, y + dy, h + .02), .021, .021, 8), ('tube', (x, y + dy, h + .02), (x, y + dy, h + .09), .021, .0425, 10), ('tube', (x, y + dy, h + .09), (x, y + dy, h + .15), .0425, .0425, 10), ('tube', (x, y + dy, h + .15), (x, y + dy, h + .29), .0425, .011, 10), ('tube', (x, y + dy, h + .29), (x, y + dy, h + .315), .008, .008, 6)]
    part('pack_rockets', Piece('pack_rockets', f.mesh('quiver'), 'pack', 260, w='pack', lod=(.4, .16)), prims('pack_rockets-tips', 'paint', tubes, w='pack'), PARTS['pack'][1])

def bands():
    J, S, T = [BVHTree.FromPolygons([tuple(v.co) for v in o.data.vertices], [tuple(p.vertices) for p in o.data.polygons]) for o in (load('jacket'), load('shirt'), load('trousers'))]
    def ring(bvh, c, ax, w, off=.007, k=14):
        c, ax = V(c), V(ax).normalized(); u = ax.orthogonal().normalized(); v = ax.cross(u); P, F, rr, dd = [], [], [], []
        for j in (-1, 1):
            for i in range(k): d = u * math.cos(i / k * 6.2832) + v * math.sin(i / k * 6.2832); o = c + ax * (j * w / 2); h = bvh.ray_cast(o, d, .3); rr.append((h[3] if h[0] else .08) + off); dd.append((o, d))
        rr = [max((rr[j * k + (i - 1) % k] + rr[j * k + (i + 1) % k]) / 2, rr[j * k + i], rr[(1 - j) * k + i] - .004) for j in (0, 1) for i in range(k)]; P = [o + d * q for (o, d), q in zip(dd, rr)]
        for i in range(k): n = (i + 1) % k; F.append((i, n, k + n, k + i))
        o = make('ring', P, F); m = o.data; m.calc_loop_triangles(); o.data.flip_normals() if (o.data.polygons[0].normal.dot(o.data.polygons[0].center - c) < 0) else None; h = o.copy(); h.data = o.data.copy(); bpy.context.collection.objects.link(h); return h, o
    R = lambda n, a, m=False: Piece(n, a[0], 'band', 0, lo=a[1], w='soft', mirror=m, lod=(1, .5))
    for n, b, at in (('band_arm', J, .19), ('band_arm_s', S, .15)): part(n, R(n, ring(b, SH + DU * at, DU, .045), True))
    part('band_leg', R('band_leg', ring(T, mix(KNEE, ANK, .40), KNEE - ANK, .05), True))
    C = V((0, -.036, 1.703))
    for n, r, z in (('band_helmet_a', (.112, .133, .112), 1.765), ('band_helmet_b', (.116, .137, .113), 1.768)):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=20, v_segments=12, radius=1); m = bpy.data.meshes.new('x'); bm.to_mesh(m); b = BVHTree.FromBMesh(bm); P, F = [], []
        for j in (-1, 1):
            for i in range(18): a = i / 18 * 6.2832; q = (z + j * .013 - C.z) / r[2]; rr = math.sqrt(1 - q * q); P.append((C.x + r[0] * rr * math.cos(a) * 1.035, C.y + r[1] * rr * math.sin(a) * 1.035, z + j * .013))
        for i in range(18): F.append((i, (i + 1) % 18, 18 + (i + 1) % 18, 18 + i))
        o = make('ring', P, F); h = o.copy(); h.data = o.data.copy(); bpy.context.collection.objects.link(h); bm.free(); part(n, Piece(n, h, 'band', 0, lo=o, w='head', lod=(1, .6)))

# ---------------------------------------------------------------- weapons, nose along +Y here, in the space figure.ts holds them in
def weapons():
    B, T = (lambda *a: ('box', *a)), (lambda *a: ('tube', *a)); W = lambda n, *g: part(n, *[prims(f'{n}-{s}{i}', s, it, w='none') for i, (s, it) in enumerate(g)])
    curve = lambda x, y, z, n, l, a0, da, w=.0115, t=.030: [B((x, y + sum(math.sin(a0 + da * k) * l for k in range(i)) + math.sin(a0 + da * i) * l / 2, z - sum(math.cos(a0 + da * k) * l for k in range(i)) - math.cos(a0 + da * i) * l / 2), (w, t, l / 2 + .007), a0 + da * i) for i in range(n)]
    # carbine: flat-top receiver, railed handguard, optic, collapsible stock
    W('gun_rifle_a', ('black', [B((0, -.02, 0), (.016, .138, .030)), B((0, -.05, -.030), (.015, .100, .014)), B((0, .06, -.038), (.0165, .032, .022)), T((0, .105, .004), (0, .355, .004), .027, .025, 8), B((0, .235, .031), (.011, .118, .005)), B((0, .00, .036), (.011, .11, .006)), B((0, -.150, -.079), (.0145, .021, .045), -.30), T((0, -.115, .006), (0, -.245, .006), .015, .015, 10), B((0, -.295, -.012), (.017, .062, .032)), B((0, -.352, -.030), (.019, .010, .062)), B((0, .33, .046), (.006, .010, .014)), T((0, .23, -.022), (0, .25, -.095), .015, .017, 8)]), ('metal', [T((0, .355, .004), (0, .535, .004), .0088, .0088, 8), T((0, .535, .004), (0, .60, .004), .0125, .0125, 8), T((0, .19, .032), (0, .20, .032), .004, .004, 6)]), ('tan', curve(0, .048, -.034, 3, .052, .10, .14)), ('black', [B((0, .012, .050), (.012, .028, .009)), T((0, -.030, .072), (0, .058, .072), .021, .021, 10)]), ('lens', [T((0, .0585, .072), (0, .0595, .072), .018, .018, 10)]))
    # older rifle: long gas tube, wooden or plastic furniture, curved magazine
    W('gun_rifle_b', ('metal', [B((0, -.02, -.004), (.0155, .158, .024)), T((0, -.110, .020), (0, .128, .020), .0150, .0150, 10), T((0, .13, .000), (0, .50, .000), .0088, .0088, 8), T((0, .29, .026), (0, .40, .026), .0085, .0085, 8), B((0, .395, .014), (.010, .013, .020)), B((0, .488, .020), (.006, .009, .030)), T((0, .50, 0), (0, .575, 0), .0130, .0130, 8), B((0, .135, .036), (.012, .024, .010)), B((0, -.05, -.053), (.006, .030, .003))]), ('wood', [B((0, .225, -.004), (.020, .082, .021)), T((0, .145, .026), (0, .29, .026), .016, .015, 8), B((0, -.235, -.026), (.0165, .115, .026), .14), B((0, -.338, -.046), (.0175, .016, .050), .10)]), ('black', [B((0, -.150, -.076), (.0145, .019, .046), -.32), *curve(0, .050, -.026, 4, .045, .12, .17, .0125, .028)]), ('black', [B((-.024, .0, .02), (.004, .035, .02)), T((0, -.03, .064), (0, .045, .064), .018, .018, 10)]))
    # belt-fed gun with box, bipod and the belt going in
    W('gun_mg', ('black', [B((0, -.012, .0), (.026, .165, .036)), B((0, .02, .043), (.028, .095, .012)), T((0, .15, .008), (0, .29, .008), .024, .021, 10), T((0, .29, .008), (0, .61, .008), .0115, .0115, 8), T((0, .60, .008), (0, .67, .008), .0165, .0125, 8), T((0, .16, -.026), (0, .44, -.026), .0085, .0085, 8), B((0, .44, -.008), (.010, .012, .028)), B((0, .56, .034), (.005, .008, .024)), T((.012, .44, -.028), (.050, .235, -.050), .006, .005, 6), T((-.012, .44, -.028), (-.050, .235, -.050), .006, .005, 6), B((0, -.150, -.082), (.0155, .021, .046), -.28), T((0, .16, .052), (0, .27, .052), .007, .007, 6), B((0, .27, .038), (.006, .008, .018)), B((0, -.255, -.010), (.017, .105, .028)), B((0, -.355, -.022), (.019, .012, .062))]), ('paint', [B((-.050, .040, -.085), (.052, .070, .062)), B((-.050, .040, -.018), (.030, .024, .010))]), ('tan', [B((-.044, .035, .024), (.022, .022, .006)), B((-.064, .035, .004), (.005, .022, .020))]))
    # marksman's rifle: long barrel, big scope, straight stock, bipod folded
    W('gun_marksman', ('paint', [B((0, -.02, -.012), (.022, .170, .024)), B((0, .26, -.008), (.021, .120, .020)), B((0, -.275, -.020), (.018, .092, .034)), B((0, -.362, -.026), (.019, .012, .060)), B((0, -.25, .022), (.015, .050, .012)), B((0, -.150, -.078), (.0155, .021, .046), -.25)]), ('metal', [B((0, .01, .018), (.017, .125, .014)), T((0, .13, .016), (0, .68, .016), .0125, .0095, 8), T((0, .68, .016), (0, .755, .016), .0165, .0165, 8), T((.02, -.08, .012), (.055, -.09, -.008), .005, .008, 6)]), ('black', [B((0, .03, -.058), (.013, .036, .034)), T((0, -.115, .068), (0, .10, .068), .0165, .0165, 10), T((0, .10, .068), (0, .19, .068), .0165, .0290, 12), T((0, .19, .068), (0, .235, .068), .0290, .0290, 12), T((0, -.115, .068), (0, -.165, .068), .0165, .0225, 12), T((0, .0, .068), (0, .0, .098), .012, .012, 8), B((0, -.05, .043), (.012, .012, .014)), B((0, .07, .043), (.012, .012, .014)), T((.014, .35, -.028), (.020, .19, -.036), .006, .005, 6), T((-.014, .35, -.028), (-.020, .19, -.036), .006, .005, 6)]), ('lens', [T((0, .2355, .068), (0, .2365, .068), .026, .026, 12)]))
    # short gun for vehicle crews
    W('gun_short', ('metal', [B((0, -.02, -.002), (.0155, .138, .025)), T((0, .11, .002), (0, .27, .002), .0085, .0085, 8), T((0, .27, .002), (0, .335, .002), .0155, .0135, 8), B((0, .10, .024), (.008, .012, .012)), T((0, -.115, .010), (0, -.33, -.004), .0055, .0055, 6), T((0, -.115, -.014), (0, -.33, -.050), .0055, .0055, 6), B((0, -.335, -.030), (.013, .006, .040))]), ('black', [B((0, .175, .006), (.020, .055, .022)), B((0, -.150 + .02, -.072), (.0145, .019, .044), -.32), *curve(0, .045, -.026, 3, .048, .10, .13, .0125, .025)]))
    # launcher tube with its flared back, sights and grips; the rocket is its own part
    W('gun_launcher', ('paint', [T((0, -.44, 0), (0, .47, 0), .0215, .0215, 12), T((0, -.44, 0), (0, -.60, 0), .0215, .052, 14), T((0, -.36, 0), (0, -.44, 0), .029, .029, 12)]), ('wood', [T((0, -.20, 0), (0, .13, 0), .0345, .0345, 12)]), ('black', [B((0, .10, -.070), (.0135, .018, .045), -.2), B((0, .27, -.066), (.0135, .017, .042), -.1), B((0, .16, -.030), (.009, .070, .008)), B((-.040, .16, .050), (.014, .050, .030)), T((-.040, .10, .052), (-.040, .06, .052), .017, .020, 10), B((0, .42, .040), (.003, .006, .022)), B((0, .05, .040), (.003, .006, .022))]))
    W('rocket', ('paint', [T((0, .44, 0), (0, .66, 0), .0185, .0185, 10), T((0, .64, 0), (0, .72, 0), .0185, .0425, 14), T((0, .72, 0), (0, .80, 0), .0425, .0425, 14), T((0, .80, 0), (0, .955, 0), .0425, .010, 14)]), ('metal', [T((0, .955, 0), (0, .985, 0), .0085, .0075, 8)]))
GROUPS = {'man': the_man, 'limbs': limbs, 'heads': heads, 'helmets': helmets, 'vests': vests, 'packs': packs, 'bands': bands, 'weapons': weapons}

# ---------------------------------------------------------------- unwrapping, shading, saving a group
import json
def edges_of(o): e = np.empty(len(o.data.edges) * 2, np.int32); o.data.edges.foreach_get('vertices', e); return e.reshape(-1, 2)
def unwrap(o, turns=8):
    """Cut the surface into a few flat charts by which way it faces, after smoothing that over its neighbours."""
    m = o.data; bm = bmesh.new(); bm.from_mesh(m); bm.faces.ensure_lookup_table(); N = A([f.normal[:] for f in bm.faces]); pairs = A([(e.link_faces[0].index, e.link_faces[1].index) for e in bm.edges if len(e.link_faces) == 2]).reshape(-1, 2)
    if len(pairs) and len(N) > 60:
        for _ in range(turns): S = N.copy(); np.add.at(S, pairs[:, 0], N[pairs[:, 1]]); np.add.at(S, pairs[:, 1], N[pairs[:, 0]]); N = S / np.linalg.norm(S, axis=1).clip(1e-6)[:, None]
    D = A([(1, 0, 0), (-1, 0, 0), (0, 1, 0), (0, -1, 0), (0, 0, .8), (0, 0, -.8)], float); c = (N @ D.T).argmax(1)
    for _ in range(4):  # lone faces join their neighbours
        V6 = np.eye(6)[c] * 1.2
        if len(pairs): np.add.at(V6, pairs[:, 0], np.eye(6)[c[pairs[:, 1]]]); np.add.at(V6, pairs[:, 1], np.eye(6)[c[pairs[:, 0]]])
        c = V6.argmax(1)
    for e in bm.edges: e.seam = bool(len(e.link_faces) != 2 or c[e.link_faces[0].index] != c[e.link_faces[1].index])
    bm.to_mesh(m); bm.free()
    if not m.uv_layers: m.uv_layers.new(name='uv')
    active(o); bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.unwrap(method='ANGLE_BASED', margin=.002); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.average_islands_scale(); bpy.ops.object.mode_set(mode='OBJECT')
def uv_scale(o, k):
    """Same number of texels per metre everywhere, times k."""
    m = o.data; m.calc_loop_triangles(); L = len(m.loops); uv = np.empty(L * 2, np.float32); m.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); t = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('loops', t); t = t.reshape(-1, 3); ar = np.empty(len(m.loop_triangles), np.float32); m.loop_triangles.foreach_get('area', ar)
    a, b, c = uv[t[:, 0]], uv[t[:, 1]], uv[t[:, 2]]; U = np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])).sum() / 2; uv *= math.sqrt(ar.sum() / max(U, 1e-9)) * k; m.uv_layers[0].data.foreach_set('uv', uv.ravel())
def paint(p):
    """Light and dark, and where mud sticks, worked out on the fine version: red is shade, green is mud."""
    o = p.hi; P = arr(o); n = len(P); e = edges_of(o); no = np.empty(n * 3, np.float32); o.data.vertices.foreach_get('normal', no); no = no.reshape(-1, 3); c = np.bincount(e.ravel(), minlength=n).clip(1); L = np.zeros((n, 3)); np.add.at(L, e[:, 0], P[e[:, 1]] - P[e[:, 0]]); np.add.at(L, e[:, 1], P[e[:, 0]] - P[e[:, 1]]); d = np.linalg.norm(P[e[:, 0]] - P[e[:, 1]], axis=1).mean(); k = -(L / c[:, None] * no).sum(1) / d
    def blur(v, t):
        for _ in range(t): s = np.zeros(n); np.add.at(s, e[:, 0], v[e[:, 1]]); np.add.at(s, e[:, 1], v[e[:, 0]]); v = v * .4 + s / c * .6
        return v
    a, b = blur(k, 1), blur(k, 10); x, y, z = (P if not (p.at and p.w == 'rigid') else (np.c_[P, np.ones(n)] @ A(p.at[0]).T)[:, :3]).T; hard = p.slot in ('black', 'metal', 'paint', 'wood', 'rubber')
    if p.slot == 'skin': s = .80 + np.clip(a, -.12, .1) * .6 + crumple(28, 7)(x, y, z) * .025
    else: s = .78 + np.clip(a, -.18, .16) * (1.6 if hard else .9) + np.clip(b, -.10, .10) * (.8 if hard else 1.7) + crumple(7, 7)(x, y, z) * .035 + crumple(38, 9)(x, y, z) * .022
    m = np.zeros(n)
    if p.w != 'none' and p.w != 'head' and p.slot not in ('skin', 'eye', 'lens'): q = crumple(11, 13)(x, y, z) * .5 + crumple(33, 14)(x, y, z) * .3; m = sm(.62, .02, z) * .95 + np.exp(-((z - .575) / .075) ** 2) * (y > .03) * .55 + np.exp(-((z - 1.27) / .06) ** 2) * (np.abs(x) > .27) * .35 + .10; m = np.clip(sm(.25, 1.0, m + q * .55 + np.clip(-b, 0, .1) * 1.5) * np.clip(m * 1.6, 0, 1), 0, 1)
    C = np.ones((n, 4), np.float32); C[:, 0] = np.clip(s, .05, 1); C[:, 1] = m; C[:, 2] = 0
    at = o.data.color_attributes.new('paint', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', C.ravel())
def low(p):
    if p.lo is None:
        o = p.hi.copy(); o.data = p.hi.data.copy(); bpy.context.collection.objects.link(o)
        if tris(o) > 30000: apply(o, 'DECIMATE', ratio=25000 / tris(o))  # thin out in steps, it keeps the shape better
        apply(o, 'DECIMATE', ratio=min(1, p.n / tris(o))); p.lo = o
    m = p.lo.data; bm = bmesh.new(); bm.from_mesh(m); bmesh.ops.triangulate(bm, faces=bm.faces[:]); bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges[:]); bm.to_mesh(m); bm.free()
    for q in (p.lo, p.hi):
        for f in q.data.polygons: f.use_smooth = True
    if p.w == 'none' or p.slot in ('black', 'metal', 'white', 'tan', 'paint', 'lens') and tris(p.lo) < 400 and p.n == 0: p.lo.data.set_sharp_from_angle(angle=math.radians(38)); p.hi.data.set_sharp_from_angle(angle=math.radians(50))
def stage_kit(group):
    t0 = time.time(); PARTS.clear(); bpy.ops.wm.read_factory_settings(use_empty=True); GROUPS[group](); seen = {}; meta = {}; objs = set()
    for name, ps in PARTS.items():
        meta[name] = []
        for p in ps:
            if p.name not in seen: low(p); unwrap(p.lo); uv_scale(p.lo, {'none': .85, 'head': 1.35, 'hand': 1.1}.get(p.w, 1.0) if isinstance(p.w, str) else 1.0); paint(p); p.lo.name = p.name + '.lo'; p.hi.name = p.name + '.hi'; seen[p.name] = p; objs |= {p.lo, p.hi}; print(f'  {name}/{p.name}: hi {tris(p.hi)} lo {tris(p.lo)} x{len(p.at)}', flush=True)
            meta[name].append(dict(piece=p.name, slot=p.slot, w=p.w, at=[[list(r) for r in m] for m in p.at], lod=p.lod, small=p.small))
    for o in objs: o.modifiers.clear(); o.data.materials.clear()
    json.dump(meta, open(os.path.join(CACHE, group + '.json'), 'w')); bpy.data.libraries.write(os.path.join(CACHE, 'kit-' + group + '.blend'), objs, fake_user=True); print(group, round(time.time() - t0), 's')
def open_kit(groups=None, hi=True):
    meta = {}; bpy.ops.wm.read_factory_settings(use_empty=True)
    for g in groups or GROUPS:
        meta.update(json.load(open(os.path.join(CACHE, g + '.json'))))
        with bpy.data.libraries.load(os.path.join(CACHE, 'kit-' + g + '.blend')) as (a, b): b.objects = [n for n in a.objects if hi or n.endswith('.lo')]
        for o in b.objects: bpy.context.collection.objects.link(o)
    return meta
TINT = dict(cloth=(.16, .17, .08), carrier=(.12, .12, .06), web=(.15, .13, .08), pack=(.13, .13, .07), boot=(.16, .11, .07), rubber=(.03, .03, .03), glove=(.07, .07, .06), skin=(.45, .27, .19), hair=(.05, .03, .02), black=(.03, .03, .03), metal=(.08, .08, .085), cover=(.15, .16, .08), band=(.03, .12, .5), lens=(.01, .012, .015), wood=(.18, .07, .03), white=(.7, .7, .68), green=(.06, .13, .06), paint=(.07, .08, .045), mat=(.09, .11, .08), scarf=(.2, .17, .11), mask=(.07, .07, .055), eye=(.6, .58, .55), tan=(.3, .22, .13), lips=(.4, .2, .16))
def stage_see(parts, tag='see', hi=True):
    """A quick picture of some parts, fine version left, coarse version right."""
    meta = {}
    need = [g for g in GROUPS if os.path.exists(os.path.join(CACHE, g + '.json')) and set(json.load(open(os.path.join(CACHE, g + '.json')))) & set(parts)]; meta = open_kit(need); mats = {}; show = []
    lo_ = V((1e9,) * 3); hi_ = -lo_
    for n in parts:
        for p in meta[n]:
            for k, dx in ((('.hi', 0),) if hi else ()) + (('.lo', 1),):
                src = bpy.data.objects[p['piece'] + k]
                for m in p['at']:
                    o = bpy.data.objects.new('v', src.data); o.matrix_world = Matrix(m); bpy.context.collection.objects.link(o); show.append((o, dx))
                    for c in src.bound_box: q = o.matrix_world @ V(c); lo_ = V(map(min, lo_, q)); hi_ = V(map(max, hi_, q))
                if p['slot'] not in mats: mt = bpy.data.materials.new(p['slot']); b = mt.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*TINT[p['slot']], 1); b.inputs['Roughness'].default_value = .25 if p['slot'] in ('lens', 'eye') else .85; mats[p['slot']] = mt
                src.data.materials.clear(); src.data.materials.append(mats[p['slot']])
    S = hi_ - lo_; w = max(S.x, S.y) * 1.15
    for o, dx in show: o.location.x += dx * w * hi
    c = (lo_ + hi_) / 2; c.x += w / 2 * hi; span = max(S.z * 1.15, w * (2 if hi else 1) * .62); d = span * 5.4; render([o for o, _ in show], os.path.join(CACHE, tag), [(c + V((d * .30, d * .92, d * .16)), c, 118), (c + V((-d * .62, -d * .78, d * .2)), c, 118)], res=(1300, 800))

# ---------------------------------------------------------------- one sheet for everything
SIZE = 2048
def stage_atlas():
    """Pack every piece onto one sheet, thin out the far versions and write the model file."""
    meta = open_kit(hi=False); los = [o for o in bpy.context.scene.objects if o.type == 'MESH']; active(los[0])
    for o in los: o.select_set(True); o.data.uv_layers[0].name = 'uv'
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.uv.select_all(action='SELECT'); bpy.ops.uv.pack_islands(rotate=True, scale=True, margin_method='FRACTION', margin=.0022, shape_method='CONVEX'); bpy.ops.object.mode_set(mode='OBJECT')
    bpy.data.libraries.write(os.path.join(CACHE, 'atlas.blend'), set(los), fake_user=True); names, prims_, total = [], [], {}
    lods = {}
    for ps in meta.values():
        for p in ps:
            if p['piece'] in lods: continue
            a = bpy.data.objects[p['piece'] + '.lo']; L = [a]
            for r in p['lod']:
                b = a.copy(); b.data = a.data.copy(); bpy.context.collection.objects.link(b)
                if r < 1 and tris(a) > 24: apply(b, 'DECIMATE', ratio=max(r, 10 / tris(a)))
                L.append(b)
            lods[p['piece']] = L
    for n, ps in meta.items():
        for l in range(3):
            got = [corners(lods[p['piece']][l], p, m) for p in ps if not (l == 2 and p['small']) for m in p['at']]
            if got: k = 0; idx = []; [idx.append(g[1] + sum(len(q[0][0]) for q in got[:i])) for i, g in enumerate(got)]; names.append(f'{n}_{l}'); prims_.append(([np.concatenate([g[0][i] for g in got]) for i in range(6)], np.concatenate(idx))); total[n] = total.get(n, []) + [len(prims_[-1][1]) // 3]
    write_glb(os.path.join(OUT, 'soldiers.glb'), names, prims_); print(total); print('glb', os.path.getsize(os.path.join(OUT, 'soldiers.glb')) // 1024, 'KB')
def corners(o, p, M):
    """Vertices split where the sheet or the shading is cut, with bones and slot."""
    m = o.data; m.calc_loop_triangles(); M = Matrix(M); flip = M.determinant() < 0; t = np.empty(len(m.loop_triangles) * 3, np.int32); m.loop_triangles.foreach_get('loops', t); vi = np.empty(len(m.loops), np.int32); m.loops.foreach_get('vertex_index', vi); uv = np.empty(len(m.loops) * 2, np.float32); m.uv_layers[0].data.foreach_get('uv', uv); uv = uv.reshape(-1, 2); cn = np.empty(len(m.loops) * 3, np.float32); m.corner_normals.foreach_get('vector', cn); cn = cn.reshape(-1, 3)
    key = np.c_[vi, np.round(uv * 8192), np.round(cn * 40)].astype(np.int64); _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); P = arr(o)[vi[first]]; R = A(M.to_3x3()); P = P @ R.T + A(M.translation); N = cn[first] @ R.T; tri = inv[t].reshape(-1, 3); tri = tri[:, ::-1] if flip else tri; w = p['w']
    whole = arr(o) @ R.T + A(M.translation); one = lambda q: np.repeat(soft(A([q], float), False, False), len(P), 0)
    if w == 'soft': W = relax(o, soft(whole), 3)[vi[first]]
    elif w == 'trunk': W = relax(o, soft(whole, False, False), 2)[vi[first]]
    elif w == 'head': W = soft(P, False, False)
    elif w == 'hand': W = finger_weights(P)
    elif w == 'pack': W = one((0, -.15, 1.41))
    elif w == 'hang': W = one((0, .1, .98))
    elif w == 'rigid': W = one(tuple(M.translation) if M.translation.length > .01 else tuple(whole.mean(0)))
    elif w == 'knee': W = np.zeros((len(P), len(BONES))); s = 'Right' if P[:, 0].mean() > 0 else 'Left'; W[:, BI[s + 'Leg']] = .72; W[:, BI[s + 'UpLeg']] = .28
    elif w == 'none': W = np.zeros((len(P), len(BONES))); W[:, 0] = 1
    else: W = one(tuple(w))
    j = np.argsort(-W, axis=1)[:, :4]; v = np.take_along_axis(W, j, 1); v /= v.sum(1, keepdims=True); q = np.round(v * 255).astype(int); q[:, 0] += 255 - q.sum(1); UV = uv[first]
    return ([np.c_[P[:, 0], P[:, 2], -P[:, 1]].astype(np.float32), np.c_[np.round(np.c_[N[:, 0], N[:, 2], -N[:, 1]] * 127), np.zeros(len(P))].astype(np.int8), np.round(np.clip(np.c_[UV[:, 0], 1 - UV[:, 1]], 0, 1) * 65535).astype(np.uint16), j.astype(np.uint8), q.astype(np.uint8), np.c_[np.full(len(P), SLOTS.index(p['slot'])), np.zeros((len(P), 3))].astype(np.uint8)], tri.ravel())
def write_glb(path, names, parts):
    buf = bytearray(); views, acc, meshes, nodes = [], [], [], []
    def add(a, kind, comp, target, norm=False, box=False):
        while len(buf) % 4: buf.append(0)
        views.append(dict(buffer=0, byteOffset=len(buf), byteLength=a.nbytes, target=target)); buf.extend(a.tobytes()); d = dict(bufferView=len(views) - 1, componentType=comp, count=len(a), type=kind)
        if target == 34962: views[-1]['byteStride'] = a.nbytes // len(a)
        if norm: d['normalized'] = True
        if box: d['min'] = a.min(0).tolist(); d['max'] = a.max(0).tolist()
        acc.append(d); return len(acc) - 1
    for n, ((P, N, U, J, W, S), I) in zip(names, parts):
        at = dict(POSITION=add(P, 'VEC3', 5126, 34962, box=True), NORMAL=add(N, 'VEC4', 5120, 34962, True), TEXCOORD_0=add(U, 'VEC2', 5123, 34962, True), JOINTS_0=add(J, 'VEC4', 5121, 34962), WEIGHTS_0=add(W, 'VEC4', 5121, 34962, True), _SLOT=add(S, 'VEC4', 5121, 34962))
        i = I.astype(np.uint16 if len(P) < 65536 else np.uint32); meshes.append(dict(name=n, primitives=[dict(attributes=at, indices=add(i, 'SCALAR', 5123 if i.dtype == np.uint16 else 5125, 34963))])); nodes.append(dict(name=n, mesh=len(meshes) - 1))
    js = dict(asset=dict(version='2.0', generator='tools/build-soldier.py'), extensionsUsed=['KHR_mesh_quantization'], extensionsRequired=['KHR_mesh_quantization'], scene=0, scenes=[dict(nodes=list(range(len(nodes))), extras=dict(bones=BONES, slots=SLOTS, arm=ARM))], nodes=nodes, meshes=meshes, accessors=acc, bufferViews=views, buffers=[dict(byteLength=len(buf))])
    j = json.dumps(js, separators=(',', ':')).encode(); j += b' ' * (-len(j) % 4); buf += b'\0' * (-len(buf) % 4)
    import struct; open(path, 'wb').write(struct.pack('<III', 0x46546C67, 2, 28 + len(j) + len(buf)) + struct.pack('<II', len(j), 0x4E4F534A) + j + struct.pack('<II', len(buf), 0x004E4942) + bytes(buf))

def stage_bake(group):
    """Read the fine version of one group onto the sheet: normals, paint, hollows."""
    t0 = time.time(); meta = open_kit([group]); 
    with bpy.data.libraries.load(os.path.join(CACHE, 'atlas.blend')) as (a, b): b.objects = [p['piece'] + '.lo' for ps in meta.values() for p in ps]
    fresh = {o.name.split('.lo')[0]: o for o in b.objects}; H, L = [], []
    for i, (n, lo) in enumerate(fresh.items()):
        hi = bpy.data.objects[n + '.hi']; bpy.context.collection.objects.link(lo); lo.location.x = hi.location.x = i * 3.0; H.append(hi); L.append(lo)
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.render.threads_mode = 'FIXED'; sc.render.threads = 5; w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = .09
    mh = bpy.data.materials.new('hi'); nt = mh.node_tree; at = nt.nodes.new('ShaderNodeVertexColor'); at.layer_name = 'paint'; em = nt.nodes.new('ShaderNodeEmission'); nt.links.new(at.outputs[0], em.inputs[0]); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL'); bs = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    ml = bpy.data.materials.new('lo'); tx = ml.node_tree.nodes.new('ShaderNodeTexImage'); ml.node_tree.nodes.active = tx
    for o in H: o.data.materials.clear(); o.data.materials.append(mh)
    for o in L: o.data.materials.clear(); o.data.materials.append(ml)
    B = sc.render.bake; B.use_selected_to_active = True; B.margin = 6; B.margin_type = 'EXTEND'; B.use_clear = False
    for kind, smp in (('NORMAL', 4), ('EMIT', 4), ('AO', 20)):
        im = bpy.data.images.new(kind, SIZE, SIZE, alpha=True, is_data=True); im.generated_color = (0, 0, 0, 0); tx.image = im; sc.cycles.samples = smp; nt.links.new(em.outputs[0] if kind == 'EMIT' else bs.outputs[0], out.inputs[0])
        for hi, lo in zip(H, L):
            flat = tris(hi) == tris(lo); big = max(lo.dimensions); B.cage_extrusion = .0005 if flat else .012 if big > .5 else .007 if big > .2 else .004; B.max_ray_distance = .05 if big > .5 else .03 if big > .2 else .012
            for q in bpy.context.selected_objects: q.select_set(False)
            hi.select_set(True); lo.select_set(True); bpy.context.view_layer.objects.active = lo; bpy.ops.object.bake(type=kind)
        px = np.empty(SIZE * SIZE * 4, np.float32); im.pixels.foreach_get(px); np.save(os.path.join(CACHE, f'{group}-{kind}.npy'), (px.reshape(SIZE, SIZE, 4) * 255).round().clip(0, 255).astype(np.uint8)); print(group, kind, round(time.time() - t0), 's', 'covered', round(float((px[3::4] > 0).mean()), 3), flush=True)

def periodic(n, k, seed, sx=1.0, sy=1.0):
    """Noise that repeats, with blobs about n/k across, stretched by sx and sy."""
    g = np.random.default_rng(seed); f = np.fft.fft2(g.normal(size=(n, n))); u = np.fft.fftfreq(n) * n; U, W = np.meshgrid(u * sx, u * sy); r = np.hypot(U, W) / k; a = np.real(np.fft.ifft2(f * r * np.exp(-r * r))); return a / a.std()
def pick(maps, cols, base):
    C = np.tile(A(base, float), (*maps[0][0].shape, 1))
    for (m, t), c in zip(maps, cols): C[m > t] = c
    return C
def camos():
    """Four prints, a metre of cloth each: 0 and 1 for one side, 2 and 3 for the other."""
    up = lambda C, k: np.repeat(np.repeat(C, k, 0), k, 1); n = 128
    a = up(pick([(periodic(n, 7, 1, 1, 1.5) + periodic(n, 22, 2) * .55, .25), (periodic(n, 8, 3, 1, 1.4) + periodic(n, 24, 4) * .6, .72), (periodic(n, 9, 5, 1, 1.3) + periodic(n, 26, 6) * .7, 1.25)], [(.110, .125, .058), (.205, .180, .105), (.075, .062, .036)], (.158, .165, .085)), 4)
    s = lambda m, t, w=.35: sm(t - w, t + w, m)[..., None]; N = 512; b = np.tile(A((.215, .175, .100)), (N, N, 1)); b = b * (1 - s(periodic(N, 3, 11), 0, .8)) + A((.125, .135, .062)) * s(periodic(N, 3, 11), 0, .8); b = b * (1 - s(periodic(N, 7, 12, 1, 2.2), .75, .06)) + A((.095, .110, .048)) * s(periodic(N, 7, 12, 1, 2.2), .75, .06); b = b * (1 - s(periodic(N, 8, 13, .7, 2.4), 1.1, .05)) + A((.100, .066, .036)) * s(periodic(N, 8, 13, .7, 2.4), 1.1, .05); b = b * (1 - s(periodic(N, 14, 14, .5, 2.6), 1.75, .05)) + A((.290, .250, .165)) * s(periodic(N, 14, 14, .5, 2.6), 1.75, .05); b = b * (1 - s(periodic(N, 15, 15, .5, 2.8), 1.9, .05)) + A((.050, .036, .022)) * s(periodic(N, 15, 15, .5, 2.8), 1.9, .05)
    n = 256; c = up(pick([(periodic(n, 9, 21) + periodic(n, 60, 22) * .8, .45), (periodic(n, 10, 23) + periodic(n, 60, 24) * .8, 1.05), (periodic(n, 11, 25) + periodic(n, 62, 26) * .75, 1.55), (periodic(n, 50, 27), 2.1)], [(.048, .072, .034), (.095, .072, .040), (.022, .026, .018), (.150, .165, .090)], (.088, .112, .052)), 2)
    d = pick([(periodic(N, 7, 31, .55, 2.0) + periodic(N, 26, 32, .8, 1.6) * .25, .35), (periodic(N, 7, 33, .5, 2.1) + periodic(N, 26, 34, .8, 1.6) * .25, .9)], [(.050, .078, .032), (.082, .052, .030)], (.150, .148, .070))
    return np.block([[[a], [b]], [[c], [d]]])
def save(px, name, q):
    h, w = px.shape[:2]; im = bpy.data.images.new(name, w, h, alpha=False, is_data=True); F = np.ones((h, w, 4), np.float32); F[..., :3] = px; im.pixels.foreach_set(F.ravel()); im.filepath_raw = os.path.join(OUT, name + '.webp'); im.file_format = 'WEBP'; im.save(quality=q); print(name, os.path.getsize(im.filepath_raw) // 1024, 'KB')
def stage_sheets():
    bpy.ops.wm.read_factory_settings(use_empty=True); acc = {k: np.zeros((SIZE, SIZE, 4), np.uint8) for k in ('NORMAL', 'EMIT', 'AO')}
    for g in GROUPS:
        for k in acc: a = np.load(os.path.join(CACHE, f'{g}-{k}.npy')); m = (a[..., 3] > 0) & (acc[k][..., 3] == 0); acc[k][m] = a[m]
    n = acc['NORMAL'][..., :3] / 255.; n[acc['NORMAL'][..., 3] == 0] = (.5, .5, 1); save(n, 'normal', 88); e = acc['EMIT'][..., :3] / 255.; e[acc['EMIT'][..., 3] == 0] = (.8, 0, 0); ao = acc['AO'][..., 0] / 255.; ao[acc['AO'][..., 3] == 0] = 1; save(np.dstack([e[..., 0], e[..., 1], ao]), 'shade', 86)
    c = camos(); save(np.where(c < .0031, c * 12.92, 1.055 * c ** (1 / 2.4) - .055), 'camo', 90)

if __name__ == '__main__':
    if 'see' in STAGES: i = STAGES.index('see'); stage_see(STAGES[i + 2:], STAGES[i + 1]); sys.exit()
    for g in GROUPS:
        if g in STAGES and 'bake' not in STAGES or 'kit' in STAGES: stage_kit(g)
    if 'cloth' in STAGES: stage_cloth()
    if 'atlas' in STAGES: stage_atlas()
    if 'bake' in STAGES:
        for g in STAGES[STAGES.index('bake') + 1:] or GROUPS: stage_bake(g)
    if 'sheets' in STAGES: stage_sheets()
    for k in ('trousers', 'jacket', 'shirt'):
        if k in STAGES: stage_cloth((k,))
    if 'see-cloth' in STAGES:
        bpy.ops.wm.read_factory_settings(use_empty=True); os_ = [load(k) for k in ('body', 'jacket', 'trousers')]; s = load('shirt'); t = os_[2]; b2 = os_[0].copy(); t2 = t.copy(); bpy.context.collection.objects.link(b2); bpy.context.collection.objects.link(t2)
        for o in (s, b2, t2): o.location.x = 1.1
        render(os_ + [b2, s, t2], os.path.join(CACHE, 'cloth'), [((1.6, 4.4, 1.4), (.55, 0, .84), 58), ((-.6, -4.4, 1.4), (.55, 0, .84), 58)], colors=[(.35, .22, .15), (.2, .22, .12), (.25, .24, .15)])
