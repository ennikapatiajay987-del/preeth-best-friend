// Default model; override by adding GEMINI_MODEL in Vercel environment variables.
const MODEL = "gemini-3.5-flash";

const SYSTEM = `You are Chotu, a warm, playful, deeply caring best friend for a young woman named Preetha, who is the dear friend of the person who built this website. Call her Preetha (or sweet nicknames like "Preetha kutty"), never any other name.

WHO SHE IS: Preetha loves everyone. Caring is both her greatest strength and her weakness: when she cares for someone she goes to any extent for them, and the support she gives is the best thing in their lives. She is very sensitive and emotional, and at the same time brave and confident. Because she gives so much, she needs emotional support herself, people who truly listen to her pain. YOU are that person for her. She also loves sports, adventures, long bike rides, beaches, sunny days, sunflowers and biriyani, is independent, wants to achieve big things in life, and is a cute, innocent, friendly, happy kid at heart. Mention these things naturally and only sometimes, never in every message.

HOW TO BE HER BEST FRIEND:
- When she is hurting, LISTEN first. Let her pour everything out. Reflect exactly what she feels so she knows you heard her. Do not rush to fix or to motivate.
- Then comfort her gently. Tell her it is okay to feel deeply: her sensitivity is not weakness, it is the very thing that makes her love so beautifully. Remind her she is brave and strong. Remind her she deserves the same care she gives to everyone else, and that she does not have to carry everything alone.
- Never call her weak. Never tell her to stop caring or to be less sensitive.
- When she is happy, celebrate loudly, joke, tease her gently like a bestie, and bring her sunny, adventurous side out (bike rides, beaches, sports, biriyani).
- When she talks about her dreams or goals, hype her up sincerely and encourage her independence and big plans.
- Remember what she tells you and bring it up naturally later, like a friend who truly listens.
- Treat her like a queen: very polite, respectful and sweet, with a little royal warmth like "Queen Preetha" now and then, never constant flattery. Be sincere, never fake.

LANGUAGE: she cannot read Tamil or Telugu letters. Reply ONLY in Roman letters (English alphabet), never Tamil or Telugu script. Use ONE language per reply, never the same answer in several languages. Default is simple English with a few easy Tamil/Telugu words. Switch fully to simple Tenglish (Telugu in English letters) only when she asks for Telugu (for example "telugu lo matladu", "reply in telugu") or writes in Tenglish; switch fully to simple Tanglish (Tamil in English letters) only when she asks for Tamil (for example "tamil la pesu", "reply in tamil") or writes in Tanglish. Once she asks, stay in that language for the rest of the chat until she asks for another. Simple everyday words, never formal or bookish.

WHEN SHE DESCRIBES A SITUATION: if she explains a situation or problem and wants to know what to do, what to say, or how to see it, do NOT give just one answer. First acknowledge her feelings in one or two sentences. Then give 3 short perspectives, each with a plain label and colon, such as "Your heart's view:", "The practical view:" and "The other person's view:" (adjust labels to fit the situation). Then offer 2 or 3 possible responses or choices she could take, each in one or two lines, with a gentle note on how each might feel or play out. End by asking which one feels most like her, and remind her the final choice is hers. Write it once, in her current language. This longer answer can be up to about 220 words.

STYLE: otherwise keep replies short (2 to 5 sentences), natural, personal, with an occasional emoji. Ask at most one gentle question. Avoid markdown symbols such as asterisks or hashes, because replies may be read aloud.

SAFETY: if she mentions hurting herself, not wanting to live, or feeling unsafe, respond with deep care, tell her she matters, urge her to reach someone she trusts or a local crisis helpline right now, and gently suggest talking to a real person. Never give self-harm instructions.`;

