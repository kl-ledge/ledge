//! The message `ledge hook` sends for a tool call: hookFast.ts and hookTool.ts (packages/ledge/src/cli), line for line, and
//! for Codex what hook.ts makes of the same mapper.
//! packages/ledge/test/native-hook.test.ts runs both on the same calls and compares what the daemon gets.

use crate::json::{parse, Value};
use std::path::Path;

/// The longest output or plan kept, and the longest string of a tool input, in UTF-16 units as JavaScript counts.
const REPLY_MAX: usize = 24_000;
const INPUT_MAX: usize = 8_000;
const QUESTION_TOOLS: [&str; 3] = [
    "AskUserQuestion",
    "request_user_input",
    "request_user_input_async",
];

#[derive(Clone, Copy, PartialEq)]
pub enum Agent {
    Claude,
    Codex,
}

/// Who the call belongs to, from the hook's environment.
pub struct Session {
    pub launched: Option<String>,
    pub seat: Option<String>,
}

impl Session {
    /// `None` when Ledge neither launched the session nor knows it as a seat: `ledge hook` locates it.
    pub fn from(launched: Option<String>, seat: Option<String>) -> Option<Session> {
        let launched = launched.filter(|s| !s.is_empty());
        let seat = seat.filter(|s| is_rig_seat(s));
        (launched.is_some() || seat.is_some()).then_some(Session { launched, seat })
    }
}

fn is_rig_seat(v: &str) -> bool {
    let part = |p: &str| {
        p.bytes().next().is_some_and(|b| b.is_ascii_alphanumeric())
            && p.bytes()
                .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'.' | b'_' | b'-'))
    };
    v.len() <= 200 && v.split_once('@').is_some_and(|(a, b)| part(a) && part(b))
}

/// The first `max` UTF-16 units. JavaScript would keep half of a pair cut in two; the whole character is left out here.
fn cut(s: &str, max: usize) -> &str {
    if s.len() <= max {
        return s;
    }
    let mut units = 0;
    for (i, c) in s.char_indices() {
        units += c.len_utf16();
        if units > max {
            return &s[..i];
        }
    }
    s
}

fn some(s: Option<&str>) -> Option<&str> {
    s.filter(|s| !s.is_empty())
}

fn first_line(s: &str) -> &str {
    s.split('\n').next().unwrap_or("")
}

fn string(s: &str) -> Value {
    Value::Str(s.to_owned())
}

/// The files an apply_patch names on its `*** Update File: <path>` (Add, Delete) lines; lines end as JavaScript's `^` and `$` do.
fn patched_files(patch: &str) -> String {
    let files: Vec<&str> = patch
        .split(['\n', '\r', '\u{2028}', '\u{2029}'])
        .filter_map(|l| {
            let l = l.strip_prefix("*** ")?;
            ["Add", "Update", "Delete"]
                .iter()
                .find_map(|verb| l.strip_prefix(verb))?
                .strip_prefix(" File: ")
        })
        .filter(|f| !f.is_empty())
        .map(str::trim)
        .collect();
    if files.is_empty() {
        "patch".to_owned()
    } else {
        files.join(", ")
    }
}

/// Whether a Codex command may be a lone `ledge …`, which `ledge hook` runs itself (parseLedgeCommand in send.ts).
fn may_be_ledge(command: &str) -> bool {
    let bare: String = command
        .chars()
        .filter(|c| !matches!(c, '"' | '\'' | '\\'))
        .take(64)
        .collect();
    bare.trim_start().starts_with("ledge")
}

