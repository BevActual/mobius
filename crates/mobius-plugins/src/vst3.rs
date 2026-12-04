//! VST3 plug-ins (docs/design/plugins.md, step 5), hosted the same way as CLAP ones (host.rs): one plug-in in this
//! process, the engine on the other side of `mobius-plugin-link`'s shared block and control line. Bindings are the
//! `vst3` crate's (MIT or Apache-2.0), generated from Steinberg's VST 3 SDK headers (MIT since 3.8).
//!
//! - A file is a `.vst3` bundle folder (`Contents/<arch>-win|linux/<name>.vst3|.so` inside) or, as older ones are, the
//!   library itself.
//! - A plug-in's id is its processor's class id as 32 hex digits.
//! - Parameters go over the line as VST3 has them: normalised, 0 to 1.
//! - State is the processor's and the controller's, kept together.
//!
//! Every call into the plug-in is unsafe: it is someone else's native code, which is why it runs in this process.
#![allow(unsafe_code)]
// The SDK's enum constants are i32 on Windows and u32 elsewhere, so casts that change nothing on one system are needed on
// the other.
#![allow(clippy::unnecessary_cast)]

use base64::Engine as _;
use mobius_plugin_link::block::Block;
use mobius_plugin_link::{CHANNELS, Control, Event as LinkEvent, Expressing, Found, Hello, Note, Param, Reply};
use std::cell::{Cell, RefCell};
use std::ffi::{c_char, c_void};
use std::io::{BufRead, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError, SyncSender};
use std::time::Duration;
use vst3::Steinberg::Vst::*;
use vst3::Steinberg::*;
use vst3::{Class, ComPtr, ComWrapper, Interface};

/// A note's id for VST3, which ties its expression to it: one per key and channel.
fn note_id(channel: u16, key: u16) -> int32 {
    int32::from(channel) * 128 + int32::from(key)
}

/// The library inside a `.vst3`: the bundle's own for this system, or the file itself.
pub fn library_of(path: &Path) -> Result<PathBuf, String> {
    if !path.is_dir() {
        return Ok(path.to_path_buf());
    }
    let (arch, ext) = match (std::env::consts::ARCH, std::env::consts::OS) {
        ("x86_64", "windows") => ("x86_64-win", "vst3"),
        ("aarch64", "windows") => ("arm64-win", "vst3"),
        ("x86_64", "linux") => ("x86_64-linux", "so"),
        ("aarch64", "linux") => ("aarch64-linux", "so"),
        _ => return Err("VST3 plug-ins aren't supported on this system yet.".into()),
    };
    let stem = path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default();
    let lib = path.join("Contents").join(arch).join(format!("{stem}.{ext}"));
    if lib.is_file() { Ok(lib) } else { Err(format!("It has no {arch} library inside.")) }
}

/// An open plug-in library: its factory, and the library kept loaded (and its exit function called) while it lives.
pub struct Module {
    factory: Option<ComPtr<IPluginFactory>>,
    lib: Option<libloading::Library>,
}

impl Drop for Module {
    fn drop(&mut self) {
        // The factory goes before the library it came from.
        drop(self.factory.take());
        if let Some(lib) = self.lib.take() {
            let exit: &[u8] = if cfg!(windows) { b"ExitDll" } else { b"ModuleExit" };
            // SAFETY: the SDK's module exit takes nothing and returns a bool.
            if let Ok(f) = unsafe { lib.get::<unsafe extern "system" fn() -> bool>(exit) } {
                unsafe { f() };
            }
            drop(lib);
        }
    }
}

impl Module {
    fn factory(&self) -> Result<&ComPtr<IPluginFactory>, String> {
        self.factory.as_ref().ok_or_else(|| "The plug-in has closed.".to_string())
    }
}

/// Opens a `.vst3`: loads its library, runs its entry function and gets its factory.
pub fn open(path: &Path) -> Result<Module, String> {
    let lib_path = library_of(path)?;
    // SAFETY: loading the library runs its initialisers; that is what this process is for.
    let lib = unsafe { libloading::Library::new(&lib_path) }.map_err(|e| format!("Couldn't load {}: {e}", path.display()))?;
    if cfg!(windows) {
        if let Ok(init) = unsafe { lib.get::<unsafe extern "system" fn() -> bool>(b"InitDll") } {
            if !unsafe { init() } {
                return Err("It wouldn't start.".into());
            }
        }
    } else if let Ok(entry) = unsafe { lib.get::<unsafe extern "system" fn(*mut c_void) -> bool>(b"ModuleEntry") } {
        // The SDK's Linux entry is given the library's handle; plug-ins use it to find their own files.
        if !unsafe { entry(std::ptr::null_mut()) } {
            return Err("It wouldn't start.".into());
        }
    }
    let get = unsafe { lib.get::<unsafe extern "system" fn() -> *mut IPluginFactory>(b"GetPluginFactory") }
        .map_err(|_| "It isn't a VST3 plug-in.".to_string())?;
    let factory = unsafe { ComPtr::from_raw(get()) }.ok_or("It has no plug-ins in it.")?;
    Ok(Module { factory: Some(factory), lib: Some(lib) })
}

fn c_text(bytes: &[c_char]) -> String {
    let bytes: Vec<u8> = bytes.iter().take_while(|&&b| b != 0).map(|&b| b as u8).collect();
    String::from_utf8_lossy(&bytes).into_owned()
}

fn w_text(chars: &[TChar]) -> String {
    let units: Vec<u16> = chars.iter().take_while(|&&c| c != 0).copied().collect();
    String::from_utf16_lossy(&units)
}

