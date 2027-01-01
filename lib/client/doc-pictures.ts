import { picturePrompts, type DocPicture, type Pictures } from "./doc-theme";
import { createPicture, pictureSource } from "./image-job";
import { chatPictureIndex } from "./chat-pictures";

const made = new Map<string, DocPicture>();

/** Any picture the image service returns becomes a JPEG of sensible size, the one format every file kind holds. */
async function toJpeg(mime: string, base64: string): Promise<DocPicture> {
  const img = new Image();
  img.src = `data:${mime};base64,${base64}`;
  await img.decode();
  const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(img.naturalWidth * k));
  canvas.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fff";
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.drawImage(img, 0, 0, canvas.width, canvas.height);
  const data = Uint8Array.from(atob(canvas.toDataURL("image/jpeg", 0.88).split(",")[1]), (c) => c.charCodeAt(0));
  return { data, w: canvas.width, h: canvas.height };
}

/** Makes the pictures a file asks for. One that fails or takes over three minutes is left out; the file is still made. */
export async function makePictures(content: string, onProgress: (done: number, total: number) => void, inChat: Array<{ mime: string; data: string }> = []): Promise<{ pictures: Pictures; missing: number; web: number }> {
  let web = 0;
  const prompts = picturePrompts(content);
  const pictures: Pictures = {};
  let done = 0;
  onProgress(0, prompts.length);
  for (const prompt of prompts) {
    try {
      const at = chatPictureIndex(prompt);
      // a picture already in the chat goes in as it is; it is not cached, because "newest" changes
      let p = at >= 0 ? (inChat[at] ? await toJpeg(inChat[at].mime, inChat[at].data) : undefined) : made.get(prompt);
      if (!p && at < 0) {
        const image = await createPicture([{ role: "user", content: `Generate an image: ${prompt}, high quality, detailed, no text or lettering` }], AbortSignal.timeout(180_000), () => {}, true);
        p = await toJpeg(image.mime, image.data);
        made.set(prompt, p);
        if (pictureSource()?.label !== "AI banayi" && pictureSource()) web++;
      }
      if (p) pictures[prompt] = p;
    } catch {
      /* this picture is left out */
    }
    onProgress(++done, prompts.length);
  }
  return { pictures, missing: prompts.length - Object.keys(pictures).length, web };
}
