//! Built-in HTTPS (docs/developers/mobius-server.md, "HTTPS"): the server reads a certificate and its key from PEM
//! files, such as the ones certbot or acme.sh keep renewed, and reads them again when they change, so a renewed
//! certificate is used without a restart.

use std::io;
use std::net::SocketAddr;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};
use std::time::{Duration, Instant, SystemTime};

use rustls::crypto::CryptoProvider;
use rustls::pki_types::pem::PemObject;
use rustls::pki_types::{CertificateDer, PrivateKeyDer};
use rustls::server::{ClientHello, ResolvesServerCert};
use rustls::sign::CertifiedKey;
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::TlsAcceptor;
use tokio_rustls::server::TlsStream;

/// How often the files are looked at for a renewed certificate.
const LOOK_EVERY: Duration = Duration::from_secs(60);
/// A connection that hasn't finished its TLS handshake by then is dropped.
const HANDSHAKE: Duration = Duration::from_secs(10);

fn provider() -> Arc<CryptoProvider> {
    Arc::new(rustls::crypto::ring::default_provider())
}

/// The certificate in use, and the files it came from.
pub struct Certs {
    cert: PathBuf,
    key: PathBuf,
    /// The certificate, the files' newest change time when it was read, and when they were last looked at.
    now: Mutex<(Arc<CertifiedKey>, Option<SystemTime>, Instant)>,
}

impl std::fmt::Debug for Certs {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "Certs({})", self.cert.display())
    }
}

fn changed_at(cert: &Path, key: &Path) -> Option<SystemTime> {
    let a = std::fs::metadata(cert).and_then(|m| m.modified()).ok()?;
    let b = std::fs::metadata(key).and_then(|m| m.modified()).ok()?;
    Some(a.max(b))
}

fn read(cert: &Path, key: &Path) -> io::Result<Arc<CertifiedKey>> {
    let bad = |what: &str, e: &dyn std::fmt::Display| io::Error::new(io::ErrorKind::InvalidData, format!("{what}: {e}"));
    let chain = CertificateDer::pem_file_iter(cert)
        .map_err(|e| bad(&format!("could not read the certificate {}", cert.display()), &e))?
        .collect::<Result<Vec<_>, _>>()
        .map_err(|e| bad(&format!("{} isn't a PEM certificate", cert.display()), &e))?;
    if chain.is_empty() {
        return Err(bad(&format!("{} has no certificate in it", cert.display()), &"empty"));
    }
    let key_der = PrivateKeyDer::from_pem_file(key).map_err(|e| bad(&format!("could not read the private key {}", key.display()), &e))?;
    let signing = provider().key_provider.load_private_key(key_der).map_err(|e| bad(&format!("{} isn't a key Mobius can use", key.display()), &e))?;
    let certified = CertifiedKey::new(chain, signing);
    certified.keys_match().map_err(|e| bad("the certificate and the key don't belong together", &e))?;
    Ok(Arc::new(certified))
}

impl Certs {
    /// Reads the certificate (with its chain) and its private key.
    pub fn load(cert: &Path, key: &Path) -> io::Result<Arc<Certs>> {
        let at = changed_at(cert, key);
        let k = read(cert, key)?;
        Ok(Arc::new(Certs { cert: cert.to_path_buf(), key: key.to_path_buf(), now: Mutex::new((k, at, Instant::now())) }))
    }

    /// The certificate to show, read again first when the files have changed. A renewal that can't be read (half
    /// written, or broken) keeps the one in use.
    pub fn current(&self) -> Arc<CertifiedKey> {
        self.current_after(LOOK_EVERY)
    }

    fn current_after(&self, every: Duration) -> Arc<CertifiedKey> {
        let mut now = self.now.lock().unwrap_or_else(PoisonError::into_inner);
        if now.2.elapsed() >= every {
            now.2 = Instant::now();
            let at = changed_at(&self.cert, &self.key);
            if at.is_some() && at != now.1 {
                match read(&self.cert, &self.key) {
                    Ok(k) => {
                        println!("mobius-server: using the renewed certificate {}", self.cert.display());
                        now.0 = k;
                        now.1 = at;
                    }
                    Err(e) => eprintln!("mobius-server: kept the certificate in use: {e}"),
                }
            }
        }
        now.0.clone()
    }
}

