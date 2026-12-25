"""Builds the race course gear from nothing: public/fly/gear.glb
  blender -b --factory-startup -P tools/build-gear.py [-- preview.png]
Metres, Z up here (Y in the game), facing -Y here (+Z in the game, towards whoever is flying at it). Material names: heads, side, vinyl and sail are
the prints gates.ts draws, the rest are the game's own materials. Nodes and the size they are made at, see gates.ts for how they are fitted:
panel (0.55 x 3.6, foot at 0), header (3.4 x 0.52, centred), foot, elbow, hoop (4 m opening, centred), pylon and flag (standing at 0)."""
import bpy, bmesh, math, os, sys, random
from mathutils import Matrix, Vector, Euler, noise

OUT = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'public', 'fly', 'gear.glb'); TAU = math.tau
COLOURS = {'heads': (.05, .3, .35), 'side': (.03, .22, .28), 'vinyl': (.8, .22, .03), 'sail': (.85, .2, .03), 'white': (.8, .8, .78), 'steel': (.45, .46, .47), 'dark': (.03, .03, .033), 'rubber': (.015, .015, .015)}
bpy.ops.wm.read_factory_settings(use_empty=True); scene = bpy.context.scene; groups = {}; random.seed(4)

def mat(n):
    m = bpy.data.materials.get(n)
    if not m: m = bpy.data.materials.new(n); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*COLOURS[n], 1); b.inputs['Roughness'].default_value = .45; b.inputs['Metallic'].default_value = .9 if n == 'steel' else 0
    return m
def add(me, n, g, M=Matrix(), bevel=0):
    o = bpy.data.objects.new('p', me); scene.collection.objects.link(o); me.materials.clear(); me.materials.append(mat(n)); o.matrix_world = M
    if bevel: b = o.modifiers.new('b', 'BEVEL'); b.width = bevel; b.segments = 2; b.limit_method = 'ANGLE'
    groups.setdefault(g, []).append(o); return o
def box(n, g, size, at, rot=(0, 0, 0), bevel=.004):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1); bmesh.ops.scale(bm, vec=size, verts=bm.verts); me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); return add(me, n, g, Matrix.Translation(at) @ Euler(rot).to_matrix().to_4x4(), bevel)
def rod(n, g, a, b, r, seg=12):
    a, b = Vector(a), Vector(b); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=(b - a).length); me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free()
    return add(me, n, g, Matrix.Translation((a + b) / 2) @ (b - a).to_track_quat('Z', 'Y').to_matrix().to_4x4())
def surface(nu, nv, f, uv, n, g, wrap_u=False, wrap_v=False, flip=False):
    """Mesh from f(u, v) -> point, with its print laid on by uv(u, v). The seam of a wrapped surface keeps its own column so the print does not smear."""
    bm = bmesh.new(); lay = bm.loops.layers.uv.new('UVMap'); cols, rows = nu if wrap_u else nu + 1, nv if wrap_v else nv + 1; V = [[bm.verts.new(f(i / nu, j / nv)) for j in range(rows)] for i in range(cols)]
    for i in range(nu):
        for j in range(nv):
            q = [(i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1)]; q = q[::-1] if flip else q; face = bm.faces.new([V[a % cols][b % rows] for a, b in q])
            for l, (a, b) in zip(face.loops, q): l[lay].uv = uv(a / nu, b / nv)
    me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); return add(me, n, g)

