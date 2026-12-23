/** Turns files attached to a message into model input. File content is untrusted data. */
import type { Message } from "../../../packages/shared/src/index.js";
import type { Context } from "./context.js";
import type { ChatTurn, TurnImage } from "./providers.js";
import { extractDocument, isDocument } from "./runner-client.js";
import { imageType, readWorkspaceFile } from "./workspace.js";

const MAX_TEXT = 30_000;

export async function userTurn(ctx: Context, workspace: string, root: string, message: Message, vision: boolean, signal: AbortSignal): Promise<ChatTurn> {
  const images: TurnImage[] = [];
  let content = message.content;
  for (const path of message.attachments) {
    let text: string;
    try {
      const data = await readWorkspaceFile(root, path);
      const mime = imageType(data);
      if (mime && !vision) text = "[image not sent: vision is turned off for this provider]";
      else if (mime) {
        images.push({ mime, data: data.toString("base64") });
        continue;
      }
      else if (isDocument(path)) text = (await extractDocument(ctx.config.runnerSocket, workspace, path, signal)).text;
      else text = data.subarray(0, 8_000).includes(0) ? "[binary file: content not included]" : data.toString("utf8");
    } catch {
      signal.throwIfAborted();
      text = "[the file is no longer readable]";
    }
    content += `\n\n<attached_file path="${path.replace(/["<>]/g, "_")}">\n${text.slice(0, MAX_TEXT)}\n</attached_file>`;
  }
  return { role: "user", content, ...(images.length && { images }) };
}
