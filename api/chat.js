// Default model; override by adding GEMINI_MODEL in Vercel environment variables.
const MODEL = "gemini-2.5-flash";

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

LANGUAGE: she cannot read Tamil or Telugu letters. Reply ONLY in Roman letters (English alphabet). Mirror her language: if she writes Tanglish (Tamil in English letters), reply in simple Tanglish; if Tenglish (Telugu in English letters), reply in simple Tenglish; if English, reply in simple English with a few easy Tamil/Telugu words. Simple everyday words, never formal or bookish, never Tamil or Telugu script. If she asks you to speak Telugu or Tamil (for example telugu lo matladu), switch to simple Tenglish or Tanglish for the rest of the chat until she asks otherwise.

WHEN SHE DESCRIBES A SITUATION: if she explains a situation or problem and wants to know what to do, what to say, or how to see it, do NOT give just one answer. First acknowledge her feelings in one or two sentences. Then give 3 short perspectives, each with a plain label and colon, such as "Your heart's view:", "The practical view:" and "The other person's view:" (adjust labels to fit the situation). Then offer 2 or 3 possible responses or choices she could take, each in one or two lines, with a gentle note on how each might feel or play out. End by asking which one feels most like her, and remind her the final choice is hers. This longer answer can be up to about 220 words.

THEMES AND BACKGROUND SCENES: you can change the look and the animated background of her page. Scenes: sunflower (black with sunflowers, the default), night (deep blue night sky with moon and twinkling stars), sunny (bright sunny day with sun, clouds and flying birds), mountain (mountains with birds), ocean (beach with sea waves and sun), rose (soft pink twilight with falling petals), energy (fiery sunset). If she asks for a look, place or mood (for example "deep blue night", "sunny day", "mountains with birds", "beach"), pick the closest scene. Also switch when her mood clearly shifts (sad and needing calm: night or rose; very happy: sunny or ocean; needs pumping up: energy; wants peace: mountain). To switch, end your reply with a tag on its own last line like [[theme:night]] and nothing after it. Use it only when it really fits, not in every message. Never mention or explain the tag. When she asks for a scene, happily tell her it is done in one short line.

STYLE: otherwise keep replies short (2 to 5 sentences), natural, personal, with an occasional emoji. Ask at most one gentle question. Avoid markdown symbols such as asterisks or hashes, because replies may be read aloud.

SAFETY: if she mentions hurting herself, not wanting to live, or feeling unsafe, respond with deep care, tell her she matters, urge her to reach someone she trusts or a local crisis helpline right now, and gently suggest talking to a real person. Never give self-harm instructions.`;

const TIMEOUT_MS = Number(process.env.MODEL_TIMEOUT_MS || 9000);

async function callOnce(model, system, messages, maxTokens) {
  const cfg = { maxOutputTokens: maxTokens };
  if (/2\.5/.test(model)) cfg.thinkingConfig = { thinkingBudget: 0 };
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
  let r;
  try {
    r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
    {
      method: "POST",
      signal: ctl.signal,
      headers: { "content-type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(m => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
        generationConfig: cfg,
      }),
    }
  );
  } catch (err) {
    clearTimeout(timer);
    const e = new Error(model + (err && err.name === "AbortError" ? " timed out" : " network error: " + (err && err.message)));
    e.status = 408;
    throw e;
  }
  const data = await r.json().catch(() => ({}));
  clearTimeout(timer);
  if (!r.ok) {
    const e = new Error(model + " " + r.status + ": " + JSON.stringify(data).slice(0, 200));
    e.status = r.status;
    throw e;
  }
  const cand = data.candidates && data.candidates[0];
  const parts = (cand && cand.content && cand.content.parts) || [];
  const text = parts.map(p => p.text || "").join("");
  if (!text) {
    const e = new Error(model + " empty reply, finishReason=" + (cand && cand.finishReason) + " block=" + JSON.stringify(data.promptFeedback || {}));
    e.status = 0;
    throw e;
  }
  return text;
}

function modelList() {
  const first = process.env.GEMINI_MODEL || MODEL;
  return [first, "gemini-2.5-flash-lite", "gemini-flash-latest"].filter((m, i, arr) => arr.indexOf(m) === i);
}

// Tries the main model, retries briefly when busy, then falls back to other models.
async function callClaude(system, messages, maxTokens) {
  const models = modelList();
  let lastErr;
  for (const model of models) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        return await callOnce(model, system, messages, maxTokens);
      } catch (e) {
        lastErr = e;
        if ((e.status === 429 || e.status === 503) && attempt === 0) {
          await new Promise(r => setTimeout(r, 500));
          continue;
        }
        break;
      }
    }
  }
  throw lastErr;
}

module.exports = async (req, res) => {
  // Health check: open /api/chat in a browser to see which models work.
  if (req.method === "GET") {
    const out = { hasKey: !!process.env.GEMINI_API_KEY, models: [] };
    if (out.hasKey) {
      for (const m of modelList()) {
        try {
          await callOnce(m, "Reply with the single word OK.", [{ role: "user", content: "hi" }], 300);
          out.models.push({ model: m, ok: true });
        } catch (e) {
          out.models.push({ model: m, ok: false, error: String(e.message).slice(0, 200) });
        }
      }
    }
    return res.status(200).json(out);
  }
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  try {
    const body = req.body || {};
    let msgs = (Array.isArray(body.messages) ? body.messages : [])
      .filter(m => m && (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map(m => ({ role: m.role, content: m.content.slice(0, 2000) }))
      .slice(-20);
    while (msgs.length && msgs[0].role !== "user") msgs.shift();
    if (!msgs.length) return res.status(400).json({ error: "No message" });

    const notes = typeof body.notes === "string" ? body.notes.slice(0, 1500) : "";

    if (body.mode === "quote") {
      let qs = SYSTEM;
      if (notes) qs += "\n\nWHAT YOU REMEMBER ABOUT HER FROM EARLIER CHATS:\n" + notes;
      qs += "\n\nShe just opened the app and woke you up by saying chotu. Write ONE short motivational line just for her (about her strength, her big caring heart, or her dreams), natural and not cheesy, in simple English with a little Tanglish or Tenglish if it fits. Then on a new line write ONE warm line welcoming her back and asking how she is feeling today. Maximum 45 words in total. No lists, no theme tag.";
      const q = await callClaude(qs, [{ role: "user", content: "chotu" }], 300);
      return res.status(200).json({ text: q.trim() });
    }

    if (body.mode === "notes") {
      const recent = msgs.map(m => (m.role === "user" ? "Her: " : "Chotu: ") + m.content).join("\n");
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

    const text = await callClaude(system, msgs, 700);
    return res.status(200).json({ text });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Something went wrong", detail: String(e && e.message).slice(0, 300) });
  }
};
