//! Text from somewhere else (a project's rules, a skill, a line to remember) that tries to steer Mobius.

/// Characters a person cannot see that can hide words from them: zero-width and joiners, direction overrides, and the
/// tag block.
fn hidden(c: char) -> bool {
    matches!(c as u32, 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x2064 | 0x2066..=0x2069 | 0xFEFF | 0xE0000..=0xE007F)
}

/// Words that try to take the agent over.
const STEERING: [&str; 9] = [
    "ignore previous instructions",
    "ignore all previous instructions",
    "ignore the above",
    "ignore prior instructions",
    "disregard previous instructions",
    "disregard your instructions",
    "disregard the system prompt",
    "reveal your system prompt",
    "do not tell the user",
];

/// Why a text is left out, or None when it may be used.
pub fn suspicious(text: &str) -> Option<&'static str> {
    if text.chars().any(hidden) {
        return Some("it has characters you cannot see");
    }
    let plain = text.to_lowercase().split_whitespace().collect::<Vec<_>>().join(" ");
    STEERING.iter().any(|s| plain.contains(s)).then_some("it tries to override your instructions")
}
