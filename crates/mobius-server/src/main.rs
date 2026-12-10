//! `mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10]
//!  [--tls-cert fullchain.pem --tls-key privkey.pem]`
//!
//! The invite code can also come from `MOBIUS_SERVER_INVITE`. Mobius sends plain HTTP only to this computer and the
//! local network, so anywhere else give the server a certificate (`--tls-cert`, `--tls-key`, read again when renewed)
//! or put it behind a reverse proxy (Caddy, nginx).

use std::path::PathBuf;
use std::process::ExitCode;

use mobius_server::store::Store;
use mobius_server::tls::{Certs, listen as tls_listen};
use mobius_server::{Config, serve};

const USAGE: &str = "mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10] [--tls-cert <fullchain.pem> --tls-key <privkey.pem>]";

fn main() -> ExitCode {
    let mut data: Option<PathBuf> = None;
    let mut listen = "127.0.0.1:7480".to_string();
    let mut invite = std::env::var("MOBIUS_SERVER_INVITE").ok().filter(|s| !s.is_empty());
    let mut open = false;
    let mut quota_gb: u64 = 10;
    let (mut tls_cert, mut tls_key): (Option<PathBuf>, Option<PathBuf>) = (None, None);
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data" => data = args.next().map(PathBuf::from),
            "--listen" => listen = args.next().unwrap_or_default(),
            "--invite" => invite = args.next(),
            "--open" => open = true,
            "--tls-cert" => tls_cert = args.next().map(PathBuf::from),
            "--tls-key" => tls_key = args.next().map(PathBuf::from),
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
    let certs = match (tls_cert, tls_key) {
        (None, None) => None,
        (Some(cert), Some(key)) => match Certs::load(&cert, &key) {
            Ok(c) => Some(c),
            Err(e) => {
                eprintln!("Could not use that certificate: {e}");
                return ExitCode::FAILURE;
            }
        },
        _ => {
            eprintln!("--tls-cert and --tls-key go together: the certificate (with its chain) and its private key.");
            return ExitCode::from(2);
        }
    };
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
        let at = listener.local_addr()?;
        let config = Config { invite: if open { None } else { invite } };
        match certs {
            Some(c) => {
                println!("Mobius server on https://{at}");
                serve(tls_listen(listener, c)?, store, config).await
            }
            None => {
                println!("Mobius server on http://{at}");
                serve(listener, store, config).await
            }
        }
    });
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
