//! A VST3 plug-in for testing `mobius-plugins`, adapted from the vst3 crate's gain example (MIT or Apache-2.0, by
//! Micah Johnston; see LICENSE-MIT-vst3-rs). Two classes in one file:
//!
//! - **Mobius Test Gain** (an effect): multiplies stereo audio by twice its Volume (0 to 1, so 0.5 leaves it as it
//!   is), each change landing on its own sample, and saves Volume in its state.
//! - **Mobius Test Tone** (an instrument): while a note is held, both channels are its velocity; otherwise silence.
#![allow(non_upper_case_globals, non_snake_case, clippy::missing_safety_doc)]
// The SDK's enum constants are i32 on Windows and u32 elsewhere, so casts that change nothing on one system are needed on
// the other.
#![allow(clippy::unnecessary_cast)]

use std::cell::Cell;
use std::ffi::{CString, c_char, c_void};
use std::sync::atomic::{AtomicU64, Ordering};
use std::{ptr, slice};
use vst3::{Class, ComRef, ComWrapper, Steinberg::Vst::*, Steinberg::*, uid};

fn copy_cstring(src: &str, dst: &mut [c_char]) {
    let c = CString::new(src).unwrap_or_default();
    for (s, d) in c.as_bytes_with_nul().iter().zip(dst.iter_mut()) {
        *d = *s as c_char;
    }
    if c.as_bytes_with_nul().len() > dst.len()
        && let Some(last) = dst.last_mut()
    {
        *last = 0;
    }
}

fn copy_wstring(src: &str, dst: &mut [TChar]) {
    let mut len = 0;
    for (s, d) in src.encode_utf16().zip(dst.iter_mut()) {
        *d = s as TChar;
        len += 1;
    }
    if len < dst.len() {
        dst[len] = 0;
    } else if let Some(last) = dst.last_mut() {
        *last = 0;
    }
}

const GAIN_CID: TUID = uid(0x4D6F6269, 0x75735447, 0x61696E00, 0x00000001);
const GAIN_CTRL_CID: TUID = uid(0x4D6F6269, 0x75735447, 0x61696E00, 0x00000002);
const TONE_CID: TUID = uid(0x4D6F6269, 0x75735454, 0x6F6E6500, 0x00000001);
const TONE_CTRL_CID: TUID = uid(0x4D6F6269, 0x75735454, 0x6F6E6500, 0x00000002);

/// The processor of either class: `tone` makes it the instrument.
struct Processor {
    tone: bool,
    volume: AtomicU64,
    held: Cell<Option<(i16, f32)>>,
}

impl Class for Processor {
    type Interfaces = (IComponent, IAudioProcessor, IProcessContextRequirements);
}

impl IPluginBaseTrait for Processor {
    unsafe fn initialize(&self, _context: *mut FUnknown) -> tresult {
        kResultOk
    }
    unsafe fn terminate(&self) -> tresult {
        kResultOk
    }
}

fn stereo_bus(bus: &mut BusInfo, media: MediaTypes, dir: BusDirections, name: &str, channels: i32) {
    bus.mediaType = media as MediaType;
    bus.direction = dir as BusDirection;
    bus.channelCount = channels;
    copy_wstring(name, &mut bus.name);
    bus.busType = BusTypes_::kMain as BusType;
    bus.flags = BusInfo_::BusFlags_::kDefaultActive as u32;
}

impl IComponentTrait for Processor {
    unsafe fn getControllerClassId(&self, class_id: *mut TUID) -> tresult {
        unsafe { *class_id = if self.tone { TONE_CTRL_CID } else { GAIN_CTRL_CID } };
        kResultOk
    }
    unsafe fn setIoMode(&self, _mode: IoMode) -> tresult {
        kResultOk
    }
    unsafe fn getBusCount(&self, media: MediaType, dir: BusDirection) -> i32 {
        match (media as MediaTypes, dir as BusDirections) {
            (MediaTypes_::kAudio, BusDirections_::kOutput) => 1,
            (MediaTypes_::kAudio, BusDirections_::kInput) => i32::from(!self.tone),
            (MediaTypes_::kEvent, BusDirections_::kInput) => i32::from(self.tone),
            _ => 0,
        }
    }
    unsafe fn getBusInfo(&self, media: MediaType, dir: BusDirection, index: i32, bus: *mut BusInfo) -> tresult {
        if index != 0 || unsafe { self.getBusCount(media, dir) } == 0 {
            return kInvalidArgument;
        }
        let bus = unsafe { &mut *bus };
        match media as MediaTypes {
            MediaTypes_::kAudio => stereo_bus(bus, MediaTypes_::kAudio, dir as BusDirections, "Main", 2),
            _ => stereo_bus(bus, MediaTypes_::kEvent, dir as BusDirections, "Notes", 1),
        }
        kResultOk
    }
    unsafe fn getRoutingInfo(&self, _i: *mut RoutingInfo, _o: *mut RoutingInfo) -> tresult {
        kNotImplemented
    }
    unsafe fn activateBus(&self, _m: MediaType, _d: BusDirection, _i: i32, _s: TBool) -> tresult {
        kResultOk
    }
    unsafe fn setActive(&self, _state: TBool) -> tresult {
        kResultOk
    }
    unsafe fn setState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = (unsafe { ComRef::from_raw(state) }) else { return kInvalidArgument };
        let mut bytes = [0u8; 8];
        let mut read = 0;
        if unsafe { stream.read(bytes.as_mut_ptr().cast(), 8, &mut read) } != kResultOk || read != 8 {
            return kResultFalse;
        }
        self.volume.store(f64::from_le_bytes(bytes).to_bits(), Ordering::Relaxed);
        kResultOk
    }
    unsafe fn getState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = (unsafe { ComRef::from_raw(state) }) else { return kInvalidArgument };
        let bytes = f64::from_bits(self.volume.load(Ordering::Relaxed)).to_le_bytes();
        let mut written = 0;
        unsafe { stream.write(bytes.as_ptr() as *mut c_void, 8, &mut written) }
    }
}

