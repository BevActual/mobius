// A sky made by rule (skymaker.rs): the air, the sun's light in it, clouds with depth, thin clouds over them, and stars. The
// air goes by Hillaire's way of reckoning it (A Scalable and Production Ready Sky and Atmosphere Rendering Technique, 2020).
struct Said {
    sun: vec4<f32>,    // The way to it, y up, and how bright it is outside the air.
    air: vec4<f32>,    // Haze, how high one stands (km), the time, the seed.
    heaps: vec4<f32>,  // How much of the sky they cover, how low they are (km), how tall (km), how thick.
    veil: vec4<f32>,   // Thin high clouds: how much; how the wind blows them (x, z); stars.
    draw: vec4<u32>,   // How wide a side is, which of each sixteen dots, how many times they were drawn, and whether all are filled.
    more: vec4<f32>,   // Whether the sun itself is seen, and how bright anything is at most.
}
@group(0) @binding(0) var<uniform> said: Said;
@group(0) @binding(1) var<storage, read_write> lut: array<vec4<f32>>;
@group(0) @binding(2) var grain_out: texture_storage_3d<rgba16float, write>;
@group(0) @binding(3) var grain: texture_3d<f32>;
@group(0) @binding(4) var round_: sampler;
@group(0) @binding(5) var out: texture_storage_2d_array<rgba16float, write>;

@group(0) @binding(6) var<storage, read_write> had: array<vec2<u32>>;

const GROUND = 6360.0;
const TOP = 6440.0;
const PI = 3.14159265;
const BLUE = vec3(5.802e-3, 13.558e-3, 33.1e-3);
const OZONE = vec3(0.650e-3, 1.881e-3, 0.085e-3);

fn dusty() -> f32 { return 0.4 + 9.0 * said.air.x * said.air.x; }
struct Air { blue: vec3<f32>, dust: f32, lost: vec3<f32> }
fn air_at(high: f32) -> Air {
    let b = BLUE * exp(-high / 8.0);
    let d = 3.996e-3 * dusty() * exp(-high / mix(1.2, 0.8, said.air.x));
    return Air(b, d, b + vec3(d * 1.11) + OZONE * max(0.0, 1.0 - abs(high - 25.0) / 15.0));
}
fn ball(high: f32, up: f32, r: f32) -> vec2<f32> { let p = GROUND + high; let b = p * up; let d = b * b - p * p + r * r; if (d < 0.0) { return vec2(-1.0); } return vec2(-b - sqrt(d), -b + sqrt(d)); }