def cloth(w, h, nx, ny, ties, wind=(0, 0, 0), frames=46, slack=1.02, place=None, pinned=None):
    """Hang a sheet by its ties, let it settle, and hand back the points. ties(x, z) says whether a spot is held."""
    bm = bmesh.new(); V = [[bm.verts.new((*(place(i / nx, j / ny) if place else ((i / nx - .5) * w, random.uniform(-.004, .004), j / ny * h)),)) for i in range(nx + 1)] for j in range(ny + 1)]
    for j in range(ny):
        for i in range(nx): bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
    me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free(); o = bpy.data.objects.new('c', me); scene.collection.objects.link(o); vg = o.vertex_groups.new(name='pin'); vg.add([j * (nx + 1) + i for j in range(ny + 1) for i in range(nx + 1) if ties(i / nx, j / ny)], 1, 'REPLACE')
    c = o.modifiers.new('cloth', 'CLOTH'); s = c.settings; s.vertex_group_mass = 'pin'; s.quality = 8; s.mass = .12; s.tension_stiffness = s.compression_stiffness = 25; s.shear_stiffness = 12; s.bending_stiffness = .06; s.use_dynamic_mesh = False; s.shrink_min = 1 - slack; s.air_damping = 2; c.collision_settings.use_collision = False; c.point_cache.frame_end = frames
    fields = []
    if any(wind): bpy.ops.object.effector_add(type='WIND', rotation=Vector(wind).to_track_quat('Z', 'Y').to_euler()); e = bpy.context.object; e.field.strength = Vector(wind).length; e.field.noise = 1.2; e.field.flow = .4; fields.append(e)
    for f in range(1, frames + 1): scene.frame_set(f)
    d = bpy.context.evaluated_depsgraph_get(); ev = o.evaluated_get(d).to_mesh(); pts = [[ev.vertices[j * (nx + 1) + i].co.copy() for i in range(nx + 1)] for j in range(ny + 1)]
    for q in (o, *fields): bpy.data.objects.remove(q)
    scene.frame_set(1); return pts
def sheet(pts, n, g, back=True, off=.0015):
    """Both faces of a hung cloth. The print reads the right way round from either side."""
    ny, nx = len(pts) - 1, len(pts[0]) - 1; at = lambda u, v: pts[round(v * ny)][round(u * nx)]
    surface(nx, ny, lambda u, v: at(u, v) + Vector((0, -off, 0)), lambda u, v: (u, v), n, g)
    if back: surface(nx, ny, lambda u, v: at(u, v) + Vector((0, off, 0)), lambda u, v: (1 - u, v), n, g, flip=True)

# ---- Gate cloth: eyelets every half metre on taut shock cord, so it pulls into fans between them
every = lambda t, n: abs(t * n - round(t * n)) < .5 / 12 * 1.01
PW, PH = .55, 3.6; ph = 84
pts = cloth(PW - .03, PH, 13, ph, lambda u, v: (u in (0, 1) and round(v * ph) % 12 == 0) or (v in (0, 1) and u in (0, 1)), slack=1.012); sheet(pts, 'side', 'panel')
for s in (-1, 1):
    for k in range(8): z = k * PH / 7; rod('dark', 'panel', (s * (PW / 2 - .014), -.004, z), (s * (PW / 2 + .012), 0, z), .0035, 6)
pts = cloth(3.4, .49, 84, 12, lambda u, v: v in (0, 1) and round(u * 84) % 12 == 0, slack=1.012); pts = [[p - Vector((0, 0, .245)) for p in r] for r in pts]; sheet(pts, 'heads', 'header')
for s in (-1, 1):
    for k in range(8): x = (k / 7 - .5) * 3.4; rod('dark', 'header', (x, -.004, s * .24), (x, 0, s * .268), .0035, 6)

# ---- Foot: welded cross with a sleeve, held down by two filled rubber bags
box('steel', 'foot', (.62, .05, .025), (0, 0, .013)); box('steel', 'foot', (.05, 1.2, .025), (0, 0, .015))
for s in (-1, 1):
    rod('steel', 'foot', (s * .265, 0, .02), (s * .265, 0, .30), .036, 16); rod('dark', 'foot', (s * .265, -.05, .24), (s * .265, -.03, .24), .012, 8)
    def bag(u, v, s=s):
        a, b = u * TAU, (v - .5) * math.pi; sq = lambda t, p: math.copysign(abs(t) ** p, t); x, y, z = .30 * sq(math.cos(a), .55) * math.cos(b) ** .45, .15 * sq(math.sin(a), .55) * math.cos(b) ** .45, .075 * sq(math.sin(b), .8); sag = .022 * math.cos(x * 7) ** 2; w = noise.noise(Vector((x * 9, y * 14, z * 9 + s * 4))) * .012
        return Vector((x * (1 + w), s * .44 + y * (1 + w), max(.028, .085 + z * (1 if z > 0 else .75) + (sag if z > 0 else 0) + w)))
    surface(40, 16, bag, lambda u, v: (u, v), 'rubber', 'foot', wrap_u=True); box('dark', 'foot', (.05, .30, .008), (0, s * .44, .176), bevel=.002)
