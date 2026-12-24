---
name: create-simulation
description: Design and save a conversation simulation in Navbe Ghost from a case (purchase flow, complaint, out-of-scope question). Use when the user wants to test how their conversational agent answers, create a test or run it several times.
---

# Create a simulation

1. `list_projects` and pick the project (ask if there is more than one). `list_environments` for the environment; if it is production, ask for confirmation before running.
2. Turn the case into customer turns, in the order a real person would say them, in the language the agent's customers use. Short sentences, no real personal data.
3. Add `checks` only where something is verifiable:
   - `contains` / `not_contains`: text in the reply.
   - `field_exists` / `field_equals`: a field of the response JSON, with `path` (`flag`, `tool_executions[0].tool`).
   - `list_contains`: a value inside a list (`tool_executions[*].tool` includes `book_visit`).
   A low-risk turn needs no checks: HTTP 2xx and a non-empty reply are always verified.
4. `save_simulation` (with `id` to update an existing one; it replaces all turns).
5. To run: `run_simulations` with `repetitions` (1-20; repetitions reveal intermittent failures). Each run uses its own `customer_id`. Then `get_batch` until nothing is `queued` or `running`, and `show_run` on one run to show the chat.

Do not invent checks: if you do not know what the agent should answer, ask. Answer the user in their language.
