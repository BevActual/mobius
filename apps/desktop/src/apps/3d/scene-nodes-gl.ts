/** The nodes' shaders (scene-nodes.ts). Each gives four numbers at a spot of the square: its outputs in order, or a color. */
import { COMMON, TWO } from './scene-make-gl';
import type { NodeSpec } from './scene-nodes';
import { insOf } from './scene-nodes';

/** For every input a function of its name: what comes in there, or what is set where nothing does. */
export const reads = (s: NodeSpec) => insOf(s).filter((p) => p.carries !== 'material').map((p) => `uniform sampler2D t_${p.id}; uniform int ch_${p.id}; uniform vec4 k_${p.id};
${p.carries === 'colour' ? `vec3 in_${p.id}(vec2 q) { if (ch_${p.id} == -2) return k_${p.id}.rgb; vec4 a = textureLod(t_${p.id}, q, 0.0); return ch_${p.id} < 0 ? a.rgb : vec3(a[ch_${p.id}]); }`
    : `float in_${p.id}(vec2 q) { if (ch_${p.id} == -2) return k_${p.id}.x; vec4 a = textureLod(t_${p.id}, q, 0.0); return ch_${p.id} < 0 ? dot(a.rgb, vec3(0.3, 0.59, 0.11)) : a[ch_${p.id}]; }`}`).join('\n');
/** `v` are its settings in order, `own` its own chance, `c` its colors. */
const BODY: Record<string, string> = {
  clouds: `vec2 s = vec2(v[0], v[0] * v[3]); int n = 1 + int(v[1] * 8.0 + 0.5); float a = cloud(q, s, n, 0.35 + 0.35 * v[1], own) * 0.9 + 0.5, r = ridge(q, v[0], n, 0.35 + 0.35 * v[1], own) * 0.5 + 0.45; return vec4(sat(mix(a, r, in_ridges(q))));`,
  cells: `vec4 k = cells(q, v[0], v[1], own); return vec4(sat(k.x / v[0] * 2.0), sat(1.0 - k.y / v[0] * 1.3), k.z, 1);`,
  bricks: `vec2 m = many(vec2(v[0], v[1])); if (v[3] > 0.01) m.y = max(2.0, 2.0 * floor(m.y * 0.5 + 0.5)); float row = floor(q.y * m.y), odd = mod(row, 2.0); vec2 p = vec2(q.x * m.x + odd * v[3], q.y * m.y), i = vec2(floor(p.x), row), size = T / m, d = (0.5 - abs(p - i - 0.5)) * size - v[2] * 0.5; float round_ = max(0.0005, in_round(q) * v[1] * 0.35); vec2 e = max(round_ - d, 0.0); float in_ = round_ - length(e); vec4 r = rnd(i, m, own); return vec4(sat(1.0 - pow(1.0 - sat(in_ / round_), 2.0)), r.x, p.x - i.x, 1);`,
  stones: `vec3 s = stones(q, v[0], v[1], in_sharp(q), own); return vec4(sat(s.x / v[0] * 1.6), s.x > 0.0 ? 0.15 + 0.85 * s.y : 0.0, 0, 1);`,
  stripes: `float m = many(v[0]).x, p = (v[2] < 0.5 ? q.x : v[2] < 1.5 ? q.y : q.x + q.y) * m, f = fract(p), w = max(0.02, in_soft(q)) * 0.5; float a = abs(f - 0.5); return vec4(1.0 - smoothstep(0.25 - w * 0.5, 0.25 + w * 0.5, a), rnd(vec2(floor(p), 0), vec2(m), own).x, 0, 1);`,
  marks: `float s = 0.0; for (int i = 0; i < 3; i++) s = max(s, marks(q, v[0] / (1.0 + 0.6 * float(i)), v[1], v[2], float(i) * 0.9, v[3] * 6.2831853, own + float(i) * 90.0)); return vec4(s);`,
  math: `float a = ch_a == -2 ? v[1] : in_a(q), b = ch_b == -2 ? v[2] : in_b(q); return vec4(v[0] < 0.5 ? a + b : v[0] < 1.5 ? a - b : v[0] < 2.5 ? a * b : v[0] < 3.5 ? max(a, b) : min(a, b));`,
  levels: `float lo = in_dark(q), hi = in_light(q), w = hi - lo; w = abs(w) < 0.004 ? 0.004 : w; return vec4(sat((in_a(q) - lo) / w));`,
  // Read between the dots, so what is bent stays smooth.
  bend: `float e = 2.0 / res.x; vec2 g = vec2(in_by(q + vec2(e * 4.0, 0)) - in_by(q - vec2(e * 4.0, 0)), in_by(q + vec2(0, e * 4.0)) - in_by(q - vec2(0, e * 4.0))) * T / (e * 8.0 * T) * 0.1; vec2 p = (q + g * v[0] / T) * res - 0.5, i = floor(p), f = p - i; vec2 o = (i + 0.5) / res, u = 1.0 / res; return vec4(mix(mix(in_a(o), in_a(o + vec2(u.x, 0)), f.x), mix(in_a(o + vec2(0, u.y)), in_a(o + u), f.x), f.y), 1);`,
  soften: `vec3 s = vec3(0); float t = 0.0, r = v[0] / T; for (int i = 0; i < 64; i++) { float k = (float(i) + 0.5) / 64.0, w = exp(-k * 3.0); vec2 d = sqrt(k) * vec2(cos(float(i) * 2.39996), sin(float(i) * 2.39996)); s += w * in_a(q + d * r); t += w; } return vec4(s / t, 1);`,
  hollows: `float s = 0.0, t = 0.0, r = v[0] / T; for (int i = 0; i < 64; i++) { float k = (float(i) + 0.5) / 64.0, w = exp(-k * 2.0); vec2 d = sqrt(k) * vec2(cos(float(i) * 2.39996), sin(float(i) * 2.39996)); s += w * in_a(q + d * r); t += w; } float h = (in_a(q) - s / t) * mix(1.5, 14.0, in_strong(q)); return vec4(sat(-h), sat(h), 0, 1);`,
  ramp: `float a = sat(in_a(q)), lo = min(v[0], v[1] - 0.01), hi = max(v[1], lo + 0.01), mid = (lo + hi) * 0.5; vec3 k = a < lo ? c[0] : a < mid ? mix(c[0], c[1], smoothstep(lo, mid, a)) : a < hi ? mix(c[1], c[2], smoothstep(mid, hi, a)) : mix(c[2], c[3], smoothstep(hi, 1.0, a)); return vec4(k, 1);`,
  mix: `vec3 a = in_a(q), b = in_b(q); float m = sat(in_much(q)); return vec4(mix(a, v[1] < 0.5 ? b : v[1] < 1.5 ? a * b : 1.0 - (1.0 - a) * (1.0 - b), m), 1);`,
  shift: `vec3 a = in_a(q); float w = (in_warm(q) - 0.5) * 0.7; a *= exp2((in_light(q) - 0.5) * 3.0); a *= vec3(1.0 + w, 1.0, 1.0 - w); float g = dot(a, vec3(0.3, 0.59, 0.11)); return vec4(max(vec3(0), mix(vec3(g), a, in_strong(q) * 2.0)), 1);`,
};
export const NODE = (kind: string, s: NodeSpec) => `${COMMON} uniform float own; out vec4 o; ${reads(s)}\nvec4 node(vec2 q) { ${BODY[kind]} } void main() { o = node(uv); }`;
/** Color and height made into a material; at the end, whatever of it is given instead of the material's own. */
export const JOIN = (s: NodeSpec, last: boolean) => `${COMMON}${TWO} uniform int whole; ${reads(s)}
void main() { vec3 col = ${'in_colour(uv)'}; vec4 d = vec4(0, 0.8, 0, 1); ${last ? 'if (whole == 1) { d = textureLod(D, uv, 0.0); if (ch_colour == -2) col = textureLod(C, uv, 0.0).rgb; } if (ch_height != -2) d.x = in_height(uv) * v[0]; if (ch_rough != -2) d.y = in_rough(uv); if (ch_metal != -2) d.z = in_metal(uv);' : 'd = vec4((ch_height == -2 ? 0.0 : in_height(uv)) * v[0], in_rough(uv), in_metal(uv), 1);'} done(col, d.x, d.y, d.z); }`;
export const BLEND = (s: NodeSpec) => `${COMMON}${TWO} ${reads(s)}
void main() { vec4 a = textureLod(B, uv, 0.0), b = textureLod(D, uv, 0.0); float m = in_much(uv), by = (b.x - a.x) / (T * 0.02) * v[2] * 0.5, w = mix(0.02, 0.5, v[1]), k = smoothstep(0.5 - w, 0.5 + w, m + by * smoothstep(0.0, 0.1, m) * smoothstep(1.0, 0.9, m));
  done(mix(textureLod(A, uv, 0.0).rgb, textureLod(C, uv, 0.0).rgb, k), mix(a.x, b.x, k), mix(a.y, b.y, k), mix(a.z, b.z, k)); }`;
