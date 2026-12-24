# Third-party material in research

The research engine is this repository's own TypeScript pipeline. It does not install or run third-party
skills. A few rules were adapted from public research-skill projects and moved into our prompts and code;
this file records where they came from.

| Source | License | What we took | Where it lives |
|---|---|---|---|
| [`themrtramble/deep-skills`](https://github.com/themrtramble/deep-skills) (`deep-research/`) | MIT | The 1–5 source-quality rubric (official/primary, technical with methodology, reputable media, aggregator/undated, promotion), the independent-source check, the stop rules (answered, two rounds without new claims, budget spent) and the `full` / `partial` / `none` answer status. | `apps/api/src/research/researcher.ts` (`scoreSource`, `corroborate`, `investigate`) |
| [`langchain-ai/open_deep_research`](https://github.com/langchain-ai/open_deep_research) | MIT | The supervisor/researcher split: a lead splits the question, researchers work in parallel, and each researcher hands back a short summary instead of raw pages. | `apps/api/src/research/plan.ts`, `apps/api/src/research/researcher.ts`, `apps/api/src/research/pipeline.ts` |
| Anthropic, *How we built our multi-agent research system* | Article (ideas only, no code) | Lead plus parallel sub-agents, clear briefs per sub-question, an explicit effort budget per mode, and a separate citation step. | `apps/api/src/research/model.ts` (`BUDGET`), `apps/api/src/research/writer.ts` |
| `199-biotechnologies/claude-deep-research-skill` | No LICENSE file | Ideas only: depth modes and per-claim verification. No text or code was copied. | `apps/api/src/research/writer.ts` |

The MIT licenses of the first two projects permit reuse with attribution. Their text is not vendored here:
only short rules were rewritten in our own words.

## Libraries

`unpdf` (MIT) reads PDF pages in `apps/api/src/web.ts`. `playwright` (Apache-2.0) drives the browser used by
search and page reading.