impl IAudioProcessorTrait for Processor {
    unsafe fn setBusArrangements(&self, _i: *mut SpeakerArrangement, ins: i32, outs: *mut SpeakerArrangement, num_outs: i32) -> tresult {
        if ins != i32::from(!self.tone) || num_outs != 1 || unsafe { *outs } != SpeakerArr::kStereo {
            return kResultFalse;
        }
        kResultTrue
    }
    unsafe fn getBusArrangement(&self, _dir: BusDirection, index: i32, arr: *mut SpeakerArrangement) -> tresult {
        if index != 0 {
            return kInvalidArgument;
        }
        unsafe { *arr = SpeakerArr::kStereo };
        kResultOk
    }
    unsafe fn canProcessSampleSize(&self, size: i32) -> tresult {
        if size == SymbolicSampleSizes_::kSample32 as i32 { kResultOk } else { kNotImplemented }
    }
    unsafe fn getLatencySamples(&self) -> u32 {
        // The effect says it is late by 32 samples, so the tests can read a delay.
        if self.tone { 0 } else { 32 }
    }
    unsafe fn setupProcessing(&self, _setup: *mut ProcessSetup) -> tresult {
        kResultOk
    }
    unsafe fn setProcessing(&self, _state: TBool) -> tresult {
        kResultOk
    }
    unsafe fn process(&self, data: *mut ProcessData) -> tresult {
        let data = unsafe { &*data };
        let frames = data.numSamples as usize;
        // Volume's changes in this block, each from its own sample.
        let mut points: [(i32, f64); 16] = [(i32::MAX, 0.0); 16];
        let mut count = 0;
        if let Some(changes) = unsafe { ComRef::from_raw(data.inputParameterChanges) } {
            for i in 0..unsafe { changes.getParameterCount() } {
                let Some(queue) = (unsafe { ComRef::from_raw(changes.getParameterData(i)) }) else { continue };
                if unsafe { queue.getParameterId() } != 0 {
                    continue;
                }
                for p in 0..unsafe { queue.getPointCount() } {
                    let (mut at, mut value) = (0, 0.0);
                    if unsafe { queue.getPoint(p, &mut at, &mut value) } == kResultOk && count < points.len() {
                        points[count] = (at, value);
                        count += 1;
                    }
                }
            }
        }
        // Each note change with the sample it lands on, so the tone starts and stops exactly there.
        let mut changes: [(usize, Option<(i16, f32)>); 16] = [(0, None); 16];
        let mut changed = 0;
        if let Some(events) = unsafe { ComRef::from_raw(data.inputEvents) } {
            for i in 0..unsafe { events.getEventCount() } {
                let mut e: Event = unsafe { std::mem::zeroed() };
                if unsafe { events.getEvent(i, &mut e) } != kResultOk || changed == changes.len() {
                    continue;
                }
                let at = e.sampleOffset.max(0) as usize;
                match e.r#type as u32 {
                    t if t == Event_::EventTypes_::kNoteOnEvent as u32 => {
                        let on = unsafe { e.__field0.noteOn };
                        changes[changed] = (at, Some((on.pitch, on.velocity)));
                        changed += 1;
                    }
                    t if t == Event_::EventTypes_::kNoteOffEvent as u32 => {
                        let off = unsafe { e.__field0.noteOff };
                        changes[changed] = (at, Some((off.pitch, -1.0)));
                        changed += 1;
                    }
                    _ => {}
                }
            }
        }
        if data.numOutputs < 1 || frames == 0 {
            return kResultOk;
        }
        let outs = unsafe { slice::from_raw_parts(data.outputs, data.numOutputs as usize) };
        if outs[0].numChannels != 2 {
            return kResultOk;
        }
        let out = unsafe { slice::from_raw_parts(outs[0].__field0.channelBuffers32, 2) };
        let (left, right) = unsafe { (slice::from_raw_parts_mut(out[0], frames), slice::from_raw_parts_mut(out[1], frames)) };
        if self.tone {
            let mut from = 0;
            for &(at, change) in &changes[..changed] {
                let at = at.min(frames);
                let v = self.held.get().map_or(0.0, |(_, v)| v);
                left[from..at].fill(v);
                right[from..at].fill(v);
                from = at;
                match change {
                    Some((pitch, v)) if v >= 0.0 => self.held.set(Some((pitch, v))),
                    Some((pitch, _)) if self.held.get().is_some_and(|(p, _)| p == pitch) => self.held.set(None),
                    _ => {}
                }
            }
            let v = self.held.get().map_or(0.0, |(_, v)| v);
            left[from..].fill(v);
            right[from..].fill(v);
            return kResultOk;
        }
        if data.numInputs < 1 {
            return kResultOk;
        }
        let ins = unsafe { slice::from_raw_parts(data.inputs, data.numInputs as usize) };
        let inp = unsafe { slice::from_raw_parts(ins[0].__field0.channelBuffers32, 2) };
        let (il, ir) = unsafe { (slice::from_raw_parts(inp[0], frames), slice::from_raw_parts(inp[1], frames)) };
        let mut next = 0;
        let mut volume = f64::from_bits(self.volume.load(Ordering::Relaxed));
        for i in 0..frames {
            while next < count && points[next].0 as usize <= i {
                volume = points[next].1;
                next += 1;
            }
            let gain = (2.0 * volume) as f32;
            left[i] = gain * il[i];
            right[i] = gain * ir[i];
        }
        self.volume.store(volume.to_bits(), Ordering::Relaxed);
        kResultOk
    }
    unsafe fn getTailSamples(&self) -> u32 {
        0
    }
}

