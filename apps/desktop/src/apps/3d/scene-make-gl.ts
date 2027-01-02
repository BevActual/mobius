/**
 * Materials made by rule: the shaders. Every rule works on one square that repeats, in metres, so its stones, boards and
 * threads are the size they really are. Chance comes from whole numbers only, so a recipe gives the same material on
 * every graphics card. First a rule says how high the surface stands (`form`); that is blurred, to know what is a hollow
 * and what an edge; then it is given its colors and finish and what lies over it (`finish`); last its bumps and how much
 * light gets into its hollows are worked out from the height.
 */
export const COMMON = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
uniform float T, seed, v[12]; uniform vec3 c[4]; uniform vec2 res; in vec2 uv;
uvec4 pcg(uvec4 a) { a = a * 1664525u + 1013904223u; a.x += a.y * a.w; a.y += a.z * a.x; a.z += a.x * a.y; a.w += a.y * a.z; a ^= a >> 16u; a.x += a.y * a.w; a.y += a.z * a.x; a.z += a.x * a.y; a.w += a.y * a.z; return a; }
/** Four numbers of a cell's own, the same again after \`per\` cells. */
vec4 rnd(vec2 cell, vec2 per, float salt) { vec2 w = mod(cell, per); return vec4(pcg(uvec4(uint(w.x + 0.5), uint(w.y + 0.5), uint(salt + 0.5), uint(seed + 0.5))) >> 8u) / 16777216.0; }
/** How many of this size, in metres, go into the square. */
vec2 many(vec2 size) { return max(vec2(1), floor(T / size + 0.5)); }
vec2 many(float size) { return many(vec2(size)); }
float n1(vec2 p, vec2 per, float salt) {
  vec2 i = floor(p), f = p - i, u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0); float r[4];
  for (int k = 0; k < 4; k++) { vec2 o = vec2(k & 1, k >> 1); float a = rnd(i + o, per, salt).x * 6.2831853; r[k] = dot(vec2(cos(a), sin(a)), f - o); }
  return 1.5 * mix(mix(r[0], r[1], u.x), mix(r[2], r[3], u.x), u.y);
}
/** Noise of a size in metres, about -1 to 1. */
float noise(vec2 q, vec2 size, float salt) { vec2 m = many(size); return n1(q * m, m, salt); }
float noise(vec2 q, float size, float salt) { return noise(q, vec2(size), salt); }
float cloud(vec2 q, vec2 size, int n, float gain, float salt) { vec2 m = many(size); float s = 0.0, a = 1.0, t = 0.0; for (int i = 0; i < n; i++) { if (m.x > res.x * 0.7) break; s += a * n1(q * m, m, salt + float(i)); t += a; a *= gain; m *= 2.0; } return s / max(t, 1e-6); }
float cloud(vec2 q, float size, int n, float gain, float salt) { return cloud(q, vec2(size), n, gain, salt); }
float ridge(vec2 q, float size, int n, float gain, float salt) { vec2 m = many(size); float s = 0.0, a = 1.0, t = 0.0; for (int i = 0; i < n; i++) { if (m.x > res.x * 0.7) break; s += a * (1.0 - 2.0 * abs(n1(q * m, m, salt + float(i)))); t += a; a *= gain; m *= 2.0; } return s / max(t, 1e-6); }
vec2 bend(vec2 q, float size, int n, float by, float salt) { return q + by / T * vec2(cloud(q, size, n, 0.5, salt), cloud(q, size, n, 0.5, salt + 31.0)); }
/** Strewn cells: x how far to the line between two, y how far to the cell's own point (both in metres), zw its numbers. */
vec4 cells(vec2 q, float size, float loose, float salt) {
  vec2 m = many(size), p = q * m, i = floor(p), f = p - i, to, at; float best = 9.0; vec4 id;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y); vec4 r = rnd(i + o, m, salt); vec2 d = o + 0.5 + (r.xy - 0.5) * loose - f; float l = dot(d, d); if (l < best) { best = l; to = d; at = o; id = r; } }
  float edge = 9.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 o = at + vec2(x, y); vec4 r = rnd(i + o, m, salt); vec2 d = o + 0.5 + (r.xy - 0.5) * loose - f, g = d - to; if (dot(g, g) > 1e-5) edge = min(edge, dot(0.5 * (to + d), normalize(g))); }
  return vec4(edge * T / m.x, sqrt(best) * T / m.x, id.zw);
}
/** Flakes broken off: shallow bowls, each leaning its own way, that meet in sharp ridges. In cells of \`size\`, about 0 to 1. */
float chips(vec2 q, vec2 size, float lean, float salt) {
  vec2 m = many(size), p = q * m, i = floor(p), f = p - i; float s = 9.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec2 o = vec2(x, y); vec4 r = rnd(i + o, m, salt); vec2 d = f - o - r.xy; s = min(s, dot(d, d) * 0.55 + dot(d, (r.zw - 0.5) * lean) + r.z * r.w * 0.7); }
  return s;
}
/** Stones strewn about: x how high it stands over where it lies, in metres, y its number, z how near its rim. */
vec3 stones(vec2 q, float size, float often, float sharp, float salt) {
  vec2 m = many(size), p = q * m, i = floor(p), f = p - i; vec3 s = vec3(-1, 0, 0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 o = vec2(x, y); vec4 r = rnd(i + o, m, salt), k = rnd(i + o, m, salt + 77.0); if (r.w > often) continue;
    vec2 d = f - o - 0.5 - (r.xy - 0.5) * 0.7; float a = r.z * 6.2831853, big = mix(0.26, 0.62, k.x * k.x); d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d / (big * vec2(1.0, mix(0.62, 0.95, k.y)));
    if (dot(d, d) > 1.6) continue;
    float w = -9.0, b = mix(0.16, 0.035, sharp);
    float sum = 0.0; for (int j = 0; j < 8; j++) { vec4 e = rnd(vec2(j, 3), vec2(64), salt + floor(r.w * 4096.0) + 200.0); float an = (float(j) + 0.8 * (e.x - 0.5)) * 0.7853982, g = dot(d, vec2(cos(an), sin(an))) * (1.0 + 0.35 * e.y); sum += exp((g - 1.0) / b); }
    sum += exp(((0.42 + 0.25 * k.z) + dot(d, k.zw - 0.5) * 0.5 - 1.0) / b); w = -b * log(sum);
    if (w * big > s.x) s = vec3(w * big, k.w, w);
  }
  return vec3(s.x * T / m.x, s.yz);
}
/** Fine straight marks: how strong the strongest one here is, 0 to 1. */
float marks(vec2 q, float len, float thick, float often, float turn, float spread, float salt) {
  vec2 m = many(len), p = q * m, i = floor(p), f = p - i; float s = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) for (int k = 0; k < 2; k++) {
    vec2 o = vec2(x, y); vec4 r = rnd(i + o, m, salt + float(k) * 7.0), e = rnd(i + o, m, salt + 40.0 + float(k) * 7.0); if (r.w > often) continue;
    vec2 d = f - o - r.xy; float a = turn + (r.z - 0.5) * spread; d = mat2(cos(a), -sin(a), sin(a), cos(a)) * d; d.y += (e.x - 0.5) * 0.5 * d.x * d.x; float l = 0.15 + 0.8 * e.y;
    s = max(s, (1.0 - smoothstep(0.3, 1.0, abs(d.y) * T / m.x / (thick * (0.4 + e.z)))) * (1.0 - smoothstep(0.6, 1.0, abs(d.x) / l)) * (0.25 + 0.75 * e.w));
  }
  return s;
}
float sat(float a) { return clamp(a, 0.0, 1.0); }
vec3 dye(vec3 a, float by) { return pow(max(a, 0.0), vec3(exp2(-by))); }
`;

/** Each rule: \`form\` gives the height in metres and three things of its own; \`look\` its colors and finish from them. */
export const RULES: Record<string, string> = {
  ground: `
