//! A plug-in instrument for testing `mobius-plugins`, written on clack's gain example (MIT or Apache-2.0, Copyright
//! (c) 2021 Adrien Prokopowicz; see LICENSE-MIT-clack). Every held note plays a sine at its pitch and velocity, into
//! one stereo output; a note off ends it at once. A note's tuning expression moves its pitch by that many semitones,
//! and its pressure sets its level in place of its velocity.

use clack_extensions::{audio_ports::*, note_ports::*};
use clack_plugin::events::spaces::CoreEventSpace;
use clack_plugin::prelude::*;
use clack_plugin::events::event_types::{NoteExpressionType, TransportFlags};

pub struct TestSynth;

impl Plugin for TestSynth {
    type AudioProcessor<'a> = Processor;
    type Shared<'a> = Shared;
    type MainThread<'a> = MainThread;

    fn declare_extensions(builder: &mut PluginExtensions<Self>, _shared: Option<&Shared>) {
        builder.register::<PluginAudioPorts>().register::<PluginNotePorts>();
    }
}

impl DefaultPluginFactory for TestSynth {
    fn get_descriptor() -> PluginDescriptor {
        use clack_plugin::plugin::features::*;
        PluginDescriptor::new("com.mobiusworkspace.test-synth", "Mobius Test Synth")
            .with_vendor("Mobius")
            .with_version("1.0.0")
            .with_features([INSTRUMENT, SYNTHESIZER, STEREO])
    }

    fn new_shared(_host: HostSharedHandle<'_>) -> Result<Self::Shared<'_>, PluginError> {
        Ok(Shared)
    }

    fn new_main_thread<'a>(_host: HostMainThreadHandle<'a>, _shared: &'a Self::Shared<'a>) -> Result<Self::MainThread<'a>, PluginError> {
        Ok(MainThread)
    }
}

/// The notes held: key, velocity (or pressure), where its sine is (0 to 1), and its tuning in semitones.
pub struct Processor {
    rate: f64,
    held: Vec<(i16, f64, f64, f64)>,
}

impl<'a> PluginAudioProcessor<'a, Shared, MainThread> for Processor {
    fn activate(_host: HostAudioProcessorHandle<'a>, _main_thread: &MainThread, _shared: &'a Shared, config: PluginAudioConfiguration) -> Result<Self, PluginError> {
        Ok(Self { rate: config.sample_rate, held: Vec::with_capacity(128) })
    }

    fn process(&mut self, process: Process, mut audio: Audio, events: Events) -> Result<ProcessStatus, PluginError> {
        let mut port = audio.output_port(0).ok_or(PluginError::Message("No output port"))?;
        let mut channels = port.channels()?.into_f32().ok_or(PluginError::Message("Expected f32 output"))?;
        let frames = channels.frames_count() as usize;
        for batch in events.input.batch() {
            for event in batch.events() {
                match event.as_core_event() {
                    Some(CoreEventSpace::NoteOn(e)) => {
                        let key = e.pckn().raw_key();
                        self.held.retain(|n| n.0 != key);
                        self.held.push((key, e.velocity(), 0.0, 0.0));
                    }
                    Some(CoreEventSpace::NoteOff(e)) => {
                        let key = e.pckn().raw_key();
                        self.held.retain(|n| key >= 0 && n.0 != key);
                    }
                    Some(CoreEventSpace::NoteExpression(e)) => {
                        let key = e.pckn().raw_key();
                        for n in self.held.iter_mut().filter(|n| key < 0 || n.0 == key) {
                            match e.expression_type() {
                                Some(NoteExpressionType::Tuning) => n.3 = e.value(),
                                Some(NoteExpressionType::Pressure) => n.1 = e.value(),
                                _ => {}
                            }
                        }
                    }
                    _ => {}
                }
            }
            let bounds = batch.sample_bounds();
            for i in (0..frames).filter(|i| std::ops::RangeBounds::contains(&bounds, i)) {
                let mut sample = 0.0;
                for (key, velocity, phase, tuning) in &mut self.held {
                    sample += (*phase * std::f64::consts::TAU).sin() * *velocity * 0.2;
                    *phase = (*phase + 440.0 * 2f64.powf((f64::from(*key) + *tuning - 69.0) / 12.0) / self.rate).fract();
                }
                for channel in channels.iter_mut() {
                    if let Some(s) = channel.get_mut(i) {
                        *s = sample as f32;
                    }
                }
            }
        }
        // With no note held while the song plays, it says where the song is: the beat over 1000 on the left, the tempo
        // over 1000 on the right, so a test can read the transport it was given.
        if let Some(t) = process.transport.filter(|t| self.held.is_empty() && t.flags.contains(TransportFlags::IS_PLAYING)) {
            let values = [t.song_pos_beats.to_float() / 1000.0, t.tempo / 1000.0];
            for (channel, value) in channels.iter_mut().zip(values) {
                channel.fill(value as f32);
            }
        }
        Ok(ProcessStatus::Continue)
    }
}

impl PluginAudioPortsImpl for MainThread {
    fn count(&self, is_input: bool) -> u32 {
        u32::from(!is_input)
    }

    fn get(&self, index: u32, is_input: bool, writer: &mut AudioPortInfoWriter) {
        if index == 0 && !is_input {
            writer.set(&AudioPortInfo {
                id: ClapId::new(0),
                name: b"main",
                channel_count: 2,
                flags: AudioPortFlags::IS_MAIN,
                port_type: Some(AudioPortType::STEREO),
                in_place_pair: None,
            });
        }
    }
}

impl PluginNotePortsImpl for MainThread {
    fn count(&self, is_input: bool) -> u32 {
        u32::from(is_input)
    }

    fn get(&self, index: u32, is_input: bool, writer: &mut NotePortInfoWriter) {
        if index == 0 && is_input {
            writer.set(&NotePortInfo { id: ClapId::new(0), name: b"notes", supported_dialects: NoteDialects::CLAP, preferred_dialect: Some(NoteDialect::Clap) });
        }
    }
}

pub struct Shared;

impl PluginShared<'_> for Shared {}

pub struct MainThread;

impl PluginMainThread<'_, Shared> for MainThread {}

clack_export_entry!(SinglePluginEntry<TestSynth>);
