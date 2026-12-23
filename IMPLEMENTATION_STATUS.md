# Implementation status

Measured against the Definition of Done in the build specification. For every other section, see the [specification audit](docs/SPEC_AUDIT.md). "Implemented" means it works end to end and is covered by automated tests or was exercised in the browser test.

## Definition of done

| # | Requirement | Status |
| --- | --- | --- |
| 1 | Secure sign-in and sign-out | Implemented |
| 2–4 | OpenAI-compatible provider, encrypted key, connection test | Implemented |
| 5–7 | Model selection, streaming, stop | Implemented |
| 8–9 | Markdown with code copy, persisted conversations | Implemented |
| 10 | Upload and preview | Implemented for text, raster images, PDF, DOCX, XLSX, PPTX, and ZIP listings. Other formats are download only |
| 11–13 | Isolated workspace; agent reads, writes, and runs commands | Implemented (shared-kernel isolation) |
| 14 | Real-time terminal | Implemented: interactive PTY |
| 15 | Approval flow | Implemented (approve once or deny) |
| 16–17 | Diff and checkpoint restore | Implemented |
| 18 | Web search with citations | Implemented with source cards and a page reader, but search is **not verified against the live Tavily service** and needs `TAVILY_API_KEY` |
| 19 | Skill manager | Implemented: install from a manifest and run scripts in the sandbox. No registry |
| 20 | Usable on mobile, tablet, desktop | Implemented; layout checked at 360, 390, 768, and 1366 px |
| 21 | No unmitigated critical issues | `npm audit` clean at release; no independent security review. See `SECURITY.md` |
| 22 | Build and tests pass | Implemented |

Item 18 still needs a run against the live search service. The Definition of Done is an MVP bar; **most of the wider specification is not built yet.**

## Verification limits

- Image attachments are only tested against the stand-in server; a model without vision support will reject them.
- Provider adapters are tested against a local stand-in server that follows the OpenAI, Anthropic, and Gemini wire formats. No live provider has been called.
- The Docker image and Compose stack are exercised by CI, not in the original development environment.
- Accessibility has not been audited with a screen reader or automated tool.
