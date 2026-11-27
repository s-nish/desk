//! The `desk` command: lets an agent running in Desk drive Desk itself (today:
//! a crew lead starting and steering other agents). See resources/desk-cli.
//!
//! The script drops a small JSON request in `~/.desk/requests` (owner-only);
//! a thread here picks each one up and hands it to the main window, which
//! answers through `desk_cli_reply` (written as `<id>.reply` next to it).
//! Files rather than the bridge socket, so an agent in Codex's sandbox — which
//! may write that folder but not open sockets — can use it too.

use std::os::unix::fs::PermissionsExt;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use std::time::{Duration, SystemTime};

use serde_json::Value;
use tauri::{AppHandle, Emitter};

const SCRIPT: &str = include_str!("../resources/desk-cli");

static BIN: OnceLock<PathBuf> = OnceLock::new();

/// `~/.desk` (or `~/.desk-dev`), the same folder as the bridge socket.
pub fn home() -> Option<PathBuf> {
    match std::env::var_os("DESK_HOME") {
        Some(d) => Some(PathBuf::from(d)),
        None => Some(dirs::home_dir()?.join(crate::variant::home_dir())),
    }
}

pub fn requests() -> Option<PathBuf> {
    Some(home()?.join("requests"))
}

/// The folder holding `desk`, once it has been written.
pub fn bin() -> Option<&'static Path> {
    BIN.get().map(PathBuf::as_path)
}

/// Variables that put `desk` on an agent's or a terminal's PATH and tell it where Desk listens.
pub fn env() -> Vec<(String, String)> {
    let mut out = Vec::new();
    if let Some(home) = home() {
        out.push(("DESK_CLI_HOME".into(), home.to_string_lossy().into_owned()));
    }
    if let Some(bin) = bin() {
        out.push(("DESK_CLI_BIN".into(), bin.to_string_lossy().into_owned()));
    }
    out
}

/// A request id is the file's name: letters, digits and dashes only.
pub fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// Writes `path` by way of a fresh temp file next to it. The requests folder can be
/// written by a sandboxed agent, so nothing here may follow a name it could plant:
/// the temp name is unpredictable and made with O_EXCL (which never follows a
/// symlink), and `rename` replaces whatever sits at `path` rather than following it.
fn write_atomic(path: &Path, body: &str, mode: u32) -> Result<(), String> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    static NEXT: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let nanos = SystemTime::now().duration_since(SystemTime::UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let n = NEXT.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let dir = path.parent().ok_or("no folder")?;
    let tmp = dir.join(format!(".desk-{}-{nanos:x}-{n}.tmp-write", std::process::id()));
    let mut file = std::fs::OpenOptions::new().write(true).create_new(true).mode(mode).open(&tmp).map_err(|e| e.to_string())?;
    let written = file.write_all(body.as_bytes()).and_then(|_| file.set_permissions(std::fs::Permissions::from_mode(mode)));
    drop(file);
    if let Err(e) = written.map_err(|e| e.to_string()).and_then(|_| std::fs::rename(&tmp, path).map_err(|e| e.to_string())) {
        let _ = std::fs::remove_file(&tmp);
        return Err(e);
    }
    Ok(())
}

/// Text the `desk` script prints: lines, but no other control characters (no terminal escapes).
fn printable(text: &str) -> String {
    text.chars().filter(|c| *c == '\n' || !c.is_control()).take(8000).collect()
}

/// Writes the script and starts watching for requests. Desk runs fine without it.
pub fn start(app: &AppHandle) -> Result<(), String> {
    let bin = dirs::data_dir().ok_or("no Application Support folder")?.join(crate::variant::app_dir()).join("helpers").join("cli");
    std::fs::create_dir_all(&bin).map_err(|e| e.to_string())?;
    write_atomic(&bin.join("desk"), SCRIPT, 0o755)?;
    let _ = BIN.set(bin);

    let dir = requests().ok_or("no home folder")?;
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    if let Some(home) = dir.parent() {
        let _ = std::fs::set_permissions(home, std::fs::Permissions::from_mode(0o700));
    }
    let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    let app = app.clone();
    std::thread::Builder::new()
        .name("desk-cli".into())
        .spawn(move || loop {
            poll(&app, &dir);
            std::thread::sleep(Duration::from_millis(150));
        })
        .map_err(|e| e.to_string())?;
    Ok(())
}

fn poll(app: &AppHandle, dir: &Path) {
    let Ok(entries) = std::fs::read_dir(dir) else { return };
    for entry in entries.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
        // Answers nobody collected are cleared after a minute.
        if name.ends_with(".reply") {
            let old = entry.metadata().ok().and_then(|m| m.modified().ok()).and_then(|t| SystemTime::now().duration_since(t).ok()).is_some_and(|age| age > Duration::from_secs(60));
            if old {
                let _ = std::fs::remove_file(&path);
            }
            continue;
        }
        let Some(id) = name.strip_suffix(".json") else { continue };
        // Only a plain file is a request; a symlink (to anything) is just removed.
        let plain = entry.file_type().map(|t| t.is_file()).unwrap_or(false);
        let body = if plain { std::fs::read(&path).ok() } else { None };
        let _ = std::fs::remove_file(&path);
        if !valid_id(id) {
            continue;
        }
        let request = body.filter(|b| b.len() <= 32768).and_then(|b| serde_json::from_slice::<Value>(&b).ok()).filter(Value::is_object);
        match request {
            Some(request) => {
                let _ = app.emit_to(crate::windows::MAIN, "desk-cli", serde_json::json!({ "id": id, "request": request }));
            }
            None => {
                let _ = reply(id, "error:Desk couldn't read that request.");
            }
        }
    }
}

/// The main window's answer to request `id`: "ok:<message>" or "error:<message>".
pub fn reply(id: &str, text: &str) -> Result<(), String> {
    if !valid_id(id) {
        return Err("bad request id".into());
    }
    let dir = requests().ok_or("no home folder")?;
    write_atomic(&dir.join(format!("{id}.reply")), &printable(text), 0o600)
}

/// A long answer (a crew member's transcript) as a file the lead can read:
/// `<home>/crew/<lead>/<name>.md`. Returns its path.
pub fn crew_file(lead: &str, name: &str, text: &str) -> Result<String, String> {
    if !valid_id(lead) || !valid_id(name) {
        return Err("bad name".into());
    }
    let dir = home().ok_or("no home folder")?.join("crew").join(lead);
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let _ = std::fs::set_permissions(&dir, std::fs::Permissions::from_mode(0o700));
    let path = dir.join(format!("{name}.md"));
    write_atomic(&path, text, 0o600)?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn request_ids_are_plain_names() {
        assert!(valid_id("r123-4567"));
        assert!(!valid_id(""));
        assert!(!valid_id("../x"));
        assert!(!valid_id("a.b"));
        assert!(!valid_id(&"a".repeat(65)));
    }

    #[test]
    fn writes_never_follow_a_planted_symlink() {
        let dir = std::env::temp_dir().join(format!("deskcli-test-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let victim = dir.join("victim");
        std::fs::write(&victim, "keep").unwrap();
        let target = dir.join("r1.reply");
        std::os::unix::fs::symlink(&victim, &target).unwrap();
        write_atomic(&target, "ok:hi", 0o600).unwrap();
        assert_eq!(std::fs::read_to_string(&victim).unwrap(), "keep");
        assert!(!std::fs::symlink_metadata(&target).unwrap().file_type().is_symlink());
        assert_eq!(std::fs::read_to_string(&target).unwrap(), "ok:hi");
        assert_eq!(printable("a\x1b[2Jb\r\n"), "a[2Jb\n");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
