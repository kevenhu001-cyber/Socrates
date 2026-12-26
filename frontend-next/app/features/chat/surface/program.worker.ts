import baseVariant from '@jitl/quickjs-wasmfile-release-sync';
import wasmLocation from '@jitl/quickjs-wasmfile-release-sync/wasm?url';
import { newQuickJSWASMModuleFromVariant, newVariant, type QuickJSContext } from 'quickjs-emscripten-core';
import runtime from '../../../../../packages/core/src/uiSandbox/runtime.txt?raw';

// Let the worker fetch the same engine as a cacheable binary instead of
// decoding a large base64 string during startup.
const variant = newVariant(baseVariant, { wasmLocation });

// The VM has no host bindings. Only a bounded JSON string crosses back.
let vm: QuickJSContext | undefined;
let deadline = 0;
let loadedSource = '';
function run(code: string, output = false) {
  if (!vm) throw new Error();
  const result = vm.evalCode(code);
  if (result.error) {
    result.error.dispose();
    throw new Error();
  }
  const handle = result.value;
  try {
    if (!output) return;
    if (vm.typeof(handle) !== 'string') throw new Error();
    const json = vm.getString(handle);
    if (json.length > 32000) throw new Error();
    self.postMessage(json);
  } finally {
    handle.dispose();
  }
}

self.onmessage = async ({ data }) => {
  try {
    if (!vm) {
      const engine = await newQuickJSWASMModuleFromVariant(variant);
      vm = engine.newContext();
      vm.runtime.setMemoryLimit(8 * 1024 * 1024);
      vm.runtime.setMaxStackSize(256 * 1024);
      vm.runtime.setInterruptHandler(() => performance.now() > deadline);
      deadline = performance.now() + 120;
      run('const ui=' + runtime + '(function(){throw Error("empty")})');
    }
    if (typeof data.source !== 'string' || !data.source || data.source.length > 24000)
      throw new Error();
    if (data.source !== loadedSource) {
      deadline = performance.now() + 120;
      run('ui.load(function(useState,h,Fragment,render,useSharedState){\n' + data.source + '\n})');
      loadedSource = data.source;
    }
    deadline = performance.now() + 120;
    run('ui.sync(' + JSON.stringify(data.entries) + ')');
    if (data.id) {
      run('ui.draw()');
      run('ui.event(' + JSON.stringify(data.id) + ',' + JSON.stringify(data.value) + ')');
      const jobs = vm.runtime.executePendingJobs(128);
      if (jobs.error) {
        jobs.error.dispose();
        throw new Error();
      }
      if (vm.runtime.hasPendingJob()) throw new Error();
    }
    run('ui.draw()', true);
  } catch {
    self.postMessage(null);
  }
};