// v: 0 stones, 1 stone size, 2 sharp, 3 dry cracks, 4 crumbs, 5 uneven, 6 loose leaves of soil
vec4 form(vec2 q) {
  vec2 w = bend(q, 0.25, 3, 0.02, 3.0);
  float low = cloud(w, 0.7, 4, 0.45, 10.0), h = low * 0.03 * v[5] + cloud(w, 0.09, 5, 0.55, 14.0) * 0.007 * (0.3 + v[5]);
  vec4 k = cells(bend(q, 0.06, 4, 0.02, 5.0), 0.16, 0.95, 20.0); float wide = 0.0015 + 0.006 * k.z * v[3], gap = v[3] > 0.0 ? 1.0 - smoothstep(wide * 0.5, wide * 1.6, k.x) : 0.0;
  float curl = v[3] * 0.006 * exp(-k.x / 0.016);
  h = mix(h, h * 0.5, v[3]) + curl - gap * 0.02 * min(1.0, v[3] * 2.0);
  float matter = 0.0, id = 0.0, dry = 1.0 - gap;
  // Crumbs of the soil itself, finer and finer.
  for (int i = 0; i < 4; i++) { float s = 0.045 / exp2(float(i)); vec3 a = stones(q, s, (0.45 + 0.5 * sat(0.5 + low)) * v[4], 0.1, 100.0 + float(i) * 9.0); if (a.x > 0.0) { float u = h + a.x * 0.5 - s * 0.1; if (u > h) { h = u; id = a.y; } } }
  h += cloud(q, 0.006, 3, 0.7, 60.0) * 0.0009;
  // Stones, the large ones few and sunk in.
  for (int i = 0; i < 5; i++) { float s = v[1] / exp2(float(i)) * (1.0 + 0.13 * float(i)); if (s < 2.5 * T / res.x) break; float patchy = sat(0.5 + 1.2 * cloud(q, 0.5, 2, 0.5, 30.0 + float(i))); vec3 a = stones(q, s, v[0] * (0.34 + 0.06 * float(i)) * (0.15 + 1.3 * patchy), v[2], 200.0 + float(i) * 9.0);
    if (a.z > 0.0) { float u = h * 0.6 + a.x * 0.85 - s * 0.075; if (u > h) { h = u; matter = 1.0; id = a.y; } } }
  return vec4(h, matter, id, gap);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float patches = cloud(q, 0.45, 5, 0.55, 300.0), fine = cloud(q, 0.012, 4, 0.75, 310.0), id = f.z;
  vec3 soil = mix(c[0], c[1], sat(0.5 + patches * 0.9 + fine * 0.35 - hollow * 55.0)); soil *= 0.86 + 0.3 * id + fine * 0.16;
  vec3 stone = mix(c[2], c[3], smoothstep(0.15, 0.85, fract(id * 7.31))) * (0.62 + 0.62 * id); stone *= 1.0 + 0.2 * cloud(q, 0.01, 4, 0.7, 320.0 + floor(id * 9.0)) + 0.1 * fine; 
  float dust = sat(0.25 + cloud(q, 0.03, 4, 0.6, 330.0) * 0.8 - hollow * 90.0); stone = mix(stone, soil * 1.06, 0.25 + dust * 0.45);
  col = mix(soil, stone, f.y); rough = mix(0.96, 0.78 + 0.12 * dust, f.y); col *= 1.0 - 0.45 * f.w;
}`,
  rock: `
