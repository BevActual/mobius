//! `mobius-plugins run`: hosts one plug-in. The main thread owns the plug-in instance and answers the control line
//! (save, load, quit); the audio thread waits on the shared block, turns its events into CLAP events and processes.

use base64::Engine as _;
use clack_extensions::audio_ports::{HostAudioPorts, HostAudioPortsImpl, PluginAudioPorts, AudioPortRescanFlags};
use clack_extensions::latency::{HostLatency, HostLatencyImpl, PluginLatency};
use clack_extensions::log::{HostLog, HostLogImpl, LogSeverity};
use clack_extensions::note_ports::{HostNotePorts, HostNotePortsImpl, NoteDialects, NotePortRescanFlags};
use clack_extensions::params::{
    HostParams, HostParamsImplMainThread, HostParamsImplShared, ParamClearFlags, ParamInfoBuffer, ParamInfoFlags, ParamRescanFlags,
    PluginParams,
};
use clack_extensions::state::{HostState, HostStateImpl, PluginState};
use clack_host::events::Match;
use clack_host::events::event_types::{NoteOffEvent, NoteOnEvent, ParamValueEvent};
use clack_host::prelude::*;
use mobius_plugin_link::block::Block;
use mobius_plugin_link::{Control, Event, Hello, Param, Reply, CHANNELS};
use std::ffi::CString;
use std::io::{BufRead, Write};
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::RecvTimeoutError;
use std::time::Duration;

struct Host;

impl HostHandlers for Host {
    type Shared<'a> = Shared;
    type MainThread<'a> = MainThread;
    type AudioProcessor<'a> = ();

    fn declare_extensions(builder: &mut HostExtensions<Self>, _shared: &Self::Shared<'_>) {
        builder
            .register::<HostLog>()
            .register::<HostParams>()
            .register::<HostState>()
            .register::<HostLatency>()
            .register::<HostAudioPorts>()
            .register::<HostNotePorts>();
    }
}

struct Shared {
    /// The plug-in asked for a call on the main thread.
    callback: AtomicBool,
}

impl SharedHandler<'_> for Shared {
    fn request_restart(&self) {}
    fn request_process(&self) {}
    fn request_callback(&self) {
        self.callback.store(true, Ordering::Release);
    }
}

impl HostLogImpl for Shared {
    fn log(&self, severity: LogSeverity, message: &str) {
        if severity > LogSeverity::Info {
            eprintln!("[{severity}] {message}");
        }
    }
}

impl HostParamsImplShared for Shared {
    fn request_flush(&self) {}
}

struct MainThread;

impl MainThreadHandler<'_> for MainThread {}

impl HostParamsImplMainThread for MainThread {
    fn rescan(&self, _flags: ParamRescanFlags) {}
    fn clear(&self, _param_id: ClapId, _flags: ParamClearFlags) {}
}

impl HostStateImpl for MainThread {
    fn mark_dirty(&self) {}
}

impl HostLatencyImpl for MainThread {
    fn changed(&self) {}
}

impl HostAudioPortsImpl for MainThread {
    fn is_rescan_flag_supported(&self, _flag: AudioPortRescanFlags) -> bool {
        false
    }
    fn rescan(&self, _flag: AudioPortRescanFlags) {}
}

impl HostNotePortsImpl for MainThread {
    fn supported_dialects(&self) -> NoteDialects {
        NoteDialects::CLAP
    }
    fn rescan(&self, _flags: NotePortRescanFlags) {}
}

fn host_info() -> Result<HostInfo, String> {
    HostInfo::new("Mobius", "Mobius", "https://mobiusworkspace.com", env!("CARGO_PKG_VERSION")).map_err(|e| e.to_string())
}

fn text(bytes: &[u8]) -> String {
    let end = bytes.iter().position(|&b| b == 0).unwrap_or(bytes.len());
    String::from_utf8_lossy(&bytes[..end]).into_owned()
}

fn say(reply: &Reply) {
    let mut out = std::io::stdout().lock();
    if let Ok(line) = serde_json::to_string(reply) {
        let _ = writeln!(out, "{line}");
        let _ = out.flush();
    }
}

fn fail(message: String) -> String {
    say(&Reply { ok: false, message: Some(message.clone()), hello: None, state: None });
    message
}

