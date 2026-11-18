import parseSax = require('../../utils/parse-sax');
import XmlStream = require('../../utils/xml-stream');

/* 'virtual' methods used as a form of documentation */
/* eslint-disable class-methods-use-this */

// Base class for Xforms
class BaseXform {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(..._args: any[]) {}

  // ============================================================
  // Virtual Interface
  prepare(..._args: any[]): any {
    // optional preparation (mutation) of model so it is ready for write
  }

  render(..._args: any[]): any {
    // convert model to xml
  }

  parseOpen(node?: any): any {
    // XML node opened
  }

  parseText(text?: any): any {
    // chunk of text encountered for current node
  }

  parseClose(name?: any): any {
    // XML node closed
  }

  reconcile(model?: any, options?: any) {
    // optional post-parse step (opposite to prepare)
  }

  // ============================================================
  reset() {
    // to make sure parses don't bleed to next iteration
    this.model = null;

    // if we have a map - reset them too
    if (this.map) {
      Object.values(this.map).forEach((xform: any) => {
        if (xform instanceof BaseXform) {
          xform.reset();
        } else if (xform.xform) {
          xform.xform.reset();
        }
      });
    }
  }

  mergeModel(obj?: any) {
    // set obj's props to this.model
    this.model = Object.assign(this.model || {}, obj);
  }

  async parse(saxParser?: any) {
    for await (const events of saxParser) {
      for (const {eventType, value} of events) {
        if (eventType === 'opentag') {
          this.parseOpen(value);
        } else if (eventType === 'text') {
          this.parseText(value);
        } else if (eventType === 'closetag') {
          if (!this.parseClose(value.name)) {
            return this.model;
          }
        }
      }
    }
    return this.model;
  }

  async parseStream(stream?: any) {
    return this.parse(parseSax(stream));
  }

  get xml() {
    // convenience function to get the xml of this.model
    // useful for manager types that are built during the prepare phase
    return this.toXml(this.model);
  }

  toXml(model?: any) {
    const xmlStream = new XmlStream();
    this.render(xmlStream, model);
    return xmlStream.xml;
  }

  // ============================================================
  // Useful Utilities
  static toAttribute(value?: any, dflt?: any, always: any = false) {
    if (value === undefined) {
      if (always) {
        return dflt;
      }
    } else if (always || value !== dflt) {
      return value.toString();
    }
    return undefined;
  }

  static toStringAttribute(value?: any, dflt?: any, always: any = false) {
    return BaseXform.toAttribute(value, dflt, always);
  }

  static toStringValue(attr?: any, dflt?: any) {
    return attr === undefined ? dflt : attr;
  }

  static toBoolAttribute(value?: any, dflt?: any, always: any = false) {
    if (value === undefined) {
      if (always) {
        return dflt;
      }
    } else if (always || value !== dflt) {
      return value ? '1' : '0';
    }
    return undefined;
  }

  static toBoolValue(attr?: any, dflt?: any) {
    return attr === undefined ? dflt : attr === '1';
  }

  static toIntAttribute(value?: any, dflt?: any, always: any = false) {
    return BaseXform.toAttribute(value, dflt, always);
  }

  static toIntValue(attr?: any, dflt?: any, ..._args: any[]) {
    return attr === undefined ? dflt : parseInt(attr, 10);
  }

  static toFloatAttribute(value?: any, dflt?: any, always: any = false) {
    return BaseXform.toAttribute(value, dflt, always);
  }

  static toFloatValue(attr?: any, dflt?: any) {
    return attr === undefined ? dflt : parseFloat(attr);
  }
}

export = BaseXform;
