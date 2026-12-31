import { createCompileClient } from './engine/compile-client.js';

const $ = (id) => document.getElementById(id);
const codeEl = $('code');
const runBtn = $('run');
const statusEl = $('status');
const outEl = $('out');
const ANSI_RE = /\x1b\[[0-9;]*m/g;

const client = createCompileClient({ hostWrite: () => {} });

// The compiler loads lazily on the first Run; compile an empty program to warm it up.
let warm = null;
function warmUp(onProgress) {
  if (!warm) {
    warm = client.run('int main(){return 0;}', { input: 'warm.cc', onProgress });
  }
  return warm;
}

// The vendored runtime reports stages and errors in Chinese; show English.
const STAGES = {
  '下载运行时环境': 'Downloading runtime',
  '加载 clang 模块': 'Loading compiler',
};
const ERRORS = {
  RunTimeoutError: 'Your program ran for too long and was stopped. Is there an infinite loop?',
  WorkerRestartedError: 'The compiler restarted. Please press Run again.',
  WasmLoadError: 'Could not download the compiler. Check your internet connection and reload.',
};

function progressText(stage, dl) {
  stage = STAGES[stage] ?? stage;
  if (dl && dl.total) return `${stage} ${(dl.got / 1048576).toFixed(0)}/${(dl.total / 1048576).toFixed(0)} MB`;
  if (dl) return `${stage} ${(dl.got / 1048576).toFixed(0)} MB`;
  return stage;
}

async function run() {
  runBtn.disabled = true;
  outEl.className = '';
  outEl.textContent = '';
  const lang = $('lang').value;
  const input = lang === 'c' ? 'main.c' : 'main.cpp';
  const stamp = Date.now(); // memfs doesn't reliably overwrite same-named files
  try {
    statusEl.textContent = 'Compiling...';
    const res = await client.run(codeEl.value, {
      input: `${stamp}_${input}`,
      stdin: $('stdin').value,
      onProgress: (stage, dl) => { statusEl.textContent = progressText(stage, dl); },
    });
    outEl.className = res.exitCode === 0 ? 'ok' : 'err';
    outEl.textContent = res.stdout +
      (res.trap ? `\n[runtime trap: ${res.trap}]` : '') +
      (res.exitCode ? `\n[exit code ${res.exitCode}]` : '');
    statusEl.textContent = 'Done';
  } catch (e) {
    outEl.className = 'err';
    const diags = ERRORS[e.name]
      ? ERRORS[e.name]
      : e.diagnostics?.length
      ? e.diagnostics.map((d) => `line ${d.line}: ${d.message ?? d.text}`).join('\n')
      : (e.rawLog || e.message);
    outEl.textContent = String(diags).replace(ANSI_RE, '');
    statusEl.textContent = 'Compile failed';
  } finally {
    runBtn.disabled = false;
  }
}

runBtn.addEventListener('click', run);
warmUp((stage, dl) => { statusEl.textContent = progressText(stage, dl); })
  .then(() => { statusEl.textContent = 'Compiler loaded - press Run'; runBtn.disabled = false; })
  .catch((e) => { statusEl.textContent = `Could not load compiler: ${e.message}`; });

// Hook for automated tests.
window.__spike = { run, client };
