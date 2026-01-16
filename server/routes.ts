import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { insertRunSessionSchema } from "@shared/schema";

const WEBHOOK_URL =
  "https://n8n.dev01.modelmatrix.ai/webhook/d87c25a6-5ebe-4dbe-9f94-504eab7aa23b";

const BATCH_EXECUTOR_URL =
  "https://n8n.dev01.modelmatrix.ai/webhook/6e888300-dc95-4d5c-a51a-f10d8afa2ece";

const EVALUATOR_URL =
  "https://n8n.dev01.modelmatrix.ai/webhook/8bc54e6e-7340-4db7-826f-0fd6c8f0c1e0";

const CONVERSATION_RUNNER_URL =
  "https://n8n.dev01.modelmatrix.ai/webhook/d4d656ad-164a-429f-a452-2076f3a88849";

const CONVERSATION_EVALUATOR_URL =
  "https://n8n.dev01.modelmatrix.ai/webhook/fbbdcbc4-c4b6-4bb6-a5f5-8bc8cf8e5a33";

const GOOGLE_SHEET_ID = "1GXhMptDgVeen6gqn3rhulLa-0wSwXFVwwEBfNWoxxXU";
const DEFAULT_SHEET_NAME = "MTX_TEST_CASES";

const AVAILABLE_MODELS = [
  "meta-llama/llama-3.3-70b-instruct",
  "qwen/qwen3-32b",
  "qwen/qwen3-235b-a22b-2507",
  "openai/gpt-oss-120b",
  "z-ai/glm-4.6",
];

