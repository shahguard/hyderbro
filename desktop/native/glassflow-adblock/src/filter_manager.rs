use adblock::lists::{FilterSet, ParseOptions};
use adblock::Engine;

pub fn compile_filter_set(filter_lists: &[String], optimize: bool) -> Result<(Engine, u32), String> {
    let mut filter_set = FilterSet::new(true);
    let mut total_lines: u32 = 0;

    for raw_list in filter_lists {
        let cleaned_lines: Vec<&str> = raw_list
            .lines()
            .map(|l| l.trim())
            .filter(|l| !l.is_empty() && !l.starts_with('!') && !l.starts_with("[Adblock"))
            .collect();

        total_lines = total_lines.saturating_add(cleaned_lines.len() as u32);
        let joined = cleaned_lines.join("\n");
        filter_set.add_filter_list(joined, ParseOptions::default());
    }

    let engine = if optimize {
        Engine::new_with_filter_set(filter_set)
    } else {
        Engine::new_with_filter_set_no_optimize(filter_set)
    };
    Ok((engine, total_lines))
}
