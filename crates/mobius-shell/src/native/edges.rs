//! Linux: a window without the system's frame is made larger and smaller at its edges, as any other. Its pages reach the
//! very edge, so the last few pixels are taken from them. On Windows `tao` does this itself, and macOS keeps its frame.
use gtk::gdk::{self, WindowEdge};
use gtk::glib::Propagation;
use gtk::prelude::*;

/// How far in from an edge the window can be taken hold of, and from a corner, in logical pixels.
const EDGE: f64 = 4.0;
const CORNER: f64 = 12.0;

/// Which edge or corner lies under a point of a window this large.
fn under(x: f64, y: f64, width: f64, height: f64) -> Option<WindowEdge> {
    let (left, right, top, bottom) = (x, width - x, y, height - y);
    if [left, right, top, bottom].iter().all(|d| *d > EDGE) || [left, right, top, bottom].iter().any(|d| *d < 0.0) {
        return None;
    }
    let near = |d: f64| d <= CORNER;
    Some(match (near(left), near(right), near(top), near(bottom)) {
        (true, _, true, _) => WindowEdge::NorthWest,
        (_, true, true, _) => WindowEdge::NorthEast,
        (true, _, _, true) => WindowEdge::SouthWest,
        (_, true, _, true) => WindowEdge::SouthEast,
        (true, ..) => WindowEdge::West,
        (_, true, ..) => WindowEdge::East,
        (_, _, true, _) => WindowEdge::North,
        _ => WindowEdge::South,
    })
}

fn cursor(edge: WindowEdge) -> &'static str {
    match edge {
        WindowEdge::NorthWest => "nw-resize",
        WindowEdge::North => "n-resize",
        WindowEdge::NorthEast => "ne-resize",
        WindowEdge::West => "w-resize",
        WindowEdge::East => "e-resize",
        WindowEdge::SouthWest => "sw-resize",
        WindowEdge::South => "s-resize",
        _ => "se-resize",
    }
}

/// The edge under a point of the screen, if `page`'s window can be made larger there now.
fn edge(page: &impl IsA<gtk::Widget>, root: (f64, f64)) -> Option<(gtk::Window, WindowEdge)> {
    let window = page.toplevel()?.downcast::<gtk::Window>().ok()?;
    let full = window.window().is_some_and(|w| w.state().contains(gdk::WindowState::FULLSCREEN));
    if window.is_decorated() || !window.is_resizable() || window.is_maximized() || full {
        return None;
    }
    let (_, left, top) = window.window()?.origin();
    let found = under(root.0 - f64::from(left), root.1 - f64::from(top), f64::from(window.allocated_width()), f64::from(window.allocated_height()))?;
    Some((window, found))
}

/// Lets the window be taken by its edges where `page` lies over them.
pub fn hold(page: &impl IsA<gtk::Widget>) {
    let shown = std::cell::Cell::new(None);
    page.connect_motion_notify_event(move |page, event| {
        let now = if event.state().contains(gdk::ModifierType::BUTTON1_MASK) { None } else { edge(page, event.root()).map(|(_, e)| e) };
        if now != shown.get() {
            shown.set(now);
            if let Some(window) = page.window() {
                window.set_cursor(now.and_then(|e| gdk::Cursor::from_name(&window.display(), cursor(e))).as_ref());
            }
        }
        if now.is_some() { Propagation::Stop } else { Propagation::Proceed }
    });
    page.connect_button_press_event(|page, event| {
        if event.button() != 1 {
            return Propagation::Proceed;
        }
        let Some((window, edge)) = edge(page, event.root()) else { return Propagation::Proceed };
        if event.event_type() == gdk::EventType::ButtonPress {
            let (x, y) = event.root();
            window.begin_resize_drag(edge, 1, x as i32, y as i32, event.time());
        }
        Propagation::Stop
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_last_pixels_belong_to_the_window() {
        assert_eq!(under(100.0, 100.0, 800.0, 600.0), None);
        assert_eq!(under(5.0, 5.0, 800.0, 600.0), None);
        assert_eq!(under(2.0, 300.0, 800.0, 600.0), Some(WindowEdge::West));
        assert_eq!(under(798.0, 300.0, 800.0, 600.0), Some(WindowEdge::East));
        assert_eq!(under(400.0, 1.0, 800.0, 600.0), Some(WindowEdge::North));
        assert_eq!(under(400.0, 599.0, 800.0, 600.0), Some(WindowEdge::South));
        // Near a corner both ways count, though only one edge is right under the pointer.
        assert_eq!(under(10.0, 1.0, 800.0, 600.0), Some(WindowEdge::NorthWest));
        assert_eq!(under(799.0, 590.0, 800.0, 600.0), Some(WindowEdge::SouthEast));
        assert_eq!(under(-3.0, 300.0, 800.0, 600.0), None);
    }
}
