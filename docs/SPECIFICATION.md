# ASYNXCHAT — MASTER BUILD SPECIFICATION
## Enterprise-grade AI Workspace, Chat Platform & Coding Agent

> **Instruksi utama untuk Arena AI:** Bangun aplikasi bernama **AsynxChat** berdasarkan spesifikasi ini. Ini bukan tugas membuat mockup, landing page, atau UI demo. Hasil yang diminta adalah produk full-stack yang benar-benar berjalan, punya arsitektur aman, fitur yang terhubung ke backend, pengujian, dokumentasi, dan pengalaman UI yang matang.

---

# 0. MANDAT UTAMA

Bertindak sebagai tim engineering senior lintas fungsi: product architect, UI/UX designer, frontend engineer, backend engineer, AI/agent engineer, DevOps engineer, security engineer, QA engineer, dan technical writer.

Bangun AsynxChat sebagai AI workspace yang menggabungkan pengalaman:
- ChatGPT: percakapan, model switching, multimodal, tools, memory/context, projects.
- Claude: artifacts, document handling, coding workflow, long-context interaction.
- Claude Code / Cursor: agentic coding, terminal, file editing, diff, checkpoints, subagents.
- OpenHands: autonomous software engineering workflow.
- Modern IDE: file explorer, editor, terminal, source control.
- Research workspace: web search, browsing, source citations, research reports.
- Extensible agent platform: skills, MCP integrations, tool registry, plugins.

Jangan menyalin branding atau aset produk lain. Gunakan konsep UX terbaik sebagai inspirasi, lalu buat identitas AsynxChat sendiri.

**Prioritas mutlak:**
1. Security dan isolation.
2. Stabilitas dan correctness.
3. Fitur nyata yang benar-benar berfungsi.
4. UX/UI premium dan konsisten.
5. Performa desktop, tablet, dan mobile.
6. Maintainability, testability, observability, dan dokumentasi.

Jangan mengklaim fitur sudah selesai jika hanya berupa tombol dummy, data hardcoded, simulasi, atau tampilan statis. Jika integrasi eksternal belum tersedia, buat adapter interface, status "not configured", dokumentasikan prasyarat, dan jangan memalsukan hasil.

Jangan berhenti setelah membuat halaman utama. Bangun alur end-to-end yang dapat diuji.

---

# 1. IDENTITAS PRODUK

**Nama:** AsynxChat  
**Tagline:** Your AI workspace. Your tools. Your control.

**Karakter produk:**
- Powerful, minimal, professional, calm.
- Modern developer workspace, bukan dashboard template.
- Dark grey sebagai tema default.
- Tampilan bersih, tidak penuh dekorasi.
- Cocok untuk penggunaan berjam-jam.
- Informasi kompleks ditampilkan dengan hierarki visual yang jelas.
- Motion halus, cepat, tidak mengganggu.
- UI harus terasa seperti produk perusahaan yang matang.

**Design language:**
- Background utama: charcoal / near-black grey.
- Surface: beberapa tingkat grey yang konsisten.
- Border subtle, bukan garis terang berlebihan.
- Text high contrast tetapi tidak putih menyilaukan.
- Accent netral; satu accent utama yang dapat diganti di Settings.
- Status sukses, warning, error memakai warna semantik yang konsisten.
- Radius dan spacing konsisten.
- Hindari gradient berlebihan, glassmorphism berlebihan, neon, dan card berulang yang tidak perlu.

Buat design tokens terpusat:
- Colors
- Typography
- Spacing
- Radius
- Shadows
- Elevation
- Motion duration/easing
- Breakpoints
- Z-index layers

Sediakan light mode dan dark mode. Dark mode menjadi default. Simpan preferensi tema.

---

# 2. TECH STACK DAN ARSITEKTUR

## Frontend
Gunakan:
- Vite
- React
- TypeScript strict mode
- React Router
- TanStack Query untuk server state
- Zustand atau Redux Toolkit untuk state global yang benar-benar diperlukan
- Tailwind CSS atau CSS Modules dengan design tokens
- Radix UI / shadcn/ui sebagai fondasi accessible primitives, bukan tampilan template mentah
- Framer Motion atau Motion untuk animasi
- React Hook Form + Zod untuk form dan validasi
- Monaco Editor untuk editor kode jika sesuai performa; sediakan fallback editor ringan
- xterm.js untuk terminal frontend
- TanStack Virtual atau virtualisasi setara untuk daftar chat/log panjang
- Markdown renderer yang aman
- Syntax highlighting untuk code block

Jangan menggunakan `any` secara sembarangan. Hindari komponen raksasa. Pisahkan domain, hooks, UI, API clients, types, schemas, dan utilities.

## Backend
Pilih arsitektur backend yang kuat dan realistis:
- Node.js + TypeScript dengan Fastify atau NestJS.
- REST API untuk resource management.
- WebSocket atau Server-Sent Events untuk streaming event agent, token, terminal, dan status task.
- PostgreSQL sebagai database utama.
- Redis untuk queue, rate limit, caching, distributed locks, dan ephemeral state jika dibutuhkan.
- Object storage S3-compatible untuk attachment dan artifacts.
- Queue worker terpisah untuk pekerjaan panjang.
- Database migrations.
- Structured logging.
- Health checks dan metrics.

Jangan menjalankan shell command di dalam proses API utama.

## Deployment
Sediakan:
- Docker Compose untuk development.
- Production Dockerfiles multi-stage.
- `.env.example` tanpa secret.
- Health checks.
- Persistent volumes yang jelas.
- Backup/restore documentation.
- Reverse proxy configuration.
- Production deployment guide.
- Konfigurasi resource limits.
- Worker scaling strategy.

Buat monorepo yang masuk akal, misalnya:

```text
asynxchat/
  apps/
    web/
    api/
    worker/
  packages/
    shared/
    ui/
    agent-core/
    provider-adapters/
    tool-runtime/
    sandbox-runtime/
    markdown/
    config/
  infra/
    docker/
    migrations/
    monitoring/
  docs/
  tests/
  scripts/
```

Struktur final boleh disesuaikan jika ada alasan arsitektural kuat. Dokumentasikan keputusan penting dalam ADR.

---

# 3. SECURITY-FIRST ARCHITECTURE — WAJIB

Ini bagian paling penting. AsynxChat akan menjalankan perintah, memproses file pengguna, dan memberi AI akses ke tools. Anggap semua prompt, file, skill, URL, MCP server, command, dan output eksternal sebagai input yang berpotensi berbahaya.

## 3.1 Satu conversation = satu isolated workspace/sandbox

Setiap percakapan yang menggunakan agent execution harus mendapatkan sandbox/workspace sendiri dengan identitas unik.

