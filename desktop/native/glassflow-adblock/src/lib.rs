pub mod cosmetic;
pub mod engine;
pub mod filter_manager;
pub mod request;
pub mod resources;
pub mod types;

use napi::bindgen_prelude::*;
use napi_derive::napi;

use crate::engine::{
    check_request as engine_check_request, create_managed_engine, deserialize_engine_bytes,
    dispose_managed_engine, get_cosmetics, get_hidden_selectors, get_stats,
    load_filters_into_engine, serialize_engine_bytes,
};
use crate::types::{
    CheckRequestInput, CheckRequestResult, CosmeticResourcesResult, EngineStats, FilterLoadResult,
    ResourceDefinition,
};

#[napi]
pub fn create_engine() -> u32 {
    create_managed_engine()
}

#[napi]
pub fn dispose_engine(engine_id: u32) -> bool {
    dispose_managed_engine(engine_id)
}

#[napi]
pub fn load_filter_lists(
    engine_id: u32,
    filter_lists: Vec<String>,
    custom_resources: Option<Vec<ResourceDefinition>>,
) -> FilterLoadResult {
    let res = custom_resources.unwrap_or_default();
    load_filters_into_engine(engine_id, &filter_lists, &res)
}

#[napi]
pub fn check_request(engine_id: u32, input: CheckRequestInput) -> Result<CheckRequestResult> {
    engine_check_request(engine_id, &input)
        .map_err(|e| Error::new(Status::GenericFailure, e))
}

#[napi]
pub fn get_cosmetic_resources(engine_id: u32, url: String) -> Result<CosmeticResourcesResult> {
    get_cosmetics(engine_id, &url).map_err(|e| Error::new(Status::GenericFailure, e))
}

#[napi]
pub fn hidden_class_id_selectors(
    engine_id: u32,
    classes: Vec<String>,
    ids: Vec<String>,
    exceptions: Vec<String>,
) -> Result<Vec<String>> {
    get_hidden_selectors(engine_id, &classes, &ids, &exceptions)
        .map_err(|e| Error::new(Status::GenericFailure, e))
}

#[napi]
pub fn get_resource_replacement(
    engine_id: u32,
    url: String,
    source_url: String,
    resource_type: String,
) -> Result<Option<String>> {
    let res = engine_check_request(
        engine_id,
        &CheckRequestInput {
            url,
            source_url,
            resource_type,
        },
    )
    .map_err(|e| Error::new(Status::GenericFailure, e))?;
    Ok(res.redirect)
}

#[napi]
pub fn serialize_engine(engine_id: u32) -> Result<Buffer> {
    let bytes = serialize_engine_bytes(engine_id)
        .map_err(|e| Error::new(Status::GenericFailure, e))?;
    Ok(Buffer::from(bytes))
}

#[napi]
pub fn deserialize_engine(
    engine_id: u32,
    data: Buffer,
    custom_resources: Option<Vec<ResourceDefinition>>,
) -> Result<u32> {
    let res = custom_resources.unwrap_or_default();
    deserialize_engine_bytes(engine_id, data.as_ref(), &res)
        .map_err(|e| Error::new(Status::GenericFailure, e))
}

#[napi]
pub fn get_engine_stats(engine_id: u32) -> Result<EngineStats> {
    get_stats(engine_id).map_err(|e| Error::new(Status::GenericFailure, e))
}
