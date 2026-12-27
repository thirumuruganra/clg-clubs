const FETCH_TRIES = 5;
const FETCH_TIMEOUT_MS = 20000;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Resolves to { ok, status, data }, or null if no try got an answer or the signal aborted.
// Retries 429, 5xx, timeouts and network errors, so only use it for requests that are safe to repeat.
export async function fetchJsonWithRetry(url, { onRetry, ...options } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      const response = await Promise.race([
        fetch(url, options),
        wait(FETCH_TIMEOUT_MS).then(() => { throw new Error('Timed out'); }),
      ]);
      const { ok, status } = response;
      if (ok) return { ok, status, data: await response.json() };
      if (status < 500 && status !== 429) return { ok, status, data: await response.json().catch(() => ({})) };
    } catch {
      // No answer reached us, so try again.
    }

    if (options.signal?.aborted || attempt === FETCH_TRIES) return null;
    onRetry?.();
    // About 1, 2, 4 then 8 seconds, spread out so a crowd does not retry in step.
    await wait(1000 * 2 ** (attempt - 1) * (0.5 + Math.random()));
    if (options.signal?.aborted) return null;
  }
}
