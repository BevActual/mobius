/** Rain and snow as WebGL's two shader languages both read it. It stands alone, so whichever part of 3D is loaded first finds it. */
export const LAYERS = 9;
/** How far off each layer of what falls is, in metres. */
export const layerAt = (i: number): number => 1.1 * 1.56 ** i;
/**
 * `falling(d, i)`: how much of what is behind it a layer hides, seen along `d` from the eye. Each layer is a drum round
 * the eye, `falls`: rain 1 or snow 2, how much, the second, and how high the eye is; `fine` is a pixel, as an angle.
 */
export const FALLING_GLSL = `
uniform vec4 falls; uniform float fine;
float f_one(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float falling(vec3 d, float i) {
  float r = 1.1 * pow(1.56, i), flat_ = length(d.xy); if (flat_ < 0.05) return 0.0;
  bool rain = falls.x < 1.5; float wide = rain ? 0.16 + r * 0.012 : 0.34, tall = rain ? 2.6 : 0.34, z = d.z / flat_ * r + falls.w, t = falls.z;
  float round_ = floor(6.2831853 * r / wide), pixel = max(fine * r / flat_, 1e-5), hid = 0.0;
  float a = (atan(d.y, d.x) / 6.2831853 + 0.5) * round_ + (rain ? z * 0.09 / wide : 0.0);
  for (int k = -1; k <= 1; k++) {
    float col = mod(floor(a) + float(k), round_), own = f_one(vec2(col, i * 17.0 + 3.0));
    float fall = (z + t * (rain ? 8.5 + own * 2.0 : 0.9 + own * 0.5)) / tall + own * 31.0, row = floor(fall);
    float one = f_one(vec2(col + row * 7.0, row + i * 5.0)), two = f_one(vec2(row + 11.0, col + i * 9.0)); if (one > falls.y) continue;
    float sway = rain ? 0.0 : sin(t * (0.7 + two) + own * 40.0 + z * 1.7) * 0.25, x = (fract(a) - float(k) - 0.2 - 0.6 * two - sway) * wide, y = (fract(fall) - 0.5) * tall;
    if (rain) { float half_ = 0.0022, w = max(half_, pixel * 0.75), long_ = 0.2 + 0.25 * own; hid = max(hid, (1.0 - smoothstep(w * 0.4, w * 1.3, abs(x))) * (1.0 - smoothstep(long_ * 0.3, long_, abs(y))) * min(1.0, 3.2 * half_ / w) * 0.42); }
    else { float half_ = 0.006 + 0.007 * own, w = max(half_, pixel * 0.9), far_ = length(vec2(x, y)); hid = max(hid, (1.0 - smoothstep(w * 0.45, w * 1.25, far_)) * min(1.0, 3.5 * half_ * half_ / (w * w)) * 0.92); }
  }
  // Far off they are too fine to see one by one: there the mist stands for them, or a place seen from afar would be hidden.
  return hid * smoothstep(0.05, 0.3, flat_) / (1.0 + r * r / (rain ? 90.0 : 200.0));
}`;
