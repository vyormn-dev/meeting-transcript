#!/usr/bin/env node
/**
 * Flush pending full-page PNGs into an open Figma window.
 *   npm run aiwp:figma-png
 */
import { runFigmaPngPlace } from "../lib/figma-png-place.mjs";

const out = await runFigmaPngPlace({ pollDrive: true });
console.log(JSON.stringify(out, null, 2));
process.exit(out.ok ? 0 : 1);
