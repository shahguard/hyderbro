use std::collections::HashSet;

use adblock::Engine;

use crate::types::CosmeticResourcesResult;

pub fn extract_cosmetic_resources(engine: &Engine, url: &str) -> CosmeticResourcesResult {
    let res = engine.url_cosmetic_resources(url);
    let procedural_actions = res
        .procedural_actions
        .into_iter()
        .filter_map(|action| serde_json::to_string(&action).ok())
        .collect();

    CosmeticResourcesResult {
        hide_selectors: res.hide_selectors.into_iter().collect(),
        procedural_actions,
        exceptions: res.exceptions.into_iter().collect(),
        injected_script: res.injected_script,
        generichide: res.generichide,
    }
}

pub fn extract_hidden_class_id_selectors(
    engine: &Engine,
    classes: &[String],
    ids: &[String],
    exceptions: &[String],
) -> Vec<String> {
    let exc_set: HashSet<String> = exceptions.iter().cloned().collect();
    engine.hidden_class_id_selectors(classes, ids, &exc_set)
}
