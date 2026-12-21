//! The scanner: detection rules, custom plugins, generated modules.

use sigmx::scan::{
    self, custom_plugin_meta, mentions, plugins_module, CustomPlugin, Entry, Kind, Options,
    PluginMeta, Source,
};
use std::fs;

fn meta(name: &str, kind: Kind) -> PluginMeta {
    PluginMeta {
        export: name.into(),
        name: name.into(),
        kind,
        from: "sigmx/plugins".into(),
        module: None,
        literal: false,
        args: vec![],
    }
}
fn prefixes() -> Vec<String> {
    vec!["data-".into()]
}

#[test]
fn directive_detection_respects_boundaries() {
    let on = meta("on", Kind::Attribute);
    assert!(mentions(r#"<b data-on:click="x">"#, &on, &prefixes()));
    assert!(mentions("<b data-on__once=\"x\">", &on, &prefixes()));
    assert!(mentions("data-on", &on, &prefixes()));
    assert!(!mentions(r#"<b data-on-intersect="x">"#, &on, &prefixes()));
    assert!(!mentions("xdata-on=", &on, &prefixes()));
    assert!(mentions("<b hx-on=\"x\">", &on, &["hx-".to_owned()]));
    // Rust source: maud attribute names.
    assert!(mentions(
        "input data-bind:q data-on:input=\"$searching = true\";",
        &meta("bind", Kind::Attribute),
        &prefixes()
    ));
}

#[test]
fn function_and_handler_detection() {
    let get = meta("get", Kind::Action);
    assert!(mentions("@get('/x')", &get, &prefixes()));
    assert!(mentions("@get ('/x')", &get, &prefixes()));
    assert!(!mentions("@getx('/x')", &get, &prefixes()));
    assert!(!mentions("user@get.com", &get, &prefixes()));
    let toast = meta("toast", Kind::Handler);
    assert!(mentions("Event::custom(\"toast\")", &toast, &prefixes()));
    assert!(mentions("'sigmx-toast'", &toast, &prefixes()));
    assert!(mentions("\"my-app-toast\"", &toast, &prefixes()));
    assert!(!mentions("toast", &toast, &prefixes()));
    assert!(!mentions("'toaster'", &toast, &prefixes()));
}

#[test]
fn custom_plugin_metadata_is_read_from_source() {
    let src = r#"
import { attribute } from 'sigmx';
export const upper = attribute({
  name: 'upper',
  value: 'required',
  mount({ el, evaluate, effect }) { effect(() => { el.textContent = String(evaluate()).toUpperCase(); }); },
});
export const mask2: AttributePlugin = attribute({ name: 'mask2', literal: true, args: ['a', "b"], mount() {} })
export const shout = action({ name: 'shout', call() {} });
export const toast = handler({ name: 'toast', handle() {} });
"#;
    let m = custom_plugin_meta("upper", src, "./plugins.js").unwrap();
    assert_eq!(
        (m.name.as_str(), m.kind, m.literal, m.from.as_str()),
        ("upper", Kind::Attribute, false, "./plugins.js")
    );
    let m = custom_plugin_meta("mask2", src, "x").unwrap();
    assert_eq!(
        (m.name.as_str(), m.literal, m.args.clone()),
        ("mask2", true, vec!["a".to_owned(), "b".to_owned()])
    );
    assert_eq!(
        custom_plugin_meta("shout", src, "x").unwrap().kind,
        Kind::Action
    );
    assert_eq!(
        custom_plugin_meta("toast", src, "x").unwrap().kind,
        Kind::Handler
    );
    assert!(custom_plugin_meta("missing", src, "x").is_none());
}

#[test]
fn selection_follows_implied_dependencies_and_always() {
    let known = scan::builtin_plugins(&Source::default());
    let sel = scan::select_plugins(
        &["<button data-on:click=\"@get('/x')\">".to_owned()],
        known.clone(),
        &prefixes(),
        &[],
        &[],
    );
    let names: Vec<&str> = sel.plugins.iter().map(|p| p.export.as_str()).collect();
    assert_eq!(names, vec!["applyElements", "applyState", "httpGet", "on"]);
    assert_eq!(sel.reasons["applyElements"], "httpGet");
    assert_eq!(sel.reasons["on"], "used");
    assert!(sel.unused.contains(&"bind".to_owned()));
    let sel = scan::select_plugins(
        &[String::new()],
        known,
        &prefixes(),
        &["signals".to_owned()],
        &[],
    );
    assert_eq!(sel.reasons["signals"], "always");
    assert_eq!(sel.plugins.len(), 1);
}

#[test]
fn scans_a_project_and_generates_modules() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir_all(root.join("src/views")).unwrap();
    fs::create_dir_all(root.join("assets/js")).unwrap();
    fs::create_dir_all(root.join("target")).unwrap();
    fs::write(
        root.join("src/views/page.rs"),
        "html! { input data-bind:q; b data-shout=\"$q\" {} }",
    )
    .unwrap();
    fs::write(
        root.join("src/notes.txt"),
        "data-text ignored: not a scanned extension",
    )
    .unwrap();
    fs::write(root.join("target/junk.rs"), "data-text").unwrap();
    fs::write(
        root.join("assets/js/shout.js"),
        "export const shout = attribute({ name: 'shout', mount() {} });",
    )
    .unwrap();

    let mut o = Options {
        root: root.to_path_buf(),
        ..Options::default()
    };
    o.include = vec!["src".into()];
    o.from = Source::Dir("./vendor/sigmx".into());
    o.out = Some("public/sigmx.js".into());
    o.custom = vec![CustomPlugin::new("shout", "assets/js/shout.js")];
    let sel = scan::scan(&o).unwrap();
    let names: Vec<&str> = sel.plugins.iter().map(|p| p.export.as_str()).collect();
    assert_eq!(names, vec!["bind", "shout"]);
    assert_eq!(sel.files.len(), 1);

    let module = plugins_module(&sel);
    assert!(module.starts_with("import { bind } from \"./vendor/sigmx/plugins/directives/two-way-bind.js\"\nimport { shout } from \"../assets/js/shout.js\"\nexport const plugins = [bind, shout]\n"));
    assert!(module.contains("\"shout\": \"used\""));

    let entry = Entry::selection(sel, o.from.clone()).module();
    assert!(entry.starts_with("import { createSigmx } from \"./vendor/sigmx/kernel/index.js\";\n"));
    assert!(entry.contains("const plugins = [bind, shout];\nexport const sigmx = createSigmx({ plugins });\nglobalThis[\"sigmx\"] = sigmx;\n"));

    let mut e = Entry::preset("essentials", Source::Package("sigmx".into()));
    e.prefix = vec!["data-".into(), "datastar-".into()];
    e.event_prefix = vec!["sigmx-".into(), "datastar-".into()];
    e.expose = None;
    assert_eq!(
        e.module(),
        "import { createSigmx } from \"sigmx\";\nimport { essentials } from \"sigmx/presets/essentials\";\nconst plugins = [...essentials];\nexport const sigmx = createSigmx({ plugins, prefix: [\"data-\", \"datastar-\"], eventPrefix: [\"sigmx-\", \"datastar-\"] });\n"
    );
}

#[test]
fn relative_specifiers() {
    use std::path::Path;
    assert_eq!(
        scan::relative_specifier(Path::new("/p/public"), Path::new("/p/public/js/x.js")),
        "./js/x.js"
    );
    assert_eq!(
        scan::relative_specifier(Path::new("/p/public"), Path::new("/p/assets/x.js")),
        "../assets/x.js"
    );
    assert_eq!(
        scan::relative_specifier(Path::new("/p"), Path::new("/p/x.js")),
        "./x.js"
    );
}

#[test]
fn the_builtin_table_matches_the_client() {
    let all = scan::builtin_plugins(&Source::default());
    assert!(all.len() >= 50, "{} plugins", all.len());
    let get = all.iter().find(|p| p.export == "httpGet").unwrap();
    assert_eq!((get.name.as_str(), get.kind), ("get", Kind::Action));
    let mask = all.iter().find(|p| p.export == "mask").unwrap();
    assert!(mask.literal);
    let apply = all.iter().find(|p| p.export == "applyElements").unwrap();
    assert_eq!(
        (apply.name.as_str(), apply.kind),
        ("patch-elements", Kind::Handler)
    );
    // Every module a preset imports is in the embedded tree.
    for name in ["all", "essentials", "minimal"] {
        assert!(sigmx::client::file(&format!("presets/{name}.js")).is_some());
    }
}

#[test]
fn custom_plugins_can_be_declared_forced_and_added_to_any_entry() {
    let dir = tempfile::tempdir().unwrap();
    let root = dir.path();
    fs::create_dir_all(root.join("src")).unwrap();
    fs::create_dir_all(root.join("js")).unwrap();
    fs::write(root.join("src/page.rs"), "html! { p data-text=\"$x\" {} }").unwrap();
    // Not in the `export const x = attribute({...})` shape, so its metadata is declared.
    fs::write(
        root.join("js/toast.js"),
        "const def = { type: 'handler', name: 'toast', handle() {} };\nexport { def as toast };",
    )
    .unwrap();
    fs::write(
        root.join("js/shout.js"),
        "export const shout = attribute({ name: 'shout', mount() {} });",
    )
    .unwrap();

    let mut o = Options {
        root: root.to_path_buf(),
        ..Options::default()
    };
    o.include = vec!["src".into()];
    o.from = Source::Dir("./vendor/sigmx".into());
    o.out = Some("public/sigmx.js".into());
    o.custom = vec![
        CustomPlugin::new("toast", "js/toast.js")
            .named("toast", Kind::Handler)
            .always(),
        CustomPlugin::new("shout", "js/shout.js"), // unused by the source, so left out
    ];
    let sel = scan::scan(&o).unwrap();
    let names: Vec<&str> = sel.plugins.iter().map(|p| p.export.as_str()).collect();
    assert_eq!(names, vec!["text", "toast"]);
    assert_eq!(sel.reasons["toast"], "always");
    assert!(sel.unused.contains(&"shout".to_owned()));
    assert_eq!(sel.plugins[1].from, "../js/toast.js");

    // Undeclared and unparseable is an error that says what to do.
    o.custom = vec![CustomPlugin::new("toast", "js/toast.js")];
    let err = scan::scan(&o).unwrap_err().to_string();
    assert!(err.contains("CustomPlugin::named"), "{err}");

    let entry = Entry::preset("essentials", Source::Dir("./vendor/sigmx".into()))
        .plugin("shout", "./js/shout.js")
        .plugin("toast", "./js/toast.js")
        .append("sigmx.use({ type: 'attribute', name: 'inline', mount({ el }) { el.hidden = true; } });");
    assert_eq!(
        entry.module(),
        "import { createSigmx } from \"./vendor/sigmx/kernel/index.js\";\n\
         import { essentials } from \"./vendor/sigmx/presets/essentials.js\";\n\
         import { shout } from \"./js/shout.js\";\n\
         import { toast } from \"./js/toast.js\";\n\
         const plugins = [...essentials, shout, toast];\n\
         export const sigmx = createSigmx({ plugins });\n\
         globalThis[\"sigmx\"] = sigmx;\n\
         sigmx.use({ type: 'attribute', name: 'inline', mount({ el }) { el.hidden = true; } });\n"
    );
    let entry = Entry::selection(sel, o.from.clone()).plugin("toast", "../js/toast.js");
    let module = entry.module();
    assert_eq!(
        module.matches("toast").count(),
        3,
        "an extra already selected is not duplicated:\n{module}"
    );
}

#[test]
fn dir_entries_import_each_builtin_from_its_own_module() {
    let known = scan::builtin_plugins(&Source::Dir("./vendor/sigmx".into()));
    let src = "<form data-on:submit=\"@post('/x')\"><input data-bind:q data-on:input=\"@get('/y')\"></form>".to_owned();
    let sel = scan::select_plugins(std::slice::from_ref(&src), known, &prefixes(), &[], &[]);
    let entry = Entry::selection(sel.clone(), Source::Dir("./vendor/sigmx".into())).module();
    assert!(!entry.contains("plugins/index.js"), "{entry}");
    // Two functions from one module share an import line, and every line names a real module.
    assert!(
        entry.contains(
            "import { httpGet, httpPost } from \"./vendor/sigmx/plugins/functions/request.js\";\n"
        ),
        "{entry}"
    );
    assert!(entry.contains("import { applyElements } from \"./vendor/sigmx/plugins/server-events/apply-elements.js\";\n"), "{entry}");
    assert!(
        entry.contains(
            "import { bind } from \"./vendor/sigmx/plugins/directives/two-way-bind.js\";\n"
        ),
        "{entry}"
    );
    for line in entry
        .lines()
        .filter(|l| l.starts_with("import {") && l.contains("./vendor/sigmx/plugins/"))
    {
        let path = line
            .split('"')
            .nth(1)
            .unwrap()
            .trim_start_matches("./vendor/sigmx/");
        assert!(
            sigmx::client::file(path).is_some(),
            "{path} is not in the embedded tree"
        );
    }
    // Only the selected modules are imported: one line per distinct module, no more.
    let modules: std::collections::BTreeSet<&str> = sel
        .plugins
        .iter()
        .filter_map(|p| p.module.as_deref())
        .collect();
    let import_lines = entry
        .lines()
        .filter(|l| l.contains("./vendor/sigmx/plugins/"))
        .count();
    assert_eq!(import_lines, modules.len());
    assert_eq!(
        scan::plugins_module(&sel)
            .matches("./vendor/sigmx/plugins/")
            .count(),
        modules.len()
    );

    // A package entry keeps the tree-shakeable index.
    let known = scan::builtin_plugins(&Source::Package("sigmx".into()));
    let sel = scan::select_plugins(&[src], known, &prefixes(), &[], &[]);
    let entry = Entry::selection(sel, Source::Package("sigmx".into())).module();
    assert!(entry.contains("import { applyElements, applyState, bind, httpGet, httpPost, on } from \"sigmx/plugins\";\n"), "{entry}");
}

#[test]
fn incomplete_or_empty_metadata_is_not_a_plugin() {
    for body in ["name:'ok', note:'日本語", "name:''})", "name:variable})"] {
        let source = format!("export const x = handler({{{body}");
        assert!(custom_plugin_meta("x", &source, "./x").is_none(), "{body}");
    }
    for kind in [Kind::Handler, Kind::Action, Kind::Attribute] {
        assert!(!mentions("@()", &meta("", kind), &[String::new()]));
    }
}

#[test]
fn metadata_ignores_other_identifiers_and_dynamic_values() {
    let source = r#"
        const reexport = 1, exported = 2;
        export const xyz = action({});
        export const x = other({});
        export const x = attributeFactory({});
        export const x = handler(config);
        export const x = action({surname:'wrong', names:[], name:'ไทย',
            nonliteral:true, literals:true, literal:false, args:['名前',unknown,'q']});
    "#;
    let m = custom_plugin_meta("x", source, "./x").unwrap();
    assert_eq!(m.name, "ไทย");
    assert_eq!(m.args, ["名前", "q"]);
    assert!(!m.literal);
    let dynamic = "export const x = handler({name:'toast', args: f([])})";
    assert!(custom_plugin_meta("x", dynamic, "x")
        .unwrap()
        .args
        .is_empty());
    assert!(custom_plugin_meta("x", "export const x;", "x").is_none());
    assert!(!mentions(
        "a.toast' a-toast'",
        &meta("toast", Kind::Handler),
        &prefixes()
    ));
}

#[test]
fn configured_plugins_and_import_paths_keep_their_metadata() {
    for (kind, name) in [
        (Kind::Attribute, "attribute"),
        (Kind::Action, "action"),
        (Kind::Handler, "handler"),
    ] {
        assert_eq!(kind.as_str(), name);
    }
    let c = CustomPlugin::from(("upper", "x.js"))
        .literal(true)
        .args(["value"]);
    assert!(c.literal);
    assert_eq!(c.args, ["value"]);
    assert_eq!(Source::Package("sigmx".into()).plugins(), "sigmx/plugins");
    assert_eq!(
        Source::Dir("./vendor/".into()).plugins(),
        "./vendor/plugins/index.js"
    );
    assert_eq!(
        scan::relative_specifier("app/out".as_ref(), "app/a/../js/x.js".as_ref()),
        "../js/x.js"
    );
    assert_eq!(
        scan::implied("boost"),
        ["httpGet", "httpPost", "applyElements", "applyState"]
    );
}

#[test]
fn scan_walk_skips_hidden_and_build_directories() {
    let temp = tempfile::tempdir().unwrap();
    let root = temp.path();
    for name in [".cache", "target", "node_modules", "src"] {
        fs::create_dir(root.join(name)).unwrap();
        fs::write(root.join(name).join("app.rs"), "data-text").unwrap();
    }
    let mut found = vec![];
    scan::walk(root, &[".rs".into()], &mut found);
    assert_eq!(found, [root.join("src/app.rs")]);
}

#[test]
fn braces_in_plugin_strings_and_comments_do_not_change_the_definition_boundary() {
    let source = r#"export const x = attribute({
        // don't count this }
        note: "escaped \" }", /* } */
        name:'ไทย', example: '{', template: `{`
    })"#;
    assert_eq!(custom_plugin_meta("x", source, "./x").unwrap().name, "ไทย");
}