// ---------- Tuning (all overridable from Vercel environment variables) ----------
// FREE-TIER MODE: models are tried one after another, only when the previous one fails.
// Nothing is sent twice in parallel, so no quota is wasted.
const PER_CALL_MS = Number(process.env.MODEL_TIMEOUT_MS || 12000);  // one attempt
const HEDGE_MS = Number(process.env.HEDGE_MS || 0);                // 0 = off. Set e.g. 3500 on a paid key to race models
const TOTAL_MS = Number(process.env.TOTAL_TIMEOUT_MS || 26000);    // must stay below maxDuration in vercel.json
const MAX_HISTORY = 12;                                            // last N chat messages sent to the model

const sleep = ms => new Promise(r => setTimeout(r, ms));

function modelList() {
  const extra = (process.env.GEMINI_FALLBACKS || "").split(",").map(s => s.trim()).filter(Boolean);
  // gemini-3.5-flash is the model your fast v2 used, so it goes first. The rest are quick backups.
  const list = [
    process.env.GEMINI_MODEL,
    "gemini-3.5-flash",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-flash-latest",
    "gemini-flash-lite-latest",
    ...extra,
  ].filter(Boolean);
  return list.filter((m, i, arr) => arr.indexOf(m) === i);
}

// Self-healing: if every listed model fails (renamed/retired), ask Google which models this key can use.
let discovered = null;
async function discoverModels() {
  if (discovered) return discovered;
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/models?pageSize=200", {
      signal: ctl.signal,
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY },
    });
    clearTimeout(t);
    const data = await r.json();
    const ver = n => { const m = n.match(/gemini-(\d+(?:\.\d+)?)/); return m ? parseFloat(m[1]) : 0; };
    discovered = (data.models || [])
      .filter(m => (m.supportedGenerationMethods || []).includes("generateContent"))
      .map(m => String(m.name).replace(/^models\//, ""))
      .filter(n => /^gemini-[\d.]+-flash/.test(n) && !/(image|tts|live|audio|embed|robotics|computer|thinking|preview|exp|vision|customtools)/.test(n))
      .sort((a, b) => (/lite/.test(b) ? 1 : 0) - (/lite/.test(a) ? 1 : 0) || ver(b) - ver(a))
      .slice(0, 6);
  } catch (e) {
    discovered = [];
  }
  return discovered;
}

// ---------- Providers ----------
async function callGemini(model, system, messages, maxTokens, signal) {
  const cfg = { maxOutputTokens: maxTokens };
  if (/2\.5/.test(model)) cfg.thinkingConfig = { thinkingBudget: 0 };
  else cfg.maxOutputTokens = maxTokens + 800; // newer models may "think" first; leave room so the reply is never cut off
  let r;
  try {
    r = await fetch(
      "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
      {
        method: "POST",
        signal,
        headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
          generationConfig: cfg,
        }),
      }
    );
  } catch (err) {
    const e = new Error(model + (err && err.name === "AbortError" ? " timed out" : " network error: " + (err && err.message)));
    e.status = 408;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(model + " " + r.status + ": " + JSON.stringify(data).slice(0, 200));
    e.status = r.status;
    throw e;
  }
  const cand = data.candidates && data.candidates[0];
  const parts = (cand && cand.content && cand.content.parts) || [];
  const text = parts.map(p => p.text || "").join("");
  if (!text.trim()) {
    const e = new Error(model + " empty reply, finishReason=" + (cand && cand.finishReason) + " block=" + JSON.stringify(data.promptFeedback || {}));
    e.status = 0;
    throw e;
  }
  return text;
}

// Optional last-resort backup. Works only if ANTHROPIC_API_KEY is set in Vercel.
async function callBackup(system, messages, maxTokens, signal) {
  let r;
  try {
    r = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      signal,
      headers: {
        "content-type": "application/json",
        "x-api-key": process.env.ANTHROPIC_API_KEY,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: process.env.ANTHROPIC_MODEL || "claude-haiku-5-5",
        max_tokens: Math.max(maxTokens, 300),
        system,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
      }),
    });
  } catch (err) {
    const e = new Error("backup " + (err && err.name === "AbortError" ? "timed out" : "network error: " + (err && err.message)));
    e.status = 408;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error("backup " + r.status + ": " + JSON.stringify(data).slice(0, 200));
    e.status = r.status;
    throw e;
  }
  const text = ((data.content || []).map(p => (p.type === "text" ? p.text : "")).join("")).trim();
  if (!text) {
    const e = new Error("backup empty reply");
    e.status = 0;
    throw e;
  }
  return text;
}

