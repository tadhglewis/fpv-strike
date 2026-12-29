shader_type spatial;
render_mode unshaded, blend_add, depth_test_disabled, depth_draw_never, cull_disabled, skip_vertex_transform;
// Last thing drawn in the 3D picture. Works out contact shading and hides it, with the distance, in the picture's alpha, because later passes cannot see the depth buffer.
uniform highp sampler2D tDepth : hint_depth_texture, filter_nearest, repeat_disable; uniform float scale = 1.;
void vertex(){ POSITION = vec4(VERTEX.xy*2., .5, 1.); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(.06711056,.00583715)))); }
#if CURRENT_RENDERER == RENDERER_COMPATIBILITY
vec3 vp(float d, vec2 u, mat4 ip){ vec4 p = ip*vec4(vec3(u, d)*2.-1., 1.); return p.xyz/p.w; }
#else // Metal and Vulkan count depth from 1 at the eye to 0 far off
vec3 vp(float d, vec2 u, mat4 ip){ vec4 p = ip*vec4(u*2.-1., d, 1.); return p.xyz/p.w; }
#endif
void fragment(){ vec2 px = 1./VIEWPORT_SIZE; ivec2 at = ivec2(FRAGCOORD.xy), top = ivec2(VIEWPORT_SIZE)-1;
#define VP(u) vp(texelFetch(tDepth, clamp(ivec2((u)*VIEWPORT_SIZE), ivec2(0), top), 0).r, (floor((u)*VIEWPORT_SIZE)+.5)*px, INV_PROJECTION_MATRIX)
  vec2 v = SCREEN_UV; vec3 p = VP(v); float z = -p.z, ao = 1.;
  if (z < 170. && (at.x&1) == 0 && (at.y&1) == 0) {
    vec3 l = p-VP(v-vec2(px.x,0.)), r = VP(v+vec2(px.x,0.))-p, d = p-VP(v-vec2(0.,px.y)), t = VP(v+vec2(0.,px.y))-p, n = normalize(cross(abs(l.z)<abs(r.z)?l:r, abs(d.z)<abs(t.z)?d:t)); if (dot(n, p) > 0.) n = -n;
    float R = min(1.3, .35+z*.05), sr = clamp(R*scale/z, 3.*px.y, .16), a0 = ign(floor(FRAGCOORD.xy*.5)+.5)*6.2832, oc = 0.;
    for (int i=0;i<12;i++){ float k = (float(i)+.5)/12., a = a0+float(i)*2.39996; vec2 o = vec2(cos(a),sin(a))*sr*sqrt(k)*vec2(px.x/px.y,1.); vec3 q = VP(v+o)-p; float L = length(q); oc += max(0., dot(n,q)/max(L,1e-4)-.09-z*.0009)*smoothstep(R*1.6, R*.3, L); }
    ao = mix(clamp(1.-oc*2.3/12.,0.,1.), 1., smoothstep(90.,170.,z)); }
  uint code = uint(floor(ao*15.+.5))*256u+uint(clamp(log2(max(z,.1)*10.)*15.4545, 0., 255.)); ALBEDO = vec3(0.); ALPHA = sqrt(unpackHalf2x16(27648u+code).x); }
