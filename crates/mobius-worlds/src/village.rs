//! A village: its middle where the ground suits it, streets that find their way out from there, and houses along them,
//! each facing its street on ground made level for it. All of it is found with the plan, so every square has the same.
use crate::chance::{far, part, soft};
use crate::plan::Plan;
use crate::recipe::{Near, Village};
use serde::Serialize;

/// What its houses are called in ids.
pub(crate) const HOUSE: &str = "houses";
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct House {
    pub id: String,
    pub at: [f64; 3],
    /// How it is turned (radians): at 0 its front looks along -y.
    pub turn: f64,
    /// Metres along its front, and from front to back.
    pub wide: f64,
    pub deep: f64,
    pub floors: u32,
    /// Its own chance, for whoever draws it: its roof, its colours, where its windows are.
    pub chance: u32,
    #[serde(skip_serializing_if = "std::ops::Not::not")]
    pub by_hand: bool,
}
impl House {
    /// From its middle to its corners.
    pub(crate) fn reach(&self) -> f64 {
        far(self.wide, self.deep) / 2.0
    }
    /// Where along its front its door is, from its middle.
    #[must_use]
    pub fn door(&self) -> f64 {
        (f64::from((self.chance >> 3) % 3) - 1.0) * self.wide * 0.24
    }
    /// Where a point is as the house has it: along its front, and back from its middle.
    fn within(&self, x: f64, y: f64) -> [f64; 2] {
        let (c, s) = (libm::cos(self.turn), libm::sin(self.turn));
        let (dx, dy) = (x - self.at[0], y - self.at[1]);
        [dx * c + dy * s, dy * c - dx * s]
    }
    /// How far the ground is walked bare there, 0 to 1: round its walls, and from its door to the street.
    pub(crate) fn walked(&self, x: f64, y: f64) -> f64 {
        let [u, v] = self.within(x, y);
        let front = -self.deep / 2.0 - v;
        let way = (1.0 - soft(0.45, 0.85, (u - self.door()).abs())) * (1.0 - soft(2.6, 4.2, front)) * soft(-0.5, 0.0, front);
        way.max(0.6 * (1.0 - soft(0.2, 1.3, self.off(x, y))))
    }
    /// Metres from its walls; less than 0 inside.
    pub(crate) fn off(&self, x: f64, y: f64) -> f64 {
        let [u, v] = self.within(x, y);
        let (u, v) = (u.abs() - self.wide / 2.0, v.abs() - self.deep / 2.0);
        far(u.max(0.0), v.max(0.0)) + u.max(v).min(0.0)
    }
}

