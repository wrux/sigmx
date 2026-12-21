#![cfg(feature = "http")]

use http::{Request, Response};
use serde_json::{json, Value};
use sigmx::{html, http as adapter, sse, Event, PatchMode, SignalsError};

#[test]
fn mixed_case_json_and_query_lists_keep_unicode() {
    let (parts, ()) = Request::builder()
        .method("POST")
        .header("Content-Type", "Application/JSON; charset=utf-8")
        .header("Sigmx-Request", "true")
        .body(())
        .unwrap()
        .into_parts();
    assert!(adapter::is_sigmx_request(&parts.headers));
    let data = json!({"名前":"ไทย 📝 العربية"});
    assert_eq!(
        adapter::read_signals::<Value>(&parts, data.to_string().as_bytes()).unwrap(),
        data
    );
    assert_eq!(
        adapter::read_signals::<Value>(&parts, b"\xff")
            .unwrap_err()
            .status,
        400
    );
    let (parts, ()) = Request::builder()
        .method("DELETE")
        .uri("/?q=a&q=b&q=c&city=%E6%9D%B1%E4%BA%AC")
        .body(())
        .unwrap()
        .into_parts();
    assert!(!adapter::is_sigmx_request(&parts.headers));
    assert_eq!(
        adapter::read_signals::<Value>(&parts, b"ignored").unwrap(),
        json!({"q":["a","b","c"],"city":"東京"})
    );
}

#[test]
fn converted_responses_preserve_body_status_and_patch_options() {
    let page: Response<String> = html("<p>你好</p>")
        .selector("#out")
        .mode(PatchMode::Append)
        .status(201)
        .into();
    assert_eq!(page.status(), 201);
    assert_eq!(page.headers()["sigmx-selector"], "#out");
    assert_eq!(page.headers()["sigmx-mode"], "append");
    assert_eq!(page.body(), "<p>你好</p>");
    assert_eq!(sigmx::json(json!({})).headers().len(), 1);
    let reply: Response<String> = sigmx::json(json!({"q":"ไทย"}))
        .only_if_missing(true)
        .status(202)
        .into();
    assert_eq!(reply.status(), 202);
    assert_eq!(reply.headers()["sigmx-only-if-missing"], "true");
    assert_eq!(reply.body(), r#"{"q":"ไทย"}"#);
    let event = Event::new("ping").line("value", "one\rtwo");
    let single: Response<String> = event.clone().into();
    let events: Response<String> = sse([event]).status(203).into();
    assert_eq!(events.status(), 203);
    assert_eq!(events.headers()["content-type"], "text/event-stream");
    assert_eq!(single.body(), events.body());
    let problem = SignalsError::bad_request("check \"name\"\\\t\r\x01\nagain");
    let message = problem.to_string();
    let error: Response<String> = problem.into();
    assert_eq!(error.status(), 400);
    assert_eq!(
        serde_json::from_str::<Value>(error.body()).unwrap()["error"],
        message
    );
}

#[cfg(feature = "client")]
#[test]
fn client_response_revalidates_without_resending_the_bundle() {
    let initial = adapter::client_response(None);
    assert_eq!(initial.status(), 200);
    assert_eq!(initial.body(), sigmx::client::STANDALONE);
    let etag = initial.headers()["etag"].to_str().unwrap();
    let cached = adapter::client_response(Some(&format!("W/{etag}")));
    assert_eq!(cached.status(), 304);
    assert_eq!(cached.headers()["etag"], etag);
    assert!(cached.body().is_empty());
}

#[test]
fn invalid_response_metadata_fails_closed() {
    for invalid in [
        html("private").selector("#out\nother"),
        html("private").status(0),
    ] {
        let reply: Response<String> = invalid.into();
        assert_eq!(reply.status(), 500);
        assert!(reply.body().is_empty());
        assert!(reply.headers().is_empty());
    }
}
