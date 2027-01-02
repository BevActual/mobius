/** How a strand of hair takes the light, for both looks: GLSL for `strandOf`. It needs PI and `p5`, x to the fifth. */
export const STRAND_GLSL = `float bell(float x, float w) { return exp(-0.5 * x * x / (w * w)) / (2.50662827 * w); }
/**
 * A strand of hair (after Marschner, in Karis's short form): a white glint off its outside, light that goes through it
 * and shines behind, and a second glint in its own color from inside, each a little further along it; and what is
 * thrown about among its neighbors. The angle is counted in.
 */
vec3 strandOf(vec3 along, vec3 base, float a, vec3 v, vec3 l) {
  float sv = dot(along, v), sl = dot(along, l), cd = cos(0.5 * abs(asin(clamp(sl, -1.0, 1.0)) - asin(clamp(sv, -1.0, 1.0)))), s = sv + sl, r2 = a, k = 0.035;
  vec3 lp = l - sl * along, vp = v - sv * along; float cp = dot(lp, vp) / sqrt(dot(lp, lp) * dot(vp, vp) + 1e-4), half_ = sqrt(clamp(0.5 + 0.5 * cp, 0.0, 1.0));
  vec3 tint = clamp(base, 0.002, 1.0); float f = 0.046 + 0.954 * p5(1.0 - sqrt(clamp(0.5 + 0.5 * dot(v, l), 0.0, 1.0)));
  vec3 sum = vec3(bell(s + 2.0 * k, max(r2, 0.05)) * 0.25 * half_ * f * 1.41421356);
  float g = 0.046 + 0.954 * p5(1.0 - cd * 0.5);
  sum += bell(s - k, max(r2 * 0.5, 0.04)) * exp(-3.65 * cp - 3.98) * (1.0 - g) * (1.0 - g) * pow(tint, vec3(0.5 / max(cd, 0.2)));
  sum += bell(s - 4.0 * k, max(r2 * 2.0, 0.08)) * exp(17.0 * cp - 16.78) * (1.0 - g) * (1.0 - g) * g * pow(tint, vec3(0.8 / max(cd, 0.2)));
  vec3 near = normalize(v - along * sv + 1e-4);
  return sum + base * max(0.0, 0.25 * dot(near, l) + 0.25) / PI * 1.5;
}
`;