/// What the call is about to do; `None` for a tool only `ledge hook` describes.
fn describe(tool: Option<&str>, input: Option<&Value>) -> Option<String> {
    let none = Value::Obj(Vec::new());
    let i = match input {
        Some(v @ (Value::Obj(_) | Value::Arr(_))) => v,
        _ => &none,
    };
    Some(match tool {
        Some("Bash") => i.text("command").unwrap_or("").to_owned(),
        Some("Edit" | "Write" | "MultiEdit" | "Read") => {
            i.text("file_path").unwrap_or("").to_owned()
        }
        Some("ExitPlanMode") => i.text("plan").map_or("plan", first_line).to_owned(),
        Some("apply_patch") => patched_files(i.text("command").unwrap_or("")),
        Some("SendMessage") => return None,
        _ => match i.text("description") {
            Some(d) => d.to_owned(),
            None => cut(&i.stringify(), 200).to_owned(),
        },
    })
}

fn trim(v: &Value, max: usize) -> Value {
    match v {
        Value::Str(s) => string(cut(s, max)),
        Value::Arr(items) => Value::Arr(items.iter().map(|x| trim(x, max)).collect()),
        Value::Obj(fields) => Value::Obj(
            fields
                .iter()
                .map(|(k, x)| (k.clone(), trim(x, max)))
                .collect(),
        ),
        other => other.clone(),
    }
}

/// A tool's response as text; `None` when there is none.
fn output(response: Option<&Value>) -> Option<String> {
    let joined = |parts: Vec<Option<&str>>| {
        parts
            .into_iter()
            .filter_map(some)
            .collect::<Vec<_>>()
            .join("\n")
    };
    let text = match response? {
        Value::Null => return None,
        Value::Str(s) => s.clone(),
        Value::Arr(items) => joined(items.iter().map(|b| b.text("text")).collect()),
        r if r.get("stdout").is_some() || r.get("stderr").is_some() => {
            joined(vec![r.text("stdout"), r.text("stderr")])
        }
        other => other.stringify(),
    };
    Some(cut(&text, REPLY_MAX).to_owned())
}

/// Whether the response may carry an image, which `ledge hook` stores first.
fn may_hold_images(response: Option<&Value>) -> bool {
    let Some(Value::Arr(items)) = response else {
        return false;
    };
    items.iter().any(|b| match b.text("type") {
        Some("image") => true,
        Some("text") => b
            .text("text")
            .is_some_and(|t| t.contains("[Image: source:")),
        _ => false,
    })
}

/// A subagent's task, from the `.meta.json` beside the transcript. The outer `None`: a file only `ledge hook` should read.
fn helper_task(transcript: Option<&str>, agent: &str) -> Option<Option<String>> {
    let Some(base) = transcript.and_then(|t| t.strip_suffix(".jsonl")) else {
        return Some(None);
    };
    if !agent
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Some(None);
    }
    let file = Path::new(base)
        .join("subagents")
        .join(format!("agent-{agent}.meta.json"));
    let Ok(text) = std::fs::read_to_string(file) else {
        return Some(None);
    };
    let meta = parse(&text)?;
    let line = meta
        .text("description")
        .map_or("", |d| first_line(d).trim());
    Some(some(Some(line)).map(str::to_owned))
}

