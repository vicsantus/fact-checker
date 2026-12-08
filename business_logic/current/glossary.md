# Glossary

| Term | Meaning |
|---|---|
| Check | One request to the AI and its result: the claims found in one excerpt or selection, with verdicts and sources. Stored in the history. |
| Claim | One verifiable factual statement extracted by the AI. |
| Verdict | `true`, `false`, `misleading` or `unverified`. |
| Excerpt | About one minute of a video's speech, from captions or from a transcription. |
| Session | The video being checked (its id, or the page URL). Groups excerpts and their checks. |
| Folding | Appending a new excerpt to the same video's check that is still waiting in the queue. |
| Pause (halt) | Period after a fatal error during which video excerpts are not sent to that AI provider. |
| Fatal error | An error retrying cannot fix: no key, wrong key, no credit, unknown model, no search quota, daily quota spent. |
| Selection | Text the viewer selected and sent with the context menu. |
