import { parentPort, workerData } from 'node:worker_threads';
import { drawSignature, type SignaturePoint } from './signature.js';

/** 서명 그리기 작업 스레드. 큰 캡처를 풀고 다시 묶는 동안 서버의 요청 처리가 멈추지 않게 한다. */
interface Job {
  png: Uint8Array;
  strokes: SignaturePoint[][];
}

const { png, strokes } = workerData as Job;
const signed = drawSignature(png, strokes);
parentPort?.postMessage(new Uint8Array(signed));
