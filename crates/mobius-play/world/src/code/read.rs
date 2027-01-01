//! A script's text as steps. What is left out of JavaScript says so by name, with its line.
use super::{Op, Part, SUMS, Script, Sum, Val, WORDS, With, Word, YOU};
use std::collections::HashMap;
use std::sync::Arc;

#[derive(Clone, Debug, PartialEq)]
enum Tok { Num(f64), Words(String), /** What stands between backquotes, in turn as it is and to be worked out. */ Mixed(Vec<(String, Option<Vec<(Tok, u32)>>)>), Name(String), Sign(&'static str), End }
type Toks = Vec<(Tok, u32)>;
const SIGNS: &[&str] = &["===", "!==", "**=", "...", "=>", "==", "!=", "<=", ">=", "&&", "||", "??", "+=", "-=", "*=", "/=", "%=", "++", "--", "**", "(", ")", "{", "}", "[", "]", ";", ",", "<", ">", "+", "-", "*", "/", "%", "!", "=", "?", ":", "."];
/// As deep as one thing may lie in another.
const DEEP: usize = 60;

fn toks(text: &[char], mut line: u32, within: usize) -> Result<Toks, String> {
    if within > 8 { return Err(format!("line {line}: words lie too deep in other words.")) }
    let (mut out, mut i) = (Vec::new(), 0);
    let at = |i: usize| text.get(i).copied().unwrap_or('\0');
    while i < text.len() {
        let c = at(i);
        if c == '\n' { line += 1; i += 1; continue }
        if c.is_whitespace() { i += 1; continue }
        if c == '/' && at(i + 1) == '/' { while i < text.len() && at(i) != '\n' { i += 1 } continue }
        if c == '/' && at(i + 1) == '*' {
            i += 2;
            while i < text.len() && !(at(i) == '*' && at(i + 1) == '/') { if at(i) == '\n' { line += 1 } i += 1 }
            i += 2;
            continue;
        }
        let from = line;
        if c.is_ascii_digit() || (c == '.' && at(i + 1).is_ascii_digit()) {
            let start = i;
            while at(i).is_ascii_alphanumeric() || at(i) == '.' || (matches!(at(i), '+' | '-') && matches!(at(i - 1), 'e' | 'E')) { i += 1 }
            let word: String = text[start..i].iter().collect();
            out.push((Tok::Num(word.parse().map_err(|_| format!("line {line}: “{word}” is not a number."))?), from));
            continue;
        }
        if c.is_alphabetic() || c == '_' || c == '$' {
            let start = i;
            while at(i).is_alphanumeric() || at(i) == '_' || at(i) == '$' { i += 1 }
            out.push((Tok::Name(text[start..i].iter().collect()), from));
            continue;
        }
        if c == '"' || c == '\'' || c == '`' {
            i += 1;
            let (mut words, mut mixed) = (String::new(), Vec::new());
            loop {
                let Some(&n) = text.get(i) else { return Err(format!("line {from}: what is between quotes does not end.")) };
                i += 1;
                if n == c { break }
                if n == '\n' { if c != '`' { return Err(format!("line {from}: what is between quotes does not end.")) } line += 1 }
                if n == '\\' { let e = at(i); i += 1; words.push(match e { 'n' => '\n', 't' => '\t', other => other }); continue }
                if c == '`' && n == '$' && at(i) == '{' {
                    let (start, mut deep) = (i + 1, 0);
                    while i < text.len() { match at(i) { '{' => deep += 1, '}' => { deep -= 1; if deep == 0 { break } } _ => {} } i += 1 }
                    if i >= text.len() { return Err(format!("line {from}: “${{” does not end.")) }
                    mixed.push((std::mem::take(&mut words), Some(toks(&text[start..i], line, within + 1)?)));
                    i += 1;
                    continue;
                }
                words.push(n);
            }
            out.push((if c == '`' { mixed.push((words, None)); Tok::Mixed(mixed) } else { Tok::Words(words) }, from));
            continue;
        }
        let Some(sign) = SIGNS.iter().find(|s| s.chars().enumerate().all(|(k, s)| at(i + k) == s)) else { return Err(format!("line {line}: “{c}” is not understood here.")) };
        i += sign.len();
        out.push((Tok::Sign(sign), from));
    }
    out.push((Tok::End, line));
    Ok(out)
}

/// What can be given another value.
enum Place { Name(usize), Inside }
struct Loop { again: Vec<usize>, out: Vec<usize> }
struct Reader<'a> {
    toks: Toks, i: usize, deep: usize,
    ops: Vec<Op>, says: Vec<(Word, Option<Arc<str>>, u32)>,
    /// The names there are, the innermost last, each with where its value is kept and whether it may change.
    names: Vec<(String, usize, bool)>, holds: usize, most: usize,
    loops: Vec<Loop>, inside: bool,
    parts: &'a HashMap<String, (usize, usize)>,
    words: &'a HashMap<&'static str, (Word, usize, usize)>,
}

/// Reads a script, or says what is wrong with it: its line and why.
pub fn read(name: &str, text: &str) -> Result<Script, String> {
    let wrong = |why: String| format!("scripts/{name}.js, {why}");
    let all = toks(&text.chars().collect::<Vec<_>>(), 1, 0).map_err(wrong)?;
    let words: HashMap<&'static str, (Word, usize, usize)> = WORDS.iter().map(|(n, w, least, most)| (*n, (*w, *least, *most))).collect();
    // The functions first, so that one can be used above where it is written.
    let mut parts: HashMap<String, (usize, usize)> = HashMap::new();
    let (mut bodies, mut main): (Vec<(String, Toks)>, Toks) = (Vec::new(), Vec::new());
    let (mut i, mut deep) = (0, 0i32);
    while i < all.len() {
        let (tok, line) = &all[i];
        match tok { Tok::Sign("{") => deep += 1, Tok::Sign("}") => deep -= 1, _ => {} }
        if *tok != Tok::Name("function".into()) { main.push(all[i].clone()); i += 1; continue }
        let Some((Tok::Name(called), _)) = all.get(i + 1) else { return Err(wrong(format!("line {line}: a function has a name here: function open() {{ … }}"))) };
        if deep > 0 { return Err(wrong(format!("line {line}: a function stands on its own, not inside something else."))) }
        if words.contains_key(called.as_str()) || parts.contains_key(called) { return Err(wrong(format!("line {line}: there is a “{called}” already."))) }
        let start = i + 2;
        let (mut inner, mut open) = (0, false);
        i = start;
        while let Some((t, _)) = all.get(i) {
            i += 1;
            match t { Tok::Sign("{") => { inner += 1; open = true } Tok::Sign("}") => inner -= 1, Tok::End => return Err(wrong(format!("line {line}: the function “{called}” does not end."))), _ => {} }
            if open && inner == 0 { break }
        }
        let body: Toks = all[start..i].iter().cloned().chain([(Tok::End, *line)]).collect();
        let takes = body.iter().take_while(|(t, _)| *t != Tok::Sign(")")).filter(|(t, _)| matches!(t, Tok::Name(_))).count();
        parts.insert(called.clone(), (bodies.len() + 1, takes));
        bodies.push((called.clone(), body));
    }
    let mut script = Script { name: name.into(), ops: Vec::new(), parts: Vec::new(), says: Vec::new() };
    for (called, toks) in std::iter::once((String::new(), main)).chain(bodies) {
        let inside = !called.is_empty();
        let mut r = Reader { toks, i: 0, deep: 0, ops: std::mem::take(&mut script.ops), says: std::mem::take(&mut script.says), names: Vec::new(), holds: 0, most: 0, loops: Vec::new(), inside, parts: &parts, words: &words };
        let at = r.ops.len();
        let takes = if inside { r.takes().map_err(wrong)? } else { 0 };
        while *r.now() != Tok::End { r.one().map_err(wrong)? }
        r.ops.extend([Op::Give(Val::Nothing), Op::Back]);
        script.parts.push(Part { name: called, at, takes, holds: r.most });
        (script.ops, script.says) = (r.ops, r.says);
    }
    Ok(script)
}

impl Reader<'_> {
    fn now(&self) -> &Tok { &self.toks[self.i.min(self.toks.len() - 1)].0 }
    fn line(&self) -> u32 { self.toks[self.i.min(self.toks.len() - 1)].1 }
    fn wrong<T>(&self, why: impl std::fmt::Display) -> Result<T, String> { Err(format!("line {}: {why}", self.line())) }
    fn is(&self, sign: &str) -> bool { matches!(self.now(), Tok::Sign(s) if *s == sign) }
    fn named(&self, name: &str) -> bool { matches!(self.now(), Tok::Name(n) if n == name) }
    fn eat(&mut self, sign: &str) -> bool { let yes = self.is(sign); if yes { self.i += 1 } yes }
    fn want(&mut self, sign: &str) -> Result<(), String> {
        if self.eat(sign) { return Ok(()) }
        let seen = match self.now() { Tok::Sign(s) => format!("“{s}”"), Tok::Name(n) => format!("“{n}”"), Tok::Num(n) => format!("“{n}”"), Tok::Words(_) | Tok::Mixed(_) => "words".into(), Tok::End => "the end".into() };
        self.wrong(format!("“{sign}” is missing before {seen}."))
    }
    fn name(&mut self) -> Result<String, String> {
        if let Tok::Name(n) = self.now() { let n = n.clone(); self.i += 1; return Ok(n) }
        self.wrong("a name is missing.")
    }
    fn keep(&mut self, name: String, may: bool) -> usize {
        let at = self.holds;
        self.holds += 1;
        self.most = self.most.max(self.holds);
        self.names.push((name, at, may));
        at
    }
    fn takes(&mut self) -> Result<usize, String> {
        self.want("(")?;
        let mut n = 0;
        while !self.eat(")") { let name = self.name()?; self.keep(name, true); n += 1; if !self.is(")") { self.want(",")? } }
        Ok(n)
    }
    fn end(&mut self) { self.eat(";"); }
    fn here(&self) -> usize { self.ops.len() }
    fn set(&mut self, at: usize, to: usize) { match &mut self.ops[at] { Op::Jump(t) | Op::Unless(t) | Op::AndElse(t) | Op::OrElse(t) => *t = to, _ => {} } }
    fn jump(&mut self, op: Op) -> usize { self.ops.push(op); self.ops.len() - 1 }

