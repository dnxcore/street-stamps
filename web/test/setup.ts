/**
 * jsdom brings its own copies of some built-in classes, and Node's TextEncoder then returns
 * arrays that fail `instanceof Uint8Array` inside the Stellar SDK. Real browsers have one copy.
 */
const nodeArray = new TextEncoder().encode("").constructor as Uint8ArrayConstructor;
if (globalThis.Uint8Array !== nodeArray) globalThis.Uint8Array = nodeArray;
