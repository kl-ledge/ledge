//! One message to the daemon over its local WebSocket: the handshake, one text frame, the close. Nothing it says is read.

use std::io::{Error, ErrorKind, Read, Result, Write};
use std::net::{Ipv4Addr, SocketAddr, TcpStream};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// `ledge hook`'s waits (hookFast.ts): a first try, one more when the daemon is slow to answer, never when it refuses.
const WAIT: Duration = Duration::from_millis(100);
const RETRY: Duration = Duration::from_millis(900);

/// Enough randomness for a loopback WebSocket, where the key and the mask protect nothing.
struct Noise(u64);

impl Noise {
    fn new() -> Noise {
        let t = SystemTime::now().duration_since(UNIX_EPOCH);
        let nanos = t.map_or(0, |d| d.as_nanos() as u64);
        Noise(nanos ^ (u64::from(std::process::id()) << 32))
    }

    fn next(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9e37_79b9_7f4a_7c15);
        let z = (self.0 ^ (self.0 >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
        z ^ (z >> 31)
    }

    /// Sixteen bytes in base64, as `Sec-WebSocket-Key` wants them.
    fn key(&mut self) -> String {
        const B64: &[u8] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut key: String = (0..21)
            .map(|_| B64[(self.next() % 64) as usize] as char)
            .collect();
        key.push_str("A==");
        key
    }
}

fn late(e: &Error) -> bool {
    matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock)
}

fn left(until: Instant) -> Result<Duration> {
    let d = until.saturating_duration_since(Instant::now());
    if d.is_zero() {
        Err(ErrorKind::TimedOut.into())
    } else {
        Ok(d)
    }
}

/// A connection past its handshake, within `wait`.
fn open(port: u16, token: Option<&str>, wait: Duration, noise: &mut Noise) -> Result<TcpStream> {
    let until = Instant::now() + wait;
    let addr = SocketAddr::from((Ipv4Addr::LOCALHOST, port));
    let mut s = TcpStream::connect_timeout(&addr, wait)?;
    s.set_nodelay(true)?;
    s.set_write_timeout(Some(WAIT))?;
    let auth = token.map_or(String::new(), |t| format!("Authorization: Bearer {t}\r\n"));
    let key = noise.key();
    s.write_all(
        format!(
            "GET / HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\
             Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n{auth}\r\n"
        )
        .as_bytes(),
    )?;
    let mut head = Vec::new();
    let mut buf = [0; 4096];
    while !head.windows(4).any(|w| w == b"\r\n\r\n") {
        s.set_read_timeout(Some(left(until)?))?;
        let n = s.read(&mut buf)?;
        if n == 0 || head.len() > 16_384 {
            return Err(Error::other("the daemon closed the handshake"));
        }
        head.extend_from_slice(&buf[..n]);
    }
    if !head.starts_with(b"HTTP/1.1 101 ") {
        let line = head.split(|b| *b == b'\r').next().unwrap_or_default();
        let line = String::from_utf8_lossy(line).into_owned();
        return Err(Error::other(format!("the daemon answered {line}")));
    }
    Ok(s)
}

fn frame(opcode: u8, body: &[u8], noise: &mut Noise, out: &mut Vec<u8>) {
    out.push(0x80 | opcode);
    match body.len() {
        n @ 0..=125 => out.push(0x80 | n as u8),
        n @ 126..=0xffff => {
            out.push(0x80 | 126);
            out.extend_from_slice(&(n as u16).to_be_bytes());
        }
        n => {
            out.push(0x80 | 127);
            out.extend_from_slice(&(n as u64).to_be_bytes());
        }
    }
    let mask = (noise.next() as u32).to_be_bytes();
    out.extend_from_slice(&mask);
    out.extend(body.iter().enumerate().map(|(i, b)| b ^ mask[i % 4]));
}

pub fn send(port: u16, token: Option<&str>, message: &str) -> Result<()> {
    let mut noise = Noise::new();
    let mut s = match open(port, token, WAIT, &mut noise) {
        Err(e) if late(&e) => open(port, token, RETRY, &mut noise),
        r => r,
    }
    .map_err(|e| {
        if late(&e) {
            Error::other("connect timeout")
        } else {
            e
        }
    })?;
    let mut out = Vec::with_capacity(message.len() + 32);
    frame(1, message.as_bytes(), &mut noise, &mut out);
    frame(8, &[], &mut noise, &mut out);
    s.write_all(&out)?;
    // The daemon greets each connection with everything it knows. Closing on unread data resets the connection, which could
    // take our message with it: what it says is read and dropped until it closes, for as long as `ledge hook` waits.
    let until = Instant::now() + WAIT;
    let mut sink = [0; 65_536];
    while let Ok(d) = left(until) {
        s.set_read_timeout(Some(d))?;
        if !matches!(s.read(&mut sink), Ok(n) if n > 0) {
            break;
        }
    }
    Ok(())
}
