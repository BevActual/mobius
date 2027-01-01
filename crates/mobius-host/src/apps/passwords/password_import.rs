//! Passwords: reading the CSV lists other password managers export (Chrome and Edge, Firefox, Safari, Bitwarden,
//! 1Password, LastPass, KeePassXC, Dashlane, Proton Pass, NordPass), so their sign-ins can be brought into a vault.
//!
//! The list is read here, in the host, and never passes through the window whole: the window is shown each row's
//! title, user name, site and folder, never a password. Every cell is held in `Zeroizing` so it is wiped once used.

use zeroize::Zeroizing;

type Res<T> = Result<T, String>;
type Cell = Zeroizing<String>;

/// The largest list read: far more than any password manager's export.
pub const MAX_LIST: u64 = 20 * 1024 * 1024;

/// One sign-in from the list.
pub struct Row {
    pub title: String,
    pub username: String,
    pub password: Cell,
    pub url: String,
    pub notes: String,
    pub otp: Cell,
    /// The folder (or group, or vault) it was kept in there; empty for none.
    pub folder: String,
}

/// RFC 4180 CSV: quoted cells may hold commas, quotes (doubled) and line breaks. A byte-order mark is skipped.
fn cells(text: &str) -> Vec<Vec<Cell>> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    let mut rows: Vec<Vec<Cell>> = Vec::new();
    let mut row: Vec<Cell> = Vec::new();
    let mut cell = Zeroizing::new(String::new());
    let mut quoted = false;
    let mut chars = text.chars().peekable();
    while let Some(c) = chars.next() {
        if quoted {
            if c == '"' {
                if chars.peek() == Some(&'"') {
                    chars.next();
                    cell.push('"');
                } else {
                    quoted = false;
                }
            } else {
                cell.push(c);
            }
            continue;
        }
        match c {
            '"' if cell.is_empty() => quoted = true,
            ',' => row.push(std::mem::replace(&mut cell, Zeroizing::new(String::new()))),
            '\r' if chars.peek() == Some(&'\n') => {}
            '\n' | '\r' => {
                row.push(std::mem::replace(&mut cell, Zeroizing::new(String::new())));
                if !(row.len() == 1 && row[0].is_empty()) {
                    rows.push(std::mem::take(&mut row));
                }
                row.clear();
            }
            _ => cell.push(c),
        }
    }
    if !cell.is_empty() || !row.is_empty() {
        row.push(cell);
        rows.push(row);
    }
    rows
}

/// Which app made the list, told from its column names (lowercase).
fn source_of(h: &[String]) -> &'static str {
    let has = |n: &str| h.iter().any(|x| x == n);
    if has("login_uri") || has("login_password") {
        "Bitwarden"
    } else if has("httprealm") || has("formactionorigin") {
        "Firefox"
    } else if has("grouping") && has("extra") {
        "LastPass"
    } else if has("username2") || has("otpsecret") {
        "Dashlane"
    } else if has("cardholdername") {
        "NordPass"
    } else if has("vault") && (has("createtime") || has("email")) {
        "Proton Pass"
    } else if has("otpauth") && (has("favorite") || has("archived")) {
        "1Password"
    } else if has("otpauth") {
        "Safari"
    } else if has("group") && has("title") {
        "KeePassXC"
    } else if has("name") && has("url") && has("password") && h.len() <= 5 {
        "Chrome or Edge"
    } else {
        "a password list"
    }
}

/// A site's host, lowercase and without `www.`, for naming entries and finding ones already in the vault.
#[must_use]
pub fn host_of(url: &str) -> String {
    let rest = url.trim().split_once("://").map_or(url.trim(), |(_, r)| r);
    let host = rest.split(['/', '?', '#']).next().unwrap_or("");
    let host = host.rsplit('@').next().unwrap_or(host);
    let host = host.split(':').next().unwrap_or(host).to_ascii_lowercase();
    host.strip_prefix("www.").unwrap_or(&host).to_owned()
}

