const TRANSIENT_CODES = new Set([
  'RATE_SHORT', 'RATE_UNKNOWN', 'QUOTA_DAILY', 'PROVIDER_BUSY',
  'UPSTREAM_TIMEOUT', 'EDGE_LIMIT', 'BOOT_ERROR'
]);
const MAX_BACKOFF_MS = 60000;
const MAX_JITTER_MS = 1000;

function abortError() {
  return Object.assign(new Error('Yêu cầu đã bị hủy.'), {
    name: 'AbortError', code: 'REQUEST_ABORTED', retryable: false
  });
}

function defaultWait(milliseconds, signal) {
  if (signal?.aborted) return Promise.reject(abortError());
  return new Promise((resolve, reject) => {
    const timer = setTimeout(done, milliseconds);
    function done() {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }
    function onAbort() {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      reject(abortError());
    }
    signal?.addEventListener('abort', onAbort, {once: true});
  });
}

function retryable(error) {
  return TRANSIENT_CODES.has(error?.code) && error?.retryable !== false;
}

export function createTextRunner({
  send,
  now = () => Date.now(),
  wait = defaultWait,
  random = () => Math.random()
}) {
  const jobs = [];
  const disposal = new AbortController();
  let running = false;
  let disposed = false;
  let activeController = null;
  let manualGate = null;
  let consecutiveErrors = 0;
  let cooldownUntil = 0;

  function linkedController(job) {
    const controller = new AbortController();
    const abort = () => controller.abort();
    if (job.signal?.aborted || disposal.signal.aborted) abort();
    else {
      job.signal?.addEventListener('abort', abort, {once: true});
      disposal.signal.addEventListener('abort', abort, {once: true});
    }
    return {
      controller,
      cleanup: () => {
        job.signal?.removeEventListener('abort', abort);
        disposal.signal.removeEventListener('abort', abort);
      }
    };
  }

  async function waitFor(milliseconds, job) {
    const linked = linkedController(job);
    try {
      await wait(Math.max(0, milliseconds), linked.controller.signal);
    } finally {
      linked.cleanup();
    }
    if (disposed || job.signal?.aborted) throw abortError();
  }

  function announce(job, info) {
    try { job.onWait?.(info); } catch { /* UI updates must not change retry behavior. */ }
  }

  function delayFor(error) {
    const serverDelay = Number.isFinite(error.retryAfterMs) ? Math.max(0, error.retryAfterMs) : 0;
    const minimum = ['RATE_UNKNOWN', 'EDGE_LIMIT'].includes(error.code) ? MAX_BACKOFF_MS : 0;
    const backoff = Math.min(MAX_BACKOFF_MS, 5000 * (2 ** Math.max(0, consecutiveErrors - 1)));
    const jitter = Math.min(MAX_JITTER_MS, Math.max(0, Number(random()) || 0) * MAX_JITTER_MS);
    return Math.max(serverDelay, minimum, backoff) + jitter;
  }

  async function waitForResume(job, error) {
    announce(job, {code: error.code, retryAt: null, manual: true});
    await new Promise((resolve, reject) => {
      if (disposed || job.signal?.aborted) {
        reject(abortError());
        return;
      }
      const finish = () => {
        job.signal?.removeEventListener('abort', onAbort);
        disposal.signal.removeEventListener('abort', onAbort);
        if (manualGate?.job === job) manualGate = null;
      };
      const onAbort = () => {
        finish();
        reject(abortError());
      };
      manualGate = {
        job,
        resolve: () => { finish(); resolve(); },
        reject: reason => { finish(); reject(reason); }
      };
      job.signal?.addEventListener('abort', onAbort, {once: true});
      disposal.signal.addEventListener('abort', onAbort, {once: true});
    });
    if (disposed || job.signal?.aborted) throw abortError();
  }

  async function execute(job) {
    let attempts = 0;
    let resumed = false;
    while (!disposed) {
      if (job.signal?.aborted) throw abortError();
      const cooldown = cooldownUntil - now();
      if (cooldown > 0) await waitFor(cooldown, job);

      const linked = linkedController(job);
      activeController = linked.controller;
      try {
        const result = await send(job.body, {
          signal: linked.controller.signal,
          timeoutMs: job.timeoutMs
        });
        consecutiveErrors = 0;
        cooldownUntil = 0;
        return result;
      } catch (error) {
        if (disposed || job.signal?.aborted || error?.name === 'AbortError') throw abortError();
        if (!retryable(error)) throw error;

        consecutiveErrors++;
        attempts++;
        if (attempts >= 2) {
          if (resumed) throw error;
          resumed = true;
          await waitForResume(job, error);
          attempts = 0;
          cooldownUntil = 0;
          continue;
        }

        const delay = delayFor(error);
        cooldownUntil = now() + delay;
        announce(job, {code: error.code, retryAt: cooldownUntil, manual: false});
        await waitFor(delay, job);
      } finally {
        linked.cleanup();
        if (activeController === linked.controller) activeController = null;
      }
    }
    throw abortError();
  }

  async function pump() {
    if (running || disposed) return;
    running = true;
    try {
      while (jobs.length && !disposed) {
        const job = jobs[0];
        try {
          job.resolve(await execute(job));
        } catch (error) {
          job.reject(error);
        } finally {
          if (jobs[0] === job) jobs.shift();
        }
      }
    } finally {
      running = false;
      if (jobs.length && !disposed) void pump();
    }
  }

  function run(body, {signal, timeoutMs, onWait} = {}) {
    if (disposed) return Promise.reject(abortError());
    return new Promise((resolve, reject) => {
      jobs.push({body, signal, timeoutMs, onWait, resolve, reject});
      void pump();
    });
  }

  function resume() {
    if (!manualGate || disposed) return false;
    const gate = manualGate;
    manualGate = null;
    cooldownUntil = 0;
    gate.resolve();
    return true;
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    disposal.abort();
    activeController?.abort();
    manualGate?.reject(abortError());
    manualGate = null;
    for (const job of jobs.splice(0)) job.reject(abortError());
  }

  return {run, resume, dispose};
}
