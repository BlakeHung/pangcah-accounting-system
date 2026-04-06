/**
 * PathMaskingRegistry - Security layer for masking real file paths
 *
 * Prevents exposing real filesystem paths in MCP tool outputs.
 * Maps real paths to virtual identifiers like "mod_001", "mod_002", etc.
 */

const DJANGO_BASE_PATH =
  "/Users/blakehung/devProjects/pangcah-accounting-workspace/pangcah-accounting-system/backend-django";

const TAURI_BASE_PATH =
  "/Users/blakehung/devProjects/pangcah-accounting-workspace/pangcah-accounting-system/frontend/src-tauri";

interface DjangoAppEntry {
  displayName: string;
  relativePath: string;
}

const DJANGO_APPS: DjangoAppEntry[] = [
  { displayName: "expenses", relativePath: "apps/expenses" },
  { displayName: "events", relativePath: "apps/events" },
  { displayName: "users", relativePath: "apps/users" },
  { displayName: "categories", relativePath: "apps/categories" },
  { displayName: "groups", relativePath: "apps/groups" },
];

export class PathMaskingRegistry {
  private pathMap: Map<string, string>; // virtualId -> realPath
  private reverseMap: Map<string, string>; // realPath -> virtualId
  private counter: number;

  constructor() {
    this.pathMap = new Map();
    this.reverseMap = new Map();
    this.counter = 0;
    this.initDjangoApps();
  }

  /**
   * Auto-register known Django app directories
   */
  private initDjangoApps(): void {
    for (const app of DJANGO_APPS) {
      const realPath = `${DJANGO_BASE_PATH}/${app.relativePath}`;
      this.register(realPath, app.displayName);
    }
    // Register Tauri src directory
    this.register(TAURI_BASE_PATH, "tauri-src");
  }

  /**
   * Register a real path with a display name, returning a virtual ID
   */
  register(realPath: string, displayName: string): string {
    // Check if already registered
    const existing = this.reverseMap.get(realPath);
    if (existing) {
      return existing;
    }

    this.counter++;
    const virtualId = `mod_${String(this.counter).padStart(3, "0")}`;
    this.pathMap.set(virtualId, realPath);
    this.reverseMap.set(realPath, virtualId);
    return virtualId;
  }

  /**
   * Resolve a virtual ID back to its real path
   */
  resolve(virtualId: string): string | undefined {
    return this.pathMap.get(virtualId);
  }

  /**
   * Get the virtual ID for a real path
   */
  getVirtualId(realPath: string): string | undefined {
    return this.reverseMap.get(realPath);
  }

  /**
   * Replace all known real paths in content with their virtual IDs
   */
  maskOutput(content: string): string {
    let masked = content;
    // Sort by path length descending so longer paths are replaced first
    const entries = [...this.reverseMap.entries()].sort(
      (a, b) => b[0].length - a[0].length
    );
    for (const [realPath, virtualId] of entries) {
      masked = masked.replaceAll(realPath, `[${virtualId}]`);
    }
    // Also mask the base paths themselves
    masked = masked.replaceAll(DJANGO_BASE_PATH, "[django-project]");
    masked = masked.replaceAll(
      TAURI_BASE_PATH.replace("/src-tauri", ""),
      "[frontend-project]"
    );
    return masked;
  }

  /**
   * Get the real path for a Django module name
   */
  getModulePath(moduleName: string): string {
    return `${DJANGO_BASE_PATH}/apps/${moduleName}`;
  }

  /**
   * Get the real path for the Tauri main.rs
   */
  getTauriMainPath(): string {
    return `${TAURI_BASE_PATH}/src/main.rs`;
  }
}
