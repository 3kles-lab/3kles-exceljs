import BaseXform = require('../base-xform');

class PageBreaksXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'brk';
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode('brk', model);
  }

  parseOpen(node?: any) {
    if (node.name === 'brk') {
      this.model = node.attributes.ref;
      return true;
    }
    return false;
  }

  parseText() {}

  parseClose() {
    return false;
  }
}

export = PageBreaksXform;
