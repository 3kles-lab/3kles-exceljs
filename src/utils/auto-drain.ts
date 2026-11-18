const {EventEmitter} = require('events');

// =============================================================================
// AutoDrain - kind of /dev/null
class AutoDrain extends EventEmitter {
  // Legacy OOXML models are dynamic; types are refined incrementally.
  [key: string]: any;

  write(chunk?: any) {
    this.emit('data', chunk);
  }

  end() {
    this.emit('end');
  }
}

export = AutoDrain;
