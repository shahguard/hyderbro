use glassflow_adblock::engine::{
    check_request, create_managed_engine, deserialize_engine_bytes, dispose_managed_engine,
    get_cosmetics, get_hidden_selectors, get_stats, load_filters_into_engine,
    serialize_engine_bytes,
};
use glassflow_adblock::types::CheckRequestInput;

#[test]
fn blocks_ads_and_respects_exceptions() {
    let id = create_managed_engine();
    let lists = vec![
        "||ads.example.com^$third-party\n@@||ads.example.com/allowed.js$domain=trusted.example.org"
            .to_string(),
    ];

    let load = load_filters_into_engine(id, &lists, &[]);
    assert!(load.success);
    assert_eq!(load.rule_count, 2);

    let blocked = check_request(
        id,
        &CheckRequestInput {
            url: "https://ads.example.com/banner.js".to_string(),
            source_url: "https://news.example.org/".to_string(),
            resource_type: "script".to_string(),
        },
    )
    .unwrap();
    assert!(blocked.matched);

    let allowed = check_request(
        id,
        &CheckRequestInput {
            url: "https://ads.example.com/allowed.js".to_string(),
            source_url: "https://trusted.example.org/".to_string(),
            resource_type: "script".to_string(),
        },
    )
    .unwrap();
    assert!(!allowed.matched);
    assert!(allowed.exception.is_some());

    assert!(dispose_managed_engine(id));
}

#[test]
fn extracts_cosmetic_selectors_and_redirects() {
    let id = create_managed_engine();
    let lists = vec![
        "example.com##.ad-banner\n##.global-sponsored\n||tracker.example.net/pixel.gif$image,redirect=1x1.gif\n||ads.example.net/script.js$script,redirect=noopjs".to_string(),
    ];

    let load = load_filters_into_engine(id, &lists, &[]);
    assert!(load.success);

    let cosmetic = get_cosmetics(id, "https://example.com/article").unwrap();
    assert!(cosmetic.hide_selectors.iter().any(|s| s == ".ad-banner"));

    let hidden = get_hidden_selectors(
        id,
        &["global-sponsored".to_string(), "content".to_string()],
        &[],
        &cosmetic.exceptions,
    )
    .unwrap();
    assert!(hidden.iter().any(|s| s == ".global-sponsored"));

    let gif_redirect = check_request(
        id,
        &CheckRequestInput {
            url: "https://tracker.example.net/pixel.gif".to_string(),
            source_url: "https://example.com/".to_string(),
            resource_type: "image".to_string(),
        },
    )
    .unwrap();
    assert!(gif_redirect.matched);
    assert!(gif_redirect
        .redirect
        .as_deref()
        .unwrap_or("")
        .starts_with("data:image/gif;base64,"));

    let js_redirect = check_request(
        id,
        &CheckRequestInput {
            url: "https://ads.example.net/script.js".to_string(),
            source_url: "https://example.com/".to_string(),
            resource_type: "script".to_string(),
        },
    )
    .unwrap();
    assert!(js_redirect.matched);
    assert!(js_redirect
        .redirect
        .as_deref()
        .unwrap_or("")
        .starts_with("data:application/javascript;base64,"));

    let bytes = serialize_engine_bytes(id).unwrap();
    assert!(!bytes.is_empty());

    let id2 = create_managed_engine();
    let restored = deserialize_engine_bytes(id2, &bytes, &[]).unwrap();
    assert_eq!(restored as usize, bytes.len());

    let stats = get_stats(id).unwrap();
    assert_eq!(stats.requests_checked as u64, 2);
    assert_eq!(stats.requests_blocked as u64, 2);

    assert!(dispose_managed_engine(id));
    assert!(dispose_managed_engine(id2));
}
