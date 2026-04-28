import fs from "fs";
import { z } from "zod";
import { Task } from "./types";

const TASKS_FILE = "tasks.json";
const DECISIONS_FILE = "design_decisions.md";
export function readTasks(): Task[] {
  return JSON.parse(fs.readFileSync(TASKS_FILE, "utf-8")).tasks;
}

export function writeTasks(data: Task[]) {
  fs.writeFileSync(TASKS_FILE, JSON.stringify({ tasks: data }, null, 2));
}
