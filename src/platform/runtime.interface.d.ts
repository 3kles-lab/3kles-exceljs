// Browser bundlers annotate process without changing the Node.js runtime type.
declare namespace NodeJS {
  interface Process { browser?: boolean; }
}
