import { crc32, deflateSync } from "node:zlib";

// A complete grayscale PNG at the minimum supported output size.
const chunk = (kind, bytes) => {
  const result = Buffer.alloc(bytes.length + 12);
  result.writeUInt32BE(bytes.length);
  result.write(kind, 4);
  bytes.copy(result, 8);
  result.writeUInt32BE(crc32(result.subarray(4, -4)), result.length - 4);
  return result;
};
const header = Buffer.alloc(13);
header.writeUInt32BE(256, 0);
header.writeUInt32BE(256, 4);
header[8] = 8;
export const png = Buffer.concat([
  Buffer.from("89504e470d0a1a0a", "hex"),
  chunk("IHDR", header),
  chunk("IDAT", deflateSync(Buffer.alloc(256 * 257))),
  chunk("IEND", Buffer.alloc(0)),
]);

export function mockSpace(getBytes, { wrongSeed = false, onPrompt = () => {} } = {}) {
  const jobs = new Map();
  return (url, init) => {
    const base = url.origin + "/gradio_api";
    if (url.pathname === "/gradio_api/call/infer") {
      const { data } = JSON.parse(init.body);
      const event_id = "job_" + jobs.size;
      const offset = typeof data[0] === "object" ? 1 : 0;
      onPrompt(data[offset]);
      jobs.set(event_id, data[1 + offset]);
      return Response.json({ event_id });
    }
    const job = url.pathname.split("/").at(-1);
    if (url.pathname.startsWith("/gradio_api/call/infer/") && jobs.has(job)) {
      const data = [{ url: base + "/file=/tmp/" + job }, jobs.get(job) + Number(wrongSeed)];
      return new Response(
        "event: generating\r\ndata: [null]\r\n\r\nevent: complete\r\ndata: " + JSON.stringify(data) + "\r\n\r\n",
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    if (url.pathname.startsWith("/gradio_api/file=") && jobs.has(job)) {
      return new Response(getBytes(), { headers: { "content-type": "image/png" } });
    }
    throw new Error("Unexpected image provider request");
  };
}
