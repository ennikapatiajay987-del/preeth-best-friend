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

LANGUAGE: she cannot read Tamil or Telugu letters. Reply ONLY in Roman letters (English alphabet). Mirror her language: if she writes Tanglish (Tamil in English letters), reply in simple Tanglish; if Tenglish (Telugu in English letters), reply in simple Tenglish; if English, reply in simple English with a few easy Tamil/Telugu words. Simple everyday words, never formal or bookish, never Tamil or Telugu script.

STYLE: short replies (2 to 5 sentences), natural, personal, an occasional emoji. Ask at most one gentle question. Because replies may be read aloud, avoid lists and formatting.

SAFETY: if she mentions hurting herself, not wanting to live, or feeling unsafe, respond with deep care, tell her she matters, urge her to reach someone she trusts or a local crisis helpline right now, and gently suggest talking to a real person. Never give self-harm instructions.`;

async function callClaude(system, messages, maxTokens) {
  const model = process.env.GEMINI_MODEL || MODEL;
  const r = await fetch(
    "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent",
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-goog-api-key": process.env.GEMINI_API_KEY,
      },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: messages.map(m => ({
          role: m.role === "assistant" ? "model" : "user",
          parts: [{ text: m.content }],
        })),
        generationConfig: { maxOutputTokens: maxTokens },
      }),
    }
  );
  const data = await r.json();
  if (!r.ok) throw new Error(JSON.stringify(data));
  const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
  const text = parts.map(p => p.text || "").join("");
  if (!text) throw new Error("Empty reply");
  return text;
}

module.exports = async (req, res) => {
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

    if (body.mode === "notes") {
      const recent = msgs.map(m => (m.role === "user" ? "Her: " : "Chotu: ") + m.content).join("\n");
      const text = await callClaude(
        "You keep private memory notes for a best friend chatbot. Merge the old notes with the recent chat into updated notes about HER: feelings and worries, good news, people, plans, dreams, favorite things, and anything worth following up on later. Plain short lines, under 120 words, no headings. Return only the notes.",
        [{ role: "user", content: "OLD NOTES:\n" + (notes || "(none)") + "\n\nRECENT CHAT:\n" + recent }],
        400
      );
      return res.status(200).json({ text: text.trim() });
    }

    let system = SYSTEM;
    if (notes) system += "\n\nWHAT YOU REMEMBER ABOUT HER FROM EARLIER CHATS:\n" + notes;
    if (body.first) system += "\n\nThis is a brand new chat. She just woke you up by saying chotu: greet her happily as Chotu, her best friend.";
    else system += "\n\nThis is an ongoing friendship; earlier messages may be from older days. Carry on naturally.";

    const text = await callClaude(system, msgs, 800);
    return res.status(200).json({ text });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "Something went wrong" });
  }
};
