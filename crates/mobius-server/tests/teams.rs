//! A team on a real server over HTTP: made with its admin, joined by invitation, signed in on a second computer with
//! email and password alone, and run by its admins.

use mobius_server::Config;
use mobius_server::store::Store;
use mobius_sync::account::{self, ADMIN, Bundle, MEMBER, TeamRemote};
use mobius_sync::key::VaultKey;

fn start(invite: Option<&str>) -> String {
    let addr = mobius_server::start_in_background("127.0.0.1:0", Store::in_memory(1 << 30).unwrap(), Config { invite: invite.map(str::to_string), ..Default::default() }).unwrap();
    format!("http://{addr}")
}

#[test]
fn a_team_is_made_joined_and_signed_in_to_with_a_password_alone() {
    let base = start(Some("server-code"));
    let ann_vault = VaultKey::generate().unwrap();
    let ann_new = account::new_account("ann@example.com", "Ann", "ann's long password", "Ann's laptop", &Bundle::new(&ann_vault).unwrap()).unwrap();
    assert!(account::make_team(&base, "Bevington Systems", ann_new.clone(), None).is_err(), "making a team needs the server's code");
    let ann = account::make_team(&base, "Bevington Systems", ann_new, Some("server-code")).unwrap();
    assert_eq!((ann.role.as_str(), ann.team_name.as_str()), (ADMIN, "Bevington Systems"));
    let team = ann.team.clone();
    let ann_r = TeamRemote::new(&base, &team, &ann.token).unwrap();

    // Ann invites Ben; the code works once.
    let code = ann_r.invite(MEMBER).unwrap().code;
    let ben_vault = VaultKey::generate().unwrap();
    let ben_new = account::new_account("ben@example.com", "Ben", "ben's long password", "Ben's PC", &Bundle::new(&ben_vault).unwrap()).unwrap();
    let ben = account::join(&base, &team, &code, ben_new.clone()).unwrap();
    assert!(account::join(&base, &team, &code, ben_new).is_err());
    let ben_r = TeamRemote::new(&base, &team, &ben.token).unwrap();
    assert!(ben_r.invite(MEMBER).is_err(), "only admins invite");
    let people = ben_r.people().unwrap();
    assert_eq!(people.iter().map(|p| p.name.as_str()).collect::<Vec<_>>(), vec!["Ann", "Ben"]);

    // Ann's second computer: email and password bring her vault key; a wrong password, or someone unknown, gets nothing.
    let (again, bundle) = account::sign_in(&base, &team, "Ann@Example.com", "ann's long password", "Ann's desktop").unwrap();
    assert_eq!(bundle.vault_key().unwrap().as_bytes(), ann_vault.as_bytes());
    assert_eq!(again.account, ann.account);
    assert!(account::sign_in(&base, &team, "ann@example.com", "not the password", "x").unwrap_err().contains("don't match"));
    assert_eq!(account::salt(&base, &team, "nobody@example.com").unwrap(), account::salt(&base, &team, "nobody@example.com").unwrap(), "a made-up salt is stable");
    assert!(account::sign_in(&base, &team, "nobody@example.com", "whatever password", "x").is_err());
    let devices = ann_r.devices().unwrap();
    assert_eq!(devices.len(), 2);
    assert!(devices.iter().any(|d| d.this && d.name == "Ann's laptop"));

    // Admins: the last one can't step down; Ben is made one, then Ann removes his account and his devices go with it.
    let ann_id = ann.account.clone();
    assert!(ann_r.set_role(&ann_id, MEMBER).is_err());
    ann_r.set_role(&ben.account, ADMIN).unwrap();
    ann_r.set_role(&ben.account, MEMBER).unwrap();
    ann_r.remove(&ben.account).unwrap();
    assert!(ben_r.people().is_err());
    // A device signs itself out.
    let desktop = TeamRemote::new(&base, &team, &again.token).unwrap();
    desktop.sign_out("me").unwrap();
    assert!(desktop.people().is_err());
    assert_eq!(ann_r.devices().unwrap().len(), 1);
    // Another team's token is no use here.
    let other = account::make_team(&base, "Other", account::new_account("cy@example.com", "Cy", "cy's long password", "Cy", &Bundle::new(&VaultKey::generate().unwrap()).unwrap()).unwrap(), Some("server-code")).unwrap();
    assert!(TeamRemote::new(&base, &team, &other.token).unwrap().people().is_err());
}

