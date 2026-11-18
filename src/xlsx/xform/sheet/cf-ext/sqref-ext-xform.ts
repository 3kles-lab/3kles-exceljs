import BaseXform = require('../../base-xform');

class SqrefExtXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'xm:sqref';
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

export = SqrefExtXform;
