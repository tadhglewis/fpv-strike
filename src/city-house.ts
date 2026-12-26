import * as THREE from 'three';
import type { CityUniforms } from './city-facade';
import { CITY_LIGHT_GLSL } from './city-ground';
import { BREAK_GLSL, BreakTable, openings, stampSlot, type Body, type Target } from './city-break';
import type { Box } from './kit';
import { Kit, type KitSpot, type Loose } from './city-kit';

// Houses modelled one by one in tools/build-houses.py, at three levels of detail. All their surfaces share one material: small squares
// of texture in a stack, tinted by the vertices, which also carry how much sky they see and how dirty they are.

export type HouseId = 'family' | 'terrace';
/** Where a modelled house stands: middle of its main block, facing +z turned left by yaw */
export interface HouseSpot { house: HouseId; x: number; y: number; z: number; yaw: number; /** Its row in the table of blasts */ slot?: number }
/** Metres from the eye at which the middle and the far model take over */
export const HOUSE_LOD = [34, 130];
interface Part { part: 'solid' | 'glass'; at: number; verts: number; index: number; /** In the file of shared parts */ name?: string; lod?: number }
const LAYERS = 13;

export function unpack(buf: ArrayBuffer): Record<string, THREE.BufferGeometry> {
  const n = new DataView(buf).getUint32(0, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, n))) as { parts: Part[]; box: number[][] }, out: Record<string, THREE.BufferGeometry> = {};
  for (const p of head.parts) {
    const g = new THREE.BufferGeometry(), v = p.verts; let o = 4 + n + p.at; const take = <T>(A: new (b: ArrayBuffer, o: number, l: number) => T, len: number, bytes: number) => { const a = new A(buf, o, len); o += bytes; return a; };
    const mm = take(Int16Array, v * 4, v * 8), nor = take(Int8Array, v * 4, v * 4), pos = new Float32Array(v * 3), mat = new Uint8Array(v * 4); for (let i = 0; i < v; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = mm[i * 4 + k] / 1000; const w = mm[i * 4 + 3]; mat[i * 4] = w & 15; mat[i * 4 + 1] = nor[i * 4 + 3] * 2; mat[i * 4 + 2] = w >> 4; }
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 4, true)); g.setAttribute('aUv', new THREE.BufferAttribute(take(Int16Array, v * 2, v * 4), 2)); g.setAttribute('aTint', new THREE.BufferAttribute(take(Uint8Array, v * 4, v * 4), 4, true)); g.setAttribute('aMat', new THREE.BufferAttribute(mat, 4)); g.setIndex(new THREE.BufferAttribute(v < 65536 ? take(Uint16Array, p.index, p.index * 2) : take(Uint32Array, p.index, p.index * 4), 1)); g.computeBoundingSphere(); out[p.name ? `${p.name}/${p.lod}/${p.part}` : p.part] = g;
  }
  return out;
}
/** A picture of squares stacked on top of each other, as a stack of textures */
async function stack(url: string): Promise<THREE.DataArrayTexture> {
  const im = await new THREE.ImageLoader().loadAsync(url), w = im.width, c = document.createElement('canvas'); c.width = w; c.height = w; const x = c.getContext('2d', { willReadFrequently: true })!, d = new Uint8Array(w * w * 4 * LAYERS);
  for (let i = 0; i < LAYERS; i++) { x.drawImage(im, 0, i * w, w, w, 0, 0, w, w); d.set(x.getImageData(0, 0, w, w).data, i * w * w * 4); }
  const t = new THREE.DataArrayTexture(d, w, w, LAYERS); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.minFilter = THREE.LinearMipmapLinearFilter; t.magFilter = THREE.LinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}