#[test]
fn guessing_a_password_is_slowed_down() {
    let base = start(None);
    let acc = account::new_account("ann@example.com", "Ann", "ann's long password", "Laptop", &Bundle::new(&VaultKey::generate().unwrap()).unwrap()).unwrap();
    let team = account::make_team(&base, "T", acc, None).unwrap().team;
    // Each try takes the Argon2id time on this computer, which lets the limit refill a little on a slow one: so
    // fifteen tries, and some of them turned away.
    let tries: Vec<String> = (0..15).map(|i| account::sign_in(&base, &team, "ann@example.com", &format!("guess number {i}"), "x").unwrap_err()).collect();
    assert!(tries[..10].iter().all(|t| t.contains("don't match")), "{tries:?}");
    assert!(tries[10..].iter().any(|t| t.contains("Too many")), "{tries:?}");
}

#[test]
fn a_grant_is_only_for_someone_in_the_team_and_a_member_of_the_folder_and_goes_with_them() {
    use mobius_sync::grant::{BoxKey, GrantBody};
    use mobius_sync::remote::{HttpRemote, Remote};
    use mobius_sync::share::{self, Role};
    let base = start(None);
    let ann_vault = VaultKey::generate().unwrap();
    let ann = account::make_team(&base, "Team", account::new_account("ann@example.com", "Ann", "ann's long password", "Laptop", &Bundle::new(&ann_vault).unwrap()).unwrap(), None).unwrap();
    let ann_r = TeamRemote::new(&base, &ann.team, &ann.token).unwrap();
    let ben_bundle = Bundle::new(&VaultKey::generate().unwrap()).unwrap();
    let code = ann_r.invite(MEMBER).unwrap().code;
    let ben = account::join(&base, &ann.team, &code, account::new_account("ben@example.com", "Ben", "ben's long password", "PC", &ben_bundle).unwrap()).unwrap();
    let ben_r = TeamRemote::new(&base, &ann.team, &ben.token).unwrap();
    let ben_key = BoxKey::from_bundle(&ben_bundle).unwrap();

    // Ann's own vault, and a folder she shares.
    let own = HttpRemote::new(&base, &ann_vault.vault_id(), &ann.token).unwrap();
    own.join(Some(&ann.token)).unwrap();
    let (space_id, mut space) = share::share_folder(&own, &base, "docs/Trip", "Trip").unwrap();
    space.folder = "docs/Trip".into();

    // Ben has no key on the server yet: sharing says so.
    let people = ann_r.people().unwrap();
    let ben_p = people.iter().find(|p| p.name == "Ben").unwrap().clone();
    assert!(mobius_sync::grant::share_with(&space, &ann_r, &ann.team, &ben_p, Role::Edit, "Ann").unwrap_err().contains("hasn't signed in"));
    assert!(ben_r.set_key("not hex").is_err());
    ben_r.set_key(&ben_key.public()).unwrap();
    let ben_p = ann_r.people().unwrap().into_iter().find(|p| p.name == "Ben").unwrap();
    assert_eq!(ben_p.public.as_deref(), Some(ben_key.public().as_str()));

    // A grant needs a real membership of that folder.
    assert!(ann_r.grant(&GrantBody { to: ben_p.id.clone(), space: space_id.clone(), member: "00".repeat(8), sealed: "x".into() }).unwrap_err().contains("folder first"));
    let member = mobius_sync::grant::share_with(&space, &ann_r, &ann.team, &ben_p, Role::Read, "Ann").unwrap();
    let grants = ben_r.grants().unwrap();
    assert_eq!(grants.len(), 1);
    assert!(ann_r.grants().unwrap().is_empty(), "a grant is for its person only");
    let offer = ben_key.open(&ann.team, &ben_p.id, &grants[0].sealed).unwrap();
    assert_eq!((offer.role, offer.app.as_str(), grants[0].space.as_str(), grants[0].by.as_str()), (Role::Read, "docs", space_id.as_str(), ann.account.as_str()));
    let ben_space = offer.space();
    assert_eq!(ben_space.id().unwrap(), space_id);
    ben_space.remote().unwrap().changes(0).unwrap();

    // Removed from the folder, the grant goes with the membership.
    space.remote().unwrap().remove_member(&member).unwrap();
    assert!(ben_r.grants().unwrap().is_empty());
    mobius_sync::grant::share_with(&space, &ann_r, &ann.team, &ben_p, Role::Edit, "Ann").unwrap();
    assert_eq!(ben_r.grants().unwrap().len(), 1);
    // Removed from the team, every grant for him goes.
    ann_r.remove(&ben_p.id).unwrap();
    let (again, _) = account::sign_in(&base, &ann.team, "ann@example.com", "ann's long password", "Desktop").unwrap();
    assert!(TeamRemote::new(&base, &ann.team, &again.token).unwrap().grant(&GrantBody { to: ben_p.id.clone(), space: space_id, member: "00".repeat(8), sealed: "x".into() }).unwrap_err().contains("isn't in this team"));
}
