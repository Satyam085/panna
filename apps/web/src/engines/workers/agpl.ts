// Optional AGPL pack (MuPDF). A separate worker and chunk: nothing else imports it.
import { start } from '@panna/engine-agpl/worker';
import { manifest } from '../manifest.ts';

start(manifest);