/** The street whose windows show each other: metres along it, up, and from its middle to the fronts */
const STRIP = { L: 230, H: 25, off: 9.5 };
const NOISE = `float hh(vec2 p){ p = fract(p*vec2(123.34,345.45)); p += dot(p,p+34.345); return fract(p.x*p.y); } float hn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(hh(i),hh(i+vec2(1,0)),f.x), mix(hh(i+vec2(0,1)),hh(i+vec2(1,1)),f.x), f.y); }`;
/** Where the leaves of a card and the earth of a worn patch are; the rest of the triangle is not there. */
const HOLES = `bool gone(int K, vec2 u, vec2 p, float dirt, float far){ if (K == 10) return texture(tSurf, vec3(u, 10.)).g < .25 - .12*clamp(far/40., 0., 1.); if (K == 14) return hn(p*2.3)*.45 + hn(p*7.)*.3 + hh(floor(p*42.))*.25 > dirt*1.1; return false; }`;
/** A close look at the sun: one finely drawn shadow picture of what stands round the eye. The shadow map of the whole view has 6 cm to a dot, coarser than a window frame, which made its edges into saws. */
const SUN = { half: 24, size: 2560, far: 110 };
export interface Sun { /** The table of blasts */ tBreak: { value: THREE.Texture }; tSun: { value: THREE.Texture | null }; uSun: { value: THREE.Matrix4 }; uSunOn: { value: number }; /** The two sides of a street as pictures, for its windows to show */ tStrip: { value: THREE.Texture | null }; uStrip: { value: THREE.Vector4 }; uStripOn: { value: number } }
const SHADOW = `uniform highp sampler2DShadow tSun; uniform mat4 uSun; uniform float uSunOn;
vec2 sunFine(vec3 p, vec3 n){ vec4 c = uSun*vec4(p + n*.014, 1.); vec3 q = c.xyz; if (uSunOn < .5 || any(lessThan(q, vec3(.002))) || any(greaterThan(q, vec3(.998)))) return vec2(1., 0.); vec2 b = abs(q.xy-.5); q.z -= .00022; float s = 0., e = 1.1/${SUN.size.toFixed(1)}; for (int i=0;i<3;i++) for (int j=0;j<3;j++) s += texture(tSun, vec3(q.xy + vec2(i-1,j-1)*e, q.z)); return vec2(s/9., 1.-smoothstep(.43, .49, max(b.x, b.y))); }
// The coarse map, smoothed over four dots so that its own grid does not show; things within 90 cm are left to the fine one
float sunCoarse(sampler2D m, vec2 size, vec4 c, float bias, float skip){ vec3 q = c.xyz/c.w; q.z += bias - skip; if (any(lessThan(q, vec3(0.))) || any(greaterThan(q, vec3(1.)))) return 1.; vec2 t = q.xy*size - .5, f = fract(t), i = floor(t); vec2 a = (1.-f)*(1.-f)*(1.-f)/6., b = (4.-6.*f*f+3.*f*f*f)/6., d = f*f*f/6., k = 1.-a-b-d; vec4 wx = vec4(a.x,b.x,k.x,d.x), wy = vec4(a.y,b.y,k.y,d.y); float s = 0.; for (int y=0;y<4;y++) for (int x=0;x<4;x++) s += wx[x]*wy[y]*texture2DCompare(m, (i + vec2(x,y) - .5)/size, q.z); return s; }`;
/** What stands across the street, seen in a window: the ray is followed to the row of houses opposite and looked up in its picture */
const ACROSS = `uniform sampler2D tStrip; uniform vec4 uStrip; uniform float uStripOn;
vec4 across(vec3 p, vec3 R){ vec2 q = p.xz-uStrip.xy, a = uStrip.zw, n = vec2(-a.y, a.x); float own = dot(q, n), c = dot(R.xz, n), s = sign(c); if (uStripOn < .5 || abs(own) > 16. || abs(c) < .02 || own*s > -6.) return vec4(0.); float t = (s*${STRIP.off.toFixed(1)}-own)/c; vec3 h = p+R*t; float u = dot(h.xz-uStrip.xy, a)/${STRIP.L.toFixed(1)}, v = h.y/${STRIP.H.toFixed(1)}; if (abs(u) > .5 || v > .99) return vec4(0.); vec4 k = texture2D(tStrip, vec2(.5-s*u, (clamp(v, .005, .985) + (s > 0. ? 0. : 1.))*.5)); k.a *= smoothstep(.5, .47, abs(u)); return k; }`;
export function material(U: CityUniforms, surf: THREE.Texture, bump: THREE.Texture, glass: boolean, sun: Sun, kit = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 1, metalness: 0, transparent: glass, side: glass ? THREE.FrontSide : THREE.DoubleSide }); m.shadowSide = THREE.DoubleSide; if (glass) m.depthWrite = false;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { tCity: U.tCity, uLamp: U.uLamp, tSurf: { value: surf }, tBump: { value: bump } }, sun);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\n${kit ? 'attribute vec4 iA, iB;' : '#ifdef USE_INSTANCING\nattribute vec4 iA;\n#endif'}\nattribute vec2 aUv; attribute vec4 aTint, aMat; varying vec3 vW, vWN, vO; varying vec2 vU; varying vec4 vT; varying float vDirt; flat varying float vK, vSlot, vTough;`)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n{ mat4 M = modelMatrix;\n#ifdef USE_INSTANCING\nM = M*instanceMatrix;\n#endif\nvW = (M*vec4(position,1.)).xyz; vWN = mat3(M)*normal; vO = position; vU = aUv/1024.; vT = aTint; vK = aMat.x; vDirt = aMat.y/255.; vTough = max(0., aMat.z-200.);\n#ifdef USE_INSTANCING\nvSlot = iA.w*255.;\n#else\nvSlot = aMat.w;\n#endif\n' + (kit ? '\nif (vT.r > 0. && vT.g == 0. && vT.b > 0.) vT.rgb = iA.rgb*vT.r; else if (vT.r == 0. && vT.g > 0.) vT.rgb = iB.rgb*vT.g; }' : ' }'));
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray tSurf, tBump; varying vec3 vW, vWN, vO; varying vec2 vU; varying vec4 vT; varying float vDirt; flat varying float vK, vSlot, vTough; ${CITY_LIGHT_GLSL}\n${NOISE}\n${BREAK_GLSL}\n${HOLES}\n${ACROSS}`)
      .replace('#include <lights_fragment_maps>', '#include <lights_fragment_maps>\n#ifdef USE_ENVMAP\nif (' + glass + ' || K == 12) { vec4 op = across(vW, reflect(normalize(vW-cameraPosition), wn)); radiance = mix(radiance, op.rgb, op.a); }\n#endif')
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n#ifdef USE_SHADOWMAP\n${SHADOW}\n#endif`)
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(/getShadow\( directionalShadowMap[^;]*vDirectionalShadowCoord\[ i \] \)/, 'houseSun'))
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nif (K == 10) normal = normalize(vNormal); /* a card is lit as the side of the plant it is on, whichever way it faces */')
      .replace('#include <map_fragment>', `
        int K = int(vK+.5); float dist = length(vW-cameraPosition); if (gone(K, vU, vO.xz, vDirt, dist)) discard;
        vec3 bk = broken(vSlot, vW, K, vTough); if (bk.x > .5 || bk.z > .5 && (K == 12 || ${glass}) && fell(vW, vU)) discard;
        bool far = K > 14 && K < 18, old = K == 18; if (old) K = 1; if (far) K = K == 15 ? 1 : K == 16 ? 3 : 8; vec3 tint = pow(vT.rgb, vec3(2.2)), P = vec3(vU, K == 13 ? 0. : K == 14 ? 9. : float(K)), wn = normalize(vWN)*(gl_FrontFacing || K == 10 ? 1. : -1.); vec4 bp = far ? vec4(.5,.5,.85,1.) : texture(tBump, P); float ao = vT.a, rough = bp.b, metal = 0.;
        float houseSun = 1.;
        #if defined(USE_SHADOWMAP) && NUM_DIR_LIGHT_SHADOWS > 0
        // Looked up only where the answer can matter: not on what faces away from the sun, nor twice for what is in the shade already
        if (dot((viewMatrix*vec4(wn, 0.)).xyz, directionalLights[0].direction) < -.12) houseSun = 0.;
        else { vec2 fine = sunFine(vW, wn); houseSun = mix(1., fine.x, fine.y); if (houseSun > .004) houseSun = min(houseSun, sunCoarse(directionalShadowMap[0], directionalLightShadows[0].shadowMapSize, vDirectionalShadowCoord[0], directionalLightShadows[0].shadowBias, fine.y*.001)); }
        #endif
        vec2 wall = abs(wn.x) > abs(wn.z) ? vW.zy : vW.xy; float up = wn.y;
        vec3 col = tint*(far ? (K == 3 ? textureLod(tSurf, vec3(.5,.5,3.), 8.).rgb : textureLod(tSurf, vec3(.5,.5,float(K)), 8.).rrr)*2. : K == 3 ? texture(tSurf, P).rgb*2. : texture(tSurf, P).rrr*2.);
        if (far && vDirt > .02) { // a wall some hundred metres off: frames round dark panes, smoothed over the size of a dot
          vec2 q = abs(fract(vU)-.5), e = fwidth(vU)*.7+.001, half2 = vec2(vDirt*.5, .29); float pane = (1.-smoothstep(half2.x-.05-e.x, half2.x-.05+e.x, q.x))*(1.-smoothstep(half2.y-.03-e.y, half2.y-.03+e.y, q.y)), frame = (1.-smoothstep(half2.x+.05-e.x, half2.x+.05+e.x, q.x))*(1.-smoothstep(half2.y+.05-e.y, half2.y+.05+e.y, q.y)); vec2 id = floor(vU); float lit = hh(id*1.7+floor(vW.xz*.1));
          col = mix(col, vec3(.42,.40,.36), frame*.7); col = mix(col, mix(vec3(.022,.026,.03), vec3(.2,.19,.17), step(.72, lit)*.6), pane*.92); rough = mix(rough, .22, pane); }
        if (K == 7) { vec2 id = floor(vU*vec2(8.,6.)); float a = hh(id*.173+.5), b = hh(id*.119+7.3); col *= mix(1., (.74+.36*a)*(b > .96 ? .6 : 1.), 1.-.6*smoothstep(30., 90., dist)); col *= mix(vec3(1.), vec3(1.1,.94,.84), b*.7); }
        if (K == 13) { col = tint*(1.-.06*hn(vO.xz*2.)); rough = .3 + .35*vDirt; }
        // Big soft unevenness, so that no wall or roof is one flat colour
        float big = hn(wall*.45 + vW.xz*.13)*.6 + hn(wall*1.7)*.4; if (K != 0 && K != 10 && K != 12 && K != 13) col *= .9 + .2*big; if (far) col *= K == 1 ? .87 : .92;
        if (K == 1 && !far) { // old render: mended places with an edge to them, damp clouds, hairline cracks that come and go
          float mend = hn(wall*vec2(.62,.8)+vec2(3.7,9.1)) + .10*hn(wall*6.), m1 = smoothstep(.70, .725, mend); col *= mix(vec3(1.), vec3(.87,.885,.91), m1); rough = mix(rough, 1., m1);
          col *= mix(vec3(1.06,1.035,1.), vec3(.84,.83,.81), smoothstep(.25, .85, hn(wall*vec2(.33,.5)+1.7)*.65 + hn(wall*vec2(1.6,1.1)+5.)*.35)); col *= .955 + .09*hn(wall*9.);
          if (dist < 40.) { vec2 cw = wall + .30*vec2(hn(wall*2.7), hn(wall*2.7+11.)) + .05*vec2(hn(wall*15.), hn(wall*15.+4.)); float cr = abs(hn(cw*vec2(1.25,.8)+31.)-.5), cg = max(fwidth(cr), 1e-4), line = (1.-smoothstep(.0025, .0025+cg*1.3, cr))*min(1., .0032/cg);
          col *= 1. - .45*line*smoothstep(40., 28., dist)*smoothstep(.64, .76, hn(wall*.75+17.))*smoothstep(.36, .5, hn(wall*2.1+3.)); }
        }
        if (old) { // where render has come off an old wall: the edge first dark, then bricks, some of it mended with bare cement
          float gone = hn(wall*vec2(.21,.27)+vec2(41.,3.))*.62 + hn(wall*vec2(.9,1.1)+13.)*.27 + hn(wall*5.3)*.11, lim = .69 - .13*smoothstep(.35, .8, hn(vW.xz*.045+7.)) - .07*smoothstep(3.5, .3, vW.y), e = max(fwidth(gone), .004), m = smoothstep(lim, lim+e, gone);
          if (m > 0.) { vec3 bv = vec3(dot(vW.xz, vec2(wn.z, -wn.x))/1.5, vW.y/1.5, 3.); vec3 bc = texture(tSurf, bv).rgb*2.*mix(vec3(.30,.17,.125), vec3(.36,.27,.20), hn(wall*.12+51.)); bc = mix(bc, vec3(.40,.385,.35)*(.85+.3*hn(wall*7.)), smoothstep(.60, .66, hn(wall*vec2(.7,1.3)+77.))*.9); bc *= .72 + .28*smoothstep(0., .035, gone-lim); col = mix(col, bc, m); vec4 b2 = texture(tBump, bv); bp = mix(bp, b2, m); rough = mix(rough, .95, m); }
          col *= 1. - .22*(1.-m)*smoothstep(lim-.03, lim, gone); }
        if (K == 8 && !far) { float s1 = hn(wall*vec2(.9,.55)+2.), s2 = hn(wall*vec2(5.,2.2)+8.); col *= mix(vec3(1.05,1.04,1.02), vec3(.85,.845,.83), smoothstep(.25, .9, s1*.75+s2*.25)); col = mix(col, col*vec3(.98,1.,.95), smoothstep(.6,.9,s1)); }
        if (K == 14) { col *= .8+.4*hn(vO.xz*5.); rough = 1.; }
        if (!far && (K == 1 || K == 8) || K == 4 && ao < .9) { // rain streaks, splashed foot, grime where water sits
          float bend = wall.x + .05*hn(wall*vec2(1.,3.)), st = hn(vec2(bend*1.3, wall.y*.3))*.55 + hn(vec2(bend*7.3, wall.y*.5))*.25 + hn(vec2(bend*23., wall.y*.6))*.2, g = clamp(vDirt*(.35+1.25*smoothstep(.3, .8, st)) + .16*smoothstep(.55, .9, big), 0., 1.);
          col *= mix(vec3(1.), vec3(.46,.435,.39), g*.85); rough = min(1., rough + .05*g);
        } else if (K == 2 || K == 7) { // lichen and moss
          float mo = smoothstep(.38, .8, hn(vO.xz*3.1)*.5 + hn(vO.xz*13.)*.3 + vDirt*.55); col = mix(col, vec3(.075,.078,.045)*(.7+.6*big), mo*.62); col = mix(col, vec3(.25,.25,.22), smoothstep(.80,.95,hn(vO.xz*23.)*.7+hn(vO.xz*61.)*.3)*.3*(1.-smoothstep(14., 40., length(vW-cameraPosition))));
        } else if (K == 13) { float du = vDirt*(.5+big*.8); col = mix(col, vec3(.16,.14,.115), min(.8, du)); } else if (K != 10 && K != 12 && K != 14) col *= 1. - vDirt*.35*(.5+big);
        if (K == 5) { metal = .55; }
        if (K == 12) rough = .05;
        if (vTough > 54. && K == 9) col = rubble(vW, wn, vT.a, dist);
        if (bk.y > 0.) { col = mix(col, vec3(.014,.0125,.011), bk.y*(.78+.2*big)); rough = mix(rough, 1., bk.y); metal *= 1.-bk.y; }
        diffuseColor.rgb = col;${glass ? 'diffuseColor.rgb = vec3(.02,.026,.026); rough = .02;' : ''}
        vec4 cL = cityAt(vW.xz + wn.xz*3.); float cOpen = openAt(cL, vW.y);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(rough, .02, 1.);').replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metal;')
      .replace('#include <normal_fragment_maps>', `{ vec3 dp = dFdx(-vViewPosition), dq = dFdy(-vViewPosition); vec2 du = dFdx(vU), dv = dFdy(vU); vec3 a = cross(dq, normal), b = cross(normal, dp), T = a*du.x + b*dv.x, B = a*du.y + b*dv.y; float k = max(dot(T,T), dot(B,B)); vec2 q = bp.rg*2.-1.; if (k > 0. && !far && K != 12 && K != 13) normal = normalize(normal + (T*q.x + B*q.y)*inversesqrt(k)); }`)
      .replace('#include <aomap_fragment>', `{ float o = ${glass ? '1.' : 'ao'}, far = smoothstep(65., 90., length(vW-cameraPosition)), b = mix(1., sunAt(cL, vW.y), far); reflectedLight.directDiffuse *= b*mix(1., o, .25); reflectedLight.directSpecular *= b; vec3 multi = max(vec3(o), ((o*(2.0404*diffuseColor.rgb-.3324) + (-4.7951*diffuseColor.rgb+.6417))*o + (2.7552*diffuseColor.rgb+.6903))*o); reflectedLight.indirectDiffuse *= cOpen*${glass ? '1.' : 'multi'}; reflectedLight.indirectSpecular *= cOpen*mix(1., o, .85);
        // Light thrown back up by the street and the garden: the sky picture has no ground in it
        #if defined(ENVMAP_TYPE_CUBE_UV) && NUM_DIR_LIGHTS > 0
        { vec3 upw = normalize((viewMatrix*vec4(0.,1.,0.,0.)).xyz); vec3 back = (getIBLIrradiance(upw) + directionalLights[0].color*max(0., dot(directionalLights[0].direction, upw))*.55)*vec3(.17,.16,.135)*(.5-.5*wn.y)*(.4+.6*o); reflectedLight.indirectDiffuse += back*BRDF_Lambert(diffuseColor.rgb)*cOpen; }
        #endif
        if (K == 10) { reflectedLight.indirectSpecular *= .35; reflectedLight.directSpecular *= .5; }
        reflectedLight.indirectDiffuse += diffuseColor.rgb*uLamp*cL.a*smoothstep(7.,0.,vW.y); }`)
      ;
    if (glass) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', '{ float f = .04 + .96*pow(1.-clamp(dot(normalize(vViewPosition), normal),0.,1.), 5.); outgoingLight = (reflectedLight.directSpecular + reflectedLight.indirectSpecular)/max(.18, f*2.2); diffuseColor.a = clamp(.18 + f*2.2, 0., 1.); outgoingLight *= diffuseColor.a > 0. ? 1. : 0.; }\n#include <opaque_fragment>');
  };
  m.customProgramCacheKey = () => 'house' + glass + kit; return m;
}

/** Depth as three packs it for its shadow map, without what is not there; the fine sun map uses it too and keeps only the depth. */
export function depth(surf: THREE.Texture, sun: Sun) {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (s) => { s.uniforms.tSurf = { value: surf }; s.uniforms.tBreak = sun.tBreak;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\n#ifdef USE_INSTANCING\nattribute vec4 iA;\n#endif\nattribute vec2 aUv; attribute vec4 aMat; varying vec2 vU, vP; varying vec3 vBW; varying float vDirt; flat varying float vK, vSlot, vTough;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvU = aUv/1024.; vP = position.xz; vK = aMat.x; vDirt = aMat.y/255.; vTough = max(0., aMat.z-200.);\n#ifdef USE_INSTANCING\nvBW = (modelMatrix*instanceMatrix*vec4(position,1.)).xyz; vSlot = iA.w*255.;\n#else\nvBW = (modelMatrix*vec4(position,1.)).xyz; vSlot = aMat.w;\n#endif\n');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nprecision highp sampler2DArray; uniform sampler2DArray tSurf; varying vec2 vU, vP; varying vec3 vBW; varying float vDirt; flat varying float vK, vSlot, vTough; ${NOISE}\n${BREAK_GLSL}\n${HOLES}`).replace('#include <map_fragment>', 'if (int(vK+.5) == 14 || int(vK+.5) == 12 || gone(int(vK+.5), vU, vP, vDirt, 0.) || broken(vSlot, vBW, int(vK+.5), vTough).x > .5) discard;'); };
  m.customProgramCacheKey = () => 'house-depth'; return m;
}

