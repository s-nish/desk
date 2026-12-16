//! A small built-in browser: one native WKWebView laid over a placeholder in
//! Desk's window. It is created when the browser opens and destroyed when it
//! closes, so it costs nothing otherwise. Pages get no access to Desk: picking
//! an element (design mode) reports back by navigating to a `desk-pick:` URL,
//! which is intercepted here and never loaded.
use serde_json::{json, Value};
use tauri::webview::{PageLoadEvent, WebviewBuilder};
use tauri::{AppHandle, Emitter, LogicalPosition, LogicalSize, Manager, Rect, Url, WebviewUrl};

/// Which page: the browser pane, or the X feed in the sidebar.
#[derive(Clone, Copy, PartialEq)]
pub enum Slot {
    Browser,
    X,
}

impl Slot {
    pub fn from(name: Option<&str>) -> Result<Self, String> {
        match name.unwrap_or("browser") {
            "browser" => Ok(Slot::Browser),
            "x" => Ok(Slot::X),
            other => Err(format!("Unknown page: {other}")),
        }
    }
}

/// One page per slot per Desk window, named after it ("browser" and "xfeed" for the main window).
fn label(window: &str, slot: Slot) -> String {
    let base = if slot == Slot::X { "xfeed" } else { "browser" };
    if window == crate::windows::MAIN { base.into() } else { format!("{base}-{window}") }
}

/// X turns some embedded WebKit views away; it gets Safari's own name.
const SAFARI: &str = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";

/// Sign-in popups (Google, Apple, X's own) must stay linked to the feed so they can
/// report back; everything else that asks for a new window goes to the default browser.
fn is_sign_in(url: &Url) -> bool {
    if url.scheme() == "about" {
        return true;
    }
    let host = url.host_str().unwrap_or("");
    let under = |d: &str| host == d || host.ends_with(&format!(".{d}"));
    host == "accounts.google.com" || host == "appleid.apple.com" || under("x.com") || under("twitter.com")
}

/// Pages a sign-in popup may show. Anything else (a popup opened blank by an ad, then
/// sent elsewhere) goes to the default browser instead of a chromeless Desk window.
fn popup_may_show(url: &Url) -> bool {
    if url.scheme() == "about" {
        return url.as_str() == "about:blank";
    }
    if url.scheme() != "https" {
        return false;
    }
    let host = url.host_str().unwrap_or("");
    let under = |d: &str| host == d || host.ends_with(&format!(".{d}"));
    host == "accounts.google.com" || host == "accounts.youtube.com" || host == "appleid.apple.com" || host == "idmsa.apple.com" || under("x.com") || under("twitter.com")
}

/// WebKit doesn't close a popup when its page calls window.close(); this asks Desk to.
const CLOSE_SHIM: &str = r#"(() => { if (window.opener) window.close = () => { location.href = "desk-close://popup"; }; })();"#;

static POPUPS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);

/// A small window for a sign-in popup, sharing the feed's web session.
fn sign_in_popup(app: &AppHandle, url: &Url, features: tauri::webview::NewWindowFeatures) -> Option<tauri::WebviewWindow> {
    let label = format!("xauth-{}", POPUPS.fetch_add(1, std::sync::atomic::Ordering::Relaxed));
    let closer = app.clone();
    let me = label.clone();
    tauri::WebviewWindowBuilder::new(app, &label, WebviewUrl::External("about:blank".parse().ok()?))
        .inner_size(500.0, 660.0)
        .center()
        .window_features(features)
        .user_agent(SAFARI)
        .initialization_script(CLOSE_SHIM)
        .on_navigation(move |u| {
            if u.scheme() != "desk-close" && popup_may_show(u) {
                return true;
            }
            // desk-close, or a page that isn't sign-in: close the popup (and open that page outside).
            open_outside(u);
            let (app, label) = (closer.clone(), me.clone());
            tauri::async_runtime::spawn(async move {
                if let Some(w) = app.get_webview_window(&label) {
                    let _ = w.close();
                }
            });
            false
        })
        .on_new_window(|u, _| {
            open_outside(&u);
            tauri::webview::NewWindowResponse::Deny
        })
        .title(url.host_str().unwrap_or("Sign in"))
        .build()
        .ok()
}

/// Opens a link in the default browser (a post's link).
fn open_outside(url: &Url) {
    if matches!(url.scheme(), "http" | "https") {
        let _ = std::process::Command::new("/usr/bin/open").arg(url.as_str()).spawn();
    }
}

