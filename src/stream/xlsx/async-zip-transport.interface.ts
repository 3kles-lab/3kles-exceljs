/** Internal flow-control contracts, kept beside the streaming implementation. */
export type XmlValue = string | Buffer | {toBuffer(): Buffer};
export type FailureListener = (error: Error) => void;

export interface ManagedStream extends NodeJS.EventEmitter {
  destroy(error?: Error): unknown;
  closed?: boolean;
  _writableState?: {finished: boolean; emitClose: boolean; closed: boolean; autoDestroy?: boolean};
  _readableState?: {endEmitted: boolean};
}

export interface Supervisor {
  readonly terminalError: Error | null;
  track<T extends ManagedStream>(stream: T): T;
  fail(error: unknown): void;
  subscribeFailure(callback: FailureListener): () => void;
}

export interface Archive extends NodeJS.EventEmitter {
  append(source: NodeJS.ReadableStream, options: {name: string}): unknown;
}