    fn block(&mut self) -> Result<(), String> {
        if !self.is("{") { return self.one() }
        self.i += 1;
        let (names, holds) = (self.names.len(), self.holds);
        while !self.eat("}") { if *self.now() == Tok::End { return self.wrong("“}” is missing.") } self.one()? }
        self.names.truncate(names);
        self.holds = holds;
        Ok(())
    }
    /// One statement.
    fn one(&mut self) -> Result<(), String> {
        self.deep += 1;
        if self.deep > DEEP { return self.wrong("this lies too deep in other things.") }
        let done = self.one_of();
        self.deep -= 1;
        done
    }
    fn one_of(&mut self) -> Result<(), String> {
        if self.eat(";") { return Ok(()) }
        if self.is("{") { return self.block() }
        self.ops.push(Op::Line(self.line()));
        let word = match self.now() { Tok::Name(n) => n.clone(), _ => String::new() };
        match word.as_str() {
            "let" | "const" | "var" => { self.i += 1; self.fresh(word != "const")?; self.end() }
            "if" => {
                self.i += 1;
                self.want("(")?; self.ex()?; self.want(")")?;
                let no = self.jump(Op::Unless(0));
                self.block()?;
                if self.named("else") {
                    self.i += 1;
                    let over = self.jump(Op::Jump(0));
                    let here = self.here(); self.set(no, here);
                    self.block()?;
                    let here = self.here(); self.set(over, here);
                } else { let here = self.here(); self.set(no, here) }
            }
            "while" => {
                self.i += 1;
                let top = self.here();
                self.want("(")?; self.ex()?; self.want(")")?;
                let no = self.jump(Op::Unless(0));
                self.loops.push(Loop { again: Vec::new(), out: vec![no] });
                self.block()?;
                self.ops.push(Op::Jump(top));
                self.leave(top);
            }
            "for" => self.each()?,
            "break" | "continue" => {
                if self.loops.is_empty() { return self.wrong(format!("“{word}” is for inside a loop.")) }
                self.i += 1;
                let at = self.jump(Op::Jump(0));
                if let Some(l) = self.loops.last_mut() { if word == "break" { l.out.push(at) } else { l.again.push(at) } }
                self.end();
            }
            "return" => {
                self.i += 1;
                if self.is(";") || self.is("}") || *self.now() == Tok::End { self.ops.push(Op::Give(Val::Nothing)) } else if self.inside { self.ex()? } else { return self.wrong("only a function gives something back.") }
                self.ops.push(Op::Back);
                self.end();
            }
            "class" | "import" | "export" | "async" | "await" | "try" | "throw" | "switch" | "do" | "new" | "yield" => return self.wrong(format!("“{word}” is not part of the code games have here.")),
            _ => { self.ex()?; self.ops.push(Op::Drop); self.end() }
        }
        Ok(())
    }
    fn fresh(&mut self, may: bool) -> Result<(), String> {
        loop {
            if self.is("{") || self.is("[") { self.apart(may)?; if self.eat(",") { continue } return Ok(()) }
            let name = self.name()?;
            if name == "it" || name == "you" { return self.wrong(format!("“{name}” is who the rule is about; choose another name.")) }
            if self.eat("=") { self.ex()? } else { self.ops.push(Op::Give(Val::Nothing)) }
            let at = self.keep(name, may);
            self.ops.push(Op::Store(at));
            if !self.eat(",") { return Ok(()) }
        }
    }
    /// `{x, y: high} = place(it)` and `[a, b] = list`: each by a name of its own.
    fn apart(&mut self, may: bool) -> Result<(), String> {
        let (named, mut each) = (self.eat("{"), Vec::new());
        if !named { self.want("[")? }
        let end = if named { "}" } else { "]" };
        while !self.eat(end) {
            let name = self.name()?;
            let of = if named { Val::Words(name.as_str().into()) } else { Val::Num(each.len() as f64) };
            let name = if named && self.eat(":") { self.name()? } else { name };
            if name == "it" || name == "you" { return self.wrong(format!("“{name}” is who the rule is about; choose another name.")) }
            each.push((of, name));
            if !self.is(end) { self.want(",")? }
        }
        self.want("=")?;
        self.ex()?;
        let all = self.keep(String::new(), false);
        self.ops.push(Op::Store(all));
        for (of, name) in each {
            let at = self.keep(name, may);
            self.ops.extend([Op::Load(all), Op::Give(of), Op::Get, Op::Store(at)]);
        }
        Ok(())
    }
    fn leave(&mut self, again: usize) {
        let out = self.here();
        if let Some(l) = self.loops.pop() { for at in l.again { self.set(at, again) } for at in l.out { self.set(at, out) } }
    }
    fn each(&mut self) -> Result<(), String> {
        self.i += 1;
        self.want("(")?;
        let (names, holds) = (self.names.len(), self.holds);
        let of = matches!(self.toks.get(self.i + 2), Some((Tok::Name(n), _)) if n == "of");
        if of {
            self.i += 1;
            let name = self.name()?;
            self.i += 1;
            self.ex()?;
            self.want(")")?;
            let (list, n) = (self.keep(String::new(), false), self.keep(String::new(), false));
            let x = self.keep(name, true);
            let long: Arc<str> = "length".into();
            self.ops.extend([Op::Store(list), Op::Give(Val::Num(0.0)), Op::Store(n)]);
            let top = self.here();
            self.ops.extend([Op::Load(n), Op::Load(list), Op::Give(Val::Words(long)), Op::Get, Op::With(With::Under)]);
            let out = self.jump(Op::Unless(0));
            self.ops.extend([Op::Load(list), Op::Load(n), Op::Get, Op::Store(x)]);
            self.loops.push(Loop { again: Vec::new(), out: vec![out] });
            self.block()?;
            let next = self.here();
            self.ops.extend([Op::Load(n), Op::Give(Val::Num(1.0)), Op::With(With::Add), Op::Store(n), Op::Jump(top)]);
            self.leave(next);
        } else {
            if self.named("let") || self.named("var") || self.named("const") { self.i += 1; self.fresh(true)? } else if !self.is(";") { self.ex()?; self.ops.push(Op::Drop) }
            self.want(";")?;
            let top = self.here();
            if self.is(";") { self.ops.push(Op::Give(Val::Is(true))) } else { self.ex()? }
            self.want(";")?;
            let out = self.jump(Op::Unless(0));
            let body = self.jump(Op::Jump(0));
            let next = self.here();
            if !self.is(")") { self.ex()?; self.ops.push(Op::Drop) }
            self.want(")")?;
            self.ops.push(Op::Jump(top));
            let here = self.here(); self.set(body, here);
            self.loops.push(Loop { again: Vec::new(), out: vec![out] });
            self.block()?;
            self.ops.push(Op::Jump(next));
            self.leave(next);
        }
        self.names.truncate(names);
        self.holds = holds;
        Ok(())
    }

