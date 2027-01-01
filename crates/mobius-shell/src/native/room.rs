//! Linux: the room in a window that its web views share.
//!
//! A plain `GtkFixed` asks for as much room as what lies in it, which would grow the window with its page and keep it
//! from shrinking. This one asks for none, tells the pages that fill the window how much there is, and has a window of
//! its own, so nothing is drawn or pressed past its edges.
use std::cell::RefCell;

use gtk::glib;
use gtk::prelude::*;
use gtk::subclass::prelude::*;

/// What is told the room there is, in logical pixels.
type Told = Box<dyn Fn(i32, i32)>;

mod inside {
    use super::*;

    #[derive(Default)]
    pub struct Room {
        pub told: RefCell<Option<Told>>,
    }

    #[glib::object_subclass]
    impl ObjectSubclass for Room {
        const NAME: &'static str = "MobiusRoom";
        type Type = super::Room;
        type ParentType = gtk::Fixed;
    }

    impl ObjectImpl for Room {
        fn constructed(&self) {
            self.parent_constructed();
            self.obj().set_has_window(true);
        }
    }

    impl WidgetImpl for Room {
        fn preferred_width(&self) -> (i32, i32) {
            (0, 0)
        }
        fn preferred_height(&self) -> (i32, i32) {
            (0, 0)
        }
        // The pages get their size before they are laid out, so they have it in the same pass. One not laid out yet is
        // given a single pixel.
        fn size_allocate(&self, given: &gtk::Allocation) {
            if given.width() > 1
                && given.height() > 1
                && let Some(told) = &*self.told.borrow()
            {
                told(given.width(), given.height());
            }
            self.parent_size_allocate(given);
        }
    }

    impl ContainerImpl for Room {}
    impl FixedImpl for Room {}
}

glib::wrapper! {
    pub struct Room(ObjectSubclass<inside::Room>) @extends gtk::Fixed, gtk::Container, gtk::Widget;
}

impl Room {
    pub fn new(told: impl Fn(i32, i32) + 'static) -> Room {
        let room: Room = glib::Object::new();
        *room.imp().told.borrow_mut() = Some(Box::new(told));
        room
    }
}
