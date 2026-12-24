---
name: investigate-failure
description: Investigate why a Navbe Ghost run or batch failed, find the exact turn and propose what to change. Use when the user says a test failed, the agent answered badly, or asks to review results.
---

# Investigate a failure

1. If you do not have the run: `list_runs` with `status: "failed"` (or `"error"`) for the project and take the latest, or those of the `batchId` the user mentions.
2. `get_run`: look at the first turn with `failures` or `error`. Those turns include the raw `request` and `response` (secrets already hidden).
3. Classify before giving an opinion:
   - **Non-2xx HTTP or `error`**: a problem of the agent or the environment (URL, token, timeout), not of the conversation.
   - **Empty reply**: the agent answered but `replyPath` does not point to the text; check the `response` JSON.
   - **Failed check**: did the agent answer badly, or is the check too strict? Quote the actual reply.
4. If several runs of a batch fail at the same turn the failure is systematic; if they fail at different turns or only some do, it is intermittent. Compare 2 or 3 with `get_run`.
5. Show the evidence with `show_run` and summarize: turn, what was expected, what was answered, likely cause and suggested change (in the agent or the check). Fix a check with `save_simulation` only if the user approves.

Answer the user in their language.
