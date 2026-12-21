//! The runtime-free stream, polled the way a Workers response body polls it: a fresh waker for
//! every chunk, and a future that only remembers the waker of its first poll.

use futures_core::Stream;
use sigmx::stream::drive;
use std::future::Future;
use std::pin::Pin;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::task::{Context, Poll, Wake, Waker};
use std::time::{Duration, Instant};

/// Like `worker::Delay`: the waker is captured once, on the first poll, and woken from elsewhere.
struct OneShotSleep {
    started: bool,
    done: Arc<AtomicBool>,
}

impl OneShotSleep {
    fn new() -> Self {
        OneShotSleep {
            started: false,
            done: Arc::new(AtomicBool::new(false)),
        }
    }
}

impl Future for OneShotSleep {
    type Output = ();
    fn poll(mut self: Pin<&mut Self>, cx: &mut Context<'_>) -> Poll<()> {
        if !self.started {
            self.started = true;
            let waker = cx.waker().clone();
            let done = self.done.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_millis(5));
                done.store(true, Ordering::SeqCst);
                waker.wake();
            });
            return Poll::Pending;
        }
        if self.done.load(Ordering::SeqCst) {
            Poll::Ready(())
        } else {
            Poll::Pending
        }
    }
}

struct Flag(AtomicBool);
impl Wake for Flag {
    fn wake(self: Arc<Self>) {
        self.0.store(true, Ordering::SeqCst);
    }
}

#[test]
fn one_shot_wakers_reach_every_pull() {
    let mut stream = drive(|w| async move {
        for i in 0..3 {
            OneShotSleep::new().await;
            w.patch_signals(format!(r#"{{"i":{i}}}"#));
        }
    });
    let mut events = Vec::new();
    loop {
        // Each pull gets its own waker, as a JS ReadableStream's pull does.
        let flag = Arc::new(Flag(AtomicBool::new(false)));
        let waker = Waker::from(flag.clone());
        match Pin::new(&mut stream).poll_next(&mut Context::from_waker(&waker)) {
            Poll::Ready(Some(e)) => events.push(e.lines[0].clone()),
            Poll::Ready(None) => break,
            Poll::Pending => {
                let start = Instant::now();
                while !flag.0.load(Ordering::SeqCst) {
                    assert!(
                        start.elapsed() < Duration::from_secs(2),
                        "a wake never reached this pull"
                    );
                    std::thread::sleep(Duration::from_millis(1));
                }
            }
        }
    }
    assert_eq!(
        events,
        vec![
            r#"signals {"i":0}"#,
            r#"signals {"i":1}"#,
            r#"signals {"i":2}"#
        ]
    );
}

#[test]
fn cloned_writers_keep_a_channel_alive_until_the_last_close() {
    use sigmx::stream::{channel, chunks};
    let (writer, rx) = channel();
    let other = writer.clone();
    let mut bytes = Box::pin(chunks::<_, ()>(rx));
    let flag = Arc::new(Flag(AtomicBool::new(false)));
    let waker = Waker::from(flag.clone());
    let mut cx = Context::from_waker(&waker);
    assert!(bytes.as_mut().poll_next(&mut cx).is_pending());
    assert!(writer.patch_elements("<p>東京</p>"));
    assert!(flag.0.load(Ordering::SeqCst));
    writer.close();
    assert!(!other.is_closed());
    assert!(other.remove_elements("#post"));
    assert!(other.remove_signals(["user.draft"]));
    assert!(other.execute_script("void 0"));
    other.close();
    for expected in [
        "elements <p>東京</p>",
        "selector #post\ndata: mode remove",
        r#"signals {"user":{"draft":null}}"#,
        "void 0",
    ] {
        let Poll::Ready(Some(Ok(chunk))) = bytes.as_mut().poll_next(&mut cx) else {
            panic!("missing {expected}")
        };
        let text = String::from_utf8(chunk).unwrap();
        assert!(text.contains(expected), "{text}");
        assert!(text.ends_with("\n\n"));
    }
    assert!(matches!(
        bytes.as_mut().poll_next(&mut cx),
        Poll::Ready(None)
    ));
    let (writer, rx) = channel();
    drop(rx);
    assert!(writer.is_closed());
    assert!(!writer.patch_signals("{}"));
}

#[test]
fn cancelling_a_pending_stream_releases_the_reader_before_a_late_wake() {
    let mut delayed = None;
    let slot = &mut delayed;
    let mut rx = drive(|writer| {
        std::future::poll_fn(move |cx| {
            assert!(!writer.is_closed());
            *slot = Some(cx.waker().clone());
            Poll::Pending
        })
    });
    let reader = Arc::new(Flag(AtomicBool::new(false)));
    let waker = Waker::from(reader.clone());
    assert!(Pin::new(&mut rx)
        .poll_next(&mut Context::from_waker(&waker))
        .is_pending());
    drop(rx);
    drop(waker);
    assert_eq!(Arc::strong_count(&reader), 1);
    delayed.unwrap().wake();
    assert!(!reader.0.load(Ordering::SeqCst));
}