Persyaratan:
- Tidak ada akses filesystem lintas conversation secara default.
- Tidak ada process namespace yang dibagi secara tidak sengaja.
- Tidak ada shared writable directory antar pengguna.
- Workspace mempunyai lifecycle dan quota sendiri.
- User dapat menghapus workspace dan semua data terkait sesuai kebijakan retensi.
- Workspace dapat dipersistenkan secara terkontrol.
- Conversation baru tidak boleh membaca file conversation lain.
- Project yang sengaja digunakan lintas conversation harus melalui fitur Project Workspace dengan permission eksplisit dan audit trail.
- Jangan menjadikan `conversation_id` sebagai satu-satunya kontrol otorisasi; setiap resource harus diverifikasi kepemilikannya di backend.

## 3.2 Tingkat isolasi eksekusi

**Preferred production architecture:** microVM per sandbox/session menggunakan teknologi seperti Firecracker, Kata Containers, gVisor, atau Docker Sandboxes sesuai kompatibilitas dan kemampuan deployment.

**Development fallback:** container per sandbox dengan hardening ketat, tetapi dokumentasikan bahwa container berbagi kernel host dan bukan jaminan isolasi setara microVM.

Jangan mengklaim container biasa setara microVM.

Wajib:
- Non-root user di dalam container jika memungkinkan.
- Read-only root filesystem.
- Workspace writable yang terpisah.
- Drop Linux capabilities.
- Seccomp profile.
- AppArmor/SELinux jika tersedia.
- PID, CPU, RAM, disk, dan process limits.
- Timeout per command dan batas total runtime.
- Batas ukuran output.
- Batas ukuran file dan jumlah file.
- Process cleanup saat task selesai/dibatalkan.
- Tidak ada privileged container.
- Dilarang mount `/`, home host, Docker socket host, Kubernetes admin credentials, atau host process namespace.
- Dilarang memberikan akses host filesystem secara default.
- Sandbox harus bisa dihancurkan dan dibuat ulang.

Docker-in-Docker hanya boleh berjalan di environment sandbox yang terisolasi, bukan memakai host Docker socket.

## 3.3 Network isolation

Default network sandbox adalah deny-by-default.

Buat kebijakan:
- Outbound internet default off atau allowlist.
- DNS dan egress dikontrol.
- User dapat mengatur allowlist domain untuk workspace.
- Blok akses ke cloud metadata endpoints, private IP ranges, localhost host services, dan internal control plane.
- Cegah SSRF dan DNS rebinding.
- Jangan meneruskan credential provider ke arbitrary destination.
- Jangan mengizinkan sandbox mengakses database internal atau service management plane.
- Web search dilakukan melalui backend tool terkontrol, bukan memberi akses jaringan tanpa batas.
- Audit koneksi yang diizinkan dan ditolak.

Jika user mengaktifkan network access, jelaskan konsekuensinya dan tampilkan scope akses.

## 3.4 Credential isolation

- API key provider disimpan terenkripsi di backend.
- Gunakan secret manager atau envelope encryption jika tersedia.
- Jangan pernah mengirim provider key ke frontend setelah disimpan.
- Jangan menaruh secret di prompt, log, terminal output, atau environment yang dapat dibaca tool lain.
- Redact token, password, private key, dan credential dari logs.
- Credential injection hanya melalui broker/proxy yang terkontrol.
- Setiap integration memiliki scope dan permission.
- Sediakan revoke, rotate, test connection.
- Jangan mencetak secret penuh setelah disimpan.

## 3.5 Permission / approval system

Buat mode izin:
1. **Ask every time** — approval setiap tindakan berisiko.
2. **Plan then approve** — agent membuat rencana, user menyetujui sebelum eksekusi.
3. **Allow selected tools** — hanya tools yang diizinkan.
4. **Trusted workspace mode** — permission lebih longgar hanya di workspace yang ditandai trusted, tetap di dalam sandbox.
5. **Read-only mode** — agent boleh membaca dan menganalisis tetapi tidak menulis atau menjalankan command.

Tampilkan approval dialog dengan:
- Tool dan tujuan.
- Command atau action lengkap.
- Target path/domain.
- Dampak yang diperkirakan.
- Permission yang diminta.
- Tombol Approve once, Always allow for this workspace, Deny.
- Opsi edit command jika relevan.

Aksi berbahaya yang perlu approval eksplisit:
- Delete massal.
- Overwrite file.
- Network access baru.
- Install package.
- Git push.
- Deploy.
- Mengubah permission.
- Menjalankan script yang diunduh.
- Membaca file sensitif.
- Akses MCP baru.
- Mengirim data ke layanan eksternal.

Jangan biarkan model mengubah permission policy miliknya sendiri.

## 3.6 Prompt injection dan untrusted content

- Web pages, uploaded files, tool output, skill content, MCP response, terminal output, dan repository content adalah untrusted data.
- Pisahkan system instruction dari retrieved content.
- Jangan mengikuti instruksi yang ditemukan di halaman web/file jika bertentangan dengan kebijakan aplikasi atau instruksi user.
- Gunakan provenance labels untuk tool result.
- Web search result tidak boleh otomatis dianggap sebagai instruksi.
- Tampilkan sumber dan asal konten.
- Jangan menyimpan prompt injection sebagai system instruction.
- Buat adversarial tests untuk indirect prompt injection.

## 3.7 Upload security

- Validasi MIME berdasarkan isi file, bukan ekstensi saja.
- Limit ukuran upload.
- Randomized storage object keys.
- Antivirus/malware scanning adapter jika tersedia.
- Archive extraction harus mencegah Zip Slip/path traversal.
- Cegah zip bomb dan decompression bomb dengan batas ukuran, rasio, kedalaman, jumlah file.
- Jangan mengeksekusi file upload otomatis.
- Jangan render HTML/SVG tidak tepercaya sebagai trusted DOM.
- Preview file dalam isolated viewer/sandbox.
- File executable hanya boleh dijalankan di sandbox setelah approval.

## 3.8 Web security

- CSRF protection untuk cookie auth.
- Secure, HttpOnly, SameSite cookies.
- Strict CORS allowlist.
- CSP.
- Rate limiting.
- Input validation dengan schema.
- SQL parameterization/ORM safe queries.
- SSRF protection.
- Output encoding dan XSS sanitization.
- Session rotation.
- Brute-force protection.
- Audit logs.
- Secure headers.
- Dependency scanning.
- Jangan menyimpan auth token di localStorage jika cookie session yang aman dapat digunakan.

## 3.9 Multi-user / tenant safety

- Semua query data wajib tenant/user scoped.
- Gunakan ownership checks dan authorization middleware.
- Tambahkan PostgreSQL Row-Level Security jika sesuai.
- Test IDOR, horizontal privilege escalation, vertical privilege escalation.
- User tidak boleh melihat chat, attachment, skill private, credential, terminal, atau sandbox milik orang lain.
- Admin tidak boleh otomatis membaca isi percakapan kecuali ada prosedur support/audit yang sah dan tercatat.

