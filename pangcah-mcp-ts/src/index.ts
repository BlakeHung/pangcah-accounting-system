/**
 * Pangcah Accounting MCP Server
 *
 * Provides 4 tools for AI assistants working with the
 * Django 5.0 + React 18 + Tauri 2.4 accounting system
 * for Amis (Pangcah) indigenous communities.
 *
 * Tools:
 *   1. get_schema_blueprint   — Parse Django models into semantic descriptors
 *   2. sync_tauri_events      — Generate Tauri event sync code snippets
 *   3. validate_pipeline_data — Validate expense data with HITL triggers
 *   4. audit_accounting_logic — Verify split math and business rules
 */

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { PathMaskingRegistry } from "./security/path-masking.js";
import { handleGetSchemaBlueprint } from "./tools/schema-blueprint.js";
import { handleSyncTauriEvents } from "./tools/tauri-sync.js";
import { handleValidatePipeline } from "./tools/validate-pipeline.js";
import { handleAuditAccounting } from "./tools/audit-accounting.js";

// ─── Initialize shared services ──────────────────────────────────────

const pathRegistry = new PathMaskingRegistry();

// ─── Create MCP Server ───────────────────────────────────────────────

const server = new McpServer({
  name: "pangcah-accounting",
  version: "1.0.0",
});

// ─── Tool 1: get_schema_blueprint ────────────────────────────────────

server.tool(
  "get_schema_blueprint",
  "Parse Django model files and return semantic field descriptors. Optionally includes Pangcah (Amis) indigenous terminology labels.",
  {
    module: z.enum(["expenses", "events", "users"]).describe(
      "Django app module to inspect"
    ),
    include_pangcah_labels: z.boolean().optional().describe(
      "Include Pangcah (Amis) terminology for fields and models"
    ),
  },
  async (params) => {
    try {
      const result = await handleGetSchemaBlueprint(
        {
          module: params.module,
          include_pangcah_labels: params.include_pangcah_labels,
        },
        pathRegistry
      );
      return {
        content: [
          {
            type: "text" as const,
            text: pathRegistry.maskOutput(JSON.stringify(result, null, 2)),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${(err as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool 2: sync_tauri_events ───────────────────────────────────────

server.tool(
  "sync_tauri_events",
  "Read Tauri main.rs to identify existing commands and generate synchronization code snippets for Rust-React event communication.",
  {
    event_id: z.string().describe(
      "Identifier for the event to synchronize (e.g. 'expense_updated', 'settlement_complete')"
    ),
    direction: z.enum(["rust-to-react", "react-to-rust", "bidirectional"]).describe(
      "Direction of event flow"
    ),
  },
  async (params) => {
    try {
      const result = await handleSyncTauriEvents(
        {
          event_id: params.event_id,
          direction: params.direction,
        },
        pathRegistry
      );
      return {
        content: [
          {
            type: "text" as const,
            text: pathRegistry.maskOutput(JSON.stringify(result, null, 2)),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${(err as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool 3: validate_pipeline_data ──────────────────────────────────

server.tool(
  "validate_pipeline_data",
  "Validate expense data before it enters the Django pipeline. Triggers HITL for cultural events, high-value transactions, and historical edits. Supports Elder Simplified Mode.",
  {
    payload: z.object({
      amount: z.number().describe("Expense/income amount in TWD"),
      type: z.enum(["EXPENSE", "INCOME"]).describe("Transaction type"),
      description: z.string().describe("Description of the transaction"),
      event_type: z.string().optional().describe(
        "Cultural event type (e.g. 'ilisin', 'funeral', 'malapaliw')"
      ),
      splits: z.array(
        z.object({
          participant_id: z.string().describe("User ID of the participant"),
          split_type: z.enum(["AVERAGE", "RATIO", "FIXED", "SELECTIVE"]).describe(
            "How the split is calculated"
          ),
          split_value: z.number().describe(
            "Value for split calculation (ratio, fixed amount, etc.)"
          ),
        })
      ).optional().describe("Optional split configuration"),
    }).describe("The expense/income payload to validate"),
    elder_mode: z.boolean().optional().describe(
      "Enable Elder Simplified Mode: relaxed validation (no required description, simplified splits)"
    ),
  },
  async (params) => {
    try {
      const result = await handleValidatePipeline({
        payload: params.payload,
        elder_mode: params.elder_mode,
      });
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${(err as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Tool 4: audit_accounting_logic ──────────────────────────────────

server.tool(
  "audit_accounting_logic",
  "Verify split math and check business rules per audit type. Read-only: flags issues but never modifies data. Supports TribalReserveFund, CeremonyCost, MutualAidBalance, and FamilyEventSplit audits.",
  {
    expense_id: z.string().describe("ID of the expense to audit"),
    splits: z.array(
      z.object({
        participant_id: z.string().describe("User ID of the participant"),
        calculated_amount: z.number().describe("The calculated split amount for this participant"),
        split_type: z.string().describe("Split type used (AVERAGE, RATIO, FIXED, SELECTIVE)"),
      })
    ).describe("Array of split records to verify"),
    total_amount: z.number().describe("Total expense amount to verify against"),
    audit_type: z.enum([
      "TribalReserveFund",
      "CeremonyCost",
      "MutualAidBalance",
      "FamilyEventSplit",
    ]).describe("Type of audit to perform"),
  },
  async (params) => {
    try {
      const result = await handleAuditAccounting({
        expense_id: params.expense_id,
        splits: params.splits,
        total_amount: params.total_amount,
        audit_type: params.audit_type,
      });
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    } catch (err) {
      return {
        content: [
          {
            type: "text" as const,
            text: `Error: ${(err as Error).message}`,
          },
        ],
        isError: true,
      };
    }
  }
);

// ─── Start server ────────────────────────────────────────────────────

async function main(): Promise<void> {
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error("Pangcah Accounting MCP Server running on stdio");
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});
