//! A plug-in for testing `mobius-plugins`, adapted from clack's gain example (MIT or Apache-2.0, Copyright (c) 2021
//! Adrien Prokopowicz; see LICENSE-MIT-clack). It multiplies stereo audio by Volume. Misbehave makes it crash
//! (1) or take far too long (2) on the next block, so the tests can check that a crash ends one device and a slow
//! block becomes silence, never a stall.

use clack_extensions::state::PluginState;
use clack_extensions::{audio_ports::*, params::*};
use clack_plugin::prelude::*;
use params::Params;

mod params;

pub struct TestPlugin;

impl Plugin for TestPlugin {
    type AudioProcessor<'a> = Processor<'a>;
    type Shared<'a> = Shared;
    type MainThread<'a> = MainThread<'a>;

    fn declare_extensions(builder: &mut PluginExtensions<Self>, _shared: Option<&Shared>) {
        builder.register::<PluginAudioPorts>().register::<PluginParams>().register::<PluginState>();
    }
}

impl DefaultPluginFactory for TestPlugin {
    fn get_descriptor() -> PluginDescriptor {
        use clack_plugin::plugin::features::*;
        PluginDescriptor::new("com.mobiusworkspace.test-gain", "Mobius Test Gain")
            .with_vendor("Mobius")
            .with_version("1.0.0")
            .with_features([AUDIO_EFFECT, STEREO])
    }

    fn new_shared(_host: HostSharedHandle<'_>) -> Result<Self::Shared<'_>, PluginError> {
        Ok(Shared { params: Params::new() })
    }

    fn new_main_thread<'a>(_host: HostMainThreadHandle<'a>, shared: &'a Self::Shared<'a>) -> Result<Self::MainThread<'a>, PluginError> {
        Ok(MainThread { shared })
    }
}

pub struct Processor<'a> {
    shared: &'a Shared,
}

impl<'a> PluginAudioProcessor<'a, Shared, MainThread<'a>> for Processor<'a> {
    fn activate(_host: HostAudioProcessorHandle<'a>, _main_thread: &MainThread, shared: &'a Shared, _config: PluginAudioConfiguration) -> Result<Self, PluginError> {
        Ok(Self { shared })
    }

    fn process(&mut self, _process: Process, mut audio: Audio, events: Events) -> Result<ProcessStatus, PluginError> {
        let mut port_pair = audio.port_pair(0).ok_or(PluginError::Message("No input/output ports found"))?;
        let mut channels = port_pair.channels()?.into_f32().ok_or(PluginError::Message("Expected f32 input/output"))?;
        let mut buffers = [None, None];
        for (pair, buf) in channels.iter_mut().zip(&mut buffers) {
            *buf = match pair {
                ChannelPair::InputOnly(_) | ChannelPair::OutputOnly(_) => None,
                ChannelPair::InPlace(b) => Some(b),
                ChannelPair::InputOutput(i, o) => {
                    o.copy_from_slice(i);
                    Some(o)
                }
            }
        }
        for batch in events.input.batch() {
            for event in batch.events() {
                self.shared.params.handle_event(event)
            }
            match self.shared.params.misbehave() {
                1 => std::process::abort(),
                2 => std::thread::sleep(std::time::Duration::from_millis(300)),
                _ => {}
            }
            let volume = self.shared.params.volume();
            for buf in buffers.iter_mut().flatten() {
                for sample in buf[batch.sample_bounds()].iter_mut() {
                    *sample *= volume
                }
            }
        }
        Ok(ProcessStatus::ContinueIfNotQuiet)
    }
}

impl PluginAudioPortsImpl for MainThread<'_> {
    fn count(&self, _is_input: bool) -> u32 {
        1
    }

    fn get(&self, index: u32, _is_input: bool, writer: &mut AudioPortInfoWriter) {
        if index == 0 {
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

pub struct Shared {
    params: Params,
}

impl PluginShared<'_> for Shared {}

pub struct MainThread<'a> {
    shared: &'a Shared,
}

impl<'a> PluginMainThread<'a, Shared> for MainThread<'a> {}

clack_export_entry!(SinglePluginEntry<TestPlugin>);