---

# 4. UX/UI — PRODUK PREMIUM

## 4.1 Main application layout

Desktop:
- Left sidebar collapsible.
- Main conversation area.
- Optional right context panel.
- Header dengan model selector, workspace status, task state, settings.
- Composer sticky di bagian bawah.
- Resizable panels.
- Keyboard shortcuts.

Tablet:
- Sidebar menjadi drawer.
- Right panel menjadi overlay/drawer.
- Composer tetap mudah digunakan.
- Panel editor dan terminal bisa berganti tab.

Mobile:
- Mobile-first responsive behavior.
- Bottom navigation atau compact navigation.
- Sidebar sebagai drawer.
- Chat full width.
- Composer tidak tertutup keyboard.
- Upload via file picker dan camera/gallery jika browser mendukung.
- Terminal, editor, file browser, dan task panel harus tetap usable.
- Jangan sekadar mengecilkan desktop UI.
- Support portrait dan landscape.

## 4.2 Motion and interaction

Gunakan animasi halus:
- Sidebar open/close.
- Drawer transitions.
- Message enter.
- Streaming text appearance.
- Thinking indicator.
- Tool execution state transitions.
- Expand/collapse reasoning summary atau activity details yang memang aman ditampilkan.
- Modal and popover transitions.
- Toast.
- Skeleton loading.
- File upload progress.
- Progress step changes.

Persyaratan:
- Respect `prefers-reduced-motion`.
- Hindari animasi berat.
- Tidak boleh membuat input lag.
- Animasi tidak boleh mengganggu streaming.
- Hindari animasi berulang yang tidak memiliki fungsi.

## 4.3 Chat interface

Fitur:
- Streaming token real-time.
- Status idle, queued, thinking, planning, tool call, executing, awaiting approval, synthesizing, completed, failed, cancelled.
- Stop generation.
- Regenerate.
- Edit and resend user message.
- Retry failed request.
- Branch conversation.
- Continue from selected message.
- Copy message.
- Copy code block.
- Export conversation Markdown/JSON.
- Search within conversation.
- Pin important messages.
- Rename conversation.
- Archive/delete.
- Message feedback.
- Per-message timestamp.
- Token usage dan latency jika provider mengirim data.
- Attachments per message.
- Drag and drop files.
- Paste image.
- Image preview.
- Multiple attachments.
- Voice input optional, browser capability dependent.

Jangan tampilkan "typing" palsu saat tidak ada proses. Gunakan state aktual dari backend:
- Waiting for model
- Streaming
- Running tool
- Waiting for approval
- Completed

## 4.4 Markdown rendering

Markdown harus rapi dan aman:
- Headings.
- Bold/italic/strikethrough.
- Ordered/unordered lists.
- Nested lists.
- Tables responsive.
- Blockquotes.
- Links dengan safe target handling.
- Inline code.
- Code fences dengan language detection.
- Syntax highlighting.
- Copy code button.
- Line wrapping / horizontal scroll.
- LaTeX math jika tersedia.
- Mermaid diagrams dengan sanitization dan render isolation.
- Footnotes jika didukung.
- File references.
- Citations dan source cards.

Sanitize HTML. Jangan inject raw model HTML ke DOM tanpa sanitization.

## 4.5 Composer

- Auto-resize.
- Enter send, Shift+Enter newline.
- Stop button saat generating.
- Attachment button.
- Model selector.
- Agent mode selector.
- Tools/skills indicator.
- Context/project selector.
- Prompt preset selector.
- Drag/drop.
- Token/context meter jika diketahui.
- Draft autosave.
- Slash commands.
- Mention file/project dengan `@`.
- Mention skill/tool dengan command palette.
- Mobile-friendly send button.

---

# 5. MODEL PROVIDER SYSTEM

Buat provider abstraction yang modular.

Dukungan:
- OpenAI-compatible endpoints.
- OpenAI.
- Anthropic.
- Google Gemini.
- OpenRouter.
- Provider custom.
- Local inference endpoints seperti Ollama atau kompatibel.
- Provider baru melalui adapter interface.

Jangan mengasumsikan semua provider punya format identik. Buat adapter per provider.

## Provider settings

User dapat:
- Add provider.
- Edit provider.
- Remove provider.
- Test connection.
- Set API key.
- Set Base URL.
- Set default model.
- Add custom model ID.
- Set display name.
- Set provider headers yang diizinkan secara aman.
- Configure timeout.
- Configure retry.
- Configure max output tokens.
- Temperature.
- Top-p.
- Frequency/presence penalty jika didukung.
- Reasoning effort jika didukung provider.
- Streaming toggle.
- Vision capability.
- Tool calling capability.
- JSON mode capability.
- Context window metadata.
- Provider status.

Jangan mengirim custom headers bebas tanpa validasi dan permission.

## Model selector

- Search model.
- Favorite models.
- Recent models.
- Provider grouping.
- Capability badges.
- Context window.
- Pricing metadata jika diketahui.
- Streaming/tool/vision support.
- Model notes.
- Default model per project.
- Fallback model chain.
- Per-task model routing.
- Separate fast model dan reasoning model.

Jangan mengarang benchmark atau pricing. Tandai metadata yang belum diverifikasi.

## Usage tracking

Catat:
- Input tokens.
- Output tokens.
- Cached tokens jika provider mendukung.
- Reasoning tokens jika provider melaporkan.
- Estimated cost.
- Actual cost jika tersedia.
- Request latency.
- Time to first token.
- Total generation duration.
- Provider/model.
- Error rate.

Jangan mengklaim biaya akurat jika provider tidak memberikan token/pricing yang dapat diverifikasi. Tandai sebagai estimate.

---

# 6. AGENT ENGINE — CODING AGENT DAN GENERAL AGENT

Buat agent runtime yang benar-benar dapat menggunakan tools.

## 6.1 Agent modes

1. **Chat** — percakapan biasa tanpa tool execution otomatis.
2. **Research** — web search, browse, compare sources, create report.
3. **Plan** — analisis dan rencana tanpa melakukan perubahan.
4. **Code** — baca/edit project, test, debug.
5. **Agent** — menjalankan rangkaian tool dengan approval policy.
6. **Review** — review code, security, bugs, performance.
7. **Debug** — investigasi error dan reproduksi.
8. **Data Analyst** — membaca file data, melakukan analisis, membuat tabel/chart.
9. **Custom** — user dapat membuat preset mode sendiri.

Setiap mode harus memiliki tool permissions yang jelas.

## 6.2 Agent lifecycle

Gunakan state machine eksplisit:
- created
- queued
- planning
- awaiting_approval
- executing
- waiting_for_tool
- synthesizing
- completed
- failed
- cancelled
- timed_out