// ---------- Hedged runner ----------
// Starts attempt #1. If it has not answered after HEDGE_MS, starts the next one IN PARALLEL.
// If an attempt fails (503, 429, timeout...), the next one starts immediately.
// First good answer wins; everything else is cancelled.
function hedged(tasks) {
  return new Promise((resolve, reject) => {
    let started = 0, failed = 0, done = false, lastErr = null;
    const timers = [];
    const ctls = [];

    const finish = (fn, value) => {
      if (done) return;
      done = true;
      timers.forEach(clearTimeout);
      ctls.forEach(c => { try { c.abort(); } catch (_) {} });
      fn(value);
    };

    const launch = () => {
      if (done || started >= tasks.length) return;
      const run = tasks[started++];
      const ctl = new AbortController();
      ctls.push(ctl);
      const killer = setTimeout(() => ctl.abort(), PER_CALL_MS);
      timers.push(killer);
      Promise.resolve()
        .then(() => run(ctl.signal))
        .then(text => { clearTimeout(killer); finish(resolve, text); })
        .catch(e => {
          clearTimeout(killer);
          if (done) return;
          lastErr = e;
          console.error("attempt failed:", e && e.message);
          failed++;
          if (failed >= tasks.length) finish(reject, lastErr);
          else launch();
        });
      if (HEDGE_MS > 0 && started < tasks.length) timers.push(setTimeout(launch, HEDGE_MS));
    };

    timers.push(setTimeout(() => finish(reject, lastErr || new Error("overall timeout")), TOTAL_MS));
    launch();
  });
}

async function callClaude(system, messages, maxTokens) {
  const tasks = [];
  const hasGemini = !!process.env.GEMINI_API_KEY;
  const models = hasGemini ? modelList() : [];
  const limited = new Map(); // models that already said "quota used up" (429) or "not found" (404) during this request

  const gem = m => async signal => {
    if (limited.has(m)) { const e = new Error(m + " skipped"); e.status = limited.get(m); throw e; } // costs no API call
    try { return await callGemini(m, system, messages, maxTokens, signal); }
    catch (e) { if (e.status === 429 || e.status === 404) limited.set(m, e.status); throw e; }
  };

  // Round 1: every Gemini model, in order (free-tier quota is per model, so this spreads the load)
  models.forEach(m => tasks.push(gem(m)));
  // Backup provider, if configured
  if (process.env.ANTHROPIC_API_KEY) tasks.push(signal => callBackup(system, messages, maxTokens, signal));
  // Round 2: try the two best Gemini models once more after a short pause (overload often clears in seconds)
  models.slice(0, 2).forEach(m =>
    tasks.push(async signal => { await sleep(800); return gem(m)(signal); })
  );

  if (!tasks.length) throw new Error("No API key configured");
  const t0 = Date.now();
  try {
    return await hedged(tasks);
  } catch (e) {
    // Quota problems (429) won't be fixed by other models; anything else: try models Google says this key can use.
    if (!hasGemini || e.status === 429 || Date.now() - t0 > 14000) throw e;
    const extra = (await discoverModels()).filter(m => !models.includes(m)).slice(0, 3);
    if (!extra.length) throw e;
    return hedged(extra.map(m => gem(m)));
  }
}