// v: 0 broken, 1 piece size, 2 layers, 3 cracks, 4 rough
vec4 form(vec2 q) {
  vec2 w = bend(q, v[1] * 1.3, 3, v[1] * 0.22, 3.0); vec2 flat_ = vec2(1.0 + 1.6 * v[2], 1.0);
  float h = cloud(q, v[1] * 2.4, 3, 0.5, 10.0) * v[1] * 0.16, amp = v[1] * 0.30, s = v[1];
  for (int i = 0; i < 5; i++) { if (s < 4.0 * T / res.x) break; vec2 b = bend(w, s * 0.5, 2, s * 0.14, 15.0 + float(i) * 3.0); float a = chips(b, s * flat_, 2.3, 20.0 + float(i)), here = sat(0.55 + 0.9 * cloud(q, s * 3.0, 2, 0.5, 40.0 + float(i))); h += amp * v[0] * (i == 0 ? 1.0 : here) * (a - 0.3); amp *= 0.46; s *= 0.47; }
  float bed = 0.5;
  if (v[2] > 0.0) {
    // Beds laid one on another: hard ones stand out, soft ones between them are eaten back, all a little bent.
    vec2 b = bend(bend(q, v[1] * 2.4, 2, v[1] * 0.22, 60.0), 0.05, 4, 0.012, 64.0); float thick = v[1] * 0.42;
    float a = noise(b, vec2(T, thick), 61.0), m = noise(b, vec2(T * 0.5, thick * 0.37), 62.0), f = noise(b, vec2(T * 0.34, thick * 0.11), 63.0);
    float hard = smoothstep(-0.12, 0.16, a + 0.35 * m), ledge = smoothstep(-0.1, 0.12, m + 0.3 * f); bed = sat(0.5 + 0.55 * a + 0.4 * m + 0.25 * f);
    h += v[2] * v[1] * (0.13 * hard + 0.055 * ledge + 0.016 * f) * (0.75 + 0.35 * cloud(q, v[1] * 0.8, 3, 0.5, 66.0));
  }
  vec4 k = cells(bend(w, v[1] * 0.3, 4, v[1] * 0.2, 70.0), v[1] * 1.9, 1.0, 71.0); float open = 0.0008 + 0.0045 * v[1] * 3.0 * k.z * v[3], crack = v[3] > 0.0 ? (1.0 - smoothstep(open * 0.4, open * 2.2, k.x)) * smoothstep(0.1, 0.45, v[3] * 0.7 + cloud(q, v[1] * 1.5, 2, 0.5, 75.0)) : 0.0;
  h -= crack * v[1] * 0.1;
  h += (cloud(q, 0.03, 5, 0.62, 80.0) * 0.0032 + cloud(q, 0.004, 2, 0.8, 90.0) * 0.0006) * (0.25 + 1.3 * v[4]);
  float pit = cells(q, 0.014, 1.0, 95.0).y; h -= (1.0 - smoothstep(0.001, 0.0035, pit)) * 0.0018 * v[4];
  return vec4(h, bed, k.w, crack);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float big = cloud(bend(q, 0.3, 3, 0.1, 99.0), 0.55, 5, 0.55, 300.0), mid = cloud(q, 0.05, 5, 0.65, 310.0), grain = cloud(q, 0.004, 2, 0.8, 320.0);
  col = mix(c[0], c[1], sat(0.5 + big * 0.95 + mid * 0.4 + (f.y - 0.5) * v[2] * 1.5)); col = mix(col, c[2], sat(wide * 26.0 / max(0.15, v[1] * 4.0) * 0.8 + mid * 0.5 - 0.1) * 0.55);
  float vein = ridge(bend(q, 0.1, 3, 0.05, 340.0), 0.35, 2, 0.5, 341.0); col = mix(col, c[3], smoothstep(0.9, 0.985, vein) * 0.55 * smoothstep(0.0, 0.4, big + 0.1));
  col *= 1.0 + mid * 0.22 + grain * 0.17; col *= 1.0 - sat(-hollow * 130.0) * 0.38; col = mix(col, col * 1.22 + 0.02, sat(hollow * 120.0) * 0.5); col *= 1.0 - 0.5 * f.w; rough = 0.82 + 0.1 * mid;
}`,
  wood: `
// v: 0 board width, 1 ring width, 2 knots, 3 weathered, 4 gap, 5 variety, 6 grain felt, 7 shine
vec2 board(vec2 q, out vec2 at, out vec4 r, out float gap) {
  vec2 m = many(vec2(max(v[0] * 11.0, T), v[0])); m.x = max(1.0, m.x); float row = floor(q.y * m.y), o = rnd(vec2(0, row), m, 1.0).x, x = q.x * m.x + o, one = floor(x);
  at = vec2(q.x * T, (fract(q.y * m.y) - 0.5) * T / m.y); r = rnd(vec2(one, row), m, 2.0);
  vec2 e = vec2(min(x - one, one + 1.0 - x) * T / m.x, T / m.y * 0.5 - abs(at.y)); gap = min(e.x, e.y); return vec2(row + one * 31.0 + (one >= m.x ? -m.x * 31.0 : 0.0), row);
}
float rings(vec2 q, vec2 at, vec4 r, float id, out float knot) {
  float s = 400.0 + id, x = q.x; vec2 line = vec2(x, fract(r.w + at.y / T));
  float lean = noise(vec2(x, 0.5), vec2(T * 0.5, T), s) * 0.022 + noise(vec2(x, 0.5), vec2(T * 0.2, T), s + 1.0) * 0.006, deep = 0.006 + 0.05 * r.y * r.y + lean * (0.4 + r.y), off = (r.z - 0.5) * v[0] * 1.5;
  float y = at.y + 0.0035 * cloud(line, vec2(T * 0.25, 0.03), 3, 0.5, s + 2.0) + noise(vec2(x, 0.5), vec2(T * 0.34, T), s + 5.0) * 0.007; float R = length(vec2(y - off, deep + 0.012)); knot = 9.0;
  vec2 m = many(vec2(0.42, T)); for (int i = -1; i <= 1; i++) { float cell = floor(x * m.x) + float(i); vec4 k = rnd(vec2(cell, 0), m, s + 9.0); if (k.w > v[2]) continue; float size = 0.004 + 0.014 * k.z * k.z * sqrt(v[0] / 0.14); vec2 d = vec2((x * m.x - cell - 0.2 - 0.6 * k.x) * T / m.x, at.y - (k.y - 0.5) * v[0] * 0.75); d.x *= 0.62; float l = length(d) * (1.0 + 0.12 * noise(line, 0.02, s + 12.0)); R += (R > 0.0 ? 1.0 : -1.0) * size * 1.15 * exp(-pow(l / (size * 1.9), 2.0)) * sign(d.y * (y - off) + 1e-5); knot = min(knot, l / size); }
  return R / v[1];
}
vec4 form(vec2 q) {
  vec2 at; vec4 r; float gap, knot; vec2 b = board(q, at, r, gap); float R = rings(q, at, r, b.x, knot), t = fract(R), late = smoothstep(0.2, 0.88, t) * (1.0 - smoothstep(0.93, 1.0, t)); float ring = rnd(vec2(floor(R), b.x), vec2(4096), 7.0).x; late *= 0.45 + 0.8 * ring;
  float fibre = cloud(vec2(q.x, q.y), vec2(0.09, 0.0016), 2, 0.7, 500.0 + b.y), pore = smoothstep(0.25, 0.75, noise(q, vec2(0.02, 0.0011), 520.0 + b.y)) * (1.0 - late * 0.6);
  float check_ = v[3] * smoothstep(0.62, 0.95, ridge(vec2(q.x, q.y), T, 1, 0.5, 9.0) * 0.0 + noise(q, vec2(0.16, 0.0035), 540.0 + b.y) * 1.5) ;
  float h = (r.x - 0.5) * 0.0016 * v[5] - 0.0009 * pow(at.y / v[0] * 2.0, 2.0) * (r.y - 0.3) * 2.0 * (0.4 + v[3]); h += (late * 0.0008 * v[3] + (fibre * 0.00018 - pore * 0.00022) * (1.0 + 2.5 * v[3])) * v[6] * 2.0 - check_ * 0.0024;
  float soft = 0.0012 + 0.003 * v[3]; if (v[4] > 0.0) { float g = gap - v[4] * 0.5 + 0.0006 * v[3] * cloud(q, 0.03, 3, 0.6, 560.0); h -= 0.0012 * (1.0 - smoothstep(0.0, soft, g)); h = mix(-0.009, h, smoothstep(-0.0006, 0.0006, g)); }
  return vec4(h, late, knot, pore + check_ * 2.0);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  vec2 at; vec4 r; float gap; vec2 b = board(q, at, r, gap); float late = f.y, knot = f.z, pore = min(f.w, 1.0), crack = max(0.0, f.w - 1.0);
  float long_ = cloud(q, vec2(0.5, 0.03), 4, 0.6, 600.0 + b.y), fibre = cloud(q, vec2(0.12, 0.0022), 3, 0.75, 620.0 + b.y);
  col = mix(c[0], c[1], sat(late * 0.62 + long_ * 0.28 + fibre * 0.22 + 0.08)); col = mix(col, c[2], sat((r.x - 0.5) * 1.4 * v[5]) * 0.6); col *= 1.0 + (r.w - 0.5) * 0.42 * v[5]; col = mix(col, c[1] * 0.55, pore * 0.34);
  float in_ = 1.0 - smoothstep(0.75, 1.12, knot), halo = exp(-max(0.0, knot - 1.0) * 1.3) * step(knot, 8.0); float own = 0.5 + 0.5 * sin(knot * 17.0 + noise(q, 0.01, 640.0) * 2.0); col = mix(col, c[1] * 0.8, halo * 0.55); col = mix(col, mix(c[1] * 0.38, c[1] * 0.72, own * 0.7 + 0.2 * fibre), in_ * 0.92);
  float grey = v[3] * sat(0.75 + cloud(q, vec2(0.4, 0.05), 4, 0.6, 660.0) * 0.8 - in_ * 0.3); vec3 old = c[3] * (0.72 + 0.4 * (1.0 - late) + 0.28 * fibre + (r.w - 0.5) * 0.3 * v[5]); col = mix(col, old, grey * 0.88); col *= 1.0 - 0.6 * crack;
  col *= mix(0.16, 1.0, smoothstep(-0.006, -0.001, f.x)); rough = mix(0.72 - 0.5 * v[7], 0.88, max(grey, crack)) + pore * 0.12 + fibre * 0.05 + late * -0.05;
}`,
  brick: `
