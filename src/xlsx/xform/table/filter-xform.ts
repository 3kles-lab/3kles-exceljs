import BaseXform = require('../base-xform');

class FilterXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'filter';
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode(this.tag, {
      val: model.val,
    });
  }

  parseOpen(node?: any) {
    if (node.name === this.tag) {
      this.model = {
        val: node.attributes.val,
      };
      return true;
    }
    return false;
  }

  parseText() {}

  parseClose() {
    return false;
  }
}

export = FilterXform;
