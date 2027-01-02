/**
 * 3D's 3D view: its own small WebGL renderer, as Model's (cad-view.ts, whose camera it shares). Two looks, as
 * Blender's: Solid, a studio light that shows the shapes plainly; and Lit, the scene's own lights on its materials
 * (metal and roughness, in the GGX model glTF uses), with the world's light all round. Chosen objects get an orange
 * edge drawn round them; lights and cameras are drawn as lines. The floor grid is in metres.
 */
import { personKey } from './scene-people';
import { mistOf } from './scene-places';
import { FALLING_GLSL, LAYERS, layerAt } from './scene-falling';
import { fallsNumbers, lightAround, lightOnFalls, sunThrough } from './scene-weather';
import { SKY, skyPicture, sunOf } from './scene-trace';
import { solidsVersion } from './scene-solids';
import { STRAND_GLSL } from './scene-strand';
import { surfaceGlsl, surfaceNumber, surfacePlace } from './scene-surface';
import { cellsOf, reachOf, seen, simpler } from './scene-copies';
import { FOV, eyeOf, linear, program, rayAt, times, viewProj, type Camera } from '../cad/cad-view';
import { DEFAULT_MATERIAL, IN_METRES, apply, comesLater, lightSize, lookOf, matrixOf, withUvs, type Copies, type Geometry, type Mat4, type SceneDoc, type SceneObject, type Vec3 } from './scene-format';

/** Rendered (scene-trace.ts) follows the light itself: this view then draws only the lines and edges over it. */
export type Look = 'solid' | 'lit' | 'rendered';
/** Most lights the Lit look adds up; any more are left out. */
export const MAX_LIGHTS = 8;
/** Half the width of a spot light's cone, in degrees (Blender's 45° spot). */
const SPOT_HALF = 22.5;

export const hex = (c: string): Vec3 => [parseInt(c.slice(1, 3), 16) / 255, parseInt(c.slice(3, 5), 16) / 255, parseInt(c.slice(5, 7), 16) / 255];
export { linear };

/** The shape of a Scene picture: 16:9, as Blender's 1920 × 1080. */
export const PICTURE: [number, number] = [1920, 1080];

/**
 * Looking through a camera in a view `w` × `h`: the picture's frame, as big as fits and centred, and the view's height
 * in radians so the frame shows what the lens takes in (its width on a 36 mm wide sensor, as Blender's).
 */
export function cameraFrame(lens: number, w: number, h: number): { fov: number; frame: { x: number; y: number; w: number; h: number } } {
  const half = Math.atan(18 / Math.max(1, lens));
  const fw = Math.min(w, (h * PICTURE[0]) / PICTURE[1]), fh = (fw * PICTURE[1]) / PICTURE[0];
  return { fov: 2 * Math.atan((Math.tan(half) * h) / Math.max(1, fw)), frame: { x: (w - fw) / 2, y: (h - fh) / 2, w: fw, h: fh } };
}

/** The view through a camera object: from where it stands, the way it looks; `dist` is how far off the view turns about, once it is turned. */
export function throughCamera(o: SceneObject, dist = 10): Camera {
  const d = lookOf(o);
  return { yaw: Math.atan2(-d[1], -d[0]), pitch: Math.asin(Math.max(-1, Math.min(1, -d[2]))), dist, target: [o.at[0] + d[0] * dist, o.at[1] + d[1] * dist, o.at[2] + d[2] * dist] };
}

/** Where a copy stands, its turn and its place and size, before the object's own place; of what stands once, no turn, no place and size 1. */
const COPY_VS = `attribute vec4 cturn; attribute vec4 cat;
vec3 turned(vec3 v) { return v + 2.0 * cross(cturn.xyz, cross(cturn.xyz, v) + cturn.w * v); }
vec3 stood(vec3 v) { return turned(v) * cat.w + cat.xyz; }`;
const OBJECT_VS = `${COPY_VS}
attribute vec3 p; attribute vec3 n; attribute vec2 uv; attribute vec3 rest; uniform float bent; uniform mat4 vp; uniform mat4 model; uniform mat3 nm; varying vec3 wq; varying vec3 wp; varying vec3 wn; varying vec2 vuv; varying float light;
void main() { vec4 w = model * vec4(stood(p), 1.0); wp = w.xyz; wq = bent > 1.5 ? nm * rest : bent > 0.5 ? (model * vec4(rest, 1.0)).xyz : wp; light = min(1.0, length(n)); wn = nm * turned(n); vuv = uv; gl_Position = vp * w; }`;