export async function registerRoutes(
  httpServer: Server,
  app: Express,
): Promise<Server> {
  app.get("/api/models", async (req, res) => {
    res.json({
      data: AVAILABLE_MODELS.map((id) => ({ id })),
    });
  });

  app.post("/api/webhook", async (req, res) => {
    try {
      const {
        session_id,
        model,
        current_agent,
        messages,
        intent_system_prompt,
        runtime_system_prompt,
      } = req.body;

      if (!session_id || !model) {
        return res.status(400).json({
          error: "Missing required fields: session_id and model",
        });
      }

      if (!messages || !Array.isArray(messages) || messages.length === 0) {
        return res.status(400).json({
          error: "Messages array is required",
        });
      }

      const webhookPayload: Record<string, unknown> = {
        current_agent: current_agent || "DefaultAgent",
        session_id,
        model,
        messages,
      };

      if (intent_system_prompt) {
        webhookPayload.intent_system_prompt = intent_system_prompt;
      }
      if (runtime_system_prompt) {
        webhookPayload.runtime_system_prompt = runtime_system_prompt;
      }

      console.log(
        "Sending webhook request:",
        JSON.stringify(webhookPayload, null, 2),
      );

      const response = await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(webhookPayload),
      });

      const responseText = await response.text();
      console.log("Webhook response status:", response.status);

      if (!response.ok) {
        console.error("Webhook error:", responseText);
        return res.status(response.status).json({
          error: "Webhook request failed",
          details: responseText,
        });
      }

      if (!responseText || responseText.trim() === "") {
        console.error("Webhook returned empty response");
        return res.status(502).json({
          error: "Webhook returned empty response",
        });
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch (parseError) {
        console.error("Failed to parse webhook response:", parseError);
        return res.status(502).json({
          error: "Webhook returned invalid JSON",
          details: responseText.substring(0, 200),
        });
      }

      res.json(data);
    } catch (error) {
      console.error("Error calling webhook:", error);
      res.status(500).json({
        error: "Failed to call webhook",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/batch-executor", async (req, res) => {
    try {
      const { limit, specific_ids, model, sheet } = req.body;

      const payload: { limit?: number; specific_ids?: string[]; model?: string; sheet?: string } = {};
      if (limit !== undefined) payload.limit = limit;
      if (specific_ids && Array.isArray(specific_ids))
        payload.specific_ids = specific_ids;
      if (model) payload.model = model;
      if (sheet) payload.sheet = sheet;

      console.log("Batch executor request:", JSON.stringify(payload, null, 2));

      const response = await fetch(BATCH_EXECUTOR_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();
      console.log("Batch executor response status:", response.status);

      if (!response.ok) {
        console.error("Batch executor error:", responseText);
        return res.status(response.status).json({
          error: "Batch executor request failed",
          details: responseText,
        });
      }

      if (!responseText || responseText.trim() === "") {
        return res
          .status(502)
          .json({ error: "Batch executor returned empty response" });
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        return res.status(502).json({
          error: "Batch executor returned invalid JSON",
          details: responseText.substring(0, 200),
        });
      }

      res.json(data);
    } catch (error) {
      console.error("Error calling batch executor:", error);
      res.status(500).json({
        error: "Failed to call batch executor",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/evaluator", async (req, res) => {
    try {
      const { run_id, sheet } = req.body;

      if (!run_id) {
        return res.status(400).json({ error: "run_id is required" });
      }

      const payload: { run_id: string; sheet?: string } = { run_id };
      if (sheet) payload.sheet = sheet;

      console.log("Evaluator request:", payload);

      const response = await fetch(EVALUATOR_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();
      console.log("Evaluator response status:", response.status);

      if (!response.ok) {
        console.error("Evaluator error:", responseText);
        return res.status(response.status).json({
          error: "Evaluator request failed",
          details: responseText,
        });
      }

      if (!responseText || responseText.trim() === "") {
        return res
          .status(502)
          .json({ error: "Evaluator returned empty response" });
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        return res.status(502).json({
          error: "Evaluator returned invalid JSON",
          details: responseText.substring(0, 200),
        });
      }

      res.json(data);
    } catch (error) {
      console.error("Error calling evaluator:", error);
      res.status(500).json({
        error: "Failed to call evaluator",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/conversation-runner", async (req, res) => {
    try {
      const { specific_ids, model, limit } = req.body;

      if (!specific_ids || !Array.isArray(specific_ids) || specific_ids.length === 0) {
        return res.status(400).json({ error: "specific_ids array is required" });
      }

      const payload = {
        specific_ids,
        limit: limit || specific_ids.length,
        model: model || "qwen/qwen3-32b",
      };

      console.log("Conversation runner request:", JSON.stringify(payload, null, 2));

      const response = await fetch(CONVERSATION_RUNNER_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();
      console.log("Conversation runner response status:", response.status);

      if (!response.ok) {
        console.error("Conversation runner error:", responseText);
        return res.status(response.status).json({
          error: "Conversation runner request failed",
          details: responseText,
        });
      }

      if (!responseText || responseText.trim() === "") {
        return res
          .status(502)
          .json({ error: "Conversation runner returned empty response" });
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        return res.status(502).json({
          error: "Conversation runner returned invalid JSON",
          details: responseText.substring(0, 200),
        });
      }

      res.json(data);
    } catch (error) {
      console.error("Error calling conversation runner:", error);
      res.status(500).json({
        error: "Failed to call conversation runner",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/conversation-evaluator", async (req, res) => {
    try {
      const { run_id } = req.body;

      if (!run_id) {
        return res.status(400).json({ error: "run_id is required" });
      }

      const payload = { run_id };

      console.log("Conversation evaluator request:", JSON.stringify(payload, null, 2));

      const response = await fetch(CONVERSATION_EVALUATOR_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });

      const responseText = await response.text();
      console.log("Conversation evaluator response status:", response.status);

      if (!response.ok) {
        console.error("Conversation evaluator error:", responseText);
        return res.status(response.status).json({
          error: "Conversation evaluator request failed",
          details: responseText,
        });
      }

      if (!responseText || responseText.trim() === "") {
        return res
          .status(502)
          .json({ error: "Conversation evaluator returned empty response" });
      }

      let data;
      try {
        data = JSON.parse(responseText);
      } catch {
        return res.status(502).json({
          error: "Conversation evaluator returned invalid JSON",
          details: responseText.substring(0, 200),
        });
      }

      res.json(data);
    } catch (error) {
      console.error("Error calling conversation evaluator:", error);
      res.status(500).json({
        error: "Failed to call conversation evaluator",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.get("/api/test-cases", async (req, res) => {
    try {
      const sheetName = (req.query.sheet as string) || DEFAULT_SHEET_NAME;

      const gvizUrl = `https://docs.google.com/spreadsheets/d/${GOOGLE_SHEET_ID}/gviz/tq?tqx=out:json&sheet=${encodeURIComponent(sheetName)}`;

      const response = await fetch(gvizUrl);

      if (!response.ok) {
        return res.status(response.status).json({
          error: "Failed to fetch Google Sheet",
          details: `Status: ${response.status}`,
        });
      }

      const text = await response.text();

      const jsonMatch = text.match(
        /google\.visualization\.Query\.setResponse\(([\s\S]*)\);?$/,
      );
      if (!jsonMatch) {
        return res.status(502).json({
          error: "Failed to parse Google Sheet response",
          details: "Could not extract JSON from gviz response",
        });
      }

      const gvizData = JSON.parse(jsonMatch[1]);

      if (!gvizData.table || !gvizData.table.rows) {
        return res.status(502).json({
          error: "Invalid Google Sheet data structure",
        });
      }

      // Log raw cols to debug
      console.log("gviz cols:", JSON.stringify(gvizData.table.cols, null, 2));
      console.log("gviz first row:", JSON.stringify(gvizData.table.rows[0], null, 2));

      // Check if headers are in first row instead of col labels
      let headers: string[] = gvizData.table.cols.map(
        (col: { label: string; id: string }) => col.label || col.id || "",
      );
      
      // If all headers are empty or just column letters, use first row as headers
      const hasEmptyHeaders = headers.every((h: string) => !h || /^[A-Z]$/.test(h));
      let dataRows = gvizData.table.rows;
      
      if (hasEmptyHeaders && gvizData.table.rows.length > 0) {
        // Use first row as headers
        const firstRow = gvizData.table.rows[0];
        headers = firstRow.c.map((cell: { v: unknown } | null) => 
          cell?.v !== undefined && cell?.v !== null ? String(cell.v) : ""
        );
        dataRows = gvizData.table.rows.slice(1);
        console.log("Using first row as headers:", headers);
      }

      const testCases = dataRows.map(
        (row: { c: Array<{ v: unknown } | null> }, index: number) => {
          const rowData: Record<string, unknown> = { rowIndex: index + 1 };
          row.c.forEach((cell: { v: unknown } | null, colIndex: number) => {
            const header = headers[colIndex];
            if (header) {
              rowData[header] = cell?.v ?? "";
            }
          });
          return rowData;
        },
      );

      const validTestCases = testCases.filter((tc: Record<string, unknown>) => {
        const id =
          tc["TESTCASE_NUMBER"] ||
          tc["testcase_number"] ||
          tc["CASE_ID"] ||
          tc["case_id"] ||
          tc["ID"] ||
          tc["id"] ||
          tc["MTX_SESSION_ID"];
        return id !== undefined && id !== null && id !== "";
      });

      res.json({
        sheetName,
        headers,
        testCases: validTestCases,
        totalCount: validTestCases.length,
      });
    } catch (error) {
      console.error("Error fetching test cases:", error);
      res.status(500).json({
        error: "Failed to fetch test cases",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  // Run session history endpoints
  app.get("/api/run-sessions", async (req, res) => {
    try {
      const sessions = await storage.getRunSessions();
      res.json(sessions);
    } catch (error) {
      console.error("Error fetching run sessions:", error);
      res.status(500).json({
        error: "Failed to fetch run sessions",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.get("/api/run-sessions/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid session ID" });
      }
      const session = await storage.getRunSession(id);
      if (!session) {
        return res.status(404).json({ error: "Session not found" });
      }
      res.json(session);
    } catch (error) {
      console.error("Error fetching run session:", error);
      res.status(500).json({
        error: "Failed to fetch run session",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.post("/api/run-sessions", async (req, res) => {
    try {
      const parsed = insertRunSessionSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({
          error: "Invalid request body",
          details: parsed.error.errors,
        });
      }
      const session = await storage.createRunSession(parsed.data);
      res.status(201).json(session);
    } catch (error) {
      console.error("Error creating run session:", error);
      res.status(500).json({
        error: "Failed to create run session",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  app.delete("/api/run-sessions/:id", async (req, res) => {
    try {
      const id = parseInt(req.params.id, 10);
      if (isNaN(id)) {
        return res.status(400).json({ error: "Invalid session ID" });
      }
      await storage.deleteRunSession(id);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting run session:", error);
      res.status(500).json({
        error: "Failed to delete run session",
        message: error instanceof Error ? error.message : "Unknown error",
      });
    }
  });

  return httpServer;
}