// v: 0 joint, 1 joint depth, 2 worn, 3 variety, 4 rough, 5 burnt, 6 mortar smeared
vec4 lay(vec2 q, out vec2 at, out vec2 half_, out vec4 r) {
  vec2 m = many(vec2(0.225, 0.075)); m.y = max(2.0, 2.0 * floor(m.y * 0.5 + 0.5)); float row = floor(q.y * m.y), x = q.x * m.x + 0.5 * mod(row, 2.0) , col = floor(x);
  r = rnd(vec2(col, row), m, 1.0); vec2 one = T / m; at = (vec2(x - col, q.y * m.y - row) - 0.5) * one; half_ = one * 0.5 - v[0] * 0.5; vec4 e = rnd(vec2(col, row), m, 2.0);
  at -= (e.xy - 0.5) * vec2(0.005, 0.0028) * (0.3 + v[3]); float a = (e.z - 0.5) * 0.022 * (0.3 + v[3]); at = mat2(cos(a), sin(a), -sin(a), cos(a)) * at; half_ -= e.w * 0.0016; return e;
}
vec4 form(vec2 q) {
  vec2 at, half_; vec4 r, e = lay(q, at, half_, r); vec2 w = at + 0.0016 * (0.4 + v[2]) * vec2(cloud(q, 0.03, 4, 0.6, 20.0), cloud(q, 0.03, 4, 0.6, 30.0));
  float round_ = 0.003 + 0.006 * v[2]; vec2 d = abs(w) - half_ + round_; float away = length(max(d, 0.0)) + min(max(d.x, d.y), 0.0) - round_;
  float chip = chips(q, vec2(0.022), 1.8, 33.0), bite = v[2] * 0.016 * sat(cloud(q, 0.045, 3, 0.5, 36.0) * 1.6 - 0.25) + v[2] * 0.004 * chip; away += bite * (1.0 - smoothstep(0.0, 0.03, -away));
  float face = 1.0 - smoothstep(-0.0035 - 0.004 * v[2], 0.0008, away), grit = cloud(q, 0.008, 4, 0.72, 40.0), sand = cloud(q, 0.0032, 2, 0.8, 50.0);
  float h = (r.y - 0.5) * 0.0045 * v[3] + dot(at, e.zw - 0.5) * 0.05 * v[3] + cloud(q, 0.07, 4, 0.55, 60.0) * 0.0022; h += (grit * 0.0011 + sand * 0.0004) * (0.3 + 1.2 * v[4]);
  float pit = cells(q + e.xy, 0.011, 1.0, 70.0).y, which = cloud(q, 0.05, 2, 0.5, 72.0); h -= (1.0 - smoothstep(0.0008, 0.0032, pit)) * 0.0022 * v[4] * smoothstep(-0.1, 0.35, which);
  float crease = smoothstep(0.86, 0.99, ridge(bend(q, 0.04, 2, 0.012, 76.0), 0.11, 1, 0.5, 77.0)) * smoothstep(0.1, 0.5, r.z); h -= crease * 0.0014 * v[4];
  float mortar = -v[1] + cloud(q, 0.05, 3, 0.5, 80.0) * 0.0018 + cloud(q, 0.006, 3, 0.8, 84.0) * 0.0011 + max(0.0, stones(q, 0.006, 0.5, 0.3, 88.0).x) * 0.5;
  float smear = v[6] * smoothstep(0.05, 0.5, cloud(q, 0.06, 4, 0.6, 92.0) + 0.55 * smoothstep(-0.02, 0.0, away)); float over = mix(h, mortar, 1.0 - face); over = max(over, mix(mortar, h + 0.0006, smoothstep(0.55, 0.9, smear)));
  return vec4(over, face * (1.0 - 0.92 * smoothstep(0.5, 0.85, smear)), r.x, away);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  vec2 at, half_; vec4 r, e = lay(q, at, half_, r); float grit = cloud(q, 0.01, 4, 0.75, 300.0), mid = cloud(q, 0.06, 4, 0.6, 310.0), sand = noise(q, 0.0025, 320.0);
  vec3 b = mix(c[0], c[1], smoothstep(0.5 - 0.5 * v[3], 0.5 + 0.5 * v[3], r.x * 0.8 + 0.1 + mid * 0.22)); b *= 1.0 + (r.z - 0.5) * 0.5 * v[3];
  float burn = v[5] * smoothstep(0.35, 1.0, e.z * 0.75 + 0.5 * mid + 0.55 * abs(at.x / half_.x - (e.w - 0.5) * 2.0) * step(0.45, e.x)); b = mix(b, c[2], sat(burn) * 0.85);
  b *= 1.0 + grit * 0.24 + sand * 0.1; b = mix(b, b * 1.25 + 0.03, sat(hollow * 300.0) * 0.45); b *= 1.0 - sat(-hollow * 320.0) * 0.4;
  vec3 mo = c[3] * (0.9 + 0.22 * cloud(q, 0.2, 4, 0.6, 330.0) + 0.24 * cloud(q, 0.005, 3, 0.8, 340.0)); mo *= 1.0 - sat(-wide * 90.0) * 0.25;
  float bloom = sat(cloud(q, 0.3, 5, 0.6, 350.0) * 1.5 - 0.45) * 0.3; b = mix(b, c[3] * 1.05, bloom);
  col = mix(mo, b, f.y); rough = mix(0.95, 0.86 + 0.08 * grit, f.y);
}`,
  plaster: `
