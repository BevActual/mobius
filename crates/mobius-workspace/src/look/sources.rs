//! Designs and decks laid out as their apps lay them out: `apps/desktop/src/apps/design/design-format.ts` for designs, and for
//! decks `slides-format.ts` with the slide's look in `styles.css` and `slides.css` (`.slide-face` and `.slide-box`).
use serde_json::{Map, Value};

use super::{Align, Item, Kind, Measure, Page, Rgba, Words, set_words};

fn num(o: &Map<String, Value>, key: &str, default: f32) -> f32 {
    o.get(key).and_then(Value::as_f64).filter(|n| n.is_finite()).map_or(default, |n| n as f32)
}

fn text(o: &Map<String, Value>, key: &str) -> Option<String> {
    o.get(key).and_then(Value::as_str).map(str::to_owned)
}

/// A design's colours: `#…` or `style:<name>`, in the frame's mode.
struct Styles {
    styles: Vec<(String, Rgba, Map<String, Value>)>,
}

impl Styles {
    fn new(doc: &Value) -> Styles {
        let styles = doc["styles"].as_array().into_iter().flatten().filter_map(|s| {
            let o = s.as_object()?;
            Some((text(o, "name")?, Rgba::hex(o.get("color")?.as_str()?).unwrap_or(Rgba::BLACK), o.get("modes").and_then(Value::as_object).cloned().unwrap_or_default()))
        }).collect();
        Styles { styles }
    }

    fn colour(&self, v: Option<&Value>, mode: Option<&str>) -> Option<Rgba> {
        let s = v?.as_str()?.trim();
        if s == "transparent" {
            return None;
        }
        if let Some(name) = s.strip_prefix("style:") {
            let (_, c, modes) = self.styles.iter().find(|(n, _, _)| n == name)?;
            return Some(mode.and_then(|m| modes.get(m)).and_then(Value::as_str).and_then(Rgba::hex).unwrap_or(*c));
        }
        Rgba::hex(s).filter(|c| c.3 > 0)
    }

    /// A gradient seen as the middle of its two colours.
    fn paint(&self, o: &Map<String, Value>, default: Option<Rgba>, mode: Option<&str>) -> Option<Rgba> {
        if let Some(g) = o.get("gradient").and_then(Value::as_object)
            && let (Some(a), Some(b)) = (self.colour(g.get("from"), mode), self.colour(g.get("to"), mode))
        {
            return Some(a.mix(b));
        }
        match o.get("fill") {
            Some(v) => self.colour(Some(v), mode),
            None => default,
        }
    }
}

fn kind_of(t: &str) -> Kind {
    match t {
        "rect" => Kind::Rect,
        "ellipse" => Kind::Ellipse,
        "text" => Kind::Text,
        "line" => Kind::Line,
        "image" => Kind::Image,
        _ => Kind::Other,
    }
}

fn align_of(o: &Map<String, Value>) -> Align {
    match o.get("align").and_then(Value::as_str) {
        Some("center") => Align::Center,
        Some("right") => Align::Right,
        _ => Align::Left,
    }
}

