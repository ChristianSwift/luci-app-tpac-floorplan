import { coverage, matrix } from './model.js';
import { traceImage } from './trace.js';
import { recommend, calibrate, residuals } from './analysis.js';
import { validate } from './project.js';
import { simulate } from './simulate.js';
import { importProject, decodeImage } from './files.js';

self.onmessage = async ({ data: task }) => {
  const { id, op, p, floor, band } = task;
  try {
    if (p) validate(p);
    let result;
    switch (op) {
      case 'grid':
        result = { now: coverage(p, floor, band, task.size), samples: residuals(p, band) };
        if (task.proposal) result.next = coverage(validate(task.proposal), floor, band, task.size);
        break;
      case 'matrix':
        result = matrix(p);
        break;
      case 'fit':
        result = calibrate(p, band);
        break;
      case 'place':
        result = recommend(p, band, task.budget);
        break;
      case 'simulate':
        result = simulate(p, band, task.options);
        break;
      case 'image':
        result = await decodeImage(task.bytes);
        break;
      case 'import':
        result = await importProject(task.file);
        break;
      case 'trace':
        result = await traceImage(
          task.blob,
          p.floors.find((f) => f.id === floor),
          task.options
        );
        break;
      default:
        throw Error('Invalid operation');
    }
    const transfer = [];
    if (op === 'grid')
      for (const map of [result.now, result.next])
        if (map) transfer.push(map.heat.buffer, map.counts.buffer, map.conflict.buffer, map.owner.buffer);
    self.postMessage({ id, result }, transfer);
  } catch (error) {
    self.postMessage({ id, error: error?.message || 'Invalid floor plan' });
  }
};
