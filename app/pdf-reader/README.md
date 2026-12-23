# The maths reader

Bob's reader for PDFs and for a book's own source files, used by the Lab's **Digest into knowledge**. It keeps
equations whole, marks the ones it can't read for certain as `[equation not readable in this PDF]` instead of guessing,
and cuts a book into pieces that never break inside an equation, a derivation, a table or a block of code.

It is built to WebAssembly and ships as `../src/pdf-reader.wasm`, which `../src/pdf-reader.js` runs inside Bob's own
Node. The same file works on Windows, Mac and Linux, and nothing is installed.

## Where the code comes from

Everything under `src/agent/`, `src/pdf_layout.rs`, `src/page_pieces.rs`, `src/page_html.rs`, `src/mathml.rs`,
`src/fact_keys.rs` and `data/` is copied unchanged from Lightsmith (`crates/brain/src` and `crates/brain/data` of
MouseWurX/Lightsmith, pull request 186, commit `63cfa65779bd809d08960c48486dd8733710ffc6`, 23 December 2026), GPL-3.0-or-later.
`tests/golden/` is Lightsmith's test data for its document reader. Only `src/lib.rs` (the door Node calls),
`Cargo.toml`, `.cargo/config.toml`, `build.mjs` and `source-hash.mjs` are Bob's.

To take a newer Lightsmith reader: copy those files over again, run the tests, rebuild, and update the commit above.

## Build

    rustup target add wasm32-unknown-unknown
    cargo test --release          # Lightsmith's own tests for these files
    node build.mjs                # builds ../src/pdf-reader.wasm and BUILT-FROM.txt

`BUILT-FROM.txt` holds a hash of the sources. `npm test` (test/run-pdf-reader-test.js) fails when the sources and that
hash differ, so the Rust can't change without a new `.wasm`.

`lopdf` opens textbook PDFs locked with an empty password. WebAssembly has no random numbers here, and lopdf needs them
only to lock a PDF, never to open one (`.cargo/config.toml`).

## What the doors do

- `bob_read(kind, bytes)`: kind 1 PDF, 2 HTML, XHTML or CNXML, 3 reStructuredText, anything else plain text (LaTeX,
  Markdown). Answers `{"ok": true, "chars": n, "pieces": [[heading, text], ...]}` or `{"ok": false, "error": "..."}`.
- `bob_check(json)`: what a fact says in symbols that its passage doesn't (a formula not there whole, a lost minus sign,
  a name like C++ or Na+, an equation marked unreadable). Input `{"fields": [...], "unit": "", "passage": ""}`,
  answer `{"missing": [...]}`.

## How well it reads

Lightsmith's check against the publishers' own files (every one-line formula of the source looked for, whole, in the
reader's text): Prealgebra 2e 98.5%, Intermediate Algebra 2e 95.2%, Algebra and Trigonometry 2e 91.3%, Judson's
Abstract Algebra 88.1%. This build gives byte for byte the same pieces as Lightsmith's own build of the same commit on
the PDFs it was compared on.
