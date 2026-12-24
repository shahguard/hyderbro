use adblock::resources::{MimeType, Resource, ResourceType};

use crate::types::ResourceDefinition;

pub fn default_glassflow_resources() -> Vec<Resource> {
    vec![
        Resource {
            name: "noopjs".to_string(),
            aliases: vec![
                "noop.js".to_string(),
                "blank-js".to_string(),
                "ubo-noopjs.js".to_string(),
            ],
            kind: ResourceType::Mime(MimeType::ApplicationJavascript),
            content: "Ly8gR2xhc3NGbG93IG5vb3AKKGZ1bmN0aW9uKCkge30pKCk7Cg==".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
        Resource {
            name: "noopcss".to_string(),
            aliases: vec!["noop.css".to_string(), "blank-css".to_string()],
            kind: ResourceType::Mime(MimeType::TextCss),
            content: "LyogR2xhc3NGbG93IG5vb3AgY3NzICovCg==".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
        Resource {
            name: "nooptext".to_string(),
            aliases: vec!["noop.txt".to_string(), "blank-text".to_string()],
            kind: ResourceType::Mime(MimeType::TextPlain),
            content: "".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
        Resource {
            name: "1x1.gif".to_string(),
            aliases: vec!["1x1-transparent.gif".to_string(), "blank-gif".to_string()],
            kind: ResourceType::Mime(MimeType::ImageGif),
            content: "R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
        Resource {
            name: "2x2.png".to_string(),
            aliases: vec!["2x2-transparent.png".to_string(), "blank-png".to_string()],
            kind: ResourceType::Mime(MimeType::ImagePng),
            content: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAADklEQVQI12NgYGBgYAAAAAYAAjCB0C8AAAAASUVORK5CYII=".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
        Resource {
            name: "noophtml".to_string(),
            aliases: vec!["noop.html".to_string(), "blank-html".to_string()],
            kind: ResourceType::Mime(MimeType::TextHtml),
            content: "PCFET0NUWVBFIGh0bWw+PGh0bWw+PGhlYWQ+PC9oZWFkPjxib2R5PjwvYm9keT48L2h0bWw+".to_string(),
            dependencies: vec![],
            permission: Default::default(),
        },
    ]
}

pub fn custom_resource_to_adblock(def: &ResourceDefinition) -> Resource {
    Resource {
        name: def.name.clone(),
        aliases: def.aliases.clone(),
        kind: ResourceType::Mime(MimeType::from(std::borrow::Cow::Owned(def.mime.clone()))),
        content: def.content_base64.clone(),
        dependencies: vec![],
        permission: Default::default(),
    }
}