/** All modelled houses of a map. Each level of each house is one instanced mesh, filled with whichever stand at that distance; streets put together from shared parts are in `kit`. */
export class Houses {
  group = new THREE.Group(); kit: Kit | null = null; private sets: { spots: HouseSpot[]; lods: THREE.InstancedMesh[][] }[] = []; private mats: THREE.Material[] = []; private tex: THREE.Texture[] = []; private last = new THREE.Vector3(1e9, 0, 0);
  /** Which houses are broken, and how */ table = new BreakTable(); private sun: Sun = { tBreak: { value: this.table.tex }, tSun: { value: null }, uSun: { value: new THREE.Matrix4() }, uSunOn: { value: 0 }, tStrip: { value: null }, uStrip: { value: new THREE.Vector4() }, uStripOn: { value: 0 } }; private rt: THREE.WebGLRenderTarget | null = null; private strip: THREE.WebGLRenderTarget | null = null; private drawn = new THREE.Vector3(1e9, 0, 0); private gl: THREE.WebGLRenderer | null = null; private sunDir = new THREE.Vector3(0, 1, 0); private shade: THREE.Material | null = null;
  /** Show one level everywhere, for comparing them */ force = -1;
  constructor(private U: CityUniforms) {}
  async load(spots: HouseSpot[], street: { fronts: KitSpot[]; loose: Loose[]; marks?: [number, number, number, number, number][] }, gl: THREE.WebGLRenderer, sunDir: THREE.Vector3) {
    if (!spots.length) return; this.gl = gl; this.sunDir.copy(sunDir); const dt = new THREE.DepthTexture(SUN.size, SUN.size, THREE.UnsignedIntType); dt.compareFunction = THREE.LessEqualCompare; dt.minFilter = dt.magFilter = THREE.LinearFilter; this.rt = new THREE.WebGLRenderTarget(SUN.size, SUN.size, { depthTexture: dt, format: THREE.RedFormat, generateMipmaps: false }); this.sun.tSun.value = dt; const [surf, bump] = await Promise.all(['surf', 'bump'].map((n) => stack(`/city/${n}.webp`))); this.tex = [surf, bump]; const make = (glass: boolean, kit: boolean) => material(this.U, surf, bump, glass, this.sun, kit), solid = make(false, false), glass = make(true, false), shade = this.shade = depth(surf, this.sun), kitSolid = make(false, true), kitGlass = make(true, true), paint = make(false, false); paint.polygonOffset = true; paint.polygonOffsetFactor = -2; paint.polygonOffsetUnits = -4; this.mats = [solid, glass, shade, kitSolid, kitGlass, paint];
    await Promise.all([(async () => { const k = new Kit(unpack(await (await fetch('/city/kit.bin')).arrayBuffer()), { merged: solid, solid: kitSolid, glass: kitGlass, shade, paint }, street.fronts, street.loose, street.marks); this.kit = k; this.group.add(k.group); })(), ...[...new Set(spots.map((s) => s.house))].map(async (id) => {
      const mine = spots.filter((s) => s.house === id), lods = await Promise.all([0, 1, 2].map(async (k) => { const g = unpack(await (await fetch(`/city/${id}-${k}.bin`)).arrayBuffer()); const A = new THREE.InstancedBufferAttribute(new Uint8Array(mine.length * 4), 4, true); return Object.entries(g).map(([part, geo]) => { geo.setAttribute('iA', A); const m = new THREE.InstancedMesh(geo, part === 'glass' ? glass : solid, mine.length); m.castShadow = part === 'solid'; m.customDepthMaterial = shade; m.receiveShadow = true; m.frustumCulled = false; m.count = 0; m.visible = false; this.group.add(m); return m; }); })); this.sets.push({ spots: mine, lods });
    })]);
  }
  /** For drawing what is behind a broken wall */
  get merged() { return this.mats[0]; } get shadeOf() { return this.shade!; }
  stale() { this.last.x = this.drawn.x = 1e9; if (this.kit) this.kit.stale = true; }
  private known = new Map<number, Target[]>();
  /** The houses of a plot as things to break. `boxes`: what stops a drone at each of them, in the order of the plot's volumes */
  targets(id: number, spots: (HouseSpot & { id: number })[], boxes: () => Box[][]): Target[] {
    const had = this.known.get(id); if (had) { this.kit?.ready(id); return had; } const out: Target[] = [], own = boxes(), made = spots.find((s) => s.id === id);
    if (made) { const set = this.sets.find((s) => s.spots.includes(made)); if (!set) return []; const fam = made.house === 'family', w = fam ? 10.6 : 10, d = fam ? 8.6 : 11, glass = set.lods[0].find((m) => !m.castShadow)?.geometry, body: Body = { w, d, floors: fam ? [2.75, 1.5] : [3.9, 3.35, 3.2, 3.15], eave: fam ? 4.25 : 13.6, roof: 'tile', rise: fam ? 4.6 : 5.3, col: 0xe4dac4, faces: openings(w, d, fam ? 4.25 : 13.6, glass) }, x = made.x + Math.sin(made.yaw) * d / 2, z = made.z + Math.cos(made.yaw) * d / 2; if (!fam) body.faces[0].holes.push([3.7, 6.3, 0, 3.55]); /* its gateway */ out.push({ id, body, M: new THREE.Matrix4().makeRotationY(made.yaw).setPosition(x, made.y, z), frame: { x, y: made.y, z, yaw: made.yaw }, seed: id, tile: 0x8a4a34, geo: () => [0, 1, 2].map((k) => set.lods[k].find((m) => m.castShadow)!.geometry), mark: (s) => { made.slot = s; }, boxes: own[0] ?? [] }); }
    else this.kit?.ready(id).forEach((h, i) => { const L = h.L, inv = h.M.clone().invert(), kept = new Map<object, Float32Array>(), q = new THREE.Vector3(); out.push({ id, body: { w: L.w, d: L.d, floors: L.front.floors, eave: L.eave, roof: L.front.roof, rise: L.top - L.eave, col: L.front.col, faces: L.faces }, M: h.M, frame: { x: h.spot.x, y: h.M.elements[13], z: h.spot.z, yaw: h.spot.yaw }, seed: h.spot.seed, tile: L.front.tile ?? 0x6a4f44, geo: () => h.lods.map((m) => m.geometry), boxes: own[i] ?? [], mark: (s) => { h.broken = s > 0; h.lods.forEach((m) => stampSlot(m.geometry, s)); for (const o of h.ones) { o.slot = s; const a = kept.get(o); if (!s && a) o.at.set(a); } if (!s) kept.clear(); }, trim: (gone) => { for (const o of h.ones) { const room = o.id.startsWith('room-'); if (!room && o.id !== 'sign' || kept.has(o)) continue; q.set(o.x, o.y + (room ? 1 : 0), o.z).applyMatrix4(inv); if (gone(q.x, q.y, q.z, room)) { kept.set(o, o.at.slice()); o.at.fill(0, 0, 12); } } } }); });
    if (out.length) this.known.set(id, out); return out;
  }
  /** Draw the sun's fine shadow picture of what stands round the eye: again after every few metres, as only the eye moves */
  private draw(eye: THREE.Vector3) {
    if (!this.gl || !this.rt) return; const step = 7, at = new THREE.Vector3(Math.round(eye.x / step) * step, 6, Math.round(eye.z / step) * step); if (at.equals(this.drawn)) return; const S = SUN.half, near = this.sets.flatMap((s) => s.spots.filter((p) => Math.hypot(p.x - at.x, p.z - at.z) < S + 12).map((p) => ({ p, s }))), more = this.kit?.casters(at, S + 6) ?? []; this.drawn.copy(at); this.sun.uSunOn.value = near.length + more.length ? 1 : 0; if (!this.sun.uSunOn.value) return;
    const cam = new THREE.OrthographicCamera(-S, S, S, -S, 1, SUN.far), scene = new THREE.Scene(); cam.position.copy(at).addScaledVector(this.sunDir, SUN.far / 2); cam.lookAt(at); cam.updateMatrixWorld(); const add = (g: THREE.BufferGeometry, M: THREE.Matrix4) => { const m = new THREE.Mesh(g, this.shade!); m.matrixAutoUpdate = false; m.matrix.copy(M); m.frustumCulled = false; scene.add(m); };
    for (const { p, s } of near) { const src = s.lods[Math.hypot(p.x - eye.x, p.z - eye.z) < 30 ? 0 : 1].find((m) => m.castShadow); if (src) add(src.geometry, new THREE.Matrix4().makeRotationY(p.yaw).setPosition(p.x, p.y, p.z)); } for (const m of more) add(m.geometry, m.matrix);
    const r = this.gl, was = r.getRenderTarget(), auto = r.autoClear; r.autoClear = true; r.setRenderTarget(this.rt); r.render(scene, cam); r.setRenderTarget(was); r.autoClear = auto;
    this.sun.uSun.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam.projectionMatrix).multiply(cam.matrixWorldInverse);
  }
  /** Take a picture of each side of a street, from its middle, for the windows across it. a, b: ends of its centre line */
  photograph(r: THREE.WebGLRenderer, scene: THREE.Scene, a: [number, number], b: [number, number]) {
    if (!this.kit) return; const l = Math.hypot(b[0] - a[0], b[1] - a[1]), d = [(b[0] - a[0]) / l, (b[1] - a[1]) / l], mid = new THREE.Vector3((a[0] + b[0]) / 2, 0, (a[1] + b[1]) / 2), rt = this.strip = new THREE.WebGLRenderTarget(2048, 512, { type: THREE.HalfFloatType, samples: 4 }), was = r.getRenderTarget(), bg = scene.background, auto = r.autoClear, col = r.getClearColor(new THREE.Color()), al = r.getClearAlpha(); this.kit.fill(mid, 130); this.update(mid.clone().setY(8)); scene.background = null; r.setClearColor(0, 0); r.autoClear = false; r.setRenderTarget(rt); r.clear();
    // The first round is for the card alone: every house has been on it once in each form, so none makes the first flight stutter
    for (const s of [2, -2, 1, -1]) { if (s === 1) { rt.scissorTest = false; r.setRenderTarget(rt); r.clear(); } this.kit.update(mid, Math.abs(s) === 2 ? 1 : 0); const look = new THREE.Vector3(-d[1] * Math.sign(s), 0, d[0] * Math.sign(s)), cam = new THREE.OrthographicCamera(-STRIP.L / 2, STRIP.L / 2, STRIP.H, 0, 100, 150); cam.position.copy(mid).addScaledVector(look, -100); cam.lookAt(mid); cam.updateMatrixWorld(); rt.viewport.set(0, s > 0 ? 0 : 256, 2048, 256); rt.scissor.copy(rt.viewport); rt.scissorTest = true; r.setRenderTarget(rt); r.render(scene, cam); }
    this.last.x = 1e9; this.fresh = true; r.setRenderTarget(was); r.setClearColor(col, al); r.autoClear = auto; scene.background = bg; this.sun.tStrip.value = rt.texture; this.sun.uStrip.value.set(mid.x, mid.z, d[0], d[1]); this.sun.uStripOn.value = 1;
  }
  /** Time of the last full pass, and passes since something was made */ private passed = 0; private put = 0; private fresh = false;
  update(eye: THREE.Vector3) {
    // A little making in every frame; more of it for a moment after a jump to somewhere new, when hardly anything is there
    // What it made is put on show a few times a second, or at once when it was the last; a frame does one or the other, never both.
    const K = this.kit, now = performance.now(), moved = this.last.distanceToSquared(eye) >= 4, due = !!K?.fresh && (!K.stats.waiting || now - this.passed > 160); if (K && this.force < 0 && !K.stale && !due && (!moved || ++this.put > 2)) { this.put = 0; if (K.work(K.behind > 6 ? 8 : 2.2)) return; }
    if (K?.stale) this.drawn.x = 1e9; else if (!moved && !due) return; if (K?.shadow) { this.drawn.x = 1e9; K.shadow = false; } this.passed = now; this.last.copy(eye); const M = new THREE.Matrix4(), T = new THREE.Matrix4();
    for (const s of this.sets) { const n = [0, 0, 0]; for (const p of s.spots) { const d = Math.hypot(p.x - eye.x, p.y + 5 - eye.y, p.z - eye.z), k = this.force >= 0 ? this.force : d < HOUSE_LOD[0] ? 0 : d < HOUSE_LOD[1] ? 1 : 2; M.makeRotationY(p.yaw).premultiply(T.makeTranslation(p.x, p.y, p.z)); for (const m of s.lods[k]) { m.setMatrixAt(n[k], M); const a = m.geometry.getAttribute('iA') as THREE.InstancedBufferAttribute; if (a.array[n[k] * 4 + 3] !== (p.slot ?? 0)) { a.array[n[k] * 4 + 3] = p.slot ?? 0; a.needsUpdate = true; } } n[k]++; } s.lods.forEach((l, k) => l.forEach((m) => { m.count = n[k]; m.visible = n[k] > 0; m.instanceMatrix.needsUpdate = true; })); }
    this.kit?.update(eye, this.force); this.draw(eye);
    // The first pass of a flight puts one of everything on the card, with nothing in its matrix: made ready, but not seen. Without it the first house on the way costs a frame of 60 ms.
    if (this.fresh) { this.fresh = false; const all = [...this.sets.flatMap((q) => q.lods.flat()), ...this.kit?.idle() ?? []]; for (const m of all) if (!m.count) { m.count = 1; m.visible = true; } this.last.x = 1e9; }
  }
  dispose() { this.rt?.dispose(); this.strip?.dispose(); this.sun.tSun.value?.dispose(); this.kit?.dispose(); for (const s of this.sets) for (const l of s.lods) for (const m of l) { m.geometry.dispose(); m.dispose(); } this.mats.forEach((m) => m.dispose()); this.tex.forEach((t) => t.dispose()); }
}
