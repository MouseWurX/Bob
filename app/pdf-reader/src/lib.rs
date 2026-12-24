// Bob's maths-safe book reader. The reading code (agent/, pdf_layout.rs, page_pieces.rs, page_html.rs, mathml.rs and
// data/) is Lightsmith's (MouseWurX/Lightsmith, crates/brain), copied without change; README.md names the commit.
// This file is the only part written for Bob: a small door that src/pdf-reader.js calls from Node.
//
// The rules the reader keeps: an equation is never guessed (one it can't read comes out as
// "[equation not readable in this PDF]"), equations drawn as shapes are marked, and the pieces are never cut inside
// an equation, a derivation, a table or a block of code.
#![allow(dead_code, clippy::all)]

pub mod agent {
    pub mod doc_text;
    pub mod pdf_glyphs;
}
pub mod fact_keys;
pub mod mathml;
pub mod page_html;
pub mod page_pieces;
pub mod pdf_layout;

use serde_json::{json, Value};

/// What a book's bytes are: 1 PDF, 2 a web page or the publisher's own XML (HTML, XHTML, CNXML), 3 reStructuredText,
/// anything else plain text (Markdown, LaTeX).
pub fn read(kind: u32, bytes: &[u8]) -> Value {
    let text = match kind {
        1 => pdf_layout::pdf_text(bytes),
        2 => Ok(page_html::html_text(&String::from_utf8_lossy(bytes))),
        3 => Ok(page_pieces::rst_text(&String::from_utf8_lossy(bytes))),
        _ => Ok(String::from_utf8_lossy(bytes).into_owned()),
    };
    match text {
        Ok(t) => {
            let pieces: Vec<Value> = page_pieces::pieces(&t).into_iter().map(|(h, b)| json!([h, b])).collect();
            json!({ "ok": true, "chars": t.chars().count(), "pieces": pieces })
        }
        Err(e) => json!({ "ok": false, "error": e }),
    }
}

/// What a fact (its thing, property, value and scope, and its unit) says in symbols that its passage doesn't: a
/// formula not in the passage whole, a number that lost its minus sign, a name like C++ or Na+, an equation the reader
/// marked as unreadable. Input {"fields": [...], "unit": "", "passage": ""}; answer {"missing": [...]}.
pub fn check(input: &[u8]) -> Value {
    let v: Value = serde_json::from_slice(input).unwrap_or(Value::Null);
    let fields: Vec<String> = v["fields"].as_array().map(|a| a.iter().map(|x| x.as_str().unwrap_or("").to_string()).collect()).unwrap_or_default();
    let refs: Vec<&str> = fields.iter().map(String::as_str).collect();
    json!({ "missing": fact_keys::not_in(&refs, v["unit"].as_str().unwrap_or(""), v["passage"].as_str().unwrap_or("")) })
}

// ---------------------------------------------------------------- the door for WebAssembly

static mut OUT: Vec<u8> = Vec::new();

/// Room for `n` bytes the caller fills in; free it with `bob_free`.
#[no_mangle]
pub extern "C" fn bob_alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n.max(1));
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[no_mangle]
pub unsafe extern "C" fn bob_free(p: *mut u8, n: usize) {
    drop(Vec::from_raw_parts(p, 0, n.max(1)));
}

/// Reads the `n` bytes at `p` as `kind` (see `read`). The answer is UTF-8 JSON at `bob_out()`, `bob_out_len()` long,
/// kept until the next call.
#[no_mangle]
pub unsafe extern "C" fn bob_read(kind: u32, p: *const u8, n: usize) -> usize {
    let bytes = std::slice::from_raw_parts(p, n);
    let out = serde_json::to_vec(&read(kind, bytes)).unwrap_or_default();
    #[allow(static_mut_refs)]
    {
        OUT = out;
        OUT.len()
    }
}

/// `check` for the JSON at `p`, answered like `bob_read`.
#[no_mangle]
pub unsafe extern "C" fn bob_check(p: *const u8, n: usize) -> usize {
    let out = serde_json::to_vec(&check(std::slice::from_raw_parts(p, n))).unwrap_or_default();
    #[allow(static_mut_refs)]
    {
        OUT = out;
        OUT.len()
    }
}

#[no_mangle]
pub unsafe extern "C" fn bob_out() -> *const u8 {
    #[allow(static_mut_refs)]
    OUT.as_ptr()
}
