/* eslint-disable max-classes-per-file, no-await-in-loop */
import SheetRelsWriter = require('./sheet-rels-writer');
import SheetCommentsWriter = require('./sheet-comments-writer');
import RelationshipXform = require('../../xlsx/xform/core/relationship-xform');
import CommentXform = require('../../xlsx/xform/comment/comment-xform');
import VmlShapeXform = require('../../xlsx/xform/comment/vml-shape-xform');
import XmlStream = require('../../utils/xml-stream');
import colCache = require('../../utils/col-cache');
import AsyncZipTransport = require('./async-zip-transport');

// Keep relationship models and stable IDs, never a queue of XML for a later ZIP entry.
class AsyncSheetRelsWriter extends SheetRelsWriter {
  relationships: Array<{Id: string; Type: string; Target: string; TargetMode?: string}>;
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(options?: any) {
    super(options);
    this.relationships = [];
  }

  _writeRelationship(relationship: {Type: string; Target: string; TargetMode?: string}): string {
    const rId = `rId${++this.count}`;
    this.relationships.push(Object.assign({Id: rId}, relationship));
    return rId;
  }

  async writePart(transport: AsyncZipTransport): Promise<void> {
    if (!this.count) return;
    const part = transport.open(`xl/worksheets/_rels/sheet${this.id}.xml.rels`);
    await part.write(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    );
    const xform = new RelationshipXform();
    for (const relationship of this.relationships) {
      await part.write(xform.toXml(relationship));
    }
    await part.write('</Relationships>');
    await part.end();
  }
}

// Comments are metadata, explicitly outside the constant-cardinality memory profile.
// Their two ZIP entries are written after the worksheet entry has been consumed.
class AsyncSheetCommentsWriter extends SheetCommentsWriter {
  _headerKind: 'comments' | 'vml' | null;
  _headerWrite: ((target: 'comments' | 'vml', value: string) => void) | null;
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  constructor(worksheet?: any, relationships?: any, options?: any) {
    super(worksheet, relationships, options);
    this.comments = [];
  }

  addComments(comments?: any) {
    if (!comments || !comments.length) return;
    if (!this.startedData) {
      this._worksheet.comments = [];
      this._addRelationships();
      this._addCommentRefs();
      this.startedData = true;
    }
    comments.forEach(comment => {
      this.comments.push(Object.assign({}, comment, {refAddress: colCache.decodeAddress(comment.ref)}));
      this.count++;
    });
  }

  _header(kind: 'comments' | 'vml'): string {
    let header: string;
    // Reuse the qualified legacy header serializer, selecting only this entry.
    this._headerKind = kind;
    this._headerWrite = (target, value) => {
      if (target === kind) header = value;
    };
    try {
      SheetCommentsWriter.prototype._writeOpen.call(this);
    } finally {
      this._headerWrite = null;
      this._headerKind = null;
    }
    return header;
  }

  get commentsStream() {
    return {write: value => this._headerWrite('comments', value)};
  }

  get vmlStream() {
    return {write: value => this._headerWrite('vml', value)};
  }

  async writeParts(transport: AsyncZipTransport): Promise<void> {
    if (!this.count) return;
    const comments = transport.open(`xl/comments${this.id}.xml`);
    await comments.write(this._header('comments'));
    const commentXform = new CommentXform();
    for (const model of this.comments) {
      await comments.write(commentXform.toXml(model));
    }
    await comments.write('</commentList></comments>');
    await comments.end();

    const vml = transport.open(`xl/drawings/vmlDrawing${this.id}.vml`);
    await vml.write(this._header('vml'));
    const vmlXform = new VmlShapeXform();
    for (let i = 0; i < this.comments.length; i++) {
      const xml = new XmlStream();
      vmlXform.render(xml, this.comments[i], i);
      await vml.write(xml.xml);
    }
    await vml.write('</xml>');
    await vml.end();
  }
}

export = {AsyncSheetRelsWriter, AsyncSheetCommentsWriter};
