// Light that bounces (bounce.rs). Each place of a grid round the one you play has the light that comes to it from six
// sides. A few rays go out from every place each time, all the same ways, and what they meet was lit by the light the grid
// had before: so it goes on bouncing, and follows a sun that moves and a door that opens.
struct Lamp { at: vec4<f32>, hue: vec4<f32> }
struct Now {
    // The ways the rays go are turned by this every time.
    turn: mat3x3<f32>,
    sky: mat3x3<f32>,
    sun: vec4<f32>, // The way to it, and how large a cell is in metres.
    shine: vec4<f32>, // Its light, and how much the sky gives.
    low: vec4<f32>, // The grid's low corner in the numbers of the screen.
    slot: vec4<u32>, // Which slot its first block is in, and the time.
    how: vec4<u32>, // Everything is written; how many times count at most; rays; lamps.
    lamps: array<Lamp, 8>,
}
const N = vec3<u32>(128u, 48u, 128u);
const BLOCKS = vec3<u32>(8u, 3u, 8u);
const FAR = 1e9;
@group(0) @binding(0) var<uniform> now: Now;
// What fills each cell: nothing, or its colour, and over 1 in the last eight bits how much it gives off.
@group(0) @binding(1) var<storage, read> cells: array<u32>;
// Six sides of each cell, and how many times it was worked out.
@group(0) @binding(2) var<storage, read_write> light: array<vec2<u32>>;
@group(0) @binding(3) var seen: texture_storage_3d<rgba16float, write>;
@group(0) @binding(4) var sky: texture_cube<f32>;
@group(0) @binding(5) var smooth_sky: sampler;

fn inside(c: vec3<i32>) -> bool { return all(c >= vec3(0)) && all(c < vec3<i32>(N)); }
// Blocks stay in their slot while the grid goes along: only what comes new into it is put in.
fn index(c: vec3<u32>) -> u32 {
    let b = (c / 16u + now.slot.xyz) % BLOCKS;
    let i = c % 16u;
    return (b.x + (b.y + b.z * BLOCKS.y) * BLOCKS.x) * 4096u + i.x + (i.y + i.z * 16u) * 16u;
}
fn cell(c: vec3<i32>) -> u32 { if (!inside(c)) { return 0u; } return cells[index(vec3<u32>(c))]; }
fn colour(v: u32) -> vec3<f32> { let c = vec3(f32(v & 255u), f32((v >> 8u) & 255u), f32((v >> 16u) & 255u)) / 255.0; return c * c; }
fn off(v: u32) -> vec3<f32> { let a = v >> 24u; if (a < 2u) { return vec3(0.0); } return colour(v) * exp2(f32(a - 2u) / 16.0 - 4.0); }
fn back(v: u32) -> vec3<f32> { if ((v >> 24u) > 1u) { return vec3(0.5); } return colour(v); }
fn stored(i: u32, side: u32) -> vec4<f32> { let p = light[i * 6u + side]; return vec4(unpack2x16float(p.x), unpack2x16float(p.y)); }

struct Hit { cell: vec3<i32>, out: vec3<i32>, what: u32, far: f32 }
// The first filled cell that way, going from cell to cell; `from` and `far` are in cells.
fn meets(from_in: vec3<f32>, way: vec3<f32>, most: f32) -> Hit {
    var c = vec3<i32>(floor(from_in));
    let step_by = vec3<i32>(sign(way));
    let gap = abs(1.0 / max(abs(way), vec3(1e-6)));
    let part = from_in - floor(from_in);
    var next = select(part, 1.0 - part, way > vec3(0.0)) * gap;
    for (var i = 0; i < 300; i++) {
        var out: vec3<i32>;
        var far: f32;
        if (next.x < next.y && next.x < next.z) { far = next.x; next.x += gap.x; c.x += step_by.x; out = vec3(-step_by.x, 0, 0); }
        else if (next.y < next.z) { far = next.y; next.y += gap.y; c.y += step_by.y; out = vec3(0, -step_by.y, 0); }
        else { far = next.z; next.z += gap.z; c.z += step_by.z; out = vec3(0, 0, -step_by.z); }
        if (far > most || !inside(c)) { break; }
        let what = cells[index(vec3<u32>(c))];
        if (what != 0u) { return Hit(c, out, what, far); }
    }
    return Hit(c, vec3(0), 0u, FAR);
}
fn side_of(out: vec3<i32>) -> u32 { if (out.x != 0) { return select(0u, 3u, out.x < 0); } if (out.y != 0) { return select(1u, 4u, out.y < 0); } return select(2u, 5u, out.z < 0); }

