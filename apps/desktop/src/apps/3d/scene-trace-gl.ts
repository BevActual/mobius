/**
 * The Rendered look: the scene's light followed ray by ray on the graphics card, so shadows are soft, metal and glass
 * show what is round them, and light carries color from one thing to the next. It starts rough and grows cleaner the
 * longer it stands still; what grain is left is smoothed away with the help of the surfaces' colors and directions.
 *
 * It never holds the window up: the program is prepared beside it, the picture is drawn a tile at a time, and the next
 * tiles wait until the card is done with the last ones and are sized to take a few milliseconds.
 */
import type { Vec3 } from './scene-format';
import { STRAND_GLSL } from './scene-strand';
import { surfaceGlsl } from './scene-surface';
import { FALLING_GLSL, LAYERS } from './scene-falling';
import { DEPTH, MAT, ROW, SKY, TOP, type Traced } from './scene-trace';

/** Where the picture is taken from: the eye, the view's axes, half its height as a slope, and the lens. */
export interface Eye { eye: Vec3; right: Vec3; up: Vec3; look: Vec3; slope: number; /** The lens's opening, metres across; 0 has everything sharp. */ open: number; focus: number; exposure: number }

const VS = `#version 300 es
void main() { vec2 q = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(q * 2.0 - 1.0, 0.0, 1.0); }`;

/** `many`: some things stand in many places, their triangles kept once in their own space. */
const TRACE_FS = (kinds: Iterable<number>, many: boolean) => `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp sampler2DArray;
uniform sampler2D boxes, copies, places, shading, mats, lights, glows, sky, skyPick;
uniform sampler2DArray pictures;
uniform vec3 eye, right, up, look, backdrop; uniform vec2 size; uniform float slope, open, focus, eps, glow, mist;
uniform int turn, lightCount, glowCount, skyKind, bounces, triangles; uniform bool anyGlass, alone;
out uvec4 made;
const float PI = 3.14159265359; const float FAR = 1e20;

vec4 at(sampler2D s, int i) { return texelFetch(s, ivec2(i & ${ROW - 1}, i >> ${Math.log2(ROW)}), 0); }
float most(vec3 c) { return max(c.x, max(c.y, c.z)); }
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float p5(float x) { float y = x * x; return y * y * x; }

// Chance: a Sobol pattern, scrambled afresh for every pixel and every choice, spreads the samples evenly.
uint seed; uint choice;
uint mix32(uint x) { x ^= x >> 16; x *= 0x7feb352du; x ^= x >> 15; x *= 0x846ca68bu; return x ^ (x >> 16); }
uint back(uint x) { x = (x << 16) | (x >> 16); x = ((x & 0x00ff00ffu) << 8) | ((x & 0xff00ff00u) >> 8); x = ((x & 0x0f0f0f0fu) << 4) | ((x & 0xf0f0f0f0u) >> 4); x = ((x & 0x33333333u) << 2) | ((x & 0xccccccccu) >> 2); return ((x & 0x55555555u) << 1) | ((x & 0xaaaaaaaau) >> 1); }
uint scramble(uint x, uint s) { x += s; x ^= x * 0x6c50b47cu; x ^= x * 0xb82f1e52u; x ^= x * 0xc7afe638u; x ^= x * 0x8d22f6e6u; return x; }
vec2 chance() {
  uint s = mix32(seed ^ mix32(choice++ + 0x9e3779b9u)), i = back(scramble(back(uint(turn)), s));
  uint x = back(i), y = 0u, v = 0x80000000u;
  for (uint k = i; k != 0u; k >>= 1) { if ((k & 1u) != 0u) y ^= v; v ^= v >> 1; }
  x = back(scramble(back(x), mix32(s ^ 0x1u))); y = back(scramble(back(y), mix32(s ^ 0x2u)));
  return vec2(x >> 8, y >> 8) / 16777216.0;
}
vec2 disk(vec2 u) { float r = sqrt(u.x), a = 2.0 * PI * u.y; return r * vec2(cos(a), sin(a)); }
void frame(vec3 n, out vec3 t, out vec3 b) { float s = n.z >= 0.0 ? 1.0 : -1.0, a = -1.0 / (s + n.z), c = n.x * n.y * a; t = vec3(1.0 + s * n.x * n.x * a, s * c, -s * n.x); b = vec3(c, s + n.y * n.y * a, -n.y); }

// What a ray meets.
float enter(vec3 lo, vec3 hi, vec3 o, vec3 inv, float far) { vec3 a = (lo - o) * inv, b = (hi - o) * inv, n = min(a, b), f = max(a, b); float x = max(max(n.x, n.y), max(n.z, 0.0)), y = min(min(f.x, f.y), min(f.z, far)); return x <= y ? x : FAR; }
int stack[${many ? DEPTH + TOP + 4 : DEPTH + 4}];
/** A direction as a copy with this turn has it. */
vec3 turned(vec4 q, vec3 v) { return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v); }
vec3 invOf(vec3 d) { return 1.0 / (abs(d) + 1e-20) * mix(vec3(-1.0), vec3(1.0), greaterThanEqual(d, vec3(0.0))); }
/** A triangle in the world, whichever copy of it was met. */
void placed(int tri, int copy, out vec4 p, out vec3 e1, out vec3 e2) {
  p = at(places, tri * 3); e1 = at(places, tri * 3 + 1).xyz; e2 = at(places, tri * 3 + 2).xyz;
  ${many ? 'if (copy >= 0) { vec4 q = at(copies, copy * 2), c = at(copies, copy * 2 + 1); p.xyz = turned(q, p.xyz) * c.w + c.xyz; e1 = turned(q, e1) * c.w; e2 = turned(q, e2) * c.w; }' : ''}
}
vec3 faced(int copy, vec3 n) { return ${many ? 'copy >= 0 ? turned(at(copies, copy * 2), n) : n' : 'n'}; }
/** The nearest triangle: its number, which copy of it (-1: it stands once), how far, and where on it. A \`shadow\` asks how much light comes past: all or none, or with \`clear\` what glass on the way lets through, tinted. */
bool meet(vec3 o, vec3 d, inout float far, out int tri, out int copy, out vec2 uv, bool shadow, bool clear, out vec3 through) {
  tri = -1; copy = -1; uv = vec2(0.0); through = vec3(1.0);
  if (triangles == 0) return false;
  vec3 inv = invOf(d);${many ? ' vec3 from = o, way = d; int now = -1;' : ''}
  int top = 0, box = 0;
  for (int guard = 0; guard < 4096; guard++) {
    vec4 a = at(boxes, box * 2), b = at(boxes, box * 2 + 1);
    int first = int(a.w), n = int(b.w);
${many ? `    if (n < 0) {
      // A whole thing: its own boxes next, with the ray as that copy sees it.
      if (first >= 0) { vec4 q = at(copies, first * 2) * vec4(-1.0, -1.0, -1.0, 1.0), c = at(copies, first * 2 + 1); now = first; stack[top++] = -1; o = turned(q, from - c.xyz) / c.w; d = turned(q, way) / c.w; inv = invOf(d); }
      box = -n;
      continue;
    }
