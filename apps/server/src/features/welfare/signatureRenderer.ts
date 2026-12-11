import { Worker } from 'node:worker_threads';
import { MINUTE_MS } from '../../lib/clock.js';
import type { SignaturePoint } from './signature.js';

const RENDER_TIMEOUT_MS = MINUTE_MS;

/** 캡처 PNG 위에 서명을 그린 새 PNG를 만든다. */
export type SignatureRenderer = (
  png: Buffer,
  strokes: readonly (readonly SignaturePoint[])[],
) => Promise<Buffer>;

function renderInWorker(png: Buffer, strokes: readonly (readonly SignaturePoint[])[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // 서버는 tsx로 돈다. 작업 스레드도 같은 tsx로 TypeScript 파일을 읽는다.
    const worker = new Worker(new URL('./signatureWorker.ts', import.meta.url), {
      workerData: { png: new Uint8Array(png), strokes },
      execArgv: ['--import', import.meta.resolve('tsx')],
    });
    let settled = false;
    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      action();
    };
    const timer = setTimeout(() => {
      void worker.terminate();
      finish(() => reject(new Error('Signature rendering timed out')));
    }, RENDER_TIMEOUT_MS);
    worker.once('message', (signed: Uint8Array) => finish(() => resolve(Buffer.from(signed))));
    worker.once('error', (error) => finish(() => reject(error)));
    worker.once('exit', (code) =>
      finish(() => reject(new Error(`Signature worker exited with code ${code}`))),
    );
  });
}

/**
 * 별도 스레드에서 그리는 렌더러. 큰 캡처는 풀면 수백 MB가 되므로 한 번에 하나씩만 돌린다.
 */
export function createWorkerSignatureRenderer(): SignatureRenderer {
  let queue: Promise<unknown> = Promise.resolve();
  return (png, strokes) => {
    const job = queue.then(() => renderInWorker(png, strokes));
    queue = job.catch(() => undefined);
    return job;
  };
}
