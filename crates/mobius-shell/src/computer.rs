//! The window system's side of Mobius using the computer (mobius_host::computer_use::computer, docs/design/computer-control.md).
//!
//! On Windows: the windows are the top-level ones a person could switch to (visible, not cloaked, not tool windows),
//! and a window's controls come from UI Automation's control view, read one element at a time with the properties
//! cached, so a huge window (a spreadsheet's grid) costs no more than the controls asked for. Password fields are
//! never asked for their value. Windows only for now (main.rs builds this module there alone): elsewhere the
//! computer tools are not offered.
use mobius_host::computer_use::computer::{Action, Computer, Control, Mark, Person, Shot, Target, Window};

pub struct SystemComputer;

/// The deepest a window's tree is read.
pub(crate) const MAX_DEPTH: u16 = 24;

impl Computer for SystemComputer {
    fn windows(&self) -> Result<Vec<Window>, String> {
        win::windows()
    }
    fn read(&self, window: u64, limit: usize) -> Result<Vec<Control>, String> {
        win::read(window, limit)
    }
    fn fields(&self, window: u64) -> Result<Vec<Control>, String> {
        win::fields(window)
    }
    fn open(&self, app: &str) -> Result<(), String> {
        // Already running: its front window comes forward rather than a second copy starting.
        if let Some(open) = win::windows()?.into_iter().find(|w| mobius_host::computer_use::computer::same_app(&w.app, app)) {
            return win::focus(open.id);
        }
        win::open(app)
    }
    fn focus(&self, window: u64) -> Result<(), String> {
        win::focus(window)
    }
    fn capture(&self, window: u64) -> Result<Shot, String> {
        win::capture(window)
    }
    fn find(&self, window: u64, target: &Target) -> Result<Control, String> {
        crate::computer_act::find(window, target)
    }
    fn find_field(&self, window: u64, target: &Target) -> Result<Control, String> {
        crate::computer_act::find_field(window, target)
    }
    fn act(&self, window: u64, action: &Action) -> Result<(), String> {
        crate::computer_act::act(window, action)
    }
    fn pointer(&self) -> Option<((i32, i32), u64)> {
        crate::computer_act::pointer()
    }
    fn show(&self, mark: Option<&Mark>) {
        crate::computer_act::show(mark);
    }
    fn watch(&self, on_person: std::sync::Arc<dyn Fn(Person) + Send + Sync>) {
        crate::computer_act::watch(on_person);
    }
    fn record(&self, on_hand: Option<std::sync::Arc<dyn Fn(mobius_host::computer_use::computer::Hand) + Send + Sync>>) {
        crate::computer_act::record(on_hand);
    }
    fn focused(&self, window: u64) -> Option<Control> {
        crate::computer_act::focused(window)
    }
    fn keyboard(&self, window: u64) -> Option<Control> {
        crate::computer_act::keyboard(window)
    }
    fn reveal(&self, window: u64, name: &str) -> Option<Control> {
        crate::computer_act::reveal(window, name)
    }
    fn hears_changes(&self) -> bool {
        crate::computer_act::hearing()
    }
    fn last_change(&self, _window: u64) -> Option<std::time::Instant> {
        crate::computer_act::last_heard()
    }
}