` : ''}    if (n > 0) {
      for (int t = first; t < first + n; t++) {
        vec4 p = at(places, t * 3), e1 = at(places, t * 3 + 1), e2 = at(places, t * 3 + 2);
        vec3 c = cross(d, e2.xyz); float det = dot(e1.xyz, c);
        if (abs(det) < 1e-24) continue;
        float id = 1.0 / det; vec3 s = o - p.xyz; float u = dot(s, c) * id;
        if (u < 0.0 || u > 1.0) continue;
        vec3 r = cross(s, e1.xyz); float v = dot(d, r) * id;
        if (v < 0.0 || u + v > 1.0) continue;
        float x = dot(e2.xyz, r) * id;
        if (x <= 0.0 || x >= far) continue;
        if (e1.w > 1.5) {
          // What is see-through in its picture is not there; half see-through, not there half of the time, which leaves hair a soft edge.
          vec4 n0 = at(shading, t * 4), n1 = at(shading, t * 4 + 1), n2 = at(shading, t * 4 + 2), vs = at(shading, t * 4 + 3); float w = 1.0 - u - v;
          vec2 q = vec2(n0.w * w + n1.w * u + n2.w * v, vs.x * w + vs.y * u + vs.z * v);
          if (textureLod(pictures, vec3(q, at(mats, int(p.w) * ${MAT} + 2).x - 1.0), 0.0).a < 0.15 + 0.7 * float(mix32(seed ^ uint(turn * 7919 + t)) >> 8) / 16777216.0) continue;
        }
        if (shadow) {
          if (e1.w != 1.0 || !clear) { through = vec3(0.0); return true; }
          vec4 m0 = at(mats, int(p.w) * ${MAT}), m1 = at(mats, int(p.w) * ${MAT} + 1);
          through *= sqrt(m0.rgb) * mix(0.0, 0.94, m1.z);
          continue;
        }
        far = x; tri = t; ${many ? 'copy = now; ' : ''}uv = vec2(u, v);
      }
    } else {
      vec4 la = at(boxes, first * 2), lb = at(boxes, first * 2 + 1), ra = at(boxes, first * 2 + 2), rb = at(boxes, first * 2 + 3);
      float l = enter(la.xyz, lb.xyz, o, inv, far), r = enter(ra.xyz, rb.xyz, o, inv, far);
      if (l < FAR || r < FAR) {
        if (l < FAR && r < FAR) stack[top++] = l <= r ? first + 1 : first;
        box = l <= r ? first : first + 1;
        continue;
      }
    }
    if (top == 0) break;
    box = stack[--top];
${many ? '    if (box < 0) { o = from; d = way; inv = invOf(d); now = -1; if (top == 0) break; box = stack[--top]; }\n' : ''}  }
  return tri >= 0;
}
vec3 past(vec3 o, vec3 d, float far, bool clear) { int t, w; vec2 u; vec3 c; float f = far; meet(o, d, f, t, w, u, true, clear, c); return c; }

// The sky, as a picture of every direction, and how likely each of its places is picked.
vec2 skyAt(vec3 d) { return vec2(fract(atan(d.y, d.x) / (2.0 * PI) + 1.0), acos(clamp(d.z, -1.0, 1.0)) / PI); }
vec3 skyLight(vec3 d) { return texture(sky, skyAt(d)).rgb; }
float skyChance(vec3 d) { if (skyKind == 0) return 0.0; vec2 q = skyAt(d) * vec2(${SKY[0]}.0, ${SKY[1]}.0); return texelFetch(skyPick, min(ivec2(q), ivec2(${SKY[0] - 1}, ${SKY[1] - 1})), 0).z; }

// A surface: a clear coat over metal or a plain body, or glass.
struct Stuff { vec3 base; float metal, a, glass, coat; vec3 emit; float body, shine; /** A strand of hair, and the way it runs. */ bool strand; vec3 along; };
${surfaceGlsl(kinds)}
vec3 f0Of(Stuff m) { return mix(vec3(0.04), m.base, m.metal); }
float D(float nh, float a) { float a2 = a * a, d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float L1(float nx, float a) { float a2 = a * a, c2 = nx * nx; return 0.5 * (sqrt(1.0 + a2 * (1.0 - c2) / max(c2, 1e-8)) - 1.0); }
float G1(float nv, float a) { return 1.0 / (1.0 + L1(nv, a)); }
float G2(float nv, float nl, float a) { return 1.0 / (1.0 + L1(nv, a) + L1(nl, a)); }
const float COAT = 0.012;
/** How the choice between coat, shine and body falls for this view. */
vec3 shares(Stuff m, float nv) {
  float c = m.shine * m.coat * (0.04 + 0.96 * p5(1.0 - nv)), s = m.shine * most(f0Of(m) + (1.0 - f0Of(m)) * p5(1.0 - nv)) * (1.0 - c), d = lum(m.base) * (1.0 - m.metal) * (1.0 - c);
  d = m.metal > 0.999 || m.body < 0.5 ? 0.0 : max(d, 0.05);
  return vec3(c, s, d) / (c + s + d);
}
${STRAND_GLSL}/** How much of the light from l goes to v (the angle counted in), and how likely l would be picked. */
vec3 passed(Stuff m, vec3 n, vec3 v, vec3 l, vec3 share, out float pdf) {
  float nv = max(dot(n, v), 1e-4), nl = dot(n, l);
  if (m.strand) { pdf = 0.5 * max(nl, 0.0) / PI + 0.125 / PI; return strandOf(m.along, m.base, m.a, v, l); }
  pdf = 0.0;
  if (nl <= 0.0) return vec3(0.0);
  vec3 h = normalize(v + l); float nh = max(dot(n, h), 0.0), vh = max(dot(v, h), 0.0);
  vec3 f = f0Of(m) + (1.0 - f0Of(m)) * p5(1.0 - vh);
  float d = D(nh, m.a), body = (1.0 - (0.04 + 0.96 * p5(1.0 - nv))) * (1.0 - (0.04 + 0.96 * p5(1.0 - nl))) * 1.05;
  vec3 under = m.shine * f * d * G2(nv, nl, m.a) / (4.0 * nv) + m.body * m.base * (1.0 - m.metal) * body * nl / PI;
  pdf = share.y * d * G1(nv, m.a) / (4.0 * nv) + share.z * nl / PI;
  if (m.coat * m.shine > 0.0) {
    float cf = m.coat * (0.04 + 0.96 * p5(1.0 - vh)), dc = D(nh, COAT);
    under = under * (1.0 - m.coat * (0.04 + 0.96 * p5(1.0 - nv))) + cf * dc * G2(nv, nl, COAT) / (4.0 * nv);
    pdf += share.x * dc * G1(nv, COAT) / (4.0 * nv);
  }
  return under;
}
/** A small mirror of a rough surface, as often as it is seen from v (a cap of the sphere, stretched by the roughness). */
vec3 facet(vec3 v, float a, vec2 u) {
  vec3 s = normalize(vec3(a * v.xy, v.z)); float p = 2.0 * PI * u.x, z = (1.0 - u.y) * (1.0 + s.z) - s.z, r = sqrt(clamp(1.0 - z * z, 0.0, 1.0));
  vec3 h = vec3(r * cos(p), r * sin(p), z) + s; return normalize(vec3(a * h.xy, max(h.z, 1e-6)));
}
float glassShine(float c, float eta) { float g = eta * eta - 1.0 + c * c; if (g <= 0.0) return 1.0; g = sqrt(g); float a = (g - c) / (g + c), b = (c * (g + c) - 1.0) / (c * (g - c) + 1.0); return 0.5 * a * a * (1.0 + b * b); }

// The lights: a point on one, how bright it is from here, and how likely it was picked (by the angle it fills).
struct Ray { vec3 d; float far; vec3 light; float pdf; };
Ray toLight(int i, vec3 p, vec2 u) {
  vec4 a = at(lights, i * 4), b = at(lights, i * 4 + 1), c = at(lights, i * 4 + 2), s = at(lights, i * 4 + 3);
  vec3 x, y; vec2 q = disk(u);
  if (a.w < 0.5) { frame(-b.xyz, x, y); vec3 d = normalize(-b.xyz + b.w * (q.x * x + q.y * y)); float w = 1.0 / (PI * b.w * b.w); return Ray(d, FAR, c.rgb * w, w); }
  if (a.w > 2.5) {
    vec3 to = a.xyz + s.xyz * b.w * (2.0 * u.x - 1.0) + cross(b.xyz, s.xyz) * s.w * (2.0 * u.y - 1.0) - p; float d2 = dot(to, to), d1 = sqrt(d2); vec3 d = to / d1;
    float cs = dot(-d, b.xyz), A = 4.0 * b.w * s.w; if (cs <= 1e-4) return Ray(d, d1, vec3(0.0), 0.0);
    return Ray(d, d1, c.rgb / A, d2 / (cs * A));
  }
  vec3 mid = a.xyz - p; float d0 = length(mid); frame(mid / d0, x, y);
  vec3 to = mid + b.w * (q.x * x + q.y * y); float d1 = length(to); vec3 d = to / d1; float w = 1.0 / (PI * b.w * b.w);
  float cone = a.w > 1.5 ? smoothstep(0.9239, 0.9739, dot(-mid / d0, b.xyz)) : 1.0;
  return Ray(d, d1 - b.w * 0.5, c.rgb * w * cone, d0 * d0 * w);
}
/** The light a ray runs into before \`far\`, for what shows it. */
vec3 hitLight(vec3 o, vec3 d, float far, bool escaped, bool bent, out float pdf) {
  vec3 sum = vec3(0.0); pdf = 0.0; float near = far;
  for (int i = 0; i < lightCount; i++) {
    vec4 a = at(lights, i * 4), b = at(lights, i * 4 + 1), c = at(lights, i * 4 + 2), s = at(lights, i * 4 + 3);
    if (bent && a.w < 2.5) continue;
    if (a.w < 0.5) { if (escaped && near >= far) { float si = length(cross(d, -b.xyz)); if (dot(d, -b.xyz) > 0.0 && si < b.w) { float w = 1.0 / (PI * b.w * b.w); sum = c.rgb * w; pdf = w; } } continue; }
    if (a.w > 2.5) {
      float cs = dot(-d, b.xyz); if (cs <= 1e-4) continue;
      float t = dot(o - a.xyz, b.xyz) / cs; if (t <= eps || t >= near) continue;
      vec3 q = o + d * t - a.xyz; if (abs(dot(q, s.xyz)) > b.w || abs(dot(q, cross(b.xyz, s.xyz))) > s.w) continue;
      float A = 4.0 * b.w * s.w; near = t; sum = c.rgb / A; pdf = t * t / (cs * A); continue;
    }
    vec3 q = o - a.xyz; float h = dot(q, d), k = dot(q, q) - b.w * b.w, z = h * h - k; if (z <= 0.0) continue;
    float t = -h - sqrt(z); if (t <= eps || t >= near) continue;
    float w = 1.0 / (PI * b.w * b.w), cone = a.w > 1.5 ? smoothstep(0.9239, 0.9739, dot(normalize(q), b.xyz)) : 1.0;
    near = t; sum = c.rgb * w * cone; pdf = dot(q, q) * w;
  }
  return sum;
}
float heavier(float a, float b) { return a * a / max(a * a + b * b, 1e-30); }

vec3 pictureOf(vec4 m2, vec2 uv) { if (m2.x < 0.5) return vec3(1.0); vec3 c = textureLod(pictures, vec3(uv, m2.x - 1.0), 0.0).rgb; return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(0.04045, c)); }

/** A picture felt: where it is brighter it stands higher, by \`relief\` times a hundredth of its own width. */
vec3 feltPicture(vec4 m2, vec2 uv, vec4 us, vec3 vs, vec3 e1, vec3 e2, vec3 n) {
  vec2 a = vec2(us.y - us.x, vs.y - vs.x), b = vec2(us.z - us.x, vs.z - vs.x); float det = a.x * b.y - a.y * b.x;
  if (abs(det) < 1e-12) return n;
  vec3 tu = (e1 * b.y - e2 * a.y) / det, tv = (e2 * a.x - e1 * b.x) / det; float s = 1.0 / float(textureSize(pictures, 0).x), z = m2.x - 1.0;
  float du = lum(textureLod(pictures, vec3(uv + vec2(s, 0.0), z), 0.0).rgb) - lum(textureLod(pictures, vec3(uv - vec2(s, 0.0), z), 0.0).rgb), dv = lum(textureLod(pictures, vec3(uv + vec2(0.0, s), z), 0.0).rgb) - lum(textureLod(pictures, vec3(uv - vec2(0.0, s), z), 0.0).rgb);
  float deep = m2.w * 0.01 / (2.0 * s); vec3 g = du * tu / dot(tu, tu) * length(tu) + dv * tv / dot(tv, tv) * length(tv);
  return normalize(n - deep * (g - dot(g, n) * n));
}

/** A picture of bumps: which way each place of it faces, its red along u, its green up the picture. */
vec3 bumped(float picture, vec2 uv, vec4 us, vec3 vs, vec3 e1, vec3 e2, vec3 n) {
  vec2 a = vec2(us.y - us.x, vs.y - vs.x), b = vec2(us.z - us.x, vs.z - vs.x); float det = a.x * b.y - a.y * b.x;
  if (abs(det) < 1e-12) return n;
  vec3 tu = (e1 * b.y - e2 * a.y) / det, tv = (e2 * a.x - e1 * b.x) / det, q = textureLod(pictures, vec3(uv, picture - 1.0), 0.0).xyz * 2.0 - 1.0;
  tu = normalize(tu - dot(tu, n) * n); tv = normalize(tv - dot(tv, n) * n);
  return normalize(tu * q.x - tv * q.y + n * max(q.z, 0.05));
}

vec3 follow(vec3 o, vec3 d, out vec3 albedo, out vec4 face) {
  vec3 sum = vec3(0.0), carry = vec3(1.0); float was = -1.0; bool sharp = true, guide = false, soft = false, bent = false; int deep = 0;
  albedo = vec3(1.0); face = vec4(0.0);
  int kinds = lightCount + (glowCount > 0 ? 1 : 0);
  for (int step_ = 0; step_ < bounces + 8; step_++) {
    float far = FAR; int tri, copy; vec2 uv; vec3 none;
    bool hit = meet(o, d, far, tri, copy, uv, false, false, none);
    // The lights themselves are not in the picture, only in what shows them.
    if (step_ > 0 && lightCount > 0) {
      float lp; vec3 l = hitLight(o, d, far, !hit, bent, lp);
      if (lp > 0.0) { vec3 add = carry * l * (sharp ? 1.0 : heavier(was, lp / float(kinds))); sum += deep > 0 ? min(add, vec3(24.0)) : add; }
    }
    if (!hit) {
      vec3 s = step_ == 0 && skyKind == 1 ? backdrop : skyLight(d);
      sum += carry * s * (sharp || skyKind == 0 ? 1.0 : heavier(was, skyChance(d)));
      if (!guide) face = vec4(0.0);
      break;
    }
    vec4 p0; vec3 e1, e2; placed(tri, copy, p0, e1, e2);
    vec4 n0 = at(shading, tri * 4), n1 = at(shading, tri * 4 + 1), n2 = at(shading, tri * 4 + 2), vs = at(shading, tri * 4 + 3);
    float w = 1.0 - uv.x - uv.y;
    vec3 n = normalize(faced(copy, n0.xyz * w + n1.xyz * uv.x + n2.xyz * uv.y)), ng = normalize(cross(e1, e2));
    vec2 tuv = vec2(n0.w * w + n1.w * uv.x + n2.w * uv.y, vs.x * w + vs.y * uv.x + vs.z * uv.y);
    if (dot(ng, n) < 0.0) ng = -ng;
    bool inside = dot(d, ng) > 0.0;
    int mi = int(p0.w) * ${MAT}; vec4 m0 = at(mats, mi), m1 = at(mats, mi + 1), m2 = at(mats, mi + 2);
    Stuff m; m.base = m0.rgb * pictureOf(m2, tuv); m.metal = m0.w; m.a = max(m1.x * m1.x, 0.0016); m.glass = m1.z; m.coat = m1.w; m.body = 1.0; m.shine = 1.0; m.strand = false; m.along = n;
    vec3 v = -d, p = p0.xyz + e1 * uv.x + e2 * uv.y;
    if (inside) { ng = -ng; n = -n; }
    // Not one of those asked for: it lights and shades them, and its own place stays empty.
    if (alone && step_ == 0 && at(mats, mi + 4).w > 0.5) { face = vec4(0.0); break; }
    vec4 m3 = at(mats, mi + 3);
    if (m3.w > 0.5) {
      vec4 k = at(mats, mi + 4), r0 = at(mats, mi + 5), r1 = at(mats, mi + 6), r2 = at(mats, mi + 7); mat3 rows = mat3(r0.xyz, r1.xyz, r2.xyz); vec3 before = p;
      // Bent or hung: the pattern lies as it did before, turned along with this triangle.
      if (vs.w > 0.5) {
        int b0 = int(vs.w); vec3 a = at(shading, b0).xyz, f1 = at(shading, b0 + 1).xyz - a, f2 = at(shading, b0 + 2).xyz - a; before = a + f1 * uv.x + f2 * uv.y;
        vec3 t = normalize(e1), up = normalize(cross(e1, e2)), tq = normalize(f1), oq = normalize(cross(f1, f2)); rows = mat3(t, cross(up, t), up) * transpose(mat3(tq, cross(oq, tq), oq)) * rows;
      }
      mat3 R = transpose(rows); vec3 q = vec3(dot(r0.xyz, before) + r0.w, dot(r1.xyz, before) + r1.w, dot(r2.xyz, before) + r2.w) / k.x, g = R * ng; float rough_ = m1.x, up_;
      s_round = k.z; int kind = int(m3.w + 0.5); surface(kind, q, g, m3.rgb, m.base, rough_, m.metal, up_); m.a = max(rough_ * rough_, 0.0016);
      // What is smaller than a pixel is not felt; seen off something else, only what is large.
      float reach = (step_ == 0 ? far * slope * 2.0 / size.y : far * 0.01) / k.x;
      n = normalize(s_felt(kind, q, g, R * n, deep > 0 ? 0.0 : k.y * (1.0 - smoothstep(0.1, 0.6, reach)), reach) * R);
    } else if (m2.w > 0.0 && m2.x > 0.5) n = feltPicture(m2, tuv, vec4(n0.w, n1.w, n2.w, 0.0), vs.xyz, e1, e2, n);
    vec4 m8 = at(mats, mi + 8);
    if (m8.y > 0.5) { vec3 q = textureLod(pictures, vec3(tuv, m8.y - 1.0), 0.0).rgb; float r_ = clamp(m1.x * q.g, 0.0, 1.0); m.a = max(r_ * r_, 0.0016); m.metal *= q.b; }
    if (m8.x > 0.5) n = bumped(m8.x, tuv, vec4(n0.w, n1.w, n2.w, 0.0), vs.xyz, e1, e2, n);
    if (m8.z > 0.5) {
      // A strand runs the way its picture would lie down it.
      vec2 a = vec2(n1.w - n0.w, vs.y - vs.x), c = vec2(n2.w - n0.w, vs.z - vs.x); vec3 w_ = (e2 * a.x - e1 * c.x) * (a.x * c.y - a.y * c.x < 0.0 ? -1.0 : 1.0);
      if (dot(w_, w_) > 0.0) { m.strand = true; m.along = normalize(w_); m.metal = 0.0; }
    }
    m.emit = m.base * m1.y;
    // A normal bent away from the eye by smooth shading is brought back to its edge.
    float back_ = dot(n, v); if (back_ < 0.001) n = normalize(n - v * (back_ - 0.001) * 1.001);
    if (!guide && (m.glass < 0.5 || step_ > 2)) { guide = true; albedo = mix(m.base, vec3(1.0), clamp(m.coat * 0.2, 0.0, 1.0)); face = vec4(n, step_ == 0 ? far : far + 1.0); }
    else if (step_ == 0) face = vec4(n, far);
    if (m1.y > 0.0) {
      // Of what stands in many places, no light is looked for: all that is met counts.
      float lp = glow > 0.0 && copy < 0 ? lum(m0.rgb) * m1.y / glow * far * far / max(abs(dot(ng, v)), 1e-4) / float(kinds) : 0.0;
      vec3 add = carry * m.emit * (sharp || lp <= 0.0 ? 1.0 : heavier(was, lp));
      sum += deep > 0 ? min(add, vec3(24.0)) : add;
    }
    if (deep >= bounces) break;
    vec3 t, b; frame(n, t, b);
    vec2 u = chance(), pick = chance();
    if (m.glass > 0.0 && pick.y < m.glass) {
      // Glass: some of the light is turned back, the rest goes in or out, bent.
      float eta = inside ? 1.0 / 1.5 : 1.5; vec3 lv = vec3(dot(v, t), dot(v, b), dot(v, n)); vec3 h = facet(lv, m.a, u); h = normalize(t * h.x + b * h.y + n * h.z);
      float c = dot(v, h); vec3 l;
      if (pick.x < glassShine(abs(c), eta)) { l = reflect(d, h); o = p + ng * eps; if (dot(l, ng) <= 0.0) break; }
      else { l = refract(d, h, 1.0 / eta); if (dot(l, l) < 0.5) break; o = p - ng * eps; carry *= sqrt(m.base); if (dot(l, ng) >= 0.0) break; }
      carry *= G2(max(dot(n, v), 1e-4), max(abs(dot(n, l)), 1e-4), m.a) / G1(max(dot(n, v), 1e-4), m.a);
      d = l; sharp = true; bent = soft; if (step_ > 6) deep++;
      continue;
    }
    vec3 share = shares(m, max(dot(n, v), 1e-4));
    if (m2.z > 0.0 && deep < 2 && !inside && share.z > 0.0) {
      // Light goes in and comes out again a little way off, red the furthest: its body then shines from there. Its shine stays where it is.
      if (chance().x >= share.z) { carry /= 1.0 - share.z; m.body = 0.0; }
      else {
        vec3 wide = pow(m.base / max(most(m.base), 1e-4), vec3(1.4)) * m2.z * 0.022 + 1e-5; vec2 q = chance(), z = chance(); int ch = min(int(q.x * 3.0), 2); float r = -log(1.0 - min(q.y, 0.9999)) * wide[ch], th = 2.0 * PI * z.x, L = most(wide) * 4.0;
        carry *= m.base * (1.0 - m.metal) * (1.0 - 0.04 - 0.96 * p5(1.0 - max(dot(n, v), 0.0))) / share.z;
        if (r < L) {
          float half_ = sqrt(L * L - r * r), f2 = 2.0 * half_; vec3 o2 = p + (t * cos(th) + b * sin(th)) * r + n * half_; int t2, c2; vec2 u2; vec3 no;
          if (meet(o2, -n, f2, t2, c2, u2, false, false, no)) {
            vec4 q0; vec3 a1, a2; placed(t2, c2, q0, a1, a2);
            if (int(q0.w) == int(p0.w)) {
              vec3 g2 = normalize(cross(a1, a2)), s2 = normalize(faced(c2, at(shading, t2 * 4).xyz * (1.0 - u2.x - u2.y) + at(shading, t2 * 4 + 1).xyz * u2.x + at(shading, t2 * 4 + 2).xyz * u2.y));
              if (dot(g2, s2) < 0.0) g2 = -g2;
              if (dot(g2, n) > 0.05) {
                vec3 each = exp(-r / wide) / wide; carry *= min(each / max(dot(each, vec3(1.0 / 3.0)), 1e-9), vec3(3.0));
                p = q0.xyz + a1 * u2.x + a2 * u2.y; ng = g2; n = s2;
              }
            }
          }
        }
        m.base = vec3(1.0); m.metal = 0.0; m.coat = 0.0; m.shine = 0.0; v = n; frame(n, t, b);
      }
      share = shares(m, max(dot(n, v), 1e-4));
    }
    vec3 from = p + ng * eps;
    // Small lights shine straight through glass, tinted; what a large one or the sky throws through it, the rays find.
    // One light picked by chance, and one place in the sky; each shares the count with rays that find it by themselves.
    if (kinds > 0) {
      vec2 q = chance(); float k = q.x * float(kinds); int i = min(int(k), kinds - 1); Ray r; bool small = i < lightCount && at(lights, i * 4).w < 2.5;
      if (i < lightCount) r = toLight(i, p, chance());
      else {
        float x = k - float(i); int lo = 0, hi = glowCount - 1; for (int s = 0; s < 24 && lo < hi; s++) { int c = (lo + hi) >> 1; if (at(glows, c).x < x) lo = c + 1; else hi = c; }
        int g = int(at(glows, lo).y); vec4 a0 = at(places, g * 3); vec3 a1 = at(places, g * 3 + 1).xyz, a2 = at(places, g * 3 + 2).xyz; vec2 y = chance(); if (y.x + y.y > 1.0) y = 1.0 - y;
        vec3 to = a0.xyz + a1 * y.x + a2 * y.y - p; float d2 = dot(to, to), d1 = sqrt(d2); vec3 gn = normalize(cross(a1, a2)), dir = to / d1; float cs = abs(dot(gn, dir));
        vec4 g0 = at(mats, int(a0.w) * ${MAT}), g1 = at(mats, int(a0.w) * ${MAT} + 1), g2 = at(mats, int(a0.w) * ${MAT} + 2), s0 = at(shading, g * 4), s1 = at(shading, g * 4 + 1), s2 = at(shading, g * 4 + 2), sv = at(shading, g * 4 + 3);
        vec2 tu = vec2(dot(vec3(s0.w, s1.w, s2.w), vec3(1.0 - y.x - y.y, y)), dot(sv.xyz, vec3(1.0 - y.x - y.y, y)));
        r = Ray(dir, d1 - 2.0 * eps, g0.rgb * pictureOf(g2, tu) * g1.y, cs > 1e-4 ? lum(g0.rgb) * g1.y / glow * d2 / cs : 0.0);
      }
      if (r.pdf > 0.0 && (m.strand || dot(r.d, ng) > 0.0)) {
        float bp; vec3 f = passed(m, n, v, r.d, share, bp); float lp = r.pdf / float(kinds);
        vec3 add = carry * f * r.light * heavier(lp, bp) / lp;
        if (most(add) > 1e-5) { add *= past(dot(r.d, ng) > 0.0 ? from : p - ng * eps, r.d, r.far, small); sum += deep > 0 ? min(add, vec3(24.0)) : add; }
      }
    }
    if (skyKind != 0) {
      vec2 q = chance(), j = chance(); float x = q.x * ${SKY[0] * SKY[1]}.0; int i = min(int(x), ${SKY[0] * SKY[1] - 1}); vec4 a = texelFetch(skyPick, ivec2(i % ${SKY[0]}, i / ${SKY[0]}), 0); if (q.y > a.x) i = int(a.y);
      float az = (float(i % ${SKY[0]}) + j.x) / ${SKY[0]}.0 * 2.0 * PI, el = (float(i / ${SKY[0]}) + j.y) / ${SKY[1]}.0 * PI; vec3 l = vec3(sin(el) * cos(az), sin(el) * sin(az), cos(el));
      if (m.strand || dot(l, ng) > 0.0) { float bp, lp = skyChance(l); vec3 f = passed(m, n, v, l, share, bp); vec3 add = lp > 0.0 ? carry * f * skyLight(l) * heavier(lp, bp) / lp : vec3(0.0); if (most(add) > 1e-5) { add *= past(dot(l, ng) > 0.0 ? from : p - ng * eps, l, FAR, false); sum += deep > 0 ? min(add, vec3(24.0)) : add; } }
    }
    vec3 l;
    if (m.strand && pick.x < 0.5) { float z = 1.0 - 2.0 * u.x, r = sqrt(max(0.0, 1.0 - z * z)), a = 2.0 * PI * u.y; l = vec3(r * cos(a), r * sin(a), z); if (dot(l, ng) < 0.0) from = p - ng * eps; }
    else if (!m.strand && pick.x < share.x + share.y) { vec3 lv = vec3(dot(v, t), dot(v, b), dot(v, n)); vec3 h = facet(lv, pick.x < share.x ? COAT : m.a, u); l = reflect(d, t * h.x + b * h.y + n * h.z); }
    else { vec2 k = disk(u); l = t * k.x + b * k.y + n * sqrt(max(0.0, 1.0 - dot(k, k))); }
    if (!m.strand && dot(l, ng) <= 0.0) break;
    float pdf; vec3 f = passed(m, n, v, l, share, pdf); if (pdf <= 0.0) break;
    carry *= f / pdf; was = pdf; sharp = false; soft = true; bent = false; o = from; d = l; deep++;
    if (deep > 2) { float live = min(0.95, most(carry)); if (chance().x >= live) break; carry /= live; }
  }
  return sum;
}
void main() {
  ivec2 px = ivec2(gl_FragCoord.xy); seed = mix32(uint(px.x) * 1973u + uint(px.y) * 9277u * 65537u + 26699u); choice = 0u;
  vec2 j = chance(), lens = disk(chance());
  // A pixel gathers a little from beyond its edges (a tent), so edges are smooth and not stepped.
  j = mix(sqrt(2.0 * j) - 1.0, 1.0 - sqrt(2.0 - 2.0 * j), step(0.5, j));
  vec2 q = ((vec2(px) + 0.5 + j) / size * 2.0 - 1.0) * vec2(size.x / size.y, 1.0) * slope;
  vec3 d = look + right * q.x + up * q.y, o = eye + (right * lens.x + up * lens.y) * open * 0.5;
  d = normalize(eye + d * focus - o);
  vec3 albedo; vec4 face; vec3 c = follow(o, d, albedo, face);
  // Mist: the further away, the more of the sky's own light at its edge there is in front (at the very edge: higher up there are clouds). The surface's color goes with it, so smoothing keeps its edges.
  if (mist > 0.0) {
    float far = dot(face.xyz, face.xyz) > 0.0 ? face.w : 15.0 / max(d.z, 0.004), clear = exp(-mist * far);
    vec3 air = skyKind == 2 ? skyLight(vec3(d.xy, 0.0)) : backdrop;
    c = c * clear + air * (1.0 - clear); albedo = albedo * clear + clamp(air, 0.02, 1.0) * (1.0 - clear);
  }
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  // How much of the pixel something stands in; asked for alone, nothing is drawn where nothing does.
  float there = dot(face.xyz, face.xyz) > 0.0 ? 1.0 : 0.0; if (alone && there < 0.5) { c = vec3(0.0); albedo = vec3(0.0); }
  // All of it in the one place ADD_FS reads it from: the light, the color (up to 4), the way it faces, how far it is, and whether anything is there.
  c = min(c, vec3(65000.0)); uvec3 a = uvec3(round(sqrt(clamp(albedo, 0.0, 4.0)) * 0.5 * 1023.0)); vec3 n = vec3(0.0, 0.0, 1.0); if (there > 0.5) n = normalize(face.xyz);
  n /= abs(n.x) + abs(n.y) + abs(n.z); if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(n.xy, vec2(0.0)));
  uvec2 to = uvec2(round((n.xy * 0.5 + 0.5) * 4094.0));
  made = uvec4(packHalf2x16(c.xy), (packHalf2x16(vec2(c.z, 0.0)) & 0xffffu) | (to.x << 16) | ((a.x & 15u) << 28), (a.x >> 4) | (a.y << 6) | (a.z << 16) | ((to.y & 63u) << 26), (to.y >> 6) | ((floatBitsToUint(max(face.w, 0.0)) >> 6) << 6) | (there > 0.5 ? 0x80000000u : 0u));
}`;