/// The list's app and its sign-ins. Rows with nothing in them are left out; a list with no password column is refused.
pub fn read_list(text: &str) -> Res<(&'static str, Vec<Row>)> {
    let mut all = cells(text).into_iter();
    let head: Vec<String> = all.next().ok_or("that file is empty")?.iter().map(|h| h.trim().to_ascii_lowercase()).collect();
    let col = |names: &[&str]| names.iter().find_map(|n| head.iter().position(|h| h == n));
    let password = col(&["login_password", "password"]).ok_or("that file is not a password list: it has no password column")?;
    let title = col(&["name", "title"]);
    let url = col(&["login_uri", "url", "website", "login_url"]);
    let username = col(&["login_username", "username", "login", "user name"]);
    let email = col(&["email"]);
    let notes = col(&["notes", "note", "extra", "comments"]);
    let otp = col(&["login_totp", "totp", "otpauth", "otpsecret", "otp"]);
    let folder = col(&["folder", "grouping", "group", "vault", "category"]);
    let source = source_of(&head);
    let mut rows = Vec::new();
    for r in all {
        let get = |i: Option<usize>| i.and_then(|i| r.get(i)).map(|c| c.trim().to_owned()).unwrap_or_default();
        let mut url_text = get(url);
        // LastPass marks a secure note with the address `http://sn`.
        if url_text == "http://sn" {
            url_text.clear();
        }
        let mut user = get(username);
        if user.is_empty() {
            user = get(email);
        }
        let pass = Zeroizing::new(r.get(password).map(|c| c.as_str().to_owned()).unwrap_or_default());
        let note = get(notes);
        if pass.is_empty() && user.is_empty() && url_text.is_empty() && note.is_empty() {
            continue;
        }
        let mut place = get(folder);
        // KeePassXC names groups from the top: `Root/Banks`.
        if source == "KeePassXC" {
            place = place.strip_prefix("Root").map_or(place.clone(), |p| p.trim_start_matches('/').to_owned());
        }
        let mut name = get(title);
        if name.is_empty() {
            name = Some(host_of(&url_text)).filter(|h| !h.is_empty()).or_else(|| Some(user.clone()).filter(|u| !u.is_empty())).unwrap_or_else(|| "Brought in".to_owned());
        }
        rows.push(Row { title: name, username: user, password: pass, url: url_text, notes: note, otp: Zeroizing::new(get(otp)), folder: place.chars().take(200).collect() });
    }
    Ok((source, rows))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chrome_bitwarden_lastpass_and_keepassxc_lists_are_read() {
        let (s, rows) = read_list("name,url,username,password,note\r\nexample.com,https://www.example.com/login,ann,\"p,a\"\"ss\",\"two\nlines\"\r\n,,,,\r\n").unwrap();
        assert_eq!(s, "Chrome or Edge");
        assert_eq!(rows.len(), 1);
        assert_eq!(rows[0].password.as_str(), "p,a\"ss");
        assert_eq!(rows[0].notes, "two\nlines");
        assert_eq!(host_of(&rows[0].url), "example.com");

        let bw = "\u{feff}folder,favorite,type,name,notes,fields,reprompt,login_uri,login_username,login_password,login_totp\nBanks,1,login,My bank,,,0,https://bank.example,ann@x.io,s3cret,JBSWY3DPEHPK3PXP\n,,note,Wifi,the code is 1234,,0,,,,\n";
        let (s, rows) = read_list(bw).unwrap();
        assert_eq!(s, "Bitwarden");
        assert_eq!(rows.len(), 2);
        assert_eq!((rows[0].folder.as_str(), rows[0].username.as_str(), rows[0].otp.as_str()), ("Banks", "ann@x.io", "JBSWY3DPEHPK3PXP"));
        assert_eq!(rows[1].notes, "the code is 1234");

        let lp = "url,username,password,totp,extra,name,grouping,fav\nhttp://sn,,,,secure note,Door code,Home,0\nhttps://mail.example,bob,pw,,,,Work,0\n";
        let (s, rows) = read_list(lp).unwrap();
        assert_eq!(s, "LastPass");
        assert_eq!(rows[0].url, "");
        assert_eq!(rows[1].title, "mail.example");

        let kp = "\"Group\",\"Title\",\"Username\",\"Password\",\"URL\",\"Notes\",\"TOTP\",\"Icon\",\"Last Modified\",\"Created\"\n\"Root/Shops\",\"Shop\",\"c\",\"pw\",\"https://shop.example\",\"\",\"\",\"0\",\"\",\"\"\n";
        let (s, rows) = read_list(kp).unwrap();
        assert_eq!(s, "KeePassXC");
        assert_eq!(rows[0].folder, "Shops");

        assert!(read_list("a,b\n1,2\n").is_err());
        assert_eq!(host_of("http://user@Mail.Example.com:8080/x"), "mail.example.com");
    }
}
