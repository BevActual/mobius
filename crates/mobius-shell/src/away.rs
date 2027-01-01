//! Whether the person is at the computer, and who they are: for locking Mobius (mobius-host, bridge/calls/away.rs). Windows
//! only; elsewhere nobody can be asked, so Mobius never locks.
use std::time::Duration;

use mobius_host::bridge::Who;

/// How long the keyboard and the mouse have been still, whichever program is in front.
pub fn idle() -> Duration {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::GetTickCount;
        use windows::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
        let mut last = LASTINPUTINFO { cbSize: size_of::<LASTINPUTINFO>() as u32, dwTime: 0 };
        // SAFETY: plain calls; the first fills in the struct it is given, whose size it is told.
        if unsafe { GetLastInputInfo(&mut last) }.as_bool() {
            // Both count milliseconds since Windows started and go round after 49 days together.
            return Duration::from_millis(u64::from(unsafe { GetTickCount() }.wrapping_sub(last.dwTime)));
        }
    }
    Duration::ZERO
}

/// Whether a program asked Windows to keep the screen on, as players and calls do.
pub fn is_watching() -> bool {
    #[cfg(windows)]
    {
        use windows::Win32::System::Power::{CallNtPowerInformation, ES_DISPLAY_REQUIRED, SystemExecutionState};
        let mut state = 0_u32;
        // SAFETY: a plain call that fills in the number it is given, whose size it is told.
        let asked = unsafe { CallNtPowerInformation(SystemExecutionState, None, 0, Some((&raw mut state).cast()), size_of::<u32>() as u32) };
        asked.is_ok() && state & ES_DISPLAY_REQUIRED.0 != 0
    }
    #[cfg(not(windows))]
    false
}

/// Whether Windows Hello is set up: a PIN, a face or a finger.
pub fn can_ask_who() -> bool {
    #[cfg(windows)]
    {
        use windows::Security::Credentials::UI::{UserConsentVerifier, UserConsentVerifierAvailability as Can};
        UserConsentVerifier::CheckAvailabilityAsync().and_then(|asked| asked.get()).is_ok_and(|can| can == Can::Available || can == Can::DeviceBusy)
    }
    #[cfg(not(windows))]
    false
}

/// Windows Hello's own box over the window `over`. Returns when it is answered or closed.
pub fn ask_who(over: isize, why: &str) -> Who {
    #[cfg(windows)]
    {
        use windows::Security::Credentials::UI::{UserConsentVerificationResult as Said, UserConsentVerifier};
        use windows::Win32::Foundation::HWND;
        use windows::Win32::System::WinRT::IUserConsentVerifierInterop;
        use windows::core::{HSTRING, factory};
        use windows_future::IAsyncOperation;
        let asked = factory::<UserConsentVerifier, IUserConsentVerifierInterop>()
            // SAFETY: the window is one of ours, and Windows refuses one that is gone.
            .and_then(|hello| unsafe { hello.RequestVerificationForWindowAsync::<IAsyncOperation<Said>>(HWND(over as *mut _), &HSTRING::from(why)) })
            .and_then(|answer| answer.get());
        match asked {
            Ok(Said::Verified) => Who::Them,
            Ok(Said::NotConfiguredForUser | Said::DeviceNotPresent | Said::DisabledByPolicy) => Who::NotSetUp,
            Ok(Said::DeviceBusy) | Err(_) => Who::Busy,
            Ok(_) => Who::Refused,
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (over, why);
        Who::NotSetUp
    }
}
