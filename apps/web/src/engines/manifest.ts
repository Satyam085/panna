// The engine manifest this build was made with (tools/chunk-assets.ts writes it).
import type { EngineManifest } from '@panna/tool-sdk';
import json from '../../public/engines/manifest.json';

export const manifest = json as EngineManifest;