pub(crate) mod win {
    use super::{Control, MAX_DEPTH, Shot, Window};
    use mobius_host::computer_use::computer::{NOT_TICKED, TICKED};
    use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM, RECT};
    use windows::Win32::Graphics::Dwm::{DWMWA_CLOAKED, DwmGetWindowAttribute};
    use windows::Win32::System::Com::{CLSCTX_INPROC_SERVER, COINIT_MULTITHREADED, CoCreateInstance, CoInitializeEx};
    use windows::Win32::System::Threading::{AttachThreadInput, GetCurrentThreadId, OpenProcess, PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, QueryFullProcessImageNameW};
    use windows::Win32::UI::Accessibility::*;
    use windows::Win32::UI::Input::KeyboardAndMouse::{INPUT, INPUT_0, INPUT_MOUSE, MOUSEEVENTF_MOVE, MOUSEINPUT, SendInput};
    use windows::Win32::UI::Shell::ShellExecuteW;
    use windows::Win32::UI::WindowsAndMessaging::{
        BringWindowToTop, EnumWindows, GA_PARENT, GWL_EXSTYLE, GetAncestor, GetClassNameW, GetDesktopWindow, GetForegroundWindow, GetWindow, GetWindowLongW, GetWindowTextLengthW, GetWindowTextW, GetWindowThreadProcessId, GW_OWNER, IsIconic, IsWindow,
        IsWindowVisible, SW_RESTORE, SW_SHOWNORMAL, SetForegroundWindow, ShowWindow, WS_EX_TOOLWINDOW,
    };
    use windows::core::{BOOL, BSTR, HSTRING, PWSTR, w};

    pub(crate) fn hwnd(id: u64) -> HWND {
        HWND(id as usize as *mut core::ffi::c_void)
    }

    unsafe extern "system" fn collect(handle: HWND, list: LPARAM) -> BOOL {
        // SAFETY: `list` is the address of the Vec that `windows` passes, alive for the whole of EnumWindows.
        let list = unsafe { &mut *(list.0 as *mut Vec<HWND>) };
        list.push(handle);
        BOOL(1)
    }

    /// The program a window belongs to: its file name without `.exe`, lower case.
    fn app_of(handle: HWND) -> String {
        let mut pid = 0u32;
        // SAFETY: plain Win32 calls on a window handle and a process handle closed before returning.
        unsafe {
            GetWindowThreadProcessId(handle, Some(&mut pid));
            let Ok(process) = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid) else { return String::new() };
            let mut buffer = [0u16; 1024];
            let mut size = buffer.len() as u32;
            let named = QueryFullProcessImageNameW(process, PROCESS_NAME_WIN32, PWSTR(buffer.as_mut_ptr()), &mut size).is_ok();
            let _ = CloseHandle(process);
            if !named {
                return String::new();
            }
            let path = String::from_utf16_lossy(&buffer[..size as usize]);
            let file = path.rsplit(['\\', '/']).next().unwrap_or("").to_lowercase();
            file.strip_suffix(".exe").map(str::to_owned).unwrap_or(file)
        }
    }

    fn title_of(handle: HWND) -> String {
        // SAFETY: the buffer is as long as the length asked for, plus the terminator.
        unsafe {
            let length = GetWindowTextLengthW(handle);
            if length <= 0 {
                return String::new();
            }
            let mut buffer = vec![0u16; length as usize + 1];
            let read = GetWindowTextW(handle, &mut buffer);
            String::from_utf16_lossy(&buffer[..read.max(0) as usize])
        }
    }

    /// A window someone could switch to: visible, titled, not cloaked (another desktop, a suspended app), not a tool
    /// window, and not owned by another window.
    fn switchable(handle: HWND) -> bool {
        // SAFETY: plain Win32 queries on a window handle EnumWindows gave.
        unsafe { GetWindowTextLengthW(handle) != 0 && !GetWindow(handle, GW_OWNER).is_ok_and(|owner| !owner.is_invalid()) && on_this_desktop(handle) }
    }

    /// Whether a window is there to be seen: visible, not cloaked, and not a tool window (the taskbar is one).
    pub(crate) fn on_this_desktop(handle: HWND) -> bool {
        // SAFETY: plain Win32 queries; a window that has gone is not visible.
        unsafe {
            if !IsWindowVisible(handle).as_bool() {
                return false;
            }
            if (GetWindowLongW(handle, GWL_EXSTYLE) as u32) & WS_EX_TOOLWINDOW.0 != 0 {
                return false;
            }
            let mut cloaked = 0u32;
            let asked = DwmGetWindowAttribute(handle, DWMWA_CLOAKED, (&raw mut cloaked).cast(), std::mem::size_of::<u32>() as u32);
            !(asked.is_ok() && cloaked != 0)
        }
    }

    pub fn windows() -> Result<Vec<Window>, String> {
        let mut handles: Vec<HWND> = Vec::new();
        // SAFETY: `collect` only pushes into `handles`, which outlives the call.
        unsafe { EnumWindows(Some(collect), LPARAM((&raw mut handles) as isize)) }.map_err(|_| "The windows could not be listed.".to_owned())?;
        // Mobius's own are left out before anything is asked of the rest: the title of a window of this program is asked
        // of the thread it lives on, which may be waiting for this very answer.
        Ok(handles.into_iter().filter(|h| !own(*h) && switchable(*h)).map(described_window).collect())
    }

    /// The window in front, unless it is one of Mobius's own or not one a person could switch to.
    pub(crate) fn in_front() -> Option<Window> {
        // SAFETY: a plain query.
        let front = unsafe { GetForegroundWindow() };
        (!front.is_invalid() && !own(front) && switchable(front)).then(|| described_window(front))
    }

    fn own(handle: HWND) -> bool {
        let mut pid = 0u32;
        // SAFETY: a plain query on a window handle.
        unsafe { GetWindowThreadProcessId(handle, Some(&mut pid)) };
        pid == std::process::id()
    }

    fn described_window(handle: HWND) -> Window {
        Window {
            id: handle.0 as usize as u64,
            app: app_of(handle),
            title: title_of(handle),
            // SAFETY: plain queries.
            focused: handle == unsafe { GetForegroundWindow() },
            // SAFETY: a plain query.
            minimized: unsafe { IsIconic(handle) }.as_bool(),
        }
    }

    /// Whether a window is drawn by Chromium (Edge, Chrome and many programs): it tells Windows what its page holds only
    /// once it has been asked, so the first answer can be empty.
    pub(crate) fn by_chromium(handle: HWND) -> bool {
        let mut class = [0u16; 32];
        // SAFETY: the buffer outlives the call.
        let length = unsafe { GetClassNameW(handle, &mut class) };
        String::from_utf16_lossy(&class[..length.max(0) as usize]).starts_with("Chrome_WidgetWin_")
    }

    /// How large a program draws its window, as a share of its size on the screen: less than 1 for one that doesn't know
    /// this screen's scale, which Windows then enlarges.
    fn own_scale(handle: HWND) -> f32 {
        use windows::Win32::Graphics::Gdi::{MONITOR_DEFAULTTONEAREST, MonitorFromWindow};
        use windows::Win32::UI::HiDpi::{GetDpiForMonitor, GetDpiForWindow, MDT_EFFECTIVE_DPI};
        let (mut across, mut down) = (0u32, 0u32);
        // SAFETY: plain queries on a window handle.
        unsafe {
            let own = GetDpiForWindow(handle);
            let known = GetDpiForMonitor(MonitorFromWindow(handle, MONITOR_DEFAULTTONEAREST), MDT_EFFECTIVE_DPI, &mut across, &mut down).is_ok();
            if known && own != 0 && across != 0 { own as f32 / across as f32 } else { 1.0 }
        }
    }

    /// A picture of the window: drawn by the window itself (so one behind others comes out whole), or copied from
    /// the screen where it cannot draw itself.
    pub fn capture(window: u64) -> Result<Shot, String> {
        use windows::Win32::Graphics::Gdi::{
            BI_RGB, BITMAPINFO, BITMAPINFOHEADER, BitBlt, CreateCompatibleDC, CreateDIBSection, DIB_RGB_COLORS, DeleteDC, DeleteObject, GetDC, ReleaseDC, SRCCOPY, SelectObject,
        };
        use windows::Win32::Storage::Xps::{PRINT_WINDOW_FLAGS, PrintWindow};
        use windows::Win32::UI::WindowsAndMessaging::GetWindowRect;
        let handle = hwnd(window);
        // SAFETY: plain Win32 calls on a handle checked to be a window; the bitmap's bits are read only while it is
        // alive, and every object made here is released before returning.
        unsafe {
            if !IsWindow(Some(handle)).as_bool() {
                return Err("That window has closed. Use computer.windows to see what is open now.".into());
            }
            if IsIconic(handle).as_bool() {
                return Err("That window is minimised: bring it forward with computer.focus first.".into());
            }
            let mut rect = RECT::default();
            GetWindowRect(handle, &mut rect).map_err(|_| "Windows did not say where that window is.".to_owned())?;
            let (width, height) = (rect.right - rect.left, rect.bottom - rect.top);
            if width <= 0 || height <= 0 || width > 16_384 || height > 16_384 {
                return Err("That window has no size to take a picture of.".into());
            }
            let screen = GetDC(None);
            let dc = CreateCompatibleDC(Some(screen));
            let info = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width,
                    biHeight: -height,
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bits: *mut std::ffi::c_void = std::ptr::null_mut();
            let Ok(bitmap) = CreateDIBSection(Some(dc), &info, DIB_RGB_COLORS, &mut bits, None, 0) else {
                let _ = DeleteDC(dc);
                ReleaseDC(None, screen);
                return Err("There was no room for a picture of that window.".into());
            };
            let old = SelectObject(dc, bitmap.into());
            // 2 is PW_RENDERFULLCONTENT: windows drawn by the graphics card (browsers, Office) come out too.
            let drawn = PrintWindow(handle, dc, PRINT_WINDOW_FLAGS(2)).as_bool() || BitBlt(dc, 0, 0, width, height, Some(screen), rect.left, rect.top, SRCCOPY).is_ok();
            let len = width as usize * height as usize * 4;
            let rgba = if drawn && !bits.is_null() {
                let bgra = std::slice::from_raw_parts(bits.cast::<u8>(), len);
                bgra.chunks_exact(4).flat_map(|p| [p[2], p[1], p[0], 255]).collect()
            } else {
                Vec::new()
            };
            SelectObject(dc, old);
            let _ = DeleteObject(bitmap.into());
            let _ = DeleteDC(dc);
            ReleaseDC(None, screen);
            if rgba.is_empty() {
                return Err("Windows could not draw a picture of that window.".into());
            }
            Ok(Shot { left: rect.left, top: rect.top, width: width as u32, height: height as u32, rgba, own_scale: own_scale(handle) })
        }
    }

    pub fn focus(window: u64) -> Result<(), String> {
        let handle = hwnd(window);
        // SAFETY: plain Win32 calls; a handle that is no longer a window is refused first.
        unsafe {
            if !IsWindow(Some(handle)).as_bool() {
                return Err("That window has closed. Use computer.windows to see what is open now.".into());
            }
            if IsIconic(handle).as_bool() {
                let _ = ShowWindow(handle, SW_RESTORE);
            }
        }
        if !bring_forward(handle) {
            return Err("Windows did not let Mobius bring that window forward. The person can click it.".into());
        }
        Ok(())
    }

    /// Brings a window to the front, also when Mobius itself is not in front. Windows lets only the program in front (or
    /// the one that had the last input) move another forward, so when the plain call is refused this joins the input
    /// of the program in front for a moment, and failing that sends one empty mouse move of its own (no motion, no
    /// click) so that Mobius had the last input, and asks again. Its own moves are marked injected, so the take-over
    /// watch in computer_act.rs never reads them as the person.
    pub(crate) fn bring_forward(handle: HWND) -> bool {
        // SAFETY: plain Win32 calls on a window handle; a thread input that was joined is always let go again.
        unsafe {
            if SetForegroundWindow(handle).as_bool() || GetForegroundWindow() == handle {
                return true;
            }
            let front = GetForegroundWindow();
            let front_thread = if front.0.is_null() { 0 } else { GetWindowThreadProcessId(front, None) };
            let own = GetCurrentThreadId();
            if front_thread != 0 && front_thread != own && AttachThreadInput(own, front_thread, true).as_bool() {
                let _ = BringWindowToTop(handle);
                let done = SetForegroundWindow(handle).as_bool();
                let _ = AttachThreadInput(own, front_thread, false);
                if done || GetForegroundWindow() == handle {
                    return true;
                }
            }
            let still = INPUT {
                r#type: INPUT_MOUSE,
                Anonymous: INPUT_0 { mi: MOUSEINPUT { dx: 0, dy: 0, mouseData: 0, dwFlags: MOUSEEVENTF_MOVE, time: 0, dwExtraInfo: crate::computer_keys::mark(0) } },
            };
            SendInput(&[still], std::mem::size_of::<INPUT>() as i32);
            SetForegroundWindow(handle).as_bool() || GetForegroundWindow() == handle
        }
    }

    pub fn open(app: &str) -> Result<(), String> {
        let app = app.trim();
        if app.is_empty() || app.contains(['\\', '/', ':', '"', '<', '>', '|', '*', '?']) {
            return Err("Name the program (\"notepad\", \"excel\"), not a path.".into());
        }
        // ShellExecute finds a program by name through App Paths and the search path, as Run (Win+R) does.
        // SAFETY: the strings live for the call.
        let done = unsafe { ShellExecuteW(None, w!("open"), &HSTRING::from(app), None, None, SW_SHOWNORMAL) };
        if done.0 as isize <= 32 {
            return Err(format!("Windows could not find a program called \"{app}\". Try its file name, such as \"winword\" for Word."));
        }
        Ok(())
    }

    pub(crate) fn automation() -> Result<IUIAutomation, String> {
        // SAFETY: COM is started on this thread for UI Automation; a thread already started in another mode still
        // works for these calls, so that answer is not an error.
        unsafe {
            let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
            CoCreateInstance(&CUIAutomation, None, CLSCTX_INPROC_SERVER).map_err(|_| "Windows' UI Automation is not available.".to_owned())
        }
    }

    /// The control's kind in plain words.
    #[allow(non_upper_case_globals)] // Windows' own names for the kinds.
    pub(crate) fn role(kind: UIA_CONTROLTYPE_ID) -> &'static str {
        match kind {
            UIA_ButtonControlTypeId => "button",
            UIA_CalendarControlTypeId => "calendar",
            UIA_CheckBoxControlTypeId => "check box",
            UIA_ComboBoxControlTypeId => "combo box",
            UIA_EditControlTypeId => "edit",
            UIA_HyperlinkControlTypeId => "link",
            UIA_ImageControlTypeId => "image",
            UIA_ListItemControlTypeId => "list item",
            UIA_ListControlTypeId => "list",
            UIA_MenuControlTypeId => "menu",
            UIA_MenuBarControlTypeId => "menu bar",
            UIA_MenuItemControlTypeId => "menu item",
            UIA_ProgressBarControlTypeId => "progress bar",
            UIA_RadioButtonControlTypeId => "radio button",
            UIA_ScrollBarControlTypeId => "scroll bar",
            UIA_SliderControlTypeId => "slider",
            UIA_SpinnerControlTypeId => "spinner",
            UIA_StatusBarControlTypeId => "status bar",
            UIA_TabControlTypeId => "tabs",
            UIA_TabItemControlTypeId => "tab",
            UIA_TextControlTypeId => "text",
            UIA_ToolBarControlTypeId => "toolbar",
            UIA_ToolTipControlTypeId => "tooltip",
            UIA_TreeControlTypeId => "tree",
            UIA_TreeItemControlTypeId => "tree item",
            UIA_GroupControlTypeId => "group",
            UIA_ThumbControlTypeId => "thumb",
            UIA_DataGridControlTypeId => "grid",
            UIA_DataItemControlTypeId => "row",
            UIA_DocumentControlTypeId => "document",
            UIA_SplitButtonControlTypeId => "split button",
            UIA_WindowControlTypeId => "window",
            UIA_PaneControlTypeId => "pane",
            UIA_HeaderControlTypeId => "header",
            UIA_HeaderItemControlTypeId => "header item",
            UIA_TableControlTypeId => "table",
            UIA_TitleBarControlTypeId => "title bar",
            UIA_SeparatorControlTypeId => "separator",
            _ => "control",
        }
    }

    pub(crate) fn cache_request(automation: &IUIAutomation) -> windows::core::Result<IUIAutomationCacheRequest> {
        // SAFETY: COM calls on objects this function owns.
        unsafe {
            let cache = automation.CreateCacheRequest()?;
            for property in [UIA_NamePropertyId, UIA_ControlTypePropertyId, UIA_BoundingRectanglePropertyId, UIA_IsEnabledPropertyId, UIA_HasKeyboardFocusPropertyId, UIA_IsPasswordPropertyId, UIA_IsOffscreenPropertyId, UIA_NativeWindowHandlePropertyId] {
                cache.AddProperty(property)?;
            }
            Ok(cache)
        }
    }

    /// Whether an element is another program's window. A drop-down's list is a window of the desktop, so going on from
    /// it to what comes next led to every other window there: Mobius's own was in a form's outline on the PC. What
    /// another program shows inside this window (a Store app in its frame) is not on the desktop itself, and is read.
    pub(crate) fn elsewhere(element: &IUIAutomationElement, pid: u32) -> bool {
        // SAFETY: a cached property of a live element, and plain queries on a window handle.
        unsafe {
            let Ok(handle) = element.CachedNativeWindowHandle() else { return false };
            if handle.is_invalid() || GetAncestor(handle, GA_PARENT) != GetDesktopWindow() {
                return false;
            }
            let mut own = 0u32;
            GetWindowThreadProcessId(handle, Some(&mut own));
            own != 0 && own != pid
        }
    }

    pub(crate) fn control_of(element: &IUIAutomationElement, depth: u16) -> Option<Control> {
        // SAFETY: COM calls on a live element; the properties read were cached with it.
        unsafe {
            if element.CachedIsOffscreen().is_ok_and(|o| o.as_bool()) {
                return None;
            }
        }
        Some(described(element, depth))
    }

    /// An element as a control, whether or not Windows says it is in view.
    pub(crate) fn described(element: &IUIAutomationElement, depth: u16) -> Control {
        // SAFETY: COM calls on a live element; the properties read were cached with it.
        unsafe {
            let password = element.CachedIsPassword().is_ok_and(|p| p.as_bool());
            let kind = element.CachedControlType().unwrap_or_default();
            let RECT { left, top, right, bottom } = element.CachedBoundingRectangle().unwrap_or_default();
            // The value is read live and only for a control that is not a password field.
            let value = if password {
                None
            } else if kind == UIA_CheckBoxControlTypeId {
                let state = element.GetCurrentPatternAs::<IUIAutomationTogglePattern>(UIA_TogglePatternId).and_then(|pattern| pattern.CurrentToggleState());
                state.ok().map(|on| if on == ToggleState_On { TICKED } else if on == ToggleState_Off { NOT_TICKED } else { "partly ticked" }.to_owned())
            } else {
                element
                    .GetCurrentPatternAs::<IUIAutomationValuePattern>(UIA_ValuePatternId)
                    .ok()
                    .and_then(|pattern| pattern.CurrentValue().ok())
                    .map(|v: BSTR| v.to_string())
            };
            Control {
                depth,
                role: role(kind).to_owned(),
                name: element.CachedName().map(|n| n.to_string()).unwrap_or_default(),
                value,
                bounds: (left, top, right - left, bottom - top),
                enabled: element.CachedIsEnabled().is_ok_and(|e| e.as_bool()),
                focused: element.CachedHasKeyboardFocus().is_ok_and(|f| f.as_bool()),
                password,
            }
        }
    }

    /// How long a browser gets to tell Windows what is on its page: it starts doing so only once asked.
    const PAGE_WAIT: std::time::Duration = std::time::Duration::from_secs(2);

    /// Every field a password could be typed in, in the window and what it has open. Windows itself looks for them in
    /// the whole tree, so neither the outline's limit nor its depth leaves one out.
    pub fn fields(window: u64) -> Result<Vec<Control>, String> {
        use windows::Win32::System::Variant::VARIANT;
        let handle = hwnd(window);
        let failed = |_| "Windows could not read that window.".to_owned();
        let automation = automation()?;
        let mut out = Vec::new();
        // SAFETY: COM calls on objects owned here, and plain queries on a window handle.
        unsafe {
            let cache = cache_request(&automation).map_err(failed)?;
            cache.SetTreeFilter(&automation.RawViewCondition().map_err(failed)?).map_err(failed)?;
            let mut any = vec![Some(automation.CreatePropertyCondition(UIA_IsPasswordPropertyId, &VARIANT::from(true)).map_err(failed)?)];
            for kind in [UIA_EditControlTypeId, UIA_ComboBoxControlTypeId, UIA_DocumentControlTypeId] {
                any.push(Some(automation.CreatePropertyCondition(UIA_ControlTypePropertyId, &VARIANT::from(kind.0)).map_err(failed)?));
            }
            let any = automation.CreateOrConditionFromNativeArray(&any).map_err(failed)?;
            let walker = automation.RawViewWalker().map_err(failed)?;
            for part in with_menus(handle) {
                let browser = part == handle && by_chromium(part);
                let started = std::time::Instant::now();
                loop {
                    let root = match automation.ElementFromHandleBuildCache(part, &cache) {
                        Ok(root) => root,
                        // A menu that closed meanwhile shows nothing.
                        Err(_) if part != handle && !IsWindowVisible(part).as_bool() => break,
                        Err(e) => return Err(failed(e)),
                    };
                    let found = root.FindAllBuildCache(TreeScope_Subtree, &any, &cache).map_err(failed)?;
                    let mut page = false;
                    let mut here = Vec::new();
                    for i in 0..found.Length().map_err(failed)? {
                        let element = found.GetElement(i).map_err(failed)?;
                        let control = described(&element, 0);
                        if control.role == "document" {
                            page = true;
                            // One with something in it is a page, not a field.
                            if !control.password && walker.GetFirstChildElement(&element).is_ok() {
                                continue;
                            }
                        }
                        here.push(control);
                    }
                    if !browser || page {
                        out.extend(here);
                        break;
                    }
                    if started.elapsed() >= PAGE_WAIT {
                        return Err("The page in it has not told Windows what it shows.".into());
                    }
                    std::thread::sleep(std::time::Duration::from_millis(100));
                }
            }
        }
        Ok(out)
    }

    /// The window and what it has open on top of it, in the order read: its menus (a Win32 context menu is a window of
    /// its own, class `#32768`, owned by no one) and the windows it owns (a drop-down, a dialog). They are left out
    /// of computer.windows, so reading or acting on the window reaches them through it.
    pub(crate) fn with_menus(handle: HWND) -> Vec<HWND> {
        let mut all: Vec<HWND> = Vec::new();
        // SAFETY: `collect` only pushes handles into `all`, which outlives the call; the rest are plain queries.
        unsafe {
            let _ = EnumWindows(Some(collect), LPARAM(&mut all as *mut Vec<HWND> as isize));
            let mut pid = 0u32;
            GetWindowThreadProcessId(handle, Some(&mut pid));
            let mut out = vec![handle];
            for other in all {
                if other == handle || !IsWindowVisible(other).as_bool() {
                    continue;
                }
                let mut owner_pid = 0u32;
                GetWindowThreadProcessId(other, Some(&mut owner_pid));
                if owner_pid != pid {
                    continue;
                }
                let owned = GetWindow(other, GW_OWNER).is_ok_and(|owner| owner == handle);
                let mut class = [0u16; 16];
                let length = GetClassNameW(other, &mut class);
                let menu = String::from_utf16_lossy(&class[..length.max(0) as usize]) == "#32768";
                if owned || menu {
                    out.push(other);
                }
            }
            out
        }
    }

    pub fn read(window: u64, limit: usize) -> Result<Vec<Control>, String> {
        let handle = hwnd(window);
        // SAFETY: a plain query.
        if !unsafe { IsWindow(Some(handle)) }.as_bool() {
            return Err("That window has closed. Use computer.windows to see what is open now.".into());
        }
        let automation = automation()?;
        let failed = |_| "Windows could not read that window.".to_owned();
        let cache = cache_request(&automation).map_err(failed)?;
        // SAFETY: COM calls on objects owned here; the walk stops at `limit` controls and MAX_DEPTH levels.
        unsafe {
            let walker = automation.ControlViewWalker().map_err(failed)?;
            let root = automation.ElementFromHandleBuildCache(handle, &cache).map_err(failed)?;
            let mut pid = 0u32;
            GetWindowThreadProcessId(handle, Some(&mut pid));
            let mut out = Vec::new();
            // Depth-first, in the order a person would read the window, then each menu or window it has open.
            let mut stack: Vec<(IUIAutomationElement, u16)> = with_menus(handle).into_iter().skip(1).rev().filter_map(|menu| automation.ElementFromHandleBuildCache(menu, &cache).ok().map(|e| (e, 0))).collect();
            stack.push((root, 0));
            while let Some((element, depth)) = stack.pop() {
                if out.len() >= limit {
                    break;
                }
                if let Some(control) = control_of(&element, depth) {
                    out.push(control);
                }
                if depth >= MAX_DEPTH {
                    continue;
                }
                let mut children = Vec::new();
                let mut child = walker.GetFirstChildElementBuildCache(&element, &cache).ok();
                while let Some(c) = child {
                    if children.len() + out.len() >= limit {
                        break;
                    }
                    child = walker.GetNextSiblingElementBuildCache(&c, &cache).ok();
                    if !elsewhere(&c, pid) {
                        children.push((c, depth + 1));
                    }
                }
                stack.extend(children.into_iter().rev());
            }
            Ok(out)
        }
    }
}
