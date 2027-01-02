//! `ledge-hook [codex] <Event>`: what `ledge hook [codex] <Event>` does for Claude Code's and Codex's tool calls, without Node. An agent runs
//! two hooks per tool call; with twenty agents at work, twenty Nodes starting together slowed the whole machine down.
//!
//! It only knows the frequent, simple case: a tool call of a session Ledge launched, or of an OpenRig seat. Everything else
//! (a question, a message, an image, a payload it does not read as JavaScript would) goes to `ledge hook` with the same
//! stdin. Like it, this never fails the agent: nothing on stderr, exit 0 whatever happens.

mod event;
mod json;
mod send;

use event::{message, Agent, Session};
use std::env;
use std::fs::OpenOptions;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::process::{exit, Command, Stdio};
use std::time::{SystemTime, UNIX_EPOCH};

/// The daemon's port when `LEDGE_PORT` names none (the protocol's PROTOCOL_PORT; the parity test holds them equal).
const PORT: u16 = 47831;

fn main() {
    // A bug here must not fail the tool call, nor let the shell start `ledge hook` on a stdin already read.
    std::panic::set_hook(Box::new(|_| exit(0)));
    let mut args: Vec<String> = env::args().skip(1).take(2).collect();
    if args.first().is_some_and(|a| a == "--version") {
        println!("ledge-hook {} port {PORT}", env!("CARGO_PKG_VERSION"));
        return;
    }
    let var = |k: &str| env::var(k).ok().filter(|v| !v.is_empty());
    // As guarded in the settings, an agent without a shell would pass the command's other words too: only these count.
    let (agent, launched) = if args.first().is_some_and(|a| a == "codex") {
        // A Codex hook may run under the app-server several sessions share, whose environment is another session's: there,
        // only the variable set for this thread says whose it is (codexLedgeId in hook.ts).
        let own = var("LEDGE_CODEX_HOOK_SESSION");
        let launched = own.or_else(|| var("LEDGE_CODEX_SESSION").filter(|_| !under_app_server()));
        (Agent::Codex, launched)
    } else {
        args.truncate(1);
        (Agent::Claude, var("LEDGE_SESSION"))
    };
    let event = args.last().cloned().unwrap_or_default();
    let session = Session::from(launched, var("OPENRIG_SESSION_NAME"));
    let (Some(session), Some(dir)) = (session, ledge_dir()) else {
        return hand_over(&args, None);
    };
    let mut stdin = Vec::new();
    let _ = std::io::stdin().read_to_end(&mut stdin);
    let now = iso_now();
    let text = std::str::from_utf8(&stdin).ok();
    let Some(msg) = text.and_then(|t| message(agent, &event, t, &session, &now)) else {
        return hand_over(&args, Some(&stdin));
    };
    if let Err(e) = send::send(port(), token(&dir).as_deref(), &msg) {
        log(&dir, &format!("hook {} dropped: {e}", args.join(" ")));
    }
}

/// Runs `ledge hook` in our place, with the stdin already read when there is one; its answer goes to the agent.
fn hand_over(args: &[String], stdin: Option<&[u8]>) {
    let input = if stdin.is_some() {
        Stdio::piped()
    } else {
        Stdio::inherit()
    };
    let child = Command::new("ledge")
        .arg("hook")
        .args(args)
        .stdin(input)
        .stderr(Stdio::null())
        .spawn();
    let Ok(mut child) = child else { return };
    if let (Some(mut pipe), Some(bytes)) = (child.stdin.take(), stdin) {
        let _ = pipe.write_all(bytes);
    }
    let _ = child.wait();
}

/// Whether one of the processes above is Codex's shared app-server, read as `underCodexDaemon` (hook.ts) does.
fn under_app_server() -> bool {
    let mut pid = std::process::id().to_string();
    for _ in 0..8 {
        let Ok(stat) = std::fs::read(format!("/proc/{pid}/stat")) else {
            return false;
        };
        // The parent's pid is the second field after "(comm)", which may itself hold spaces.
        let stat = String::from_utf8_lossy(&stat);
        let fields = stat.rsplit_once(") ").map_or("", |(_, rest)| rest);
        pid = match fields.split(' ').nth(1) {
            Some(p) if p != "0" && p != "1" => p.to_owned(),
            _ => return false,
        };
        let Ok(cmdline) = std::fs::read(format!("/proc/{pid}/cmdline")) else {
            return false;
        };
        if cmdline.split(|b| *b == 0).any(|a| a == b"app-server") {
            return true;
        }
    }
    false
}

fn ledge_dir() -> Option<PathBuf> {
    match env::var_os("LEDGE_HOME") {
        Some(d) => Some(d.into()),
        None => env::var_os("HOME")
            .filter(|h| !h.is_empty())
            .map(|h| Path::new(&h).join(".ledge")),
    }
}

fn port() -> u16 {
    env::var("LEDGE_PORT")
        .ok()
        .filter(|p| p.bytes().all(|b| b.is_ascii_digit()))
        .and_then(|p| p.parse().ok())
        .filter(|p| *p > 0)
        .unwrap_or(PORT)
}

/// The daemon's token, when the file holds one: 64 hexadecimal digits. Never logged.
fn token(dir: &Path) -> Option<String> {
    let raw = std::fs::read_to_string(dir.join("token")).ok()?;
    let t = raw.trim();
    (t.len() == 64 && t.bytes().all(|b| b.is_ascii_hexdigit())).then(|| t.to_owned())
}

fn log(dir: &Path, line: &str) {
    let file = OpenOptions::new()
        .create(true)
        .append(true)
        .open(dir.join("daemon.log"));
    if let Ok(mut f) = file {
        let _ = f.write_all(format!("{} | {line}\n", iso_now()).as_bytes());
    }
}

fn iso_now() -> String {
    let t = SystemTime::now().duration_since(UNIX_EPOCH);
    iso(t.map_or(0, |d| d.as_millis() as u64))
}

/// `Date.toISOString()` for milliseconds since 1970 (the civil date from days, in the proleptic Gregorian calendar).
fn iso(ms: u64) -> String {
    let (secs, ms) = (ms / 1000, ms % 1000);
    let (days, s) = (secs / 86_400, secs % 86_400);
    let z = days + 719_468;
    let era = z / 146_097;
    let doe = z % 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + u64::from(month <= 2);
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{ms:03}Z",
        s / 3600,
        s / 60 % 60,
        s % 60
    )
}

#[cfg(test)]
mod tests {
    use super::iso;

    #[test]
    fn writes_dates_as_javascript() {
        for (ms, want) in [
            (0, "1970-01-01T00:00:00.000Z"),
            (951_782_400_000, "2000-02-29T00:00:00.000Z"),
            (1_798_761_599_999, "2026-12-31T23:59:59.999Z"),
            (1_798_761_600_000, "2027-01-01T00:00:00.000Z"),
        ] {
            assert_eq!(iso(ms), want);
        }
    }
}