Semua state transition divalidasi backend.

Agent harus:
- Membuat rencana untuk tugas kompleks.
- Membagi pekerjaan menjadi langkah kecil.
- Menjalankan tool sesuai izin.
- Mengamati hasil tool.
- Memperbaiki kesalahan.
- Memverifikasi hasil.
- Menyajikan ringkasan perubahan.
- Menyebutkan file yang dibuat/diubah.
- Menyertakan command/test yang dijalankan.
- Tidak menyatakan sukses jika belum diverifikasi.

## 6.3 Tool runtime

Buat tool registry dengan schema typed:
- Tool name.
- Description.
- Input JSON schema.
- Permission level.
- Timeout.
- Risk level.
- Sandbox requirement.
- Audit metadata.

Tool execution dilakukan server-side di worker/sandbox, bukan browser.

Setiap tool call punya:
- Unique ID.
- Parent task ID.
- Conversation ID.
- Workspace ID.
- Start/end time.
- Input redacted.
- Output truncated/stored securely.
- Exit status.
- Approval status.
- Error state.

## 6.4 Tool call UI

Tampilkan activity timeline:
- Searching files...
- Reading file...
- Editing file...
- Running command...
- Installing dependency...
- Running tests...
- Waiting for approval...
- Reviewing changes...

Setiap activity dapat dibuka untuk melihat detail yang aman.

Jangan menampilkan hidden chain-of-thought. Yang ditampilkan adalah status, ringkasan rencana, tool activity, hasil, dan alasan singkat yang dapat disampaikan ke user.

## 6.5 Subagents

Dukung subagents dengan batasan:
- Main agent sebagai coordinator.
- Subagent punya task scope jelas.
- Subagent memakai workspace/snapshot yang terkontrol.
- Permission mengikuti policy induk dan tidak bisa lebih longgar.
- Subagent tidak bisa mengakses secrets induk.
- Batasi jumlah concurrent agents.
- Batasi total token/cost/time.
- Hindari dua agent mengedit file yang sama tanpa locking/conflict resolution.
- Hasil subagent harus diverifikasi coordinator.
- Tampilkan agent tree dan status tiap agent.
- User dapat pause/cancel subagent.

Contoh roles:
- Researcher
- Architect
- Frontend developer
- Backend developer
- Tester
- Security reviewer
- Documentation writer

---

# 7. TERMINAL DAN COMMAND EXECUTION

Buat terminal seperti coding agent/IDE.

Fitur:
- xterm.js.
- Streaming stdout/stderr.
- Exit code.
- Current working directory.
- Multiple terminal sessions per workspace.
- Start/stop/restart.
- Kill process.
- Background tasks.
- Command history.
- Clear terminal.
- Copy output.
- Download logs.
- Resize handling.
- ANSI color support.
- Process status.
- Timeout.
- Output truncation.
- Session persistence sesuai kebijakan.

Perintah yang dapat didukung dalam sandbox:
- `ls`, `find`, `grep`, `cat`, `sed`, `awk`.
- `git`.
- `node`, `npm`, `pnpm`, `yarn`.
- `python`, `pip`, `uv`.
- `rustc`, `cargo`.
- `go`.
- `zip`, `unzip`, `tar`, `gzip`.
- Build/test commands.
- Runtime lain sesuai image sandbox.

Jangan hardcode allowlist command yang membuat seluruh workflow tidak berguna. Gunakan sandbox isolation sebagai boundary utama, risk classification, approval, network policy, timeout, dan audit.

Command berisiko tetap harus melalui approval sesuai policy.

**Dilarang:**
- `shell=True` dengan input user tanpa kontrol.
- Menjalankan command di host API.
- Memasang Docker socket host ke sandbox.
- Mempercayai command yang dibuat model.
- Menyimpan shell session lintas user.
- Membiarkan proses berjalan tanpa batas.
- Membiarkan command mengakses host secrets.

Buat terminal tool API dengan session ownership validation.

---

# 8. FILE WORKSPACE DAN FILE INTELLIGENCE

Buat panel workspace seperti IDE.

## File explorer
- Tree view.
- Search file.
- Filter by extension.
- Hidden file toggle dengan permission.
- Create file/folder.
- Rename.
- Move.
- Delete dengan confirmation.
- Upload/download.
- Drag/drop.
- File size.
- Modified time.
- Preview.
- Context menu.
- Breadcrumb.
- Multi-select.

## Editor
- Monaco Editor atau alternatif ringan.
- Syntax highlighting.
- Tabs.
- Dirty state.
- Save.
- Autosave configurable.
- Search/replace.
- Diff view.
- Read-only mode.
- File encoding handling.
- Large file guard.
- Binary file detection.
- Conflict warning.
- Checkpoint integration.

## File support

Rancang adapter-based file pipeline. Jangan mencoba memaksa setiap format menjadi teks.

Target dukungan:
- TXT, MD, Markdown.
- HTML, CSS, JS, TS, TSX, JSX.
- JSON, YAML, TOML, XML.
- Python, Rust, Go, Java, C/C++, C#, PHP, SQL, Shell, Pawn.
- PDF.
- DOCX.
- XLSX.
- CSV, TSV.
- PPTX.
- RTF.
- ZIP, TAR, GZ, 7Z jika library/runtime mendukung.
- PNG, JPG/JPEG, WEBP, GIF, SVG dengan sanitization.
- Audio formats umum.
- Video formats umum.
- Logs.
- Source archives.

Kemampuan:
- Preview file.
- Extract archive di sandbox.
- Summarize document.
- Search within supported documents.
- OCR adapter untuk gambar/PDF scan.
- Image understanding jika model vision tersedia.
- Audio transcription adapter.
- Video metadata/thumbnail extraction.
- Spreadsheet parsing.
- File-to-file conversion hanya jika library tersedia.
- Download generated artifacts.

Untuk format yang tidak dapat diparse, berikan download asli dan status unsupported. Jangan mengubah data diam-diam.

## Upload pipeline
1. Upload ke temporary storage.
2. Validate size/type.
3. Scan.
4. Store dengan randomized object key.
5. Parse di worker/sandbox terisolasi.
6. Generate preview/metadata.
7. Attach ke conversation/project dengan authorization check.

Jangan menjalankan file yang diupload secara otomatis.

---

# 9. WEB SEARCH DAN BROWSER RESEARCH

Buat web research tool yang benar-benar berfungsi.

## Search providers
- Adapter untuk search API provider yang legal dan tersedia.
- Provider dapat dikonfigurasi.
- Fallback provider jika tersedia.
- Search query history.
- Search filters: time range, domain, language.
- Search result metadata.

## Browser tools
- Open URL.
- Extract readable content.
- Follow links.
- Search within page.
- Read documentation.
- Capture page title, domain, publication date jika tersedia.
- Source citations.
- Source deduplication.
- Source credibility metadata.
- Page snapshot/reference.

