'use strict';

/**
 * Worker thread entry point: builds a character pack off the main process so
 * the settings centre stays responsive while a skin is processed.
 */

const { parentPort, workerData } = require('worker_threads');
const { build } = require('./build');

try {
  const result = build(
    workerData.skinPath,
    workerData.id,
    workerData.name,
    workerData.profile || 'chibi',
    workerData.outDir,
    {
      order: workerData.order,
      preview: workerData.preview !== false,
      onProgress: (done, total) => parentPort.postMessage({ type: 'progress', done, total })
    }
  );
  parentPort.postMessage({ type: 'done', manifest: result.manifest });
} catch (err) {
  parentPort.postMessage({ type: 'error', message: err && err.message ? err.message : String(err) });
}
