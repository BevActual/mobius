//! The CAD engine's own program (`mobius-cad`): opens Open CASCADE, holds the solids it makes, and answers what
//! Mobius asks on its standard input until that closes. Whatever goes wrong inside Open CASCADE ends this program and
//! not Mobius.

use std::collections::HashMap;
use std::path::Path;
use std::sync::mpsc::{Receiver, Sender, channel};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, PoisonError};

use crate::ffi::{Calls, Handle};
use crate::wire::{Ask, Op, Reply};

type Solids = Arc<Mutex<HashMap<u32, Arc<Handle<'static>>>>>;

fn lock<T>(m: &Mutex<T>) -> std::sync::MutexGuard<'_, T> { m.lock().unwrap_or_else(PoisonError::into_inner) }

/// Runs until Mobius closes the pipe. `library` is the shim to open.
pub fn run(library: &Path) -> std::io::Result<()> {
    let opened: Result<&'static Calls, String> = Calls::open(library).map(|c| &*Box::leak(Box::new(c)));
    let calls = match opened {
        Ok(calls) => calls,
        Err(why) => {
            // Said as the answer to the hello, so that Mobius can pass it on.
            if let Some(ask) = Ask::read(&mut std::io::stdin().lock())? {
                Reply { id: ask.id, error: Some(why), ..Reply::default() }.send(&mut std::io::stdout().lock())?;
            }
            return Ok(());
        }
    };
    let solids: Solids = Arc::default();
    // As many workers as requests are under way at once: two parts can be built at the same time, as they could when the
    // engine ran inside Mobius.
    let (work, waiting) = channel::<Ask>();
    let waiting = Arc::new(Mutex::new(waiting));
    let free = Arc::new(AtomicUsize::new(0));
    let mut stdin = std::io::stdin().lock();
    while let Some(ask) = Ask::read(&mut stdin)? {
        if ask.op == Op::Free {
            for id in &ask.solids { lock(&solids).remove(id); }
            continue;
        }
        if free.fetch_update(Ordering::SeqCst, Ordering::SeqCst, |n| n.checked_sub(1)).is_err() {
            let (waiting, solids, free) = (waiting.clone(), solids.clone(), free.clone());
            std::thread::spawn(move || worker(calls, &waiting, &solids, &free));
        }
        let _ = Sender::send(&work, ask);
    }
    Ok(())
}

fn worker(calls: &'static Calls, waiting: &Mutex<Receiver<Ask>>, solids: &Solids, free: &AtomicUsize) {
    loop {
        let Ok(ask) = lock(waiting).recv() else { return };
        let id = ask.id;
        let mut reply = answer(calls, solids, ask).unwrap_or_else(|why| Reply { error: Some(why), ..Reply::default() });
        reply.id = id;
        // Free before the answer is out: the next request may follow it at once.
        free.fetch_add(1, Ordering::SeqCst);
        if reply.send(&mut std::io::stdout().lock()).is_err() { return }
    }
}

fn answer(k: &'static Calls, solids: &Solids, ask: Ask) -> Result<Reply, String> {
    let short = || "the CAD engine was asked for something incomplete".to_owned();
    let num = |i: usize| ask.nums.get(i).copied().ok_or_else(short);
    let int = |i: usize| ask.ints.get(i).copied().ok_or_else(short);
    let solid = |i: usize| ask.solids.get(i).and_then(|id| lock(solids).get(id).cloned()).ok_or_else(short);
    // An outline's points, then its arcs: how many numbers are points is the first whole number.
    let outline = || ask.nums.split_at_checked(int(0)?.max(0) as usize).ok_or_else(short);
    let done = Reply::default;
    let made = match ask.op {
        Op::Box => k.call3(k.boxed, num(0)?, num(1)?, num(2)?),
        Op::Cylinder => k.call3(k.cylinder, num(0)?, num(1)?, num(2)?),
        Op::Sphere => k.sphere(num(0)?),
        Op::Torus => k.torus(num(0)?, num(1)?),
        Op::Prism => {
            let (xy, rest) = outline()?;
            let (h, bulges) = rest.split_first().ok_or_else(short)?;
            k.prism(xy, bulges, *h)
        }
        Op::Revolve => outline().and_then(|(rz, bulges)| k.revolve(rz, bulges)),
        Op::ReadStep => {
            // OCCT's STEP reader keeps its settings in one place for the whole program: one file is read at a time.
            static ONE: Mutex<()> = Mutex::new(());
            let _one = lock(&ONE);
            k.read_step(Path::new(&ask.text))
        }
        Op::Together => {
            let all = (0..ask.solids.len()).map(solid).collect::<Result<Vec<_>, _>>()?;
            let named: Vec<(&Handle<'_>, &str)> = all.iter().map(|s| &**s).zip(ask.text.split('\0')).collect();
            k.together(&named)
        }
        Op::Solid => {
            let (one, name) = k.solid(&*solid(0)?, int(0)?.max(0) as usize)?;
            lock(solids).insert(ask.id, Arc::new(one));
            return Ok(Reply { text: name, ..done() });
        }
        Op::Solids => return Ok(Reply { ints: vec![k.solids(&*solid(0)?)? as u32], ..done() }),
        Op::Transformed => k.transformed(&*solid(0)?, ask.nums.first_chunk::<12>().ok_or_else(short)?),
        Op::Boolean => k.boolean(&*solid(0)?, &*solid(1)?, int(0)?),
        Op::Fillet => k.fillet(&*solid(0)?, num(0)?, &ask.ints),
        Op::Shell => k.shell(&*solid(0)?, num(0)?, &ask.ints),
        Op::Chamfer => k.chamfer(&*solid(0)?, num(0)?, &ask.ints),
        Op::Edges | Op::Faces => return Ok(Reply { nums: k.described(&*solid(0)?, ask.op == Op::Faces)?.concat(), ..done() }),
        Op::Volume => return Ok(Reply { nums: vec![k.volume(&*solid(0)?)?], ..done() }),
        Op::Valid => return Ok(Reply { ints: vec![u32::from(k.valid(&*solid(0)?))], ..done() }),
        Op::Counts => {
            let (faces, edges) = k.counts(&*solid(0)?)?;
            return Ok(Reply { ints: vec![faces as u32, edges as u32], ..done() });
        }
        Op::Bounds => {
            let (lo, hi) = k.bounds(&*solid(0)?)?;
            return Ok(Reply { nums: [lo, hi].concat(), ..done() });
        }
        Op::WriteStep => return k.write_step(&*solid(0)?, Path::new(&ask.text)).map(|()| done()),
        Op::Mesh => {
            // Triangles, then the face of each: three numbers and one a triangle.
            let (floats, mut ints, faces) = k.mesh(&*solid(0)?, num(0)?)?;
            ints.extend(faces);
            return Ok(Reply { floats, ints, ..done() });
        }
        Op::Drawing => {
            let look = ask.nums.first_chunk::<3>().ok_or_else(short)?;
            let right = ask.nums.get(3..).and_then(|n| n.first_chunk::<3>()).ok_or_else(short)?;
            let lines = k.drawing(&*solid(0)?, *look, *right, num(6)?)?;
            // Two whole numbers a line: whether it is hidden, and how many points it has.
            return Ok(Reply { ints: lines.iter().flat_map(|(hidden, p)| [u32::from(*hidden), p.len() as u32]).collect(), nums: lines.iter().flat_map(|(_, p)| p.iter().flatten().copied()).collect(), ..done() });
        }
        Op::Hello | Op::Free => return Ok(done()),
    }?;
    lock(solids).insert(ask.id, Arc::new(made));
    Ok(done())
}