impl Plan {
    /// Finds the village and builds it.
    pub(crate) fn settle(&mut self) {
        let Some(v) = self.recipe.village.clone().filter(|v| v.houses > 0) else { return };
        let mut houses = vec![];
        // Houses fill about this far round its middle.
        let spread = (f64::from(v.houses).sqrt() * (6.5 + v.apart * 0.9)).min(self.half * 0.8);
        if let Some(middle) = v.at.filter(|p| self.suits(p[0], p[1])).or_else(|| self.middle(&v, spread)) {
            self.streets_of(&v, middle, spread);
            houses = self.seats(&v, middle, spread);
        }
        let hand = &self.recipe.hand;
        houses.retain(|h| !hand.moved.contains_key(&h.id) && !hand.gone.contains(&h.id));
        for (id, at) in &hand.moved {
            if self.inside(at[0], at[1]) && !hand.gone.contains(id) && let Some(cell) = cell_of(id) {
                let street = self.beside(at[0], at[1]).unwrap_or([at[0], at[1] - 1.0]);
                houses.push(self.house(&v, cell, *at, street, true));
            }
        }
        self.build(houses);
    }
    fn chance_of(&self) -> i64 {
        self.recipe.chance.wrapping_mul(31) ^ 0x5e7
    }
    /// Dry, and inside.
    fn suits(&self, x: f64, y: f64) -> bool {
        self.inside(x, y) && self.water().is_none_or(|w| self.raw(x, y) > w + 0.8)
    }
    /// Where it suits a village best: level and dry for a way round, and near what it should be near.
    fn middle(&self, v: &Village, spread: f64) -> Option<[f64; 2]> {
        const ACROSS: i64 = 36;
        let at = |i: i64| (i as f64 / ACROSS as f64 * 2.0 - 1.0) * self.half * 0.86;
        let round: Vec<[f64; 2]> = (0..16).map(|k| { let (a, r) = (f64::from(k) * 2.4, spread * (0.25 + 0.05 * f64::from(k))); [r * libm::cos(a), r * libm::sin(a)] }).collect();
        let mut best: Option<(f64, [f64; 2])> = None;
        for j in 0..=ACROSS {
            for i in 0..=ACROSS {
                let [x, y] = [at(i), at(j)];
                if !self.suits(x, y) {
                    continue;
                }
                let z = self.raw(x, y);
                let (mut uneven, mut shore) = (0.0, false);
                for d in &round {
                    let (p, q) = (x + d[0], y + d[1]);
                    if self.suits(p, q) {
                        uneven += (self.raw(p, q) - z).abs() / far(d[0], d[1]);
                    } else {
                        shore |= self.inside(p, q);
                        uneven += 0.25;
                    }
                }
                // A little towards the middle of the place, where it is seen.
                let mut cost = uneven / round.len() as f64 * 8.0 + far(x, y) / self.half * 0.35;
                match v.near {
                    Some(Near::Water) if !shore => cost += 3.0,
                    Some(Near::Path) => cost += self.beside(x, y).map_or(3.0, |p| far(p[0] - x, p[1] - y) / spread),
                    _ => {}
                }
                if best.is_none_or(|b| cost < b.0) {
                    best = Some((cost, [x, y]));
                }
            }
        }
        best.map(|b| b.1)
    }
    /// The nearest place on any path, however far off.
    fn beside(&self, x: f64, y: f64) -> Option<[f64; 2]> {
        self.tracks().iter().flat_map(|t| &t.points).map(|p| [p[0], p[1]]).min_by(|a, b| far(a[0] - x, a[1] - y).total_cmp(&far(b[0] - x, b[1] - y)))
    }
    fn streets_of(&mut self, v: &Village, middle: [f64; 2], spread: f64) {
        let c = self.chance_of();
        let mut ends = vec![];
        // The way in: from the nearest path there is.
        if let Some(p) = self.beside(middle[0], middle[1]) {
            ends.push(p);
        }
        let many = (v.houses / 6).clamp(2, 9);
        let first = part(&[c, 1]);
        for k in 0..many {
            let a = (first + (f64::from(k) + 0.35 * part(&[c, 2, i64::from(k)])) / f64::from(many)) * std::f64::consts::TAU;
            // Shorter where the ground gives out.
            if let Some(p) = [1.0, 0.8, 0.6, 0.4].map(|r| [middle[0] + libm::cos(a) * spread * r, middle[1] + libm::sin(a) * spread * r]).into_iter().find(|p| self.suits(p[0], p[1])) {
                ends.push(p);
            }
        }
        self.streets(middle, &ends, v.street);
    }
    /// One house: how it looks goes by its name alone.
    fn house(&self, v: &Village, (i, j): (i64, i64), at: [f64; 2], street: [f64; 2], by_hand: bool) -> House {
        let c = self.chance_of();
        let p = |k: i64| part(&[i, j, c, k]);
        let round = |x: f64| (x * 10.0).round() / 10.0;
        let wide = round(7.4 + (p(1) - 0.4) * 6.0 * v.vary);
        let deep = round(5.8 + (p(2) - 0.4) * 3.4 * v.vary);
        // Its front looks at the street.
        let turn = libm::atan2(street[1] - at[1], street[0] - at[0]) + std::f64::consts::FRAC_PI_2;
        let floors = if p(3) < 0.55 * v.vary + 0.1 { 2 } else { 1 };
        // As high as the ground is on the whole where it stands, and towards the street's height.
        let r = far(wide, deep) / 2.0;
        let corners = [(r, 0.0), (-r, 0.0), (0.0, r), (0.0, -r), (0.0, 0.0)].map(|(x, y)| self.raw(at[0] + x * 0.7, at[1] + y * 0.7));
        let z = corners.iter().sum::<f64>() / corners.len() as f64;
        House { id: format!("{HOUSE}_{i}_{j}"), at: [at[0], at[1], z], turn, wide, deep, floors, chance: (p(4) * 4_294_967_295.0) as u32, by_hand }
    }
    /// Along every street, on both sides, those nearest the middle first.
    fn seats(&self, v: &Village, middle: [f64; 2], spread: f64) -> Vec<House> {
        let mut places: Vec<(f64, [f64; 2], [f64; 2], f64)> = vec![];
        for t in self.tracks() {
            let mut gone = 0.0;
            for w in t.points.windows(2) {
                let (a, b) = (w[0], w[1]);
                let long = far(b[0] - a[0], b[1] - a[1]);
                gone += long;
                if long < 1e-6 || gone < 1.5 {
                    continue;
                }
                gone = 0.0;
                let d = far(a[0] - middle[0], a[1] - middle[1]);
                if d > spread * 1.35 {
                    continue;
                }
                let side = [-(b[1] - a[1]) / long, (b[0] - a[0]) / long];
                places.extend([1.0, -1.0].map(|s| (d, [a[0], a[1]], [side[0] * s, side[1] * s], t.wide)));
            }
        }
        places.sort_by(|a, b| a.0.total_cmp(&b.0).then(a.1[0].total_cmp(&b.1[0])).then(a.1[1].total_cmp(&b.1[1])).then(a.2[0].total_cmp(&b.2[0])).then(a.2[1].total_cmp(&b.2[1])));
        let mut out: Vec<House> = vec![];
        for (_, on, side, wide) in places {
            if out.len() >= v.houses as usize {
                break;
            }
            // Which house it is goes by the square of 3 m its street side is in: the same one, whatever else changes.
            let cell = |x: f64| (x / 3.0).round() as i64;
            let name = (cell(on[0] + side[0] * 4.0), cell(on[1] + side[1] * 4.0));
            let back = self.house(v, name, on, [on[0] - side[0], on[1] - side[1]], false).deep / 2.0 + wide / 2.0 + 1.3 + 1.6 * part(&[name.0, name.1, self.chance_of(), 7]) * v.vary;
            let at = [on[0] + side[0] * back, on[1] + side[1] * back];
            let h = self.house(v, name, at, on, false);
            if self.fits(v, &h, &out) {
                out.push(h);
            }
        }
        out
    }
    fn fits(&self, v: &Village, h: &House, others: &[House]) -> bool {
        let (c, s) = (libm::cos(h.turn), libm::sin(h.turn));
        // Its corners, the middles of its sides and its own middle.
        let round: Vec<[f64; 2]> = (0..9).map(|k| { let (u, w) = (f64::from(k % 3 - 1) * h.wide / 2.0, f64::from(k / 3 - 1) * h.deep / 2.0); [h.at[0] + u * c - w * s, h.at[1] + u * s + w * c] }).collect();
        let hand = &self.recipe.hand;
        let cleared = hand.dabs.iter().rev().find(|d| d.what.as_ref().is_none_or(|w| w == HOUSE) && far(h.at[0] - d.at[0], h.at[1] - d.at[1]) < d.r).is_some_and(|d| !d.more);
        !cleared
            && others.iter().all(|o| o.id != h.id && far(o.at[0] - h.at[0], o.at[1] - h.at[1]) > (o.wide.min(o.deep) + h.wide.min(h.deep)) / 2.0 + v.apart * 0.5 && !round.iter().any(|p| o.off(p[0], p[1]) < v.apart) && !corners(o).iter().any(|p| h.off(p[0], p[1]) < v.apart))
            && round.iter().all(|p| self.suits(p[0], p[1]) && (self.raw(p[0], p[1]) - h.at[2]).abs() < 2.0 && self.nearest(p[0], p[1]).is_none_or(|n| n.0 > 0.5))
            && hand.stands.iter().all(|q| h.off(q[0], q[1]) > q[2] + 0.5)
    }
}
fn corners(h: &House) -> [[f64; 2]; 4] {
    let (c, s) = (libm::cos(h.turn), libm::sin(h.turn));
    [(1.0, 1.0), (-1.0, 1.0), (-1.0, -1.0), (1.0, -1.0)].map(|(a, b)| { let (u, w) = (a * h.wide / 2.0, b * h.deep / 2.0); [h.at[0] + u * c - w * s, h.at[1] + u * s + w * c] })
}
/// The square a house's id was made of.
fn cell_of(id: &str) -> Option<(i64, i64)> {
    let mut parts = id.strip_prefix(HOUSE)?.strip_prefix('_')?.split('_');
    let out = (parts.next()?.parse().ok()?, parts.next()?.parse().ok()?);
    parts.next().is_none().then_some(out)
}
