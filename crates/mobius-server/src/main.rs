//! `mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10]
//!  [--tls-cert fullchain.pem --tls-key privkey.pem] [--chat http://127.0.0.1:6167 --chat-token <file>]
//!  [--livekit wss://calls.example.com --livekit-key <key> --livekit-secret <file>]
//!  [--chat-built-in [--chat-name chat.example.com] [--tuwunel <file>]]
//!  [--calls-built-in [--calls-ports 7881,7882] [--calls-ip <address>] [--livekit-server <file>]]`
//!
//! `--calls-built-in` turns on calls with a LiveKit server this server runs itself: its signalling goes through this
//! server's address (`/livekit`), and its media through the TCP and UDP ports `--calls-ports` names, which need to be
//! open in the firewall. `--calls-ip` is the address people reach this computer at, when LiveKit can't find it.
//! `--livekit-server` is a LiveKit program to use instead of the pinned download.
//!
//! `--chat-built-in` turns on team chat with a homeserver this server runs itself (docs/design/own-chat-and-calls.md):
//! no other program to set up. `--chat-name` is the chat's server name (kept from the first start), `--tuwunel` a
//! Tuwunel program to use instead of the pinned download.
//!
//! `--chat` turns on team chat: the address of the Matrix homeserver (Tuwunel) beside this server, and the file holding
//! its registration token (docs/design/mobius-team-chat.md). `--livekit` turns on calls: the LiveKit server's address
//! as devices reach it, its API key, and the file holding its API secret.
//!
//! The invite code can also come from `MOBIUS_SERVER_INVITE`. Mobius sends plain HTTP only to this computer and the
//! local network, so anywhere else give the server a certificate (`--tls-cert`, `--tls-key`, read again when renewed)
//! or put it behind a reverse proxy (Caddy, nginx).

use std::path::PathBuf;
use std::process::ExitCode;

use mobius_server::store::Store;
use mobius_server::tls::{Certs, listen as tls_listen};
use mobius_server::{Config, serve};

const USAGE: &str = "mobius-server --data <folder> [--listen 0.0.0.0:7480] [--invite <code> | --open] [--quota-gb 10] [--tls-cert <fullchain.pem> --tls-key <privkey.pem>] [--chat <homeserver url> --chat-token <file>] [--livekit <wss url> --livekit-key <key> --livekit-secret <file>] [--chat-built-in [--chat-name <host name>] [--tuwunel <file>]] [--calls-built-in [--calls-ports <tcp>,<udp>] [--calls-ip <address>] [--livekit-server <file>]]";

