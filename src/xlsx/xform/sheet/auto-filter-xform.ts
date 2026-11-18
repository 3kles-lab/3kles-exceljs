import colCache = require('../../../utils/col-cache');
import BaseXform = require('../base-xform');

class AutoFilterXform extends BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  get tag() {
    return 'autoFilter';
  }

  render(xmlStream?: any, model?: any) {
    if (model) {
      if (typeof model === 'string') {
        // assume range
        xmlStream.leafNode('autoFilter', {ref: model});
      } else {
        const getAddress = function(addr?: any) {
          if (typeof addr === 'string') {
            return addr;
          }
          return colCache.getAddress(addr.row, addr.column).address;
        };

        const firstAddress = getAddress(model.from);
        const secondAddress = getAddress(model.to);
        if (firstAddress && secondAddress) {
          xmlStream.leafNode('autoFilter', {ref: `${firstAddress}:${secondAddress}`});
        }
      }
    }
  }

  parseOpen(node?: any) {
    if (node.name === 'autoFilter') {
      this.model = node.attributes.ref;
    }
  }
}

export = AutoFilterXform;
