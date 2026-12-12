// SPDX-License-Identifier: Apache-2.0

/**
 * 2.26.0 (owner decision 2026-11-16, "Move export code out"): the encoded-output writers, one module that the capture loads on demand
 * (`exportKit`, src/facade/on-demand-kits.ts) when a request asks for `output.format` "jpeg" or "png" (with or without
 * `output.metadata`), so a bundler that splits dynamic imports keeps them off the default path. It holds the print JPEG
 * encoder (and the export JPEG coder it uses), the PNG encoder, and the JPEG and PNG text-metadata writers. Their results are the
 * same bytes as through a static import.
 */

import { createPrintJpegTask, PRINT_JPEG_LIMITS } from "../output/print-jpeg.js";
import { serializePngImage, PNG_ENCODER_LIMITS } from "../output/png-encoder.js";
import { addJpegTextMetadata, addPngTextMetadata } from "../output/text-metadata-writers.js";

/**
 * The module's one export, a tuple read by position as the CPU kits are (#658): 0 createPrintJpegTask, 1 PRINT_JPEG_LIMITS,
 * 2 serializePngImage, 3 PNG_ENCODER_LIMITS, 4 addJpegTextMetadata, 5 addPngTextMetadata.
 */
export const EXPORT_KIT = [createPrintJpegTask, PRINT_JPEG_LIMITS, serializePngImage, PNG_ENCODER_LIMITS, addJpegTextMetadata, addPngTextMetadata] as const;
