// StringBuilder - a way to keep string memory operations to a minimum
// while building the strings for the xml files
class StringBuilder {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor() {
    this.reset();
  }

  get length() {
    return this._buf.length;
  }

  toString() {
    return this._buf.join('');
  }

  reset(position?: any) {
    if (position) {
      while (this._buf.length > position) {
        this._buf.pop();
      }
    } else {
      this._buf = [];
    }
  }

  addText(text?: any) {
    this._buf.push(text);
  }

  addStringBuf(inBuf?: any) {
    this._buf.push(inBuf.toString());
  }
}

export = StringBuilder;
