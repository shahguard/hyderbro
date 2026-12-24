use adblock::request::Request;

use crate::types::{CheckRequestInput, CheckRequestResult};

pub fn normalize_resource_type(resource_type: &str) -> &'static str {
    match resource_type.trim().to_ascii_lowercase().as_str() {
        "mainframe" | "main_frame" | "document" => "document",
        "subframe" | "sub_frame" => "subdocument",
        "stylesheet" | "css" => "stylesheet",
        "script" => "script",
        "image" | "img" => "image",
        "font" => "font",
        "object" => "object",
        "xhr" | "xmlhttprequest" => "xhr",
        "fetch" => "fetch",
        "ping" | "beacon" => "ping",
        "cspreport" | "csp_report" => "csp_report",
        "media" => "media",
        "websocket" => "websocket",
        _ => "other",
    }
}

pub fn build_adblock_request(input: &CheckRequestInput) -> Result<Request, String> {
    let rtype = normalize_resource_type(&input.resource_type);
    Request::new(&input.url, &input.source_url, rtype, "").map_err(|e| format!("{:?}", e))
}

pub fn check_network_request_with_engine(
    engine: &adblock::Engine,
    input: &CheckRequestInput,
) -> CheckRequestResult {
    match build_adblock_request(input) {
        Ok(req) => {
            let result = engine.check_network_request(&req);
            let matched = result.should_block();
            CheckRequestResult {
                matched,
                important: result.important,
                redirect: result.redirect,
                rewritten_url: result.rewritten_url,
                exception: result.exception.map(|e| e.raw_line.unwrap_or_else(|| "exception".to_string())),
                filter: result.filter.map(|f| f.raw_line.unwrap_or_else(|| "matched".to_string())),
                error: None,
            }
        }
        Err(err) => CheckRequestResult {
            matched: false,
            important: false,
            redirect: None,
            rewritten_url: None,
            exception: None,
            filter: None,
            error: Some(err),
        },
    }
}
