//! Equations between Docs and Word: Docs keeps an equation as LaTeX (`$…$`), Word as Office Math (OMML, `m:oMath`).
//! `latex_to_omml` builds Word's own structure for the LaTeX people write most (fractions, powers and indices, roots,
//! sums and integrals with limits, brackets that grow, matrices, Greek letters and signs, words in maths), so the
//! equation is real maths in Word; anything it does not know goes in as its text. `MathReader` reads an `m:oMath`
//! back as LaTeX, for equations made in Word too.

/// LaTeX commands for single symbols, both ways.
const SYMBOLS: &[(&str, char)] = &[
    ("alpha", 'α'), ("beta", 'β'), ("gamma", 'γ'), ("delta", 'δ'), ("epsilon", 'ϵ'), ("varepsilon", 'ε'), ("zeta", 'ζ'),
    ("eta", 'η'), ("theta", 'θ'), ("vartheta", 'ϑ'), ("iota", 'ι'), ("kappa", 'κ'), ("lambda", 'λ'), ("mu", 'μ'),
    ("nu", 'ν'), ("xi", 'ξ'), ("pi", 'π'), ("varpi", 'ϖ'), ("rho", 'ρ'), ("sigma", 'σ'), ("tau", 'τ'), ("upsilon", 'υ'),
    ("phi", 'ϕ'), ("varphi", 'φ'), ("chi", 'χ'), ("psi", 'ψ'), ("omega", 'ω'), ("Gamma", 'Γ'), ("Delta", 'Δ'),
    ("Theta", 'Θ'), ("Lambda", 'Λ'), ("Xi", 'Ξ'), ("Pi", 'Π'), ("Sigma", 'Σ'), ("Upsilon", 'Υ'), ("Phi", 'Φ'),
    ("Psi", 'Ψ'), ("Omega", 'Ω'), ("times", '×'), ("cdot", '⋅'), ("div", '÷'), ("pm", '±'), ("mp", '∓'),
    ("leq", '≤'), ("le", '≤'), ("geq", '≥'), ("ge", '≥'), ("neq", '≠'), ("ne", '≠'), ("approx", '≈'), ("equiv", '≡'),
    ("sim", '∼'), ("propto", '∝'), ("infty", '∞'), ("partial", '∂'), ("nabla", '∇'), ("forall", '∀'), ("exists", '∃'),
    ("in", '∈'), ("notin", '∉'), ("subset", '⊂'), ("subseteq", '⊆'), ("supset", '⊃'), ("cup", '∪'), ("cap", '∩'),
    ("emptyset", '∅'), ("to", '→'), ("rightarrow", '→'), ("leftarrow", '←'), ("Rightarrow", '⇒'), ("Leftarrow", '⇐'),
    ("leftrightarrow", '↔'), ("Leftrightarrow", '⇔'), ("mapsto", '↦'), ("cdots", '⋯'), ("ldots", '…'), ("dots", '…'),
    ("vdots", '⋮'), ("ddots", '⋱'), ("circ", '∘'), ("degree", '°'), ("angle", '∠'), ("perp", '⊥'), ("parallel", '∥'),
    ("neg", '¬'), ("land", '∧'), ("lor", '∨'), ("wedge", '∧'), ("vee", '∨'), ("ell", 'ℓ'), ("hbar", 'ℏ'),
    ("Re", 'ℜ'), ("Im", 'ℑ'), ("aleph", 'ℵ'), ("prime", '′'), ("star", '⋆'), ("ast", '∗'), ("langle", '⟨'), ("rangle", '⟩'),
    ("lfloor", '⌊'), ("rfloor", '⌋'), ("lceil", '⌈'), ("rceil", '⌉'), ("quad", '\u{2003}'), ("qquad", '\u{2003}'),
];
/// Big operators that take limits: their sign in Word's `m:nary`.
const NARY: &[(&str, char)] = &[("sum", '∑'), ("prod", '∏'), ("coprod", '∐'), ("int", '∫'), ("iint", '∬'), ("iiint", '∭'), ("oint", '∮'), ("bigcup", '⋃'), ("bigcap", '⋂')];
/// Functions set upright, as `\sin x`.
const FUNCTIONS: &[&str] = &["sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "log", "ln", "lg", "exp", "lim", "max", "min", "sup", "inf", "det", "gcd", "deg", "dim", "arg", "ker", "Pr"];
/// Accents over one thing: the LaTeX command and Word's `m:acc` character.
const ACCENTS: &[(&str, char)] = &[("hat", '\u{0302}'), ("widehat", '\u{0302}'), ("bar", '\u{0305}'), ("vec", '\u{20D7}'), ("dot", '\u{0307}'), ("ddot", '\u{0308}'), ("tilde", '\u{0303}'), ("widetilde", '\u{0303}')];

fn esc(s: &str) -> String {
    s.replace('&', "&amp;").replace('<', "&lt;").replace('>', "&gt;").replace('"', "&quot;")
}

#[derive(Debug, Clone, PartialEq)]
enum Tok {
    Char(char),
    Cmd(String),
    Open,
    Close,
    Sup,
    Sub,
    Amp,
    Row,
}

fn tokens(tex: &str) -> Vec<Tok> {
    let mut out = Vec::new();
    let mut chars = tex.chars().peekable();
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                let mut name = String::new();
                while let Some(&n) = chars.peek() {
                    if n.is_ascii_alphabetic() {
                        name.push(n);
                        chars.next();
                    } else {
                        break;
                    }
                }
                if name.is_empty() {
                    match chars.next() {
                        Some('\\') => out.push(Tok::Row),
                        // `\,` `\;` `\ ` and the like: a little space.
                        Some(',' | ';' | ':' | '!' | ' ') => out.push(Tok::Char('\u{2009}')),
                        Some(o) => out.push(Tok::Char(o)),
                        None => {}
                    }
                } else {
                    out.push(Tok::Cmd(name));
                }
            }
            '{' => out.push(Tok::Open),
            '}' => out.push(Tok::Close),
            '^' => out.push(Tok::Sup),
            '_' => out.push(Tok::Sub),
            '&' => out.push(Tok::Amp),
            c if c.is_whitespace() => {}
            c => out.push(Tok::Char(c)),
        }
    }
    out
}

