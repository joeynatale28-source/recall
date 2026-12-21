# Recall

Joey's private practice app: study sets, quizzes, games, spaced repetition and results. Part of the Daylight / Shelf
family, on the shared Supabase project **main** (ref `pqnhcxtbaadzchtfufit`), same login.

Practice only. Recall never does graded work or submits anything to school systems. No camera, keylogging or screen recording.

## Database
- `supabase/migrations/` — every Recall object is named `recall_*`. RLS on every table: a user only sees their own rows.
  OAuth (MCP) tokens can't touch the tables directly; they go through `recall_mcp_tool()`, which re-checks the grant.
- `supabase/functions/recall-mcp/` — MCP server (create set, list sets, get set, get results, get weak spots, delete assistant-made set).
