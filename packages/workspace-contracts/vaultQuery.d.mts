export type VaultQueryField = "any" | "file" | "path" | "content" | "tag";
export type VaultQueryScope = "line" | "block" | "section" | "task" | "task-todo" | "task-done";

export type VaultQueryNode =
  | { type: "all" }
  | { type: "and"; items: VaultQueryNode[] }
  | { type: "or"; items: VaultQueryNode[] }
  | { type: "not"; item: VaultQueryNode }
  | { type: "scope"; scope: VaultQueryScope; item: VaultQueryNode }
  | { type: "property"; name: string; value: null | { type: "null" } | { type: "compare"; op: "<" | ">" | "<=" | ">="; number: number } | VaultQueryNode }
  | { type: "text"; field: VaultQueryField; text: string; phrase?: boolean; regex?: boolean; caseSensitive: boolean; pattern: RegExp; folded?: string | null };

export interface VaultQuery {
  text: string;
  node: VaultQueryNode;
  /** Nothing to search for. */
  empty: boolean;
}

export interface VaultQueryDocument {
  title: string;
  /** Where the document sits, such as "Parent/Child/Title". Defaults to the title. */
  path?: string;
  content: string;
  tags?: string[];
  /** Frontmatter by lowercased name. */
  properties?: Record<string, unknown>;
}

export interface VaultQueryRange { start: number; end: number }

export function parseVaultQuery(text: string, options?: { matchCase?: boolean }): VaultQuery;
export function isPlainVaultQuery(query: VaultQuery): boolean;
export function requiredVaultWords(query: VaultQuery): string[];
export function inlineVaultTags(text: string): string[];
export function matchVaultQuery(query: VaultQuery, doc: VaultQueryDocument): boolean;
export function vaultQueryTextRanges(query: VaultQuery, text: string, limit?: number): VaultQueryRange[];
export function vaultQueryTitleRanges(query: VaultQuery, title: string): VaultQueryRange[];
export function vaultQueryHighlightWords(query: VaultQuery): string[];
export function explainVaultQuery(query: VaultQuery): string;
export function foldVaultText(text: string): string;
