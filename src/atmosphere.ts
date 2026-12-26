import * as THREE from 'three';
import { SKIES } from './maps';

/** How bright the sky photo is drawn, looked up by haze density because each sky has its own. Haze has to match it or far hills glow. */
const skyBack = Object.values(SKIES).reduceRight((r, s) => `(abs(fogDensity-${s.fog.toFixed(6)})<1e-5?${s.back.toFixed(3)}:${r})`, '1.');

// Replaces three's flat fog and unbroken sunlight for every lit material. Importing this module patches the shared
// shader chunks, so it has to load before the first material compiles.

/** Skies with less haze than this have broken cloud, and so cast cloud shadows. */
export const CLEAR_HAZE = 0.0005;

export const NOISE_GLSL = /* glsl */`
float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`;

const C = THREE.ShaderChunk;
C.fog_pars_vertex = `
#ifdef USE_FOG
  varying vec3 vFogV;
#endif`;
// Camera-to-surface vector in world axes
C.fog_vertex = `
#ifdef USE_FOG
  vFogV = mvPosition.xyz * mat3(viewMatrix);
#endif`;
C.fog_pars_fragment = /* glsl */`
#ifdef USE_FOG
  uniform vec3 fogColor; uniform float fogDensity; varying vec3 vFogV;
  float skyH(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float skyN(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(skyH(i),skyH(i+vec2(1,0)),f.x),mix(skyH(i+vec2(0,1)),skyH(i+vec2(1,1)),f.x),f.y); }
  /** Soft shadows of the broken cloud overhead. The clouds are part of the sky photo, so these hold still too. */
  float cloudShade(vec3 w){
    if (fogDensity > ${CLEAR_HAZE}) return 1.;
    vec2 p = w.xz/430. + 3.7; float n = skyN(p)*.6 + skyN(p*2.3+9.)*.27 + skyN(p*5.1+4.)*.13;
    return mix(.38, 1., smoothstep(.70, .57, n));
  }
#endif`;
C.fog_fragment = /* glsl */`
#ifdef USE_FOG
{
  float fd = length(vFogV); vec3 fdir = vFogV/max(fd, 1e-3);
  // Haze thins with height, and scatters blue light a little sooner than red
  float od = fogDensity*fd*exp(-max(cameraPosition.y + vFogV.y*.5 - 30., 0.)/420.);
  vec3 ff = 1. - exp(-(od*od + od*.22)*vec3(.84, 1., 1.2));
  #if defined(STANDARD) && defined(USE_ENVMAP) && defined(ENVMAP_TYPE_CUBE_UV)
    // Haze takes the colour of the sky behind it, so distant ground melts into the horizon on every bearing
    vec3 fc = textureCubeUV(envMap, envMapRotation*normalize(vec3(fdir.x, max(fdir.y, 0.) + .05, fdir.z)), .3).rgb*${skyBack};
  #else
    vec3 fc = fogColor;
  #endif
  gl_FragColor.rgb = mix(gl_FragColor.rgb, fc, ff);
}
#endif`;
C.lights_fragment_begin = C.lights_fragment_begin.replace('getDirectionalLightInfo( directionalLight, directLight );', `getDirectionalLightInfo( directionalLight, directLight );
		#ifdef USE_FOG
			directLight.color *= cloudShade(vFogV + cameraPosition);
		#endif`);

/** The sun's disc and glare. Its energy was taken out of the sky photo to make a shadow-casting light, so it is drawn back in here. */
export function makeSun(dir: THREE.Vector3, col: THREE.Color): THREE.Mesh {
  const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: col } },
    vertexShader: 'varying vec2 v; void main(){ v = uv*2.-1.; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
    fragmentShader: 'varying vec2 v; uniform vec3 c; void main(){ float r = length(v), k = smoothstep(.046,.034,r)*26. + .11*exp(-r*7.)*smoothstep(1.,.5,r) + .010/(r*r+.006)*smoothstep(1.,.4,r); gl_FragColor = vec4(c*k, 1.); }' });
  const s = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m); s.scale.setScalar(6000 * 0.36); s.frustumCulled = false; s.renderOrder = -1; s.userData.dir = dir.clone(); return s;
}

/** The sky, read straight from its photo. three's own background first turns a 4k photo into a cube of 2k faces, 200 MB that nobody sees. Drawn last, only where nothing stands in front; alpha 0 marks "sky" for whoever photographs a scene. */
export function makeSky(photo: THREE.Texture): THREE.Mesh {
  const u = { tSky: { value: photo }, uBack: { value: 1 } }, m = new THREE.Mesh(new THREE.BoxGeometry(2, 2, 2), new THREE.ShaderMaterial({ name: 'sky', uniforms: u, side: THREE.BackSide, depthWrite: false, depthFunc: THREE.LessEqualDepth, blending: THREE.NoBlending, fog: false, toneMapped: false,
    vertexShader: 'varying vec3 vDir; void main(){ vDir = position; vec4 p = projectionMatrix*vec4(mat3(viewMatrix)*position, 1.); gl_Position = p.xyww; }',
    fragmentShader: 'uniform sampler2D tSky; uniform float uBack; varying vec3 vDir; void main(){ vec3 d = normalize(vDir); gl_FragColor = vec4(texture2D(tSky, vec2(atan(d.z, d.x)*.15915494+.5, asin(clamp(d.y, -1., 1.))*.31830989+.5)).rgb*uBack, 0.); }' }));
  m.name = 'sky'; m.frustumCulled = false; m.renderOrder = 1e4; m.matrixAutoUpdate = false; m.onBeforeRender = (_r, scene) => { u.uBack.value = scene.backgroundIntensity; (m.material as THREE.ShaderMaterial).uniformsNeedUpdate = true; }; return m;
}
