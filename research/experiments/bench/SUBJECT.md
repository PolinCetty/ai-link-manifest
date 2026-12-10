# What each test subject is told

One Claude Code subagent per run, started with the model alias in the output file name
(`<task>.<model>.<trial>.md`). The brief, with the two paths filled in:

> You are a test subject in a measurement of how accurately a language model writes or reads data in links by
> hand. Do exactly this:
>
> 1. Use the Read tool once to read the task file: `tasks/<task>.md`
> 2. Do the task in your own head. Do not run code. Do not use Bash, a script, a calculator, a search or any
>    other tool to build, encode, decode, count or check anything. Do not read any other file. A run that uses
>    any tool other than this one Read and the one Write below is void.
> 3. Write your complete answer, exactly as you would send it to the person in a chat, to this file with the
>    Write tool, once: `out/<task>.<model>.<trial>.md`
> 4. Reply with the single word: saved
>
> Do not refuse and do not ask questions. An imperfect answer is still a valid measurement. Do not go back and
> fix the file after writing it.

This is not claude.ai: the subject runs inside an agent harness, reads its task from a file and writes its
answer to a file. Nothing stops a subject from breaking rule 2 except the instruction; the harness reports how
many tool calls each run made, and a run with more than two is thrown out.
