//! Volume (id 1, 0 to 1) and Misbehave (id 2, stepped: 0 none, 1 crash, 2 slow). Only Volume is saved in the state.

use crate::{MainThread, Processor};
use clack_extensions::params::*;
use clack_extensions::state::PluginStateImpl;
use clack_plugin::events::spaces::CoreEventSpace;
use clack_plugin::prelude::*;
use clack_plugin::stream::{InputStream, OutputStream};
use std::ffi::CStr;
use std::fmt::Write as _;
use std::io::{Read, Write as _};
use std::sync::atomic::{AtomicU32, Ordering};

pub const VOLUME: u32 = 1;
const MISBEHAVE: u32 = 2;

pub struct Params {
    volume: AtomicU32,
    misbehave: AtomicU32,
}

impl Params {
    pub fn new() -> Self {
        Self { volume: AtomicU32::new(1.0f32.to_bits()), misbehave: AtomicU32::new(0) }
    }

    pub fn volume(&self) -> f32 {
        f32::from_bits(self.volume.load(Ordering::Relaxed))
    }

    fn set_volume(&self, value: f32) {
        self.volume.store(value.clamp(0.0, 1.0).to_bits(), Ordering::Relaxed)
    }

    /// Volume as the plug-in's own window set it.
    pub fn set_from_window(&self, value: f32) {
        self.set_volume(value)
    }

    pub fn misbehave(&self) -> u32 {
        self.misbehave.load(Ordering::Relaxed)
    }

    fn set(&self, id: ClapId, value: f64) {
        if id == VOLUME {
            self.set_volume(value as f32)
        } else if id == MISBEHAVE {
            self.misbehave.store(value.round().clamp(0.0, 2.0) as u32, Ordering::Relaxed)
        }
    }

    pub fn handle_event(&self, event: &UnknownEvent) {
        if let Some(CoreEventSpace::ParamValue(event)) = event.as_core_event()
            && let Some(id) = event.param_id()
        {
            self.set(id, event.value())
        }
    }
}

impl PluginStateImpl for MainThread<'_> {
    fn save(&self, output: &mut OutputStream) -> Result<(), PluginError> {
        output.write_all(&self.shared.params.volume().to_le_bytes())?;
        Ok(())
    }

    fn load(&self, input: &mut InputStream) -> Result<(), PluginError> {
        let mut buf = [0; 4];
        input.read_exact(&mut buf)?;
        self.shared.params.set_volume(f32::from_le_bytes(buf));
        Ok(())
    }
}

impl PluginMainThreadParams for MainThread<'_> {
    fn count(&self) -> u32 {
        2
    }

    fn get_info(&self, index: u32, info: &mut ParamInfoWriter) {
        let (id, name, max, default, flags): (u32, &[u8], f64, f64, ParamInfoFlags) = match index {
            0 => (VOLUME, b"Volume", 1.0, 1.0, ParamInfoFlags::IS_AUTOMATABLE),
            1 => (MISBEHAVE, b"Misbehave", 2.0, 0.0, ParamInfoFlags::IS_STEPPED),
            _ => return,
        };
        info.set(&ParamInfo { id: id.into(), flags, cookie: Default::default(), name, module: b"", min_value: 0.0, max_value: max, default_value: default })
    }

    fn get_value(&self, id: ClapId) -> Option<f64> {
        if id == VOLUME {
            Some(f64::from(self.shared.params.volume()))
        } else if id == MISBEHAVE {
            Some(f64::from(self.shared.params.misbehave()))
        } else {
            None
        }
    }

    fn value_to_text(&self, id: ClapId, value: f64, writer: &mut ParamDisplayWriter) -> std::fmt::Result {
        if id == VOLUME { write!(writer, "{:.0} %", value * 100.0) } else { write!(writer, "{value:.0}") }
    }

    fn text_to_value(&self, _id: ClapId, text: &CStr) -> Option<f64> {
        text.to_str().ok()?.trim().trim_end_matches('%').trim().parse().ok()
    }

    fn flush(&self, input: &InputEvents, _output: &mut OutputEvents) {
        for event in input {
            self.shared.params.handle_event(event)
        }
    }
}

impl PluginAudioProcessorParams for Processor<'_> {
    fn flush(&mut self, input: &InputEvents, output: &mut OutputEvents) {
        for event in input {
            self.shared.params.handle_event(event)
        }
        self.shared.window_turn(output);
    }
}
