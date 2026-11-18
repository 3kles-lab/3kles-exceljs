import BaseXform = require('../base-xform');

class BlipXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'a:blip';
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.leafNode(this.tag, {
      'xmlns:r': 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
      'r:embed': model.rId,
      cstate: 'print',
    });
    // TODO: handle children (e.g. a:extLst=>a:ext=>a14:useLocalDpi
  }

  parseOpen(node?: any) {
    switch (node.name) {
      case this.tag:
        this.model = {
          rId: node.attributes['r:embed'],
        };
        return true;
      default:
        return true;
    }
  }

  parseText() {}

  parseClose(name?: any) {
    switch (name) {
      case this.tag:
        return false;
      default:
        // unprocessed internal nodes
        return true;
    }
  }
}

export = BlipXform;
