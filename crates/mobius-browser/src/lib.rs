//! `mobius-browser`: the browser as an application. Tabs, addresses, downloads, find, and the tools the agent uses on
//! pages; its settings, blocking, what pages ask, and bringing things over from other browsers. It talks to a web engine only through the `Engine` trait, so the engine (the system web view or Chromium) can be replaced without touching anything else.
#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used, clippy::panic))]
pub mod ad_block;
pub mod ad_hide;
pub mod address;
pub mod browser_import;
pub mod browser_settings;
pub mod browser_sync;
pub mod deps;
pub mod download_names;
pub mod downloads;
pub mod engine;
pub mod extensions;
pub mod favicon;
pub mod find;
pub mod glance;
pub mod net_rules;
pub mod page_actions;
pub mod page_asks;
pub mod page_menus;
pub mod pages;
pub mod rest;
pub mod session;
pub mod site_permissions;
pub mod tabs;
pub mod tools;
