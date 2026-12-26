// Runs the solution program (src/main.rs) on each case in tests/examples/ (NN.in -> NN.out) and checks what it prints.
//   cargo test        (add -- --nocapture to see every case's line)
// Output is compared line by line, ignoring spaces at line ends and blank lines at the end. A case that runs longer than
// 20 seconds counts as a fail and is stopped (the owner set 20 s on Nov 30). Each line shows how long the case took.
use std::fs;
use std::io::{Read, Write};
use std::process::{Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

fn norm(t: &str) -> String {
    let s = t.replace("\r\n", "\n");
    let v: Vec<&str> = s.split('\n').map(|l| l.trim_end()).collect();
    v.join("\n").trim_end_matches('\n').to_string()
}

fn short(t: &str) -> String { t.chars().take(200).collect() }

#[test]
fn examples() {
    let dir = concat!(env!("CARGO_MANIFEST_DIR"), "/tests/examples");
    let mut names: Vec<String> = fs::read_dir(dir).expect("tests/examples is not there")
        .filter_map(|e| e.ok()).filter_map(|e| e.file_name().into_string().ok())
        .filter(|n| n.ends_with(".in")).collect();
    names.sort();
    let mut fails = 0;
    for (i, n) in names.iter().enumerate() {
        let input = fs::read_to_string(format!("{}/{}", dir, n)).unwrap();
        let want = fs::read_to_string(format!("{}/{}", dir, n.replace(".in", ".out"))).unwrap_or_default();
        let t0 = Instant::now();
        let mut ch = Command::new(env!("CARGO_BIN_EXE_solution"))
            .stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null()).spawn().expect("the solution did not start");
        let mut si = ch.stdin.take().unwrap();
        let feed = thread::spawn(move || { let _ = si.write_all(input.as_bytes()); });
        let mut so = ch.stdout.take().unwrap();
        let reader = thread::spawn(move || { let mut s = String::new(); let _ = so.read_to_string(&mut s); s });
        let mut why = String::new();
        loop {
            match ch.try_wait() {
                Ok(Some(st)) => { if !st.success() { why = format!("it stopped with {}", st); } break; }
                Ok(None) => {
                    if t0.elapsed() > Duration::from_secs(20) { let _ = ch.kill(); let _ = ch.wait(); why = "took longer than 20 s".into(); break; }
                    thread::sleep(Duration::from_millis(2));
                }
                Err(e) => { why = format!("error: {}", e); break; }
            }
        }
        let _ = feed.join();
        let got = reader.join().unwrap_or_default();
        let ms = t0.elapsed().as_millis();
        if why.is_empty() && norm(&got) == norm(&want) { println!("PASS case {} ({} ms)", i + 1, ms); }
        else {
            fails += 1;
            if why.is_empty() { why = format!("expected {:?}, got {:?}", short(&norm(&want)), short(&norm(&got))); }
            println!("FAIL case {} ({} ms): {}", i + 1, ms, why);
        }
    }
    println!("{} passed, {} failed", names.len() - fails, fails);
    assert!(fails == 0, "{} of {} cases failed", fails, names.len());
}
