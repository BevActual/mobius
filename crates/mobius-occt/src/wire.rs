//! What goes over the pipe between Mobius and the CAD engine's own program (`mobius-cad`): a length, then an [`Ask`]
//! or a [`Reply`]. Plain numbers in the computer's own order, as both ends are the same build on the same machine;
//! triangles by the hundred thousand go through without being written out as text.

use std::io::{Error, ErrorKind, Read, Result, Write};

/// What the engine can be asked. A solid it makes stays with it, under the number Mobius gave it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[repr(u8)]
pub enum Op {
    /// Whether the engine is there; the first thing asked.
    Hello,
    Box, Cylinder, Sphere, Torus, Prism, Revolve, ReadStep,
    Transformed, Boolean, Fillet, Shell, Chamfer, Together, Solid,
    Edges, Faces, Volume, Valid, Counts, Bounds, Solids, WriteStep, Mesh, Drawing,
    /// A solid is no longer needed. Not answered.
    Free,
}
const OPS: [Op; 26] = [
    Op::Hello, Op::Box, Op::Cylinder, Op::Sphere, Op::Torus, Op::Prism, Op::Revolve, Op::ReadStep, Op::Transformed, Op::Boolean, Op::Fillet, Op::Shell,
    Op::Chamfer, Op::Together, Op::Solid, Op::Edges, Op::Faces, Op::Volume, Op::Valid, Op::Counts, Op::Bounds, Op::Solids, Op::WriteStep, Op::Mesh, Op::Drawing, Op::Free,
];

/// One request. `id` names it for its answer, and is the number of the solid it makes, if it makes one.
#[derive(Clone, Debug, PartialEq)]
pub struct Ask {
    pub id: u32,
    pub op: Op,
    /// The solids it works on.
    pub solids: Vec<u32>,
    pub nums: Vec<f64>,
    pub ints: Vec<i32>,
    /// A path or names, for the calls that take them.
    pub text: String,
}

/// The answer to the request with this `id`: why it failed, or what it gave.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Reply {
    pub id: u32,
    pub error: Option<String>,
    pub nums: Vec<f64>,
    pub floats: Vec<f32>,
    pub ints: Vec<u32>,
    /// A name, for the calls that give one.
    pub text: String,
}

/// The most one message may hold: a length past this is not a message of ours.
const LIMIT: usize = 1 << 30;

fn bad(what: &str) -> Error {
    Error::new(ErrorKind::InvalidData, what.to_owned())
}

struct Out(Vec<u8>);
impl Out {
    fn list<T: Copy, const N: usize>(&mut self, items: &[T], bytes: impl Fn(T) -> [u8; N]) {
        self.0.extend((items.len() as u32).to_ne_bytes());
        self.0.reserve(items.len() * N);
        for &i in items { self.0.extend(bytes(i)) }
    }
    fn send(self, to: &mut impl Write) -> Result<()> {
        if self.0.len() > LIMIT { return Err(bad("too much for one message")) }
        to.write_all(&(self.0.len() as u32).to_ne_bytes())?;
        to.write_all(&self.0)?;
        to.flush()
    }
}

struct In<'a>(&'a [u8]);
impl<'a> In<'a> {
    fn take<const N: usize>(&mut self) -> Result<[u8; N]> {
        let (head, rest) = self.0.split_first_chunk::<N>().ok_or_else(|| bad("a message ended early"))?;
        self.0 = rest;
        Ok(*head)
    }
    fn number(&mut self) -> Result<u32> { Ok(u32::from_ne_bytes(self.take()?)) }
    fn list<T, const N: usize>(&mut self, read: impl Fn([u8; N]) -> T) -> Result<Vec<T>> {
        let bytes = self.number()? as usize * N;
        let (mine, rest) = self.0.split_at_checked(bytes).ok_or_else(|| bad("a message ended early"))?;
        self.0 = rest;
        Ok(mine.chunks_exact(N).filter_map(|c| c.first_chunk::<N>()).map(|c| read(*c)).collect())
    }
    fn text(&mut self) -> Result<String> { String::from_utf8(self.list(|[b]: [u8; 1]| b)?).map_err(|_| bad("text that is not text")) }
}