// How much light comes through from outside, by how high one is and how high it stands.
const T = vec2<u32>(128u, 48u);
fn through_slow(high: f32, up: f32) -> vec3<f32> {
    let hit = ball(high, up, GROUND); if (hit.x > 0.0) { return vec3(0.0); }
    let far = ball(high, up, TOP).y; var lost = vec3(0.0); let n = 48.0;
    for (var i = 0.0; i < n; i += 1.0) { let t = (i + 0.5) / n; let s = far * t * t; let h = sqrt((GROUND + high) * (GROUND + high) + s * s + 2.0 * s * (GROUND + high) * up) - GROUND; lost += air_at(h).lost * far * 2.0 * t / n; }
    return exp(-lost);
}
fn t_up(u: f32) -> f32 { let v = u * 2.0 - 1.0; return sign(v) * v * v; }
fn through(high: f32, up: f32) -> vec3<f32> {
    let x = clamp((sign(up) * sqrt(abs(up)) * 0.5 + 0.5) * f32(T.x - 1u), 0.0, f32(T.x) - 1.001);
    let y = clamp(sqrt(max(high, 0.0) / 80.0) * f32(T.y - 1u), 0.0, f32(T.y) - 1.001);
    let i = vec2<u32>(vec2(x, y)); let f = fract(vec2(x, y)); let k = i.x + i.y * T.x;
    let clear = mix(mix(lut[k], lut[k + 1u], f.x), mix(lut[k + T.x], lut[k + T.x + 1u], f.x), f.y).rgb;
    // The sun's disc goes down behind the edge of the world, and not all at once.
    let edge = -sqrt(max(0.0, 1.0 - pow(GROUND / (GROUND + high), 2.0)));
    return clear * smoothstep(-0.006, 0.006, up - edge);
}
@compute @workgroup_size(8, 8)
fn first(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= T.x || id.y >= T.y) { return; }
    let h = pow(f32(id.y) / f32(T.y - 1u), 2.0) * 80.0;
    let edge = -sqrt(max(0.0, 1.0 - pow(GROUND / (GROUND + h), 2.0)));
    lut[id.x + id.y * T.x] = vec4(through_slow(h, max(t_up(f32(id.x) / f32(T.x - 1u)), edge + 1e-4)), 1.0);
}
// Light that was scattered more than once, alike from all sides.
const M = vec2<u32>(32u, 32u);
const M0 = T.x * T.y;
fn again(high: f32, up: f32) -> vec3<f32> {
    let x = clamp((up * 0.5 + 0.5) * f32(M.x - 1u), 0.0, f32(M.x) - 1.001);
    let y = clamp(sqrt(max(high, 0.0) / 80.0) * f32(M.y - 1u), 0.0, f32(M.y) - 1.001);
    let i = vec2<u32>(vec2(x, y)); let f = fract(vec2(x, y)); let k = M0 + i.x + i.y * M.x;
    return mix(mix(lut[k], lut[k + 1u], f.x), mix(lut[k + M.x], lut[k + M.x + 1u], f.x), f.y).rgb;
}
@compute @workgroup_size(8, 8)
fn second(@builtin(global_invocation_id) id: vec3<u32>) {
    if (id.x >= M.x || id.y >= M.y) { return; }
    let high = pow(f32(id.y) / f32(M.y - 1u), 2.0) * 80.0 + 0.001; let s_up = f32(id.x) / f32(M.x - 1u) * 2.0 - 1.0;
    let sun = vec3(sqrt(1.0 - s_up * s_up), s_up, 0.0);
    var got = vec3(0.0); var on = vec3(0.0); let many = 48u;
    for (var k = 0u; k < many; k++) {
        let y = 1.0 - (2.0 * f32(k) + 1.0) / f32(many); let a = f32(k) * 2.3999632; let w = sqrt(1.0 - y * y); let way = vec3(w * cos(a), y, w * sin(a));
        let low = ball(high, y, GROUND).x; var far = ball(high, y, TOP).y; if (low > 0.0) { far = low; }
        var comes = vec3(1.0); let n = 20.0;
        for (var i = 0.0; i < n; i += 1.0) {
            let s = far * (i + 0.5) / n; let step = far / n; let p = vec3(0.0, GROUND + high, 0.0) + way * s; let r = length(p); let h = r - GROUND; let c = dot(p / r, sun);
            let air = air_at(h); let all = air.blue + vec3(air.dust); let gone = exp(-air.lost * step); let part = (1.0 - gone) / max(air.lost, vec3(1e-7));
            got += comes * all * part * through(h, c) / (4.0 * PI); on += comes * all * part; comes *= gone;
        }
        if (low > 0.0) { let p = vec3(0.0, GROUND + high, 0.0) + way * far; let c = dot(normalize(p), sun); got += comes * through(0.0, c) * max(c, 0.0) * 0.25 / PI; }
    }
    lut[M0 + id.x + id.y * M.x] = vec4(got / f32(many) / (1.0 - min(on / f32(many), vec3(0.97))), 1.0);
}