const OBJECT_FS = (kind: number) => `#extension GL_OES_standard_derivatives : enable
precision highp float;
varying vec3 wq; uniform float bent; varying vec3 wp; varying vec3 wn; varying vec2 vuv; varying float light;
uniform sampler2D bumps; uniform sampler2D shine; uniform float bumped; uniform float shined;
uniform sampler2D tex; uniform float textured; uniform float cut; uniform float strand; uniform float faint; uniform float again;
uniform vec3 eye; uniform vec3 tint; uniform float metal; uniform float rough; uniform float emit; uniform float solid; uniform float glass;
uniform vec3 sky; uniform int count; uniform float mist; uniform float soft; uniform sampler2D air; uniform float day;
uniform vec3 other; uniform int skind; uniform vec3 sbig; uniform vec4 srow[3];
uniform vec4 lpos[${MAX_LIGHTS}]; uniform vec3 lcol[${MAX_LIGHTS}]; uniform vec4 ldir[${MAX_LIGHTS}];
const float PI = 3.14159265;
vec3 tone(vec3 c) { c = c / (1.0 + c); return pow(c, vec3(1.0 / 2.2)); }
float ggx(float nh, float a) { float a2 = a * a; float d = nh * nh * (a2 - 1.0) + 1.0; return a2 / (PI * d * d); }
float p5(float x) { float y = x * x; return y * y * x; }
${STRAND_GLSL}float smith(float nv, float nl, float a) { float k = (a + 1.0) * (a + 1.0) / 8.0; return (nv / (nv * (1.0 - k) + k)) * (nl / (nl * (1.0 - k) + k)); }
${kind ? surfaceGlsl([kind]) : ''}
void main() {
  // A picture's colors are sRGB: made linear, then tinted by the material's color.
  vec4 shown = texture2D(tex, vuv);
  float there = 1.0;
  if (strand > 0.5 && textured > 0.5) {
    // Hair is finer than a pixel: how much of it is here is how much of the pixel it covers, by chance where that can't be shown.
    there = clamp(shown.a * (faint > 0.5 ? 1.6 : 1.35), 0.0, 1.0); float chance = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)) + gl_FragCoord.z * 977.0) + again * 0.61803399);
    if (faint > 0.5) { there += (chance - 0.5) * 0.6 * min(1.0, there * 3.0); if (there < 0.06) discard; } else if (there < 0.1 + 0.8 * chance) discard;
    shown.rgb = clamp(shown.rgb / max(shown.a, 0.05), 0.0, 1.0);
  } else if (cut > 0.5 && textured > 0.5 && shown.a < 0.5) discard;
  vec3 base = textured > 0.5 ? tint * pow(shown.rgb, vec3(2.2)) : tint;
  vec3 n = normalize(wn);
  vec3 v = normalize(eye - wp);
  // Smooth shading may lean a normal a little away from the eye near an outline: it is brought back to the edge. Further, it is the inside.
  float lean = dot(n, v);
  if (lean < -0.2) n = -n; else if (lean < 0.02) n = normalize(n - v * (lean - 0.02));
  float rough_ = rough, metal_ = metal;
#ifdef SURFACED
  {
    vec3 r0 = srow[0].xyz, r1 = srow[1].xyz, r2 = srow[2].xyz, face = normalize(cross(dFdx(wp), dFdy(wp))), up_ = vec3(0.0);
    vec3 q = vec3(dot(r0, wq) + srow[0].w, dot(r1, wq) + srow[1].w, dot(r2, wq) + srow[2].w) / sbig.x;
    // Bent or hung: the pattern lies as it did before, turned along with this bit of the surface.
    if (bent > 0.5) {
      vec3 t = normalize(dFdx(wp)), b = cross(face, t), nq = normalize(cross(dFdx(wq), dFdy(wq))), tq = normalize(dFdx(wq)), bq = cross(nq, tq);
      r0 = t * dot(tq, r0) + b * dot(bq, r0) + face * dot(nq, r0); r1 = t * dot(tq, r1) + b * dot(bq, r1) + face * dot(nq, r1); r2 = t * dot(tq, r2) + b * dot(bq, r2) + face * dot(nq, r2);
    }
    vec3 g = vec3(dot(r0, face), dot(r1, face), dot(r2, face)), ln = vec3(dot(r0, n), dot(r1, n), dot(r2, n));
    s_round = sbig.z; float reach = length(fwidth(q)) * 0.6; vec3 plain = base; surface(skind, q, g, other, base, rough_, metal_, up_.x);
    // Far off, one pixel sees much of it: four places in the pixel are taken together, so it does not shimmer.
    if (reach > 0.06) {
      vec3 dx = dFdx(q) * 0.3, dy = dFdy(q) * 0.3, more; float r_, m_, h_;
      for (int i = 0; i < 4; i++) {
        vec3 by = i == 0 ? dx + dy * 0.4 : i == 1 ? -dx - dy * 0.4 : i == 2 ? dy - dx * 0.4 : dx * 0.4 - dy;
        more = plain; r_ = rough; m_ = metal; surface(skind, q + by, g, other, more, r_, m_, h_); base += more;
      }
      base /= 5.0;
    }
    ln = s_felt(skind, q, g, ln, sbig.y * (1.0 - smoothstep(0.1, 0.6, reach)), reach); n = normalize(r0 * ln.x + r1 * ln.y + r2 * ln.z);
  }
#endif
  if (shined > 0.5) { vec3 q = texture2D(shine, vuv).rgb; rough_ = clamp(rough * q.g, 0.0, 1.0); metal_ = metal * q.b; }
  if (bumped > 0.5) {
    // Which way its picture lies here: along u and up it, from how both change over this bit of the screen.
    vec3 dx = dFdx(wp), dy = dFdy(wp), q = texture2D(bumps, vuv).xyz * 2.0 - 1.0; vec2 ux = dFdx(vuv), uy = dFdy(vuv); float det = ux.x * uy.y - uy.x * ux.y;
    if (abs(det) > 1e-14) {
      vec3 tu = (dx * uy.y - dy * ux.y) / det, tv = (dy * ux.x - dx * uy.x) / det;
      tu = normalize(tu - dot(tu, n) * n); tv = normalize(tv - dot(tv, n) * n); n = normalize(tu * q.x - tv * q.y + n * max(q.z, 0.05));
    }
  }
  if (solid > 0.5) {
    float key = max(dot(n, normalize(vec3(0.45, -0.6, 0.75))), 0.0);
    float fill = max(dot(n, normalize(vec3(-0.6, 0.5, 0.25))), 0.0);
    float head = abs(dot(n, v));
    gl_FragColor = vec4(pow(base, vec3(1.0 / 2.2)) * (0.3 + 0.5 * key + 0.16 * fill + 0.16 * head) * light, 1.0);
    return;
  }
  float a = max(0.03, rough_ * rough_);
  vec3 f0 = mix(vec3(0.04), base, metal_);
  vec3 diffuse = base * (1.0 - metal_);
  float nv = max(dot(n, v), 0.001);
  vec3 sum = vec3(0.0), along = vec3(0.0);
  if (strand > 0.5) { vec3 dx = dFdx(wp), dy = dFdy(wp); vec2 ux = dFdx(vuv), uy = dFdy(vuv); vec3 w = (dy * ux.x - dx * uy.x) * (ux.x * uy.y - uy.x * ux.y < 0.0 ? -1.0 : 1.0); if (dot(w, w) > 0.0) along = normalize(w); }
  if (bent > 1.5) along = normalize(wq);
  // No two hairs of a lock shine at quite the same place.
  if (strand > 0.5 && textured > 0.5 && dot(along, along) > 0.5) along = normalize(along + n * (shown.r - 0.75) * 0.7);
  bool hair = dot(along, along) > 0.5;
  for (int i = 0; i < ${MAX_LIGHTS}; i++) {
    if (i >= count) break;
    vec3 l; float fall = 1.0;
    if (lpos[i].w < 0.5) { l = -ldir[i].xyz; }
    else {
      vec3 to = lpos[i].xyz - wp; float d2 = max(dot(to, to), 0.0001);
      l = to / sqrt(d2); fall = 1.0 / d2;
      if (lpos[i].w > 2.5) fall *= max(dot(-l, ldir[i].xyz), 0.0);
      else if (lpos[i].w > 1.5) { float c = dot(-l, ldir[i].xyz); fall *= smoothstep(ldir[i].w, ldir[i].w + 0.05, c); }
    }
    // Light that goes in comes out round the edge of the shade, as red as what it goes through.
    float bare = dot(n, l), nl = max(bare, 0.0);
    // No shadows here: hair on the far side of a head is in the head's own.
    if (hair) { vec3 w = normalize(v - along * dot(along, v) + 0.0001); sum += (min(strandOf(along, base, a, v, l), base * 1.5 + 0.05) * light * light + base * (0.25 * dot(w, l) + 0.35) / PI * 2.0) * lcol[i] * fall * smoothstep(-0.45, 0.55, bare); continue; }
    if (soft > 0.0) { vec3 w = soft * 0.4 * pow(base / max(max(base.r, max(base.g, base.b)), 0.0001), vec3(1.4)); sum += diffuse / PI * 0.96 * lcol[i] * fall * (max((bare + w) / (1.0 + w), 0.0) - nl); }
    if (nl <= 0.0) continue;
    vec3 h = normalize(l + v);
    float nh = max(dot(n, h), 0.0);
    vec3 f = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
    vec3 spec = f * ggx(nh, a) * smith(nv, nl, a) / (4.0 * nv * nl + 0.001);
    sum += (diffuse / PI * (1.0 - f) + spec) * lcol[i] * fall * nl;
  }
  // The world's light all round: from above more than below, and a sky for shiny things to show.
  vec3 r = reflect(-v, n);
  float up = n.z * 0.5 + 0.5;
  // A soft studio sky is added to what shiny things show, so metal reads as metal even in a dark world.
  vec3 around = (sky + 0.03) * mix(0.35, 1.0, up);
  vec3 seen = (sky + 0.22) * mix(0.15, 1.3, smoothstep(-0.4, 0.6, r.z));
  vec3 fr = f0 + (max(vec3(1.0 - rough_), f0) - f0) * pow(1.0 - nv, 5.0);
  if (hair) { float s_ = dot(along, v); sum += base * around * 0.75 + (seen * (0.03 + 0.25 * base)) * sqrt(max(0.0, 1.0 - s_ * s_)) * 0.4 * up; }
  else sum += diffuse * around + seen * fr * (1.0 - rough_ * 0.7);
  sum += base * emit;
  if (mist > 0.0) {
    // In front of a day's sky the mist has the light of the sky's edge, that way.
    vec3 far = sky, to = wp - eye;
    if (day > 0.5) { vec3 t = min(texture2D(air, vec2(atan(to.y, to.x) / (2.0 * PI), 0.49)).rgb, 0.98); t = pow(t, vec3(2.2)); far = t / (1.0 - t); }
    sum = mix(far, sum, exp(-mist * length(to)));
  }
  // Glass lets what is behind it through, less at its edges, where it shines.
  gl_FragColor = vec4(tone(sum) * light, faint > 0.5 ? clamp(there, 0.0, 1.0) : mix(1.0, 0.22 + 0.6 * pow(1.0 - nv, 2.0), glass));
}`;

