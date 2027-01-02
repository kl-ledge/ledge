//! JSON as JavaScript reads and writes it, so the event sent is the one `ledge hook` would send. Whatever JavaScript would
//! treat in a way this does not reproduce (a lone surrogate, a repeated or numeric key, an extreme number) is refused: the
//! caller then leaves the call to `ledge hook`.

/// Nesting past this is refused rather than risking the stack.
const DEPTH_MAX: usize = 100;

#[derive(Debug, Clone, PartialEq)]
pub enum Value {
    Null,
    Bool(bool),
    /// The number as `JSON.stringify` writes it.
    Num(String),
    Str(String),
    Arr(Vec<Value>),
    /// In the order of the text, as JavaScript keeps string keys.
    Obj(Vec<(String, Value)>),
}

impl Value {
    pub fn get(&self, key: &str) -> Option<&Value> {
        match self {
            Value::Obj(fields) => fields.iter().find(|(k, _)| k == key).map(|(_, v)| v),
            _ => None,
        }
    }

    /// The string under `key`, when there is one.
    pub fn text(&self, key: &str) -> Option<&str> {
        match self.get(key) {
            Some(Value::Str(s)) => Some(s),
            _ => None,
        }
    }

    pub fn write(&self, out: &mut String) {
        match self {
            Value::Null => out.push_str("null"),
            Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
            Value::Num(n) => out.push_str(n),
            Value::Str(s) => write_str(s, out),
            Value::Arr(items) => {
                out.push('[');
                for (i, v) in items.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    v.write(out);
                }
                out.push(']');
            }
            Value::Obj(fields) => {
                out.push('{');
                for (i, (k, v)) in fields.iter().enumerate() {
                    if i > 0 {
                        out.push(',');
                    }
                    write_str(k, out);
                    out.push(':');
                    v.write(out);
                }
                out.push('}');
            }
        }
    }

    pub fn stringify(&self) -> String {
        let mut out = String::new();
        self.write(&mut out);
        out
    }
}

fn write_str(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// The value, or `None` when the text is not JSON or holds something only JavaScript should read.
pub fn parse(text: &str) -> Option<Value> {
    let mut p = Parser { text, at: 0 };
    let v = p.value(0)?;
    p.space();
    (p.at == text.len()).then_some(v)
}

struct Parser<'a> {
    text: &'a str,
    at: usize,
}

