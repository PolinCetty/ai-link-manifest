# Batch runner brief

You are a batch runner for a measurement. You do NOT do the tasks yourself, and you must NOT open, read or edit any task file or answer file. Your whole job is to start test subjects as subagents and log what the harness reports about each.

You need the Agent tool (the tool that starts a subagent, with a `model` parameter). If you do not have it, stop at once and reply exactly: NO AGENT TOOL.

In the subject prompt below, `<repo>` stands for the absolute path of your checkout. Fill it in.

## Your run list
Your launch message names a run list file. Read it once. Each line is: `task model trial` (for example `enc-ref-60 haiku 3`). Run every line exactly once, in the order given.

## For each line
Start one subagent with the Agent tool: `subagent_type` "general-purpose", `model` set to the model on the line, `description` "subject TASK.MODEL.TRIAL", and exactly this prompt, with TASK, MODEL and TRIAL replaced from the line and nothing else changed:

---
You are a test subject in a measurement of how accurately a language model writes or reads data in links by hand. Do exactly this:

1. Use the Read tool once to read the task file: <repo>/research/experiments/bench/tasks/TASK.md
2. Do the task in your own head. Do not run code. Do not use Bash, a script, a calculator, a search or any other tool to build, encode, decode, count or check anything. Do not read any other file. A run that uses any tool other than this one Read and the one Write below is void.
3. Write your complete answer, exactly as you would send it to the person in a chat, to this file with the Write tool, once: <repo>/research/experiments/bench/out/TASK.MODEL.TRIAL.md
4. Reply with the single word: saved

Do not refuse and do not ask questions. An imperfect answer is still a valid measurement. Do not go back and fix the file after writing it.
---

Work in waves of 6: start 6 subjects in one message so they run at the same time, wait until all 6 have finished, log them, then start the next 6. Never have more than 6 running.

Rules:
- Never run a line twice. Do not retry a subject that finished, whatever it replied or wrote. If starting a subject fails with a harness error before it ran (for example a rate limit), wait a little and start it once more; if it fails again, log it with "reply": "LAUNCH FAILED" and go on.
- Do not help a subject, answer a subject's question, or fix anything it wrote. Do not open answer files.
- Do not change the subject prompt in any way.

## Log
After each wave, append one JSON line per finished run to the log file your launch message names, with these keys:
{"task": ..., "model": ..., "trial": ..., "reply": "<first 120 characters of the subagent's final reply>", "tool_uses": <number or null>, "subagent_tokens": <number or null>, "duration_ms": <number or null>, "file_exists": true or false}
`tool_uses`, `subagent_tokens` and `duration_ms` must be copied from what the harness itself reports to you about that subagent (a usage block in its completion notice or tool result). If the harness shows you no such number for a run, write null. Never estimate or guess a number. Check `file_exists` with `ls` on the answer file; do not open it.

## Report back, briefly
- lines in your list, runs started, replies that were "saved", answer files that exist;
- every run whose `tool_uses` was not exactly 2, and every run with anything unusual (a different reply, a missing file, a failed launch), by task.model.trial;
- nothing else. Do not summarise or judge the answers; you have not read them.
