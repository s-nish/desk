//! Which conversation a terminal tab's agent is in right now. `/resume`, `/clear`
//! and `/new` switch conversations inside a running agent, so the id a tab
//! started with can't be trusted when Desk reopens it.
//!
//! Claude Code reports its conversation through a SessionStart hook in the
//! `--settings` file Desk passes it (see limits.rs). It runs beside the user's
//! own hooks. Codex hands its conversations to a background process shared by
//! every tab, so its open files don't say which tab is which. Instead Desk has it
//! add the id to its terminal title (cut short), which is looked up here by the
//! names of its logs. A log only exists once something was typed.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{json, Value};

use crate::sessions;

const HOOK: &str = r#"#!/bin/sh
# Written by Desk. Saves which conversation this tab's Claude Code is in, so the
# tab reopens the same one. Prints nothing: output would be added to the chat.
[ -n "$DESK_SESSION_FILE" ] || exit 0
tmp="$DESK_SESSION_FILE.$$"
cat > "$tmp" 2>/dev/null && mv -f "$tmp" "$DESK_SESSION_FILE" 2>/dev/null
exit 0
"#;

fn folder() -> PathBuf {
    dirs::data_dir().unwrap_or_else(|| PathBuf::from(".")).join(crate::variant::app_dir()).join("live")
}

fn safe_id(id: &str) -> bool {
    (8..=64).contains(&id.len()) && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

/// The `hooks` part of Claude Code's settings, and the variables it needs, for the
/// tab start called `launch` (a new id each time a tab starts its agent).
pub fn claude_hooks(launch: &str) -> Result<(Value, HashMap<String, String>), String> {
    if !safe_id(launch) {
        return Err("Not a launch id.".into());
    }
    let base = folder();
    fs::create_dir_all(&base).map_err(|e| e.to_string())?;
    let script = base.join("session.sh");
    crate::limits::write_if_changed(&script, HOOK)?;
    let command = format!("/bin/sh '{}'", script.to_string_lossy().replace('\'', r"'\''"));
    let env = HashMap::from([("DESK_SESSION_FILE".to_string(), base.join(format!("{launch}.json")).to_string_lossy().into_owned())]);
    Ok((json!({ "SessionStart": [{ "hooks": [{ "type": "command", "command": command }] }] }), env))
}

/// The conversation Claude Code last reported for a tab start, if any.
pub fn claude_id(launch: &str) -> Option<String> {
    if !safe_id(launch) {
        return None;
    }
    reported_id(&fs::read_to_string(folder().join(format!("{launch}.json"))).ok()?)
}

fn reported_id(text: &str) -> Option<String> {
    let value: Value = serde_json::from_str(text).ok()?;
    let id = value.get("session_id")?.as_str()?;
    safe_id(id).then(|| id.to_string())
}

fn codex_home(dir: &Option<String>) -> PathBuf {
    dir.as_ref().map(PathBuf::from).unwrap_or_else(|| dirs::home_dir().unwrap_or_else(|| PathBuf::from("/")).join(".codex"))
}

/// Whether the account or the project sets Codex's terminal title itself; Desk then leaves it alone.
pub fn codex_own_title(dir: Option<String>, cwd: &str) -> bool {
    [codex_home(&dir).join("config.toml"), Path::new(cwd).join(".codex").join("config.toml")]
        .iter()
        .any(|path| fs::read_to_string(path).is_ok_and(|text| text.contains("terminal_title")))
}

/// The saved conversation whose id starts with `prefix` (from Codex's title). None until
/// something was typed into it, for a subagent's, or if more than one matches.
pub fn codex_id(dir: Option<String>, prefix: &str) -> Option<String> {
    // Long enough to include the random part after the timestamp.
    if prefix.len() < 24 || !safe_id(prefix) {
        return None;
    }
    let mut found = sessions::codex_files(&codex_home(&dir).join("sessions"))
        .into_iter()
        .filter_map(|path| sessions::id_from_name(&path).filter(|id| id.starts_with(prefix)).map(|id| (id, path)));
    let (id, path) = found.next()?;
    (found.all(|(other, _)| other == id) && !sessions::codex_subagent(&path)).then_some(id)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_reported_id() {
        let text = r#"{"session_id":"447559fa-bf5a-4741-b662-282205ae2180","hook_event_name":"SessionStart","source":"resume"}"#;
        assert_eq!(reported_id(text).as_deref(), Some("447559fa-bf5a-4741-b662-282205ae2180"));
        assert!(reported_id(r#"{"session_id":"x'; rm -rf"}"#).is_none());
        assert!(claude_id("../../etc/passwd").is_none());
        assert!(claude_hooks("../x").is_err());
    }

    #[test]
    fn finds_codex_conversations_by_the_start_of_their_id() {
        let dir = std::env::temp_dir().join(format!("desk-live-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let day = dir.join("sessions/2026/11/30");
        fs::create_dir_all(&day).unwrap();
        let log = |id: &str, source: &str| {
            // Instructions can make the first line longer than the usual read window.
            let text = format!("{{\"type\":\"session_meta\",\"payload\":{{\"source\":{source},\"base_instructions\":\"{}\"}}}}\n", "x".repeat(100_000));
            fs::write(day.join(format!("rollout-2026-11-30T10-00-00-{id}.jsonl")), text).unwrap();
        };
        log("01a22e14-369c-7b92-aea0-23ff4c4ccc36", "\"vscode\"");
        log("01a22e14-6ea6-7272-9082-85fd21b89df3", "{\"subagent\":{\"thread_spawn\":{}}}");
        let home = || Some(dir.to_string_lossy().into_owned());
        assert_eq!(codex_id(home(), "01a22e14-369c-7b92-aea0-23ff4").as_deref(), Some("01a22e14-369c-7b92-aea0-23ff4c4ccc36"));
        assert!(codex_id(home(), "01a22e14-6ea6-7272-9082-85fd2").is_none(), "a subagent's");
        assert!(codex_id(home(), "01a22e14-b42d-7141-b239-cccca").is_none(), "nothing typed yet");
        assert!(codex_id(home(), "01a22e14").is_none(), "too short to be sure");

        let cwd = dir.to_string_lossy().into_owned();
        assert!(!codex_own_title(home(), &cwd));
        fs::write(dir.join("config.toml"), "[tui]\nterminal_title = [\"project-name\"]\n").unwrap();
        assert!(codex_own_title(home(), &cwd));
        fs::remove_dir_all(dir).unwrap();
    }
}