impl ResolvesServerCert for Certs {
    fn resolve(&self, _hello: ClientHello<'_>) -> Option<Arc<CertifiedKey>> {
        Some(self.current())
    }
}

/// Connections that have finished their TLS handshake, for `axum::serve`. Handshakes run on their own tasks, so a
/// slow or silent client never holds up the others.
pub struct TlsListener {
    ready: tokio::sync::mpsc::Receiver<(TlsStream<TcpStream>, SocketAddr)>,
    addr: SocketAddr,
}

/// Starts taking TLS connections on `tcp`. Call it inside the Tokio runtime.
pub fn listen(tcp: TcpListener, certs: Arc<Certs>) -> io::Result<TlsListener> {
    let mut config = rustls::ServerConfig::builder_with_provider(provider())
        .with_safe_default_protocol_versions()
        .map_err(|e| io::Error::other(e.to_string()))?
        .with_no_client_auth()
        .with_cert_resolver(certs);
    config.alpn_protocols = vec![b"http/1.1".to_vec()];
    let acceptor = TlsAcceptor::from(Arc::new(config));
    let addr = tcp.local_addr()?;
    let (tx, ready) = tokio::sync::mpsc::channel(64);
    tokio::spawn(async move {
        loop {
            match tcp.accept().await {
                Ok((stream, from)) => {
                    let (acceptor, tx) = (acceptor.clone(), tx.clone());
                    tokio::spawn(async move {
                        if let Ok(Ok(tls)) = tokio::time::timeout(HANDSHAKE, acceptor.accept(stream)).await {
                            let _ = tx.send((tls, from)).await;
                        }
                    });
                }
                // Out of file handles, say: wait a moment rather than spin.
                Err(_) => tokio::time::sleep(Duration::from_millis(100)).await,
            }
            if tx.is_closed() {
                return;
            }
        }
    });
    Ok(TlsListener { ready, addr })
}

impl axum::serve::Listener for TlsListener {
    type Io = TlsStream<TcpStream>;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, Self::Addr) {
        match self.ready.recv().await {
            Some(c) => c,
            None => std::future::pending().await,
        }
    }

    fn local_addr(&self) -> io::Result<Self::Addr> {
        Ok(self.addr)
    }
}

/// A throwaway self-signed certificate and key for `localhost`, as PEM: for tests.
#[cfg(test)]
pub(crate) fn test_pair() -> (String, String) {
    let c = rcgen::generate_simple_self_signed(vec!["localhost".into(), "127.0.0.1".into()]).unwrap_or_else(|e| panic!("{e}"));
    (c.cert.pem(), c.signing_key.serialize_pem())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_renewed_certificate_is_used_and_a_broken_one_is_not() {
        let dir = tempfile::tempdir().unwrap();
        let (cert, key) = (dir.path().join("cert.pem"), dir.path().join("key.pem"));
        let (a, b) = (test_pair(), test_pair());
        std::fs::write(&cert, &a.0).unwrap();
        std::fs::write(&key, &a.1).unwrap();
        let certs = Certs::load(&cert, &key).unwrap();
        let first = certs.current_after(Duration::ZERO).cert[0].clone();

        // Half-written renewal: the certificate is new but the key is still the old one's.
        std::fs::write(&cert, &b.0).unwrap();
        let later = SystemTime::now() + Duration::from_secs(5);
        std::fs::File::options().write(true).open(&cert).unwrap().set_modified(later).unwrap();
        assert_eq!(certs.current_after(Duration::ZERO).cert[0], first, "a mismatched pair keeps the one in use");

        std::fs::write(&key, &b.1).unwrap();
        std::fs::File::options().write(true).open(&key).unwrap().set_modified(later + Duration::from_secs(5)).unwrap();
        assert_ne!(certs.current_after(Duration::ZERO).cert[0], first, "the renewed pair is used");
    }

    #[test]
    fn a_key_that_isnt_the_certificates_is_refused() {
        let dir = tempfile::tempdir().unwrap();
        let (a, b) = (test_pair(), test_pair());
        std::fs::write(dir.path().join("a.pem"), &a.0).unwrap();
        std::fs::write(dir.path().join("b.key"), &b.1).unwrap();
        let e = Certs::load(&dir.path().join("a.pem"), &dir.path().join("b.key")).unwrap_err();
        assert!(e.to_string().contains("don't belong together"), "{e}");
    }
}
