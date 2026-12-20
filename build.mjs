import { cp, mkdir } from 'node:fs/promises';

// Only public assets belong in the Pages output. The SQL seed contains the answer key.
await mkdir('dist', { recursive: true });
for (const file of ['index.html','dang-ky.html','tochuc.html','thong-ke.html','app-config.js','app.js','app.css','_headers','assets']) {
  await cp(file, 'dist/' + file, { recursive: true });
}