/** A material's height brought to 0 to 1, for a wire. */
export const EVEN = `#version 300 es
precision highp float; uniform sampler2D A; uniform vec2 between; in vec2 uv; out vec4 o; void main() { vec4 a = textureLod(A, uv, 0.0); o = vec4((a.x - between.x) / max(1e-6, between.y - between.x), a.y, a.z, 1); }`;
/** How a node looks by itself: its first output, a material with a light from the side. */
export const SEEN = `#version 300 es
precision highp float; uniform sampler2D A, D; uniform int as; uniform float T; uniform vec2 res; in vec2 uv; out vec4 o;
void main() { vec4 a = textureLod(A, uv, 0.0); vec3 k = as == 0 ? vec3(a.x) : a.rgb; if (as == 2) { vec2 e = 1.0 / res; vec2 g = vec2(textureLod(D, uv + vec2(e.x, 0), 0.0).x - textureLod(D, uv - vec2(e.x, 0), 0.0).x, textureLod(D, uv + vec2(0, e.y), 0.0).x - textureLod(D, uv - vec2(0, e.y), 0.0).x) * res.x / T * 0.5; vec3 n = normalize(vec3(-g, 1)); k *= 0.35 + 1.0 * max(0.0, dot(n, normalize(vec3(-0.5, 0.6, 0.8)))); } o = vec4(clamp(k, 0.0, 1.0), 1); }`;