// v: 0 trowel marks, 1 stroke size, 2 grain, 3 cracks, 4 fallen off, 5 stains, 6 uneven
vec4 form(vec2 q) {
  float h = cloud(q, 0.6, 3, 0.5, 10.0) * 0.006 * v[6], id = 0.0; 
  // Strokes laid one over the other: each a flat of its own with a low ridge where the trowel's edge left off.
  for (int i = 0; i < 3; i++) { float size = v[1] * (1.0 - 0.27 * float(i)); vec2 m = many(size), p = bend(q, size * 0.8, 2, size * 0.16, 15.0 + float(i) * 4.0) * m, c0 = floor(p), g = p - c0; float top = -1.0; vec4 who = vec4(0.0); vec2 dd = vec2(0.0); float rim = 9.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y); vec4 r = rnd(c0 + o, m, 20.0 + float(i)); vec2 d = g - o - r.xy; float a = (r.z - 0.5) * 2.6 + 0.5; d = mat2(cos(a), sin(a), -sin(a), cos(a)) * d; d.y += d.x * d.x * (r.w - 0.5) * 0.9; float l = max(abs(d.x) / 1.05, abs(d.y) / 0.5); if (l < 1.0 && r.w > top) { top = r.w; who = r; dd = d; rim = (0.5 - abs(d.y)); } }
    if (top >= 0.0) { float comb = n1(vec2(who.x * 50.0 + dd.x * 0.6, dd.y * 26.0), vec2(4096), 60.0 + float(i)); h += v[0] * size * 2.6 * (0.0045 * (dd.y * (who.z - 0.3) * 2.2) + 0.0042 * exp(-rim * 32.0) * (0.3 + who.x) + 0.0013 * comb * sat(rim * 6.0)) * (0.6 + 0.8 * who.y); id = who.y; } }
  h += (cloud(q, 0.006, 4, 0.75, 70.0) * 0.00075 + cloud(q, 0.03, 3, 0.5, 74.0) * 0.0006) * v[2] * 1.6; float pop = cells(q, 0.045, 1.0, 78.0).y; h -= (1.0 - smoothstep(0.0006, 0.0017, pop)) * 0.0011 * v[2];
  vec4 k = cells(bend(q, 0.16, 5, 0.085, 80.0), 0.55, 1.0, 81.0), k2 = cells(bend(q, 0.08, 4, 0.04, 84.0), 0.2, 1.0, 85.0); float where_ = smoothstep(0.15, 0.55, cloud(q, 0.5, 2, 0.5, 88.0) * 0.8 + v[3] * 0.75), crack = v[3] > 0.0 ? max((1.0 - smoothstep(0.0003, 0.0018 * (0.4 + k.z), k.x)) * sat(where_ + 0.15), (1.0 - smoothstep(0.0002, 0.0011, k2.x)) * where_ * step(0.45, k2.z) * 0.8) : 0.0; h -= crack * 0.0028;
  float off = 0.0; if (v[4] > 0.0) { float e = cloud(q, 0.55, 3, 0.5, 90.0) * 0.9 + cloud(q, 0.09, 5, 0.6, 94.0) * 0.28 - crack * 0.05 - mix(0.75, -0.25, v[4]); off = smoothstep(0.0, 0.02, e); float under = -0.0095 + cloud(q, 0.05, 5, 0.62, 97.0) * 0.0028 + max(0.0, stones(q, 0.009, 0.55, 0.5, 99.0).x) * 0.45; h = mix(h, under, smoothstep(0.0, 0.035, e) * 0.85 + 0.15 * off); }
  return vec4(h, off, id, crack);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float big = cloud(bend(q, 0.3, 3, 0.15, 299.0), 0.5, 6, 0.6, 300.0), fine = cloud(q, 0.02, 5, 0.7, 310.0);
  col = mix(c[0], c[1], sat(0.5 + big * 0.9 * (0.3 + v[5]) + (f.z - 0.5) * 0.22 * v[0])); float tide = smoothstep(0.02, 0.0, abs(big - 0.16)) * 0.5 + smoothstep(0.16, 0.6, big); col = mix(col, col * c[2] * 1.55, tide * v[5] * 0.6); col *= 1.0 + fine * 0.07;
  col *= 1.0 - sat(-hollow * 260.0) * 0.28; col = mix(col, col * 1.07 + 0.012, sat(hollow * 300.0) * 0.5); vec3 under = c[3] * (0.85 + 0.25 * cloud(q, 0.05, 5, 0.7, 330.0) + 0.2 * fine); col = mix(col, under, f.y); col *= 1.0 - 0.62 * f.w * (1.0 - f.y); rough = mix(0.88 - 0.1 * sat(hollow * 300.0), 0.96, f.y);
}`,
  metal: `
