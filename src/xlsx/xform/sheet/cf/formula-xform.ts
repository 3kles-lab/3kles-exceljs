import BaseXform = require('../../base-xform');

class FormulaXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'formula';
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode(this.tag, null, model);
  }

  parseOpen() {
    this.model = '';
  }

  parseText(text?: any) {
    this.model += text;
  }

  parseClose(name?: any) {
    return name !== this.tag;
  }
}

export = FormulaXform;
