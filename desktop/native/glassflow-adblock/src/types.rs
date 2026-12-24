use napi_derive::napi;
use serde::{Deserialize, Serialize};

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckRequestInput {
    pub url: String,
    pub source_url: String,
    pub resource_type: String,
}

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckRequestResult {
    pub matched: bool,
    pub important: bool,
    pub redirect: Option<String>,
    pub rewritten_url: Option<String>,
    pub exception: Option<String>,
    pub filter: Option<String>,
    pub error: Option<String>,
}

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CosmeticResourcesResult {
    pub hide_selectors: Vec<String>,
    pub procedural_actions: Vec<String>,
    pub exceptions: Vec<String>,
    pub injected_script: String,
    pub generichide: bool,
}

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct EngineStats {
    pub engine_id: u32,
    pub rule_count: u32,
    pub list_count: u32,
    pub serialized_bytes: u32,
    pub requests_checked: f64,
    pub requests_blocked: f64,
    pub requests_redirected: f64,
    pub avg_check_micros: f64,
}

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FilterLoadResult {
    pub success: bool,
    pub rule_count: u32,
    pub list_count: u32,
    pub compile_ms: f64,
    pub error: Option<String>,
}

#[napi(object)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ResourceDefinition {
    pub name: String,
    pub aliases: Vec<String>,
    pub mime: String,
    pub content_base64: String,
}
