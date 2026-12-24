use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;
use std::sync::atomic::{AtomicU32, Ordering};
use std::time::Instant;

use adblock::Engine;

use crate::cosmetic::{extract_cosmetic_resources, extract_hidden_class_id_selectors};
use crate::filter_manager::compile_filter_set;
use crate::request::check_network_request_with_engine;
use crate::resources::{custom_resource_to_adblock, default_glassflow_resources};
use crate::types::{
    CheckRequestInput, CheckRequestResult, CosmeticResourcesResult, EngineStats, FilterLoadResult,
    ResourceDefinition,
};

pub struct ManagedEngine {
    pub engine: RefCell<Engine>,
    pub rule_count: Cell<u32>,
    pub list_count: Cell<u32>,
    pub serialized_bytes: Cell<u32>,
    pub requests_checked: Cell<u64>,
    pub requests_blocked: Cell<u64>,
    pub requests_redirected: Cell<u64>,
    pub total_check_nanos: Cell<u64>,
}

impl ManagedEngine {
    pub fn new() -> Self {
        let mut engine = Engine::default();
        engine.use_resources(default_glassflow_resources());
        Self {
            engine: RefCell::new(engine),
            rule_count: Cell::new(0),
            list_count: Cell::new(0),
            serialized_bytes: Cell::new(0),
            requests_checked: Cell::new(0),
            requests_blocked: Cell::new(0),
            requests_redirected: Cell::new(0),
            total_check_nanos: Cell::new(0),
        }
    }
}

static NEXT_ENGINE_ID: AtomicU32 = AtomicU32::new(1);

thread_local! {
    static ENGINES: RefCell<HashMap<u32, Rc<ManagedEngine>>> = RefCell::new(HashMap::new());
}

pub fn create_managed_engine() -> u32 {
    let id = NEXT_ENGINE_ID.fetch_add(1, Ordering::Relaxed);
    let managed = Rc::new(ManagedEngine::new());
    ENGINES.with(|map| {
        map.borrow_mut().insert(id, managed);
    });
    id
}

pub fn get_managed_engine(engine_id: u32) -> Result<Rc<ManagedEngine>, String> {
    ENGINES.with(|map| {
        map.borrow()
            .get(&engine_id)
            .cloned()
            .ok_or_else(|| format!("Engine {} not found", engine_id))
    })
}

pub fn dispose_managed_engine(engine_id: u32) -> bool {
    ENGINES.with(|map| map.borrow_mut().remove(&engine_id).is_some())
}

pub fn load_filters_into_engine(
    engine_id: u32,
    filter_lists: &[String],
    custom_resources: &[ResourceDefinition],
) -> FilterLoadResult {
    let start = Instant::now();
    let managed = match get_managed_engine(engine_id) {
        Ok(m) => m,
        Err(e) => {
            return FilterLoadResult {
                success: false,
                rule_count: 0,
                list_count: 0,
                compile_ms: 0.0,
                error: Some(e),
            }
        }
    };

    match compile_filter_set(filter_lists, true) {
        Ok((mut new_engine, rule_count)) => {
            let mut resources = default_glassflow_resources();
            for def in custom_resources {
                resources.push(custom_resource_to_adblock(def));
            }
            new_engine.use_resources(resources);

            let serialized_len = new_engine.serialize().len() as u32;
            let list_count = filter_lists.len() as u32;

            // Atomic swap: only replace the active engine after compilation succeeds
            *managed.engine.borrow_mut() = new_engine;
            managed.rule_count.set(rule_count);
            managed.list_count.set(list_count);
            managed.serialized_bytes.set(serialized_len);

            FilterLoadResult {
                success: true,
                rule_count,
                list_count,
                compile_ms: start.elapsed().as_secs_f64() * 1000.0,
                error: None,
            }
        }
        Err(e) => FilterLoadResult {
            success: false,
            rule_count: managed.rule_count.get(),
            list_count: managed.list_count.get(),
            compile_ms: start.elapsed().as_secs_f64() * 1000.0,
            error: Some(e),
        },
    }
}

pub fn check_request(engine_id: u32, input: &CheckRequestInput) -> Result<CheckRequestResult, String> {
    let start = Instant::now();
    let managed = get_managed_engine(engine_id)?;
    let res = {
        let engine = managed.engine.borrow();
        check_network_request_with_engine(&engine, input)
    };
    let elapsed_nanos = start.elapsed().as_nanos() as u64;

    managed
        .requests_checked
        .set(managed.requests_checked.get().saturating_add(1));
    managed
        .total_check_nanos
        .set(managed.total_check_nanos.get().saturating_add(elapsed_nanos));
    if res.matched {
        managed
            .requests_blocked
            .set(managed.requests_blocked.get().saturating_add(1));
    }
    if res.redirect.is_some() {
        managed
            .requests_redirected
            .set(managed.requests_redirected.get().saturating_add(1));
    }

    Ok(res)
}

pub fn get_cosmetics(engine_id: u32, url: &str) -> Result<CosmeticResourcesResult, String> {
    let managed = get_managed_engine(engine_id)?;
    let engine = managed.engine.borrow();
    Ok(extract_cosmetic_resources(&engine, url))
}

pub fn get_hidden_selectors(
    engine_id: u32,
    classes: &[String],
    ids: &[String],
    exceptions: &[String],
) -> Result<Vec<String>, String> {
    let managed = get_managed_engine(engine_id)?;
    let engine = managed.engine.borrow();
    Ok(extract_hidden_class_id_selectors(
        &engine, classes, ids, exceptions,
    ))
}

pub fn serialize_engine_bytes(engine_id: u32) -> Result<Vec<u8>, String> {
    let managed = get_managed_engine(engine_id)?;
    let bytes = managed.engine.borrow().serialize();
    managed.serialized_bytes.set(bytes.len() as u32);
    Ok(bytes)
}

pub fn deserialize_engine_bytes(
    engine_id: u32,
    data: &[u8],
    custom_resources: &[ResourceDefinition],
) -> Result<u32, String> {
    let managed = get_managed_engine(engine_id)?;
    let mut new_engine = Engine::default();
    new_engine
        .deserialize(data)
        .map_err(|e| format!("Failed to deserialize engine: {:?}", e))?;
    let mut resources = default_glassflow_resources();
    for def in custom_resources {
        resources.push(custom_resource_to_adblock(def));
    }
    new_engine.use_resources(resources);

    let size = data.len() as u32;
    *managed.engine.borrow_mut() = new_engine;
    managed.serialized_bytes.set(size);
    Ok(size)
}

pub fn get_stats(engine_id: u32) -> Result<EngineStats, String> {
    let managed = get_managed_engine(engine_id)?;
    let checked = managed.requests_checked.get();
    let total_nanos = managed.total_check_nanos.get();
    let avg_micros = if checked > 0 {
        (total_nanos as f64 / checked as f64) / 1000.0
    } else {
        0.0
    };

    Ok(EngineStats {
        engine_id,
        rule_count: managed.rule_count.get(),
        list_count: managed.list_count.get(),
        serialized_bytes: managed.serialized_bytes.get(),
        requests_checked: checked as f64,
        requests_blocked: managed.requests_blocked.get() as f64,
        requests_redirected: managed.requests_redirected.get() as f64,
        avg_check_micros: avg_micros,
    })
}