struct Builder {
    toks: Vec<Tok>,
    at: usize,
}

fn run(text: &str, plain: bool) -> String {
    if text.is_empty() {
        return String::new();
    }
    let style = if plain { "<m:rPr><m:sty m:val=\"p\"/></m:rPr>" } else { "" };
    format!("<m:r>{style}<m:t xml:space=\"preserve\">{}</m:t></m:r>", esc(text))
}

impl Builder {
    fn peek(&self) -> Option<&Tok> {
        self.toks.get(self.at)
    }

    /// Things up to a `}` (or the end, or `\right`, or a `&` / `\\` inside a matrix).
    fn list(&mut self, in_matrix: bool) -> String {
        let mut out = String::new();
        while let Some(t) = self.peek() {
            match t {
                Tok::Close => break,
                Tok::Cmd(c) if c == "right" || c == "end" => break,
                Tok::Amp | Tok::Row if in_matrix => break,
                _ => out.push_str(&self.scripted()),
            }
        }
        out
    }

    /// One argument: a `{…}` group, or the next single thing.
    fn arg(&mut self) -> String {
        match self.peek() {
            Some(Tok::Open) => {
                self.at += 1;
                let inner = self.list(false);
                if self.peek() == Some(&Tok::Close) {
                    self.at += 1;
                }
                inner
            }
            Some(_) => self.base(),
            None => String::new(),
        }
    }

    /// The raw letters of a `{…}` group, for `\text{…}` and `\begin{…}`.
    fn raw_arg(&mut self) -> String {
        let mut s = String::new();
        if self.peek() != Some(&Tok::Open) {
            return s;
        }
        self.at += 1;
        let mut depth = 0;
        while let Some(t) = self.toks.get(self.at).cloned() {
            self.at += 1;
            match t {
                Tok::Close if depth == 0 => break,
                Tok::Close => {
                    depth -= 1;
                    s.push('}');
                }
                Tok::Open => {
                    depth += 1;
                    s.push('{');
                }
                Tok::Char(c) => s.push(c),
                Tok::Cmd(c) => {
                    s.push('\\');
                    s.push_str(&c);
                }
                _ => {}
            }
        }
        s
    }

