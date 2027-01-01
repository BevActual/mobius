//! The arithmetic Lab needs on tables of numbers, and the only place that names the library doing it (Candle, on the
//! processor). To move to another library, or to our own, write these few calls for it.
use crate::Said;
use candle_core::{D, Device, Tensor};

/// A table of numbers, of one dimension or more.
#[derive(Clone, Debug)]
pub struct Table(Tensor);

fn said<T>(r: candle_core::Result<T>) -> Said<T> {
    r.map_err(|e| format!("Lab’s sums went wrong: {e}"))
}

impl Table {
    pub fn new(numbers: Vec<f32>, shape: &[usize]) -> Said<Table> {
        said(Tensor::from_vec(numbers, shape, &Device::Cpu)).map(Table)
    }
    pub fn numbers(&self) -> Said<Vec<f32>> {
        said(self.0.flatten_all().and_then(|t| t.to_vec1()))
    }
    pub fn shaped(&self, shape: &[usize]) -> Said<Table> {
        said(self.0.reshape(shape)).map(Table)
    }
    /// The last two dimensions the other way round.
    pub fn turned(&self) -> Said<Table> {
        said(self.0.t().and_then(|t| t.contiguous())).map(Table)
    }
    /// The last two dimensions the other way round without moving a number: what a model's large tables are multiplied by, as
    /// moving them would take longer than the sum itself.
    pub fn seen_turned(&self) -> Said<Table> {
        said(self.0.t()).map(Table)
    }
    /// Two dimensions in each other's place.
    pub fn swapped(&self, a: usize, b: usize) -> Said<Table> {
        said(self.0.transpose(a, b).and_then(|t| t.contiguous())).map(Table)
    }
    /// Some rows: `many` from `from`, along dimension `of`.
    pub fn part(&self, of: usize, from: usize, many: usize) -> Said<Table> {
        said(self.0.narrow(of, from, many).and_then(|t| t.contiguous())).map(Table)
    }
    pub fn rows(&self, which: &[u32]) -> Said<Table> {
        said(Tensor::new(which, &Device::Cpu).and_then(|ix| self.0.index_select(&ix, 0))).map(Table)
    }
    /// Tables of one shape stood on each other.
    pub fn stacked(all: &[Table]) -> Said<Table> {
        said(Tensor::cat(&all.iter().map(|t| &t.0).collect::<Vec<_>>(), 0)).map(Table)
    }
    /// Two tables side by side, along the last dimension.
    pub fn beside(a: &Table, b: &Table) -> Said<Table> {
        said(Tensor::cat(&[&a.0, &b.0], D::Minus1)).map(Table)
    }
    pub fn shape(&self) -> &[usize] {
        self.0.dims()
    }
    /// Each of dimension 0 said `times` times after itself.
    pub fn repeated(&self, times: usize) -> Said<Table> {
        let mut shape = self.0.dims().to_vec();
        let mut wide = vec![shape[0], times];
        wide.extend_from_slice(&shape[1..]);
        shape[0] *= times;
        said(self.0.unsqueeze(1).and_then(|t| t.expand(wide)).and_then(|t| t.reshape(shape))).map(Table)
    }
    pub fn plus(&self, other: &Table) -> Said<Table> {
        said(self.0.broadcast_add(&other.0)).map(Table)
    }
    pub fn minus(&self, other: &Table) -> Said<Table> {
        said(self.0.broadcast_sub(&other.0)).map(Table)
    }
    pub fn times(&self, other: &Table) -> Said<Table> {
        said(self.0.broadcast_mul(&other.0)).map(Table)
    }
    pub fn scaled(&self, by: f64) -> Said<Table> {
        said(&self.0 * by).map(Table)
    }
    /// The product of two tables.
    pub fn by(&self, other: &Table) -> Said<Table> {
        said(self.0.matmul(&other.0)).map(Table)
    }
    /// Each row brought to one size, then weighed (RMSNorm).
    pub fn evened(&self, weigh: &Table, least: f64) -> Said<Table> {
        said((|| {
            let size = (self.0.sqr()?.mean_keepdim(D::Minus1)? + least)?.sqrt()?;
            self.0.broadcast_div(&size)?.broadcast_mul(&weigh.0)
        })()).map(Table)
    }
    pub fn silu(&self) -> Said<Table> {
        said(self.0.silu()).map(Table)
    }
    /// Each row as chances that add up to one.
    pub fn chances(&self) -> Said<Table> {
        said((|| {
            let most = self.0.max_keepdim(D::Minus1)?;
            let up = self.0.broadcast_sub(&most)?.exp()?;
            up.broadcast_div(&up.sum_keepdim(D::Minus1)?)
        })()).map(Table)
    }
    /// The largest of each row of a table of two dimensions: where it is and what it is.
    pub fn largest(&self) -> Said<Vec<(u32, f32)>> {
        said((|| {
            let at = self.0.argmax(D::Minus1)?.to_vec1::<u32>()?;
            Ok(at.into_iter().zip(self.0.max(D::Minus1)?.to_vec1::<f32>()?).collect())
        })())
    }
}
