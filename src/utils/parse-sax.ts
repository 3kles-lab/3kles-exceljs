import { StringDecoder } from "string_decoder";

const { SaxesParser } = require("saxes");
const { PassThrough } = require("readable-stream");

// Strip 'x:' prefix used by HAN CELL for spreadsheet tags (but preserve other prefixes like dc:, cp:, etc.)
function normalizeTagName(name?: any) {
  return name.startsWith("x:") ? name.substring(2) : name;
}

function asBuffer(chunk: ArrayBuffer | ArrayBufferView): Buffer {
  if (Buffer.isBuffer(chunk)) {
    return chunk;
  }
  if (ArrayBuffer.isView(chunk)) {
    return Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
  }
  return Buffer.from(chunk);
}

export = async function* (iterable?: any) {
  // TODO: Remove once node v8 is deprecated
  // Detect and upgrade old streams
  if (iterable.pipe && !iterable[Symbol.asyncIterator]) {
    iterable = iterable.pipe(new PassThrough());
  }
  const saxesParser = new SaxesParser();
  let decoder: StringDecoder | undefined;
  let error;
  saxesParser.on("error", (err) => {
    error = err;
  });
  let events = [];
  saxesParser.on("opentag", (value) => {
    // Normalize 'x:' prefix for compatibility with HAN CELL
    const normalizedValue: any = { ...value, name: normalizeTagName(value.name) };
    events.push({ eventType: "opentag", value: normalizedValue });
  });
  saxesParser.on("text", (value) => events.push({ eventType: "text", value }));
  saxesParser.on("closetag", (value) => {
    // Normalize 'x:' prefix for compatibility with HAN CELL
    const normalizedValue: any = { ...value, name: normalizeTagName(value.name) };
    events.push({ eventType: "closetag", value: normalizedValue });
  });
  for await (const chunk of iterable as AsyncIterable<string | ArrayBuffer | ArrayBufferView>) {
    if (typeof chunk === "string") {
      const pending = decoder ? decoder.end() : "";
      decoder = undefined;
      saxesParser.write(pending + chunk);
    } else {
      if (!decoder) {
        decoder = new StringDecoder("utf8");
      }
      saxesParser.write(decoder.write(asBuffer(chunk)));
    }
    // saxesParser.write and saxesParser.on() are synchronous,
    // so we can only reach the below line once all events have been emitted
    if (error) throw error;
    // As a performance optimization, we gather all events instead of passing
    // them one by one, which would cause each event to go through the event queue
    yield events;
    events = [];
  }
  const trailing = decoder ? decoder.end() : "";
  if (trailing) {
    saxesParser.write(trailing);
    if (error) throw error;
    if (events.length) {
      yield events;
    }
  }
};