// A day's sky behind everything, and rain and snow in front of what is further off: over the whole picture, `far` off.
const ALL_VS = `attribute vec3 p; uniform float far; uniform vec3 look; uniform vec3 right; uniform vec3 up; varying vec3 way; void main() { way = look + right * p.x + up * p.y; gl_Position = vec4(p.xy, far, 1.0); }`;
const AIR_FS = `precision highp float; varying vec3 way; uniform sampler2D air;
void main() { vec3 d = normalize(way); gl_FragColor = vec4(texture2D(air, vec2(atan(d.y, d.x) / 6.2831853, acos(clamp(d.z, -1.0, 1.0)) / 3.14159265)).rgb, 1.0); }`;
const FALLS_FS = `precision highp float; varying vec3 way; uniform float layer; uniform vec3 white; ${FALLING_GLSL}
void main() { gl_FragColor = vec4(white, falling(normalize(way), layer)); }`;
// The edge round a chosen object: drawn fattened a few pixels, only where the object itself is not.
const EDGE_VS = `${COPY_VS}
attribute vec3 p; attribute vec3 n; uniform mat4 vp; uniform mat4 model; uniform mat3 nm; uniform vec2 px;
void main() {
  vec4 c = vp * (model * vec4(stood(p), 1.0));
  vec4 cn = vp * vec4(nm * turned(n), 0.0);
  vec2 d = cn.xy; float l = length(d);
  if (l > 0.00001) c.xy += d / l * px * c.w;
  gl_Position = c;
}`;
const LINE_VS = `attribute vec3 p; uniform mat4 vp; void main() { gl_Position = vp * vec4(p, 1.0); }`;
const FLAT_FS = `precision mediump float; uniform vec4 c; void main() { gl_FragColor = c; }`;
// Edit mode's corners, edges and chosen faces: drawn a hair nearer the eye than the surface they lie on.
const OVER_VS = `attribute vec3 p; uniform mat4 vp; uniform float size;
void main() { vec4 c = vp * vec4(p, 1.0); c.z -= 0.0002 * c.w; gl_Position = c; gl_PointSize = size; }`;

/** What Edit mode draws over the mesh being edited, in the world (x y z …). */
export interface EditOverlay {
  /** Every edge, two corners at a time, and the chosen ones. */
  edges: Float32Array;
  chosenEdges: Float32Array;
  /** Corners, drawn as dots in Corners only, and the chosen ones. */
  points: Float32Array;
  chosenPoints: Float32Array;
  /** The chosen faces' triangles. */
  faces: Float32Array;
}

/** Normals for the edge pass: corners at the same place share one, so a cube's edge has no gaps at its corners. */
export function weldedNormals(g: Geometry): Float32Array {
  const key = (i: number) => `${Math.round(g.positions[i * 3]! * 1e4)},${Math.round(g.positions[i * 3 + 1]! * 1e4)},${Math.round(g.positions[i * 3 + 2]! * 1e4)}`;
  const sums = new Map<string, Vec3>();
  for (let i = 0; i < g.positions.length / 3; i++) {
    const k = key(i);
    const s = sums.get(k) ?? [0, 0, 0];
    s[0] += g.normals[i * 3]!; s[1] += g.normals[i * 3 + 1]!; s[2] += g.normals[i * 3 + 2]!;
    sums.set(k, s);
  }
  const out = new Float32Array(g.normals.length);
  for (let i = 0; i < g.positions.length / 3; i++) {
    const s = sums.get(key(i))!;
    const l = Math.hypot(...s) || 1;
    out.set([s[0] / l, s[1] / l, s[2] / l], i * 3);
  }
  return out;
}

/** The normal matrix: the inverse transpose of the model matrix's turn and scale, so scaled shapes still shade right. */
function normalMatrix(m: Float32Array): Float32Array {
  const a = m[0]!, b = m[1]!, c = m[2]!, d = m[4]!, e = m[5]!, f = m[6]!, g = m[8]!, h = m[9]!, i = m[10]!;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C || 1e-9;
  // (M⁻¹)ᵀ, column-major.
  return new Float32Array([
    A / det, B / det, C / det,
    -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
    (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det,
  ]);
}

/** Lines of the floor every metre out to `reach`, heavier every ten; and the x and y axes. */
function floorLines(reach: number): { minor: Float32Array; major: Float32Array; x: Float32Array; y: Float32Array } {
  const minor: number[] = [], major: number[] = [];
  for (let v = -reach; v <= reach; v += 1) {
    if (v === 0) continue;
    (v % 10 === 0 ? major : minor).push(v, -reach, 0, v, reach, 0, -reach, v, 0, reach, v, 0);
  }
  return { minor: new Float32Array(minor), major: new Float32Array(major), x: new Float32Array([-reach, 0, 0, reach, 0, 0]), y: new Float32Array([0, -reach, 0, 0, reach, 0]) };
}

/** Lines that show a light or a camera where it stands (in the world). */
export function gizmoLines(o: SceneObject): number[] {
  const m = matrixOf({ at: o.at, turn: o.turn, scale: [1, 1, 1] });
  const out: number[] = [];
  const seg = (a: Vec3, b: Vec3) => { out.push(...apply(m, a), ...apply(m, b)); };
  if (o.kind === 'camera') {
    // A pyramid from the eye to a picture frame one unit ahead, and a triangle on top that says which way is up.
    const w = 0.5, h = 0.28, z = -1;
    const c: Vec3[] = [[-w, -h, z], [w, -h, z], [w, h, z], [-w, h, z]];
    for (let i = 0; i < 4; i++) { seg([0, 0, 0], c[i]!); seg(c[i]!, c[(i + 1) % 4]!); }
    seg([-w * 0.5, h * 1.15, z], [w * 0.5, h * 1.15, z]); seg([-w * 0.5, h * 1.15, z], [0, h * 1.8, z]); seg([w * 0.5, h * 1.15, z], [0, h * 1.8, z]);
    return out;
  }
  if (o.kind === 'light' && o.light?.type === 'area') {
    // Its bright side as it is, crossed, and a line the way it shines.
    const w = (lightSize(o.light) / 2) * Math.abs(o.scale[0]), h = (lightSize(o.light) / 2) * Math.abs(o.scale[1]), c: Vec3[] = [[-w, -h, 0], [w, -h, 0], [w, h, 0], [-w, h, 0]];
    for (let i = 0; i < 4; i++) seg(c[i]!, c[(i + 1) % 4]!);
    seg(c[0]!, c[2]!); seg(c[1]!, c[3]!); seg([0, 0, 0], [0, 0, -Math.max(0.5, Math.max(w, h))]);
    return out;
  }
  if (o.kind === 'light') {
    const r = 0.18;
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2, b = ((i + 1) / 16) * Math.PI * 2;
      seg([r * Math.cos(a), r * Math.sin(a), 0], [r * Math.cos(b), r * Math.sin(b), 0]);
      seg([r * Math.cos(a), 0, r * Math.sin(a)], [r * Math.cos(b), 0, r * Math.sin(b)]);
    }
    if (o.light?.type === 'sun') { seg([0, 0, -r], [0, 0, -3]); for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; seg([r * 1.4 * Math.cos(a), r * 1.4 * Math.sin(a), 0], [r * 2.4 * Math.cos(a), r * 2.4 * Math.sin(a), 0]); } }
    if (o.light?.type === 'spot') { for (let i = 0; i < 4; i++) { const a = (i / 4) * Math.PI * 2; seg([0, 0, 0], [Math.cos(a) * 0.8, Math.sin(a) * 0.8, -2]); } }
    return out;
  }
  return out;
}

const lookingAlong = (cam: Camera): Vec3 => rayAt(cam, 1, 0, 0, FOV).d;
interface Upload { vbo: WebGLBuffer; /** Where its corners were before it was bent, for its pattern. */ rest?: WebGLBuffer; ebo: WebGLBuffer; /** Made when it is first chosen. */ edge: WebGLBuffer | null; count: number; /** How far it goes from its own middle, worked out for what stands in many places. */ reach?: number }
/** The copies of one shape, or of a tree's trunk and crown, that are in view, as they were last sent to the card. */
interface Crowd { b: WebGLBuffer; counts: number[]; key: string }
/**
 * One key per shape of geometry, so objects of the same kind share their buffers. A mesh's key is its id and a sum of
 * its numbers: the scene is read again from its text after every change, so the arrays themselves are new each time.
 */
