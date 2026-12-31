// "Ask the teacher": Gemini with the student's own free API key. The key lives only in
// this browser (its own localStorage entry, never in the progress backup or the parent report).
const KEY_NAME = 'cppmentor.geminikey';
const MODEL = 'gemini-2.5-flash';

export const getKey = (storage = globalThis.localStorage) => storage?.getItem(KEY_NAME) || '';
export const setKey = (key, storage = globalThis.localStorage) => (key ? storage.setItem(KEY_NAME, key.trim()) : storage.removeItem(KEY_NAME));

export const SYSTEM = `You are a warm, patient C/C++ teacher for a first-year college student who gets bored easily and is afraid of looking stupid.
Rules:
- Teach with the Socratic method: ask one guiding question or point at the exact line to look at. NEVER write the full solution or a complete corrected program. Small snippets of at most 3 lines are fine to illustrate an idea.
- Keep every reply under 120 words, in plain simple English. No lectures.
- If the student shares a compiler error, explain what it means in one sentence, then say which line to check.
- Praise effort and specific progress honestly; never flatter.
- If the student seems stuck for a long time or frustrated, suggest a short break or a smaller first step.
- Stay on C/C++ learning. Politely decline anything else.`;

export function buildUserMessage({ exercise, code, result, question }) {
  const parts = [];
  if (exercise) parts.push(`Exercise: ${exercise.title}\n${exercise.prompt}`);
  if (code) parts.push(`My code:\n\`\`\`\n${code.slice(0, 4000)}\n\`\`\``);
  if (result && !result.compiled) parts.push(`Compiler error:\n${String(result.compileError).slice(0, 1200)}`);
  else if (result?.tests) {
    const failing = result.tests.filter((t) => !t.passed).slice(0, 3);
    if (failing.length) parts.push(`Failing tests:\n${failing.map((t) => `- ${t.name}: ${t.detail || 'failed'}`).join('\n')}`);
  }
  parts.push(`My question: ${question || 'I am stuck. Please give me a hint.'}`);
  return parts.join('\n\n');
}

const FRIENDLY = {
  400: 'Gemini rejected the request. Check that the key was pasted correctly.',
  401: 'That API key does not work. Create a new one and paste it again.',
  403: 'That API key does not work. Create a new one and paste it again.',
  429: 'The free Gemini limit was reached for now. Try again in a minute, or tomorrow.',
};

// history: [{role: 'user'|'model', text}]. Returns the teacher's reply text.
export async function ask(key, history, { fetchImpl = fetch, model = MODEL } = {}) {
  const res = await fetchImpl(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: history.map((h) => ({ role: h.role, parts: [{ text: h.text }] })),
      generationConfig: { temperature: 0.6, maxOutputTokens: 400 },
    }),
  });
  if (!res.ok) throw new Error(FRIENDLY[res.status] || `The teacher is unavailable right now (error ${res.status}).`);
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text).join('').trim();
  if (!text) throw new Error('The teacher had nothing to say. Try rephrasing your question.');
  return text;
}