fn main() -> ExitCode {
    let mut data: Option<PathBuf> = None;
    let mut listen = "127.0.0.1:7480".to_string();
    let mut invite = std::env::var("MOBIUS_SERVER_INVITE").ok().filter(|s| !s.is_empty());
    let mut open = false;
    let mut quota_gb: u64 = 10;
    let (mut tls_cert, mut tls_key): (Option<PathBuf>, Option<PathBuf>) = (None, None);
    let (mut chat_url, mut chat_token): (Option<String>, Option<PathBuf>) = (None, None);
    let (mut chat_built_in, mut chat_name, mut tuwunel): (bool, Option<String>, Option<PathBuf>) = (false, None, None);
    let (mut lk_url, mut lk_key, mut lk_secret): (Option<String>, Option<String>, Option<PathBuf>) = (None, None, None);
    let (mut calls_built_in, mut calls_ports, mut calls_ip, mut livekit_server): (bool, Option<String>, Option<String>, Option<PathBuf>) = (false, None, None, None);
    let mut args = std::env::args().skip(1);
    while let Some(a) = args.next() {
        match a.as_str() {
            "--data" => data = args.next().map(PathBuf::from),
            "--listen" => listen = args.next().unwrap_or_default(),
            "--invite" => invite = args.next(),
            "--open" => open = true,
            "--tls-cert" => tls_cert = args.next().map(PathBuf::from),
            "--tls-key" => tls_key = args.next().map(PathBuf::from),
            "--chat" => chat_url = args.next(),
            "--chat-token" => chat_token = args.next().map(PathBuf::from),
            "--chat-built-in" => chat_built_in = true,
            "--chat-name" => chat_name = args.next(),
            "--tuwunel" => tuwunel = args.next().map(PathBuf::from),
            "--livekit" => lk_url = args.next(),
            "--livekit-key" => lk_key = args.next(),
            "--livekit-secret" => lk_secret = args.next().map(PathBuf::from),
            "--calls-built-in" => calls_built_in = true,
            "--calls-ports" => calls_ports = args.next(),
            "--calls-ip" => calls_ip = args.next(),
            "--livekit-server" => livekit_server = args.next().map(PathBuf::from),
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
    if chat_built_in && (chat_url.is_some() || chat_token.is_some()) {
        eprintln!("--chat-built-in runs the chat here; --chat points at one run beside the server. Use one or the other.");
        return ExitCode::from(2);
    }
    if !chat_built_in && (chat_name.is_some() || tuwunel.is_some()) {
        eprintln!("--chat-name and --tuwunel go with --chat-built-in.");
        return ExitCode::from(2);
    }
    let chat = match (chat_url, chat_token) {
        (None, None) => None,
        (Some(url), Some(file)) => match std::fs::read_to_string(&file) {
            Ok(token) if !token.trim().is_empty() && (url.starts_with("http://") || url.starts_with("https://")) => Some(mobius_server::Chat { url, token: token.trim().to_string() }),
            Ok(_) => {
                eprintln!("--chat takes the homeserver's http:// address, and --chat-token a file holding its registration token.");
                return ExitCode::from(2);
            }
            Err(e) => {
                eprintln!("Could not read {}: {e}", file.display());
                return ExitCode::FAILURE;
            }
        },
        _ => {
            eprintln!("--chat and --chat-token go together: the homeserver's address and the file with its registration token.");
            return ExitCode::from(2);
        }
    };
    if calls_built_in && (lk_url.is_some() || lk_key.is_some() || lk_secret.is_some()) {
        eprintln!("--calls-built-in runs calls here; --livekit points at a LiveKit server run beside this one. Use one or the other.");
        return ExitCode::from(2);
    }
    if !calls_built_in && (calls_ports.is_some() || calls_ip.is_some() || livekit_server.is_some()) {
        eprintln!("--calls-ports, --calls-ip and --livekit-server go with --calls-built-in.");
        return ExitCode::from(2);
    }
    let mut net = mobius_server::builtin::CallsNet { ip: calls_ip, ..Default::default() };
    if let Some(ports) = calls_ports {
        match ports.split_once(',').and_then(|(t, u)| Some((t.trim().parse::<u16>().ok()?, u.trim().parse::<u16>().ok()?))) {
            Some((tcp, udp)) if tcp != 0 && udp != 0 => (net.tcp, net.udp) = (tcp, udp),
            _ => {
                eprintln!("--calls-ports takes the TCP and UDP ports for call media, like 7881,7882.");
                return ExitCode::from(2);
            }
        }
    }
    let calls = match (lk_url, lk_key, lk_secret) {
        (None, None, None) => None,
        (Some(url), Some(key), Some(file)) => match std::fs::read_to_string(&file) {
            Ok(secret) if secret.trim().len() >= 32 && (url.starts_with("wss://") || url.starts_with("ws://")) && !key.is_empty() => Some(mobius_server::Calls::beside(url, key, secret.trim().to_string())),
            Ok(_) => {
                eprintln!("--livekit takes the LiveKit server's wss:// address, --livekit-key its API key, and --livekit-secret a file holding its API secret (32 characters or more).");
                return ExitCode::from(2);
            }
            Err(e) => {
                eprintln!("Could not read {}: {e}", file.display());
                return ExitCode::FAILURE;
            }
        },
        _ => {
            eprintln!("--livekit, --livekit-key and --livekit-secret go together.");
            return ExitCode::from(2);
        }
    };
    if let Err(e) = std::fs::create_dir_all(&data) {
        eprintln!("Could not make {}: {e}", data.display());
        return ExitCode::FAILURE;
    }
    // Kept until the server stops: dropping it stops the homeserver.
    let built_in = if chat_built_in {
        match mobius_server::builtin::BuiltIn::start(&data, tuwunel, chat_name.as_deref()) {
            Ok(b) => {
                println!("Team chat on (its homeserver runs on {})", b.url);
                Some(b)
            }
            Err(e) => {
                eprintln!("{e}");
                return ExitCode::FAILURE;
            }
        }
    } else {
        None
    };
    let chat = chat.or_else(|| built_in.as_ref().map(|b| mobius_server::Chat { url: b.url.clone(), token: b.token.clone() }));
    // Kept until the server stops too: dropping it stops LiveKit.
    let calls_here = if calls_built_in {
        match mobius_server::builtin::BuiltInCalls::start(&data, livekit_server, &net) {
            Ok(b) => {
                println!("Calls on (media on TCP {} and UDP {}; keep both open in the firewall)", net.tcp, net.udp);
                Some(b)
            }
            Err(e) => {
                eprintln!("{e}");
                return ExitCode::FAILURE;
            }
        }
    } else {
        None
    };
    let calls = calls.or_else(|| calls_here.as_ref().map(|b| mobius_server::Calls { url: String::new(), key: b.key.clone(), secret: b.secret.clone(), here: Some(b.url.clone()), tls: certs.is_some() }));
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
        let config = Config { invite: if open { None } else { invite }, chat, calls };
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
    drop(calls_here);
    drop(built_in);
    match result {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            ExitCode::FAILURE
        }
    }
}
