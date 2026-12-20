import { CsvError } from "./csv.mjs";
import { overview } from "./overview.mjs";
import { StatusCodeError } from "./reconcile.mjs";

// One dedicated worker per round. Only send known, privacy-safe errors to the page.
self.onmessage = ({ data: { files, mapping, statusCodes } }) => {
  try {
    const result = overview(files, mapping, statusCodes, stage => {
      self.postMessage({ type: "progress", stage });
    });
    self.postMessage({ type: "complete", result });
  } catch (error) {
    if (error instanceof CsvError || error instanceof StatusCodeError) {
      self.postMessage({ type: "invalid", message: error.message, field: error.field, source: error.source });
    } else {
      self.postMessage({ type: "failed" });
    }
  }
};
