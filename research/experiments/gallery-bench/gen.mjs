// Writes tasks/<id>.md from tasks.mjs: each file is the prompt the lab's /gallery page makes for that task.
// Run after changing a task or the page's prompt: node gen.mjs   (a repo test fails if a file is out of date)
import { mkdirSync, writeFileSync } from 'node:fs';
import { TASKS, taskPrompt } from './tasks.mjs';

mkdirSync(new URL('./tasks/', import.meta.url), { recursive: true });
for (const task of TASKS) {
  writeFileSync(new URL(`./tasks/${task.id}.md`, import.meta.url), `${taskPrompt(task)}\n`);
  console.log(`tasks/${task.id}.md written (${taskPrompt(task).length} characters)`);
}
