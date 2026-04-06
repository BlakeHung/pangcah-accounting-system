use std::collections::HashMap;

/// Maps real filesystem paths to opaque virtual IDs so that absolute paths
/// are never leaked to LLM consumers of the MCP server.
pub struct PathMaskingRegistry {
    /// virtual_id -> real_path
    path_map: HashMap<String, String>,
    /// real_path -> virtual_id
    reverse_map: HashMap<String, String>,
    counter: usize,
}

impl PathMaskingRegistry {
    pub fn new() -> Self {
        Self {
            path_map: HashMap::new(),
            reverse_map: HashMap::new(),
            counter: 0,
        }
    }

    /// Register a real filesystem path and return a virtual ID that can be
    /// safely exposed in tool output.
    ///
    /// If the path was already registered, the existing virtual ID is returned.
    pub fn register(&mut self, real_path: &str, display_name: &str) -> String {
        if let Some(existing) = self.reverse_map.get(real_path) {
            return existing.clone();
        }

        self.counter += 1;
        let virtual_id = format!("[{}:{}]", display_name, self.counter);
        self.path_map.insert(virtual_id.clone(), real_path.to_string());
        self.reverse_map.insert(real_path.to_string(), virtual_id.clone());
        virtual_id
    }

    /// Resolve a virtual ID back to its real filesystem path.
    pub fn resolve(&self, virtual_id: &str) -> Option<&str> {
        self.path_map.get(virtual_id).map(|s| s.as_str())
    }

    /// Replace every occurrence of a registered real path in `content` with its
    /// virtual ID, so the output can be safely returned to the LLM.
    pub fn mask_output(&self, content: &str) -> String {
        let mut masked = content.to_string();
        for (real_path, virtual_id) in &self.reverse_map {
            masked = masked.replace(real_path.as_str(), virtual_id.as_str());
        }
        masked
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn register_and_resolve() {
        let mut reg = PathMaskingRegistry::new();
        let vid = reg.register("/home/user/project/models.py", "models");
        assert_eq!(reg.resolve(&vid), Some("/home/user/project/models.py"));
    }

    #[test]
    fn mask_replaces_paths() {
        let mut reg = PathMaskingRegistry::new();
        let vid = reg.register("/secret/path", "sp");
        let masked = reg.mask_output("Read file /secret/path ok");
        assert!(masked.contains(&vid));
        assert!(!masked.contains("/secret/path"));
    }

    #[test]
    fn idempotent_register() {
        let mut reg = PathMaskingRegistry::new();
        let v1 = reg.register("/a/b", "x");
        let v2 = reg.register("/a/b", "x");
        assert_eq!(v1, v2);
    }
}