// v: 0 painted, 1 chipped, 2 rust, 3 scratches, 4 dents, 5 brushed, 6 polish
float worn_(vec2 q) { return cloud(bend(q, 0.1, 3, 0.03, 9.0), 0.32, 7, 0.62, 10.0) * 0.95 + (chips(q, vec2(0.02), 1.6, 18.0) - 0.35) * 0.16; }
vec4 form(vec2 q) {
  float w = worn_(q), deep = marks(q, 0.16, 0.0007, 0.5 * v[3], 0.4, 6.28, 30.0), line = mix(0.75, -0.12, v[1]), bare = v[0] > 0.0 ? max(smoothstep(line, line + 0.014, w), smoothstep(0.35, 0.6, deep) * step(0.12, v[3]) ) : 1.0;
  float rl = mix(0.95, -0.55, v[2]), r = cloud(bend(q, 0.06, 3, 0.03, 40.0), 0.22, 7, 0.66, 41.0) * 0.9 + (v[0] > 0.0 ? 0.35 * smoothstep(line, line + 0.25, w) : 0.0), rust = v[2] > 0.0 ? smoothstep(rl, rl + 0.3, r) * bare : 0.0;
  float h = cloud(q, 0.3, 2, 0.4, 50.0) * 0.0022 * v[4]; vec4 k = cells(q, 0.19, 1.0, 52.0); float dent = k.y / (0.02 + 0.035 * k.z); h -= v[4] * 0.0034 * exp(-dent * dent) * step(0.45, k.w);
  h += (1.0 - bare) * (0.00022 + cloud(q, 0.006, 2, 0.5, 55.0) * 0.00006) ; h += rust * (0.00025 + 0.0007 * sat(cloud(q, 0.012, 5, 0.72, 57.0) + 0.3) + 0.0004 * chips(q, vec2(0.006), 1.0, 59.0)); h -= deep * 0.0002 + marks(q, 0.06, 0.0003, v[3], 0.0, 6.28, 33.0) * 0.00007; h += bare * (1.0 - rust) * cloud(q, vec2(0.16, 0.0012), 2, 0.8, 64.0) * 0.00005 * v[5];
  return vec4(h, bare, rust, w - line);
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float big = cloud(q, 0.4, 5, 0.6, 300.0), fine = cloud(q, 0.02, 5, 0.72, 310.0), smudge = cloud(bend(q, 0.1, 2, 0.06, 305.0), 0.14, 5, 0.6, 320.0), hair = cloud(q, vec2(0.16, 0.0012), 2, 0.8, 64.0), fineline = max(marks(q, 0.06, 0.0003, v[3], 0.0, 6.28, 33.0), marks(q, 0.1, 0.0003, v[3], 1.0, 6.28, 36.0));
  vec3 m = c[0] * (1.0 + big * 0.06 + hair * 0.1 * v[5]); float mr = mix(0.52, 0.1, v[6]) + smudge * 0.12 + 0.05 * fine + hair * 0.1 * v[5] + 0.08 * v[5] + fineline * 0.15;
  vec3 p = c[1] * (1.0 + big * 0.09 + fine * 0.05); p = mix(p, p * 1.25 + 0.04, sat(fineline * 0.5)); float pr = 0.36 + smudge * 0.15 + fine * 0.08 + 0.25 * sat(big);
  float stain = f.w > -0.3 && v[0] > 0.0 ? smoothstep(-0.16, 0.0, f.w + fine * 0.05) * (1.0 - f.y) * smoothstep(0.0, 0.5, v[2]) : 0.0; p = mix(p, c[3] * 0.8, stain * 0.6); pr = mix(pr, 0.85, stain * 0.7);
  vec3 r = mix(c[2] * 0.55, c[2], sat(0.5 + cloud(q, 0.05, 6, 0.7, 330.0))); r = mix(r, c[3], sat(cloud(q, 0.035, 6, 0.72, 340.0) * 1.5 - 0.02)); r *= 1.0 + fine * 0.25 + 0.25 * cloud(q, 0.004, 2, 0.8, 350.0);
  float edge = (1.0 - smoothstep(0.0, 0.02, abs(f.w))) * step(0.001, v[0]) * f.y; col = mix(p, m, f.y); rough = mix(pr, mr, f.y); metal = f.y; 
  col = mix(col, r, sat(f.z * 1.25)); rough = mix(rough, 0.9, f.z); metal *= 1.0 - sat(f.z * 1.3);
}`,
  cloth: `