export function geometryKey(o: SceneObject): string {
  // A join, a cut or letters are worked out in its own time: until its answer is in, what was drawn is asked for again.
  const solid = comesLater(o) ? `|${o.id}|${solidsVersion()}` : '';
  const mods = o.modifiers?.some((m) => m.on !== false) ? `|${JSON.stringify(o.modifiers.filter((m) => m.on !== false))}${o.modifiers.some((m) => m.on !== false && IN_METRES.has(m.type)) ? o.scale.join() : ''}` : '';
  // A made material lies on it at its real size.
  const laid = o.material?.made ? `|laid ${o.material.made.metres} ${o.scale.join()}` : '';
  return plainKey(o) + mods + solid + laid;
}
function plainKey(o: SceneObject): string {
  if (o.kind === 'mesh' && o.mesh) {
    if (o.mesh.key) return `hair:${o.id}:${o.mesh.key}`;
    let sum = meshSums.get(o.mesh);
    if (sum === undefined) {
      // FNV-1a over every number, worked out once for each mesh read.
      let h = 0x811c9dc5;
      for (const list of [o.mesh.positions, o.mesh.indices, o.mesh.dark ?? []]) for (const v of list) { h ^= Math.round(v * 1e4) | 0; h = Math.imul(h, 0x01000193); }
      sum = `${o.mesh.positions.length}:${o.mesh.indices.length}:${(h >>> 0).toString(36)}`;
      meshSums.set(o.mesh, sum);
    }
    return `mesh:${o.id}:${sum}${o.smooth ? 's' : 'f'}`;
  }
  if (o.person) return `person:${o.person.part}:${personKey(o.person.who)}`;
  return `${o.kind}${o.smooth ? 's' : 'f'}${o.letters ? JSON.stringify(o.letters) : ''}${o.line ? JSON.stringify(o.line) : ''}`;
}
/** Whether a key is of one thing's own shape, which is gone for good once it changes; the plain kinds are few and come back. */
const itsOwn = (key: string): boolean => /^(mesh|hair|person|line)/.test(key) || key.includes('|');
const meshSums = new WeakMap<object, string>();