impl IProcessContextRequirementsTrait for Processor {
    unsafe fn getProcessContextRequirements(&self) -> u32 {
        0
    }
}

/// The controller: the effect has Volume, the instrument has none.
struct Controller {
    tone: bool,
    volume: Cell<f64>,
}

impl Class for Controller {
    type Interfaces = (IEditController,);
}

impl IPluginBaseTrait for Controller {
    unsafe fn initialize(&self, _context: *mut FUnknown) -> tresult {
        kResultOk
    }
    unsafe fn terminate(&self) -> tresult {
        kResultOk
    }
}

impl IEditControllerTrait for Controller {
    unsafe fn setComponentState(&self, state: *mut IBStream) -> tresult {
        let Some(stream) = (unsafe { ComRef::from_raw(state) }) else { return kInvalidArgument };
        let mut bytes = [0u8; 8];
        let mut read = 0;
        if unsafe { stream.read(bytes.as_mut_ptr().cast(), 8, &mut read) } == kResultOk && read == 8 {
            self.volume.set(f64::from_le_bytes(bytes));
        }
        kResultOk
    }
    unsafe fn setState(&self, _state: *mut IBStream) -> tresult {
        kResultOk
    }
    unsafe fn getState(&self, _state: *mut IBStream) -> tresult {
        kResultOk
    }
    unsafe fn getParameterCount(&self) -> i32 {
        i32::from(!self.tone)
    }
    unsafe fn getParameterInfo(&self, index: i32, info: *mut ParameterInfo) -> tresult {
        if self.tone || index != 0 {
            return kInvalidArgument;
        }
        let info = unsafe { &mut *info };
        info.id = 0;
        copy_wstring("Volume", &mut info.title);
        copy_wstring("Volume", &mut info.shortTitle);
        copy_wstring("", &mut info.units);
        info.stepCount = 0;
        info.defaultNormalizedValue = 0.5;
        info.unitId = 0;
        info.flags = ParameterInfo_::ParameterFlags_::kCanAutomate as i32;
        kResultOk
    }
    unsafe fn getParamStringByValue(&self, _id: u32, value: f64, string: *mut String128) -> tresult {
        copy_wstring(&format!("{:.2}", 2.0 * value), unsafe { &mut *string });
        kResultOk
    }
    unsafe fn getParamValueByString(&self, _id: u32, _string: *mut TChar, _value: *mut f64) -> tresult {
        kNotImplemented
    }
    unsafe fn normalizedParamToPlain(&self, _id: u32, value: f64) -> f64 {
        value
    }
    unsafe fn plainParamToNormalized(&self, _id: u32, value: f64) -> f64 {
        value
    }
    unsafe fn getParamNormalized(&self, id: u32) -> f64 {
        if id == 0 { self.volume.get() } else { 0.0 }
    }
    unsafe fn setParamNormalized(&self, id: u32, value: f64) -> tresult {
        if id != 0 {
            return kInvalidArgument;
        }
        self.volume.set(value);
        kResultOk
    }
    unsafe fn setComponentHandler(&self, _handler: *mut IComponentHandler) -> tresult {
        kResultOk
    }
    unsafe fn createView(&self, _name: *const c_char) -> *mut IPlugView {
        ptr::null_mut()
    }
}