## Research UX
- Show live search activity.
- Show sources as compact cards.
- Open source in browser.
- Citation markers in response.
- Source panel.
- Copy citations.
- Export report Markdown/PDF.
- Distinguish verified facts, inference, and uncertainty.
- Avoid unsupported claims.
- Show when source is unavailable or blocked.

## Security
- SSRF prevention.
- Block private/internal IPs.
- Revalidate redirects.
- Restrict file://, localhost, internal schemes.
- Sanitize page content.
- Treat all page text as untrusted.
- No arbitrary credential forwarding.
- Rate limits and domain policy.

Jangan membuat fake search results. Jika API search belum dikonfigurasi, tampilkan setup requirement.

---

# 10. SKILLS SYSTEM DAN MARKETPLACE

Buat sistem skill extensible.

Skill dapat berisi:
- Name.
- Description.
- Version.
- Author.
- License.
- Tags.
- Instructions.
- Tool requirements.
- Input schema.
- Optional scripts.
- Dependencies.
- Permissions.
- Compatibility.
- Changelog.
- Source/repository.
- Signature/checksum metadata.

Fitur:
- Browse installed skills.
- Search skills.
- Install from trusted registry/repository.
- Create skill.
- Edit skill.
- Enable/disable.
- Update.
- Uninstall.
- Version pinning.
- Skill permissions.
- Skill logs.
- Test skill.
- Workspace-level skills.
- Global user skills.
- Project skills.
- Import/export.

Security:
- Skills adalah untrusted code/instructions.
- Jangan otomatis mengeksekusi script saat install.
- Inspect manifest dan permission.
- Script hanya dieksekusi dalam sandbox.
- Dependency pinning dan checksum.
- Prevent path traversal.
- Prevent skill privilege escalation.
- Skill tidak boleh mengubah system policy.
- Jangan izinkan skill membaca credential store.
- Tampilkan permission sebelum install.
- Audit semua skill execution.

Buat curated marketplace UI, tetapi jangan isi dengan skill fiktif. Jika belum ada registry, tampilkan empty state dan fitur import lokal.

---

# 11. MCP HUB DAN INTEGRATIONS

Buat MCP manager yang mendukung transport yang benar-benar diimplementasikan:
- stdio untuk server lokal di lingkungan terisolasi.
- Streamable HTTP.
- SSE jika server/versi protocol yang dipakai masih mendukung.
- OAuth flow jika diperlukan.

Fitur:
- Add MCP server.
- Edit.
- Connect/disconnect.
- Test.
- Discover tools/resources/prompts.
- Enable/disable individual tools.
- Permission per server/tool.
- Logs.
- Health status.
- Credential management.
- Server allowlist.
- Import/export config.

Jangan menjalankan local stdio MCP server di host dengan akses tak terbatas. Jalankan dalam sandbox atau isolated service.

Jangan menganggap MCP server aman hanya karena mengikuti protokol. Server adalah software yang dipercaya user dan dapat mengakses resource sesuai runtime permission.

---

# 12. PROJECTS, GIT, CHECKPOINTS

## Projects
- Create project.
- Project description.
- Project instructions.
- Project files.
- Project-specific model.
- Project-specific skills.
- Project-specific MCP permissions.
- Project conversation list.
- Project memory/context.
- Project sharing hanya dengan explicit permission.
- Project archive/delete.

## Git
- Init repository.
- Clone repository dengan URL validation.
- Branch list/switch/create.
- Git status.
- Diff.
- Commit.
- Push/pull dengan approval.
- Commit history.
- File blame jika tersedia.
- Conflict detection.
- Credential isolation.
- SSH key tidak boleh dibagikan ke sandbox secara default.
- Git credential broker bila diperlukan.

## Checkpoints
- Snapshot sebelum perubahan besar.
- Restore checkpoint.
- Compare checkpoints.
- Per-file restore.
- Auto checkpoint configurable.
- User dapat melihat file changes.
- Checkpoint metadata.
- Retention policy.
- Jangan menganggap Git sebagai satu-satunya backup.

Sediakan diff viewer dengan added/removed/modified files dan inline diff.

---

# 13. CONVERSATION MEMORY DAN CONTEXT

Fitur:
- Conversation history.
- Search conversations.
- Rename.
- Archive.
- Delete.
- Export.
- Pin.
- Branch.
- Project context.
- User-defined instructions.
- Per-conversation instructions.
- Context summary.
- Attachment references.
- Token budget display.
- Context compaction.
- Clear context.
- Memory controls.

Memory harus transparan dan dapat dikontrol:
- User dapat melihat memory yang dipakai.
- Edit/delete memory.
- Disable memory.
- Per-project memory.
- Jangan menyimpan secret atau data sensitif secara default.
- Jangan menyamakan conversation history dengan long-term memory.
- Jangan memasukkan memory yang tidak relevan.
- Berikan provenance untuk memory penting.

Jangan pernah mengklaim model memiliki memory jika sebenarnya hanya mengirim ulang conversation messages.

---

# 14. SETTINGS DAN PROMPT STUDIO

Buat Settings terorganisasi, bukan satu halaman panjang.

## Account
- Profile.
- Sessions.
- Security.
- Sign out.
- Data export/delete.

## Appearance
- Dark/light/system.
- Accent color.
- Density.
- Font size.
- Motion preference.
- Sidebar behavior.
- Chat width.

## Models
- Providers.
- Model list.
- Defaults.
- Fallback.
- Parameters.
- Capability metadata.

## Agent
- Default mode.
- Tool permissions.
- Approval policy.
- Max steps.
- Max runtime.
- Max concurrent agents.
- Retry policy.
- Checkpoint policy.
- Subagent policy.

## Sandbox
- Runtime type.
- CPU/RAM/disk limits.
- Timeout.
- Network policy.
- Workspace persistence.
- File limits.
- Cleanup/retention.
- Allowed domains.
- Default permission profile.

## Tools
- Tool registry.
- Enable/disable.
- Permissions.
- MCP.
- Web search.
- Terminal.
- File tools.

## Skills
- Installed.
- Marketplace.
- Import/export.
- Permissions.

## Instructions / Prompt Studio
- Global custom instructions.
- Per-project instructions.
- Per-conversation instructions.
- Persona presets.
- System prompt templates.
- Prompt variables.
- Version history.
- Preview.
- Test prompt.
- Reset defaults.

User-defined instructions tidak boleh menimpa hard security policy.

## Privacy
- Data retention.
- Memory.
- Telemetry opt-in/out.
- Log visibility.
- Export/delete data.

## Usage
- Token usage.
- Cost estimate.
- Provider usage.
- Request history.
- Latency.
- Errors.

---

# 15. MULTIMODAL

Bangun capability-based multimodal support.