/// A class id as 32 hex digits, and back.
pub fn cid_text(cid: &TUID) -> String {
    cid.iter().map(|b| format!("{:02X}", *b as u8)).collect()
}

fn cid_of(text: &str) -> Option<TUID> {
    let bytes = text.as_bytes();
    if bytes.len() != 32 {
        return None;
    }
    let mut out: TUID = [0; 16];
    for (i, slot) in out.iter_mut().enumerate() {
        *slot = u8::from_str_radix(std::str::from_utf8(&bytes[2 * i..2 * i + 2]).ok()?, 16).ok()? as c_char;
    }
    Some(out)
}

/// A VST3 subcategory list ("Fx|Delay", "Instrument|Synth") as CLAP-style feature words.
pub fn features_of(sub: &str) -> Vec<String> {
    let mut out = Vec::new();
    let words: Vec<String> = sub.split('|').map(|w| w.trim().to_lowercase()).filter(|w| !w.is_empty()).collect();
    if words.iter().any(|w| w == "instrument") {
        out.push("instrument".to_string());
    } else {
        out.push("audio-effect".to_string());
    }
    for w in words {
        let w = match w.as_str() {
            "fx" | "instrument" => continue,
            "reverb" | "delay" | "eq" | "filter" | "distortion" | "dynamics" | "synth" | "sampler" | "drum" | "analyzer" => w,
            other => other.replace(' ', "-"),
        };
        if !out.contains(&w) {
            out.push(w);
        }
    }
    out.push("vst3".to_string());
    out
}

/// The plug-ins in a `.vst3`: its "Audio Module Class" classes.
pub fn scan(path: &Path) -> Result<Vec<Found>, String> {
    let module = open(path)?;
    let f = module.factory()?;
    let mut vendor = String::new();
    let mut info: PFactoryInfo = unsafe { std::mem::zeroed() };
    if unsafe { f.getFactoryInfo(&mut info) } == kResultOk {
        vendor = c_text(&info.vendor);
    }
    let f2 = f.cast::<IPluginFactory2>();
    let mut found = Vec::new();
    for index in 0..unsafe { f.countClasses() } {
        let mut c: PClassInfo = unsafe { std::mem::zeroed() };
        if unsafe { f.getClassInfo(index, &mut c) } != kResultOk || c_text(&c.category) != "Audio Module Class" {
            continue;
        }
        let (mut sub, mut maker, mut version) = (String::new(), vendor.clone(), String::new());
        if let Some(f2) = &f2 {
            let mut c2: PClassInfo2 = unsafe { std::mem::zeroed() };
            if unsafe { f2.getClassInfo2(index, &mut c2) } == kResultOk {
                sub = c_text(&c2.subCategories);
                let v = c_text(&c2.vendor);
                if !v.is_empty() {
                    maker = v;
                }
                version = c_text(&c2.version);
            }
        }
        found.push(Found { id: cid_text(&c.cid), name: c_text(&c.name), vendor: maker, version, features: features_of(&sub) });
    }
    Ok(found)
}

// ---- What the host gives the plug-in ----

/// The host itself, given to `initialize`.
struct HostApp;

impl Class for HostApp {
    type Interfaces = (IHostApplication,);
}

impl IHostApplicationTrait for HostApp {
    unsafe fn getName(&self, name: *mut String128) -> tresult {
        let name = unsafe { &mut *name };
        for (i, c) in "Mobius".encode_utf16().chain(std::iter::once(0)).enumerate() {
            name[i] = c as TChar;
        }
        kResultOk
    }
    unsafe fn createInstance(&self, _cid: *mut TUID, _iid: *mut TUID, obj: *mut *mut c_void) -> tresult {
        unsafe { *obj = std::ptr::null_mut() };
        kNotImplemented
    }
}

/// A stream over bytes in memory, for state.
struct Stream {
    bytes: RefCell<Vec<u8>>,
    pos: Cell<usize>,
}

impl Stream {
    fn new(bytes: Vec<u8>) -> ComWrapper<Stream> {
        ComWrapper::new(Stream { bytes: RefCell::new(bytes), pos: Cell::new(0) })
    }
}

impl Class for Stream {
    type Interfaces = (IBStream,);
}

impl IBStreamTrait for Stream {
    unsafe fn read(&self, buffer: *mut c_void, n: int32, done: *mut int32) -> tresult {
        let bytes = self.bytes.borrow();
        let at = self.pos.get().min(bytes.len());
        let take = (n.max(0) as usize).min(bytes.len() - at);
        unsafe { std::ptr::copy_nonoverlapping(bytes[at..].as_ptr(), buffer.cast::<u8>(), take) };
        self.pos.set(at + take);
        if !done.is_null() {
            unsafe { *done = take as int32 };
        }
        kResultOk
    }
    unsafe fn write(&self, buffer: *mut c_void, n: int32, done: *mut int32) -> tresult {
        let n = n.max(0) as usize;
        let mut bytes = self.bytes.borrow_mut();
        let at = self.pos.get();
        if bytes.len() < at + n {
            bytes.resize(at + n, 0);
        }
        unsafe { std::ptr::copy_nonoverlapping(buffer.cast::<u8>(), bytes[at..].as_mut_ptr(), n) };
        self.pos.set(at + n);
        if !done.is_null() {
            unsafe { *done = n as int32 };
        }
        kResultOk
    }
    unsafe fn seek(&self, pos: int64, mode: int32, result: *mut int64) -> tresult {
        let len = self.bytes.borrow().len() as i64;
        let base = match mode as u32 {
            m if m == IBStream_::IStreamSeekMode_::kIBSeekCur as u32 => self.pos.get() as i64,
            m if m == IBStream_::IStreamSeekMode_::kIBSeekEnd as u32 => len,
            _ => 0,
        };
        let to = (base + pos).max(0);
        self.pos.set(to as usize);
        if !result.is_null() {
            unsafe { *result = to };
        }
        kResultOk
    }
    unsafe fn tell(&self, pos: *mut int64) -> tresult {
        if !pos.is_null() {
            unsafe { *pos = self.pos.get() as int64 };
        }
        kResultOk
    }
}