# ---- Elbow: moulded corner where two tubes meet, with its clamp bolts
rod('dark', 'elbow', (0, 0, -.10), (0, 0, .04), .036, 16); rod('dark', 'elbow', (-.04, 0, 0), (.10, 0, 0), .036, 16); box('dark', 'elbow', (.075, .06, .075), (0, 0, 0), bevel=.012)
for p in ((.07, 0, .03), (0, 0, -.07)): rod('steel', 'elbow', (p[0], -.042, p[2]), (p[0], .042, p[2]), .006, 6)

# ---- Hoop: sixteen welded lengths of vinyl under pressure, puckered where they meet
R, r0, SEG = 2.16, .16, 16
def tube(u, v):
    a, b = u * TAU, v * TAU; t = (u * SEG) % 1; e = min(t, 1 - t); inner = .5 - .5 * math.cos(b); pinch = .017 * math.exp(-(e / .045) ** 2); pucker = .0065 * math.sin(b * 22 + round(u * SEG) * 2.1) * math.exp(-((e - .05) / .07) ** 2) * (.35 + .65 * inner); buckle = .004 * inner * math.sin(t * math.pi * 9) * math.sin(math.pi * t)
    r = r0 + .006 * math.sin(math.pi * t) - pinch + pucker + buckle; q = R + r * math.cos(b); return Vector((q * math.sin(a), -r * math.sin(b), q * math.cos(a)))