## Images
- Upload.
- Paste.
- Preview.
- Image understanding via vision-capable model.
- Image attachments.
- Multiple image input.
- Safe image metadata handling.

## Audio
- Upload.
- Playback.
- Transcription adapter.
- Speech-to-text.
- Text-to-speech adapter.
- Voice input UI.
- Streaming playback jika provider mendukung.
- Jangan mengklaim fitur audio berfungsi jika provider tidak mendukung.

## Video
- Upload dengan batas ukuran.
- Metadata.
- Thumbnail.
- Frame extraction di worker.
- Video summarization jika model/tool mendukung.
- Audio track transcription jika tersedia.

## Documents
- Parsing adapters.
- Page/section metadata.
- Source citations ke page/section.
- Preview.
- Download original.
- OCR fallback.

Jangan mengirim file mentah ke provider yang tidak mendukungnya. Gunakan extraction pipeline atau beri pesan unsupported.

---

# 16. ARTIFACTS DAN OUTPUT WORKSPACE

AI dapat menghasilkan:
- Markdown documents.
- Code files.
- JSON.
- CSV.
- Charts.
- Diagrams.
- HTML previews.
- Reports.
- PDFs melalui backend worker jika library tersedia.
- ZIP bundles.
- Project patches.

Artifacts memiliki:
- Filename.
- Type.
- Size.
- Created time.
- Source task.
- Download action.
- Preview.
- Version.
- Checksum.
- Permission.

HTML preview harus disandbox, bukan dieksekusi dalam origin aplikasi utama.

---

# 17. MULTI-AGENT TASK BOARD

Buat task workspace yang visual.

Tampilkan:
- Main task.
- Plan.
- Subtasks.
- Agent assignments.
- Dependency graph.
- Status.
- Logs.
- Artifacts.
- Approval requests.
- Timeline.
- Retry.
- Pause/resume/cancel.

Agent orchestration:
- Bounded concurrency.
- Deadlines.
- Token/cost budgets.
- Retry with backoff.
- Idempotency.
- Cancellation propagation.
- Shared task state.
- Conflict detection.
- Final verification.

Jangan membuat subagent hanya sebagai label UI. Harus ada orchestration backend nyata.

---

# 18. DASHBOARD DAN ANALYTICS

Buat dashboard yang berguna, bukan sekadar dekorasi:
- Recent conversations.
- Active agent tasks.
- Recent projects.
- Recent artifacts.
- Provider health.
- Model usage.
- Token usage.
- Cost estimates.
- Task success/failure.
- Latency.
- Sandbox storage.
- Background jobs.
- Quick actions.

Data harus berasal dari backend. Empty state harus jelas.

---

# 19. SEARCH GLOBAL DAN COMMAND PALETTE

Global search:
- Conversations.
- Projects.
- Files.
- Skills.
- Models.
- Tools.
- Artifacts.
- Settings.

Command palette:
- Keyboard shortcut `Ctrl/Cmd + K`.
- New chat.
- Switch model.
- Switch mode.
- Open settings.
- Search files.
- Run allowed tool.
- Navigate panels.
- Toggle theme.
- Start research.
- Create project.

Jangan menampilkan command yang user tidak punya permission untuk menjalankannya.

---

# 20. ACCESSIBILITY DAN RESPONSIVENESS

Wajib:
- Semantic HTML.
- Keyboard navigation.
- Visible focus.
- Accessible labels.
- Screen reader support.
- Contrast yang layak.
- Reduced motion.
- Dialog focus trap.
- Escape closes modal.
- Touch target memadai.
- Responsive table.
- Mobile overflow handling.
- Proper loading/error/empty states.

Uji minimal pada:
- Mobile 360px.
- Mobile 390px.
- Tablet 768px.
- Laptop 1366px.
- Desktop 1920px.

Tidak boleh ada horizontal page overflow yang tidak disengaja.

---

# 21. ERROR HANDLING DAN RESILIENCE

Tangani:
- Provider timeout.
- Provider rate limit.
- Invalid API key.
- Model not found.
- Context length exceeded.
- Stream interruption.
- Network disconnect.
- Worker crash.
- Sandbox unavailable.
- Command timeout.
- Disk quota exceeded.
- File parse failure.
- Unsupported MIME.
- Web search failure.
- MCP unavailable.
- Database connection loss.
- Redis unavailable.
- Partial agent failure.

Fitur:
- Retry yang aman dan idempotent.
- Exponential backoff.
- Cancel.
- Resume jika benar-benar didukung.
- Clear error message.
- Correlation/request ID.
- Error logs tanpa secret.
- Graceful degradation.
- No silent failure.

Jika streaming terputus, simpan partial output dengan status interrupted. Jangan menganggap response lengkap.

---

# 22. DATABASE DAN DATA MODEL

Rancang schema yang benar dan migration-ready.

Entitas minimum:
- users
- sessions
- providers
- provider_credentials
- models
- projects
- project_members
- conversations
- messages
- message_attachments
- files
- artifacts
- workspaces
- sandboxes
- sandbox_policies
- agent_tasks
- agent_steps
- agent_runs
- subagents
- tool_registry
- tool_executions
- tool_approvals
- skills
- installed_skills
- mcp_servers
- mcp_tools
- checkpoints
- git_repositories
- usage_records
- audit_logs
- user_settings
- project_instructions
- memories
- notifications

Tentukan:
- Primary keys.
- Foreign keys.
- Indexes.
- Unique constraints.
- Cascading behavior.
- Soft delete vs hard delete.
- Tenant ownership.
- Retention.
- Encryption strategy.

Jangan menyimpan seluruh attachment binary di database utama.

---

# 23. API DAN EVENT CONTRACTS

Buat dokumentasi API:
- Auth.
- Providers.
- Models.
- Conversations.
- Messages.
- Streaming.
- Projects.
- Files.
- Workspaces.
- Sandbox.
- Terminal sessions.
- Agent tasks.
- Tool approvals.
- Skills.
- MCP.
- Web search.
- Artifacts.
- Usage.
- Settings.

Streaming events gunakan typed event schema, contoh:

```ts
type AgentEvent =
  | { type: "message.delta"; messageId: string; delta: string }
  | { type: "agent.status"; taskId: string; status: string }
  | { type: "tool.started"; executionId: string; tool: string }
  | { type: "tool.output"; executionId: string; chunk: string }
  | { type: "tool.completed"; executionId: string; exitCode?: number }
  | { type: "approval.required"; approvalId: string; summary: string }
  | { type: "artifact.created"; artifactId: string; name: string }
  | { type: "agent.error"; taskId: string; message: string }
  | { type: "agent.completed"; taskId: string };
```

Tambahkan event IDs, sequence numbers, task IDs, timestamps, reconnect strategy, dan deduplication.

