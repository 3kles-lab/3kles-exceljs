import BaseXform = require('../../base-xform');

class VmlProtectionXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(model?: any) {
    super();
    this._model = model;
  }

  get tag() {
    return this._model && this._model.tag;
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode(`x:${this.tag}`, null, model);
  }

  parseOpen(node?: any) {
    switch (node.name) {
      case this.tag:
        this.text = '';
        return true;
      default:
        return false;
    }
  }

  parseText(text?: any) {
    this.text = text;
  }

  parseClose() {
    return false;
  }
}

export = VmlProtectionXform;
