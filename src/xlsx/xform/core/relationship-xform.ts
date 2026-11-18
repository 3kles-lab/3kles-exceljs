import BaseXform = require('../base-xform');

class RelationshipXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode('Relationship', model);
  }

  parseOpen(node?: any) {
    switch (node.name) {
      case 'Relationship':
        this.model = node.attributes;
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

export = RelationshipXform;
