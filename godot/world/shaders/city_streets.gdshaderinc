  // Goes in the middle of the terrain shader
if (inside) {
  vec4 la = texture(tLay, uvm), cv = texture(tCov, uvm), lt = cityAt(vW.xz); float d = (la.r*255.-128.)/12., px = max(max(length(dx), length(dy))*.8, .004); ax.r *= 1.-smoothstep(0.,3.,lt.r); cityOpen = 1.4*openAt(lt, .5);
  float grain = clamp(dot(col, vec3(.33))/.075, .35, 1.8), river = step(vW.y, -.9); if (river < .5) {
  float road = clamp(.5 - d/px, 0., 1.)*step(d, 5.);
  float n2 = vn(vW.xz*.23+7.), stain = vn(vW.xz*1.3);
  // Pavements, squares, courtyards and yards
  vec2 q = vW.xz; float gn = mix(1., grain, .35);
  vec3 walk = slabs(q, vec2(.6,.6), vec3(.205,.197,.183), .16, px, .006)*gn*(.86+.2*n2)*(1.-.10*stain);
  vec3 pc = slabs(q, vec2(1.2,.6), mix(vec3(.225,.214,.196), vec3(.15,.146,.142), step(.86, fract(q.x/7.2)))*(.86+.3*n1), .12, px, .007)*gn*(.9+.16*n2);
  vec3 ct = slabs(q.yx, vec2(.4,.2), vec3(.27,.215,.17), .3, px, .005)*gn*(.85+.25*n2);
  vec3 lot = col*(.95+.25*n2);
  float e = .5*clamp(px, .05, 1.); vec3 city = col;
  city = mix(city, lot, smoothstep(.5-e,.5+e,cv.g)); city = mix(city, ct, smoothstep(.5-e,.5+e,cv.a)); city = mix(city, d < 7.2 && cv.r > .5 && d > 0. ? (smoothstep(6.8,7.2,d) > .5 ? pc : walk) : pc, smoothstep(.5-e,.5+e,cv.r));
  { vec3 both = clamp((vec3(cv.r+cv.a, cv.g+cv.a, cv.r+cv.g)-1.5)/(2.*e)+.5, 0., 1.); // see layCity
    city = mix(city, vec3(.075,.052,.034)*(.55+.9*n1)*(.7+.6*stain)*gn, both.x); city = mix(city, vec3(.36,.29,.19)*(.82+.22*n1+.16*stain)*mix(1.,gn,.5), both.y); city = mix(city, mix(vec3(.035,.075,.055), vec3(.045,.088,.066), n2)*(.88+.18*stain)*gn, both.z); }
  // Carriageway: darker where tyres run, painted lines worn by traffic
  float v = (la.g*255.-128.)/8., j = la.a*25.5, w = 2.*(abs(v)-d), wave = la.b; float u = vW.x*.8+vW.z*.6;
  vec3 as = col*(.80+.30*n2); { float crack = smoothstep(.035, .0, abs(vn(vW.xz*.55)-.5))*smoothstep(.45,.7,n1); as *= 1.-.35*crack*(1.-smoothstep(.04,.2,px)); }
  as *= mix(1., .86+.12*n3, exp(-pow((abs(abs(v)-(w < 12. ? 2.2 : 3.4))-.85)/.4, 2.))); as *= 1.-.22*smoothstep(.55,.95,stain)*step(abs(d+1.3),1.);
  if (j > .05 && abs(v) < 11.) { float P = 0.; float run = step(5.4, j);
    float dash = clamp((.42-wave)*3.75/max(px,.02)+.5, 0., 1.);
    if (w < 12.) P = band(v, .06, px)*dash*run; else if (w < 17.) P = max(band(v, .07, px), band(abs(v)-(w < 14. ? 3.2 : 3.6), .06, px)*dash)*run; else P = max(band(abs(v)-.22, .07, px), max(band(abs(v)-3.6, .06, px)*dash, band(abs(v)-6.9, .08, px)))*run;
    if (w < 14.) P = max(P, band(abs(v)-(w*.5-2.35), .05, px)*run);
    P = max(P, band(j-2.6, 1.35, px)*mix(clamp((.25-abs(fract(v+.25)-.5))/px+.5, 0., 1.), .5, smoothstep(.4,1.1,px))*step(abs(v), w*.5-.35));
    as = mix(as, vec3(.56,.55,.52)*(.75+.3*grain), P*(.62+.36*smoothstep(.25,.6,vn(vW.xz*2.1)*.6+n3*.4)) ); }
  // Gutter and kerb stones
  float gut = band(d+.18, .16, px); as = mix(as, as*.62, gut); float stone = band(d-.13, .13, px); vec3 ks = vec3(.31,.305,.295)*(.85+.3*h21(floor(vec2(u, 0.))+step(0.,v)*9.))*(1.-.5*ruled(u, 1., .006, px));
  city = mix(city, as, road); city = mix(city, ks, stone*step(.02, cv.r+cv.b+cv.a+cv.g));
  // Dust and broken plaster where the shells fell
  float ash = clamp(lt.b*1.5*smoothstep(.25,.8, n1*.5+n3*.5+lt.b*.35), 0., .85); city = mix(city, vec3(.205,.19,.168)*(.6+.8*stain)*gn, ash);
  float soft = smoothstep(.45,.55,cv.b)*(1.-road)*(1.-smoothstep(.45,.55,cv.r)); float hard = 1.-soft; if (cv.r+cv.g+cv.b+cv.a < .4 && d > .3) { hard = 0.; }
  col = mix(col*mix(vec3(1.), vec3(.9,1.05,.8), .6*cv.b), city, max(hard, road)); det.xy = mix(det.xy, vec2(.5), hard*(1.-road)*.75); det.z = mix(det.z, .72, hard*(1.-road)*.6);
  cityGlow = lt.a; } }
