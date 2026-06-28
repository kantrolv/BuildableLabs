import { readFile } from 'node:fs/promises';
import { PDFParse } from 'pdf-parse';

/**
 * Extract plain text from an uploaded file based on its mimetype/extension.
 * Supports PDF (pdf-parse v2's PDFParse.getText) and plain text.
 */
export async function extractText(filePath, mimetype = '', filename = '') {
  const isPdf = mimetype.includes('pdf') || filename.toLowerCase().endsWith('.pdf');
  const buf = await readFile(filePath);
  if (isPdf) {
    const parser = new PDFParse({ data: new Uint8Array(buf) });
    try {
      const result = await parser.getText();
      return result.text || '';
    } finally {
      await parser.destroy();
    }
  }
  return buf.toString('utf8');
}