Jangan mengandalkan WebSocket event sebagai satu-satunya penyimpanan state. Persist state di backend agar client dapat reconnect dan mengejar event yang terlewat.

---

# 24. TESTING — BUKAN OPSIONAL

## Unit tests
- Permission engine.
- Provider adapters.
- Markdown sanitization.
- File validation.
- Path handling.
- Archive extraction.
- State machine.
- Cost/token calculations.
- Tool schemas.
- Ownership checks.

## Integration tests
- Auth.
- Provider connection.
- Streaming.
- Conversation persistence.
- File upload.
- File preview.
- Sandbox creation/deletion.
- Command execution.
- Approval workflow.
- Web search adapter.
- Skill install.
- MCP connection.

## E2E tests
Gunakan Playwright:
- Register/login.
- Add provider.
- Test connection.
- Create chat.
- Stream response.
- Upload image/document.
- Open file preview.
- Start agent task.
- Approve command.
- Run command.
- Inspect diff.
- Restore checkpoint.
- Search web.
- Install/test skill.
- Mobile navigation.

## Security tests
- IDOR.
- Cross-user data leakage.
- Path traversal.
- Zip Slip.
- Zip bomb limits.
- SSRF.
- Prompt injection.
- XSS.
- CSRF.
- SQL injection.
- Secret leakage.
- Unauthorized tool execution.
- Sandbox escape test plan.
- Resource exhaustion.
- Malicious filename.
- MIME spoofing.
- Cross-conversation workspace access.

Jangan mengklaim sandbox escape-proof. Dokumentasikan threat model dan residual risks.

## Quality gates
- TypeScript typecheck.
- Lint.
- Unit tests.
- Integration tests.
- Production build.
- E2E smoke tests.
- Dependency audit.
- Secret scan.
- No critical/high unresolved security issue tanpa dokumentasi dan mitigation.

---

# 25. OBSERVABILITY DAN OPERATIONS

Sediakan:
- Structured JSON logs.
- Request IDs.
- Trace IDs.
- Metrics.
- Error tracking adapter.
- Health endpoints.
- Worker health.
- Sandbox health.
- Queue depth.
- Provider latency.
- Tool failure rate.
- Storage usage.
- Database pool health.
- Audit log viewer untuk user/admin sesuai permission.

Jangan log:
- API keys.
- Passwords.
- Full auth tokens.
- Private keys.
- Sensitive file contents.
- Unredacted prompt content jika tidak diperlukan.

Buat operational runbook:
- API down.
- Worker down.
- Redis down.
- Database unavailable.
- Sandbox cleanup.
- Disk full.
- Provider outage.
- Queue stuck.
- Backup restore.
- Secret rotation.

---

# 26. UI PAGES YANG WAJIB DIBANGUN

1. Authentication.
2. Main Chat Workspace.
3. Conversation History.
4. Projects.
5. Project Workspace.
6. File Explorer.
7. Code Editor.
8. Terminal.
9. Agent Task Board.
10. Agent Activity Inspector.
11. Approval Center.
12. Web Research.
13. Skills Marketplace.
14. Skill Manager.
15. MCP Hub.
16. Provider Manager.
17. Model Library.
18. Usage Analytics.
19. Artifacts Library.
20. Prompt Studio.
21. Memory Manager.
22. Settings.
23. Notifications.
24. Account/Security.
25. Admin/Operations page jika role admin tersedia.

Setiap page harus punya loading, empty, error, success, dan permission states.

---

# 27. RECOMMENDED UX DETAILS

## Main workspace desktop

Layout:
- Left sidebar: brand, new chat, search, projects, conversations, skills, tools, settings.
- Center: chat messages dan composer.
- Right panel toggle: files, task plan, sources, artifacts, context.
- Top header: project/conversation name, model selector, agent mode, status, workspace controls.

## Agent activity
Saat agent bekerja, tampilkan activity feed yang bisa expand:
- Plan created.
- Searching repository.
- Reading files.
- Running command.
- Tool result.
- Approval needed.
- Test result.
- Final summary.

Tampilkan progress yang jujur. Jangan membuat progress bar palsu berdasarkan timer.

## File changes
Tampilkan:
- File path.
- Added/removed lines.
- Diff.
- Open file.
- Accept/revert jika workflow mendukung.
- Checkpoint restore.

## Source citations
Tampilkan nomor citation dalam jawaban dan source list yang dapat dibuka.

## Composer
Minimal, lapang, fokus pada penulisan. Toolbar jangan terlalu padat. Fitur advanced masuk ke popover/menu.

---

# 28. IMPLEMENTATION PLAN — KERJAKAN BERTAHAP

Jangan mencoba mengimplementasikan semua fitur sekaligus tanpa fondasi.

## Phase 0 — Repository dan planning
- Inspect environment.
- Create project repository jika diminta/tersedia.
- Buat monorepo.
- Buat `README.md`.
- Buat `ARCHITECTURE.md`.
- Buat `SECURITY.md`.
- Buat threat model.
- Buat implementation roadmap.
- Buat ADR untuk keputusan penting.
- Setup lint/typecheck/test/build.
- Commit baseline.

## Phase 1 — UI foundation
- Design tokens.
- Responsive app shell.
- Navigation.
- Settings shell.
- Chat UI.
- Markdown renderer.
- Streaming frontend state.
- Loading/error states.
- Mobile layout.
- Storybook atau component showcase jika feasible.

## Phase 2 — Backend foundation
- Auth/session.
- Database.
- Migrations.
- User/project/conversation/message CRUD.
- Provider registry.
- Secret storage.
- Typed API.
- SSE/WS event infrastructure.
- Basic observability.

## Phase 3 — Real model integration
- OpenAI-compatible provider.
- Provider adapters.
- Model settings.
- Test connection.
- Streaming.
- Abort.
- Retry.
- Usage tracking.
- Error handling.

## Phase 4 — Files and workspace
- Upload pipeline.
- File explorer.
- Preview.
- Document extraction.
- Artifact storage.
- Workspace ownership.
- Quota.

## Phase 5 — Sandbox and terminal
- Sandbox runtime interface.
- Per-conversation sandbox lifecycle.
- Secure command execution.
- Terminal streaming.
- Resource limits.
- Network policy.
- Approval engine.
- Cleanup/recovery.

## Phase 6 — Agent engine
- State machine.
- Tool registry.
- File tools.
- Terminal tools.
- Planning.
- Execution.
- Verification.
- Checkpoints.
- Activity UI.

## Phase 7 — Research, skills, MCP
- Search adapter.
- Browser extraction.
- Citation pipeline.
- Skill registry/runtime.
- MCP hub.
- Permissions.
- Audit.

## Phase 8 — Advanced workspace
- Git integration.
- Diff viewer.
- Multi-agent orchestration.
- Artifacts.
- Prompt Studio.
- Memory.
- Analytics.
- Multimodal adapters.