struct Factory;

impl Class for Factory {
    type Interfaces = (IPluginFactory, IPluginFactory2);
}

/// The classes: (id, category, name, subcategories).
const CLASSES: [(TUID, &str, &str, &str); 4] = [
    (GAIN_CID, "Audio Module Class", "Mobius Test Gain", "Fx|Tools"),
    (GAIN_CTRL_CID, "Component Controller Class", "Mobius Test Gain", ""),
    (TONE_CID, "Audio Module Class", "Mobius Test Tone", "Instrument|Synth"),
    (TONE_CTRL_CID, "Component Controller Class", "Mobius Test Tone", ""),
];

impl IPluginFactoryTrait for Factory {
    unsafe fn getFactoryInfo(&self, info: *mut PFactoryInfo) -> tresult {
        let info = unsafe { &mut *info };
        copy_cstring("Mobius", &mut info.vendor);
        copy_cstring("https://mobiusworkspace.com", &mut info.url);
        copy_cstring("", &mut info.email);
        info.flags = PFactoryInfo_::FactoryFlags_::kUnicode as int32;
        kResultOk
    }
    unsafe fn countClasses(&self) -> i32 {
        CLASSES.len() as i32
    }
    unsafe fn getClassInfo(&self, index: i32, info: *mut PClassInfo) -> tresult {
        let Some((cid, category, name, _)) = CLASSES.get(index as usize) else { return kInvalidArgument };
        let info = unsafe { &mut *info };
        info.cid = *cid;
        info.cardinality = PClassInfo_::ClassCardinality_::kManyInstances as int32;
        copy_cstring(category, &mut info.category);
        copy_cstring(name, &mut info.name);
        kResultOk
    }
    unsafe fn createInstance(&self, cid: FIDString, iid: FIDString, obj: *mut *mut c_void) -> tresult {
        let cid = unsafe { *(cid as *const TUID) };
        let tone = cid == TONE_CID || cid == TONE_CTRL_CID;
        let made = if cid == GAIN_CID || cid == TONE_CID {
            ComWrapper::new(Processor { tone, volume: AtomicU64::new(0.5f64.to_bits()), held: Cell::new(None) }).to_com_ptr::<FUnknown>()
        } else if cid == GAIN_CTRL_CID || cid == TONE_CTRL_CID {
            ComWrapper::new(Controller { tone, volume: Cell::new(0.5) }).to_com_ptr::<FUnknown>()
        } else {
            None
        };
        let Some(made) = made else { return kInvalidArgument };
        let ptr = made.as_ptr();
        unsafe { ((*(*ptr).vtbl).queryInterface)(ptr, iid as *mut TUID, obj) }
    }
}

impl IPluginFactory2Trait for Factory {
    unsafe fn getClassInfo2(&self, index: i32, info: *mut PClassInfo2) -> tresult {
        let Some((cid, category, name, sub)) = CLASSES.get(index as usize) else { return kInvalidArgument };
        let info = unsafe { &mut *info };
        info.cid = *cid;
        info.cardinality = PClassInfo_::ClassCardinality_::kManyInstances as int32;
        copy_cstring(category, &mut info.category);
        copy_cstring(name, &mut info.name);
        info.classFlags = 0;
        copy_cstring(sub, &mut info.subCategories);
        copy_cstring("Mobius", &mut info.vendor);
        copy_cstring("1.0.0", &mut info.version);
        copy_cstring("VST 3.8.0", &mut info.sdkVersion);
        kResultOk
    }
}

#[cfg(target_os = "windows")]
#[unsafe(no_mangle)]
extern "system" fn InitDll() -> bool {
    true
}

#[cfg(target_os = "windows")]
#[unsafe(no_mangle)]
extern "system" fn ExitDll() -> bool {
    true
}

#[cfg(target_os = "linux")]
#[unsafe(no_mangle)]
extern "system" fn ModuleEntry(_library: *mut c_void) -> bool {
    true
}

#[cfg(target_os = "linux")]
#[unsafe(no_mangle)]
extern "system" fn ModuleExit() -> bool {
    true
}

#[unsafe(no_mangle)]
extern "system" fn GetPluginFactory() -> *mut IPluginFactory {
    ComWrapper::new(Factory).to_com_ptr::<IPluginFactory>().map_or(ptr::null_mut(), |p| p.into_raw())
}
