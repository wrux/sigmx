//! Exercise the production Worker adapter with Fetch objects from the JS host.
use sigmx::{worker as adapter, Event};
use wasm_bindgen::prelude::*;
use worker::{web_sys, Request, Response};

#[wasm_bindgen]
pub async fn handle(route: &str, input: web_sys::Request) -> Result<web_sys::Response, JsValue> {
    let mut req = Request::from(input);
    let response: worker::Result<Response> = match route {
        "client" => adapter::serve_client(&req),
        "html" => adapter::html(sigmx::html("你好").selector("#out").status(201)),
        "signals" if adapter::is_sigmx_request(&req) => {
            match adapter::read_signals::<serde_json::Value>(&mut req).await {
                Ok(data) => adapter::json(sigmx::json(data)),
                Err(e) => adapter::error(&e),
            }
        }
        "events" => adapter::events(events()),
        "stream" => {
            let (tx, rx) = sigmx::stream::channel();
            for event in events() {
                tx.send(event);
            }
            adapter::stream(rx)
        }
        "channel" => adapter::channel().map(|(tx, res)| {
            for event in events() {
                tx.send(event);
            }
            res
        }),
        "run" => adapter::run(|tx| async move {
            for event in events() {
                tx.send(event);
            }
        }),
        _ => adapter::html(sigmx::html("").status(404)),
    };
    response
        .map(Into::into)
        .map_err(|e| JsValue::from_str(&e.to_string()))
}

fn events() -> [Event; 2] {
    ["ไทย 📝", "日本語"].map(|s| Event::new("message").line("text", s))
}