/// The plug-in's parameters as it describes them now.
fn params(instance: &mut PluginInstance<Host>) -> Vec<Param> {
    let Some(ext) = instance.plugin_shared_handle().get_extension::<PluginParams>() else { return Vec::new() };
    let handle = instance.plugin_handle();
    let mut buffer = ParamInfoBuffer::new();
    let mut list = Vec::new();
    for index in 0..ext.count(&handle) {
        let Some(info) = ext.get_info(&handle, index, &mut buffer) else { continue };
        let id = info.id;
        let value = ext.get_value(&handle, id).unwrap_or(info.default_value);
        list.push(Param {
            id: id.get(),
            name: text(info.name),
            module: text(info.module),
            min: info.min_value,
            max: info.max_value,
            default: info.default_value,
            value,
            stepped: info.flags.contains(ParamInfoFlags::IS_STEPPED),
            automatable: info.flags.contains(ParamInfoFlags::IS_AUTOMATABLE),
        });
    }
    list
}

/// Loads plug-in `id` from `bundle`, says hello, then processes blocks until told to quit or the engine goes away.
pub fn run(bundle: &Path, id: &str, block_path: &Path, rate: f64) -> Result<(), String> {
    let mut block = Block::open(block_path).map_err(|e| fail(format!("Couldn't open the audio block: {e}")))?;
    let max_frames = block.max_frames();
    let entry = crate::load(bundle).map_err(fail)?;
    let id_c = CString::new(id).map_err(|_| fail("That plug-in id isn't valid.".into()))?;
    let mut instance = PluginInstance::<Host>::new(
        |_| Shared { callback: AtomicBool::new(false) },
        |_| MainThread,
        &entry,
        &id_c,
        &host_info().map_err(fail)?,
    )
    .map_err(|e| fail(format!("Couldn't make the plug-in: {e}")))?;

    let shared = instance.plugin_shared_handle();
    let has_input = shared.get_extension::<PluginAudioPorts>().is_none_or(|ports| ports.count(&instance.plugin_handle(), true) > 0);
    let latency_ext = instance.plugin_shared_handle().get_extension::<PluginLatency>();
    let state_ext = instance.plugin_shared_handle().get_extension::<PluginState>();
    let name = entry
        .get_plugin_factory()
        .and_then(|f| f.plugin_descriptors().find(|d| d.id() == Some(id_c.as_c_str())).and_then(|d| d.name().map(|n| n.to_string_lossy().into_owned())))
        .unwrap_or_else(|| id.to_string());

    let config = PluginAudioConfiguration { sample_rate: rate, min_frames_count: 1, max_frames_count: max_frames as u32 };
    let processor = instance.activate(|_, _| (), config).map_err(|e| fail(format!("The plug-in wouldn't start: {e}")))?;
    let latency = latency_ext.map_or(0, |ext| ext.get(&instance.plugin_handle()));
    let hello = Hello { name, params: params(&mut instance), latency };
    say(&Reply { ok: true, message: None, hello: Some(hello), state: None });

    // The control line, read on a thread of its own so the main thread can also serve the plug-in's callbacks.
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
                Err(_) => say(&Reply { ok: false, message: Some("Unknown command.".into()), hello: None, state: None }),
            }
        }
        let _ = tx.send(None);
    });

    let quit = AtomicBool::new(false);
    std::thread::scope(|scope| {
        let audio = scope.spawn(|| {
            let mut processor = match processor.start_processing() {
                Ok(p) => p,
                Err(e) => {
                    eprintln!("The plug-in wouldn't start processing: {e}");
                    quit.store(true, Ordering::Release);
                    return None;
                }
            };
            let mut input = vec![vec![0.0f32; max_frames]; CHANNELS];
            let mut output = vec![vec![0.0f32; max_frames]; CHANNELS];
            let mut events = Vec::with_capacity(mobius_plugin_link::MAX_EVENTS);
            let mut clap_events = EventBuffer::with_capacity(mobius_plugin_link::MAX_EVENTS);
            let mut out_events = EventBuffer::with_capacity(64);
            let mut input_ports = AudioPorts::with_capacity(CHANNELS, 1);
            let mut output_ports = AudioPorts::with_capacity(CHANNELS, 1);
            // The last block done, not the last one sent: the engine may send its first block before this thread
            // has started.
            let mut last = block.seq_out();
            let mut steady = 0u64;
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
                block.read_events(&mut events);
                clap_events.clear();
                for event in &events {
                    let time = event.time().min(frames.saturating_sub(1) as u32);
                    match *event {
                        Event::NoteOn { channel, key, velocity, .. } => {
                            clap_events.push(&NoteOnEvent::new(time, Pckn::new(0u16, channel, key, Match::All), velocity))
                        }
                        Event::NoteOff { channel, key, velocity, .. } => {
                            clap_events.push(&NoteOffEvent::new(time, Pckn::new(0u16, channel, key, Match::All), velocity))
                        }
                        Event::Param { id, value, .. } => {
                            clap_events.push(&ParamValueEvent::new(time, ClapId::new(id), Pckn::match_all(), value))
                        }
                    }
                }
                out_events.clear();
                let [in_l, in_r] = input.as_mut_slice() else { break };
                let in_port = AudioPortBuffer {
                    latency: 0,
                    channels: AudioPortBufferType::f32_input_only([InputChannel::variable(&mut in_l[..frames]), InputChannel::variable(&mut in_r[..frames])]),
                };
                let in_list = if has_input { vec![in_port] } else { Vec::new() };
                let inputs = input_ports.with_input_buffers(in_list);
                let [out_l, out_r] = output.as_mut_slice() else { break };
                let mut outputs = output_ports.with_output_buffers([AudioPortBuffer {
                    latency: 0,
                    channels: AudioPortBufferType::f32_output_only([&mut out_l[..frames], &mut out_r[..frames]].into_iter()),
                }]);
                let result = processor.process(
                    &inputs,
                    &mut outputs,
                    &InputEvents::from_buffer(&clap_events),
                    &mut OutputEvents::from_buffer(&mut out_events),
                    Some(steady),
                    None,
                );
                steady += frames as u64;
                if result.is_err() {
                    out_l[..frames].fill(0.0);
                    out_r[..frames].fill(0.0);
                }
                block.write_output(0, &out_l[..frames]);
                block.write_output(1, &out_r[..frames]);
                block.done(seq);
            }
            Some(processor.stop_processing())
        });

        loop {
            if instance.access_shared_handler(|s| s.callback.swap(false, Ordering::AcqRel)) {
                instance.call_on_main_thread_callback();
            }
            if quit.load(Ordering::Acquire) {
                break;
            }
            match commands.recv_timeout(Duration::from_millis(15)) {
                Ok(Some(Control::Quit)) | Ok(None) | Err(RecvTimeoutError::Disconnected) => break,
                Err(RecvTimeoutError::Timeout) => {}
                Ok(Some(Control::Save)) => {
                    let mut bytes = Vec::new();
                    let reply = match state_ext.map(|ext| ext.save(&instance.plugin_handle(), &mut bytes)) {
                        Some(Ok(())) => Reply {
                            ok: true,
                            message: None,
                            hello: None,
                            state: Some(base64::engine::general_purpose::STANDARD.encode(&bytes)),
                        },
                        Some(Err(e)) => Reply { ok: false, message: Some(format!("The plug-in couldn't save: {e}")), hello: None, state: None },
                        None => Reply { ok: true, message: None, hello: None, state: Some(String::new()) },
                    };
                    say(&reply);
                }
                Ok(Some(Control::Load { state })) => {
                    let reply = match (state_ext, base64::engine::general_purpose::STANDARD.decode(state.as_bytes())) {
                        (_, Err(_)) => Reply { ok: false, message: Some("That state isn't base64.".into()), hello: None, state: None },
                        (None, Ok(_)) => Reply { ok: true, message: None, hello: None, state: None },
                        (Some(ext), Ok(bytes)) => match ext.load(&instance.plugin_handle(), &mut bytes.as_slice()) {
                            Ok(()) => Reply { ok: true, message: None, hello: None, state: None },
                            Err(e) => Reply { ok: false, message: Some(format!("The plug-in couldn't load that state: {e}")), hello: None, state: None },
                        },
                    };
                    say(&reply);
                }
            }
        }
        quit.store(true, Ordering::Release);
        if let Ok(Some(stopped)) = audio.join() {
            instance.deactivate(stopped);
        }
    });
    Ok(())
}