// v: 0 thread size, 1 weave (0 plain, 1 twill, 2 basket, 3 knit), 2 loose, 3 fuzz, 4 wrinkles, 5 uneven thread, 6 worn
vec4 form(vec2 q) {
  float kind = floor(v[1] + 0.5); vec2 m = many(v[0]); m = max(vec2(4.0), 4.0 * floor(m / 4.0 + 0.5)); vec2 w = bend(q, 0.03, 2, v[0] * 0.55 * v[2], 3.0), p = w * m; float h, which, yarn, d, along, over;
  if (kind > 2.5) {
    // Knit: columns of loops, each a pair of leaning strands.
    m.y = max(4.0, floor(m.y * 1.25 + 0.5)); p = w * m; float s = fract(p.x) - 0.5, side = sign(s), a = abs(s); float y = p.y + (side > 0.0 ? 0.0 : 0.0) - 1.25 * a; float row = floor(y), t = y - row; vec2 e = vec2((a - 0.25) / 0.25, (t - 0.5) * 2.0); float l = e.x * e.x * 0.95 + pow(abs(e.y), 2.4) * 0.72; h = sqrt(max(0.0, 1.0 - l)); which = side * 0.5 + 0.5; yarn = rnd(vec2(0.0, row), m, 5.0).x; along = t * 1.2 + side * e.x * 0.3; d = e.x; over = 0.7 + 0.3 * (1.0 - abs(e.y)); h *= 0.8;
  } else {
    vec2 i = floor(p), f = p - i - 0.5; float top = kind < 0.5 ? step(1.0, mod(i.x + i.y, 2.0)) : kind < 1.5 ? step(mod(i.x + i.y, 4.0), 2.5) : step(1.0, mod(floor(i.x * 0.5) + floor(i.y * 0.5), 2.0));
    // How far it is, along the thread on top, to where it goes under again.
    float gapA, gapB; float run = kind < 0.5 ? 1.0 : kind < 1.5 ? (top > 0.5 ? 3.0 : 1.0) : 2.0; vec2 k = top > 0.5 ? vec2(f.y, f.x) : vec2(f.x, f.y); float place = kind < 0.5 ? k.x : kind < 1.5 ? (top > 0.5 ? mod(i.x + i.y, 4.0) + f.y - 1.0 : f.x) : mod(top > 0.5 ? i.y : i.x, 2.0) + k.x + 0.5 - 1.0; float arch = sqrt(max(0.0, 1.0 - pow(abs(place) / (run * 0.5 + 0.12), 2.6)));
    float th = 1.0 + 0.3 * v[5] * (top > 0.5 ? noise(vec2(q.x, q.y), vec2(T / m.x, 0.02), 8.0) : noise(q, vec2(0.02, T / m.y), 9.0)); d = k.y * 2.0 / (1.04 * th); float body = sqrt(max(0.0, 1.0 - d * d)); h = body * (0.42 + 0.58 * arch); which = top; yarn = rnd(top > 0.5 ? vec2(i.x, 0.0) : vec2(0.0, i.y), m, 11.0 + top).x; along = k.x; over = arch;
  }
  // The twist: fibres that run slantwise round the thread.
  float twist = sin((along * 2.0 + d * 0.9 + yarn * 7.0) * 6.2831853) * 0.5 + 0.5; h += 0.1 * twist * h + 0.13 * v[3] * cloud(q, v[0] * 0.3, 2, 0.8, 20.0);
  float fold = ridge(bend(q, 0.05, 3, 0.02, 30.0), 0.09, 2, 0.4, 31.0); return vec4(h * v[0] * 0.48 + v[4] * (fold * 0.0016 + cloud(q, 0.1, 2, 0.5, 35.0) * 0.003), which, yarn, h * (0.75 + 0.25 * twist));
}
void look(vec2 q, vec4 f, float hollow, float wide, inout vec3 col, inout float rough, inout float metal, inout float h) {
  float big = cloud(q, 0.05, 4, 0.6, 300.0), lint = cloud(q, v[0] * 0.4, 2, 0.8, 310.0); col = mix(c[1], c[0], f.y); col *= 1.0 + (f.z - 0.5) * 0.36 * v[5] + lint * 0.13 + big * 0.07; col *= mix(0.34, 1.08, smoothstep(0.0, 0.95, f.w));
  float pale = v[6] * sat(0.35 + big * 1.1 + wide * 700.0) * smoothstep(0.5, 1.0, f.w); col = mix(col, c[2], pale * 0.75); float hairs = marks(q, v[0] * 5.0, v[0] * 0.05, 0.5 * v[3], 0.0, 6.28, 330.0); col = mix(col, col * 1.3 + 0.03, hairs * 0.5); rough = 0.93;
}`,
};

/** What can lie over a material, a pass each: how much of it there is (a.x), how large (a.y) and how thick (a.z), and its color. `hollow` and `wide` say how far a place stands over what is near it, and over what is about it. */
const OVER: Record<string, string> = {
  dirt: `{ float m = smoothstep(0.0, 0.35, much * 1.5 - 0.75 + (low * 0.6 + lowWide * 0.4 - 0.5) * 1.3 + spread * 0.45 + fine * 0.2); col = mix(col, tint * (0.9 + 0.25 * fine), m * 0.92); rough = mix(rough, 0.96, m); metal *= 1.0 - m; h += m * low * deep * 0.1; }`,
  moss: `{ float m = smoothstep(0.0, 0.16, much * 1.7 - 0.95 + lowWide * 0.35 + low * 0.25 + spread * 0.8 + fine * 0.22), tuft = 1.0 - sat(cells(bend(q, 0.006, 2, 0.002, salt + 20.0), 0.0055, 1.0, salt + 21.0).y / 0.0042), lump = cloud(q, 0.03, 4, 0.6, salt + 30.0), blade = cloud(q, 0.003, 2, 0.8, salt + 35.0); h += m * (0.0025 + 0.0032 * tuft + 0.004 * sat(lump + 0.4) + blade * 0.0011); col = mix(col, mix(tint * vec3(0.42, 0.5, 0.38), tint * vec3(1.18, 1.12, 0.9), sat(0.12 + tuft * 0.75 + lump * 0.45 + blade * 0.35)) * (1.0 + spread * 0.25), m); rough = mix(rough, 0.97, m); metal *= 1.0 - m; }`,
  wet: `{ float soak = smoothstep(-0.15, 0.3, much * 1.6 - 0.8 + lowWide * 0.7 - 0.2 + spread * 0.5), pool = smoothstep(0.0, 0.05, much * 1.5 - 1.05 + lowWide * 0.9 - 0.25 + spread * 0.3); col = mix(col, pow(max(col, 0.0), vec3(1.35)) * 0.78, soak * (1.0 - metal)); rough = mix(rough, mix(0.38, 0.22, much), soak * 0.85); col = mix(col, mix(col * 0.82, tint, 0.12), pool); rough = mix(rough, 0.03, pool); h = mix(h, ground, pool); }`,
  edges: `{ float m = smoothstep(0.15, 0.6, much * 1.1 + hollow / max(deep * 0.12, 1e-5) * 0.7 - 0.55 + spread * 0.4 + fine * 0.25); col = mix(col, mix(col * 1.35 + 0.05, tint, 0.6), m * 0.8); rough = mix(rough, rough * 0.8, m); }`,
  snow: `{ float m = smoothstep(0.0, 0.3, much * 1.5 - 0.95 + sat(0.5 + hollow / max(deep * 0.4, 1e-5)) * 0.3 + sat(0.5 + wide / max(deep, 1e-5)) * 0.5 + spread * 0.5 + fine * 0.1); col = mix(col, tint * (1.0 + 0.05 * fine), m); rough = mix(rough, 0.8, m); metal *= 1.0 - m; h = mix(h, mix(h, ground, 0.75) + 0.004 * m, m); }`,
  leaves: `{ // Fallen leaves, one on another.
    for (int i = 0; i < 7; i++) { vec2 n = many(size * (1.0 - 0.08 * float(i))), p = q * n, c0 = floor(p), g = p - c0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(x, y); vec4 r = rnd(c0 + o, n, salt + 50.0 + float(i) * 3.0), e = rnd(c0 + o, n, salt + 51.0 + float(i) * 3.0); if (r.w > much * (0.7 + 0.8 * spread)) continue; vec2 d = g - o - 0.5 - (r.xy - 0.5) * 0.8; float t = r.z * 6.2831853, big = 0.34 + 0.2 * e.x; d = mat2(cos(t), sin(t), -sin(t), cos(t)) * d / big; d.y += 0.25 * (e.y - 0.5) * d.x * d.x; float u = d.x * 0.5 + 0.5; if (u < -0.25 || u > 1.0) continue;
      float wide_ = u > 0.0 ? 0.62 * pow(u, 0.55) * pow(1.0 - u, 0.8) * (1.0 + 0.035 * sin(u * 60.0 + e.w * 9.0) * e.y) : 0.012, in_ = wide_ - abs(d.y); if (u < 0.0 && abs(d.y) > 0.02) continue; if (in_ < 0.0 && u >= 0.0) continue; float rib = 1.0 - smoothstep(0.0, 0.028, abs(d.y)), vein = 1.0 - smoothstep(0.0, 0.2, abs(fract((u * 0.9 - abs(d.y) * 0.75) * 9.0) - 0.5)); float curl = (e.z - 0.3) * 0.5;
      float base_ = ground, up = base_ + size * big * (0.035 + 0.02 * float(i) + curl * d.y * d.y + 0.05 * (e.y - 0.3) * d.x * d.x + 0.012 * rib + 0.006 * vein); if (up < h - 0.25 * deep) continue; h = max(h, up); vec3 leaf = mix(tint, tint * mix(vec3(0.42, 0.38, 0.4), vec3(1.15, 1.15, 0.7), e.w), 0.9); float rot = cloud(q, 0.012, 4, 0.7, salt + 70.0); leaf *= 0.82 + 0.35 * e.x + 0.3 * rot; leaf = mix(leaf, leaf * 1.4 + 0.03, max(rib, vein * 0.35) * 0.55); leaf *= 0.7 + 0.3 * smoothstep(0.0, 0.05, in_); col = leaf; rough = 0.62 + 0.15 * rot; metal = 0.0; } }
  }`,
};
export const FORM = (rule: string) => `${COMMON}${RULES[rule]}\nout vec4 o; void main() { o = form(uv); }`;
/** Blurred along one way: the height, near about (x) and wide about (y). */
export const BLUR = `#version 300 es
precision highp float; uniform sampler2D A; uniform vec2 way, by; uniform int first; in vec2 uv; out vec4 o;
void main() { vec4 s = vec4(0); float t = 0.0; for (int i = -12; i <= 12; i++) { float k = float(i) / 12.0, w = exp(-k * k * 3.0); vec4 a = textureLod(A, uv + way * by.x * k, 0.0), b = textureLod(A, uv + way * by.y * k, 0.0); s.x += w * a.x; s.y += w * (first == 1 ? b.x : b.y); t += w; } o = vec4(s.xy / t, 0, 1); }`;
export const TWO = `layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; uniform sampler2D A, B, C, D;
void done(vec3 col, float h, float rough, float metal) { o0 = vec4(clamp(col, 0.0, 1.0), 1); o1 = vec4(h, clamp(rough, 0.02, 1.0), clamp(metal, 0.0, 1.0), 1); }`;
export const FINISH = (rule: string) => `${COMMON}${RULES[rule]}${TWO}
void main() { vec4 f = textureLod(A, uv, 0.0); vec2 b = textureLod(B, uv, 0.0).xy; vec3 col = vec3(0.5); float rough = 0.8, metal = 0.0, h = f.x; look(uv, f, f.x - b.x, b.x - b.y, col, rough, metal, h); done(col, h, rough, metal); }`;
/** One thing laid over what is there: C its colors, D its height and finish, B the height blurred. */
export const LAID = (kind: string) => `${COMMON}${TWO} uniform vec4 a; uniform vec3 tint; uniform float salt; uniform sampler2D t_much; uniform int ch_much;
void main() {
  vec3 col = textureLod(C, uv, 0.0).rgb, d = textureLod(D, uv, 0.0).xyz; vec2 b = textureLod(B, uv, 0.0).xy, q = uv; float h = d.x, rough = d.y, metal = d.z, hollow = h - b.x, wide = b.x - b.y, ground = b.y;
  float much = ch_much == -2 ? a.x : clamp(ch_much < 0 ? textureLod(t_much, uv, 0.0).g : textureLod(t_much, uv, 0.0)[ch_much], 0.0, 1.0), size = a.y, deep = a.z, fine = cloud(q, 0.02, 5, 0.7, salt + 5.0), spread = cloud(bend(q, size, 3, size * 0.4, salt), size, 5, 0.55, salt + 10.0), low = sat(0.5 - hollow / max(deep * 0.25, 1e-5)), lowWide = sat(0.5 - wide / max(deep, 1e-5));
  ${OVER[kind]}
  done(col, h, rough, metal);
}`;
export const RELIEF = `#version 300 es
precision highp float; uniform sampler2D A, C; uniform float T, felt; uniform vec2 res; in vec2 uv; layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
float at(vec2 d) { return textureLod(A, uv + d, 0.0).x; }
void main() {
  vec2 e = 1.0 / res; float m = T / res.x; vec2 g = vec2(at(vec2(e.x, 0)) - at(vec2(-e.x, 0)), at(vec2(0, e.y)) - at(vec2(0, -e.y))) * 0.5 + 0.25 * vec2(at(e) - at(-e) + at(vec2(e.x, -e.y)) - at(vec2(-e.x, e.y)), at(e) - at(-e) - at(vec2(e.x, -e.y)) + at(vec2(-e.x, e.y))); g *= 0.5 * felt / m;
  vec3 n = normalize(vec3(-g, 1)), a = textureLod(A, uv, 0.0).xyz; float open = 0.0, turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  for (int i = 0; i < 12; i++) { float an = (float(i) + turn) * 0.5235988, rise = 0.0; for (int k = 1; k <= 8; k++) { float r = 0.045 * pow(float(k) / 8.0, 2.0) + 1.0 / res.x; rise = max(rise, (at(vec2(cos(an), sin(an)) * r) - a.x) * felt / (r * T)); } open += 1.0 - rise / sqrt(1.0 + rise * rise); }
  o0 = vec4(textureLod(C, uv, 0.0).rgb, 1); o1 = vec4(n * 0.5 + 0.5, 1); o2 = vec4(clamp(pow(open / 12.0, 1.1), 0.0, 1.0), a.yz, 1);
}`;
