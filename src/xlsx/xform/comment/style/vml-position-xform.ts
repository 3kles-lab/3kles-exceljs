import BaseXform = require('../../base-xform');

class VmlPositionXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(model?: any) {
    super();
    this._model = model;
  }

  get tag() {
    return this._model && this._model.tag;
  }

  render(xmlStream?: any, model?: any, type?: any) {
    if (model === type[2]) {
      xmlStream.leafNode(`x:${this.tag}`);
    } else if (this.tag === 'SizeWithCells' && model === type[1]) {
      xmlStream.leafNode(`x:${this.tag}`);
    }
  }

  parseOpen(node?: any) {
    switch (node.name) {
      case this.tag:
        this.model = {};
        this.model[this.tag] = true;
        return true;
      default:
        return false;
    }
  }

  parseText() {}

  parseClose() {
    return false;
  }
}

export = VmlPositionXform;
