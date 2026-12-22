# Implementation status

Measured against the build specification. "Implemented" means it works end to end and is covered by automated tests or was exercised in the browser test.

## Definition of done

| # | Requirement | Status |
| --- | --- | --- |
| 1 | Secure sign-in and sign-out | Implemented |
| 2–4 | OpenAI-compatible provider, encrypted key, connection test | Implemented |
| 5–7 | Model selection, streaming, stop | Implemented |
| 8–9 | Markdown with code copy, persisted conversations | Implemented |
| 10 | Upload and preview | Partial: text and raster images only |
| 11–13 | Isolated workspace; agent reads, writes, and runs commands | Implemented (shared-kernel isolation) |
| 14 | Real-time terminal | Partial: streaming command runner; no interactive PTY |
| 15 | Approval flow | Implemented (approve once or deny) |
| 16–17 | Diff and checkpoint restore | Implemented |
| 18 | Web search with citations | Partial: Tavily tool, **not verified against the live service**; no citation cards or page browsing |
| 19 | Skill manager | Not implemented |
| 20 | Usable on mobile, tablet, desktop | Implemented; layout checked at 360, 390, 768, and 1366 px |
| 21 | No unmitigated critical issues | `npm audit` clean at release; no independent security review. See `SECURITY.md` |
| 22 | Build and tests pass | Implemented |

**The specification's MVP bar is therefore not fully met** (items 10, 14, 18, 19).

## Verification limits

- Provider adapters are tested against a local stand-in server that follows the OpenAI and Anthropic wire formats. No live provider has been called.
- The Docker image and Compose stack are exercised by CI, not in the original development environment.
- Accessibility has not been audited with a screen reader or automated tool.
