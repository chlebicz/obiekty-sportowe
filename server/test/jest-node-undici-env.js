const { TestEnvironment } = require('jest-environment-node');

const UNDICI_GLOBAL_DISPATCHER_SYMBOL = Symbol.for('undici.globalDispatcher.1');

class NodeUndiciEnvironment extends TestEnvironment {
  async setup() {
    await super.setup();
    if (
      !globalThis[UNDICI_GLOBAL_DISPATCHER_SYMBOL] &&
      typeof Headers !== 'undefined'
    ) {
      // Trigger Node's lazy Undici initialization on the host globalThis.
      new Headers();
    }
    if (globalThis[UNDICI_GLOBAL_DISPATCHER_SYMBOL]) {
      this.global[UNDICI_GLOBAL_DISPATCHER_SYMBOL] =
        globalThis[UNDICI_GLOBAL_DISPATCHER_SYMBOL];
    }
  }
}

module.exports = NodeUndiciEnvironment;
