import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import fs from "fs";
import path from "path";
import { Task } from "./types.js";
import { readTasks, writeTasks } from "./utils.js";

// ===== 定数 =====
const UNDERSTANDING_DIR = ".understanding";
const TASKS_FILE = path.join(UNDERSTANDING_DIR, "tasks.json");
const DECISIONS_FILE = path.join(UNDERSTANDING_DIR, "decisions.md");
const OVERVIEW_FILE = path.join(UNDERSTANDING_DIR, "overview.md");

// ===== 初期化 =====
function init() {
  fs.mkdirSync(UNDERSTANDING_DIR, { recursive: true });

  if (!fs.existsSync(TASKS_FILE)) {
    fs.writeFileSync(TASKS_FILE, JSON.stringify({ tasks: [] }, null, 2));
  }
  if (!fs.existsSync(DECISIONS_FILE)) {
    fs.writeFileSync(DECISIONS_FILE, "# Design Decisions\n\n");
  }
  if (!fs.existsSync(OVERVIEW_FILE)) {
    fs.writeFileSync(OVERVIEW_FILE, "# Project Overview\n\n");
  }

  // .gitignore があれば .understanding/ を追加
  const gitignorePath = path.join(process.cwd(), ".gitignore");
  if (fs.existsSync(gitignorePath)) {
    const content = fs.readFileSync(gitignorePath, "utf-8");
    if (!content.includes(".understanding/")) {
      fs.appendFileSync(gitignorePath, "\n# understanding-mcp\n.understanding/\n");
    }
  }
}

init();



// ===== MCPサーバー =====
const server = new McpServer({
  name: "understanding-mcp",
  version: "0.1.0",
});

// ---- Tool: log_task_completion ----
server.tool(
  "log_task_completion",
  "タスクの完了を記録する。実装が完了したタイミングで必ず呼ぶこと。",
  {
    taskId: z.string().describe("タスクの識別子（例: TASK-001, feat/login など）"),
    result: z.string().describe("何を実装・変更したかの概要"),
    reasoning: z.string().describe("なぜその実装方針にしたか・設計上の判断理由"),
  },
  async ({ taskId, result, reasoning }) => {
    const data = readTasks();

    const existing = data.findIndex((t) => t.taskId === taskId);
    const task: Task = {
      taskId,
      result,
      reasoning,
      completedAt: new Date().toISOString(),
    };

    if (existing >= 0) {
      data[existing] = task;
    } else {
      data.push(task);
    }

    writeTasks(data);

    return {
      content: [{ type: "text" as const, text: `✅ Task "${taskId}" logged.` }],
    };
  }
);

// ---- Tool: record_design_decision ----
server.tool(
  "record_design_decision",
  "重要な設計判断をADR形式で記録する。アーキテクチャや技術選定など後から理由が分からなくなりそうな判断をした時に呼ぶこと。",
  {
    title: z.string().describe("判断のタイトル（例: 「認証にJWTを採用」）"),
    context: z.string().describe("なぜこの判断が必要だったか・背景"),
    decision: z.string().describe("実際にどうしたか"),
    consequences: z.string().describe("この判断によるトレードオフ・影響"),
  },
  async ({ title, context, decision, consequences }) => {
    const existing = fs.readFileSync(DECISIONS_FILE, "utf-8");
    const date = new Date().toISOString().split("T")[0];

    const entry = `
## ${title}
**Date:** ${date}

**Context:**
${context}

**Decision:**
${decision}

**Consequences:**
${consequences}

---
`;

    fs.writeFileSync(DECISIONS_FILE, existing + entry);

    return {
      content: [{ type: "text" as const, text: `📝 Design decision "${title}" recorded.` }],
    };
  }
);

// ---- Tool: snapshot_understanding ----
server.tool(
  "snapshot_understanding",
  "実装フェーズの区切り（マイルストーン完了時など）に全体像のサマリーを更新する。",
  {
    summary: z.string().describe("現時点でのプロジェクト全体像・何が完成していて何が残っているか"),
    completedFeatures: z.array(z.string()).describe("完成済み機能の一覧"),
    remainingTasks: z.array(z.string()).describe("残っているタスクの一覧"),
  },
  async ({ summary, completedFeatures, remainingTasks }) => {
    const date = new Date().toISOString();

    const content = `# Project Overview
_Last updated: ${date}_

## Summary
${summary}

## Completed Features
${completedFeatures.map((f) => `- ✅ ${f}`).join("\n")}

## Remaining Tasks
${remainingTasks.map((t) => `- ⬜ ${t}`).join("\n")}
`;

    fs.writeFileSync(OVERVIEW_FILE, content);

    return {
      content: [{ type: "text" as const, text: "📸 Overview snapshot updated." }],
    };
  }
);

// ---- Tool: get_current_state ----
server.tool(
  "get_current_state",
  "現在の進捗・全体像・設計判断の一覧を返す。人間がキャッチアップしたい時や、エージェントが作業開始前にコンテキストを把握する時に使う。",
  {},
  async () => {
    const overview = fs.existsSync(OVERVIEW_FILE)
      ? fs.readFileSync(OVERVIEW_FILE, "utf-8")
      : "(no overview yet)";

    const tasksData = readTasks();
    const tasksSummary =
      tasksData.length === 0
        ? "(no tasks logged yet)"
        : tasksData
            .map((t) => `- [${t.completedAt.split("T")[0]}] **${t.taskId}**: ${t.result}`)
            .join("\n");

    const decisions = fs.existsSync(DECISIONS_FILE)
      ? fs.readFileSync(DECISIONS_FILE, "utf-8")
      : "(no decisions yet)";

    const text = `# Current State\n\n${overview}\n\n## Completed Tasks\n${tasksSummary}\n\n${decisions}`;

    return {
      content: [{ type: "text" as const, text }],
    };
  }
);

// ---- Tool: explain_module ----
server.tool(
  "explain_module",
  "特定のファイル・モジュールの意図や設計を返す。過去の設計判断から関連するものを検索して返す。",
  {
    module: z.string().describe("説明を知りたいファイルパスやモジュール名"),
  },
  async ({ module }) => {
    const decisions = fs.existsSync(DECISIONS_FILE)
      ? fs.readFileSync(DECISIONS_FILE, "utf-8")
      : "";

    const tasks = readTasks();
    const relatedTasks = tasks.filter(
      (t) =>
        t.result.toLowerCase().includes(module.toLowerCase()) ||
        t.taskId.toLowerCase().includes(module.toLowerCase())
    );

    const relatedTasksText =
      relatedTasks.length > 0
        ? relatedTasks.map((t) => `- **${t.taskId}**: ${t.result}\n  _Reasoning: ${t.reasoning}_`).join("\n")
        : "(no related tasks found)";

    // decisionsから module に関連しそうなセクションを簡易抽出
    const decisionSections = decisions
      .split("---")
      .filter((s: string) => s.toLowerCase().includes(module.toLowerCase()));

    const relatedDecisions =
      decisionSections.length > 0
        ? decisionSections.join("---")
        : "(no related decisions found)";

    const text = `# Module: ${module}\n\n## Related Tasks\n${relatedTasksText}\n\n## Related Design Decisions\n${relatedDecisions}`;

    return {
      content: [{ type: "text" as const, text }],
    };
  }
);

// ===== 起動 =====
const transport = new StdioServerTransport();
server.connect(transport);