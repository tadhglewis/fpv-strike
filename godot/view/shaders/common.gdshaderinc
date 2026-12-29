render_mode unshaded, blend_disabled;
uniform vec2 px; // one pixel of the full picture
uint codeAt(sampler2D t, vec2 u){ float a = textureLod(t, u, 0.).a; return clamp(packHalf2x16(vec2(a, 0.)) & 0xffffu, 27648u, 31743u)-27648u; }
float zAt(uint c){ return exp2(float(c & 255u)/15.4545)*.1; }