/// Most changes to one parameter in a block, and most parameters changed in one.
const MAX_POINTS: usize = 64;
const MAX_QUEUES: usize = 64;

/// One parameter's changes in a block.
struct Queue {
    id: Cell<ParamID>,
    points: RefCell<Vec<(int32, f64)>>,
}

impl Class for Queue {
    type Interfaces = (IParamValueQueue,);
}

impl IParamValueQueueTrait for Queue {
    unsafe fn getParameterId(&self) -> ParamID {
        self.id.get()
    }
    unsafe fn getPointCount(&self) -> int32 {
        self.points.borrow().len() as int32
    }
    unsafe fn getPoint(&self, index: int32, offset: *mut int32, value: *mut f64) -> tresult {
        let Some(&(at, v)) = self.points.borrow().get(index.max(0) as usize) else { return kInvalidArgument };
        unsafe {
            *offset = at;
            *value = v;
        }
        kResultOk
    }
    unsafe fn addPoint(&self, offset: int32, value: f64, index: *mut int32) -> tresult {
        let mut points = self.points.borrow_mut();
        if points.len() >= MAX_POINTS {
            return kResultFalse;
        }
        points.push((offset, value));
        if !index.is_null() {
            unsafe { *index = points.len() as int32 - 1 };
        }
        kResultOk
    }
}

/// A block's parameter changes: queues made once and reused, so the audio thread never allocates.
struct Changes {
    queues: Vec<ComWrapper<Queue>>,
    used: Cell<usize>,
}

impl Changes {
    fn new() -> ComWrapper<Changes> {
        let queues = (0..MAX_QUEUES).map(|_| ComWrapper::new(Queue { id: Cell::new(0), points: RefCell::new(Vec::with_capacity(MAX_POINTS)) })).collect();
        ComWrapper::new(Changes { queues, used: Cell::new(0) })
    }
    fn clear(&self) {
        for q in &self.queues[..self.used.get()] {
            q.points.borrow_mut().clear();
        }
        self.used.set(0);
    }
    fn add(&self, id: ParamID, at: int32, value: f64) {
        let used = self.used.get();
        let q = match self.queues[..used].iter().find(|q| q.id.get() == id) {
            Some(q) => q,
            None if used < MAX_QUEUES => {
                self.used.set(used + 1);
                let q = &self.queues[used];
                q.id.set(id);
                q
            }
            None => return,
        };
        let mut points = q.points.borrow_mut();
        if points.len() < MAX_POINTS {
            points.push((at, value));
        }
    }
}

impl Class for Changes {
    type Interfaces = (IParameterChanges,);
}

impl IParameterChangesTrait for Changes {
    unsafe fn getParameterCount(&self) -> int32 {
        self.used.get() as int32
    }
    unsafe fn getParameterData(&self, index: int32) -> *mut IParamValueQueue {
        let i = index.max(0) as usize;
        if i >= self.used.get() {
            return std::ptr::null_mut();
        }
        self.queues[i].as_com_ref::<IParamValueQueue>().map_or(std::ptr::null_mut(), |r| r.as_ptr())
    }
    unsafe fn addParameterData(&self, id: *const ParamID, index: *mut int32) -> *mut IParamValueQueue {
        let id = unsafe { *id };
        let used = self.used.get();
        let i = match self.queues[..used].iter().position(|q| q.id.get() == id) {
            Some(i) => i,
            None if used < MAX_QUEUES => {
                self.used.set(used + 1);
                self.queues[used].id.set(id);
                used
            }
            None => return std::ptr::null_mut(),
        };
        if !index.is_null() {
            unsafe { *index = i as int32 };
        }
        self.queues[i].as_com_ref::<IParamValueQueue>().map_or(std::ptr::null_mut(), |r| r.as_ptr())
    }
}

/// A block's note events.
struct Events {
    list: RefCell<Vec<Event>>,
}

impl Class for Events {
    type Interfaces = (IEventList,);
}

impl IEventListTrait for Events {
    unsafe fn getEventCount(&self) -> int32 {
        self.list.borrow().len() as int32
    }
    unsafe fn getEvent(&self, index: int32, e: *mut Event) -> tresult {
        let Some(event) = self.list.borrow().get(index.max(0) as usize).copied() else { return kInvalidArgument };
        unsafe { *e = event };
        kResultOk
    }
    unsafe fn addEvent(&self, e: *mut Event) -> tresult {
        let mut list = self.list.borrow_mut();
        if list.len() >= list.capacity() {
            return kResultFalse;
        }
        list.push(unsafe { *e });
        kResultOk
    }
}

/// Hears the controller: edits made in the plug-in's own window go to the processor and to the engine, and a change
/// that needs the plug-in set up again (its delay) is noted.
struct Handler {
    edits: SyncSender<(u32, f64)>,
    restart: AtomicBool,
}

impl Class for Handler {
    type Interfaces = (IComponentHandler,);
}