/// One layer as an item, its own words set as Design sets them.
fn layer(o: &Map<String, Value>, styles: &Styles, text_styles: &[Map<String, Value>], mode: Option<&str>, placed: bool, exists: &dyn Fn(&str) -> bool) -> Item {
    let t = o.get("type").and_then(Value::as_str).unwrap_or("rect");
    let kind = kind_of(t);
    let mut item = Item::new(text(o, "id").unwrap_or_default(), text(o, "name").unwrap_or_default(), kind, num(o, "x", 0.0), num(o, "y", 0.0), num(o, "w", 100.0), num(o, "h", 100.0));
    let shape_default = matches!(t, "rect" | "ellipse") || (t == "path" && o.get("closed") == Some(&Value::Bool(true)));
    item.fill = styles.paint(o, shape_default.then_some(Rgba(0xd9, 0xd9, 0xde, 255)), mode);
    if kind == Kind::Text {
        item.fill = item.fill.filter(|_| o.contains_key("fill"));
    }
    item.radius = num(o, "radius", 0.0);
    item.opacity = num(o, "opacity", 1.0);
    let sw = num(o, "strokeWidth", 0.0);
    if sw > 0.0 && let Some(c) = styles.colour(o.get("stroke"), mode) {
        item.stroke = Some((c, sw));
    }
    item.flip = o.get("flip") == Some(&Value::Bool(true));
    item.placed = placed;
    if kind == Kind::Image {
        item.missing = o.get("src").and_then(Value::as_str).is_none_or(|s| !exists(s));
    }
    if kind == Kind::Text {
        let style = o.get("textStyle").and_then(Value::as_str).and_then(|n| text_styles.iter().find(|s| s.get("name").and_then(Value::as_str) == Some(n)));
        let pick = |key: &str, default: f32| style.map_or_else(|| num(o, key, default), |s| num(s, key, num(o, key, default)));
        let mut words = text(o, "text").unwrap_or_else(|| "Text".into());
        match o.get("case").and_then(Value::as_str) {
            Some("upper") => words = words.to_uppercase(),
            Some("lower") => words = words.to_lowercase(),
            _ => {}
        }
        let auto = o.get("autoSize").and_then(Value::as_str);
        item.words = Some(Words {
            text: words,
            size: pick("size", 16.0),
            weight: pick("weight", 400.0),
            line_height: pick("lineHeight", 1.25),
            color: styles.colour(o.get("color"), mode).unwrap_or(Rgba(0x1d, 0x1d, 0x1f, 255)),
            align: align_of(o),
            pad_x: 0.0,
            pad_y: 0.0,
            middle: false,
            grows: auto.is_some(),
            one_line: auto == Some("width"),
        });
    }
    item
}

/// Each frame of a design as a page.
pub fn design(doc: &Value, exists: &dyn Fn(&str) -> bool) -> Vec<Page> {
    let styles = Styles::new(doc);
    let text_styles: Vec<Map<String, Value>> = doc["textStyles"].as_array().into_iter().flatten().filter_map(|s| s.as_object().cloned()).collect();
    let frames: Vec<&Map<String, Value>> = doc["frames"].as_array().into_iter().flatten().filter_map(Value::as_object).collect();
    let mut pages = Vec::new();
    for f in &frames {
        let mode = f.get("mode").and_then(Value::as_str);
        let w = num(f, "w", 393.0);
        let h = num(f, "h", 852.0);
        let laid = f.get("layout").is_some_and(Value::is_object);
        let groups: Vec<&Map<String, Value>> = f.get("groups").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object).collect();
        let in_layout = |g: Option<&str>| -> bool {
            // A layer is placed by an auto layout when its group, or a group it sits in, has one.
            let mut at = g;
            let mut steps = 0;
            while let Some(id) = at {
                let Some(group) = groups.iter().find(|x| x.get("id").and_then(Value::as_str) == Some(id)) else { return false };
                if group.get("layout").is_some_and(Value::is_object) {
                    return true;
                }
                at = group.get("parent").and_then(Value::as_str);
                steps += 1;
                if steps > 20 {
                    return false;
                }
            }
            false
        };
        let mut items = Vec::new();
        for c in f.get("children").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object) {
            if c.get("hidden") == Some(&Value::Bool(true)) {
                continue;
            }
            let placed = (laid && c.get("absolute") != Some(&Value::Bool(true))) || in_layout(c.get("group").and_then(Value::as_str)) || c.get("rotate").and_then(Value::as_f64).is_some_and(|r| r.abs() > 0.5);
            if c.get("type").and_then(Value::as_str) == Some("instance") {
                items.extend(instance(c, &frames, &styles, &text_styles, mode, exists));
                continue;
            }
            items.push(layer(c, &styles, &text_styles, mode, placed, exists));
        }
        let name = text(f, "name").unwrap_or_else(|| "Frame".into());
        let id = text(f, "id").unwrap_or_default();
        pages.push(Page { name: if id.is_empty() { name } else { format!("{name} · {id}") }, w, h, bg: styles.paint(f, Some(Rgba::WHITE), mode).unwrap_or(Rgba::WHITE), items, column_over: 0.0, small_text: 11.0 });
    }
    pages
}

