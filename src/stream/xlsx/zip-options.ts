/** Bound zlib output allocations while avoiding unnecessary small sink writes. */
function zipOptions(options?: any): any {
  const zlib = {...(options && options.zlib)};
  if (zlib.chunkSize === undefined) zlib.chunkSize = 64 * 1024;
  // Archiver normalizes these objects in place. Preserve caller-owned options.
  return {...options, zlib};
}

export = zipOptions;
