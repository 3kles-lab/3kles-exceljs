import BaseCellAnchorXform = require('./base-cell-anchor-xform');
import StaticXform = require('../static-xform');

import CellPositionXform = require('./cell-position-xform');
import ExtXform = require('./ext-xform');
import PicXform = require('./pic-xform');

class OneCellAnchorXform extends BaseCellAnchorXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor() {
    super();

    this.map = {
      'xdr:from': new CellPositionXform({tag: 'xdr:from'}),
      'xdr:ext': new ExtXform({tag: 'xdr:ext'}),
      'xdr:pic': new PicXform(),
      'xdr:clientData': new StaticXform({tag: 'xdr:clientData'}),
    };
  }

  get tag() {
    return 'xdr:oneCellAnchor';
  }

  prepare(model?: any, options?: any) {
    this.map['xdr:pic'].prepare(model.picture, options);
  }

  render(xmlStream?: any, model?: any) {
    xmlStream.openNode(this.tag, {editAs: model.range.editAs || 'oneCell'});

    this.map['xdr:from'].render(xmlStream, model.range.tl);
    this.map['xdr:ext'].render(xmlStream, model.range.ext);
    this.map['xdr:pic'].render(xmlStream, model.picture);
    this.map['xdr:clientData'].render(xmlStream, {});

    xmlStream.closeNode();
  }

  parseClose(name?: any) {
    if (this.parser) {
      if (!this.parser.parseClose(name)) {
        this.parser = undefined;
      }
      return true;
    }
    switch (name) {
      case this.tag:
        this.model.range.tl = this.map['xdr:from'].model;
        this.model.range.ext = this.map['xdr:ext'].model;
        this.model.picture = this.map['xdr:pic'].model;
        return false;
      default:
        // could be some unrecognised tags
        return true;
    }
  }

  reconcile(model?: any, options?: any) {
    model.medium = this.reconcilePicture(model.picture, options);
  }
}

export = OneCellAnchorXform;