/// A copy of a component: the component's layers scaled to the copy's box, with the copy's own words and colours.
fn instance(c: &Map<String, Value>, frames: &[&Map<String, Value>], styles: &Styles, text_styles: &[Map<String, Value>], mode: Option<&str>, exists: &dyn Fn(&str) -> bool) -> Vec<Item> {
    let id = text(c, "id").unwrap_or_default();
    let (x, y, w, h) = (num(c, "x", 0.0), num(c, "y", 0.0), num(c, "w", 100.0), num(c, "h", 40.0));
    let Some(comp) = c.get("of").and_then(Value::as_str).and_then(|of| frames.iter().find(|f| f.get("id").and_then(Value::as_str) == Some(of))) else {
        return vec![Item::new(id, text(c, "name").unwrap_or_default(), Kind::Other, x, y, w, h)];
    };
    let (cw, ch) = (num(comp, "w", w).max(1.0), num(comp, "h", h).max(1.0));
    let (sx, sy) = (w / cw, h / ch);
    let mut out = Vec::new();
    let mut back = Item::new(id.clone(), text(c, "name").or_else(|| text(comp, "name")).unwrap_or_default(), Kind::Rect, x, y, w, h);
    back.fill = styles.paint(comp, None, mode);
    back.radius = num(comp, "radius", 0.0);
    back.placed = true;
    if back.fill.is_some() {
        out.push(back);
    }
    let overrides = c.get("overrides").and_then(Value::as_object);
    let props = c.get("props").and_then(Value::as_object);
    for child in comp.get("children").and_then(Value::as_array).into_iter().flatten().filter_map(Value::as_object) {
        let mut o = child.clone();
        let cid = text(&o, "id").unwrap_or_default();
        if let Some(over) = overrides.and_then(|m| m.get(&cid)).and_then(Value::as_object) {
            for (k, v) in over {
                o.insert(k.clone(), v.clone());
            }
        }
        if let Some(bind) = o.get("bind").and_then(Value::as_object).and_then(|b| b.get("text")).and_then(Value::as_str).and_then(|p| props.and_then(|m| m.get(p))).and_then(Value::as_str) {
            o.insert("text".into(), Value::String(bind.to_owned()));
        }
        if let Some(shown) = o.get("show").and_then(Value::as_str).and_then(|p| props.and_then(|m| m.get(p))).and_then(Value::as_bool)
            && !shown
        {
            continue;
        }
        if o.get("hidden") == Some(&Value::Bool(true)) {
            continue;
        }
        let mut item = layer(&o, styles, text_styles, mode, true, exists);
        item.id = format!("{id}/{cid}");
        item.x = x + item.x * sx;
        item.y = y + item.y * sy;
        item.w *= sx;
        item.h *= sy;
        out.push(item);
    }
    out
}

/// How each style of slide looks in each palette: its background and its words' colour (slides-theme.ts).
fn palette(name: &str, style: &str) -> (Rgba, Rgba) {
    let hex = |s: &str| Rgba::hex(s).unwrap_or(Rgba::WHITE);
    let pair = |a: &str, b: &str| hex(a).mix(hex(b));
    let (bg, ink) = match (name, style) {
        ("paper", "light") => (hex("#ffffff"), "#1f2328"),
        ("paper", "dark") => (hex("#1f2328"), "#f6f8fa"),
        ("paper", "warm") => (pair("#f6f1e7", "#e2d3b8"), "#2b2520"),
        ("paper", "accent") => (pair("#0f62fe", "#0a3d9c"), "#ffffff"),
        ("ocean", "light") => (hex("#f2f8fb"), "#0d2a3a"),
        ("ocean", "dark") => (hex("#0b2533"), "#e8f4fa"),
        ("ocean", "warm") => (pair("#7fd1c7", "#2a7f9e"), "#ffffff"),
        ("ocean", "accent") => (pair("#0077b6", "#023e8a"), "#ffffff"),
        ("forest", "light") => (hex("#f5f3ea"), "#1f2e24"),
        ("forest", "dark") => (hex("#1b2a20"), "#eef2e6"),
        ("forest", "warm") => (pair("#d8c690", "#6b7f4f"), "#ffffff"),
        ("forest", "accent") => (pair("#2d6a4f", "#1b4332"), "#ffffff"),
        ("ember", "light") => (hex("#fff6ef"), "#2a1712"),
        ("ember", "dark") => (hex("#24120e"), "#fbe9df"),
        ("ember", "warm") => (pair("#ffb37a", "#c2410c"), "#ffffff"),
        ("ember", "accent") => (pair("#e85d2a", "#8f1d14"), "#ffffff"),
        ("mono", "light") => (hex("#fafafa"), "#111111"),
        ("mono", "dark") => (hex("#111111"), "#fafafa"),
        ("mono", "warm") => (pair("#e5e5e5", "#a3a3a3"), "#111111"),
        ("mono", "accent") => (pair("#404040", "#0a0a0a"), "#ffffff"),
        (_, "dark") => (hex("#1d1a2e"), "#ffffff"),
        (_, "warm") => (pair("#f2c29a", "#8a6e8e"), "#ffffff"),
        (_, "accent") => (pair("#5856d6", "#2c2a6e"), "#ffffff"),
        _ => (hex("#fff8f0"), "#1d1a2e"),
    };
    (bg, hex(ink))
}

