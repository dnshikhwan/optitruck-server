import path from 'path';
import { Worker } from 'worker_threads';
import { RouteStop } from 'src/routing/entities/routing-result.entity';

export interface AlgorithmWorkerResult {
  result: any;
  execution_time_ms: number;
}

export function runAlgorithmInThread(
  algorithm: string,
  items: any[],
  truck: any,
  stopSequence: RouteStop[] = [],
): Promise<AlgorithmWorkerResult> {
  return new Promise((resolve, reject) => {
    const workerPath = path.join(__dirname, 'algorithm.worker.js');

    const worker = new Worker(workerPath, {
      workerData: { algorithm, items, truck, stopSequence },
    });

    worker.on('message', (data) => {
      if (data.error) {
        reject(new Error(data.error));
      } else {
        resolve(data);
      }
    });

    worker.on('error', reject);

    worker.on('exit', (code) => {
      if (code !== 0) {
        reject(new Error(`Worker stopped with exit code ${code}`));
      }
    });
  });
}
