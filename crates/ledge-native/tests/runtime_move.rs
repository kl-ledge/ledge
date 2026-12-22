//! An update of Ledge Desktop on Windows, end to end, with the runtime the installer carries: the daemon of the build
//! before is stopped over the protocol (`daemon.stop`, with the token) and this build's starts from its own copy. Runs
//! where `LEDGE_TEST_RUNTIME` names a runtime folder `scripts/windows-runtime/assemble.mjs` made (the `runtime` job of
//! .github/workflows/windows.yml); elsewhere it says so and passes.

#[cfg(windows)]
#[test]
fn an_update_moves_the_daemon_to_the_new_build() {
    use ledge_native::native::RuntimeSource;
    use ledge_native::runtime;
    use ledge_native::supervisor::{windows_ops, Backoff, DaemonState, Supervisor};
    use std::net::TcpStream;
    use std::os::windows::process::CommandExt;
    use std::path::{Path, PathBuf};
    use std::process::{Command, Stdio};
    use std::sync::{Arc, Mutex};
    use std::time::{Duration, Instant};

    let Some(bundle) = std::env::var_os("LEDGE_TEST_RUNTIME").map(PathBuf::from) else {
        eprintln!("LEDGE_TEST_RUNTIME is not set: no assembled runtime, nothing to run");
        return;
    };
    const PORT: u16 = 47861;
    let tmp = std::env::temp_dir().join(format!("ledge-move-{}", std::process::id()));
    let (home, root, profile) = (tmp.join("home"), tmp.join("runtime"), tmp.join("profile"));
    for d in [&home, &profile] {
        std::fs::create_dir_all(d).unwrap();
    }
    // The daemon inherits these: its folder, its port, and a profile of its own for the hooks `setup` writes.
    std::env::set_var("LEDGE_HOME", &home);
    std::env::set_var("LEDGE_PORT", PORT.to_string());
    std::env::set_var("USERPROFILE", &profile);

    let until = |what: &str, secs: u64, f: &dyn Fn() -> bool| {
        let t = Instant::now();
        while !f() {
            assert!(
                t.elapsed() < Duration::from_secs(secs),
                "timed out waiting for {what}"
            );
            std::thread::sleep(Duration::from_millis(100));
        }
    };
    let answers = || TcpStream::connect(("127.0.0.1", PORT)).is_ok();
    let images_under = |dir: &Path| {
        runtime::running_images()
            .into_iter()
            .filter(|i| runtime::under(i, dir))
            .count()
    };

    // The build before: its copy (renamed, as an older stamp would name it), its daemon started the way Desktop starts one.
    let staged = runtime::stage(&bundle, &root).unwrap();
    let old_core = root.join("core-0.0.0+before");
    std::fs::rename(&staged.core, &old_core).unwrap();
    let old_rt = runtime::core_runtime(&old_core);
    let old = Command::new(&old_rt.node)
        .arg(&old_rt.cli)
        .arg("daemon")
        .current_dir(&home)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(0x0800_0000) // CREATE_NO_WINDOW
        .spawn()
        .unwrap();
    until("the old daemon", 60, &|| {
        answers() && home.join("daemon.pid").is_file()
    });

    // This build launches: it copies its runtime, finds the old daemon, moves it.
    let states = Arc::new(Mutex::new(Vec::new()));
    let seen = states.clone();
    let ops = windows_ops(
        Some(RuntimeSource::Bundled(bundle.clone())),
        Some(root.clone()),
        home.clone(),
        PORT,
        Box::new(move |s| seen.lock().unwrap().push(s)),
    );
    // A daemon that ends after the move is not started again during the test.
    let slow = Backoff {
        min: Duration::from_secs(600),
        max: Duration::from_secs(600),
        stable: Duration::from_secs(600),
        poll: Duration::from_millis(250),
        silent: Duration::from_secs(60),
    };
    let s = Supervisor::start(ops, slow);
    let new_core = staged.core.clone();
    let old = Mutex::new(old);
    until("the old daemon to stop", 120, &|| {
        matches!(old.lock().unwrap().try_wait(), Ok(Some(_)))
    });
    until("this build's daemon", 60, &|| {
        s.state() == Some(DaemonState::Running) && images_under(&new_core) > 0
    });
    assert_eq!(
        images_under(&old_core),
        0,
        "nothing runs from the old copy any more"
    );
    let log = std::fs::read_to_string(home.join("daemon.log")).unwrap_or_default();
    assert!(log.contains("moving it to this one"), "{log}");
    assert!(!log.contains("could not be sent"), "{log}");
    // A move is no crash: the page never showed « stopped ».
    let st = states.lock().unwrap().clone();
    assert!(
        !st.iter().any(|x| matches!(x, DaemonState::Stopped { .. })),
        "{st:?}"
    );
    // Setup ran with this build's copy: the hooks name its node.exe (with forward slashes, as setup writes them).
    let claude =
        std::fs::read_to_string(profile.join(".claude").join("settings.json")).unwrap_or_default();
    let node = new_core
        .join("node.exe")
        .to_string_lossy()
        .replace('\\', "/")
        .to_lowercase();
    assert!(claude.to_lowercase().contains(&node), "{claude}");

    // The next launch removes the old copy, which nothing runs from now.
    let removed = runtime::prune(&root, &[new_core.as_path()], &runtime::running_images());
    assert!(
        removed
            .iter()
            .any(|(n, e)| n == "core-0.0.0+before" && e.is_none()),
        "{removed:?}"
    );

    // Ends this test's daemon (and only it): its pid file names it.
    if let Ok(pid) = std::fs::read_to_string(home.join("daemon.pid")) {
        let _ = Command::new("taskkill")
            .args(["/PID", pid.trim(), "/T", "/F"])
            .output();
    }
    let _ = std::fs::remove_dir_all(&tmp);
}

#[cfg(not(windows))]
#[test]
fn an_update_moves_the_daemon_to_the_new_build() {
    eprintln!("Windows only");
}