/**
 * Adds a sample to those before it. Direct3D prepares a program again at its first drawing when it draws into more than
 * one picture, and holds everything else on the screen up meanwhile: seconds for one as long as TRACE_FS, so that one
 * draws into a single picture, and this short one into the three.
 */
const ADD_FS = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D; precision highp usampler2D; uniform usampler2D made; uniform sampler2D was0, was1, was2; uniform int turn;
layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1; layout(location = 2) out vec4 o2;
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy); uvec4 m = texelFetch(made, p, 0); vec3 c = vec3(unpackHalf2x16(m.x), unpackHalf2x16(m.y & 0xffffu).x), a = vec3(uvec3((m.y >> 28) | ((m.z & 63u) << 4), (m.z >> 6) & 1023u, (m.z >> 16) & 1023u)) * 2.0 / 1023.0;
  float y = dot(c, vec3(0.2126, 0.7152, 0.0722)), there = (m.w >> 31) != 0u ? 1.0 : 0.0; vec2 to = vec2(uvec2((m.y >> 16) & 4095u, (m.z >> 26) | ((m.w & 63u) << 6))) / 2047.0 - 1.0;
  vec3 n = vec3(to, 1.0 - abs(to.x) - abs(to.y)); if (n.z < 0.0) n.xy = (1.0 - abs(n.yx)) * mix(vec2(-1.0), vec2(1.0), greaterThanEqual(n.xy, vec2(0.0)));
  o0 = vec4(c, y * y); o1 = vec4(a * a, there); o2 = vec4(normalize(n) * there, uintBitsToFloat(m.w & 0x7fffffc0u));
  if (turn > 0) { o0 += texelFetch(was0, p, 0); o1 += texelFetch(was1, p, 0); o2 += texelFetch(was2, p, 0); }
}`;

/** The light alone (the surfaces' own colors divided out), and how unsure each pixel still is. */
const READY_FS = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D was0, was1; uniform float n; out vec4 o;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), end = textureSize(was0, 0) - 1; vec4 c = texelFetch(was0, p, 0) / n; vec3 a = max(texelFetch(was1, p, 0).rgb / n, vec3(0.02));
  float s = 0.0, s2 = 0.0, w = 0.0, var = 0.0;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) { vec4 q = texelFetch(was0, clamp(p + ivec2(x, y), ivec2(0), end), 0) / n; float l = lum(q.rgb), k = 1.0 / (1.0 + float(x * x + y * y)); s += l * k; s2 += l * l * k; w += k; var += max(0.0, q.a - l * l) * k; }
  s /= w; s2 /= w; var = n > 3.5 ? var / w / (n - 1.0) : max(0.0, s2 - s * s);
  float al = max(lum(a), 0.02); o = vec4(c.rgb / a, var / (al * al));
}`;
/** One round of smoothing: each pixel shares with others further and further off that lie on the same surface and differ no more than chance would have them. */
const SMOOTH_FS = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D from, was1, was2; uniform float n, reach; uniform int gap; out vec4 o;
float lum(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
void main() {
  ivec2 p = ivec2(gl_FragCoord.xy), end = textureSize(from, 0) - 1; vec4 c = texelFetch(from, p, 0), f = texelFetch(was2, p, 0) / n; vec3 a = texelFetch(was1, p, 0).rgb / n;
  float var = 0.0; for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) var += texelFetch(from, clamp(p + ivec2(x, y), ivec2(0), end), 0).a * (x == 0 ? 0.5 : 0.25) * (y == 0 ? 0.5 : 0.25);
  float l = lum(c.rgb), give = 1.0 / (reach * sqrt(var) + 1e-5), fl = length(f.xyz); vec3 sum = c.rgb; float v = c.a, w = 1.0;
  float slopeZ = 0.0; { vec4 fx = texelFetch(was2, clamp(p + ivec2(1, 0), ivec2(0), end), 0) / n, fy = texelFetch(was2, clamp(p + ivec2(0, 1), ivec2(0), end), 0) / n; slopeZ = max(abs(fx.w - f.w), abs(fy.w - f.w)); slopeZ = min(slopeZ, f.w * 0.05); }
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    if (x == 0 && y == 0) continue;
    ivec2 q = p + ivec2(x, y) * gap; if (any(lessThan(q, ivec2(0))) || any(greaterThan(q, end))) continue;
    vec4 e = texelFetch(from, q, 0), g = texelFetch(was2, q, 0) / n; vec3 b = texelFetch(was1, q, 0).rgb / n;
    float k = (x == 0 ? 0.375 : abs(x) == 1 ? 0.25 : 0.0625) * (y == 0 ? 0.375 : abs(y) == 1 ? 0.25 : 0.0625) / 0.140625;
    float same = fl < 0.01 ? (length(g.xyz) < 0.01 ? 1.0 : 0.0) : pow(max(0.0, dot(f.xyz, g.xyz) / max(fl * length(g.xyz), 1e-4)), 96.0) * exp(-abs(f.w - g.w) / (slopeZ * float(gap) * 2.5 + 0.0015 * f.w + 1e-5));
    vec3 da = a - b; k *= same * exp(-dot(da, da) * 220.0) * exp(-abs(l - lum(e.rgb)) * give);
    sum += e.rgb * k; v += e.a * k * k; w += k;
  }
  o = vec4(sum / w, v / (w * w));
}`;
/** The light and the surfaces' colors together again, as a photograph: exposed, with bright places eased towards white. */
const SHOW_FS = `#version 300 es
precision highp float; precision highp sampler2D; uniform sampler2D from, was1, was2; uniform float n, exposure, slope; uniform vec2 size; uniform bool alone; uniform vec3 right, up, look, white; out vec4 o;
${FALLING_GLSL}
vec3 film(vec3 c) {
  // Dark places a touch deeper, as film has them.
  c = c * (c + 0.02) / (c + 0.032);
  float p = max(c.x, max(c.y, c.z)); if (p > 0.58) { float q = 0.58 + 0.42 * (1.0 - exp(-(p - 0.58) / 0.62)); c *= q / p; c = mix(vec3(q), c, 1.0 / (1.0 + 0.16 * (p - q))); }
  return mix(c * 12.92, 1.055 * pow(max(c, 0.0), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}
void main() {
  vec2 uv = gl_FragCoord.xy / size; vec3 c = texture(from, uv).rgb * max(texture(was1, uv).rgb / n, vec3(0.02));
  if (alone) c /= max(texture(was1, uv).a / n, 1e-3);
  // Rain and snow, before what is further off than they are.
  if (falls.y > 0.0) {
    vec2 q = (uv * 2.0 - 1.0) * vec2(size.x / size.y, 1.0) * slope; vec3 d = normalize(look + right * q.x + up * q.y); float there = texture(was1, uv).a / n, far = there > 0.5 ? texture(was2, uv).w / n / there : 1e9;
    for (int i = ${LAYERS - 1}; i >= 0; i--) if (1.1 * pow(1.56, float(i)) < far * length(d.xy)) c = mix(c, white, falling(d, float(i)));
  }
  c = film(c * exposure);
  float g = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  o = vec4(c + g / 255.0, 1.0);
}`;

type Uniforms = (name: string) => WebGLUniformLocation | null;
interface Making { p: WebGLProgram; shaders: WebGLShader[] }
interface Program { p: WebGLProgram; u: Uniforms }
interface Buffer { fb: WebGLFramebuffer; tex: WebGLTexture[] }
/** The pictures light is gathered in: one sample, two turns about (one read while the other is written), and two to smooth in. */
interface Film { w: number; h: number; one: Buffer; a: Buffer; b: Buffer; s: Buffer; t: Buffer; turns: number; tile: number }

export class SceneTracer {
  private gl: WebGL2RenderingContext;
  /** Being prepared: the parts every picture needs, and what follows light. */
  private parts: Record<'add' | 'ready' | 'smooth' | 'show', Making> | null = null;
  private trace: Making | null = null;
  private kinds: ReadonlySet<number> = new Set();
  private many = false;
  private programs: (Record<'add' | 'ready' | 'smooth' | 'show', Program> & { trace: Program | null }) | null = null;
  private none: WebGLVertexArrayObject;
  private data = new Map<string, WebGLTexture>();
  private pictures: WebGLTexture | null = null;
  /** Rain or snow over the picture, or none. */
  falls: { numbers: [number, number, number, number]; light: Vec3 } | null = null;
  private counts = { triangles: 0, lights: 0, glows: 0, glow: 0, eps: 1e-4, glass: false };
  private sky = { kind: 0, backdrop: [0, 0, 0] as Vec3, mist: 0 };
  private films = new Map<string, Film>();
  private fence: WebGLSync | null = null;
  private sent = 0;
  private shown = false;
  /** How long showing the picture last kept the card, in ms: on a slow one, longer than drawing on. */
  showing = 0;
  /** How much of the picture is drawn at once, as pixels; it settles where the card takes about `BUDGET`. */
  private piece = 96 * 96;
  eye: Eye = { eye: [0, -5, 2], right: [1, 0, 0], up: [0, 0, 1], look: [0, 1, 0], slope: 0.4, open: 0, focus: 5, exposure: 1 };
  /** While held, what changes adds to the picture and does not begin it again: a moving thing is drawn where it is at each moment. */
  held = false;
  /** Nothing behind what is there: for a picture that is see-through round it. */
  alone = false;
  /** How many times light may be passed on. */
  bounces = 6;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl || !gl.getExtension('EXT_color_buffer_float')) throw new Error('This computer’s graphics cannot draw the Rendered look');
    this.gl = gl;
    gl.getExtension('OES_texture_float_linear');
    gl.getExtension('KHR_parallel_shader_compile');
    this.none = gl.createVertexArray()!;
    this.parts = { add: this.make(ADD_FS), ready: this.make(READY_FS), smooth: this.make(SMOOTH_FS), show: this.make(SHOW_FS) };
    this.skyData(new Float32Array(4), 0, [0, 0, 0]);
  }

  private make(fs: string): Making {
    const gl = this.gl, p = gl.createProgram()!;
    const shaders = ([[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const).map(([type, src]) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; });
    gl.linkProgram(p);
    return { p, shaders };
  }
  private made({ p, shaders }: Making): Program {
    const gl = this.gl, known = new Map<string, WebGLUniformLocation | null>();
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`The Rendered look could not be prepared: ${(shaders.map((s) => gl.getShaderInfoLog(s)).filter(Boolean).join(' ') || gl.getProgramInfoLog(p) || '').slice(0, 400)}`);
    shaders.forEach((s) => gl.deleteShader(s));
    return { p, u: (name) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(p, name)); return known.get(name)!; } };
  }

  /** Whether the programs for what the scene is made of (`setStuff`) are there; asking does not wait for them. */
  get ready(): boolean {
    if (this.programs?.trace) return true;
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile'), { trace } = this;
    if (!trace) return false;
    const want = this.parts ? [trace, ...Object.values(this.parts)] : [trace];
    if (ext && !want.every(({ p }) => gl.getProgramParameter(p, ext.COMPLETION_STATUS_KHR))) return false;
    const { parts } = this;
    this.programs = { ...(parts ? { add: this.made(parts.add), ready: this.made(parts.ready), smooth: this.made(parts.smooth), show: this.made(parts.show) } : this.programs!), trace: this.made(trace) };
    this.parts = null; this.trace = null;
    return true;
  }
  /** What follows light knows only the surfaces the scene has: another one, and it is prepared again with it. */
  private knows(kinds: Iterable<number>, many: boolean) {
    const more = new Set([...this.kinds, ...kinds]);
    many ||= this.many;
    if (more.size === this.kinds.size && many === this.many && (this.trace || this.programs?.trace)) return;
    if (this.trace) { this.gl.deleteProgram(this.trace.p); this.trace.shaders.forEach((s) => this.gl.deleteShader(s)); }
    if (this.programs?.trace) { this.gl.deleteProgram(this.programs.trace.p); this.programs.trace = null; }
    this.kinds = more; this.many = many;
    this.trace = this.make(TRACE_FS([...more].sort((a, b) => a - b), many));
  }

  private table(name: string, data: Float32Array, w = ROW) {
    const gl = this.gl, h = Math.max(1, Math.ceil(data.length / 4 / w));
    if (h > (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number)) throw new Error('The scene has too many triangles for the Rendered look');
    let full = data;
    if (data.length !== w * h * 4) { full = new Float32Array(w * h * 4); full.set(data); }
    let tex = this.data.get(name);
    if (!tex) { tex = gl.createTexture()!; this.data.set(name, tex); }
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, full);
    this.quality(name === 'sky' && gl.getExtension('OES_texture_float_linear') ? gl.LINEAR : gl.NEAREST, name === 'sky');
  }
  private quality(filter: number, round = false) {
    const gl = this.gl;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, round ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** The scene's shapes. */
  setShapes(t: Traced) {
    for (const k of ['boxes', 'copies', 'places', 'shading'] as const) this.table(k, t[k]);
    const span = t.count ? Math.hypot(t.max[0] - t.min[0], t.max[1] - t.min[1], t.max[2] - t.min[2]) : 1;
    this.counts = { ...this.counts, triangles: t.count, eps: span * 8e-6 };
    this.setStuff(t);
  }
  /** What the scene is made of, as soon as that is known: its programs are then prepared while its shapes still are. */
  expect(materials: Float32Array, many: boolean) {
    const kinds = new Set<number>();
    for (let i = 15; i < materials.length; i += MAT * 4) if (materials[i]) kinds.add(materials[i]!);
    this.knows(kinds, many);
  }
  /** What the shapes are made of, and which of them glow. */
  setStuff(t: Pick<Traced, 'materials' | 'glowing' | 'glow' | 'copies'>) {
    this.expect(t.materials, t.copies.length > 0);
    this.table('mats', t.materials); this.table('glows', t.glowing);
    this.counts = { ...this.counts, glows: t.glowing.length / 4, glow: t.glow };
    this.restart();
  }
  setLights(lights: Float32Array, count: number) { this.table('lights', lights); this.counts = { ...this.counts, lights: count }; this.restart(); }
  /** The light all round. `kind`: 0 one color, 1 a studio (seen only in what shows it, before a plain `backdrop`), 2 a day. `mist`: how much of what is seen it hides, for each metre. */
  setSky(picture: Float32Array, kind: 0 | 1 | 2, backdrop: Vec3, mist = 0) { this.skyData(picture, kind, backdrop); this.sky.mist = mist; this.restart(); }
  private skyData(picture: Float32Array, kind: 0 | 1 | 2, backdrop: Vec3) {
    // Places are only picked in a sky that has brighter ones; a plain one is a single color.
    this.table('sky', picture, kind ? SKY[0] : 1);
    if (kind) this.table('skyPick', pickTable(picture), SKY[0]); else if (!this.data.has('skyPick')) this.table('skyPick', new Float32Array(4), 1);
    this.sky = { kind, backdrop, mist: 0 };
  }

  /** The pictures materials show, in the order of their numbers; each is fitted into the same square. One with `holes` keeps what is see-through in it. */
  setPictures(images: readonly (CanvasImageSource | null)[], holes: readonly boolean[] = []) {
    const gl = this.gl, n = Math.max(1, Math.min(images.length, 32)), c = document.createElement('canvas');
    // As fine as the finest of them: a face needs 2048, a card that is short of room gets no more than 32 at 1024.
    const fine = Math.max(0, ...images.map((im) => (im instanceof HTMLImageElement ? im.naturalWidth : im instanceof OffscreenCanvas ? im.width : 0))), N = fine > 1024 && n <= 16 ? 2048 : 1024;
    c.width = c.height = N;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    this.pictures ??= gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.pictures);
    gl.texImage3D(gl.TEXTURE_2D_ARRAY, 0, gl.RGBA8, N, N, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (let i = 0; i < n; i++) {
      const im = images[i];
      x.clearRect(0, 0, N, N);
      if (!im || !holes[i]) { x.fillStyle = '#fff'; x.fillRect(0, 0, N, N); }
      if (im) try { x.drawImage(im, 0, 0, N, N); } catch { /* A picture that cannot be read is white. */ }
      gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, i, N, N, 1, gl.RGBA, gl.UNSIGNED_BYTE, x.getImageData(0, 0, N, N).data);
    }
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.REPEAT]] as const) gl.texParameteri(gl.TEXTURE_2D_ARRAY, k, v);
    this.restart();
  }

  /** How many samples deep a film is, the part of the one being drawn counted. */
  progress(name: string): number { const f = this.films.get(name); return f ? f.turns + f.tile / f.h : 0; }
  /** The graphics card has let go of everything (it was reset, or needed elsewhere). */
  get lost(): boolean { return this.gl.isContextLost(); }

  /** From the beginning: what was gathered is of another view, or another scene. */
  restart() { if (!this.held) for (const f of this.films.values()) { f.turns = 0; f.tile = 0; } }

  private buffer(w: number, h: number, n: number, format?: number): Buffer {
    const gl = this.gl, fb = gl.createFramebuffer()!, tex: WebGLTexture[] = [];
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    for (let i = 0; i < n; i++) {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      // Sums of many samples need the finer numbers; what is smoothed does not.
      gl.texStorage2D(gl.TEXTURE_2D, 1, format ?? (n > 1 ? gl.RGBA32F : gl.RGBA16F), w, h);
      this.quality(gl.NEAREST);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0);
      tex.push(t);
    }
    gl.drawBuffers(tex.map((_, i) => gl.COLOR_ATTACHMENT0 + i));
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { fb, tex };
  }
  private film(name: string, w: number, h: number): Film {
    const had = this.films.get(name);
    if (had?.w === w && had.h === h) return had;
    if (had) this.drop(had);
    const f: Film = { w, h, one: this.buffer(w, h, 1, this.gl.RGBA32UI), a: this.buffer(w, h, 3), b: this.buffer(w, h, 3), s: this.buffer(w, h, 1), t: this.buffer(w, h, 1), turns: 0, tile: 0 };
    this.films.set(name, f);
    return f;
  }
  private drop(f: Film) { for (const b of [f.one, f.a, f.b, f.s, f.t]) { this.gl.deleteFramebuffer(b.fb); b.tex.forEach((t) => this.gl.deleteTexture(t)); } }
  /** Lets go of a film that is not needed for now. */
  forget(name: string) { const f = this.films.get(name); if (f) { this.drop(f); this.films.delete(name); } }

  private use(prog: Program, units: Record<string, WebGLTexture | null>) {
    const gl = this.gl;
    gl.useProgram(prog.p);
    Object.entries(units).forEach(([name, tex], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(name === 'pictures' ? gl.TEXTURE_2D_ARRAY : gl.TEXTURE_2D, tex); gl.uniform1i(prog.u(name), i); });
  }

  /** Whether the card is done with what it was given; how long that took decides how much it is given next. */
  private done(): boolean {
    const gl = this.gl;
    if (!this.fence) return true;
    const s = gl.clientWaitSync(this.fence, gl.SYNC_FLUSH_COMMANDS_BIT, 0);
    if (s === gl.TIMEOUT_EXPIRED) return false;
    gl.deleteSync(this.fence);
    this.fence = null;
    const took = performance.now() - this.sent;
    // With a showing in between, the time says what that costs, not the tile.
    if (this.shown) { this.shown = false; this.showing = took; return true; }
    this.piece = Math.round(Math.min(4e6, Math.max(32 * 32, this.piece * Math.min(2, Math.max(0.25, BUDGET / Math.max(1, took))))));
    return true;
  }

  /**
   * Draws the next tiles of a film `w` × `h`, if the card is free, and says how many samples each pixel has. Call it
   * once a frame. The film's first sample stands on the canvas only when `show` is called.
   */
  step(name: string, w: number, h: number, most: number): number {
    const f = this.film(name, w, h);
    if (!this.ready || f.turns >= most || !this.done()) return f.turns;
    const gl = this.gl, p = this.programs!.trace!, e = this.eye, c = this.counts;
    if (!this.pictures) this.setPictures([]);
    const d = (k: string) => this.data.get(k) ?? null;
    if (!d('lights')) this.setLights(new Float32Array(16), 0);
    this.use(p, { boxes: d('boxes'), copies: d('copies'), places: d('places'), shading: d('shading'), mats: d('mats'), lights: d('lights'), glows: d('glows'), sky: d('sky'), skyPick: d('skyPick'), pictures: this.pictures });
    for (const k of ['eye', 'right', 'up', 'look'] as const) gl.uniform3fv(p.u(k), e[k]);
    gl.uniform3fv(p.u('backdrop'), this.sky.backdrop);
    gl.uniform2f(p.u('size'), w, h);
    for (const [k, v] of [['slope', e.slope], ['open', e.open], ['focus', e.focus], ['eps', c.eps], ['glow', c.glow], ['mist', this.sky.mist]] as const) gl.uniform1f(p.u(k), v);
    for (const [k, v] of [['turn', f.turns], ['lightCount', c.lights], ['glowCount', c.glows], ['skyKind', this.sky.kind], ['bounces', this.bounces], ['triangles', c.triangles]] as const) gl.uniform1i(p.u(k), v);
    gl.uniform1i(p.u('alone'), this.alone ? 1 : 0);
    gl.bindVertexArray(this.none);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.one.fb);
    gl.viewport(0, 0, w, h);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.SCISSOR_TEST);
    // Rows of the picture, as many as the card can do in its time.
    const rows = Math.max(1, Math.min(h - f.tile, Math.round(this.piece / w)));
    gl.scissor(0, f.tile, w, rows);
    this.sent = performance.now();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    const add = this.programs!.add;
    this.use(add, { made: f.one.tex[0]!, was0: f.a.tex[0]!, was1: f.a.tex[1]!, was2: f.a.tex[2]! });
    gl.uniform1i(add.u('turn'), f.turns);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.b.fb);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
    this.fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    f.tile += rows;
    if (f.tile >= h) { f.tile = 0; f.turns++; [f.a, f.b] = [f.b, f.a]; }
    return f.turns;
  }

  /** Shows what a film has gathered so far, smoothed, on the canvas (`w` × `h`: the canvas's size, the film's own when left out). */
  show(name: string, w?: number, h?: number) {
    const f = this.films.get(name), gl = this.gl;
    if (!f?.turns || !this.programs) return;
    const { ready, smooth, show } = this.programs, W = w ?? f.w, H = h ?? f.h;
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    gl.bindVertexArray(this.none);
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.SCISSOR_TEST);
    const draw = (to: WebGLFramebuffer | null, x: number, y: number) => { gl.bindFramebuffer(gl.FRAMEBUFFER, to); gl.viewport(0, 0, x, y); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    this.use(ready, { was0: f.a.tex[0]!, was1: f.a.tex[1]! });
    gl.uniform1f(ready.u('n'), f.turns);
    draw(f.s.fb, f.w, f.h);
    for (let i = 0; i < 5; i++) {
      this.use(smooth, { from: f.s.tex[0]!, was1: f.a.tex[1]!, was2: f.a.tex[2]! });
      gl.uniform1f(smooth.u('n'), f.turns); gl.uniform1f(smooth.u('reach'), 3.2); gl.uniform1i(smooth.u('gap'), 1 << i);
      draw(f.t.fb, f.w, f.h);
      [f.s, f.t] = [f.t, f.s];
    }
    this.use(show, { from: f.s.tex[0]!, was1: f.a.tex[1]!, was2: f.a.tex[2]! });
    // A rough, small film is shown larger, without steps.
    const fine = gl.getExtension('OES_texture_float_linear') !== null;
    gl.activeTexture(gl.TEXTURE0); this.quality(gl.LINEAR);
    if (fine) { gl.activeTexture(gl.TEXTURE1); this.quality(gl.LINEAR); }
    gl.uniform1f(show.u('n'), f.turns); gl.uniform1f(show.u('exposure'), this.eye.exposure); gl.uniform1i(show.u('alone'), this.alone ? 1 : 0); gl.uniform2f(show.u('size'), W, H);
    const e = this.eye, r = this.alone ? null : this.falls;
    gl.uniform4fv(show.u('falls'), r ? [r.numbers[0], r.numbers[1], r.numbers[2], e.eye[2]] : [0, 0, 0, 0]);
    if (r) { gl.uniform3fv(show.u('white'), r.light); gl.uniform3fv(show.u('right'), e.right); gl.uniform3fv(show.u('up'), e.up); gl.uniform3fv(show.u('look'), e.look); gl.uniform1f(show.u('slope'), e.slope); gl.uniform1f(show.u('fine'), (2 * e.slope) / H); }
    draw(null, W, H);
    this.shown = this.fence !== null;
  }

  /**
   * What stands in each pixel of a film, from the top row down: how much of it is covered (0 to 1) and how far off what
   * covers it is, in metres (0 where nothing does).
   */
  standing(name: string): { cover: Float32Array; far: Float32Array } | null {
    const f = this.films.get(name), gl = this.gl;
    if (!f?.turns) return null;
    const row = new Float32Array(f.w * 4), cover = new Float32Array(f.w * f.h), far = new Float32Array(f.w * f.h);
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.a.fb);
    for (const [n, to] of [[1, cover], [2, far]] as const) {
      gl.readBuffer(gl.COLOR_ATTACHMENT0 + n);
      for (let y = 0; y < f.h; y++) { gl.readPixels(0, f.h - 1 - y, f.w, 1, gl.RGBA, gl.FLOAT, row); for (let x = 0; x < f.w; x++) { const i = y * f.w + x; to[i] = n === 1 ? row[x * 4 + 3]! / f.turns : cover[i]! > 0 ? row[x * 4 + 3]! / f.turns / cover[i]! : 0; } }
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, null);
    return { cover, far };
  }

  dispose() {
    const gl = this.gl;
    if (this.fence) gl.deleteSync(this.fence);
    for (const f of this.films.values()) this.drop(f);
    for (const t of this.data.values()) gl.deleteTexture(t);
    if (this.pictures) gl.deleteTexture(this.pictures);
    for (const x of [...Object.values(this.programs ?? {}), ...Object.values(this.parts ?? {}), this.trace]) if (x) gl.deleteProgram(x.p);
    gl.deleteVertexArray(this.none);
    this.films.clear(); this.data.clear(); this.programs = null; this.parts = null; this.trace = null;
    // A window has room for a few drawing contexts only: this one is given back at once.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
let warmed = false;
/**
 * Prepares the Rendered look's programs beside the window before they are asked for: the first time on a computer that
 * takes some seconds, and after it they are kept (by the browser, on disk). Once a run, and only where it can be done
 * without holding the window up.
 */
export function warmTracer(): void {
  if (warmed) return;
  warmed = true;
  const gl = document.createElement('canvas').getContext('webgl2'), beside = !!gl?.getExtension('KHR_parallel_shader_compile');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  if (!beside) return;
  let tracer: SceneTracer;
  try { tracer = new SceneTracer(document.createElement('canvas')); tracer.expect(new Float32Array(0), false); } catch { return; }
  const look = () => {
    let done = true;
    try { done = tracer.lost || tracer.ready; } catch { /* Said when the look is chosen. */ }
    if (done) tracer.dispose(); else window.setTimeout(look, 250);
  };
  window.setTimeout(look, 250);
}

/** What the card is given at a time should take it about this long, in ms. */
const BUDGET = 24;

/**
 * For picking a place in the sky as often as it is bright: four numbers a place, the chance to stay on it, the place to
 * go to otherwise, and how likely a direction in it is, by angle (Vose's alias method).
 */
export function pickTable(sky: Float32Array): Float32Array {
  const [w, h] = SKY, n = w * h, weight = new Float64Array(n), out = new Float32Array(n * 4);
  let all = 0;
  for (let y = 0; y < h; y++) { const s = Math.sin(((y + 0.5) / h) * Math.PI); for (let x = 0; x < w; x++) { const i = y * w + x, v = (0.2126 * sky[i * 4]! + 0.7152 * sky[i * 4 + 1]! + 0.0722 * sky[i * 4 + 2]!) * s; weight[i] = v; all += v; } }
  if (!all) return out;
  const small: number[] = [], large: number[] = [], q = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    q[i] = (weight[i]! * n) / all;
    const s = Math.max(1e-6, Math.sin(((Math.floor(i / w) + 0.5) / h) * Math.PI));
    out[i * 4] = 1; out[i * 4 + 1] = i; out[i * 4 + 2] = q[i]! / (2 * Math.PI * Math.PI * s);
    (q[i]! < 1 ? small : large).push(i);
  }
  while (small.length && large.length) { const a = small.pop()!, b = large[large.length - 1]!; out[a * 4] = q[a]!; out[a * 4 + 1] = b; q[b]! -= 1 - q[a]!; if (q[b]! < 1) { large.pop(); small.push(b); } }
  return out;
}
