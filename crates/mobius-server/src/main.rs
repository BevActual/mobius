//! `mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10]`
//!
//! The invite code can also come from `MOBIUS_SERVER_INVITE`. Put it behind a reverse proxy (Caddy, nginx) for HTTPS:
//! Mobius sends plain HTTP only to this computer and the local network.

use std::path::PathBuf;
use std::process::ExitCode;

use mobius_server::store::Store;
use mobius_server::{Config, serve};

const USAGE: &str = "mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10]";

fn main() -> ExitCode {
    let mut data: Option<PathBuf> = None;
    let mut listen = "127.0.0.1:7480".to_string();
    let mut invite = std::env::var("MOBIUS_SERVER_INVITE").ok().filter(|s| !s.is_empty());
    let mut open = false;
    let mut quota_gb: u64 = 10;
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data" => data = args.next().map(PathBuf::from),
            "--listen" => listen = args.next().unwrap_or_default(),
            "--invite" => invite = args.next(),
            "--open" => open = true,
            "--quota-gb" => quota_gb = args.next().and_then(|s| s.parse().ok()).unwrap_or(0),
            "--help" | "-h" => {
                println!("{USAGE}");
                return ExitCode::SUCCESS;
            }
            other => {
                eprintln!("Unknown option {other}\n{USAGE}");
                return ExitCode::from(2);
            }
        }
    }
    let Some(data) = data else {
        eprintln!("{USAGE}");
        return ExitCode::from(2);
    };
    if invite.is_none() && !open {
        eprintln!("Give an invite code (--invite or MOBIUS_SERVER_INVITE), or --open to let anyone who can reach this server make a vault.");
        return ExitCode::from(2);
    }
    if quota_gb == 0 {
        eprintln!("--quota-gb takes a whole number of gigabytes.");
        return ExitCode::from(2);
    }
    if let Err(e) = std::fs::create_dir_all(&data) {
        eprintln!("Could not make {}: {e}", data.display());
        return ExitCode::FAILURE;
    }
    let store = match Store::open(&data.join("mobius-server.sqlite"), quota_gb * 1024 * 1024 * 1024) {
        Ok(s) => s,
        Err(e) => {
            eprintln!("Could not open the server's database: {e:?}");
            return ExitCode::FAILURE;
        }
    };
    let rt = match tokio::runtime::Runtime::new() {
        Ok(rt) => rt,
        Err(e) => {
            eprintln!("{e}");
            return ExitCode::FAILURE;
        }
    };
    let result = rt.block_on(async {
        let listener = tokio::net::TcpListener::bind(&listen).await?;
        println!("Mobius server on {}", listener.local_addr()?);
        serve(listener, store, Config { invite: if open { None } else { invite } }).await
    });
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
