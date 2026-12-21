#![cfg(feature = "cli")]

use sigmx::client;
use std::{fs, path::Path, process::Command};

fn run(dir: &Path, args: &[&str], success: bool) -> String {
    let output = Command::new(env!("CARGO_BIN_EXE_sigmx"))
        .current_dir(dir)
        .args(args)
        .output()
        .unwrap();
    let error = String::from_utf8(output.stderr).unwrap();
    assert_eq!(output.status.success(), success, "{args:?}: {error}");
    if success {
        String::from_utf8(output.stdout).unwrap()
    } else {
        error
    }
}

#[test]
fn installed_client_modes_write_the_exact_embedded_assets() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    for (mode, source) in [
        ("standalone", client::STANDALONE),
        ("standalone-all", client::STANDALONE_ALL),
    ] {
        run(root, &["client", mode, "日本語/app.js"], true);
        assert_eq!(
            fs::read_to_string(root.join("日本語/app.js")).unwrap(),
            source
        );
    }
    run(root, &["client", "unpack", "vendor"], true);
    assert_eq!(
        fs::read_to_string(root.join("vendor/kernel/index.js")).unwrap(),
        client::file("kernel/index.js").unwrap()
    );
    fs::write(root.join("file"), "original").unwrap();
    assert!(run(root, &["entry", "--out", "file/sub/app.js"], false).contains("file/sub"));
    for mode in ["standalone", "standalone-all", "unpack"] {
        assert!(run(root, &["client", mode, "file/sub"], false).contains("file/sub"));
    }
    assert_eq!(fs::read_to_string(root.join("file")).unwrap(), "original");
}

#[test]
fn scan_and_entry_support_project_roots_custom_plugins_and_output_paths() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    fs::create_dir(root.join("site")).unwrap();
    fs::write(
        root.join("site/page.tpl"),
        r#"<p hx-text="$名前" hx-upper="$name" hx-badge></p>"#,
    )
    .unwrap();
    fs::write(
        root.join("site/local.js"),
        "export const upper = attribute({ name: 'upper' })",
    )
    .unwrap();
    let code = run(
        root,
        &[
            "scan",
            "page.tpl",
            "--root",
            "site",
            "--prefix",
            "hx-",
            "--ext",
            ".tpl",
            "--always",
            "signals, on",
            "--from",
            "sigmx",
            "--custom",
            "upper=local.js,badge=b.js:attribute:badge,go=go.js:action:go,save=save.js:handler:save",
        ],
        true,
    );
    for name in ["text", "signals", "upper", "on", "badge"] {
        assert!(code.contains(name), "{code}");
    }
    run(
        root,
        &[
            "entry",
            "--root",
            "site",
            "--preset",
            "minimal",
            "--from",
            "./vendor",
            "--plugin",
            "extra=./extra.js",
            "--expose",
            "none",
            "--out",
            "assets/boot.js",
        ],
        true,
    );
    let entry = fs::read_to_string(root.join("site/assets/boot.js")).unwrap();
    assert!(entry.contains("minimal"));
    assert!(entry.contains("./extra.js"));
    assert!(!entry.contains("window."));
    let auto = run(
        root,
        &[
            "entry",
            "site/page.tpl",
            "--prefix",
            "hx-",
            "--event-prefix",
            "one-,two-",
            "--expose",
            "dashboard",
        ],
        true,
    );
    assert!(auto.contains("dashboard"));
    assert!(auto.contains("one-"));
    assert!(run(root, &["entry"], true).contains("sigmx"));
}

#[test]
fn discovery_and_diagnostics_use_the_expected_exit_codes() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    assert_eq!(run(root, &[], true), run(root, &["help"], true));
    assert!(run(root, &["version"], true).contains(client::VERSION));
    for (args, reason) in [
        (vec!["other"], "unknown command"),
        (vec!["client"], "client needs"),
        (vec!["scan", "--root"], "needs a value"),
        (vec!["scan", "--bad"], "unknown option"),
        (vec!["entry", "--plugin", "bad"], "--plugin entries"),
        (vec!["scan", "--custom", "bad"], "--custom entries"),
        (vec!["scan", "--custom", "x=p:bad:y"], "unknown plugin kind"),
    ] {
        assert!(run(root, &args, false).contains(reason));
    }
}
