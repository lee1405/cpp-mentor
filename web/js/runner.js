// Runs an exercise's hidden tests against the learner's code using the in-browser
// compiler. Mirrors verify.py: a program either builds and passes or it does not.

// Normalise like verify.py: compare trimmed output.
const norm = (s) => String(s ?? '').trim();

const ERRORS = {
  RunTimeoutError: 'Your program ran for too long and was stopped. Is there an infinite loop?',
  WorkerRestartedError: 'The compiler restarted. Please try again.',
  WasmLoadError: 'Could not download the compiler. Check your internet connection and reload.',
};

const ANSI_RE = /\x1b\[[0-9;]*m/g;

export function describeError(e) {
  if (ERRORS[e?.name]) return ERRORS[e.name];
  if (e?.diagnostics?.length) {
    return e.diagnostics.map((d) => `line ${d.line}: ${d.message ?? d.text}`).join('\n');
  }
  return String(e?.rawLog || e?.message || e).replace(ANSI_RE, '');
}

let seq = 0;
// memfs does not reliably overwrite same-named files, so every run gets a unique name.
const uniqueName = (lang) => `${Date.now()}_${seq++}.${lang === 'c' ? 'c' : 'cpp'}`;

// Free run with the learner's own stdin.
export async function runOnce(client, lang, source, stdin = '', onProgress) {
  try {
    const res = await client.run(source, { input: uniqueName(lang), stdin, onProgress });
    return { ok: true, stdout: res.stdout, exitCode: res.exitCode, trap: res.trap };
  } catch (e) {
    return { ok: false, error: describeError(e), timedOut: e?.name === 'RunTimeoutError' };
  }
}

// Run every hidden test. Returns
// { compiled, compileError, tests: [{name, passed, detail}], passed }.
export async function runTests(client, exercise, source, onProgress) {
  const tests = [];
  for (const t of exercise.tests) {
    onProgress?.(`Running test: ${t.name}`);
    const r = await runOnce(client, exercise.language, source, t.input ?? '');
    if (!r.ok) {
      // A timeout belongs to this test; any other failure means the code did not build.
      if (r.timedOut) {
        tests.push({ name: t.name, passed: false, detail: r.error });
        continue;
      }
      return { compiled: false, compileError: r.error, tests: [], passed: false };
    }
    const actual = norm(r.stdout);
    const expected = norm(t.expected);
    const passed = r.exitCode === 0 && !r.trap && actual === expected;
    tests.push({
      name: t.name,
      passed,
      detail: passed ? '' : `expected ${JSON.stringify(expected)} but got ${JSON.stringify(actual)}`,
    });
  }
  return {
    compiled: true,
    compileError: '',
    tests,
    passed: tests.length > 0 && tests.every((t) => t.passed),
  };
}