/// Markdown marks taken out, so words are measured as they show.
fn plain(s: &str) -> String {
    s.replace("**", "").replace('`', "").replace("__", "")
}

/// The slide's width in px here: the em is 1.5% of it, as on the slide face.
pub const SLIDE_W: f32 = 1600.0;
pub const SLIDE_H: f32 = 900.0;

struct Slide {
    style: String,
    kicker: String,
    title: String,
    bullets: Vec<String>,
    text: String,
    picture: String,
    background: String,
    boxes: Vec<Map<String, Value>>,
}

fn parse_slide(chunk: &str) -> Slide {
    let mut s = Slide { style: "light".into(), kicker: String::new(), title: String::new(), bullets: Vec::new(), text: String::new(), picture: String::new(), background: String::new(), boxes: Vec::new() };
    let mut text = Vec::new();
    let comment = |line: &str, key: &str| -> Option<String> {
        let inner = line.strip_prefix("<!--")?.strip_suffix("-->")?.trim();
        inner.strip_prefix(key)?.trim_start().strip_prefix(':').map(|v| v.trim().to_owned())
    };
    for raw in chunk.lines() {
        let line = raw.trim_end();
        let t = line.trim();
        if t.starts_with("<!--") && t.ends_with("-->") {
            if let Some(v) = comment(t, "style") {
                if ["light", "dark", "warm", "accent"].contains(&v.as_str()) {
                    s.style = v;
                }
            } else if let Some(v) = comment(t, "box") {
                if let Ok(Value::Object(o)) = serde_json::from_str::<Value>(&v) {
                    s.boxes.push(o);
                }
            } else if let Some(v) = comment(t, "background") {
                s.background = v;
            }
            continue;
        }
        if let Some(rest) = t.strip_prefix("![")
            && let Some(close) = rest.find("](")
            && t.ends_with(')')
            && s.picture.is_empty()
        {
            s.picture = rest[close + 2..rest.len() - 1].trim().to_owned();
            continue;
        }
        if t.to_lowercase().starts_with("notes:") {
            break;
        }
        let hashes = t.chars().take_while(|c| *c == '#').count();
        if (1..=6).contains(&hashes) && t[hashes..].starts_with(char::is_whitespace) {
            let words = t[hashes..].trim().to_owned();
            if hashes >= 3 && s.title.is_empty() && s.kicker.is_empty() {
                s.kicker = words;
            } else if s.title.is_empty() {
                s.title = words;
            } else {
                text.push(words);
            }
            continue;
        }
        let lead = line.trim_start();
        if let Some(b) = lead.strip_prefix("- ").or_else(|| lead.strip_prefix("* ")).or_else(|| lead.strip_prefix("+ ")) {
            s.bullets.push(b.trim().to_owned());
            continue;
        }
        text.push(line.to_owned());
    }
    s.text = text.join("\n").trim().to_owned();
    s
}

fn theme(markdown: &str) -> (String, Option<Rgba>) {
    for line in markdown.lines() {
        let t = line.trim();
        if let Some(inner) = t.strip_prefix("<!--").and_then(|r| r.strip_suffix("-->")).map(str::trim).and_then(|r| r.strip_prefix("theme:"))
            && let Ok(Value::Object(o)) = serde_json::from_str::<Value>(inner.trim())
        {
            let palette = o.get("palette").and_then(Value::as_str).unwrap_or("classic").to_owned();
            return (palette, o.get("accent").and_then(Value::as_str).and_then(Rgba::hex));
        }
    }
    ("classic".into(), None)
}

/// The deck's slides, split as Slides splits them.
fn chunks(markdown: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    for line in markdown.replace("\r\n", "\n").lines() {
        if line.trim_end() == "---" {
            out.push(String::new());
        } else if let Some(last) = out.last_mut() {
            last.push_str(line);
            last.push('\n');
        }
    }
    out.into_iter().map(|c| c.trim().to_owned()).filter(|c| !c.is_empty() && !(c.starts_with("<!--") && c.contains("theme:") && c.lines().count() == 1)).collect()
}