/// The next message, or None when the other end has closed the pipe.
fn message(from: &mut impl Read) -> Result<Option<Vec<u8>>> {
    let mut length = [0u8; 4];
    match from.read_exact(&mut length) {
        Err(e) if e.kind() == ErrorKind::UnexpectedEof => return Ok(None),
        other => other?,
    }
    let length = u32::from_ne_bytes(length) as usize;
    if length > LIMIT { return Err(bad("not a message of ours")) }
    let mut bytes = vec![0; length];
    from.read_exact(&mut bytes)?;
    Ok(Some(bytes))
}

impl Ask {
    pub fn send(&self, to: &mut impl Write) -> Result<()> {
        let mut out = Out(vec![self.op as u8]);
        out.0.extend(self.id.to_ne_bytes());
        out.list(&self.solids, u32::to_ne_bytes);
        out.list(&self.nums, f64::to_ne_bytes);
        out.list(&self.ints, i32::to_ne_bytes);
        out.list(self.text.as_bytes(), |b| [b]);
        out.send(to)
    }
    pub fn read(from: &mut impl Read) -> Result<Option<Ask>> {
        let Some(bytes) = message(from)? else { return Ok(None) };
        let mut m = In(&bytes);
        let [op] = m.take()?;
        let op = *OPS.get(op as usize).ok_or_else(|| bad("a request the engine does not know"))?;
        Ok(Some(Ask { op, id: m.number()?, solids: m.list(u32::from_ne_bytes)?, nums: m.list(f64::from_ne_bytes)?, ints: m.list(i32::from_ne_bytes)?, text: m.text()? }))
    }
}

impl Reply {
    pub fn send(&self, to: &mut impl Write) -> Result<()> {
        let mut out = Out(vec![u8::from(self.error.is_some())]);
        out.0.extend(self.id.to_ne_bytes());
        out.list(self.error.as_deref().unwrap_or_default().as_bytes(), |b| [b]);
        out.list(&self.nums, f64::to_ne_bytes);
        out.list(&self.floats, f32::to_ne_bytes);
        out.list(&self.ints, u32::to_ne_bytes);
        out.list(self.text.as_bytes(), |b| [b]);
        out.send(to)
    }
    pub fn read(from: &mut impl Read) -> Result<Option<Reply>> {
        let Some(bytes) = message(from)? else { return Ok(None) };
        let mut m = In(&bytes);
        let [failed] = m.take()?;
        let id = m.number()?;
        let error = m.text()?;
        Ok(Some(Reply { id, error: (failed != 0).then_some(error), nums: m.list(f64::from_ne_bytes)?, floats: m.list(f32::from_ne_bytes)?, ints: m.list(u32::from_ne_bytes)?, text: m.text()? }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_request_and_answer_comes_out_as_it_went_in() {
        assert!(OPS.iter().enumerate().all(|(i, &op)| op as usize == i) && OPS.last() == Some(&Op::Free));
        let mut pipe = Vec::new();
        let asks: Vec<Ask> = OPS.iter().enumerate().map(|(i, &op)| Ask { id: i as u32, op, solids: vec![7, 8], nums: vec![0.1, -2.5e300], ints: vec![-1], text: "C:\\Größe.step".into() }).collect();
        for a in &asks { a.send(&mut pipe).unwrap_or_else(|e| unreachable!("{e}")) }
        let mut from = pipe.as_slice();
        for a in asks { assert_eq!(Ask::read(&mut from).ok().flatten(), Some(a)) }
        assert!(matches!(Ask::read(&mut from), Ok(None)));

        let replies = [
            Reply { id: 3, nums: vec![1.0; 6], floats: vec![0.5; 9], ints: vec![0, 1, 2], text: "Größe".into(), error: None },
            Reply { id: 4, error: Some(String::new()), ..Reply::default() },
        ];
        let mut pipe = Vec::new();
        for r in &replies { r.send(&mut pipe).unwrap_or_else(|e| unreachable!("{e}")) }
        let mut from = pipe.as_slice();
        for r in replies { assert_eq!(Reply::read(&mut from).ok().flatten(), Some(r)) }
    }

    #[test]
    fn what_is_cut_short_or_not_ours_is_an_error() {
        let mut pipe = Vec::new();
        Ask { id: 1, op: Op::Box, solids: vec![], nums: vec![1.0; 3], ints: vec![], text: String::new() }.send(&mut pipe).unwrap_or_else(|e| unreachable!("{e}"));
        assert!(Ask::read(&mut &pipe[..pipe.len() - 1]).is_err());
        assert!(Ask::read(&mut b"Hello there, this is no message".as_slice()).is_err());
        pipe[4] = 200;
        assert!(Ask::read(&mut pipe.as_slice()).is_err());
    }
}
