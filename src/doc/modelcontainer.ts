'use strict';

import XLSX = require('../xlsx/xlsx');

class ModelContainer {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(model?: any) {
    this.model = model;
  }

  get xlsx() {
    if (!this._xlsx) {
      this._xlsx = new XLSX(this);
    }
    return this._xlsx;
  }
}

export = ModelContainer;