    /// `_{…}` and `^{…}` after something, either order.
    fn limits(&mut self) -> (Option<String>, Option<String>) {
        let (mut sub, mut sup) = (None, None);
        loop {
            match self.peek() {
                Some(Tok::Sub) if sub.is_none() => {
                    self.at += 1;
                    sub = Some(self.arg());
                }
                Some(Tok::Sup) if sup.is_none() => {
                    self.at += 1;
                    sup = Some(self.arg());
                }
                _ => break,
            }
        }
        (sub, sup)
    }

    fn scripted(&mut self) -> String {
        // A big operator takes its limits into itself, and the thing after it as what it sums.
        if let Some(Tok::Cmd(c)) = self.peek() {
            if let Some(&(_, sign)) = NARY.iter().find(|(n, _)| n == c) {
                self.at += 1;
                let (sub, sup) = self.limits();
                let body = match self.peek() {
                    None | Some(Tok::Close | Tok::Amp | Tok::Row) => String::new(),
                    _ => self.scripted(),
                };
                let hide = format!("{}{}", if sub.is_none() { "<m:subHide m:val=\"1\"/>" } else { "" }, if sup.is_none() { "<m:supHide m:val=\"1\"/>" } else { "" });
                let place = if matches!(sign, '∫' | '∬' | '∭' | '∮') { "<m:limLoc m:val=\"subSup\"/>" } else { "<m:limLoc m:val=\"undOvr\"/>" };
                return format!(
                    "<m:nary><m:naryPr><m:chr m:val=\"{sign}\"/>{place}{hide}</m:naryPr><m:sub>{}</m:sub><m:sup>{}</m:sup><m:e>{body}</m:e></m:nary>",
                    sub.unwrap_or_default(),
                    sup.unwrap_or_default()
                );
            }
        }
        let base = self.base();
        let (sub, sup) = self.limits();
        match (sub, sup) {
            (None, None) => base,
            (Some(b), None) => format!("<m:sSub><m:e>{base}</m:e><m:sub>{b}</m:sub></m:sSub>"),
            (None, Some(p)) => format!("<m:sSup><m:e>{base}</m:e><m:sup>{p}</m:sup></m:sSup>"),
            (Some(b), Some(p)) => format!("<m:sSubSup><m:e>{base}</m:e><m:sub>{b}</m:sub><m:sup>{p}</m:sup></m:sSubSup>"),
        }
    }

    fn base(&mut self) -> String {
        let Some(t) = self.toks.get(self.at).cloned() else { return String::new() };
        self.at += 1;
        match t {
            Tok::Open => {
                let inner = self.list(false);
                if self.peek() == Some(&Tok::Close) {
                    self.at += 1;
                }
                inner
            }
            Tok::Char(c) => {
                // Digits run together, so 120 is one run.
                let mut s = c.to_string();
                if c.is_ascii_digit() || c == '.' {
                    while let Some(Tok::Char(n)) = self.peek() {
                        if n.is_ascii_digit() || *n == '.' {
                            s.push(*n);
                            self.at += 1;
                        } else {
                            break;
                        }
                    }
                }
                run(&s, false)
            }
            Tok::Cmd(c) => self.command(&c),
            Tok::Sup | Tok::Sub => {
                // A script with nothing before it.
                self.at -= 1;
                let (sub, sup) = self.limits();
                match (sub, sup) {
                    (Some(b), Some(p)) => format!("<m:sSubSup><m:e></m:e><m:sub>{b}</m:sub><m:sup>{p}</m:sup></m:sSubSup>"),
                    (Some(b), None) => format!("<m:sSub><m:e></m:e><m:sub>{b}</m:sub></m:sSub>"),
                    (None, Some(p)) => format!("<m:sSup><m:e></m:e><m:sup>{p}</m:sup></m:sSup>"),
                    _ => String::new(),
                }
            }
            Tok::Close | Tok::Amp | Tok::Row => String::new(),
        }
    }