impl IComponentHandlerTrait for Handler {
    unsafe fn beginEdit(&self, _id: ParamID) -> tresult {
        kResultOk
    }
    unsafe fn performEdit(&self, id: ParamID, value: f64) -> tresult {
        let _ = self.edits.try_send((id, value));
        kResultOk
    }
    unsafe fn endEdit(&self, _id: ParamID) -> tresult {
        kResultOk
    }
    unsafe fn restartComponent(&self, _flags: int32) -> tresult {
        self.restart.store(true, Ordering::Release);
        kResultOk
    }
}

/// Where the song is, as VST3 gives it to a plug-in with each block: the engine's transport, or (with none) 120
/// beats a minute in 4/4, stopped, counting from when the plug-in started.
fn fill_context(context: &mut ProcessContext, transport: Option<mobius_plugin_link::Transport>, steady: i64, rate: f64) {
    use ProcessContext_::StatesAndFlags_::*;
    let t = transport.unwrap_or(mobius_plugin_link::Transport { tempo: 120.0, beat: steady as f64 / rate * 2.0, playing: false, signature: (4, 4) });
    let (num, den) = t.time_signature();
    let (bar_start, _) = t.bar();
    context.tempo = t.tempo;
    context.timeSigNumerator = i32::from(num);
    context.timeSigDenominator = i32::from(den);
    context.projectTimeMusic = t.beat;
    context.barPositionMusic = bar_start;
    context.projectTimeSamples = (t.seconds() * rate).round() as i64;
    context.continousTimeSamples = steady;
    context.state = kTempoValid as u32 | kTimeSigValid as u32 | kProjectTimeMusicValid as u32 | kBarPositionValid as u32 | kContTimeValid as u32;
    if t.playing {
        context.state |= kPlaying as u32;
    }
}

// ---- The plug-in's own window ----

/// Where the plug-in asks its window to be resized; the main loop follows it.
struct PlugFrame {
    asked: std::rc::Rc<Cell<Option<ViewRect>>>,
}

impl Class for PlugFrame {
    type Interfaces = (IPlugFrame,);
}

impl IPlugFrameTrait for PlugFrame {
    unsafe fn resizeView(&self, _view: *mut IPlugView, size: *mut ViewRect) -> tresult {
        if size.is_null() {
            return kInvalidArgument;
        }
        self.asked.set(Some(unsafe { *size }));
        kResultOk
    }
}

/// The plug-in's editor (its `IPlugView`), embedded in a window this process makes. Only on Windows for now: Linux
/// needs the host's run loop (`IRunLoop`) for X11 embedding.
struct Window {
    view: ComPtr<IPlugView>,
    #[cfg(windows)]
    frame: crate::editor::frame::Frame,
    asked: std::rc::Rc<Cell<Option<ViewRect>>>,
    _plug_frame: ComPtr<IPlugFrame>,
}

#[cfg(windows)]
fn width_height(r: &ViewRect) -> (u32, u32) {
    ((r.right - r.left).max(1) as u32, (r.bottom - r.top).max(1) as u32)
}

impl Window {
    /// Opens the plug-in's editor in a window titled `title`.
    fn open(controller: &ComPtr<IEditController>, title: &str) -> Result<Window, String> {
        let view = unsafe { ComPtr::<IPlugView>::from_raw(controller.createView(c"editor".as_ptr())) }.ok_or("This plug-in has no window of its own.")?;
        let asked = std::rc::Rc::new(Cell::new(None));
        let plug_frame = ComWrapper::new(PlugFrame { asked: asked.clone() }).to_com_ptr::<IPlugFrame>().ok_or("No window frame.")?;
        #[cfg(not(windows))]
        {
            let _ = (title, view, plug_frame, asked);
            Err("This plug-in's window can only open inside Mobius on Windows for now.".into())
        }
        #[cfg(windows)]
        {
            if unsafe { view.isPlatformTypeSupported(kPlatformTypeHWND) } != kResultTrue {
                return Err("This plug-in's window can't open on this computer.".into());
            }
            let mut rect = ViewRect { left: 0, top: 0, right: 800, bottom: 600 };
            unsafe { view.getSize(&mut rect) };
            let (width, height) = width_height(&rect);
            let frame = crate::editor::frame::Frame::new(title, width, height, unsafe { view.canResize() } == kResultTrue)?;
            unsafe { view.setFrame(plug_frame.as_ptr()) };
            if unsafe { view.attached(frame.hwnd(), kPlatformTypeHWND) } != kResultOk {
                unsafe { view.setFrame(std::ptr::null_mut()) };
                return Err("The plug-in's window wouldn't open inside Mobius's.".into());
            }
            frame.show();
            Ok(Window { view, frame, asked, _plug_frame: plug_frame })
        }
    }

    /// Brings it to the front.
    fn raise(&self) {
        #[cfg(windows)]
        self.frame.show();
    }

    /// Serves its messages and follows a resize, by the plug-in or the person. Says whether the person closed it.
    fn serve(&self) -> bool {
        #[cfg(windows)]
        {
            let (closed, resized) = crate::editor::frame::pump();
            if closed {
                return true;
            }
            if let Some(mut rect) = self.asked.take() {
                let (width, height) = width_height(&rect);
                self.frame.resize(width, height);
                unsafe { self.view.onSize(&mut rect) };
            } else if let Some((width, height)) = resized
                && unsafe { self.view.canResize() } == kResultTrue
            {
                let mut rect = ViewRect { left: 0, top: 0, right: width as i32, bottom: height as i32 };
                unsafe { self.view.checkSizeConstraint(&mut rect) };
                unsafe { self.view.onSize(&mut rect) };
                if width_height(&rect) != (width, height) {
                    let (w, h) = width_height(&rect);
                    self.frame.resize(w, h);
                }
            }
        }
        #[cfg(not(windows))]
        let _ = &self.asked;
        false
    }
}

