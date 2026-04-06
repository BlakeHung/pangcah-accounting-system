/**
 * get_schema_blueprint tool
 *
 * Reads Django model files and returns semantic FieldDescriptor arrays.
 * Optionally includes Pangcah (Amis) terminology labels.
 */

import { readFile } from "node:fs/promises";
import { PathMaskingRegistry } from "../security/path-masking.js";

// ─── Types ──────────────────────────────────────────────────────────

export interface FieldDescriptor {
  name: string;
  type: string;
  description: string;
  constraints: string[];
  pangcah_label?: string;
}

export interface ModelDescriptor {
  model_name: string;
  db_table: string;
  description: string;
  fields: FieldDescriptor[];
  pangcah_label?: string;
}

export interface SchemaBlueprintResult {
  module: string;
  models: ModelDescriptor[];
  source_ref: string; // masked virtual ID, not real path
}

// ─── Pangcah (Amis) terminology map ─────────────────────────────────

const PANGCAH_MODEL_LABELS: Record<string, string> = {
  Expense: "papotal (支出記錄)",
  ExpenseSplit: "mihecaan (分攤)",
  Event: "kaemangay (活動/聚會)",
  EDM: "sapaalang (通知/宣傳)",
  ActivityParticipant: "mifetingay (參與者)",
  ActivityLog: "pasowal (活動紀錄)",
  User: "tamdaw (族人)",
  UserPreferences: "pinalaman a sowal (偏好設定)",
};

const PANGCAH_FIELD_LABELS: Record<string, string> = {
  amount: "tata'ang (金額)",
  type: "kalafi (類型)",
  date: "romi'ad (日期)",
  description: "sowal (說明)",
  category: "kalafi no papotal (分類)",
  user: "tamdaw (族人)",
  event: "kaemangay (活動)",
  group: "sapalengaw (群組)",
  name: "ngangan (名字)",
  role: "sakatafesiw (角色)",
  split_type: "kalafi no mihecaan (分攤方式)",
  split_value: "tata'ang no mihecaan (分攤值)",
  calculated_amount: "mihecanay a tata'ang (計算金額)",
  budget: "tata'ang a malitemoh (預算)",
  status: "demiad (狀態)",
  start_date: "micowat a romi'ad (開始日期)",
  end_date: "masowal a romi'ad (結束日期)",
  participant: "mifetingay (參與者)",
};

// ─── Django model parser ─────────────────────────────────────────────

/**
 * Parse a Django models.py file using regex to extract model classes and their fields
 */