interface Shade { p: WebGLProgram; u: (name: string) => WebGLUniformLocation | null; ready: boolean }
export class SceneRenderer {
  private gl: WebGLRenderingContext;
  /** What shapes are drawn with, by their surface's number (0: a plain one): each is prepared when a scene first has it. */
  private shades = new Map<number, Shade>();
  private waiting = 0;
  private last: (() => void) | null = null;
  private edge: WebGLProgram;
  private line: WebGLProgram;
  private over: WebGLProgram;
  /** One triangle over the whole picture; the sky and what falls, prepared when a scene first has them. */
  private all: WebGLBuffer;
  private air: { p: WebGLProgram; tex: WebGLTexture; of: Float32Array | null } | null = null;
  private rain: WebGLProgram | null = null;
  private geo = new Map<string, Upload>();
  private crowds = new Map<string, Crowd>();
  private many: ANGLE_instanced_arrays | null;
  private textures = new Map<string, { image: TexImageSource; tex: WebGLTexture }>();
  /** The pictures materials use, by their place among the scene's files, once they have loaded. */
  pictures: (ref: string) => TexImageSource | null = () => null;
  private lines = new Map<string, { b: WebGLBuffer; n: number }>();
  private reach = 0;
  look: Look = 'solid';
  /** Chosen objects, the active one last. */
  chosen: string[] = [];
  ink: Vec3 = [0.5, 0.5, 0.55];
  /** Leave out the floor, the lines of lights and cameras and the chosen edge: for a picture. */
  clean = false;
  /** The camera being looked through, whose own lines are left out. */
  looking: string | null = null;
  /** Edit mode's corners, edges and faces, over the mesh being edited. */
  overlay: EditOverlay | null = null;

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true, stencil: true, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL is not available');
    this.gl = gl;
    gl.getExtension('OES_element_index_uint');
    gl.getExtension('OES_standard_derivatives');
    gl.getExtension('KHR_parallel_shader_compile');
    this.many = gl.getExtension('ANGLE_instanced_arrays');
    this.shadeOf(0, true);
    this.edge = program(gl, EDGE_VS, FLAT_FS);
    this.line = program(gl, LINE_VS, FLAT_FS);
    this.over = program(gl, OVER_VS, FLAT_FS);
    this.all = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.all);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), gl.STATIC_DRAW);
    this.setReach(20);
  }

  /** What draws this surface. Until it is ready a shape is plain, and all is drawn again then; `wait` (for a picture) waits for it. */
  private shadeOf(kind: number, wait: boolean): Shade {
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile');
    let s = this.shades.get(kind);
    if (!s) {
      const p = program(gl, OBJECT_VS, OBJECT_FS(kind));
      s = { p, ready: false, u: (name) => this.place(p, name) };
      this.shades.set(kind, s);
    }
    s.ready ||= wait || !ext || gl.isContextLost() || !!gl.getProgramParameter(s.p, ext.COMPLETION_STATUS_KHR);
    if (s.ready) return s;
    this.waiting ||= window.setTimeout(() => this.drawWhenReady(), 60);
    return this.shades.get(0)!;
  }
  /** Asks whether what is being built is ready, and draws again only then: a picture drawn just to ask would hold up the building, and the app. */
  private drawWhenReady() {
    const gl = this.gl, ext = gl.getExtension('KHR_parallel_shader_compile');
    this.waiting = 0;
    if (!ext || gl.isContextLost() || [...this.shades.values()].some((s) => !s.ready && gl.getProgramParameter(s.p, ext.COMPLETION_STATUS_KHR))) this.last?.();
    else this.waiting = window.setTimeout(() => this.drawWhenReady(), 60);
  }
  /** Where a program keeps a setting or a corner's number: asked of it once, not for every object of every picture. */
  private places = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private slots = new Map<WebGLProgram, Map<string, number>>();
  private place(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let known = this.places.get(program);
    if (!known) this.places.set(program, known = new Map());
    if (!known.has(name)) known.set(name, this.gl.getUniformLocation(program, name));
    return known.get(name)!;
  }
  private slot(program: WebGLProgram, name: string): number {
    let known = this.slots.get(program);
    if (!known) this.slots.set(program, known = new Map());
    if (!known.has(name)) known.set(name, this.gl.getAttribLocation(program, name));
    return known.get(name)!;
  }

  private upload(key: string, g: Geometry): Upload {
    const gl = this.gl;
    const had = this.geo.get(key);
    if (had) return had;
    const uvs = withUvs(g).uvs!;
    const inter = new Float32Array((g.positions.length / 3) * 8);
    for (let i = 0; i < g.positions.length / 3; i++) inter.set([g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!, g.normals[i * 3]!, g.normals[i * 3 + 1]!, g.normals[i * 3 + 2]!, uvs[i * 2]!, uvs[i * 2 + 1]!], i * 8);
    const vbo = gl.createBuffer()!, ebo = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, vbo); gl.bufferData(gl.ARRAY_BUFFER, inter, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.indices, gl.STATIC_DRAW);
    const up: Upload = { vbo, ebo, edge: null, count: g.indices.length };
    if (g.rest) { up.rest = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, up.rest); gl.bufferData(gl.ARRAY_BUFFER, g.rest, gl.STATIC_DRAW); }
    this.geo.set(key, up);
    return up;
  }
  /** The buffer the line round a chosen object is drawn from. */
  private edgeOf(up: Upload, g: Geometry): WebGLBuffer {
    if (up.edge) return up.edge;
    const gl = this.gl, welded = weldedNormals(g), data = new Float32Array(g.positions.length * 2), edge = gl.createBuffer()!;
    for (let i = 0; i < g.positions.length / 3; i++) data.set([g.positions[i * 3]!, g.positions[i * 3 + 1]!, g.positions[i * 3 + 2]!, welded[i * 3]!, welded[i * 3 + 1]!, welded[i * 3 + 2]!], i * 6);
    gl.bindBuffer(gl.ARRAY_BUFFER, edge); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    up.edge = edge;
    return edge;
  }
  private free(u: Upload) { for (const b of [u.vbo, u.ebo, u.edge, u.rest]) if (b) this.gl.deleteBuffer(b); }
  /** Buffers of meshes no longer in the scene are let go. */
  private prune(doc: SceneDoc) {
    const keep = new Set(doc.objects.map(geometryKey));
    for (const [k, u] of this.geo) {
      // Its simpler shapes go with it.
      const key = k.replace(/~\d$/, '');
      if (itsOwn(key) && !keep.has(key)) { this.free(u); this.geo.delete(k); }
    }
    const crowds = new Set(doc.objects.flatMap((o) => (o.copies ? [o.copies.key] : [])));
    for (const [key, c] of this.crowds) if (!crowds.has(key)) { this.gl.deleteBuffer(c.b); this.crowds.delete(key); }
  }
  private putLines(name: string, data: Float32Array) {
    const gl = this.gl;
    const had = this.lines.get(name);
    const b = had?.b ?? gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    this.lines.set(name, { b, n: data.length / 3 });
  }
  private setReach(reach: number) {
    if (reach === this.reach) return;
    this.reach = reach;
    const f = floorLines(reach);
    this.putLines('minor', f.minor); this.putLines('major', f.major); this.putLines('ax', f.x); this.putLines('ay', f.y);
  }
  private drawLines(name: string, vp: Float32Array, rgba: [number, number, number, number]) {
    const gl = this.gl;
    const got = this.lines.get(name);
    if (!got?.n) return;
    gl.useProgram(this.line);
    gl.uniformMatrix4fv(this.place(this.line, 'vp'), false, vp);
    gl.uniform4fv(this.place(this.line, 'c'), rgba);
    gl.bindBuffer(gl.ARRAY_BUFFER, got.b);
    const p = this.slot(this.line, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(gl.LINES, 0, got.n);
    gl.disableVertexAttribArray(p);
  }
  /** Edit mode's pieces: `mode` is LINES, POINTS or TRIANGLES; `size` is a dot's width in pixels. */
  private drawOver(name: string, data: Float32Array, vp: Float32Array, rgba: [number, number, number, number], mode: number, size = 1) {
    const gl = this.gl;
    if (!data.length) return;
    this.putLines(name, data);
    const got = this.lines.get(name)!;
    gl.useProgram(this.over);
    gl.uniformMatrix4fv(this.place(this.over, 'vp'), false, vp);
    gl.uniform4fv(this.place(this.over, 'c'), rgba);
    gl.uniform1f(this.place(this.over, 'size'), size);
    gl.bindBuffer(gl.ARRAY_BUFFER, got.b);
    const p = this.slot(this.over, 'p');
    gl.enableVertexAttribArray(p);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 12, 0);
    gl.drawArrays(mode, 0, got.n);
    gl.disableVertexAttribArray(p);
  }
  /** `stride` 32 for the shading buffer (place, normal, uv), 24 for the edge one (place, normal). */
  private bindMesh(prog: WebGLProgram, buffer: WebGLBuffer, ebo: WebGLBuffer, stride = 24, was?: WebGLBuffer): () => void {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
    const p = this.slot(prog, 'p'), n = this.slot(prog, 'n'), uv = stride > 24 ? this.slot(prog, 'uv') : -1;
    gl.enableVertexAttribArray(p); gl.enableVertexAttribArray(n);
    gl.vertexAttribPointer(p, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(n, 3, gl.FLOAT, false, stride, 12);
    if (uv >= 0) { gl.enableVertexAttribArray(uv); gl.vertexAttribPointer(uv, 2, gl.FLOAT, false, stride, 24); }
    const rest = was ? this.slot(prog, 'rest') : -1;
    if (rest >= 0) { gl.bindBuffer(gl.ARRAY_BUFFER, was!); gl.enableVertexAttribArray(rest); gl.vertexAttribPointer(rest, 3, gl.FLOAT, false, 12, 0); }
    gl.vertexAttrib4f(this.slot(prog, 'cturn'), 0, 0, 0, 1); gl.vertexAttrib4f(this.slot(prog, 'cat'), 0, 0, 0, 1);
    return () => { gl.disableVertexAttribArray(p); gl.disableVertexAttribArray(n); if (uv >= 0) gl.disableVertexAttribArray(uv); if (rest >= 0) gl.disableVertexAttribArray(rest); };
  }
  /**
   * The copies of what stands in many places that are in view, sent to the card when the view or the place has changed.
   * The parts of one plant go together: each step further off is for the whole of it.
   */
  private crowdOf(copies: Copies, parts: readonly Upload[], model: Mat4, vp: Float32Array, eye: Vec3, scale: number): Crowd {
    const gl = this.gl, key = `${[...vp].join()} ${model[12]} ${model[13]} ${model[14]} ${scale} ${parts.map((p) => p.count).join()}`, had = this.crowds.get(copies.key);
    if (had?.key === key) return had;
    const shown = seen(cellsOf(copies), times(vp, model), [eye[0] - model[12]!, eye[1] - model[13]!, eye[2] - model[14]!], Math.max(...parts.map((p) => p.reach ?? 0)), parts.reduce((n, p) => n + p.count / 3, 0), scale);
    const b = had?.b ?? gl.createBuffer()!, out = { b, counts: shown.counts, key };
    gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, shown.data, gl.DYNAMIC_DRAW);
    this.crowds.set(copies.key, out);
    return out;
  }
  /** Draws a shape where it stands, or in each of the places it stands in; `upload` gives it with fewer triangles for further off. */
  private drawMesh(prog: WebGLProgram, crowd: Crowd | null, upload: (step: number) => Upload, edge: ((step: number, up: Upload) => WebGLBuffer) | null) {
    const gl = this.gl, { many } = this, turn = this.slot(prog, 'cturn'), at = this.slot(prog, 'cat');
    const draw = (step: number, count: number, from: number) => {
      const up = upload(step), off = edge ? this.bindMesh(prog, edge(step, up), up.ebo) : this.bindMesh(prog, up.vbo, up.ebo, 32, up.rest);
      if (!crowd || !many) { gl.drawElements(gl.TRIANGLES, up.count, gl.UNSIGNED_INT, 0); off(); return; }
      gl.bindBuffer(gl.ARRAY_BUFFER, crowd.b);
      for (const [slot, by] of [[turn, 0], [at, 16]] as const) { gl.enableVertexAttribArray(slot); gl.vertexAttribPointer(slot, 4, gl.FLOAT, false, 32, from * 32 + by); many.vertexAttribDivisorANGLE(slot, 1); }
      many.drawElementsInstancedANGLE(gl.TRIANGLES, up.count, gl.UNSIGNED_INT, 0, count);
      for (const slot of [turn, at]) { many.vertexAttribDivisorANGLE(slot, 0); gl.disableVertexAttribArray(slot); }
      off();
    };
    if (!crowd) { draw(0, 1, 0); return; }
    let from = 0;
    crowd.counts.forEach((count, step) => { if (count) draw(step, count, from); from += count; });
  }
  /**
   * The GL texture for a picture, made once for each picture loaded: drawn onto a square-ish power-of-two canvas (at
   * most 2048 across) so WebGL 1 can repeat it and make it smaller smoothly.
   */
  private textureFor(ref: string): WebGLTexture | null {
    const image = this.pictures(ref);
    if (!image) return null;
    const had = this.textures.get(ref);
    if (had?.image === image) return had.tex;
    const gl = this.gl;
    if (had) gl.deleteTexture(had.tex);
    const size = (v: number) => Math.min(2048, 2 ** Math.round(Math.log2(Math.max(1, v))));
    const iw = (image as { width: number }).width || 1, ih = (image as { height: number }).height || 1;
    const c = document.createElement('canvas');
    c.width = size(iw); c.height = size(ih);
    c.getContext('2d')?.drawImage(image as CanvasImageSource, 0, 0, c.width, c.height);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    this.textures.set(ref, { image, tex });
    return tex;
  }

  /**
   * Draws the scene from `cam`; `fov` is the view's height in radians (a camera's lens, when looking through it).
   * `size` draws at that many pixels instead of the canvas's own, for a picture; `fine` makes it as fine as a resting view.
   */
  draw(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null, cam: Camera, fov = FOV, size?: [number, number], fine = false) {
    window.clearTimeout(this.resting);
    this.last = size ? null : () => this.draw(doc, geometry, cam, fov);
    const paint = (shift?: [number, number]) => this.paint(doc, geometry, cam, fov, size, shift);
    paint();
    if (size) { if (fine) this.finer(paint); } else if (this.look !== 'rendered' && slow < 2) this.resting = window.setTimeout(() => this.finer(paint, true), REST);
  }

  /** A pause in drawing that makes the picture finer, and how often the picture there now was drawn over. */
  private resting = 0;
  private again = 0;
  private sums: Sums | null | undefined;
  /**
   * Once the view rests, the same picture is drawn again and again, each a part of a pixel aside, and their mean is
   * shown: edges, hair and fine weaves come out finer than the screen's pixels. `slowly` gives the window its turn
   * between them; a computer too slow for it keeps the first picture.
   */
  private finer(paint: (shift: [number, number]) => void, slowly = false) {
    const gl = this.gl, sums = (this.sums ??= gl.isContextLost() ? null : makeSums(gl, this.all));
    if (!sums) return;
    const { width: w, height: h } = this.canvas;
    const step = () => {
      const began = performance.now(), i = ++this.again;
      paint([halton(i, 2) - 0.5, halton(i, 3) - 0.5]);
      sums.add(w, h, i === 1);
      sums.show(i);
      if (i >= TIMES) { this.again = 0; return; }
      if (!slowly) { step(); return; }
      if (i === 1) { gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); if (performance.now() - began > TOO_SLOW) { slow++; this.again = 0; paint([0, 0]); return; } }
      this.resting = window.setTimeout(step, 0);
    };
    this.again = 0;
    step();
  }

  private paint(doc: SceneDoc, geometry: (o: SceneObject) => Geometry | null, cam: Camera, fov: number, size?: [number, number], shift?: [number, number]) {
    const gl = this.gl;
    if (!shift) this.again = 0;
    const dpr = size ? 1 : window.devicePixelRatio || 1;
    const w = size ? size[0] : Math.max(1, Math.round(this.canvas.clientWidth * dpr)), h = size ? size[1] : Math.max(1, Math.round(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) { this.canvas.width = w; this.canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const lit = this.look !== 'solid', over = this.look === 'rendered';
    const world = lightAround(doc.world), day = lit && doc.world.sky === 'day' ? this.airOf(doc) : null;
    if ((lit || this.clean) && !over) { const [r, g, b] = world.map((x) => (x / (1 + x)) ** (1 / 2.2)) as Vec3; gl.clearColor(r, g, b, 1); }
    else gl.clearColor(0, 0, 0, 0);
    gl.clearStencil(0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT | gl.STENCIL_BUFFER_BIT);
    const vp = viewProj(cam, w / h, fov);
    if (shift) for (let c = 0; c < 4; c++) for (const k of [0, 1]) vp[c * 4 + k]! += ((2 * shift[k]!) / (k ? h : w)) * vp[c * 4 + 3]!;
    const eye = eyeOf(cam);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    this.prune(doc);
    const all = this.allRound(cam, w / h, fov);
    if (day && !over) { gl.disable(gl.DEPTH_TEST); all(day.p, 0, () => { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, day.tex); gl.uniform1i(gl.getUniformLocation(day.p, 'air'), 0); }); gl.enable(gl.DEPTH_TEST); }

    // Lights, for the Lit look: suns by the way they point; points and spots by where they are, falling off with distance.
    const lights = doc.objects.filter((o) => o.kind === 'light' && o.light && !o.hidden).slice(0, MAX_LIGHTS);
    const lpos = new Float32Array(MAX_LIGHTS * 4), lcol = new Float32Array(MAX_LIGHTS * 3), ldir = new Float32Array(MAX_LIGHTS * 4);
    lights.forEach((o, i) => {
      const l = o.light!;
      const c = linear(hex(l.colour));
      // Watts as Blender gives them: a point or spot spreads its power over a sphere; a sun is already light on a square metre.
      const k = l.type === 'sun' ? l.power * sunThrough(doc.world) : l.power / (l.type === 'area' ? Math.PI : 4 * Math.PI);
      lpos.set([o.at[0], o.at[1], o.at[2], l.type === 'sun' ? 0 : l.type === 'point' ? 1 : l.type === 'spot' ? 2 : 3], i * 4);
      lcol.set([c[0] * k, c[1] * k, c[2] * k], i * 3);
      ldir.set([...lookOf(o), Math.cos((SPOT_HALF * Math.PI) / 180)], i * 4);
    });

    const begun = new Set<Shade>();
    const begin = (s: Shade) => {
      gl.useProgram(s.p);
      if (begun.has(s)) return;
      begun.add(s);
      const { u } = s;
      gl.uniformMatrix4fv(u('vp'), false, vp);
      gl.uniform3fv(u('eye'), eye);
      gl.uniform1f(u('solid'), lit ? 0 : 1);
      gl.uniform3fv(u('sky'), world);
      gl.uniform1f(u('mist'), mistOf(doc.world));
      gl.uniform1f(u('day'), day ? 1 : 0);
      gl.uniform1i(u('air'), 1);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, day?.tex ?? null); gl.activeTexture(gl.TEXTURE0);
      gl.uniform1i(u('count'), lights.length);
      gl.uniform4fv(u('lpos'), lpos);
      gl.uniform3fv(u('lcol'), lcol);
      gl.uniform4fv(u('ldir'), ldir);
    };
    const solids = doc.objects.filter((o) => !o.hidden && o.kind !== 'light' && o.kind !== 'camera');
    const chosen = new Set(this.clean ? [] : this.chosen);
    let span = 0;
    // What stands in many places: which of them are in view, and how simply each may be drawn.
    const scale = h / (2 * Math.tan(fov / 2)), crowds = new Map<string, Crowd>();
    const near = (o: SceneObject, g: Geometry, key: string) => (step: number): Upload => {
      if (!step) return this.upload(key, g);
      const had = this.geo.get(`${key}~${step}`);
      return had ?? this.upload(`${key}~${step}`, simpler(g, step, !!o.smooth));
    };
    for (const o of solids) if (o.copies && !crowds.has(o.copies.key)) {
      const parts = solids.flatMap((p) => { const g = p.copies === o.copies ? geometry(p) : null; if (!g) return []; const up = this.upload(geometryKey(p), g); up.reach ??= reachOf(g); return [up]; });
      if (parts.length) crowds.set(o.copies.key, this.crowdOf(o.copies, parts, matrixOf(o), vp, eye, scale));
    }
    const crowdFor = (o: SceneObject) => (o.copies ? crowds.get(o.copies.key) ?? null : null);
    // The Rendered look's picture lies under this one: the shapes only hide what is behind them.
    if (over) gl.colorMask(false, false, false, false);
    // Glass last, over what stands behind it.
    const clear = (o: SceneObject) => (lit ? (o.material?.glass ?? 0) : 0);
    for (const o of [...solids].sort((a, b) => clear(a) - clear(b))) {
      const g = geometry(o);
      if (!g) continue;
      const model = matrixOf(o);
      span = Math.max(span, Math.abs(o.at[0]) + Math.max(...o.scale.map(Math.abs)), Math.abs(o.at[1]) + Math.max(...o.scale.map(Math.abs)));
      const mat = o.material ?? DEFAULT_MATERIAL;
      const s = this.shadeOf(surfaceNumber(mat), !!size), { u } = s;
      begin(s);
      gl.uniformMatrix4fv(u('model'), false, model);
      gl.uniformMatrix3fv(u('nm'), false, normalMatrix(model));
      gl.uniform3fv(u('tint'), linear(hex(mat.colour)));
      const tex = mat.texture ? this.textureFor(mat.texture) : null;
      gl.uniform1f(u('textured'), tex ? 1 : 0);
      gl.uniform1f(u('cut'), mat.cut ? 1 : 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(u('tex'), 0);
      for (const [i, k, on] of [[2, 'bumps', 'bumped'], [3, 'shine', 'shined']] as const) {
        gl.activeTexture(gl.TEXTURE0 + i);
        const it = lit && mat[k] ? this.textureFor(mat[k]) : null;
        gl.uniform1f(u(on), it ? 1 : 0);
        gl.bindTexture(gl.TEXTURE_2D, it); gl.uniform1i(u(k), i);
      }
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(u('metal'), mat.metal);
      gl.uniform1f(u('rough'), mat.rough);
      gl.uniform1f(u('glass'), clear(o));
      gl.uniform1f(u('soft'), mat.soft ?? 0);
      gl.uniform1i(u('skind'), surfaceNumber(mat));
      if (mat.surface) { const place = surfacePlace(o); gl.uniform3fv(u('other'), linear(hex(mat.surface.colour))); gl.uniform3fv(u('sbig'), place.slice(0, 3)); gl.uniform4fv(u('srow'), place.slice(4)); }
      gl.uniform1f(u('bent'), g.rest && !o.copies ? (o.hairOf ? 2 : 1) : 0);
      gl.uniform1f(u('emit'), lit ? (mat.emit ?? 0) : 0);
      // Hair's soft edges: each pixel's own samples are covered in part, which needs no order from back to front.
      const strand = !!(o.hairOf || mat.strands), faint = strand && !!tex && lit && !over;
      gl.uniform1f(u('strand'), strand ? 1 : 0); gl.uniform1f(u('faint'), faint ? 1 : 0); gl.uniform1f(u('again'), this.again);
      if (faint) { gl.enable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.disable(gl.BLEND); gl.colorMask(true, true, true, false); }
      this.drawMesh(s.p, crowdFor(o), near(o, g, geometryKey(o)), null);
      if (faint) { gl.disable(gl.SAMPLE_ALPHA_TO_COVERAGE); gl.enable(gl.BLEND); gl.colorMask(true, true, true, true); }
    }
    gl.colorMask(true, true, true, true);
    // Rain and snow, from the furthest to the nearest, each behind what is nearer. The Rendered look has its own.
    if (lit && !over && doc.world.falls) {
      const p = (this.rain ??= program(gl, ALL_VS, FALLS_FS)), white = lightOnFalls(doc.world).map((x) => (x / (1 + x)) ** (1 / 2.2)), look = lookingAlong(cam);
      gl.depthMask(false);
      for (let i = LAYERS - 1; i >= 0; i--) {
        const r = layerAt(i), at = [0, 1, 2].map((k) => eye[k]! + look[k]! * r), z = vp[2]! * at[0]! + vp[6]! * at[1]! + vp[10]! * at[2]! + vp[14]!, c = vp[3]! * at[0]! + vp[7]! * at[1]! + vp[11]! * at[2]! + vp[15]!;
        all(p, Math.min(0.9999, Math.max(-1, z / c)), () => { const u = (n: string) => gl.getUniformLocation(p, n); gl.uniform4fv(u('falls'), fallsNumbers(doc.world, eye[2])); gl.uniform1f(u('fine'), (2 * Math.tan(fov / 2)) / h); gl.uniform1f(u('layer'), i); gl.uniform3fv(u('white'), white); });
      }
      gl.depthMask(true);
    }
    this.setReach(Math.max(20, Math.ceil((span * 1.5) / 10) * 10));

    if (!this.clean) {
      // The floor, seen through from below and never hiding anything.
      gl.depthMask(false);
      const [r, g, b] = lit ? ([0.8, 0.8, 0.82] as Vec3) : this.ink;
      if (!over) {
        this.drawLines('minor', vp, [r, g, b, 0.13]);
        this.drawLines('major', vp, [r, g, b, 0.26]);
        this.drawLines('ax', vp, [0.9, 0.3, 0.3, 0.8]);
        this.drawLines('ay', vp, [0.45, 0.75, 0.25, 0.8]);
      }
      gl.depthMask(true);
      // Lights and cameras: their lines, orange when chosen (only those, over a rendered picture).
      const active = this.chosen.at(-1);
      for (const o of doc.objects) {
        if (o.hidden || (o.kind !== 'light' && o.kind !== 'camera') || o.id === this.looking || (over && !chosen.has(o.id))) continue;
        this.putLines('gizmo', new Float32Array(gizmoLines(o)));
        const colour: [number, number, number, number] = o.id === active ? [1, 0.67, 0.25, 1] : chosen.has(o.id) ? [0.94, 0.48, 0.13, 1] : [...(lit ? ([0.85, 0.85, 0.85] as Vec3) : this.ink), 0.9];
        this.drawLines('gizmo', vp, colour);
      }
      // Edit mode: the mesh's edges and corners in the ink, what is chosen in orange, chosen faces tinted.
      const ov = this.overlay;
      if (ov) {
        const dpr2 = size ? 1 : window.devicePixelRatio || 1;
        // Black on the grey of Solid, as Blender draws them; light on the darker Lit look.
        const ink: [number, number, number, number] = lit ? [0.92, 0.92, 0.92, 0.9] : [0.06, 0.06, 0.08, 0.9];
        gl.depthMask(false);
        this.drawOver('e-faces', ov.faces, vp, [1, 0.6, 0.2, 0.28], gl.TRIANGLES);
        this.drawOver('e-edges', ov.edges, vp, ink, gl.LINES);
        this.drawOver('e-chosen-edges', ov.chosenEdges, vp, [1, 0.6, 0.2, 1], gl.LINES);
        this.drawOver('e-points', ov.points, vp, ink, gl.POINTS, 5 * dpr2);
        this.drawOver('e-chosen-points', ov.chosenPoints, vp, [1, 0.6, 0.2, 1], gl.POINTS, 6 * dpr2);
        gl.depthMask(true);
      }
      // The chosen edge: each chosen solid marks the stencil where it is (in front or behind), then is drawn again
      // fattened by two pixels where the stencil is still clear, so only a line round it shows.
      if (chosen.size) {
        gl.enable(gl.STENCIL_TEST);
        gl.disable(gl.DEPTH_TEST);
        gl.useProgram(this.edge);
        const e = (n: string) => this.place(this.edge, n);
        gl.uniformMatrix4fv(e('vp'), false, vp);
        for (const pass of ['mark', 'edge'] as const) {
          gl.colorMask(pass === 'edge', pass === 'edge', pass === 'edge', pass === 'edge');
          if (pass === 'mark') { gl.stencilFunc(gl.ALWAYS, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.REPLACE); gl.uniform2fv(e('px'), [0, 0]); }
          else { gl.stencilFunc(gl.NOTEQUAL, 1, 0xff); gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP); gl.uniform2fv(e('px'), [(2 * 2 * dpr) / w, (2 * 2 * dpr) / h]); }
          for (const o of solids) {
            if (!chosen.has(o.id)) continue;
            const g = geometry(o);
            if (!g) continue;
            const model = matrixOf(o);
            gl.uniformMatrix4fv(e('model'), false, model);
            gl.uniformMatrix3fv(e('nm'), false, normalMatrix(model));
            gl.uniform4fv(e('c'), o.id === active ? [1, 0.67, 0.25, 1] : [0.94, 0.48, 0.13, 1]);
            this.drawMesh(this.edge, crowdFor(o), near(o, g, geometryKey(o)), (step, up) => this.edgeOf(up, step ? simpler(g, step, !!o.smooth) : g));
          }
        }
        gl.colorMask(true, true, true, true);
        gl.enable(gl.DEPTH_TEST);
        gl.disable(gl.STENCIL_TEST);
      }
    }
  }

  /** A day's sky as a picture to show behind everything, in the Lit look's own tones: the same sky the Rendered look has. */
  private airOf(doc: SceneDoc) {
    const gl = this.gl, sky = skyPicture(doc.world, sunOf(doc));
    const air = (this.air ??= { p: program(gl, ALL_VS, AIR_FS), tex: gl.createTexture()!, of: null });
    if (air.of !== sky) {
      const bytes = new Uint8Array(sky.length);
      for (let i = 0; i < sky.length; i++) bytes[i] = i % 4 === 3 ? 255 : Math.round((sky[i]! / (1 + sky[i]!)) ** (1 / 2.2) * 255);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, air.tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SKY[0], SKY[1], 0, gl.RGBA, gl.UNSIGNED_BYTE, bytes);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.REPEAT], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      air.of = sky;
    }
    return air;
  }
  /** Draws a program over the whole picture, `far` off (-1 near to 1 far), told which way each pixel looks. */
  private allRound(cam: Camera, aspect: number, fov: number) {
    const gl = this.gl, look = lookingAlong(cam), t = Math.tan(fov / 2), right: Vec3 = [-Math.sin(cam.yaw), Math.cos(cam.yaw), 0];
    const up: Vec3 = [right[1] * look[2] - right[2] * look[1], right[2] * look[0] - right[0] * look[2], right[0] * look[1] - right[1] * look[0]];
    return (p: WebGLProgram, far: number, told: () => void) => {
      gl.useProgram(p);
      gl.uniform1f(gl.getUniformLocation(p, 'far'), far);
      gl.uniform3fv(gl.getUniformLocation(p, 'look'), look);
      gl.uniform3fv(gl.getUniformLocation(p, 'right'), right.map((v) => v * t * aspect));
      gl.uniform3fv(gl.getUniformLocation(p, 'up'), up.map((v) => v * t));
      told();
      const at = gl.getAttribLocation(p, 'p');
      gl.bindBuffer(gl.ARRAY_BUFFER, this.all);
      gl.enableVertexAttribArray(at);
      gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disableVertexAttribArray(at);
    };
  }

  dispose() {
    const gl = this.gl;
    gl.deleteBuffer(this.all); if (this.air) { gl.deleteTexture(this.air.tex); gl.deleteProgram(this.air.p); } if (this.rain) gl.deleteProgram(this.rain);
    for (const u of this.geo.values()) this.free(u);
    for (const { b } of [...this.lines.values(), ...this.crowds.values()]) gl.deleteBuffer(b);
    this.crowds.clear();
    this.geo.clear(); this.lines.clear();
    for (const t of this.textures.values()) gl.deleteTexture(t.tex);
    this.textures.clear();
    window.clearTimeout(this.waiting); window.clearTimeout(this.resting); this.last = null; this.sums?.drop();
    for (const s of this.shades.values()) gl.deleteProgram(s.p);
    this.shades.clear();
    gl.deleteProgram(this.edge); gl.deleteProgram(this.line); gl.deleteProgram(this.over);
  }
}

