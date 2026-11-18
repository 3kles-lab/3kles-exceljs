import BaseXform = require('../base-xform');

class BooleanXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(options?: any) {
    super();

    this.tag = options.tag;
    this.attr = options.attr;
  }

  render(xmlStream?: any, model?: any) {
    if (model) {
      xmlStream.openNode(this.tag);
      xmlStream.closeNode();
    }
  }

  parseOpen(node?: any) {
    if (node.name === this.tag) {
      this.model = node.attributes.val !== '0';
    }
  }

  parseText() {}

  parseClose() {
    return false;
  }
}

export = BooleanXform;
