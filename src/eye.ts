import * as THREE from 'three';
/** Uniforms shared by the ground and everything growing on it. */
export const windU = { uTime: { value: 0 }, uWind: { value: new THREE.Vector2(1, 0.3) }, /** Horizontal view direction, so ground cover is spent in front of the camera */ uLook: { value: new THREE.Vector2(0, 0) }, /** Where detail is judged from while w is 1: a long lens brings the viewpoint close to what it looks at */ uEye: { value: new THREE.Vector4(0, 0, 0, 0) } };
export const EYE_GLSL = 'uniform vec4 uEye; vec3 eyeAt(){ return uEye.w > .5 ? uEye.xyz : cameraPosition; }\n';