    fn ex(&mut self) -> Result<(), String> {
        self.deep += 1;
        if self.deep > DEEP { return self.wrong("this lies too deep in other things.") }
        let done = self.either();
        self.deep -= 1;
        done
    }
    /// `a ? b : c`, and giving a value.
    fn either(&mut self) -> Result<(), String> {
        let place = self.with(0)?;
        const SETS: &[(&str, With)] = &[("+=", With::Add), ("-=", With::Less), ("*=", With::Times), ("/=", With::By), ("%=", With::Rest)];
        let how = SETS.iter().find(|(s, _)| self.is(s)).map(|(_, w)| *w);
        if self.is("=") || how.is_some() {
            let Some(place) = place else { return self.wrong("this cannot be given a value.") };
            self.i += 1;
            return self.give(place, how, |r| r.ex());
        }
        if self.eat("?") {
            let no = self.jump(Op::Unless(0));
            self.ex()?;
            self.want(":")?;
            let over = self.jump(Op::Jump(0));
            let here = self.here(); self.set(no, here);
            self.ex()?;
            let here = self.here(); self.set(over, here);
        }
        Ok(())
    }
    /// What was just loaded gets a value instead, or what it has with something; the value stays on the pile.
    fn give(&mut self, place: Place, how: Option<With>, value: impl Fn(&mut Self) -> Result<(), String>) -> Result<(), String> {
        self.ops.pop();
        match place {
            Place::Name(at) => {
                if let Some(w) = how { self.ops.push(Op::Load(at)); value(self)?; self.ops.push(Op::With(w)) } else { value(self)? }
                self.ops.extend([Op::Twice, Op::Store(at)]);
            }
            Place::Inside => {
                if let Some(w) = how { self.ops.extend([Op::TwoTwice, Op::Get]); value(self)?; self.ops.push(Op::With(w)) } else { value(self)? }
                self.ops.push(Op::Put);
            }
        }
        Ok(())
    }
    fn with(&mut self, least: u8) -> Result<Option<Place>, String> {
        const ALL: &[(&str, u8, Option<With>)] = &[("??", 1, None), ("||", 1, None), ("&&", 2, None), ("===", 3, Some(With::Same)), ("!==", 3, Some(With::Other)), ("==", 3, Some(With::Same)), ("!=", 3, Some(With::Other)), ("<", 4, Some(With::Under)), (">", 4, Some(With::Over)), ("<=", 4, Some(With::UpTo)), (">=", 4, Some(With::From)), ("+", 5, Some(With::Add)), ("-", 5, Some(With::Less)), ("*", 6, Some(With::Times)), ("/", 6, Some(With::By)), ("%", 6, Some(With::Rest)), ("**", 7, Some(With::Power))];
        let mut place = self.before()?;
        while let Some((sign, how, op)) = ALL.iter().find(|(s, ..)| self.is(s)).filter(|(_, how, _)| *how >= least.max(1)) {
            self.i += 1;
            place = None;
            match op {
                Some(w) => { self.with(if *sign == "**" { *how } else { how + 1 })?; self.ops.push(Op::With(*w)) }
                None => {
                    if *sign == "??" { return self.wrong("“??” is not part of the code games have here; use “||”.") }
                    let at = self.jump(if *sign == "&&" { Op::AndElse(0) } else { Op::OrElse(0) });
                    self.with(how + 1)?;
                    let here = self.here(); self.set(at, here);
                }
            }
        }
        Ok(place)
    }
    fn before(&mut self) -> Result<Option<Place>, String> {
        if self.eat("!") { self.deeper()?; self.ops.push(Op::Not); return Ok(None) }
        if self.eat("-") { self.deeper()?; self.ops.push(Op::Minus); return Ok(None) }
        if self.eat("+") { self.deeper()?; return Ok(None) }
        for (sign, by) in [("++", With::Add), ("--", With::Less)] {
            if self.eat(sign) {
                let Some(place) = self.before()? else { return self.wrong(format!("“{sign}” is for something with a name.")) };
                self.give(place, Some(by), |r| { r.ops.push(Op::Give(Val::Num(1.0))); Ok(()) })?;
                return Ok(None);
            }
        }
        let place = self.after()?;
        for (sign, by, back) in [("++", With::Add, With::Less), ("--", With::Less, With::Add)] {
            if self.is(sign) {
                let Some(place) = place else { return self.wrong(format!("“{sign}” is for something with a name.")) };
                self.i += 1;
                self.give(place, Some(by), |r| { r.ops.push(Op::Give(Val::Num(1.0))); Ok(()) })?;
                // What it was before is what `i++` is.
                self.ops.extend([Op::Give(Val::Num(1.0)), Op::With(back)]);
                return Ok(None);
            }
        }
        Ok(place)
    }
    fn deeper(&mut self) -> Result<(), String> {
        self.deep += 1;
        if self.deep > DEEP { return self.wrong("this lies too deep in other things.") }
        self.before()?;
        self.deep -= 1;
        Ok(())
    }
    /// What comes after the first: `.x`, `[0]`.
    fn after(&mut self) -> Result<Option<Place>, String> {
        let mut place = self.first()?;
        loop {
            if self.eat(".") {
                let name = self.name()?;
                if self.is("(") {
                    self.i += 1;
                    match name.as_str() {
                        "push" => { self.ex()?; self.want(")")?; self.ops.push(Op::Push) }
                        "pop" => { self.want(")")?; self.ops.push(Op::Pop) }
                        _ => return self.wrong(format!("“.{name}()” is not part of the code games have here. A list has .push(), .pop() and .length; go through it with “for (const x of list)”.")),
                    }
                    place = None;
                } else { self.ops.extend([Op::Give(Val::Words(name.as_str().into())), Op::Get]); place = Some(Place::Inside) }
            } else if self.eat("[") { self.ex()?; self.want("]")?; self.ops.push(Op::Get); place = Some(Place::Inside) } else { return Ok(place) }
        }
    }
    fn first(&mut self) -> Result<Option<Place>, String> {
        let (tok, line) = (self.now().clone(), self.line());
        self.i += 1;
        match tok {
            Tok::Num(n) => self.ops.push(Op::Give(Val::Num(n))),
            Tok::Words(w) => self.ops.push(Op::Give(Val::Words(w.as_str().into()))),
            Tok::Mixed(all) => {
                self.ops.push(Op::Give(Val::Words("".into())));
                for (words, ex) in all {
                    if !words.is_empty() { self.ops.extend([Op::Give(Val::Words(words.as_str().into())), Op::With(With::Add)]) }
                    let Some(ex) = ex else { continue };
                    let (was, i) = (std::mem::replace(&mut self.toks, ex), std::mem::replace(&mut self.i, 0));
                    self.ex()?;
                    if *self.now() != Tok::End { return self.wrong("“}” is missing in the words.") }
                    (self.toks, self.i) = (was, i);
                    self.ops.push(Op::With(With::Add));
                }
            }
            Tok::Sign("(") => { self.ex()?; self.want(")")? }
            Tok::Sign("[") => {
                let mut n = 0;
                while !self.eat("]") { self.ex()?; n += 1; if !self.is("]") { self.want(",")? } }
                self.ops.push(Op::List(n));
            }
            Tok::Sign("{") => {
                let mut names: Vec<Arc<str>> = Vec::new();
                while !self.eat("}") {
                    let (name, short) = match self.now().clone() { Tok::Words(w) => { self.i += 1; (w, false) } _ => (self.name()?, true) };
                    names.push(name.as_str().into());
                    if self.eat(":") { self.ex()? } else if short { self.i -= 1; self.first()?; } else { return self.wrong("“:” is missing.") }
                    if !self.is("}") { self.want(",")? }
                }
                self.ops.push(Op::Named(names.into()));
            }
            Tok::Name(name) => return self.word(&name, line),
            Tok::Sign(s) => { self.i -= 1; return self.wrong(format!("“{s}” is not expected here.")) }
            Tok::End => { self.i -= 1; return self.wrong("something is missing at the end.") }
        }
        Ok(None)
    }
    fn word(&mut self, name: &str, line: u32) -> Result<Option<Place>, String> {
        match name {
            "true" | "false" => { self.ops.push(Op::Give(Val::Is(name == "true"))); return Ok(None) }
            "null" | "undefined" => { self.ops.push(Op::Give(Val::Nothing)); return Ok(None) }
            "it" => { self.ops.push(Op::It); return Ok(None) }
            "you" => { self.ops.push(Op::Give(Val::Thing(YOU.into()))); return Ok(None) }
            "Math" => {
                self.want(".")?;
                let of = self.name()?;
                if of == "PI" { self.ops.push(Op::Give(Val::Num(std::f64::consts::PI))); return Ok(None) }
                if of == "random" { self.want("(")?; self.want(")")?; self.ops.push(Op::Say(Word::Random, 0)); return Ok(None) }
                let Some((_, sum, takes)) = SUMS.iter().find(|(n, ..)| *n == of) else { return self.wrong(format!("there is no Math.{of} here.")) };
                let n = self.given()?;
                if matches!(sum, Sum::Min | Sum::Max) && n > 2 { for _ in 2..n { self.ops.push(Op::Sum(*sum)) } } else if n != *takes { return self.wrong(format!("Math.{of} takes {takes}.")) }
                self.ops.push(Op::Sum(*sum));
                return Ok(None);
            }
            _ => {}
        }
        if self.is("(") {
            let written = match self.toks.get(self.i + 1) { Some((Tok::Words(w), _)) => Some(Arc::from(w.as_str())), _ => None };
            let n = self.given()?;
            if let Some(&(part, takes)) = self.parts.get(name) {
                if n != takes { return Err(format!("line {line}: “{name}” takes {takes}, and gets {n}.")) }
                self.ops.push(Op::Call(part, n));
                return Ok(None);
            }
            let Some(&(word, least, most)) = self.words.get(name) else { return Err(format!("line {line}: there is no “{name}” to call. There are: {}.", WORDS.iter().map(|(n, ..)| *n).collect::<Vec<_>>().join(", "))) };
            if n < least || n > most { return Err(format!("line {line}: “{name}” takes {}, and gets {n}.", if least == most { least.to_string() } else { format!("{least} to {most}") })) }
            self.says.push((word, written, line));
            self.ops.push(Op::Say(word, n));
            return Ok(None);
        }
        let Some((_, at, may)) = self.names.iter().rev().find(|(n, ..)| n == name) else {
            return Err(format!("line {line}: there is no “{name}” here.{}", if self.inside { " A function sees only what it is given; what is kept between times is kept with set() and count()." } else { "" }));
        };
        let (at, may) = (*at, *may);
        self.ops.push(Op::Load(at));
        if !may && ["=", "+=", "-=", "*=", "/=", "%=", "++", "--"].iter().any(|s| self.is(s)) { return self.wrong(format!("“{name}” is a const, which stays as it is. Use let.")) }
        Ok(Some(Place::Name(at)))
    }
    /// What is between brackets after a word.
    fn given(&mut self) -> Result<usize, String> {
        self.want("(")?;
        let mut n = 0;
        while !self.eat(")") { self.ex()?; n += 1; if !self.is(")") { self.want(",")? } }
        Ok(n)
    }
}
