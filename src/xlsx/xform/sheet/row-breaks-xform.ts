'use strict';

import PageBreaksXform = require('./page-breaks-xform');

import ListXform = require('../list-xform');

class RowBreaksXform extends ListXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor() {
    const options: any = {
      tag: 'rowBreaks',
      count: true,
      childXform: new PageBreaksXform(),
    };
    super(options);
  }

  // get tag() { return 'rowBreaks'; }

  render(xmlStream?: any, model?: any) {
    if (model && model.length) {
      xmlStream.openNode(this.tag, this.$);
      if (this.count) {
        xmlStream.addAttribute(this.$count, model.length);
        xmlStream.addAttribute('manualBreakCount', model.length);
      }

      const {childXform} = this;
      model.forEach(childModel => {
        childXform.render(xmlStream, childModel);
      });

      xmlStream.closeNode();
    } else if (this.empty) {
      xmlStream.leafNode(this.tag);
    }
  }
}

export = RowBreaksXform;
