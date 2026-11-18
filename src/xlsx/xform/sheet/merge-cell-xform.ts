import BaseXform = require('../base-xform');

class MergeCellXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'mergeCell';
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode('mergeCell', {ref: model});
  }

  parseOpen(node?: any) {
    if (node.name === 'mergeCell') {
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

export = MergeCellXform;
