shader_type canvas_item;
#include "common.gdshaderinc"
uniform sampler2D tScene : filter_nearest, repeat_disable;
void fragment(){ vec2 N = 1./px; ivec2 b = ivec2(FRAGCOORD.xy)*2; int odd = int(N.y) & 1; // contact shading was only worked out on every other pixel each way
  float z = zAt(codeAt(tScene, (vec2(b)+.5)*px)), s = 0., w = 0.;
  for (int y=-2;y<2;y++) for (int x=-2;x<2;x++) { ivec2 q = b+ivec2(x,y)*2; uint c = codeAt(tScene, (vec2(q)+.5)*px); float Z = zAt(c), k = 1./(.06+abs(Z-z)/(1.+z*.06)); s += float(c >> 8u)/15.*k; w += k; } COLOR = vec4(vec3(s/w), 1.); }