/// Injected into every page: highlights the element under the pointer while
/// picking, and on click sends a description of it.
const PICKER: &str = r##"(() => {
  if (window.__deskPick) return;
  let on = false, box = null, last = null;
  const KEYS = ["display","position","width","height","margin","padding","color","background-color","background-image","font-family","font-size","font-weight","line-height","letter-spacing","text-align","border","border-radius","box-shadow","gap","flex-direction","justify-content","align-items","grid-template-columns","opacity","z-index"];
  const selector = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 5; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) { parts.unshift(s + "#" + CSS.escape(n.id)); break; }
      const cls = [...n.classList].slice(0, 2).map((c) => "." + CSS.escape(c)).join("");
      const sib = n.parentElement ? [...n.parentElement.children].filter((c) => c.tagName === n.tagName) : [];
      parts.unshift(s + cls + (sib.length > 1 ? `:nth-of-type(${sib.indexOf(n) + 1})` : ""));
    }
    return parts.join(" > ");
  };
  const show = (el) => {
    if (!box) { box = document.createElement("div"); box.style.cssText = "position:fixed;pointer-events:none;z-index:2147483647;border:2px solid #fff;outline:1px solid #000;background:rgba(255,255,255,.12);border-radius:3px;transition:all .05s"; document.documentElement.appendChild(box); }
    const r = el.getBoundingClientRect();
    Object.assign(box.style, { left: r.left + "px", top: r.top + "px", width: r.width + "px", height: r.height + "px", display: "block" });
  };
  const move = (e) => { if (!on) return; const el = e.target; if (el && el !== box && el !== last) { last = el; show(el); } };
  const click = (e) => {
    if (!on || !last) return;
    e.preventDefault(); e.stopPropagation();
    const el = last, cs = getComputedStyle(el), r = el.getBoundingClientRect();
    const styles = {};
    for (const k of KEYS) { const v = cs.getPropertyValue(k); if (v && v !== "none" && v !== "normal" && v !== "auto" && v !== "0px" && v !== "rgba(0, 0, 0, 0)") styles[k] = v; }
    const html = el.outerHTML.length > 4000 ? el.outerHTML.slice(0, 4000) + "…" : el.outerHTML;
    const data = { url: location.href, title: document.title, selector: selector(el), html, text: (el.innerText || "").trim().slice(0, 300), styles, size: [Math.round(r.width), Math.round(r.height)] };
    window.__deskPick(false);
    location.href = "desk-pick://element?d=" + encodeURIComponent(JSON.stringify(data));
  };
  const key = (e) => { if (on && e.key === "Escape") { window.__deskPick(false); location.href = "desk-pick://cancel"; } };
  window.__deskPick = (state) => {
    on = state; last = null;
    if (box) box.style.display = "none";
    document.documentElement.style.cursor = on ? "crosshair" : "";
  };
  addEventListener("mousemove", move, true);
  addEventListener("click", click, true);
  addEventListener("keydown", key, true);
})();"##;

fn parse(url: &str) -> Result<Url, String> {
    let url = url.trim();
    let full = if url.contains("://") || url.starts_with("about:") { url.to_string() } else if url.starts_with("localhost") || url.starts_with("127.") { format!("http://{url}") } else { format!("https://{url}") };
    let parsed = Url::parse(&full).map_err(|e| format!("Not a web address: {e}"))?;
    if !matches!(parsed.scheme(), "http" | "https" | "about") {
        return Err("Only http and https pages open in Desk's browser.".into());
    }
    Ok(parsed)
}

fn state(app: &AppHandle, window: &str, slot: Slot, url: &Url, loading: bool) {
    let event = if slot == Slot::X { "xfeed-state" } else { "browser-state" };
    let _ = app.emit_to(window, event, json!({ "url": url.as_str(), "loading": loading }));
}