    fn command(&mut self, c: &str) -> String {
        match c {
            "frac" | "dfrac" | "tfrac" => {
                let num = self.arg();
                let den = self.arg();
                format!("<m:f><m:num>{num}</m:num><m:den>{den}</m:den></m:f>")
            }
            "binom" => {
                let top = self.arg();
                let bottom = self.arg();
                format!("<m:d><m:dPr><m:begChr m:val=\"(\"/><m:endChr m:val=\")\"/></m:dPr><m:e><m:f><m:fPr><m:type m:val=\"noBar\"/></m:fPr><m:num>{top}</m:num><m:den>{bottom}</m:den></m:f></m:e></m:d>")
            }
            "sqrt" => {
                // `\sqrt[3]{x}`: the degree in square brackets.
                let mut degree = String::new();
                if self.peek() == Some(&Tok::Char('[')) {
                    self.at += 1;
                    while let Some(t) = self.peek() {
                        if *t == Tok::Char(']') {
                            self.at += 1;
                            break;
                        }
                        degree.push_str(&self.scripted());
                    }
                }
                let body = self.arg();
                let hide = if degree.is_empty() { "<m:radPr><m:degHide m:val=\"1\"/></m:radPr>" } else { "" };
                format!("<m:rad>{hide}<m:deg>{degree}</m:deg><m:e>{body}</m:e></m:rad>")
            }
            "left" => {
                let open = self.delimiter();
                let inner = self.list(false);
                let close = if self.peek() == Some(&Tok::Cmd("right".into())) {
                    self.at += 1;
                    self.delimiter()
                } else {
                    String::new()
                };
                format!("<m:d><m:dPr><m:begChr m:val=\"{}\"/><m:endChr m:val=\"{}\"/></m:dPr><m:e>{inner}</m:e></m:d>", esc(&open), esc(&close))
            }
            "text" | "textrm" | "mathrm" | "operatorname" | "mbox" => run(&self.raw_arg(), true),
            "mathbf" | "textbf" | "boldsymbol" => {
                let words = self.raw_arg();
                format!("<m:r><m:rPr><m:sty m:val=\"b\"/></m:rPr><m:t xml:space=\"preserve\">{}</m:t></m:r>", esc(&words))
            }
            "overline" => {
                let body = self.arg();
                format!("<m:bar><m:barPr><m:pos m:val=\"top\"/></m:barPr><m:e>{body}</m:e></m:bar>")
            }
            "begin" => {
                let kind = self.raw_arg();
                let mut rows: Vec<Vec<String>> = vec![vec![]];
                loop {
                    let cell = self.list(true);
                    if let Some(r) = rows.last_mut() {
                        r.push(cell);
                    }
                    match self.peek() {
                        Some(Tok::Amp) => self.at += 1,
                        Some(Tok::Row) => {
                            self.at += 1;
                            rows.push(vec![]);
                        }
                        Some(Tok::Cmd(e)) if e == "end" => {
                            self.at += 1;
                            self.raw_arg();
                            break;
                        }
                        Some(Tok::Close) => self.at += 1,
                        _ => break,
                    }
                }
                rows.retain(|r| r.iter().any(|c| !c.is_empty()));
                let body: String = rows.iter().map(|r| format!("<m:mr>{}</m:mr>", r.iter().map(|c| format!("<m:e>{c}</m:e>")).collect::<String>())).collect();
                let matrix = format!("<m:m>{body}</m:m>");
                let (open, close) = match kind.as_str() {
                    "pmatrix" => ("(", ")"),
                    "bmatrix" => ("[", "]"),
                    "Bmatrix" => ("{", "}"),
                    "vmatrix" => ("|", "|"),
                    "Vmatrix" => ("‖", "‖"),
                    "cases" => ("{", ""),
                    _ => ("", ""),
                };
                if open.is_empty() && close.is_empty() {
                    matrix
                } else {
                    format!("<m:d><m:dPr><m:begChr m:val=\"{}\"/><m:endChr m:val=\"{}\"/></m:dPr><m:e>{matrix}</m:e></m:d>", esc(open), esc(close))
                }
            }
            f if FUNCTIONS.contains(&f) => {
                let body = match self.peek() {
                    None | Some(Tok::Close | Tok::Amp | Tok::Row | Tok::Sub | Tok::Sup) => String::new(),
                    _ => self.scripted(),
                };
                if body.is_empty() {
                    run(f, true)
                } else {
                    format!("<m:func><m:fName>{}</m:fName><m:e>{body}</m:e></m:func>", run(f, true))
                }
            }
            a if ACCENTS.iter().any(|(n, _)| *n == a) => {
                let mark = ACCENTS.iter().find(|(n, _)| *n == a).map(|(_, m)| *m).unwrap_or('\u{0302}');
                let body = self.arg();
                format!("<m:acc><m:accPr><m:chr m:val=\"{mark}\"/></m:accPr><m:e>{body}</m:e></m:acc>")
            }
            s => match SYMBOLS.iter().find(|(n, _)| *n == s) {
                Some((_, ch)) => run(&ch.to_string(), false),
                // Anything else goes in as it was written, so nothing is lost.
                None => run(&format!("\\{s} "), false),
            },
        }
    }