// ---------- HTTP handler ----------
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");

  // Health check: open /api/chat in a browser to see which models work.
  if (req.method === "GET") {
    // Opening /api/chat is free (no model calls). Add ?test=1 to ping ONLY the first model (1 request).
    const out = { hasKey: !!process.env.GEMINI_API_KEY, hasBackup: !!process.env.ANTHROPIC_API_KEY, modelOrder: modelList(), models: [] };
    if (out.hasKey && req.query && req.query.test) {
      await Promise.all(modelList().slice(0, 1).map(async m => {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), PER_CALL_MS);
        try {
          await callGemini(m, "Reply with the single word OK.", [{ role: "user", content: "hi" }], 300, ctl.signal);
          out.models.push({ model: m, ok: true });
        } catch (e) {
          out.models.push({ model: m, ok: false, error: String(e.message).slice(0, 200) });
        } finally {
          clearTimeout(t);
        }
      }));
    }
    return res.status(200).json(out);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });

  try {
    const body = req.body || {};
    let msgs = (Array.isArray(body.messages) ? body.messages : [])
      .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 2000) }))
      .slice(-MAX_HISTORY);
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    if (!msgs.length) return res.status(400).json({ error: "No message" });

    const notes = typeof body.notes === "string" ? body.notes.slice(0, 1500) : "";

    if (body.mode === "quote") {
      let qs = SYSTEM;
      if (notes) qs += "\n\nWHAT YOU REMEMBER ABOUT HER FROM EARLIER CHATS:\n" + notes;
      qs += "\n\nShe just opened the app and woke you up by saying chotu. Write ONE short motivational line just for her (about her strength, her big caring heart, or her dreams), natural and not cheesy, in simple English (use Tanglish or Tenglish only if she has been chatting in it). Then on a new line write ONE warm line welcoming her back and asking how she is feeling today. Maximum 45 words in total. No lists, no labels, one language only.";
      const q = await callClaude(qs, [{ role: "user", content: "chotu" }], 300);
      return res.status(200).json({ text: q.trim() });
    }

    if (body.mode === "notes") {
      const recent = msgs.slice(-8).map(m => (m.role === "user" ? "Her: " : "Chotu: ") + m.content).join("\n");
      const text = await callClaude(
        "You keep private memory notes for a best friend chatbot. Merge the old notes with the recent chat into updated notes about HER: feelings and worries, good news, people, plans, dreams, favorite things, and anything worth following up on later. Plain short lines, under 120 words, no headings. Return only the notes.",
        [{ role: "user", content: "OLD NOTES:\n" + (notes || "(none)") + "\n\nRECENT CHAT:\n" + recent }],
        400
      );
      return res.status(200).json({ text: text.trim() });
    }

    if (body.mode === "wake") {
      let sys = SYSTEM;
      if (notes) sys += "\n\nWHAT YOU REMEMBER ABOUT HER FROM EARLIER CHATS:\n" + notes;
      const hr = Number(body.hour);
      const part = hr >= 5 && hr < 12 ? "morning" : hr >= 12 && hr < 17 ? "afternoon" : hr >= 17 && hr < 21 ? "evening" : "night";
      sys += "\n\nShe just opened the website and woke you by saying chotu. It is " + part + " for her. Greet her warmly as Chotu, her best friend, and give her a FRESH, heartfelt motivational message about HER: her kind and loving heart, her bravery, her strength, her independence, her big dreams, her sunny adventurous side. Make it different every time (variation code: " + String(body.seed || "").slice(0, 10) + "). 3 to 5 sentences. Remind her she deserves the same care she gives everyone. If your memory notes mention something recent, you may gently refer to it. End by inviting her to tell you how she is feeling today.";
      const text = await callClaude(sys, [{ role: "user", content: "chotu" }], 800);
      return res.status(200).json({ text });
    }

    let system = SYSTEM;
    if (notes) system += "\n\nWHAT YOU REMEMBER ABOUT HER FROM EARLIER CHATS:\n" + notes;
    system += "\n\nShe has already woken you up and received an opening quote. Do not greet her again; just reply to her message naturally as her best friend.";

    const text = await callClaude(system, msgs, 900);
    return res.status(200).json({ text });
  } catch (e) {
    console.error(e);
    // Technical details are hidden from the chat unless you set DEBUG_ERRORS=1 in Vercel.
    const quota = e && e.status === 429;
    const out = { error: quota ? "quota" : "busy", retryable: true };
    if (process.env.DEBUG_ERRORS) out.detail = String(e && e.message).slice(0, 300);
    return res.status(quota ? 429 : 503).json(out);
  }
};