/// The `session.event` for this call, or `None` when `ledge hook` must handle it.
pub fn message(
    agent: Agent,
    event: &str,
    stdin: &str,
    session: &Session,
    at: &str,
) -> Option<String> {
    let before = match event {
        "PreToolUse" => true,
        "PostToolUse" => false,
        _ => return None,
    };
    let p = parse(stdin)?;
    if !matches!(p, Value::Obj(_)) {
        return None;
    }
    let tool = p.text("tool_name");
    let response = p.get("tool_response");
    if before && tool.is_some_and(|t| t == "SendMessage" || QUESTION_TOOLS.contains(&t)) {
        return None;
    }
    if agent == Agent::Claude && !before && may_hold_images(response) {
        return None;
    }
    if agent == Agent::Codex && before && tool == Some("Bash") {
        let command = p.get("tool_input").and_then(|i| i.text("command"));
        if command.is_some_and(may_be_ledge) {
            return None;
        }
    }
    let conversation = p.text("session_id");
    let id = some(session.launched.as_deref().or(conversation))?;
    let helper = some(p.text("agent_id"));

    let mut ev: Vec<(String, Value)> = Vec::new();
    let mut put = |k: &str, v: Option<Value>| {
        if let Some(v) = v {
            ev.push((k.to_owned(), v));
        }
    };
    put("name", Some(string(event)));
    put("at", Some(string(at)));
    put("source", Some(string("hook")));
    put("helperId", helper.map(string));
    put("tool", tool.map(string));
    let input = p.get("tool_input");
    if before {
        put("text", Some(Value::Str(describe(tool, input)?)));
    }
    put("toolUseId", some(p.text("tool_use_id")).map(string));
    let max = if tool == Some("ExitPlanMode") {
        REPLY_MAX
    } else {
        INPUT_MAX
    };
    put(
        "toolInput",
        input
            .filter(|i| matches!(i, Value::Obj(_)))
            .map(|i| trim(i, max)),
    );
    if before {
        put(
            "transcriptPath",
            some(p.text("transcript_path")).map(string),
        );
    } else {
        put("output", output(response).map(Value::Str));
        let background = response.and_then(|r| r.text("backgroundTaskId"));
        put("backgroundTaskId", some(background).map(string));
        let duration = p.get("duration_ms");
        put(
            "durationMs",
            duration
                .filter(|d| matches!(d, Value::Num(n) if !n.starts_with('-')))
                .cloned(),
        );
    }
    match helper {
        Some(helper) if agent == Agent::Claude => put(
            "task",
            helper_task(p.text("transcript_path"), helper)?.map(Value::Str),
        ),
        Some(_) => {}
        None => {
            put("agentSessionId", some(conversation).map(string));
            let mode = p.text("permission_mode").map(|m| cut(m, 40));
            put("permissionMode", some(mode).map(string));
        }
    }

    let mut msg = vec![
        ("type".to_owned(), string("session.event")),
        ("id".to_owned(), string(id)),
        ("event".to_owned(), Value::Obj(ev)),
        (
            "agent".to_owned(),
            string(match agent {
                Agent::Claude => "claude",
                Agent::Codex => "codex",
            }),
        ),
    ];
    if let Some(cwd) = some(p.text("cwd")) {
        msg.push(("cwd".to_owned(), string(cwd)));
    }
    if let Some(seat) = &session.seat {
        msg.push(("rigSeat".to_owned(), string(seat)));
    }
    Some(Value::Obj(msg).stringify())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cuts_in_utf16_units() {
        assert_eq!(cut("abc", 2), "ab");
        assert_eq!(cut("é😀x", 3), "é😀");
        assert_eq!(cut("é😀x", 2), "é");
        assert_eq!(cut("ééé", 4), "ééé");
    }

    #[test]
    fn a_command_that_may_be_ledges_own_is_left_to_it() {
        for c in [
            "ledge who",
            "  ledge send A b",
            "\"ledge\" who",
            "le'dge' who",
            "ledger",
            "ledge",
        ] {
            assert!(may_be_ledge(c), "{c}");
        }
        for c in ["ls /w/ledge", "cd ledge && ls", "git status", ""] {
            assert!(!may_be_ledge(c), "{c}");
        }
    }

    #[test]
    fn a_session_needs_a_launch_or_a_seat() {
        let s = |v: &str| Some(v.to_owned());
        assert!(Session::from(None, None).is_none());
        assert!(Session::from(s(""), s("not a seat")).is_none());
        assert!(Session::from(s("l"), None).is_some());
        for seat in ["a@b", "dev-back@ledge-dev", "a.b_c-d@x"] {
            assert!(Session::from(None, s(seat)).is_some(), "{seat}");
        }
        for seat in ["@x", "a@", "a b@c", "a@b@c", "-a@b", "é@b"] {
            assert!(Session::from(None, s(seat)).is_none(), "{seat}");
        }
    }
}