/** How long the view rests before its picture is made finer (ms), how many times it is drawn for that, and how long the first may take. */
const REST = 160, TIMES = 16, TOO_SLOW = 90;
/** How often this computer was too slow for it: the first time may be the shaders, twice and it is left alone. */
let slow = 0;
/** Numbers spread evenly between 0 and 1, for where in a pixel each picture looks. */
const halton = (i: number, base: number): number => { let f = 1, v = 0; for (let n = i; n; n = Math.floor(n / base)) { f /= base; v += f * (n % base); } return v; };
/** Adds pictures of the canvas up, and shows their mean. Null where the graphics card can't add finely enough. */
interface Sums { add: (w: number, h: number, first: boolean) => void; show: (count: number) => void; drop: () => void }
function makeSums(gl: WebGLRenderingContext, all: WebGLBuffer): Sums | null {
  const half = gl.getExtension('OES_texture_half_float');
  if (!half || !gl.getExtension('EXT_color_buffer_half_float')) return null;
  const one = gl.createTexture()!, sum = gl.createTexture()!, into = gl.createFramebuffer()!;
  const p = program(gl, 'attribute vec3 p; varying vec2 at; void main() { at = p.xy * 0.5 + 0.5; gl_Position = vec4(p.xy, 0.0, 1.0); }', 'precision highp float; varying vec2 at; uniform sampler2D from; uniform float share; void main() { gl_FragColor = texture2D(from, at) * share; }');
  let big = [0, 0], whole = false;
  const fill = (from: WebGLTexture, share: number) => {
    gl.useProgram(p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, from);
    gl.uniform1i(gl.getUniformLocation(p, 'from'), 0); gl.uniform1f(gl.getUniformLocation(p, 'share'), share);
    const at = gl.getAttribLocation(p, 'p');
    gl.bindBuffer(gl.ARRAY_BUFFER, all); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, 3, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.disableVertexAttribArray(at);
  };
  const size = (w: number, h: number) => {
    big = [w, h];
    for (const [tex, kind] of [[one, gl.UNSIGNED_BYTE], [sum, half.HALF_FLOAT_OES]] as const) {
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, kind, null);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, into);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sum, 0);
    whole = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };
  return {
    add: (w, h, first) => {
      gl.activeTexture(gl.TEXTURE0);
      if (w !== big[0] || h !== big[1]) size(w, h);
      if (!whole) return;
      gl.bindTexture(gl.TEXTURE_2D, one); gl.copyTexImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 0, 0, w, h, 0);
      gl.bindFramebuffer(gl.FRAMEBUFFER, into);
      gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      if (first) { gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); }
      fill(one, 1);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    },
    show: (count) => { if (!whole) return; gl.disable(gl.DEPTH_TEST); gl.disable(gl.BLEND); fill(sum, 1 / count); gl.enable(gl.BLEND); gl.enable(gl.DEPTH_TEST); },
    drop: () => { gl.deleteTexture(one); gl.deleteTexture(sum); gl.deleteFramebuffer(into); gl.deleteProgram(p); },
  };
}