function parseDjangoModels(content: string): ModelDescriptor[] {
  const models: ModelDescriptor[] = [];

  // Match class definitions that extend models.Model or AbstractUser
  const classRegex =
    /class\s+(\w+)\(([\w.]+)\):\s*\n([\s\S]*?)(?=\nclass\s|\n# |\Z)/g;
  let classMatch: RegExpExecArray | null;

  while ((classMatch = classRegex.exec(content)) !== null) {
    const [, className, parentClass, classBody] = classMatch;

    // Only process Django models
    if (
      !parentClass.includes("Model") &&
      !parentClass.includes("AbstractUser") &&
      !parentClass.includes("TextChoices")
    ) {
      continue;
    }

    // Skip TextChoices enums
    if (parentClass.includes("TextChoices")) {
      continue;
    }

    // Extract docstring
    const docstringMatch = classBody.match(/"""([\s\S]*?)"""/);
    const description = docstringMatch
      ? docstringMatch[1].trim().split("\n")[0].trim()
      : className;

    // Extract db_table from Meta
    const dbTableMatch = classBody.match(/db_table\s*=\s*"(\w+)"/);
    const dbTable = dbTableMatch ? dbTableMatch[1] : className.toLowerCase();

    // Parse fields
    const fields = parseFields(classBody);

    models.push({
      model_name: className,
      db_table: dbTable,
      description,
      fields,
    });
  }

  return models;
}

/**
 * Parse Django model fields from a class body
 */
function parseFields(classBody: string): FieldDescriptor[] {
  const fields: FieldDescriptor[] = [];

  // Match field assignments: field_name = models.FieldType(...)
  const fieldRegex =
    /(\w+)\s*=\s*(?:models\.(\w+)|ArrayField)\(([\s\S]*?)(?:\n    \)|\n    \w+\s*=)/g;
  let fieldMatch: RegExpExecArray | null;

  // Simpler approach: match line-by-line for field definitions
  const lines = classBody.split("\n");
  let currentField: string | null = null;
  let currentType: string | null = null;
  let currentArgs: string[] = [];
  let parenDepth = 0;

  for (const line of lines) {
    const trimmed = line.trim();

    // Detect field definition start
    const fieldDefMatch = trimmed.match(
      /^(\w+)\s*=\s*(?:models\.(\w+)|ArrayField)\(/
    );
    if (fieldDefMatch && !trimmed.startsWith("class ") && !trimmed.startsWith("def ")) {
      // Save previous field if exists
      if (currentField && currentType) {
        fields.push(buildFieldDescriptor(currentField, currentType, currentArgs.join(" ")));
      }
      currentField = fieldDefMatch[1];
      currentType = fieldDefMatch[2] || "ArrayField";
      currentArgs = [trimmed];
      parenDepth =
        (trimmed.match(/\(/g) || []).length -
        (trimmed.match(/\)/g) || []).length;
      continue;
    }

    // Continue collecting field arguments
    if (currentField && parenDepth > 0) {
      currentArgs.push(trimmed);
      parenDepth +=
        (trimmed.match(/\(/g) || []).length -
        (trimmed.match(/\)/g) || []).length;
    }
  }

  // Don't forget the last field
  if (currentField && currentType) {
    fields.push(buildFieldDescriptor(currentField, currentType, currentArgs.join(" ")));
  }

  return fields;
}

/**
 * Build a FieldDescriptor from parsed field info
 */
function buildFieldDescriptor(
  name: string,
  type: string,
  argsStr: string
): FieldDescriptor {
  const constraints: string[] = [];

  // Extract verbose_name (first positional string arg)
  const verboseMatch = argsStr.match(/["']([^"']+)["']/);
  const helpTextMatch = argsStr.match(/help_text\s*=\s*["']([^"']+)["']/);
  const description = helpTextMatch
    ? helpTextMatch[1]
    : verboseMatch
      ? verboseMatch[1]
      : name;

  // Extract constraints
  const maxDigitsMatch = argsStr.match(/max_digits\s*=\s*(\d+)/);
  const decimalPlacesMatch = argsStr.match(/decimal_places\s*=\s*(\d+)/);
  const maxLengthMatch = argsStr.match(/max_length\s*=\s*(\d+)/);
  const nullMatch = argsStr.match(/null\s*=\s*True/);
  const blankMatch = argsStr.match(/blank\s*=\s*True/);
  const defaultMatch = argsStr.match(/default\s*=\s*([\w.']+)/);
  const choicesMatch = argsStr.match(/choices\s*=\s*([\w.]+)/);
  const uniqueTogetherMatch = argsStr.match(/unique_together\s*=\s*\[([^\]]+)\]/);

  if (maxDigitsMatch) constraints.push(`max_digits=${maxDigitsMatch[1]}`);
  if (decimalPlacesMatch) constraints.push(`decimal_places=${decimalPlacesMatch[1]}`);
  if (maxLengthMatch) constraints.push(`max_length=${maxLengthMatch[1]}`);
  if (nullMatch) constraints.push("nullable");
  if (blankMatch) constraints.push("blank_allowed");
  if (defaultMatch) constraints.push(`default=${defaultMatch[1]}`);
  if (choicesMatch) constraints.push(`choices=${choicesMatch[1]}`);

  // Map Django field types to simpler type names
  const typeMap: Record<string, string> = {
    CharField: "string",
    TextField: "text",
    DecimalField: "decimal",
    IntegerField: "integer",
    BooleanField: "boolean",
    DateTimeField: "datetime",
    DateField: "date",
    URLField: "url",
    ForeignKey: "foreign_key",
    ManyToManyField: "many_to_many",
    OneToOneField: "one_to_one",
    JSONField: "json",
    ArrayField: "array",
  };

  const mappedType = typeMap[type] || type;

  // For FK fields, extract the related model
  if (type === "ForeignKey" || type === "OneToOneField" || type === "ManyToManyField") {
    const relatedMatch = argsStr.match(/['"]?([\w.]+)['"]?\s*,/);
    if (relatedMatch) {
      constraints.push(`related_to=${relatedMatch[1]}`);
    }
  }

  return { name, type: mappedType, description, constraints };
}

// ─── Tool handler ────────────────────────────────────────────────────

export async function handleGetSchemaBlueprint(
  params: { module: string; include_pangcah_labels?: boolean },
  pathRegistry: PathMaskingRegistry
): Promise<SchemaBlueprintResult> {
  const modulePath = pathRegistry.getModulePath(params.module);
  const modelsFilePath = `${modulePath}/models.py`;

  let content: string;
  try {
    content = await readFile(modelsFilePath, "utf-8");
  } catch (err) {
    throw new Error(
      `Cannot read models for module "${params.module}": ${(err as Error).message}`
    );
  }

  const models = parseDjangoModels(content);

  // Add Pangcah labels if requested
  if (params.include_pangcah_labels) {
    for (const model of models) {
      model.pangcah_label = PANGCAH_MODEL_LABELS[model.model_name];
      for (const field of model.fields) {
        field.pangcah_label = PANGCAH_FIELD_LABELS[field.name];
      }
    }
  }

  // Use masked source reference
  const virtualId = pathRegistry.getVirtualId(modulePath) || "unknown";

  return {
    module: params.module,
    models,
    source_ref: virtualId,
  };
}
