export interface CsvImportData {
  headers: string[];
  data: string[];
}

export type CsvImportStatus = 'Default' | 'Valid' | 'InvalidFormat' | 'InvalidHeader' | 'InvalidData';
export class CsvImportHandler {
  /**
   * Processes a CSV file and extracts its content and headers.
   * Validates the file format and optionally validates headers against expected values.
   *
   * @param file            The CSV file to process.
   * @param expectedHeaders Optional array of expected header names for validation.
   * @returns               A promise resolving to an object containing the parsed data lines and headers.
   *                        Rejects with 'InvalidFormat' for non-CSV files or file read errors,
   *                        or 'InvalidHeader' if header validation fails.
   */
  static processCsvFile(file: File, expectedHeaders: string[] = []): Promise<CsvImportData> {
    return new Promise((resolve, reject) => {
      if (!file.name.endsWith('.csv')) {
        return reject('InvalidFormat');
      }
      const reader = new FileReader();
      reader.readAsText(file);
      reader.onload = () => {
        const fileContent = reader.result as string;
        const lines = CsvImportHandler.parseCsvFileContent(fileContent);
        let headers: string[] = [];
        if (expectedHeaders.length > 0 && lines.length > 0) {
          headers = lines[0].split(',').map(h => h.trim());
          if (!CsvImportHandler.validateHeaders(headers, expectedHeaders)) {
            return reject('InvalidHeader');
          }
        }
        resolve({ data: lines.slice(expectedHeaders.length > 0 ? 1 : 0), headers });
      };
      reader.onerror = () => {
        reject('InvalidFormat');
      };
    });
  }

  /**
   * Parses CSV file content into an array of lines.
   * Splits the content by newlines and filters out empty lines.
   * Supports Windows (\r\n), Unix (\n), and Mac (\r) line endings.
   */
  private static parseCsvFileContent(fileContent: string): string[] {
    return fileContent.split(/\r\n|\n|\r/).filter(line => line.trim() !== '');
  }

  /**
   * Validates that the file headers match the expected headers.
   * Checks for header existence, count matching, and that all expected headers are present.
   */
  private static validateHeaders(fileHeaders: string[], expectedHeaders: string[]): boolean {
    if (!fileHeaders || fileHeaders.length === 0) {
      return false;
    }
    if (fileHeaders.length !== expectedHeaders.length) {
      return false;
    }
    return expectedHeaders.every(expected => fileHeaders.includes(expected));
  }
}