impl Drop for Window {
    fn drop(&mut self) {
        // The plug-in's view goes before the window it sits in (the frame drops after `view`).
        unsafe {
            self.view.removed();
            self.view.setFrame(std::ptr::null_mut());
        }
    }
}

// ---- Running one plug-in ----

fn say(reply: &Reply) {
    let mut out = std::io::stdout().lock();
    if let Ok(line) = serde_json::to_string(reply) {
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

fn reply(ok: bool, message: Option<String>, state: Option<String>) -> Reply {
    Reply { ok, message, hello: None, state }
}

fn fail(message: String) -> String {
    say(&reply(false, Some(message.clone()), None));
    message
}

fn tell(note: &Note) {
    let mut out = std::io::stdout().lock();
    if let Ok(line) = serde_json::to_string(note) {
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

/// A pointer handed to the audio thread. The VST3 rules let `process` and friends be called from a thread of the
/// host's choosing while the controller stays on the main thread.
struct Sendable<T>(T);
// SAFETY: see above; the main thread stops using the processor until the audio thread has finished.
unsafe impl<T> Send for Sendable<T> {}

/// The controller's parameters, normalised, with hidden and read-only ones left out.
fn params(controller: &ComPtr<IEditController>) -> Vec<Param> {
    let mut list = Vec::new();
    for index in 0..unsafe { controller.getParameterCount() } {
        let mut info: ParameterInfo = unsafe { std::mem::zeroed() };
        if unsafe { controller.getParameterInfo(index, &mut info) } != kResultOk {
            continue;
        }
        let flags = info.flags;
        if flags & (ParameterInfo_::ParameterFlags_::kIsHidden as i32 | ParameterInfo_::ParameterFlags_::kIsReadOnly as i32) != 0 {
            continue;
        }
        let units = w_text(&info.units);
        let name = w_text(&info.title);
        list.push(Param {
            id: info.id,
            name: if units.is_empty() { name } else { format!("{name} ({units})") },
            module: String::new(),
            min: 0.0,
            max: 1.0,
            default: info.defaultNormalizedValue,
            value: unsafe { controller.getParamNormalized(info.id) },
            stepped: info.stepCount > 0,
            automatable: flags & ParameterInfo_::ParameterFlags_::kCanAutomate as i32 != 0,
        });
    }
    list
}

/// The processor's state, then the controller's, each with its length first.
fn save(component: &ComPtr<IComponent>, controller: &ComPtr<IEditController>) -> Result<Vec<u8>, String> {
    let a = Stream::new(Vec::new());
    let sa = a.to_com_ptr::<IBStream>().ok_or("No stream.")?;
    if unsafe { component.getState(sa.as_ptr()) } != kResultOk {
        return Err("The plug-in couldn't save.".into());
    }
    let b = Stream::new(Vec::new());
    let sb = b.to_com_ptr::<IBStream>().ok_or("No stream.")?;
    let _ = unsafe { controller.getState(sb.as_ptr()) };
    let (a, b) = (a.bytes.borrow().clone(), b.bytes.borrow().clone());
    let mut out = Vec::with_capacity(8 + a.len() + b.len());
    out.extend_from_slice(&(a.len() as u32).to_le_bytes());
    out.extend_from_slice(&a);
    out.extend_from_slice(&(b.len() as u32).to_le_bytes());
    out.extend_from_slice(&b);
    Ok(out)
}

fn load(component: &ComPtr<IComponent>, controller: &ComPtr<IEditController>, bytes: &[u8]) -> Result<(), String> {
    let part = |at: usize| -> Option<(&[u8], usize)> {
        let len = u32::from_le_bytes(bytes.get(at..at + 4)?.try_into().ok()?) as usize;
        Some((bytes.get(at + 4..at + 4 + len)?, at + 4 + len))
    };
    let (a, next) = part(0).ok_or("That state isn't this plug-in's.")?;
    let b = part(next).map_or(&[][..], |(b, _)| b);
    let sa = Stream::new(a.to_vec());
    let pa = sa.to_com_ptr::<IBStream>().ok_or("No stream.")?;
    if unsafe { component.setState(pa.as_ptr()) } != kResultOk {
        return Err("The plug-in couldn't load that state.".into());
    }
    // The controller hears the processor's state too, so its parameters show it.
    let sc = Stream::new(a.to_vec());
    let pc = sc.to_com_ptr::<IBStream>().ok_or("No stream.")?;
    let _ = unsafe { controller.setComponentState(pc.as_ptr()) };
    if !b.is_empty() {
        let sb = Stream::new(b.to_vec());
        let pb = sb.to_com_ptr::<IBStream>().ok_or("No stream.")?;
        let _ = unsafe { controller.setState(pb.as_ptr()) };
    }
    Ok(())
}

/// Loads plug-in `id` from the `.vst3` at `path`, says hello, then processes blocks until told to quit or the
/// engine goes away.
pub fn run(path: &Path, id: &str, block_path: &Path, rate: f64) -> Result<(), String> {
    let mut block = Block::open(block_path).map_err(|e| fail(format!("Couldn't open the audio block: {e}")))?;
    let max_frames = block.max_frames();
    let module = open(path).map_err(fail)?;
    let cid = cid_of(id).ok_or_else(|| fail("That plug-in id isn't valid.".into()))?;
    let factory = module.factory()?;
    let name = {
        let mut found = id.to_string();
        for index in 0..unsafe { factory.countClasses() } {
            let mut c: PClassInfo = unsafe { std::mem::zeroed() };
            if unsafe { factory.getClassInfo(index, &mut c) } == kResultOk && c.cid == cid {
                found = c_text(&c.name);
            }
        }
        found
    };
    let host = ComWrapper::new(HostApp);
    let host_ptr = host.to_com_ptr::<FUnknown>().ok_or_else(|| fail("No host.".into()))?;
    let create = |class: &TUID, iid: &[u8; 16]| -> *mut c_void {
        let mut obj = std::ptr::null_mut();
        let r = unsafe { factory.createInstance(class.as_ptr(), iid.as_ptr() as *const c_char, &mut obj) };
        if r == kResultOk { obj } else { std::ptr::null_mut() }
    };
    let component = unsafe { ComPtr::<IComponent>::from_raw(create(&cid, &IComponent::IID).cast()) }.ok_or_else(|| fail("Couldn't make the plug-in.".into()))?;
    if unsafe { component.initialize(host_ptr.as_ptr()) } != kResultOk {
        return Err(fail("The plug-in wouldn't start.".into()));
    }
    // Its controller: the component itself, or a class of its own.
    let (controller, separate) = match component.cast::<IEditController>() {
        Some(c) => (c, false),
        None => {
            let mut ccid: TUID = [0; 16];
            let made = (unsafe { component.getControllerClassId(&mut ccid) } == kResultOk)
                .then(|| unsafe { ComPtr::<IEditController>::from_raw(create(&ccid, &IEditController::IID).cast()) })
                .flatten()
                .ok_or_else(|| fail("The plug-in has no controller.".into()))?;
            if unsafe { made.initialize(host_ptr.as_ptr()) } != kResultOk {
                return Err(fail("The plug-in's controller wouldn't start.".into()));
            }
            (made, true)
        }
    };
    let (edits_tx, edits) = std::sync::mpsc::sync_channel::<(u32, f64)>(256);
    let (audio_tx, audio_edits) = std::sync::mpsc::sync_channel::<(u32, f64)>(256);
    let handler = ComWrapper::new(Handler { edits: edits_tx, restart: AtomicBool::new(false) });
    if let Some(h) = handler.to_com_ptr::<IComponentHandler>() {
        unsafe { controller.setComponentHandler(h.as_ptr()) };
    }
    // The two halves talk to each other directly.
    let points = (component.cast::<IConnectionPoint>(), controller.cast::<IConnectionPoint>());
    if separate {
        if let (Some(a), Some(b)) = &points {
            unsafe {
                a.connect(b.as_ptr());
                b.connect(a.as_ptr());
            }
        }
        // The controller starts from the processor's state.
        if let Ok(bytes) = save(&component, &controller) {
            let _ = load(&component, &controller, &bytes);
        }
    }
    let processor = component.cast::<IAudioProcessor>().ok_or_else(|| fail("It doesn't process audio.".into()))?;

    // Buses: the main stereo ones and the first event input; others stay off.
    let count = |media: MediaTypes, dir: BusDirections| unsafe { component.getBusCount(media as MediaType, dir as BusDirection) };
    let ins = count(MediaTypes_::kAudio, BusDirections_::kInput).min(1);
    let outs = count(MediaTypes_::kAudio, BusDirections_::kOutput).min(1);
    if outs == 0 {
        return Err(fail("It has no audio output.".into()));
    }
    let mut in_arr = [SpeakerArr::kStereo];
    let mut out_arr = [SpeakerArr::kStereo];
    unsafe { processor.setBusArrangements(in_arr.as_mut_ptr(), ins, out_arr.as_mut_ptr(), 1) };
    for (media, dir, n) in [(MediaTypes_::kAudio, BusDirections_::kInput, ins), (MediaTypes_::kAudio, BusDirections_::kOutput, 1), (MediaTypes_::kEvent, BusDirections_::kInput, count(MediaTypes_::kEvent, BusDirections_::kInput).min(1))] {
        if n > 0 {
            unsafe { component.activateBus(media as MediaType, dir as BusDirection, 0, 1) };
        }
    }
    let mut setup = ProcessSetup { processMode: ProcessModes_::kRealtime as int32, symbolicSampleSize: SymbolicSampleSizes_::kSample32 as int32, maxSamplesPerBlock: max_frames as int32, sampleRate: rate };
    if unsafe { processor.setupProcessing(&mut setup) } != kResultOk {
        return Err(fail("The plug-in wouldn't take this sample rate.".into()));
    }
    if unsafe { component.setActive(1) } != kResultOk {
        return Err(fail("The plug-in wouldn't start.".into()));
    }
    let latency = unsafe { processor.getLatencySamples() };
    say(&Reply { ok: true, message: None, hello: Some(Hello { name, params: params(&controller), latency }), state: None });

    let (tx, commands) = std::sync::mpsc::channel::<Option<Control>>();
    std::thread::spawn(move || {
        for line in std::io::stdin().lock().lines() {
            let Ok(line) = line else { break };
            match serde_json::from_str::<Control>(&line) {
                Ok(command) => {
                    if tx.send(Some(command)).is_err() {
                        break;
                    }
                }
                Err(_) => say(&reply(false, Some("Unknown command.".into()), None)),
            }
        }
        let _ = tx.send(None);
    });

    let quit = AtomicBool::new(false);
    let audio_proc = Sendable(processor.clone());
    std::thread::scope(|scope| {
        let audio = scope.spawn(|| {
            let audio_proc = audio_proc;
            let audio_edits = audio_edits;
            let processor = &audio_proc.0;
            unsafe { processor.setProcessing(1) };
            let changes = Changes::new();
            let events = ComWrapper::new(Events { list: RefCell::new(Vec::with_capacity(mobius_plugin_link::MAX_EVENTS)) });
            let (Some(changes_ptr), Some(events_ptr)) = (changes.to_com_ptr::<IParameterChanges>(), events.to_com_ptr::<IEventList>()) else {
                quit.store(true, Ordering::Release);
                return;
            };
            let mut input = vec![vec![0.0f32; max_frames]; CHANNELS];
            let mut output = vec![vec![0.0f32; max_frames]; CHANNELS];
            let mut link_events = Vec::with_capacity(mobius_plugin_link::MAX_EVENTS);
            let mut context: ProcessContext = unsafe { std::mem::zeroed() };
            context.sampleRate = rate;
            let mut last = block.seq_out();
            let mut steady: i64 = 0;
            let mut idle = 0u32;
            while !quit.load(Ordering::Acquire) {
                let seq = block.seq_in();
                if seq == last {
                    idle = idle.saturating_add(1);
                    if idle < 2000 {
                        std::hint::spin_loop();
                    } else if idle < 4000 {
                        std::thread::yield_now();
                    } else {
                        std::thread::sleep(Duration::from_micros(200));
                    }
                    continue;
                }
                idle = 0;
                last = seq;
                let frames = block.frames();
                for (channel, buf) in input.iter_mut().enumerate() {
                    block.read_input(channel, &mut buf[..frames]);
                }
                block.read_events(&mut link_events);
                changes.clear();
                // Edits made in the plug-in's window reach the processor at the block's start.
                for (id, value) in audio_edits.try_iter() {
                    changes.add(id, 0, value);
                }
                {
                    let mut list = events.list.borrow_mut();
                    list.clear();
                    for e in &link_events {
                        let time = e.time().min(frames.saturating_sub(1) as u32) as int32;
                        match *e {
                            LinkEvent::NoteOn { channel, key, velocity, .. } | LinkEvent::NoteOff { channel, key, velocity, .. } => {
                                let on = matches!(e, LinkEvent::NoteOn { .. });
                                let mut ev: Event = unsafe { std::mem::zeroed() };
                                ev.sampleOffset = time;
                                if on {
                                    ev.r#type = Event_::EventTypes_::kNoteOnEvent as u16;
                                    ev.__field0.noteOn = NoteOnEvent { channel: channel as int16, pitch: key as int16, tuning: 0.0, velocity: velocity as f32, length: 0, noteId: note_id(channel, key) };
                                } else {
                                    ev.r#type = Event_::EventTypes_::kNoteOffEvent as u16;
                                    ev.__field0.noteOff = NoteOffEvent { channel: channel as int16, pitch: key as int16, velocity: velocity as f32, noteId: note_id(channel, key), tuning: 0.0 };
                                }
                                if list.len() < list.capacity() {
                                    list.push(ev);
                                }
                            }
                            LinkEvent::Param { id, value, .. } => changes.add(id, time, value),
                            // Pressure as polyphonic pressure, which most instruments take; tuning and brightness as
                            // VST3's note expressions (tuning normalised over ±120 semitones), for those that have them.
                            LinkEvent::Expression { channel, key, what, value, .. } => {
                                let mut ev: Event = unsafe { std::mem::zeroed() };
                                ev.sampleOffset = time;
                                let id = note_id(channel, key);
                                match what {
                                    Expressing::Pressure => {
                                        ev.r#type = Event_::EventTypes_::kPolyPressureEvent as u16;
                                        ev.__field0.polyPressure = PolyPressureEvent { channel: channel as int16, pitch: key as int16, pressure: value.clamp(0.0, 1.0) as f32, noteId: id };
                                    }
                                    Expressing::Tuning | Expressing::Brightness => {
                                        let (type_id, value) = match what {
                                            Expressing::Tuning => (NoteExpressionTypeIDs_::kTuningTypeID, (0.5 + value / 240.0).clamp(0.0, 1.0)),
                                            _ => (NoteExpressionTypeIDs_::kBrightnessTypeID, value.clamp(0.0, 1.0)),
                                        };
                                        ev.r#type = Event_::EventTypes_::kNoteExpressionValueEvent as u16;
                                        ev.__field0.noteExpressionValue = NoteExpressionValueEvent { typeId: type_id as NoteExpressionTypeID, noteId: id, value };
                                    }
                                }
                                if list.len() < list.capacity() {
                                    list.push(ev);
                                }
                            }
                        }
                    }
                }
                let [in_l, in_r] = input.as_mut_slice() else { break };
                let mut in_ptrs = [in_l.as_mut_ptr(), in_r.as_mut_ptr()];
                let [out_l, out_r] = output.as_mut_slice() else { break };
                let mut out_ptrs = [out_l.as_mut_ptr(), out_r.as_mut_ptr()];
                let mut in_bus: AudioBusBuffers = unsafe { std::mem::zeroed() };
                in_bus.numChannels = 2;
                in_bus.__field0.channelBuffers32 = in_ptrs.as_mut_ptr();
                let mut out_bus: AudioBusBuffers = unsafe { std::mem::zeroed() };
                out_bus.numChannels = 2;
                out_bus.__field0.channelBuffers32 = out_ptrs.as_mut_ptr();
                fill_context(&mut context, block.transport(), steady, rate);
                let mut data = ProcessData {
                    processMode: ProcessModes_::kRealtime as int32,
                    symbolicSampleSize: SymbolicSampleSizes_::kSample32 as int32,
                    numSamples: frames as int32,
                    numInputs: ins,
                    numOutputs: 1,
                    inputs: if ins > 0 { &mut in_bus } else { std::ptr::null_mut() },
                    outputs: &mut out_bus,
                    inputParameterChanges: changes_ptr.as_ptr(),
                    outputParameterChanges: std::ptr::null_mut(),
                    inputEvents: events_ptr.as_ptr(),
                    outputEvents: std::ptr::null_mut(),
                    processContext: &mut context,
                };
                let result = unsafe { processor.process(&mut data) };
                steady += frames as i64;
                if result != kResultOk {
                    out_l[..frames].fill(0.0);
                    out_r[..frames].fill(0.0);
                }
                block.write_output(0, &out_l[..frames]);
                block.write_output(1, &out_r[..frames]);
                block.done(seq);
            }
            unsafe { processor.setProcessing(0) };
        });

        let mut window: Option<Window> = None;
        loop {
            if quit.load(Ordering::Acquire) {
                break;
            }
            if window.as_ref().is_some_and(Window::serve) {
                window = None;
                tell(&Note::Closed);
            }
            // Edits from the plug-in's window: to the processor, and the last value of each to the engine.
            let mut last: Vec<(u32, f64)> = Vec::new();
            for (id, value) in edits.try_iter() {
                let _ = audio_tx.try_send((id, value));
                match last.iter_mut().find(|(k, _)| *k == id) {
                    Some(e) => e.1 = value,
                    None => last.push((id, value)),
                }
            }
            for (id, value) in last {
                tell(&Note::Param { id, value });
            }
            if handler.restart.swap(false, Ordering::AcqRel) {
                tell(&Note::Dirty);
            }
            let wait = if window.is_some() { Duration::from_millis(4) } else { Duration::from_millis(15) };
            match commands.recv_timeout(wait) {
                Ok(Some(Control::Quit)) | Ok(None) | Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
                Ok(Some(Control::Save)) => say(&match save(&component, &controller) {
                    Ok(bytes) => reply(true, None, Some(base64::engine::general_purpose::STANDARD.encode(&bytes))),
                    Err(e) => reply(false, Some(e), None),
                }),
                Ok(Some(Control::Load { state })) => say(&match base64::engine::general_purpose::STANDARD.decode(state.as_bytes()) {
                    Err(_) => reply(false, Some("That state isn't base64.".into()), None),
                    Ok(bytes) if bytes.is_empty() => reply(true, None, None),
                    Ok(bytes) => match load(&component, &controller, &bytes) {
                        Ok(()) => reply(true, None, None),
                        Err(e) => reply(false, Some(e), None),
                    },
                }),
                Ok(Some(Control::Show { title })) => say(&match &window {
                    Some(open) => {
                        open.raise();
                        reply(true, None, None)
                    }
                    None => match Window::open(&controller, &title) {
                        Ok(opened) => {
                            window = Some(opened);
                            reply(true, None, None)
                        }
                        Err(e) => reply(false, Some(e), None),
                    },
                }),
                Ok(Some(Control::Hide)) => {
                    window = None;
                    say(&reply(true, None, None));
                }
            }
        }
        drop(window);
        quit.store(true, Ordering::Release);
        let _ = audio.join();
    });
    unsafe { component.setActive(0) };
    if separate {
        if let (Some(a), Some(b)) = &points {
            unsafe {
                a.disconnect(b.as_ptr());
                b.disconnect(a.as_ptr());
            }
        }
        unsafe { controller.terminate() };
    }
    unsafe { component.terminate() };
    drop(processor);
    drop(controller);
    drop(component);
    drop(module);
    Ok(())
}

/// Edits handed between threads, so a test can see the handler's queue is bounded.
#[allow(dead_code)]
fn _bounded(_: &Receiver<(u32, f64)>) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn class_ids_go_to_hex_and_back() {
        let cid: TUID = [0x4D, 0x6F, -1, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
        let text = cid_text(&cid);
        assert_eq!(text.len(), 32);
        assert!(text.starts_with("4D6FFF00"));
        assert_eq!(cid_of(&text), Some(cid));
        assert_eq!(cid_of("nope"), None);
    }

    #[test]
    fn subcategories_become_feature_words() {
        assert_eq!(features_of("Instrument|Synth"), ["instrument", "synth", "vst3"]);
        assert_eq!(features_of("Fx|Delay"), ["audio-effect", "delay", "vst3"]);
        assert_eq!(features_of(""), ["audio-effect", "vst3"]);
    }

    #[test]
    fn a_bundle_folder_holds_its_library_for_this_system() {
        let dir = std::env::temp_dir().join(format!("mobius-vst3-{}", std::process::id()));
        let bundle = dir.join("Echo.vst3");
        let _ = std::fs::remove_dir_all(&dir);
        assert!(library_of(&bundle).is_ok(), "a missing path is taken as the library itself");
        let (arch, ext) = if cfg!(windows) { ("x86_64-win", "vst3") } else { ("x86_64-linux", "so") };
        std::fs::create_dir_all(bundle.join("Contents").join(arch)).ok();
        assert!(library_of(&bundle).is_err());
        let lib = bundle.join("Contents").join(arch).join(format!("Echo.{ext}"));
        std::fs::write(&lib, b"").ok();
        if cfg!(target_arch = "x86_64") {
            assert_eq!(library_of(&bundle).ok(), Some(lib));
        }
        let _ = std::fs::remove_dir_all(&dir);
    }
}
