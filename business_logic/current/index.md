# Business logic: current

| Document | Purpose | Main code |
|---|---|---|
| [workflows/fact-check-pipeline.md](workflows/fact-check-pipeline.md) | How a video excerpt or selected text becomes a fact check: capture, queue, pauses, AI call, parsing, history | `entrypoints/background.ts`, `lib/video-session.ts`, `lib/queue.ts`, `lib/providers.ts`, `lib/factcheck.ts` |

Terms: [glossary.md](glossary.md).
