// The picture as a film has it: its look, its dark corners and its grain. It comes after the colours are as a screen shows them.
struct Film {
    dark: vec4<f32>,   // What the dark parts lean to, and how colourful it is.
    bright: vec4<f32>, // What the bright parts lean to, and how hard it is.
    more: vec4<f32>,   // Faded, dark corners, grain, and a number that is another each frame.
}
@group(0) @binding(0) var seen: texture_2d<f32>;
@group(0) @binding(1) var near: sampler;
@group(0) @binding(2) var<uniform> film: Film;
fn grey(c: vec3<f32>) -> f32 { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
fn mixed(p: vec3<u32>) -> f32 {
    var v = p * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3(16u); v.x += v.y * v.z;
    return f32(v.x >> 8u) / 16777216.0;
}
@fragment
fn fragment(@location(0) uv: vec2<f32>) -> @location(0) vec4<f32> {
    let was = textureSampleLevel(seen, near, uv, 0.0);
    // As the eye counts brightness, not as light does.
    var c = pow(max(was.rgb, vec3(0.0)), vec3(1.0 / 2.2));
    c = mix(vec3(grey(c)), c, film.dark.w);
    c = (c - 0.5) * film.bright.w + 0.5;
    let l = saturate(grey(c));
    c += film.dark.rgb * (1.0 - l) * (1.0 - l);
    c *= mix(vec3(1.0), film.bright.rgb, l);
    c = film.more.x + max(c, vec3(0.0)) * (1.0 - film.more.x);
    let out = (uv - 0.5) * 2.0;
    c *= 1.0 - film.more.y * 0.85 * smoothstep(0.55, 1.5, length(out));
    if (film.more.z > 0.0) {
        let size = vec2<f32>(textureDimensions(seen)); let dot_ = max(size.y / 900.0, 1.0); let at = vec2<u32>(uv * size / dot_);
        let n = mixed(vec3(at, u32(film.more.w))) + mixed(vec3(at + 77u, u32(film.more.w))) - 1.0;
        c += n * film.more.z * 0.11 * (1.0 - 0.6 * abs(l * 2.0 - 1.0));
    }
    return vec4(pow(max(c, vec3(0.0)), vec3(2.2)), was.a);
}