impl Parser<'_> {
    fn peek(&self) -> Option<u8> {
        self.text.as_bytes().get(self.at).copied()
    }

    fn space(&mut self) {
        while matches!(self.peek(), Some(b' ' | b'\t' | b'\n' | b'\r')) {
            self.at += 1;
        }
    }

    fn eat(&mut self, b: u8) -> Option<()> {
        (self.peek()? == b).then(|| self.at += 1)
    }

    fn word(&mut self, word: &str, v: Value) -> Option<Value> {
        self.text[self.at..].starts_with(word).then(|| {
            self.at += word.len();
            v
        })
    }

    fn value(&mut self, depth: usize) -> Option<Value> {
        if depth > DEPTH_MAX {
            return None;
        }
        self.space();
        match self.peek()? {
            b'n' => self.word("null", Value::Null),
            b't' => self.word("true", Value::Bool(true)),
            b'f' => self.word("false", Value::Bool(false)),
            b'"' => self.string().map(Value::Str),
            b'[' => self.array(depth),
            b'{' => self.object(depth),
            _ => self.number(),
        }
    }

    fn array(&mut self, depth: usize) -> Option<Value> {
        self.at += 1;
        let mut items = Vec::new();
        self.space();
        if self.eat(b']').is_some() {
            return Some(Value::Arr(items));
        }
        loop {
            items.push(self.value(depth + 1)?);
            self.space();
            if self.eat(b']').is_some() {
                return Some(Value::Arr(items));
            }
            self.eat(b',')?;
        }
    }

    fn object(&mut self, depth: usize) -> Option<Value> {
        self.at += 1;
        let mut fields: Vec<(String, Value)> = Vec::new();
        self.space();
        if self.eat(b'}').is_some() {
            return Some(Value::Obj(fields));
        }
        loop {
            self.space();
            let key = self.string()?;
            // JavaScript moves numeric keys first, and `__proto__` is no ordinary key once copied.
            if key == "__proto__" || (!key.is_empty() && key.bytes().all(|b| b.is_ascii_digit())) {
                return None;
            }
            self.space();
            self.eat(b':')?;
            fields.push((key, self.value(depth + 1)?));
            self.space();
            if self.eat(b'}').is_some() {
                break;
            }
            self.eat(b',')?;
        }
        let mut keys: Vec<&str> = fields.iter().map(|(k, _)| k.as_str()).collect();
        keys.sort_unstable();
        if keys.windows(2).any(|w| w[0] == w[1]) {
            return None;
        }
        Some(Value::Obj(fields))
    }

    fn digits(&mut self) -> Option<()> {
        let from = self.at;
        while matches!(self.peek(), Some(b'0'..=b'9')) {
            self.at += 1;
        }
        (self.at > from).then_some(())
    }

    fn number(&mut self) -> Option<Value> {
        let from = self.at;
        let _ = self.eat(b'-');
        if self.eat(b'0').is_none() {
            self.digits()?;
        }
        if self.eat(b'.').is_some() {
            self.digits()?;
        }
        if matches!(self.peek(), Some(b'e' | b'E')) {
            self.at += 1;
            if matches!(self.peek(), Some(b'+' | b'-')) {
                self.at += 1;
            }
            self.digits()?;
        }
        let n: f64 = self.text[from..self.at].parse().ok()?;
        if n == 0.0 {
            return Some(Value::Num("0".into()));
        }
        // Between these bounds both languages write the shortest digits without an exponent.
        (1e-6..1e21)
            .contains(&n.abs())
            .then(|| Value::Num(n.to_string()))
    }

    fn hex4(&mut self) -> Option<u32> {
        let h = self.text.get(self.at..self.at + 4)?;
        if !h.bytes().all(|b| b.is_ascii_hexdigit()) {
            return None;
        }
        self.at += 4;
        u32::from_str_radix(h, 16).ok()
    }

    fn string(&mut self) -> Option<String> {
        self.eat(b'"')?;
        let mut out = String::new();
        loop {
            let from = self.at;
            while !matches!(self.peek()?, b'"' | b'\\' | 0..=0x1f) {
                self.at += 1;
            }
            out.push_str(&self.text[from..self.at]);
            let stop = self.peek()?;
            self.at += 1;
            if stop == b'"' {
                return Some(out);
            }
            if stop != b'\\' {
                return None;
            }
            let escape = self.peek()?;
            self.at += 1;
            out.push(match escape {
                b'"' => '"',
                b'\\' => '\\',
                b'/' => '/',
                b'b' => '\u{8}',
                b'f' => '\u{c}',
                b'n' => '\n',
                b'r' => '\r',
                b't' => '\t',
                b'u' => {
                    let mut code = self.hex4()?;
                    if (0xd800..0xdc00).contains(&code) {
                        self.eat(b'\\')?;
                        self.eat(b'u')?;
                        let low = self.hex4()?;
                        if !(0xdc00..0xe000).contains(&low) {
                            return None;
                        }
                        code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                    }
                    // A lone low surrogate is no `char`: refused here.
                    char::from_u32(code)?
                }
                _ => return None,
            });
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn round(text: &str) -> Option<String> {
        parse(text).map(|v| v.stringify())
    }

    #[test]
    fn writes_what_javascript_writes() {
        for (text, want) in [
            (
                r#" { "b" : [ 1 , true , null ] , "a" : "x" } "#,
                r#"{"b":[1,true,null],"a":"x"}"#,
            ),
            (
                "[1.0,-0,1e3,0.10,12345678901234567890,1e-6]",
                "[1,0,1000,0.1,12345678901234567000,0.000001]",
            ),
            (
                r#""\u00e9\ud83d\ude00\/\u0007\b\f""#,
                "\"é😀/\\u0007\\b\\f\"",
            ),
            ("\"\u{2028}\u{7f}\"", "\"\u{2028}\u{7f}\""),
            ("{}", "{}"),
            ("[]", "[]"),
        ] {
            assert_eq!(round(text).as_deref(), Some(want), "{text}");
        }
    }

    #[test]
    fn refuses_what_is_not_json_or_only_javascript_should_read() {
        for text in [
            "",
            "{",
            "[1,]",
            "{\"a\":1,}",
            "01",
            "1.",
            ".5",
            "+1",
            "1e",
            "nul",
            "\"a",
            "\"\n\"",
            "{} x",
            "'a'",
            "\"\\x\"",
            r#""\ud83d""#,
            r#""\ude00""#,
            r#""\u+123""#,
            r#"{"a":1,"a":2}"#,
            r#"{"1":1}"#,
            r#"{"__proto__":1}"#,
            "1e400",
            "1e-7",
            "\u{feff}{}",
        ] {
            assert_eq!(round(text), None, "{text}");
        }
        let deep = "[".repeat(100_000);
        assert_eq!(round(&deep), None);
    }
}