// The light that comes from that way, in thousands of candelas a square metre.
fn comes(from_in: vec3<f32>, way: vec3<f32>, luck: u32) -> vec3<f32> {
    let hit = meets(from_in, way, FAR);
    if (hit.what == 0u) { return textureSampleLevel(sky, smooth_sky, now.sky * way * vec3(1.0, 1.0, -1.0), 0.0).rgb * now.shine.w; }
    let at = from_in + way * hit.far;
    let out = vec3<f32>(hit.out);
    // A little out of it, so that it does not shade itself.
    let over = at + out * 0.02;
    var got = vec3(0.0);
    let front = hit.cell + hit.out;
    if (inside(front)) { got = stored(index(vec3<u32>(front)), side_of(hit.out)).rgb; }
    let steep = dot(out, now.sun.xyz);
    if (steep > 0.0 && any(now.shine.rgb > vec3(0.0)) && meets(over, now.sun.xyz, FAR).what == 0u) { got += now.shine.rgb * steep / 3.14159; }
    if (now.how.w > 0u) {
        // One of the lamps each time, as if it were all of them.
        let lamp = now.lamps[luck % now.how.w];
        let to = (lamp.at.xyz - now.low.xyz) / now.sun.w - over;
        let far = length(to);
        let metres = far * now.sun.w;
        let falls = dot(out, to) / max(far, 1e-3);
        if (falls > 0.0 && metres < lamp.at.w && meets(over, to / far, far - 1.8).what == 0u) {
            let end = saturate(1.0 - pow(metres / lamp.at.w, 4.0));
            got += lamp.hue.rgb * f32(now.how.w) * falls * end * end / (3.14159 * max(metres * metres, 0.05));
        }
    }
    return off(hit.what) + back(hit.what) * got;
}
fn nearby(c: vec3<i32>) -> bool {
    for (var z = -1; z < 2; z++) { for (var y = -1; y < 2; y++) { for (var x = -1; x < 2; x++) { if (cell(c + vec3(x, y, z)) != 0u) { return true; } } } }
    return false;
}
const SIDES = array<vec3<i32>, 6>(vec3(1, 0, 0), vec3(0, 1, 0), vec3(0, 0, 1), vec3(-1, 0, 0), vec3(0, -1, 0), vec3(0, 0, -1));

// Each place has ways of its own, so that what it guesses wrong is other than what its neighbours do, and evens out.
fn spun(seed: u32) -> mat3x3<f32> {
    let r = mixed(vec3(seed * 1664525u + 1013904223u, seed * 22695477u + 1u, seed * 134775813u + 7u));
    let q = vec4(sqrt(1.0 - r.x) * sin(6.2831853 * r.y), sqrt(1.0 - r.x) * cos(6.2831853 * r.y), sqrt(r.x) * sin(6.2831853 * r.z), sqrt(r.x) * cos(6.2831853 * r.z));
    return mat3x3(
        1.0 - 2.0 * (q.y * q.y + q.z * q.z), 2.0 * (q.x * q.y + q.z * q.w), 2.0 * (q.x * q.z - q.y * q.w),
        2.0 * (q.x * q.y - q.z * q.w), 1.0 - 2.0 * (q.x * q.x + q.z * q.z), 2.0 * (q.y * q.z + q.x * q.w),
        2.0 * (q.x * q.z + q.y * q.w), 2.0 * (q.y * q.z - q.x * q.w), 1.0 - 2.0 * (q.x * q.x + q.y * q.y));
}

fn mixed(seed: vec3<u32>) -> vec3<f32> {
    var v = seed;
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    v ^= v >> vec3(16u);
    v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
    return vec3<f32>(v >> vec3(8u)) / 16777216.0;
}
// As a number of 16 bits holds it. Cards round such numbers each in their own way, and what is averaged for long drifts
// with it: so it is rounded here, up as often as down.
fn halved(v: vec3<f32>, seed: u32) -> vec3<f32> {
    let step = exp2(vec3<f32>(max(frexp(v).exp - 11, vec3(-24))));
    return min(floor(v / step + mixed(vec3(seed * 1664525u + 1013904223u, seed * 22695477u + 1u, seed * 134775813u + 7u))) * step, vec3(65504.0));
}