    /// The bracket after `\left` or `\right` (`.` for none).
    fn delimiter(&mut self) -> String {
        match self.toks.get(self.at).cloned() {
            Some(Tok::Char('.')) => {
                self.at += 1;
                String::new()
            }
            Some(Tok::Char(c)) => {
                self.at += 1;
                c.to_string()
            }
            Some(Tok::Cmd(c)) => {
                self.at += 1;
                match c.as_str() {
                    "{" | "lbrace" => "{".into(),
                    "}" | "rbrace" => "}".into(),
                    "|" | "vert" => "|".into(),
                    "Vert" => "‖".into(),
                    other => SYMBOLS.iter().find(|(n, _)| *n == other).map(|(_, ch)| ch.to_string()).unwrap_or_default(),
                }
            }
            _ => String::new(),
        }
    }
}

/// An equation's LaTeX as Word's maths: the inside of `m:oMath`.
pub fn latex_to_omml(tex: &str) -> String {
    let mut b = Builder { toks: tokens(tex), at: 0 };
    let mut out = String::new();
    while b.at < b.toks.len() {
        let before = b.at;
        out.push_str(&b.list(false));
        // A stray `}` or `\right` or `&` at the top: step over it.
        if b.at == before {
            b.at += 1;
        }
    }
    format!("<m:oMath>{out}</m:oMath>")
}

/// Reads an `m:oMath` back as LaTeX, a piece at a time, as the Word file's events come.
#[derive(Default)]
pub struct MathReader {
    /// Open elements: their name, the LaTeX of their children by name, their own text, and settings from their `…Pr`.
    stack: Vec<Frame>,
}

#[derive(Default)]
struct Frame {
    name: String,
    parts: Vec<(String, String)>,
    text: String,
    chr: Option<String>,
    beg: Option<String>,
    end: Option<String>,
    no_bar: bool,
    plain: bool,
}

fn symbol_tex(text: &str, plain: bool) -> String {
    let mut out = String::new();
    for c in text.chars() {
        match SYMBOLS.iter().find(|(_, ch)| *ch == c).or_else(|| NARY.iter().find(|(_, ch)| *ch == c)) {
            Some((name, _)) => {
                out.push('\\');
                out.push_str(name);
                out.push(' ');
            }
            None if matches!(c, '{' | '}' | '%' | '#' | '&' | '$' | '_' | '^') => {
                out.push('\\');
                out.push(c);
            }
            None => out.push(c),
        }
    }
    let out = out.replace(" }", "}");
    if plain && text.chars().any(char::is_alphabetic) {
        if FUNCTIONS.contains(&text.trim()) {
            return format!("\\{} ", text.trim());
        }
        return format!("\\text{{{text}}}");
    }
    out
}

impl MathReader {
    pub fn reading(&self) -> bool {
        !self.stack.is_empty()
    }

    /// An element opens (`empty` for one with nothing inside); `value` is its `m:val`.
    pub fn start(&mut self, name: &str, value: Option<String>, empty: bool) {
        if let Some(parent) = self.stack.last_mut() {
            match name {
                "chr" => parent.chr = value.clone(),
                "begChr" => parent.beg = value.clone(),
                "endChr" => parent.end = value.clone(),
                "type" if value.as_deref() == Some("noBar") => parent.no_bar = true,
                "sty" if value.as_deref() == Some("p") => parent.plain = true,
                "nor" => parent.plain = true,
                _ => {}
            }
        }
        if !empty {
            self.stack.push(Frame { name: name.to_owned(), ..Frame::default() });
        }
    }

    pub fn text(&mut self, t: &str) {
        if let Some(f) = self.stack.last_mut() {
            if f.name == "t" {
                f.text.push_str(t);
            }
        }
    }

