//! Two devices syncing Docs and Notes through a real server over HTTP.

use std::fs;

use mobius_server::store::Store;
use mobius_server::Config;
use mobius_sync::key::VaultKey;
use mobius_sync::remote::{HttpRemote, Remote};
use mobius_sync::round::{Device, RoundOptions};

fn start(invite: Option<&str>) -> String {
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: invite.map(str::to_string), ..Default::default() }).unwrap();
    format!("http://{addr}")
}

fn remote(base: &str, k: &VaultKey) -> HttpRemote {
    HttpRemote::new(base, &k.vault_id(), &k.token()).unwrap()
}

#[test]
fn more_files_than_the_server_takes_at_once_still_go_in_one_round() {
    const FILES: usize = 700;
    let k = VaultKey::generate().unwrap();
    let (w, s) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    fs::create_dir_all(w.path().join("notes")).unwrap();
    for n in 0..FILES {
        fs::write(w.path().join(format!("notes/{n}.md")), format!("{n}\n")).unwrap();
    }
    let sent = Device::open(w.path(), s.path(), k.clone()).unwrap().round(&remote(&start(None), &k), &RoundOptions::default()).unwrap().sent;
    assert!(sent >= FILES, "{sent} sent");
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

#[test]
fn a_listening_device_hears_of_a_change_at_once() {
    let base = start(None);
    let k = VaultKey::generate().unwrap();
    let r = remote(&base, &k);
    r.join(None).unwrap();
    let listener = remote(&base, &k);
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::spawn(move || {
        let _ = listener.listen(|seq| tx.send(seq).is_ok() && false);
    });
    // Give the stream a moment to open, then add a change.
    std::thread::sleep(std::time::Duration::from_millis(300));
    let seqs = r.push(&k.index_id(), &[vec![1]]).unwrap();
    let heard = rx.recv_timeout(std::time::Duration::from_secs(10)).unwrap();
    assert_eq!(heard, seqs[0]);
    // A stranger can't listen.
    let stranger = HttpRemote::new(&base, &k.vault_id(), &VaultKey::generate().unwrap().token()).unwrap();
    assert!(stranger.listen(|_| true).is_err());
}

#[test]
fn a_device_asking_too_fast_is_slowed_down() {
    let base = start(None);
    let k = VaultKey::generate().unwrap();
    let r = remote(&base, &k);
    r.join(None).unwrap();
    let mut slowed = false;
    for _ in 0..2000 {
        // A presence is news only now, so it never waits its turn.
        if let Err(e) = r.send_presence(b"here") {
            assert!(e.contains("Too many"), "{e}");
            slowed = true;
            break;
        }
    }
    assert!(slowed, "never slowed");
    // A round's question waits until it is let through.
    r.changes(0).unwrap();
}

#[test]
fn a_pairing_code_hands_the_key_over_once() {
    use mobius_sync::pair::PairCode;
    let base = start(None);
    let k = VaultKey::generate().unwrap();
    let a = remote(&base, &k);
    a.join(None).unwrap();
    let code = PairCode::generate().unwrap();
    a.offer_pair(&code.slot(), &code.seal(&k).unwrap()).unwrap();

    // The new computer types the code: it finds the slot and opens the key, and the slot is then empty.
    let typed = PairCode::read(&code.shown().to_lowercase()).unwrap();
    let blob = mobius_sync::remote::take_pair(&base, &typed.slot()).unwrap();
    assert_eq!(typed.open(&blob).unwrap(), k);
    let again = mobius_sync::remote::take_pair(&base, &typed.slot()).unwrap_err();
    assert!(again.contains("Show a new code"), "{again}");

    // A stranger without the vault's token can't leave a key, and a wrong code finds nothing.
    let stranger = remote(&base, &VaultKey::generate().unwrap());
    assert!(stranger.offer_pair(&code.slot(), &code.seal(&k).unwrap()).is_err());
    assert!(mobius_sync::remote::take_pair(&base, &PairCode::generate().unwrap().slot()).is_err());
}

#[test]
fn a_big_file_goes_through_the_server_in_pieces() {
    let base = start(None);
    let k = VaultKey::generate().unwrap();
    let (wa, sa, wb, sb) = (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    let video: Vec<u8> = (0..(mobius_sync::chunk::CHUNK * 2 + 77)).map(|i| (i % 241) as u8).collect();
    fs::create_dir_all(wa.path().join("video")).unwrap();
    fs::write(wa.path().join("video/Trip.mp4"), &video).unwrap();
    let mut a = Device::open(wa.path(), sa.path(), k.clone()).unwrap();
    a.round(&remote(&base, &k), &RoundOptions::default()).unwrap();
    let mut b = Device::open(wb.path(), sb.path(), k.clone()).unwrap();
    b.round(&remote(&base, &k), &RoundOptions::default()).unwrap();
    assert_eq!(fs::read(wb.path().join("video/Trip.mp4")).unwrap(), video);
    // Pieces need the vault's token, and one the server hasn't got is a plain "not found".
    let stranger = remote(&base, &VaultKey::generate().unwrap());
    assert!(stranger.get_chunk("0123456789abcdef0123456789abcdef").is_err());
    assert!(remote(&base, &k).get_chunk("0123456789abcdef0123456789abcdef").unwrap_err().contains("hasn't sent it yet"));
    // The server says which pieces it holds, and a sweep keeping every listed piece removes none of them.
    let ids: Vec<String> = a.pieces_in_use().unwrap().into_iter().collect();
    assert_eq!(ids.len(), 3);
    let mut held = remote(&base, &k).held_chunks(&ids).unwrap();
    held.sort();
    assert_eq!(held, ids);
    assert_eq!(remote(&base, &k).sweep_chunks(&ids).unwrap(), 0);
    assert!(stranger.sweep_chunks(&[]).is_err());
}

#[test]
fn a_shared_folder_is_edited_by_two_people_and_a_reader_and_the_owner_decides_who_stays() {
    use mobius_sync::round::Scope;
    use mobius_sync::share::{self, Role};
    let base = start(None);
    let ann = VaultKey::generate().unwrap();
    let own = remote(&base, &ann);
    own.join(None).unwrap();
    let (ann_ws, ann_st, ben_ws, ben_st, cy_ws, cy_st) =
        (tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap(), tempfile::tempdir().unwrap());
    fs::create_dir_all(ann_ws.path().join("docs/Trip")).unwrap();
    fs::write(ann_ws.path().join("docs/Trip/Plan.md"), "# Trip\n").unwrap();

    let (id, space) = share::share_folder(&own, &base, "docs/Trip", "Trip").unwrap();
    // Someone else can't make spaces on Ann's vault.
    let stranger = VaultKey::generate().unwrap();
    assert!(share::share_folder(&HttpRemote::new(&base, &ann.vault_id(), &stranger.token()).unwrap(), &base, "docs/X", "X").is_err());
    let (ben_link, ben_member) = share::invite(&space, Role::Edit, "Ann").unwrap();
    let (cy_link, cy_id) = share::invite(&space, Role::Read, "Ann").unwrap();
    assert!(ben_link.starts_with(&format!("{base}/join#")));

    let (ben_id, ben_space) = share::accept(&ben_link, "docs/Shared/Trip").unwrap();
    assert_eq!((ben_id.as_str(), ben_space.role, ben_space.name.as_str(), ben_space.from.as_str()), (id.as_str(), Role::Edit, "Trip", "Ann"));
    assert!(share::accept(&ben_link, "docs/Again").unwrap_err().contains("used already"), "a link works once");
    let (_, cy_space) = share::accept(&cy_link, "docs/Trip").unwrap();
    // Only the owner invites.
    assert!(share::invite(&ben_space, Role::Edit, "Ben").is_err());

    let scope = |s: &share::Space| Scope { folder: Some(s.folder.clone()), read_only: !s.role.writes() };
    let mut a = Device::open_space(ann_ws.path(), ann_st.path(), space.space_key().unwrap(), scope(&space)).unwrap();
    let mut b = Device::open_space(ben_ws.path(), ben_st.path(), ben_space.space_key().unwrap(), scope(&ben_space)).unwrap();
    let mut c = Device::open_space(cy_ws.path(), cy_st.path(), cy_space.space_key().unwrap(), scope(&cy_space)).unwrap();
    let (ra, rb, rc) = (space.remote().unwrap(), ben_space.remote().unwrap(), cy_space.remote().unwrap());
    let o = RoundOptions::default();
    a.round(&ra, &o).unwrap();
    b.round(&rb, &o).unwrap();
    fs::write(ben_ws.path().join("docs/Shared/Trip/Plan.md"), "# Trip\n\nBen was here.\n").unwrap();
    b.round(&rb, &o).unwrap();
    a.round(&ra, &o).unwrap();
    c.round(&rc, &o).unwrap();
    assert_eq!(fs::read_to_string(ann_ws.path().join("docs/Trip/Plan.md")).unwrap(), "# Trip\n\nBen was here.\n");
    assert_eq!(fs::read_to_string(cy_ws.path().join("docs/Trip/Plan.md")).unwrap(), "# Trip\n\nBen was here.\n");
    // Each person's edit kept a version, marked with who sent it; everyone in it can read them, only writers add.
    let vs = c.versions(&rc, "docs/Trip/Plan.md").unwrap();
    assert_eq!(vs.iter().map(|v| (v.n, v.by.as_str())).collect::<Vec<_>>(), vec![(2, ben_member.as_str()), (1, "owner")]);
    assert_eq!(c.version(&rc, "docs/Trip/Plan.md", 1).unwrap(), b"# Trip\n");
    assert_eq!(a.activity(&ra, 0).unwrap().len(), 2);
    assert!(rc.put_version(&vs[0].doc, &[1, 2, 3]).unwrap_err().contains("not change it"));
    assert!(remote(&base, &stranger).versions(&vs[0].doc).is_err());
    // The reader can't write, even going round the app.
    assert!(rc.push(&space.space_key().unwrap().index_id(), &[vec![1]]).unwrap_err().contains("not change it"));
    // The owner lists members, removes the reader; the editor leaves.
    assert_eq!(ra.members().unwrap().len(), 2);
    assert!(rb.members().is_err(), "only the owner sees who's in it");
    ra.remove_member(&cy_id).unwrap();
    assert!(c.round(&rc, &o).is_err());
    rb.remove_member("me").unwrap();
    assert!(b.round(&rb, &o).is_err());
    assert!(ra.members().unwrap().is_empty());
    // Stopping sharing deletes the space on the server.
    assert!(rb.delete_space().is_err());
    ra.delete_space().unwrap();
    assert!(ra.changes(0).is_err());
    own.changes(0).unwrap();
}