// ---- Clouds ----
fn mixed(a: vec3<u32>) -> vec3<f32> { var v = a * 1664525u + 1013904223u; v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; v ^= v >> vec3(16u); v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y; return vec3<f32>(v >> vec3(8u)) / 16777216.0; }
fn spot(c: vec3<i32>, n: i32) -> vec3<f32> { let m = ((c % n) + n) % n; return mixed(vec3<u32>(m) + vec3(u32(n) * 131u, 7u, 3u)); }
fn cells(p: vec3<f32>, n: i32) -> f32 { let q = p * f32(n); let c = vec3<i32>(floor(q)); let f = fract(q); var d = 9.0; for (var z = -1; z < 2; z++) { for (var y = -1; y < 2; y++) { for (var x = -1; x < 2; x++) { let o = vec3(x, y, z); let v = vec3<f32>(o) + spot(c + o, n) - f; d = min(d, dot(v, v)); } } } return 1.0 - sqrt(min(d, 1.0)); }
fn lean(c: vec3<i32>, f: vec3<f32>, o: vec3<i32>, n: i32) -> f32 { let g = normalize(spot(c + o, n) * 2.0 - 1.0 + vec3(1e-4)); return dot(g, f - vec3<f32>(o)); }
fn swell(p: vec3<f32>, n: i32) -> f32 { let q = p * f32(n); let c = vec3<i32>(floor(q)); let f = fract(q); let w = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(mix(lean(c, f, vec3(0, 0, 0), n), lean(c, f, vec3(1, 0, 0), n), w.x), mix(lean(c, f, vec3(0, 1, 0), n), lean(c, f, vec3(1, 1, 0), n), w.x), w.y), mix(mix(lean(c, f, vec3(0, 0, 1), n), lean(c, f, vec3(1, 0, 1), n), w.x), mix(lean(c, f, vec3(0, 1, 1), n), lean(c, f, vec3(1, 1, 1), n), w.x), w.y), w.z); }
const G = 96u;
@compute @workgroup_size(4, 4, 4)
fn grains(@builtin(global_invocation_id) id: vec3<u32>) {
    let p = (vec3<f32>(id) + 0.5) / f32(G);
    let big = swell(p, 4) * 0.55 + swell(p, 8) * 0.28 + swell(p, 16) * 0.14 + swell(p, 32) * 0.07;
    let round = cells(p, 4) * 0.6 + cells(p, 8) * 0.27 + cells(p, 16) * 0.13;
    let fine = cells(p, 8) * 0.55 + cells(p, 16) * 0.3 + cells(p, 32) * 0.15;
    textureStore(grain_out, id, vec4(saturate(big * 1.1 + 0.5), round, fine, saturate(swell(p, 3) * 0.7 + swell(p, 6) * 0.35 + 0.5)));
}
fn g(p: vec3<f32>) -> vec4<f32> { return textureSampleLevel(grain, round_, p, 0.0); }
fn over(a: f32, low: f32) -> f32 { return saturate((a - low) / max(1.0 - low, 1e-3)); }
// How thick the cloud is there; place in km, with the height over the ground.
fn thick(p: vec3<f32>, high: f32, fine: bool) -> f32 {
    let much = said.heaps.x; if (much <= 0.0) { return 0.0; }
    let h = (high - said.heaps.y) / said.heaps.z; if (h <= 0.0 || h >= 1.0) { return 0.0; }
    let seed = said.air.w * vec2(0.3713, 0.6173); let wind = said.veil.yz * said.air.z;
    let q = p.xz + wind;
    // Where there are any, and how tall each grows.
    let where_ = g(vec3(q.x / 38.0 + seed.x, 0.37 + seed.y, q.y / 38.0)).a * 0.62 + g(vec3(q.x / 11.0 - seed.y, 0.11, q.y / 11.0 + seed.x)).r * 0.38;
    let here = saturate((where_ - mix(0.72, 0.09, much) + 0.5 * smoothstep(0.8, 1.0, much)) / mix(0.16, 0.42, much));
    if (here <= 0.0) { return 0.0; }
    let tall = mix(0.25, 1.0, here * here);
    let shape = smoothstep(0.0, mix(0.05, 0.22, g(vec3(q.x / 2.3, 0.77, q.y / 2.3)).g), h) * (1.0 - smoothstep(tall * 0.35, tall, h));
    let s = g(vec3(q.x, high * 1.15, q.y) / 3.6 + vec3(seed.y, 0.0, seed.x));
    // Where they cover everything, no gap is left between them.
    let body = max(over(s.r * 0.45 + s.g * 0.75, 0.30), 0.42 * smoothstep(0.85, 1.0, much));
    var d = over(body, 1.0 - here * shape * 1.05);
    if (d <= 0.0) { return 0.0; }
    if (fine) {
        let e = g(vec3(q.x + high * 0.25, high * 1.2, q.y) / 1.35); let f = g(vec3(q.x, high, q.y + high * 0.2) / 0.41);
        let bite = mix(e.b, 1.0 - e.b, saturate(h * 6.0)) * 0.62 + mix(f.b, 1.0 - f.b, saturate(h * 6.0)) * 0.38;
        d = over(d, bite * 0.72 * (1.0 - d * 0.35));
    }
    return saturate(d * 2.6) * mix(0.45, 1.25, saturate(h * 1.6));
}
fn lobe(c: f32, k: f32) -> f32 { return (1.0 - k * k) / (4.0 * PI * pow(max(1.0 + k * k - 2.0 * k * c, 1e-4), 1.5)); }
const DENSE = 34.0;
struct Sky { light: vec3<f32>, comes: vec3<f32> }
// The air between here and so far.
fn look(way: vec3<f32>, far_in: f32, luck: f32) -> Sky {
    let high = said.air.y; var far = ball(high, way.y, TOP).y; let low = ball(high, way.y, GROUND).x; if (low > 0.0) { far = low; } far = min(far, far_in);
    let c = dot(way, said.sun.xyz); let blue = 3.0 / (16.0 * PI) * (1.0 + c * c); let dust = mix(lobe(c, 0.8), lobe(c, 0.3), 0.25);
    var light = vec3(0.0); var comes = vec3(1.0); let n = 40.0; var was = 0.0;
    for (var i = 0.0; i < n; i += 1.0) {
        let t = (i + 1.0) / n; let to = far * t * t; let step = to - was; let s = was + step * mix(0.3, 0.7, luck); was = to;
        let p = vec3(0.0, GROUND + high, 0.0) + way * s; let r = length(p); let h = r - GROUND; let u = dot(p / r, said.sun.xyz);
        let air = air_at(h); let gone = exp(-air.lost * step); let part = (1.0 - gone) / max(air.lost, vec3(1e-7));
        light += comes * part * ((air.blue * blue + vec3(air.dust * dust)) * through(h, u) + (air.blue + vec3(air.dust)) * again(h, u)); comes *= gone;
    }
    return Sky(light, comes);
}
fn shade(p: vec3<f32>, high: f32, luck: f32) -> f32 {
    var d = 0.0; var step = 0.07; var s = step * luck;
    for (var i = 0; i < 6; i++) { let q = p + said.sun.xyz * s; d += thick(q, length(q + vec3(0.0, GROUND, 0.0)) - GROUND, i < 3) * step; s += step; step *= 1.75; }
    return d * DENSE * said.heaps.w;
}
fn sky(way_in: vec3<f32>, luck: f32) -> vec3<f32> {
    var bare = 1.0;
    let edge = 0.006; var way = way_in; let under = way.y < edge; if (under) { way = normalize(vec3(way.x, edge, way.z)); }
    let clear = look(way, 1e9, 0.5);
    var light = clear.light;
    // Stars, seen where the air is dark.
    if (said.veil.w > 0.0) { let q = way * 190.0; let c = floor(q); let r = mixed(vec3<u32>(vec3<i32>(c) + 4096)); if (r.x > 0.975) { let d = length(q - c - 0.5 - (r - 0.5) * 0.6); light += clear.comes * mix(vec3(1.0, 0.8, 0.6), vec3(0.7, 0.85, 1.0), r.y) * pow(r.z, 6.0) * smoothstep(0.35, 0.0, d) * 0.5 * said.veil.w; } }
    // Thin high clouds: one sheet of ice, drawn out by the wind.
    if (said.veil.x > 0.0 && !under) {
        let s = ball(said.air.y, way.y, GROUND + 9.0).y; let p = way * s; let q = p.xz + said.veil.yz * said.air.z * 1.5; let a = vec2(q.x * 0.82 + q.y * 0.57, q.y * 0.82 - q.x * 0.57);
        let bend = g(vec3(a.x / 90.0, 0.2 + said.air.w * 0.17, a.y / 90.0)).a - 0.5;
        let n = g(vec3(a.x / 120.0 + bend * 0.2, 0.63, a.y / 34.0 + bend * 0.5)).r * 0.5 + g(vec3(a.x / 48.0 + bend * 0.5, 0.83, a.y / 9.0 + bend)).r * 0.32 + g(vec3(a.x / 15.0, 0.13, a.y / 2.6 + bend * 2.0)).r * 0.18;
        let where_ = g(vec3(q.x / 160.0, 0.5 + said.air.w * 0.31, q.y / 160.0)).a;
        let d = saturate((n + where_ * 0.5 - mix(1.06, 0.62, said.veil.x)) * 1.5); let c = dot(way, said.sun.xyz);
        let much = (1.0 - exp(-d * d * 1.5 / max(way.y + 0.25, 0.2))); let u = said.sun.y;
        let lit = through(9.0, u) * (lobe(c, 0.75) * 0.55 + 0.055 + lobe(c, -0.2) * 0.2) + again(9.0, u) * 2.2;
        let front = look(way, s, 0.5); let seen = front.light + front.comes * lit; light = mix(light, seen, much * 0.9); bare *= 1.0 - much * 0.8;
    }
    // Heaps.
    let a = ball(said.air.y, way.y, GROUND + said.heaps.y).y; let b = ball(said.air.y, way.y, GROUND + said.heaps.y + said.heaps.z).y;
    if (said.heaps.x > 0.0 && a < 130.0 && !under) {
        let end = min(b, a + 22.0); let n = mix(80.0, 56.0, saturate(way.y)); let step = (end - a) / n; let c = dot(way, said.sun.xyz); let u = said.sun.y;
        var comes = 1.0; var got = vec3(0.0); var deep = 0.0; var w = 0.0;
        let from_sky = again(2.0, u) * 4.0 * PI * 0.5 + vec3(0.0); 
        let day = through(said.heaps.y + said.heaps.z * 0.5, u); let ground = (day * max(u, 0.0) * 0.5 + from_sky * 0.3) * vec3(0.16, 0.15, 0.12) / PI * (1.0 - said.heaps.x * 0.7);
        for (var i = 0.0; i < n; i += 1.0) {
            let s = a + (i + luck) * step; let p = way * s + vec3(0.0, said.air.y, 0.0); let high = length(p + vec3(0.0, GROUND, 0.0)) - GROUND;
            let d = thick(p, high, true); if (d <= 0.0) { continue; }
            let h = saturate((high - said.heaps.y) / said.heaps.z); let lost = d * DENSE * said.heaps.w; let gone = exp(-lost * step); let dark = shade(p, high, luck);
            var lit = vec3(0.0); var x = 1.0; var y = 1.0; var z = 1.0;
            for (var o = 0; o < 4; o++) { lit += day * y * exp(-dark * x) * mix(lobe(c * z, 0.8 * z), lobe(c * z, -0.25 * z), 0.35); x *= 0.42; y *= 0.52; z *= 0.5; }
            let open = mix(0.25, 1.0, h) * mix(1.0, 0.55, saturate(d));
            let all = lit * 1.25 + from_sky / PI * 0.55 * open + ground * (1.0 - h);
            got += comes * (1.0 - gone) * all; deep += comes * (1.0 - gone) * s; w += comes * (1.0 - gone); comes *= gone; if (comes < 0.005) { comes = 0.0; break; }
        }
        if (w > 0.0) { let front = look(way, deep / w, 0.5); let far = smoothstep(130.0, 60.0, a); light = mix(light, light * comes + front.light * w + front.comes * got, far); bare *= mix(1.0, comes, far); }
    }
    light *= said.sun.w;
    // The sun itself, or the moon with its darker seas.
    if (said.more.x > 0.0 && !under) {
        let off = length(way - said.sun.xyz);
        if (said.veil.w > 0.0) { let n = g(way * 2.9 + 0.3).r; light += bare * (smoothstep(0.0165, 0.0145, off) * mix(1.4, 3.6, smoothstep(0.35, 0.6, n)) + 0.05 * exp(-off * 16.0)) * clear.comes; }
        else { light += bare * clear.comes * (smoothstep(0.0095, 0.0065, off) * 50.0 + 1.6 * exp(-off * 45.0) + 0.22 * exp(-off * 9.0)); }
    }
    // Farther off than clouds are drawn it is as grey as they are, and the ground there is darker the nearer it is.
    let grey = smoothstep(0.55, 1.0, said.heaps.x) * (1.0 - smoothstep(0.0, 0.07, way_in.y));
    light = mix(light, dot(light, vec3(0.2126, 0.7152, 0.0722)) * vec3(0.5, 0.52, 0.56), grey);
    if (under) { light *= mix(1.0, 0.4, saturate(-way_in.y * 2.5)); }
    return light;
}
const TURNS = array<u32, 16>(0u, 10u, 2u, 8u, 5u, 15u, 7u, 13u, 1u, 11u, 3u, 9u, 4u, 14u, 6u, 12u);
// One dot of every sixteen, on all six sides.
@compute @workgroup_size(8, 8)
fn draw(@builtin(global_invocation_id) id: vec3<u32>) {
    let wide = said.draw.x; if (any(id.xy >= vec2(wide / 4u))) { return; }
    let n = TURNS[said.draw.y]; let at = id.xy * 4u + vec2(n % 4u, n / 4u);
    let q = (vec2<f32>(at) + 0.5) / f32(wide) * 2.0 - 1.0; var way: vec3<f32>;
    switch (id.z) { case 0u: { way = vec3(1.0, -q.y, -q.x); } case 1u: { way = vec3(-1.0, -q.y, q.x); } case 2u: { way = vec3(q.x, 1.0, q.y); } case 3u: { way = vec3(q.x, -1.0, -q.y); } case 4u: { way = vec3(q.x, -q.y, 1.0); } default: { way = vec3(-q.x, -q.y, -1.0); } }
    // Cube maps are left-handed.
    let to = normalize(way) * vec3(1.0, 1.0, -1.0);
    let now = clamp(sky(to, fract(mixed(vec3(at, id.z)).x + f32(said.draw.z) * 0.618034)), vec3(0.0), vec3(said.more.y));
    let k = (id.z * wide + at.y) * wide + at.x; let was = had[k]; let old = vec3(unpack2x16float(was.x), unpack2x16float(was.y).x);
    let all = mix(old, now, 1.0 / f32(said.draw.z + 1u));
    if (said.draw.w > 0u) { for (var y = 0u; y < 4u; y++) { for (var x = 0u; x < 4u; x++) { textureStore(out, id.xy * 4u + vec2(x, y), id.z, vec4(all, 1.0)); } } }
    had[k] = vec2(pack2x16float(all.rg), pack2x16float(vec2(all.b, 0.0)));
    textureStore(out, at, id.z, vec4(all, 1.0));
}