fn work(c: vec3<u32>) {
    let i = index(c);
    let near = nearby(vec3<i32>(c));
    let had = stored(i, 0u).a;
    // In the open air light changes little from place to place, and only what moves there is lit by it.
    if (!near && had > 0.0 && (c.x / 2u + c.y / 2u + c.z / 2u + now.slot.w / 8u) % 4u != 0u) { return; }
    var all: array<vec3<f32>, 6>;
    let many = now.how.z;
    let from_in = vec3<f32>(c) + 0.5;
    let own = spun(i);
    for (var r = 0u; r < many; r++) {
        // Spread evenly over a ball.
        let z = 1.0 - (2.0 * f32(r) + 1.0) / f32(many);
        let a = f32(r) * 2.3999632;
        let w = sqrt(1.0 - z * z);
        let way = own * now.turn * vec3(w * cos(a), w * sin(a), z);
        // Never so much at once that one ray is seen.
        let got = min(comes(from_in, way, r + now.slot.w), vec3(60.0)) * 4.0 / f32(many);
        for (var s = 0u; s < 3u; s++) { let much = way[s]; if (much > 0.0) { all[s] += got * much; } else { all[s + 3u] -= got * much; } }
    }
    let times = min(had + 1.0, f32(now.how.y));
    for (var s = 0u; s < 6u; s++) {
        let v = mix(stored(i, s).rgb, all[s], 1.0 / times);
        let k = halved(v, i * 6u + s + now.slot.w * 7919u);
        light[i * 6u + s] = vec2(pack2x16float(k.rg), pack2x16float(vec2(k.b, times)));
    }
}
// What a side of something in this cell is lit by. In a filled cell it is the light just outside it on that side, and beside
// a wall the darker of what is round it, so that no light comes through.
fn empty(c: vec3<i32>) -> bool { return inside(c) && cells[index(vec3<u32>(c))] == 0u; }
// The light of an empty cell, evened out with those beside it that nothing stands between.
fn even(c: vec3<i32>, s: u32) -> vec3<f32> {
    let u = SIDES[(s + 1u) % 3u];
    let v = SIDES[(s + 2u) % 3u];
    var all = stored(index(vec3<u32>(c)), s).rgb * 4.0;
    var much = 4.0;
    var open: array<bool, 4>;
    var ways = array<vec3<i32>, 4>(u, v, -u, -v);
    for (var i = 0u; i < 4u; i++) { open[i] = empty(c + ways[i]); if (open[i]) { all += stored(index(vec3<u32>(c + ways[i])), s).rgb * 2.0; much += 2.0; } }
    for (var i = 0u; i < 4u; i++) { let to = c + ways[i] + ways[(i + 1u) % 4u]; if (open[i] && open[(i + 1u) % 4u] && empty(to)) { all += stored(index(vec3<u32>(to)), s).rgb; much += 1.0; } }
    return all / much;
}
fn shown(c: vec3<i32>, s: u32) -> vec3<f32> {
    if (cell(c) == 0u) { return even(c, s); }
    let out = SIDES[s];
    let front = c + out;
    if (empty(front)) { return even(front, s); }
    var least = vec3(0.0);
    var much = FAR;
    let u = SIDES[(s + 1u) % 3u];
    let v = SIDES[(s + 2u) % 3u];
    // Across the corners too: where two walls and a ceiling meet, the room's own cell is only that way.
    var ways = array<vec3<i32>, 8>(u, v, -u, -v, u + v, v - u, -u - v, u - v);
    for (var t = 0u; t < 8u; t++) {
        var to = c + ways[t];
        if (!empty(to)) { to += out; }
        if (!empty(to)) { continue; }
        let it = even(to, s);
        let bright = dot(it, vec3(0.3, 0.6, 0.1));
        if (bright < much) { much = bright; least = it; }
    }
    return least;
}
fn show(c: vec3<u32>) {
    for (var s = 0u; s < 6u; s++) { textureStore(seen, vec3(c.x, c.y + (s / 3u) * N.y, c.z + (s % 3u) * N.z), vec4(shown(vec3<i32>(c), s), 1.0)); }
}
// One in eight places each time.
@compute @workgroup_size(4, 4, 4)
fn bounce(@builtin(global_invocation_id) id: vec3<u32>) {
    let t = now.slot.w;
    let c = id * 2u + vec3(t & 1u, (t >> 1u) & 1u, (t >> 2u) & 1u);
    if (cells[index(c)] == 0u) { work(c); }
    show(c);
}
@compute @workgroup_size(4, 4, 4)
fn whole(@builtin(global_invocation_id) id: vec3<u32>) { show(id); }