    /// An element closes; at the end of the `m:oMath`, its LaTeX.
    pub fn end(&mut self) -> Option<String> {
        let f = self.stack.pop()?;
        let tex = Self::tex(&f);
        match self.stack.last_mut() {
            Some(parent) => {
                // Settings in a `…Pr` belong to the element it sets up.
                if f.name.ends_with("Pr") {
                    parent.chr = parent.chr.take().or(f.chr);
                    parent.beg = parent.beg.take().or(f.beg);
                    parent.end = parent.end.take().or(f.end);
                    parent.no_bar |= f.no_bar;
                    parent.plain |= f.plain;
                } else if f.name == "t" {
                    parent.text.push_str(&f.text);
                } else {
                    parent.parts.push((f.name, tex));
                }
                None
            }
            None => Some(tex.trim().to_owned()),
        }
    }

    fn tex(f: &Frame) -> String {
        let part = |name: &str| f.parts.iter().filter(|(n, _)| n == name).map(|(_, t)| t.as_str()).collect::<String>();
        let all = || f.parts.iter().map(|(_, t)| t.as_str()).collect::<String>();
        let group = |s: String| if s.chars().count() == 1 { s } else { format!("{{{s}}}") };
        match f.name.as_str() {
            "r" => symbol_tex(&f.text, f.plain),
            "f" if f.no_bar => format!("\\binom{{{}}}{{{}}}", part("num"), part("den")),
            "f" => format!("\\frac{{{}}}{{{}}}", part("num"), part("den")),
            "sSup" => format!("{}^{}", group(part("e")), group(part("sup"))),
            "sSub" => format!("{}_{}", group(part("e")), group(part("sub"))),
            "sSubSup" => format!("{}_{}^{}", group(part("e")), group(part("sub")), group(part("sup"))),
            "rad" => {
                let deg = part("deg");
                if deg.trim().is_empty() { format!("\\sqrt{{{}}}", part("e")) } else { format!("\\sqrt[{deg}]{{{}}}", part("e")) }
            }
            "nary" => {
                let sign = f.chr.as_deref().and_then(|c| c.chars().next()).unwrap_or('∫');
                let name = NARY.iter().find(|(_, ch)| *ch == sign).map_or("int", |(n, _)| n);
                let (sub, sup) = (part("sub"), part("sup"));
                let mut s = format!("\\{name}");
                if !sub.is_empty() {
                    s.push_str(&format!("_{}", group(sub)));
                }
                if !sup.is_empty() {
                    s.push_str(&format!("^{}", group(sup)));
                }
                format!("{s} {}", part("e"))
            }
            "d" => {
                let open = f.beg.clone().unwrap_or_else(|| "(".into());
                let close = f.end.clone().unwrap_or_else(|| ")".into());
                let side = |c: &str| match c {
                    "" => ".".to_owned(),
                    "{" => "\\{".to_owned(),
                    "}" => "\\}".to_owned(),
                    c => SYMBOLS.iter().find(|(_, ch)| ch.to_string() == c).map_or_else(|| c.to_owned(), |(n, _)| format!("\\{n}")),
                };
                let inner = f.parts.iter().filter(|(n, _)| n == "e").map(|(_, t)| t.as_str()).collect::<Vec<_>>().join("|");
                // A matrix in brackets is the LaTeX environment of that name.
                if inner.starts_with("\\begin{matrix}") {
                    let env = match (open.as_str(), close.as_str()) {
                        ("(", ")") => Some("pmatrix"),
                        ("[", "]") => Some("bmatrix"),
                        ("{", "}") => Some("Bmatrix"),
                        ("|", "|") => Some("vmatrix"),
                        ("{", "") => Some("cases"),
                        _ => None,
                    };
                    if let Some(env) = env {
                        return inner.replace("{matrix}", &format!("{{{env}}}"));
                    }
                }
                format!("\\left{} {inner} \\right{}", side(&open), side(&close))
            }
            "m" => format!("\\begin{{matrix}} {} \\end{{matrix}}", f.parts.iter().filter(|(n, _)| n == "mr").map(|(_, t)| t.as_str()).collect::<Vec<_>>().join(" \\\\ ")),
            "mr" => f.parts.iter().filter(|(n, _)| n == "e").map(|(_, t)| t.as_str()).collect::<Vec<_>>().join(" & "),
            "func" => format!("{}{}", part("fName"), part("e")),
            "acc" => {
                let mark = f.chr.as_deref().and_then(|c| c.chars().next()).unwrap_or('\u{0302}');
                let name = ACCENTS.iter().find(|(_, m)| *m == mark).map_or("hat", |(n, _)| n);
                format!("\\{name}{{{}}}", part("e"))
            }
            "bar" => format!("\\overline{{{}}}", part("e")),
            "limLow" => format!("{}_{}", part("e"), group(part("lim"))),
            "limUpp" => format!("{}^{}", part("e"), group(part("lim"))),
            _ => all(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// LaTeX to Word and back again, read by the reader as the import does.
    fn back(omml: &str) -> String {
        use quick_xml::events::Event;
        let mut reader = quick_xml::Reader::from_str(omml);
        let mut m = MathReader::default();
        let mut got = String::new();
        loop {
            match reader.read_event().unwrap() {
                Event::Start(e) => {
                    let val = e.attributes().filter_map(Result::ok).find(|a| a.key.local_name().as_ref() == b"val").and_then(|a| a.unescape_value().ok().map(|v| v.into_owned()));
                    m.start(&String::from_utf8_lossy(e.local_name().as_ref()), val, false);
                }
                Event::Empty(e) => {
                    let val = e.attributes().filter_map(Result::ok).find(|a| a.key.local_name().as_ref() == b"val").and_then(|a| a.unescape_value().ok().map(|v| v.into_owned()));
                    m.start(&String::from_utf8_lossy(e.local_name().as_ref()), val, true);
                }
                Event::Text(t) => m.text(&t.decode().unwrap()),
                Event::GeneralRef(r) => {
                    let s = match r.decode().unwrap().as_ref() { "amp" => "&", "lt" => "<", "gt" => ">", "quot" => "\"", _ => "" }.to_owned();
                    m.text(&s);
                }
                Event::End(_) => {
                    if let Some(t) = m.end() {
                        got = t;
                    }
                }
                Event::Eof => break,
                _ => {}
            }
        }
        got
    }

    #[test]
    fn fractions_powers_roots_and_sums_are_word_maths_and_come_back() {
        let f = latex_to_omml("\\frac{a+b}{2}");
        assert_eq!(f, "<m:oMath><m:f><m:num><m:r><m:t xml:space=\"preserve\">a</m:t></m:r><m:r><m:t xml:space=\"preserve\">+</m:t></m:r><m:r><m:t xml:space=\"preserve\">b</m:t></m:r></m:num><m:den><m:r><m:t xml:space=\"preserve\">2</m:t></m:r></m:den></m:f></m:oMath>");
        assert_eq!(back(&f), "\\frac{a+b}{2}");
        assert_eq!(back(&latex_to_omml("E = mc^2")), "E=mc^2");
        assert_eq!(back(&latex_to_omml("x_{i}^{2}")), "x_i^2");
        assert_eq!(back(&latex_to_omml("\\sqrt{x^2+1}")), "\\sqrt{x^2+1}");
        assert_eq!(back(&latex_to_omml("\\sqrt[3]{8}")), "\\sqrt[3]{8}");
        assert!(latex_to_omml("\\sum_{i=1}^{n} i").contains("<m:chr m:val=\"∑\"/>"));
        assert_eq!(back(&latex_to_omml("\\sum_{i=1}^{n} i")), "\\sum_{i=1}^n i");
        assert_eq!(back(&latex_to_omml("\\int_0^1 x\\,dx")), "\\int_0^1 x\u{2009}dx");
        assert_eq!(back(&latex_to_omml("\\alpha \\leq \\pi")), "\\alpha \\leq \\pi");
        assert_eq!(back(&latex_to_omml("\\left( \\frac{1}{2} \\right)")), "\\left( \\frac{1}{2} \\right)");
        assert_eq!(back(&latex_to_omml("\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}")), "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}");
        assert_eq!(back(&latex_to_omml("\\sin x + \\text{area}")), "\\sin x+\\text{area}");
        assert_eq!(back(&latex_to_omml("\\hat{x}")), "\\hat{x}");
        // Something it does not know stays as written.
        assert_eq!(back(&latex_to_omml("\\weird{x}")), "\\weird x");
    }

    #[test]
    fn signs_word_escapes_are_kept() {
        assert!(latex_to_omml("a < b").contains("&lt;"));
        assert_eq!(back(&latex_to_omml("a < b")), "a<b");
    }
}
