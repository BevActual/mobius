//! A window that draws nothing, so the tests can open and close a plug-in's window. It is embedded on Windows (as
//! most plug-ins are) and floats elsewhere. Opening it acts as if the person turned Volume to 25 % in it: the next
//! block (or the flush it asks for) sets Volume and tells the host, as a plug-in does when its own knob is turned.

use crate::MainThread;
use clack_extensions::gui::{GuiApiType, GuiConfiguration, GuiSize, PluginGuiImpl, Window};
use clack_extensions::params::HostParams;
use clack_plugin::prelude::*;
use std::sync::atomic::Ordering;

/// The Volume the window "turns" to.
pub const TURNED: f32 = 0.25;

impl PluginGuiImpl for MainThread<'_> {
    fn is_api_supported(&self, configuration: GuiConfiguration) -> bool {
        if cfg!(windows) { configuration.api_type == GuiApiType::WIN32 && !configuration.is_floating } else { configuration.is_floating }
    }

    fn get_preferred_api(&self) -> Option<GuiConfiguration<'_>> {
        Some(GuiConfiguration { api_type: GuiApiType::default_for_current_platform()?, is_floating: !cfg!(windows) })
    }

    fn create(&self, configuration: GuiConfiguration) -> Result<(), PluginError> {
        if self.is_api_supported(configuration) { Ok(()) } else { Err(PluginError::Message("Not a window this plug-in can make")) }
    }

    fn destroy(&self) {}

    fn set_scale(&self, _scale: f64) -> Result<(), PluginError> {
        Ok(())
    }

    fn get_size(&self) -> Option<GuiSize> {
        Some(GuiSize { width: 320, height: 200 })
    }

    fn set_size(&self, _size: GuiSize) -> Result<(), PluginError> {
        Ok(())
    }

    fn set_parent(&self, _window: Window) -> Result<(), PluginError> {
        Ok(())
    }

    fn set_transient(&self, _window: Window) -> Result<(), PluginError> {
        Ok(())
    }

    fn show(&self) -> Result<(), PluginError> {
        self.shared.turned.store(true, Ordering::Release);
        // Asks for a flush, as a plug-in does when a knob turns in its window while the host may not be processing.
        if let Some(params) = self.host.get_extension::<HostParams>() {
            params.request_flush(&self.host);
        }
        Ok(())
    }

    fn hide(&self) -> Result<(), PluginError> {
        Ok(())
    }
}
