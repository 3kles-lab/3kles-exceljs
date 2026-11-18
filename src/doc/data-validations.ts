class DataValidations {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(model?: any) {
    this.model = model || {};
  }

  add(address?: any, validation?: any) {
    return (this.model[address] = validation);
  }

  find(address?: any) {
    return this.model[address];
  }

  remove(address?: any) {
    this.model[address] = undefined;
  }
}

export = DataValidations;