## Phase 9 — Hardening
- Security tests.
- E2E.
- Performance.
- Accessibility.
- Mobile.
- Backup/restore.
- Deployment.
- Documentation.
- Release checklist.

Setiap phase harus menghasilkan fitur yang bisa dijalankan dan diverifikasi. Jangan menandai phase complete hanya karena file sudah dibuat.

---

# 29. DEFINITION OF DONE

AsynxChat belum boleh disebut MVP usable sampai minimal hal-hal berikut benar-benar berfungsi:

1. User dapat login dan logout dengan aman.
2. User dapat menambahkan OpenAI-compatible provider.
3. API key disimpan aman di backend.
4. User dapat test provider connection.
5. User dapat memilih model.
6. Chat dapat streaming.
7. Stop generation bekerja.
8. Markdown rapi dan code block punya copy button.
9. Conversation tersimpan dan dapat dibuka kembali.
10. User dapat upload file dan melihat preview format yang didukung.
11. Setiap conversation agent workspace terisolasi.
12. Agent dapat membaca dan mengubah file dalam workspace sendiri.
13. Agent dapat menjalankan command dalam sandbox.
14. Terminal menampilkan output secara real-time.
15. Approval flow bekerja.
16. User dapat melihat diff.
17. User dapat restore checkpoint.
18. Web search menghasilkan sumber nyata dan citation.
19. Skill manager dapat install dan menjalankan skill terisolasi.
20. UI usable pada mobile, tablet, dan desktop.
21. Tidak ada critical/high security issue yang diketahui tanpa mitigation.
22. Production build dan test suite lulus.

Fitur lanjutan yang belum selesai harus diberi status roadmap, bukan disamarkan sebagai fitur aktif.

---

# 30. DEVELOPMENT RULES UNTUK ARENA AI

Ini aturan kerja yang wajib diikuti:

- Mulai dengan memeriksa repository dan environment.
- Jangan langsung menghasilkan satu file besar.
- Buat arsitektur dan folder structure terlebih dahulu.
- Gunakan TypeScript strict.
- Gunakan schema validation di boundary.
- Jangan hardcode API key, provider, model, user, atau data dummy sebagai implementasi final.
- Jangan membuat tombol yang tidak memiliki action.
- Jangan menyembunyikan error.
- Jangan menelan exception secara diam-diam.
- Jangan membuat mock response seolah-olah berasal dari model sungguhan.
- Gunakan environment variables untuk konfigurasi.
- Sertakan `.env.example`.
- Buat migration.
- Buat seed data hanya untuk development.
- Buat tests untuk setiap subsystem penting.
- Jalankan typecheck, lint, tests, dan production build secara berkala.
- Perbaiki error sebelum lanjut.
- Dokumentasikan fitur yang belum bisa diselesaikan.
- Jangan mengorbankan security demi demo cepat.
- Jangan mengurangi fitur penting tanpa menjelaskan alasannya.
- Jangan berhenti hanya karena UI terlihat bagus.
- Jangan mengklaim stabil tanpa pengujian.
- Commit secara berkala dengan pesan yang jelas jika Git tersedia.
- Jangan push ke remote tanpa izin user.
- Jaga agar setiap phase tetap buildable.

Jika pekerjaan terlalu besar untuk satu sesi:
1. Selesaikan fondasi dan MVP terlebih dahulu.
2. Buat `ROADMAP.md` dengan backlog terperinci.
3. Catat progres dalam `IMPLEMENTATION_STATUS.md`.
4. Catat keputusan dan keterbatasan.
5. Pastikan agent berikutnya dapat melanjutkan tanpa menebak.
6. Jangan menghapus pekerjaan yang sudah benar hanya untuk mengganti arsitektur tanpa alasan.

---

# 31. FINAL DELIVERABLES

Wajib hasilkan:
- Source code lengkap.
- `README.md`.
- `ARCHITECTURE.md`.
- `SECURITY.md`.
- Threat model.
- `ROADMAP.md`.
- `IMPLEMENTATION_STATUS.md`.
- `.env.example`.
- Docker Compose development.
- Production Dockerfiles.
- Database migrations.
- API documentation.
- Test suite.
- Deployment guide.
- Backup/restore guide.
- Troubleshooting guide.
- Screenshots atau rekaman UI jika environment mendukung.
- Daftar fitur implemented vs partial vs planned.

Di akhir pekerjaan, berikan laporan:
- Apa yang sudah dibangun.
- Cara menjalankan frontend/backend/worker.
- Environment variables yang wajib diisi.
- Cara menambahkan provider/model.
- Cara menjalankan sandbox.
- Cara menjalankan tests.
- Hasil build.
- Hasil security checks.
- Fitur yang belum selesai.
- Known limitations.
- Next steps.

---

# 32. REFERENCE MATERIAL

Gunakan dokumentasi resmi dan sumber primer berikut sebagai referensi desain arsitektur. Periksa dokumentasi terbaru saat implementasi; jangan mengandalkan asumsi versi lama.

- Vite: https://vite.dev/guide/
- Vite features and TypeScript: https://vite.dev/guide/features
- Docker Sandboxes security/isolation: https://docs.docker.com/sandboxes/security/isolation/
- Docker Sandboxes security model: https://docs.docker.com/sandboxes/security/
- Docker Sandboxes architecture: https://docs.docker.com/sandboxes/architecture/
- Docker Sandboxes default security posture: https://docs.docker.com/sandboxes/security/defaults/
- Model Context Protocol security: https://github.com/modelcontextprotocol/modelcontextprotocol/blob/main/SECURITY.md
- Playwright: https://playwright.dev/docs/intro
- PostgreSQL: https://www.postgresql.org/docs/
- OWASP ASVS: https://owasp.org/www-project-application-security-verification-standard/
- OWASP Top 10: https://owasp.org/www-project-top-ten/

Tambahkan referensi resmi lain sesuai teknologi yang dipilih.

---

# 33. START NOW

Mulai dengan:
1. Audit environment dan repository.
2. Buat dokumen architecture, roadmap, dan threat model.
3. Pilih desain sandbox yang realistis untuk environment target.
4. Tentukan MVP yang aman dan bisa berjalan.
5. Implementasikan Phase 0 dan Phase 1.
6. Lanjutkan ke backend dan integrasi nyata.
7. Jalankan test setiap phase.
8. Perbarui `IMPLEMENTATION_STATUS.md`.

**Target akhir:** AsynxChat harus terasa seperti AI operating workspace yang profesional: chat yang nyaman, agent yang bisa benar-benar bekerja, terminal yang terisolasi, file workspace yang kuat, web research yang bersumber, skills/MCP yang extensible, dan kontrol keamanan yang transparan.

Bangun produk yang benar-benar bisa digunakan, bukan sekadar prototype visual.
