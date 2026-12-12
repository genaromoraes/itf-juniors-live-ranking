import { writeSync } from "node:fs";

// Loaded only by the benchmark child, with a dedicated pipe for metrics.
process.on("exit", () => {
  const { userCPUTime, systemCPUTime, maxRSS } = process.resourceUsage();
  writeSync(3, JSON.stringify({
    cpuMs: (userCPUTime + systemCPUTime) / 1000,
    peakRssKiB: maxRSS,
  }));
});
