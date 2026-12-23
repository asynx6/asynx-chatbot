# Implementation status

| Area | Status |
| --- | --- |
| Chat: streaming, stop, regenerate, edit, rename, pin, delete, search, export, feedback, attachments | Working. Images are sent to the model for the message they are attached to, until the page is reloaded; PDF and Office files up to 5 MB are converted to text |
| Projects: instructions, colour, star, attached files | Working; attached text files are included in the prompt |
| Skills | Ten built-in packs, loaded on demand. Loading and two of their scripts/CLIs are tested; how well a real model follows them is not |
| Agents and activity | Working with a connected model: progress, events, cancel, history; the report is saved as a file. Runs stop if the page closes. |
| Terminal | Sandboxed shell, one command at a time |
| Files | Upload, preview, download, rename, delete |
| Research | Uses the server's own browser; automated tests use a local stand-in search page. Public search engines may block automated visits |
| Settings | All sections saved per account |

## Verification limits

- Model calls are tested against a local stand-in for the OpenAI wire format. No live provider has been called.
- The Docker image and Compose stack are exercised by CI.
- Accessibility has not been audited.