surface(SEG * 14, 44, tube, lambda u, v: (u * 8, v), 'vinyl', 'hoop', wrap_u=True, wrap_v=True)
a = math.radians(200); c = Vector((R * math.sin(a), 0, R * math.cos(a))); rod('dark', 'hoop', c + Vector((0, -.15, 0)), c + Vector((0, -.19, 0)), .028, 16); rod('white', 'hoop', c + Vector((0, -.185, 0)), c + Vector((0, -.2, 0)), .02, 12)
for s in (-1, 1):                                       # webbing round the tube where each leg takes it
    a = s * math.radians(120); M = Matrix.Rotation(a, 4, 'Y'); bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=28, radius1=r0 + .010, radius2=r0 + .010, depth=.06); me = bpy.data.meshes.new('m'); bm.to_mesh(me); bm.free(); add(me, 'dark', 'hoop', M @ Matrix.Translation((0, 0, R)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'))

# ---- Pylon: eight gores blown up tight, bands welded between, a skirt and four guys
H = 5.2; cone = lambda t: .95 - .72 * t; BANDS = [0, .2, .4, .6, .8, .955]
def body(u, v):
    t = v * 1.012; a = u * TAU; g = abs(math.sin(a * 4)); near = min(abs(t - b) for b in BANDS); tip = 1 if t < .955 else math.sqrt(max(0, 1 - ((t - .955) / .057) ** 2)); r = cone(min(t, .955))
    r += .035 * g ** .6 * r - .02 * math.exp(-(near * H / .03) ** 2) + .007 * math.sin(a * 44 + near * 9) * math.exp(-((near * H - .07) / .08) ** 2) + .008 * noise.noise(Vector((math.cos(a) * 3, math.sin(a) * 3, t * 14)))
    if t < .03: r -= .09 * (1 - t / .03) ** 2
    return Vector((r * tip * math.sin(a), -r * tip * math.cos(a), t * H))
surface(132, 96, body, lambda u, v: (v * 1.012 * 3, u), 'vinyl', 'pylon', wrap_u=True)
for k in range(4):
    a = k * math.pi / 2 + .78; d = Vector((math.cos(a), math.sin(a), 0)); hold = d * (cone(.4) + .035) + Vector((0, 0, .4 * H)); peg = d * 2.05; rod('dark', 'pylon', hold, peg + Vector((0, 0, .03)), .005, 6); rod('steel', 'pylon', peg - Vector((0, 0, .1)) + d * -.05, peg + Vector((0, 0, .09)) + d * .04, .009, 8); box('dark', 'pylon', (.09, .09, .012), hold, (0, math.pi / 2, a), .003)
    rod('dark', 'pylon', hold.lerp(peg, .62) - d * .03, hold.lerp(peg, .62) + d * .03, .012, 8)
rod('dark', 'pylon', (.80, 0, .16), (1.12, 0, .16), .10, 20); box('dark', 'pylon', (.30, .26, .30), (1.2, 0, .17), bevel=.03); rod('steel', 'pylon', (1.35, 0, .17), (1.36, 0, .17), .09, 20)   # blower

# ---- Feather flag: sail sleeved on a sprung pole and held out by the wind
FH, edge = 4.2, lambda v: .55 * max(0, (v - .72) / .28) ** 2
def sail(u, v): q = .16 + v * .84; w = .85 * min(1, (1 - q) * 5.5 + .12) * (.8 + .2 * min(1, v * 5)); return Vector((edge(q) + u * w, 0, q * FH))
pts = cloth(1, 1, 18, 74, lambda u, v: u == 0 or v > .985 or (v == 0 and u == 1), wind=(3, 16, 0), frames=60, place=sail, slack=1.0); pts = [[p for p in r] for r in pts]; sheet(pts, 'sail', 'flag', off=.0012)
for a, b in zip([i / 26 for i in range(26)], [(i + 1) / 26 for i in range(26)]): rod('white' if a > .16 else 'dark', 'flag', (edge(a), 0, a * FH), (edge(b), 0, b * FH), .019 - .011 * a, 10)
for k in range(2): box('steel', 'flag', (.9, .05, .022), (0, 0, .012 + k * .004), (0, 0, k * math.pi / 2 + .78))
rod('steel', 'flag', (0, 0, .02), (0, 0, .36), .024, 14)
def ring(u, v): a, b = u * TAU, v * TAU; r = .085 + .006 * math.sin(a * 7) * max(0, math.sin(b)); return Vector(((.24 + r * math.cos(b)) * math.cos(a), (.24 + r * math.cos(b)) * math.sin(a), .105 + r * .8 * math.sin(b)))
surface(48, 16, ring, lambda u, v: (u, v), 'rubber', 'flag', wrap_u=True, wrap_v=True)

done = {}; bpy.context.view_layer.update(); deps = bpy.context.evaluated_depsgraph_get()
for name, parts in groups.items():
    bm, mats = bmesh.new(), []; bm.loops.layers.uv.new('UVMap')
    for o in parts:
        me = bpy.data.meshes.new_from_object(o.evaluated_get(deps)); me.transform(o.matrix_world); m = o.data.materials[0].name; mats.append(m) if m not in mats else None
        if not me.uv_layers: me.uv_layers.new(name='UVMap')
        me.uv_layers[0].name = 'UVMap'
        for p in me.polygons: p.material_index = mats.index(m); p.use_smooth = True
        if m not in ('vinyl', 'side', 'heads', 'sail'): me.set_sharp_from_angle(angle=math.radians(42))
        bm.from_mesh(me); bpy.data.objects.remove(o)
    out = bpy.data.meshes.new(name); bm.to_mesh(out); bm.free(); o = bpy.data.objects.new(name, out); scene.collection.objects.link(o); done[name] = o
    for m in mats: out.materials.append(mat(m))
    out.calc_loop_triangles(); print(f'{name}: {len(out.loop_triangles)} triangles, {mats}')
os.makedirs(os.path.dirname(OUT), exist_ok=True); bpy.ops.export_scene.gltf(filepath=OUT, export_format='GLB', export_yup=True, export_apply=True, export_animations=False); print('wrote', OUT, os.path.getsize(OUT) // 1024, 'KB')

if '--' in sys.argv:
    for i, (n, p) in enumerate({'panel': (-4.6, 0, 0), 'header': (-2.4, 0, 3.4), 'foot': (-4.6, 0, 0), 'elbow': (-3.6, -.5, 1), 'hoop': (-1.6, .4, 2.4), 'pylon': (2.4, 0, 0), 'flag': (4.4, 0, 0)}.items()): done[n].location = p
    scene.render.engine = 'CYCLES'; scene.cycles.samples = 16; scene.cycles.use_denoising = True; scene.render.resolution_x, scene.render.resolution_y = 1400, 800
    w = bpy.data.worlds.new('w'); scene.world = w; w.use_nodes = True; w.node_tree.nodes['Background'].inputs[0].default_value = (.55, .65, .8, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .6
    s = bpy.data.objects.new('s', bpy.data.lights.new('s', 'SUN')); s.data.energy = 3.5; s.rotation_euler = Euler((.9, .5, .2)); scene.collection.objects.link(s); bpy.ops.mesh.primitive_plane_add(size=60)
    cam = bpy.data.objects.new('c', bpy.data.cameras.new('c')); cam.data.lens = 40; scene.collection.objects.link(cam); scene.camera = cam; cam.location = (0, -11.5, 2.6); cam.rotation_euler = (math.pi / 2, 0, 0); scene.render.filepath = sys.argv[-1]; bpy.ops.render.render(write_still=True)
