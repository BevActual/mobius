//! Two devices syncing Docs and Notes through a real server over HTTP.

use std::fs;

use mobius_server::store::Store;
use mobius_server::{Config, router};
use mobius_sync::key::VaultKey;
use mobius_sync::remote::{HttpRemote, Remote};
use mobius_sync::round::{Device, RoundOptions};

fn start(invite: Option<&str>) -> String {
    let (tx, rx) = std::sync::mpsc::channel();
    let invite = invite.map(str::to_string);
    std::thread::spawn(move || {
        let rt = tokio::runtime::Runtime::new().unwrap();
        rt.block_on(async move {
            let l = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
            tx.send(l.local_addr().unwrap().port()).unwrap();
            axum::serve(l, router(Store::in_memory(1 << 30).unwrap(), Config { invite })).await.unwrap();
        });
    });
    format!("http://127.0.0.1:{}", rx.recv().unwrap())
}

fn remote(base: &str, k: &VaultKey) -> HttpRemote {
    HttpRemote::new(base, &k.vault_id(), &k.token()).unwrap()
}

#[test]
fn two_devices_sync_through_the_server_and_strangers_are_kept_out() {
    let base = start(Some("let-me-in"));
    let k = VaultKey::generate().unwrap();
    let (wa, sa, wb, sb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let mut a = Device::open(wa.path(), sa.path(), k.clone()).unwrap();
    // A second device has only the recovery key.
    let mut b = Device::open(wb.path(), sb.path(), VaultKey::from_recovery(&k.recovery()).unwrap()).unwrap();
    let ra = remote(&base, &k);

    fs::create_dir_all(wa.path().join("docs")).unwrap();
    fs::write(wa.path().join("docs/Plan.md"), "# Plan\n\nOne.\n\nTwo.\n").unwrap();
    // No invite: no vault.
    let err = a.round(&ra, &RoundOptions::default()).unwrap_err();
    assert!(err.contains("invite"), "{err}");
    let mut a = Device::open(wa.path(), sa.path(), k.clone()).unwrap();
    a.round(&ra, &RoundOptions { invite: Some("let-me-in"), ..RoundOptions::default() }).unwrap();
    b.round(&remote(&base, &k), &RoundOptions::default()).unwrap();
    assert_eq!(fs::read_to_string(wb.path().join("docs/Plan.md")).unwrap(), "# Plan\n\nOne.\n\nTwo.\n");

    fs::write(wa.path().join("docs/Plan.md"), "# Plan\n\nOne, done.\n\nTwo.\n").unwrap();
    fs::write(wb.path().join("docs/Plan.md"), "# Plan\n\nOne.\n\nTwo, too.\n").unwrap();
    a.round(&ra, &RoundOptions::default()).unwrap();
    b.round(&remote(&base, &k), &RoundOptions::default()).unwrap();
    a.round(&ra, &RoundOptions::default()).unwrap();
    for w in [&wa, &wb] {
        assert_eq!(fs::read_to_string(w.path().join("docs/Plan.md")).unwrap(), "# Plan\n\nOne, done.\n\nTwo, too.\n");
    }

    // Someone with another key, even with the invite, can't read or write this vault.
    let stranger = VaultKey::generate().unwrap();
    let wrong_token = HttpRemote::new(&base, &k.vault_id(), &stranger.token()).unwrap();
    assert!(wrong_token.changes(0).unwrap_err().contains("didn't accept"));
    assert!(wrong_token.join(Some("let-me-in")).is_err());
    assert!(wrong_token.push(&k.index_id(), &[vec![1, 2, 3]]).is_err());
}

#[test]
fn an_open_server_needs_no_invite_and_rejects_bad_ids() {
    let base = start(None);
    let k = VaultKey::generate().unwrap();
    let r = remote(&base, &k);
    r.join(None).unwrap();
    assert!(r.changes(0).unwrap().changes.is_empty());
    assert!(r.push("not-an-id", &[vec![1]]).unwrap_err().contains("id"));
    let seqs = r.push(&k.index_id(), &[vec![1], vec![2]]).unwrap();
    assert_eq!(seqs, vec![1, 2]);
    assert_eq!(r.snapshot(&k.index_id(), 2, &[3]).unwrap(), 3);
    assert_eq!(r.changes(0).unwrap().changes.len(), 1);
}