/// Opens (or navigates) the browser over the given rectangle, in CSS pixels.
pub fn open(app: &AppHandle, window: &str, slot: Slot, url: &str, x: f64, y: f64, width: f64, height: f64) -> Result<(), String> {
    let url = parse(url)?;
    if !crate::windows::is_desk(window) {
        return Err("Not one of Desk's windows.".into());
    }
    if let Some(view) = app.get_webview(&label(window, slot)) {
        view.navigate(url).map_err(|e| e.to_string())?;
        return bounds(app, window, slot, x, y, width, height, true);
    }
    let host = app.get_window(window).ok_or("Desk's window isn't open.")?;
    if slot == Slot::X {
        let (load, popups) = (app.clone(), app.clone());
        let w = window.to_string();
        // Sign-in popups open beside Desk, linked to the feed; links in posts open in the
        // default browser. The feed itself stays put.
        let builder = WebviewBuilder::new(label(window, slot), WebviewUrl::External(url))
            .user_agent(SAFARI)
            .on_new_window(move |url, features| {
                if is_sign_in(&url) {
                    if let Some(window) = sign_in_popup(&popups, &url, features) {
                        return tauri::webview::NewWindowResponse::Create { window };
                    }
                }
                open_outside(&url);
                tauri::webview::NewWindowResponse::Deny
            })
            .on_page_load(move |_, payload| state(&load, &w, slot, payload.url(), payload.event() == PageLoadEvent::Started));
        host.add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(width.max(1.0), height.max(1.0)))
            .map_err(|e| e.to_string())?;
        return Ok(());
    }
    let (nav, load, title) = (app.clone(), app.clone(), app.clone());
    let (w1, w2, w3) = (window.to_string(), window.to_string(), window.to_string());
    let builder = WebviewBuilder::new(label(window, slot), WebviewUrl::External(url))
        .initialization_script(PICKER)
        .on_navigation(move |url| {
            if url.scheme() != "desk-pick" {
                return true;
            }
            let picked: Value = url
                .query_pairs()
                .find(|(k, _)| k == "d")
                .and_then(|(_, v)| serde_json::from_str(&v).ok())
                .unwrap_or(Value::Null);
            let _ = nav.emit_to(w1.as_str(), "browser-pick", picked);
            false
        })
        .on_page_load(move |_, payload| state(&load, &w2, slot, payload.url(), payload.event() == PageLoadEvent::Started))
        .on_document_title_changed(move |_, t| {
            let _ = title.emit_to(w3.as_str(), "browser-title", t);
        });
    host
        .add_child(builder, LogicalPosition::new(x, y), LogicalSize::new(width.max(1.0), height.max(1.0)))
        .map_err(|e| e.to_string())?;
    Ok(())
}

pub fn bounds(app: &AppHandle, window: &str, slot: Slot, x: f64, y: f64, width: f64, height: f64, visible: bool) -> Result<(), String> {
    let Some(view) = app.get_webview(&label(window, slot)) else { return Ok(()) };
    view.set_bounds(Rect { position: LogicalPosition::new(x, y).into(), size: LogicalSize::new(width.max(1.0), height.max(1.0)).into() })
        .map_err(|e| e.to_string())?;
    if visible && width > 1.0 && height > 1.0 { view.show() } else { view.hide() }.map_err(|e| e.to_string())
}

/// Back, forward, reload, or design mode on and off.
pub fn command(app: &AppHandle, window: &str, slot: Slot, action: &str) -> Result<(), String> {
    let Some(view) = app.get_webview(&label(window, slot)) else { return Ok(()) };
    let js = match action {
        "back" => "history.back()",
        "forward" => "history.forward()",
        "reload" => "location.reload()",
        "pick" => "window.__deskPick && window.__deskPick(true)",
        "unpick" => "window.__deskPick && window.__deskPick(false)",
        _ => return Err(format!("Unknown browser action: {action}")),
    };
    view.eval(js).map_err(|e| e.to_string())
}

/// Destroys the page and its web process.
pub fn close(app: &AppHandle, window: &str, slot: Slot) -> Result<(), String> {
    match app.get_webview(&label(window, slot)) {
        Some(view) => view.close().map_err(|e| e.to_string()),
        None => Ok(()),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn sign_in_popups_stay_in_desk() {
        let ok = |u: &str| is_sign_in(&Url::parse(u).unwrap());
        assert!(ok("https://accounts.google.com/gsi/select?x=1") && ok("https://appleid.apple.com/auth") && ok("https://api.x.com/a") && ok("about:blank"));
        assert!(!ok("https://example.com/") && !ok("https://evilx.com/") && !ok("https://google.com.evil.io/"));
    }

    #[test]
    fn popups_only_show_sign_in_pages() {
        let ok = |u: &str| popup_may_show(&Url::parse(u).unwrap());
        assert!(ok("about:blank") && ok("https://accounts.google.com/o/oauth2") && ok("https://appleid.apple.com/auth") && ok("https://x.com/i/flow/login"));
        assert!(!ok("https://evil.example/login") && !ok("http://x.com/") && !ok("about:srcdoc") && !ok("data:text/html,hi") && !ok("https://evilx.com/"));
    }

    #[test]
    fn parses_typed_addresses() {
        assert_eq!(parse("localhost:3000").unwrap().as_str(), "http://localhost:3000/");
        assert_eq!(parse("example.com/a").unwrap().as_str(), "https://example.com/a");
        assert!(parse("file:///etc/passwd").is_err());
        assert!(parse("javascript:alert(1)").is_err());
    }
}