/// How many slides a deck has.
pub fn slide_count(markdown: &str) -> usize {
    chunks(markdown).len()
}

/// Each slide of a deck as a page, 1600 by 900.
pub fn deck(markdown: &str, exists: &dyn Fn(&str) -> bool, m: &dyn Measure) -> Vec<Page> {
    let (pal, accent) = theme(markdown);
    let em = SLIDE_W * 0.015;
    chunks(markdown).iter().enumerate().map(|(n, chunk)| {
        let s = parse_slide(chunk);
        let (mut bg, ink) = palette(&pal, &s.style);
        if s.style == "accent" && let Some(a) = accent {
            bg = a;
        }
        let mut items = Vec::new();
        if !s.background.is_empty() {
            let mut b = Item::new("background", "Background picture", Kind::Image, 0.0, 0.0, SLIDE_W, SLIDE_H);
            b.missing = !exists(&s.background);
            items.push(b);
        }
        let has_words = !(s.title.trim().is_empty() && s.kicker.trim().is_empty() && s.text.trim().is_empty() && s.bullets.iter().all(|b| b.trim().is_empty()));
        // The face's padding is 6% 8% of its width; its content is a column, centred top to bottom.
        let (pad_x, pad_y) = (SLIDE_W * 0.08, SLIDE_W * 0.06);
        let (col_x, mut col_w) = (pad_x, SLIDE_W - 2.0 * pad_x);
        let room = SLIDE_H - 2.0 * pad_y;
        if !s.picture.is_empty() {
            if has_words {
                let gap = col_w * 0.06;
                let left = (col_w - gap) / 1.9;
                let right = col_w - gap - left;
                let ph = right * 3.0 / 4.0;
                let mut p = Item::new("picture", "Picture", Kind::Image, col_x + left + gap, pad_y + (room - ph) / 2.0, right, ph);
                p.missing = !exists(&s.picture);
                p.radius = 0.5 * em;
                items.push(p);
                col_w = left;
            } else {
                let mut p = Item::new("picture", "Picture", Kind::Image, 0.0, 0.0, SLIDE_W, SLIDE_H);
                p.missing = !exists(&s.picture);
                items.push(p);
            }
        }
        let gap = 0.6 * em;
        let block = |id: &str, name: &str, text: String, size: f32, weight: f32, lh: f32, indent: f32, color: Rgba| {
            let words = Words { text, size, weight, line_height: lh, color, align: Align::Left, pad_x: 0.0, pad_y: 0.0, middle: false, grows: true, one_line: false };
            let set = set_words(&words, col_w - indent, m);
            let mut it = Item::new(id, name, Kind::Text, 0.0, 0.0, col_w - indent, set.height);
            it.words = Some(words);
            (it, indent)
        };
        let faded = Rgba(ink.0, ink.1, ink.2, 191);
        let mut column: Vec<(Item, f32, f32)> = Vec::new();
        if !s.kicker.is_empty() {
            let (it, i) = block("kicker", "Kicker", plain(&s.kicker).to_uppercase(), 1.2 * em, 600.0, 1.2, 0.0, faded);
            column.push((it, i, 0.0));
        }
        if has_words || s.picture.is_empty() {
            let title = if s.title.trim().is_empty() { " ".to_owned() } else { plain(&s.title) };
            let (it, i) = block("title", "Title", title, 3.2 * em, 700.0, 1.1, 0.0, ink);
            column.push((it, i, 0.0));
        }
        if !s.bullets.is_empty() {
            let size = 1.7 * em;
            // Each bullet's dot sits in the list's 1.1 em of room on the left; drawn here as part of its line.
            let (it, i) = block("bullets", "Bullets", s.bullets.iter().map(|b| format!("•\u{2002}{}", plain(b))).collect::<Vec<_>>().join("\n"), size, 400.0, 1.45, 0.45 * size, ink);
            column.push((it, i, 0.4 * size));
        }
        if !s.text.is_empty() {
            let size = 1.5 * em;
            let (it, i) = block("text", "Text", plain(&s.text), size, 400.0, 1.45, 0.0, ink);
            column.push((it, i, 0.4 * size));
        }
        let total: f32 = column.iter().map(|(it, _, top)| it.h + top).sum::<f32>() + gap * column.len().saturating_sub(1) as f32;
        let over = total - room;
        let mut y = if over > 0.0 { pad_y } else { pad_y + (room - total) / 2.0 };
        for (mut it, indent, top) in column {
            y += top;
            it.x = col_x + indent;
            it.y = y;
            y += it.h + gap;
            items.push(it);
        }
        for (i, b) in s.boxes.iter().enumerate() {
            let kind = b.get("kind").and_then(Value::as_str).unwrap_or("text");
            let pct = |k: &str, d: f32| num(b, k, d);
            let (x, y, w, h) = (pct("x", 10.0) / 100.0 * SLIDE_W, pct("y", 10.0) / 100.0 * SLIDE_H, pct("w", 30.0) / 100.0 * SLIDE_W, pct("h", 15.0) / 100.0 * SLIDE_H);
            let k = match kind {
                "rect" => Kind::Rect,
                "ellipse" => Kind::Ellipse,
                "line" => Kind::Line,
                "chart" => Kind::Chart,
                "table" => Kind::Table,
                "picture" | "video" => Kind::Image,
                _ => Kind::Text,
            };
            let mut it = Item::new(format!("box {}", i + 1), format!("Box {} ({kind})", i + 1), k, x, y, w, h);
            let color = b.get("color").and_then(Value::as_str).and_then(Rgba::hex).unwrap_or(ink);
            let fill = b.get("fill").and_then(Value::as_str).and_then(Rgba::hex);
            match k {
                Kind::Rect | Kind::Ellipse => {
                    it.fill = Some(fill.unwrap_or(Rgba(ink.0, ink.1, ink.2, 41)));
                    it.radius = if k == Kind::Rect { 0.3 * em } else { 0.0 };
                }
                Kind::Line => it.stroke = Some((fill.unwrap_or(ink), 0.15 * em)),
                Kind::Image => it.missing = b.get("src").and_then(Value::as_str).is_none_or(|s| !exists(s)),
                Kind::Chart => {
                    let chart = b.get("chart").and_then(Value::as_object);
                    it.values = chart.and_then(|c| c.get("series")).and_then(Value::as_array).and_then(|s| s.first()).and_then(|s| s.get("values")).and_then(Value::as_array).map(|v| v.iter().map(|n| n.as_f64().unwrap_or(0.0) as f32).collect()).unwrap_or_default();
                    it.cells = vec![chart.and_then(|c| c.get("labels")).and_then(Value::as_array).map(|l| l.iter().map(|x| x.as_str().unwrap_or("").to_owned()).collect()).unwrap_or_default()];
                    it.fill = Some(fill.unwrap_or(ink));
                }
                Kind::Table => {
                    it.cells = b.get("table").and_then(|t| t.get("rows")).and_then(Value::as_array).map(|rows| rows.iter().map(|r| r.as_array().map(|c| c.iter().map(|x| x.as_str().map_or_else(|| x.to_string(), str::to_owned)).collect()).unwrap_or_default()).collect()).unwrap_or_default();
                    it.fill = fill;
                    it.stroke = Some((Rgba(ink.0, ink.1, ink.2, 90), 1.5));
                }
                _ => {}
            }
            let size = 1.5 * em * num(b, "size", 1.0);
            if let Some(t) = b.get("text").and_then(Value::as_str).filter(|t| !t.is_empty())
                && matches!(k, Kind::Text | Kind::Rect | Kind::Ellipse)
            {
                let text_box = k == Kind::Text;
                it.words = Some(Words { text: plain(t), size, weight: 400.0, line_height: 1.25, color, align: if text_box { Align::Left } else { Align::Center }, pad_x: if text_box { 0.2 } else { 0.5 } * size, pad_y: if text_box { 0.1 } else { 0.3 } * size, middle: !text_box, grows: false, one_line: false });
            } else if k == Kind::Text {
                it.words = Some(Words { text: String::new(), size, weight: 400.0, line_height: 1.25, color, align: Align::Left, pad_x: 0.0, pad_y: 0.0, middle: false, grows: false, one_line: false });
            }
            items.push(it);
        }
        Page { name: format!("Slide {}", n + 1), w: SLIDE_W, h: SLIDE_H, bg, items, column_over: over.max(0.0), small_text: 18.0 }
    }).collect()
}