/** How long a mesh nobody asks for is kept, in ms, in case it comes back. */
const KEEP_MESH = 20_000;
/** How many of one thing's last shapes are kept: hair that moves, or a person being shaped, has another one every frame. */
const KEEP_LAST = 4;
/** Geometry made once per shape and kept: objects of one kind share it. Meshes that are gone are let go after a while. */
export function geometryCache(make: (o: SceneObject) => Geometry | null, clock: () => number = () => performance.now()): (o: SceneObject) => Geometry | null {
  const kept = new Map<string, { g: Geometry | null; asked: number }>();
  const last = new Map<string, string[]>();
  let swept = clock();
  return (o) => {
    const key = geometryKey(o), now = clock(), had = kept.get(key);
    if (had) { had.asked = now; return had.g; }
    // By when it was last asked for, never by how many there are: a home has hundreds of meshes, all drawn every time.
    if (now - swept > KEEP_MESH / 4) { swept = now; for (const [k, v] of kept) if (now - v.asked > KEEP_MESH && itsOwn(k)) kept.delete(k); for (const [id, l] of last) if (!l.some((k) => kept.has(k))) last.delete(id); }
    const g = make(o);
    kept.set(key, { g, asked: now });
    if (itsOwn(key)) {
      const l = last.get(o.id) ?? []; if (!l.length) last.set(o.id, l);
      l.push(key); if (l.length > KEEP_LAST) { const old = l.shift()!; if (!l.includes(old)) kept.delete(old); }
    }
    return g;
  };
}
